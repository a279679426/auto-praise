import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { NfcTerminal, Prisma } from '../../generated/prisma/client.js';
import type { Principal } from '../auth/auth.types.js';
import {
  adminOnly, audit, check, fail, id, json, merchant, now, precheck,
  requireState, store, target, taskView, type Tx,
} from './nfc-common.js';
import type { DetectionReport, TagObservation } from './nfc-contract.js';
import { NfcIdentity } from './nfc-identity.js';
import { NfcStore } from './nfc-store.js';

const leaseMs = 8000;
const uidPattern = /^(?:[0-9A-F]{2}){4,10}$/i;
export function cardUid(value: string | null) {
  return value && uidPattern.test(value) ? value.toUpperCase() : null;
}

const session = z.uuid();
const signal = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('open'), sessionId: session, report: z.unknown() }),
  z.strictObject({ action: z.literal('renew'), sessionId: session }),
  z.strictObject({ action: z.literal('close'), sessionId: session }),
]);
const edit = z.strictObject({
  requestId: z.uuid(),
  sessionId: session,
  storeId: z.string().min(1).max(64),
  targetUrl: z.string().max(2048),
  reason: z.string().trim().min(1).max(500),
});

@Injectable()
export class NfcCards {
  constructor(private readonly data: NfcStore, private readonly identity: NfcIdentity) {}

  async record(tx: Tx, terminal: NfcTerminal, report: DetectionReport) {
    const uid = cardUid(report.observation.uid);
    if (!uid) return null;
    const observedAt = new Date(report.observedAt);
    const card = await tx.nfcCard.findUnique({ where: { uid } });
    if (card && card.merchantId !== terminal.merchantId) return null;
    const fields = {
      observation: json({ ...report.observation, uid, sampleLabel: uid }),
      readbackUrl: report.liveRead ? report.readbackUrl : null,
      observedAt,
    };
    if (!card) {
      await tx.nfcCard.create({
        data: { uid, merchantId: terminal.merchantId, terminalId: terminal.id, ...fields },
      });
    } else if (card.observedAt <= observedAt) {
      await tx.nfcCard.update({
        where: { uid },
        data: {
          ...fields,
          ...(!card.sessionId ? { terminalId: terminal.id } : {}),
        },
      });
    }
    return uid;
  }

  async presence(authorization: string | undefined, raw: unknown) {
    const parsed = signal.safeParse(raw);
    if (!parsed.success) fail('VALIDATION_ERROR', '连接状态参数无效', 400);
    const input = parsed.data;
    return this.data.transaction(async (tx) => {
      const { terminal } = await this.identity.authenticate(tx, authorization);
      if (input.action === 'close') {
        await this.disconnect(tx, terminal.id, input.sessionId);
        return { connected: false, pending: false };
      }
      const until = new Date(Date.now() + leaseMs);
      if (input.action === 'open') {
        const report = check<DetectionReport>('DetectionReport', input.report);
        const age = Date.now() - Date.parse(report.observedAt);
        requireState(age >= -5000 && age < leaseMs, '检测时间无效，请重新读卡');
        const uid = await this.record(tx, terminal, report);
        requireState(uid, '无法识别卡号或该卡属于其他商家');
        const card = await tx.nfcCard.findUniqueOrThrow({ where: { uid } });
        requireState(!card.connectedUntil || card.connectedUntil <= now() || card.terminalId === terminal.id,
          '该卡已在其他终端连接');
        if (card.sessionId !== input.sessionId) {
          await this.disconnect(tx, terminal.id);
          if (card.sessionId) await this.disconnect(tx, card.terminalId, card.sessionId);
        }
        await tx.nfcCard.update({
          where: { uid },
          data: { terminalId: terminal.id, sessionId: input.sessionId, connectedUntil: until },
        });
      } else {
        const renewed = await tx.nfcCard.updateMany({
          where: { terminalId: terminal.id, sessionId: input.sessionId, connectedUntil: { gt: now() } },
          data: { connectedUntil: until },
        });
        if (!renewed.count) return { connected: false, pending: false };
      }
      const pending = await tx.nfcTask.findFirst({
        where: { cardSessionId: input.sessionId, terminalId: terminal.id, status: 'QUEUED', expiresAt: { gt: now() } },
        select: { id: true },
      });
      return { connected: true, pending: !!pending };
    });
  }

  async disconnect(tx: Tx, terminalId: string, sessionId?: string) {
    const cards = await tx.nfcCard.findMany({
      where: { terminalId, sessionId: sessionId ?? { not: null } },
      select: { uid: true, sessionId: true },
    });
    if (!cards.length) return;
    await tx.nfcCard.updateMany({
      where: { uid: { in: cards.map((c) => c.uid) } },
      data: { sessionId: null, connectedUntil: null },
    });
    await tx.nfcTask.updateMany({
      where: {
        terminalId, cardSessionId: { in: cards.flatMap((c) => c.sessionId ?? []) }, status: 'QUEUED',
      },
      data: { status: 'CANCELLED', version: { increment: 1 } },
    });
  }

  async verified(tx: Tx, uid: string, terminalId: string, url: string, observedAt: Date) {
    const card = await tx.nfcCard.findFirst({ where: { uid, terminalId } });
    if (!card) return;
    if (card.observedAt <= observedAt) {
      await tx.nfcCard.update({
        where: { uid },
        data: {
          observation: json({ ...(card.observation as TagObservation), existingContent: 'NONEMPTY', recordCount: 1 }),
          readbackUrl: url, observedAt,
        },
      });
    }
  }

  async list(user: Principal, { merchantId, page, pageSize, search, connection }: {
    merchantId: string; page: number; pageSize: number; search?: string;
    connection?: 'connected' | 'disconnected';
  }) {
    adminOnly(user);
    return this.data.read(async (tx) => {
      await merchant(tx, user, merchantId, false);
      const current = now();
      const base: Prisma.NfcCardWhereInput = { merchantId, ...(search && { OR: [
        { uid: { contains: search, mode: 'insensitive' } },
        { terminal: { name: { contains: search, mode: 'insensitive' } } },
      ] }) };
      const active: Prisma.NfcCardWhereInput = {
        sessionId: { not: null }, connectedUntil: { gt: current }, terminal: { revoked: false },
      };
      const where: Prisma.NfcCardWhereInput = connection ? { AND: [base, connection === 'connected' ? active : {
        OR: [{ sessionId: null }, { connectedUntil: null }, { connectedUntil: { lte: current } }, { terminal: { revoked: true } }],
      }] } : base;
      const [rows, allCards, connectedCards] = await Promise.all([
        tx.nfcCard.findMany({
          where, include: { terminal: { select: { name: true, revoked: true, storeIds: true } } },
          orderBy: [{ observedAt: 'desc' }, { uid: 'asc' }],
          skip: (page - 1) * pageSize, take: pageSize,
        }),
        tx.nfcCard.count({ where: base }),
        tx.nfcCard.count({ where: { AND: [base, active] } }),
      ]);
      const tasks = await tx.nfcTask.findMany({
        where: { cardSessionId: { in: rows.flatMap((row) => row.sessionId ?? []) } },
        select: { cardSessionId: true },
      });
      const reserved = new Set(tasks.map((task) => task.cardSessionId));
      return {
        items: rows.map((row) => {
          const observation = row.observation as TagObservation;
          const connected = !!row.sessionId && !!row.connectedUntil &&
            row.connectedUntil > current && !row.terminal.revoked;
          return {
            id: row.uid, uid: row.uid, sampleLabel: row.uid, terminalName: row.terminal.name,
            observedAt: row.observedAt.toISOString(), readbackUrl: row.readbackUrl,
            capacity: observation.maxSizeBytes, writable: observation.writable,
            content: observation.existingContent, connected,
            editable: connected && !reserved.has(row.sessionId) &&
              observation.readOutcome === 'OK' && observation.writable === true,
            sessionId: connected ? row.sessionId : null,
            storeIds: row.terminal.storeIds,
          };
        }),
        total: connection === 'connected' ? connectedCards : connection === 'disconnected' ? allCards - connectedCards : allCards,
        page, pageSize,
        summary: { total: allCards, active: connectedCards, disabled: allCards - connectedCards },
      };
    });
  }

  async edit(user: Principal, uid: string, raw: unknown) {
    adminOnly(user);
    const parsed = edit.safeParse(raw);
    if (!parsed.success || !cardUid(uid)) fail('VALIDATION_ERROR', '修改参数无效', 400);
    const input = parsed.data;
    return this.data.transaction(async (tx) => {
      const card = await tx.nfcCard.findUnique({
        where: { uid: cardUid(uid)! }, include: { terminal: true },
      });
      if (!card) fail('FORBIDDEN', '卡片不存在或无权访问', 403);
      await store(tx, user, card.merchantId, input.storeId);
      return this.data.once(tx, user.id, 'card.edit:' + card.uid, input.requestId, input, async () => {
        requireState(card.sessionId === input.sessionId && card.connectedUntil &&
          card.connectedUntil > now() && !card.terminal.revoked, '卡片未连接，请重新读卡');
        requireState(card.terminal.storeIds.includes(input.storeId), '终端未授权该门店');
        requireState(!card.terminal.activeAttemptId && !(await tx.nfcTask.findUnique({
          where: { cardSessionId: input.sessionId },
        })), '终端正在处理任务，请重新读卡');
        const destination = target(input.targetUrl);
        precheck({ ...destination, writePolicy: 'OVERWRITE' }, card.observation as TagObservation, destination.messageSizeBytes);
        const task = await tx.nfcTask.create({
          data: {
            ...destination, id: id(), cardUid: card.uid, cardSessionId: input.sessionId,
            merchantId: card.merchantId, storeId: input.storeId, terminalId: card.terminalId,
            writePolicy: 'OVERWRITE', overwriteReason: input.reason,
            expiresAt: new Date(Date.now() + 60000),
          },
        });
        await audit(tx, user, 'card.edit', task.id, card.merchantId, {
          uid: card.uid, terminalId: card.terminalId, targetDigest: task.targetDigest, reason: input.reason,
        });
        return taskView(task);
      });
    });
  }
}
