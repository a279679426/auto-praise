import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import type {
  NfcTerminal,
  NfcCredential,
} from '../../generated/prisma/client.js';
import type { Principal } from '../auth/auth.types.js';
import type {
  PairStart,
  PairConfirm,
  PairComplete,
  Rotate,
  ReasonAction,
  Binding,
} from './nfc-contract.js';
import { NfcStore } from './nfc-store.js';
import { pairingLifetimeMs, terminalRetentionExpired } from './nfc-retention.js';
import {
  adminOnly,
  audit,
  digest,
  fail,
  hash,
  id,
  iso,
  json,
  merchant,
  now,
  requireState,
  store,
  terminalView,
  type Tx,
} from './nfc-common.js';

export interface TerminalIdentity {
  terminal: NfcTerminal;
  credential: NfcCredential;
}
@Injectable()
export class NfcIdentity {
  constructor(
    private readonly data: NfcStore,
    private readonly config: ConfigService,
  ) {}
  private secret(sessionId: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('JWT_SECRET'))
      .update('nfc-pairing-v1:' + sessionId)
      .digest('base64url');
  }
  async authenticate(
    tx: Tx,
    authorization?: string,
    allowRotationReplay = false,
  ): Promise<TerminalIdentity> {
    if (!authorization || !/^Bearer [A-Za-z0-9_-]{43}$/.test(authorization))
      fail('TERMINAL_CREDENTIAL_INVALID', '终端凭证无效', 401);
    const credential = await tx.nfcCredential.findUnique({
      where: { tokenHash: hash(authorization.slice(7)) },
    });
    const replay =
      !!credential?.rotatedAt &&
      allowRotationReplay &&
      Date.now() - credential.rotatedAt.getTime() <= 120000;
    if (
      !credential ||
      (!replay && (credential.expiresAt <= now() || credential.rotatedAt))
    )
      fail('TERMINAL_CREDENTIAL_INVALID', '终端凭证已失效', 401);
    const terminal = await tx.nfcTerminal.findUniqueOrThrow({
      where: { id: credential.terminalId },
    });
    if (terminal.revoked || terminalRetentionExpired(terminal))
      fail('TERMINAL_REVOKED', '终端已撤销或长期离线，请重新配对', 401);
    if (
      !(await tx.merchant.findFirst({
        where: { id: terminal.merchantId, status: 'active' },
      }))
    )
      fail('TERMINAL_REVOKED', '商家不可用', 401);
    return { terminal, credential };
  }
  async visible(tx: Tx, user: Principal, terminalId: string) {
    const terminal = await tx.nfcTerminal.findUnique({
      where: { id: terminalId },
    });
    if (!terminal || terminal.retentionPurged) fail('NOT_FOUND', '终端不存在', 404);
    await merchant(tx, user, terminal.merchantId, false);
    if (
      user.role === 'store_operator' &&
      !terminal.storeIds.some((s) => user.storeIds.includes(s))
    )
      fail('FORBIDDEN', '无权访问该终端', 403);
    return terminal;
  }
  async start(input: PairStart, ip: string) {
    return this.data.transaction(async (tx) => {
      const requestKey = hash(ip + ':' + input.requestId);
      const inputHash = digest(input);
      let pair = await tx.nfcPairing.findUnique({ where: { requestKey } });
      if (pair) {
        if (pair.inputHash !== inputHash)
          fail('IDEMPOTENCY_CONFLICT', '同一请求编号的内容发生变化');
        if (pair.expiresAt <= now()) fail('PAIRING_EXPIRED', '配对已过期');
      } else {
        const sessionId = id();
        let pairCode = '';
        for (let tries = 0; tries < 10; tries++) {
          const candidate = String(randomInt(10000000, 100000000));
          if (
            !(await tx.nfcPairing.findUnique({
              where: { pairCode: candidate },
            }))
          ) {
            pairCode = candidate;
            break;
          }
        }
        requireState(pairCode, '暂时无法创建配对，请重试');
        pair = await tx.nfcPairing.create({
          data: {
            id: sessionId,
            requestKey,
            inputHash,
            pairCode,
            secretHash: hash(this.secret(sessionId)),
            deviceInfo: json(input.deviceInfo),
            expiresAt: new Date(Date.now() + pairingLifetimeMs),
          },
        });
      }
      return {
        sessionId: pair.id,
        pairCode: pair.pairCode,
        sessionSecret: this.secret(pair.id),
        expiresAt: pair.expiresAt.toISOString(),
        serverTime: iso(),
      };
    });
  }
  async confirm(user: Principal, input: PairConfirm) {
    adminOnly(user);
    return this.data.transaction(async (tx) => {
      await merchant(tx, user, input.merchantId);
      for (const s of input.storeIds)
        await store(tx, user, input.merchantId, s);
      return this.data.once(
        tx,
        user.id,
        'confirm',
        input.requestId,
        input,
        async () => {
          const pair = await tx.nfcPairing.findUnique({
            where: { pairCode: input.pairCode },
          });
          if (!pair || pair.expiresAt <= now())
            fail('PAIRING_EXPIRED', '配对码无效或已过期');
          if (pair.confirmation || pair.terminalId)
            fail('PAIRING_USED', '配对码已使用');
          await tx.nfcPairing.update({
            where: { id: pair.id },
            data: { confirmation: json(input) },
          });
          await audit(tx, user, 'pair.confirm', pair.id, input.merchantId, {
            storeIds: input.storeIds,
            terminalName: input.terminalName,
          });
          return { requestId: input.requestId, serverTime: iso(), version: 0 };
        },
      );
    });
  }
  async complete(input: PairComplete): Promise<Binding> {
    return this.data.transaction(async (tx) => {
      const pair = await tx.nfcPairing.findUnique({
        where: { id: input.sessionId },
      });
      if (!pair || pair.expiresAt <= now())
        fail('PAIRING_EXPIRED', '配对已过期');
      const supplied = Buffer.from(hash(input.sessionSecret));
      if (!timingSafeEqual(Buffer.from(pair.secretHash), supplied))
        fail('PAIRING_INVALID', '配对会话无效', 401);
      if (!pair.confirmation) fail('PAIRING_PENDING', '请先在后台确认配对');
      const tokenHash = hash(input.terminalToken);
      if (pair.terminalId) {
        if (pair.tokenHash !== tokenHash)
          fail('PAIRING_USED', '配对已被其他凭证领取');
        const identity = await this.authenticate(
          tx,
          'Bearer ' + input.terminalToken,
        );
        return this.binding(identity.terminal, identity.credential);
      }
      const config = pair.confirmation as PairConfirm;
      const creator = await tx.user.findFirst({
        where: {
          id:
            (
              await tx.auditLog.findFirst({
                where: { action: 'nfc.pair.confirm', target: pair.id },
                orderBy: { createdAt: 'desc' },
              })
            )?.userId ?? '',
          status: 'active',
        },
      });
      if (
        !creator ||
        creator.role === 'store_operator' ||
        (creator.role !== 'platform_admin' &&
          creator.merchantId !== config.merchantId)
      )
        fail('PAIRING_INVALID', '配对授权已失效', 403);
      if (
        !(await tx.merchant.findFirst({
          where: { id: config.merchantId, status: 'active' },
        })) ||
        (await tx.store.count({
          where: {
            id: { in: config.storeIds },
            merchantId: config.merchantId,
            status: 'active',
          },
        })) !== config.storeIds.length
      )
        fail('PAIRING_INVALID', '门店授权已失效', 403);
      if (await tx.nfcCredential.findUnique({ where: { tokenHash } }))
        fail('PAIRING_USED', '该凭证已被使用');
      const terminal = await tx.nfcTerminal.create({
        data: {
          id: id(),
          merchantId: config.merchantId,
          storeIds: config.storeIds,
          name: config.terminalName,
          deviceInfo: json(pair.deviceInfo),
        },
      });
      const credential = await tx.nfcCredential.create({
        data: {
          tokenHash,
          terminalId: terminal.id,
          expiresAt: new Date(Date.now() + 30 * 86400000),
        },
      });
      await tx.nfcPairing.update({
        where: { id: pair.id },
        data: { terminalId: terminal.id, tokenHash },
      });
      return this.binding(terminal, credential);
    });
  }
  private binding(terminal: NfcTerminal, credential: NfcCredential): Binding {
    return {
      terminal: terminalView(terminal),
      credentialExpiresAt: credential.expiresAt.toISOString(),
      serverTime: iso(),
    };
  }
  async rotate(authorization: string | undefined, input: Rotate) {
    return this.data.transaction(async (tx) => {
      const { terminal, credential } = await this.authenticate(
        tx,
        authorization,
        true,
      );
      const nextHash = hash(input.newTerminalToken);
      if (credential.rotatedAt) {
        if (
          credential.rotationRequestId !== input.requestId ||
          credential.replacementHash !== nextHash
        )
          fail('IDEMPOTENCY_CONFLICT', '轮换请求不一致');
        const replacement = await tx.nfcCredential.findUniqueOrThrow({
          where: { tokenHash: nextHash },
        });
        requireState(
          !replacement.rotatedAt && replacement.expiresAt > now(),
          '新凭证已再次轮换',
        );
        return this.binding(terminal, replacement);
      }
      if (
        nextHash === credential.tokenHash ||
        (await tx.nfcCredential.findUnique({ where: { tokenHash: nextHash } }))
      )
        fail('CREDENTIAL_USED', '新凭证已使用');
      const next = await tx.nfcCredential.create({
        data: {
          tokenHash: nextHash,
          terminalId: terminal.id,
          expiresAt: new Date(Date.now() + 30 * 86400000),
        },
      });
      await tx.nfcCredential.update({
        where: { tokenHash: credential.tokenHash },
        data: {
          rotatedAt: now(),
          rotationRequestId: input.requestId,
          replacementHash: nextHash,
        },
      });
      return this.binding(terminal, next);
    });
  }
  async revoke(user: Principal, terminalId: string, input: ReasonAction) {
    adminOnly(user);
    return this.data.transaction(async (tx) => {
      await this.visible(tx, user, terminalId);
      return this.data.once(
        tx,
        user.id,
        'revoke:' + terminalId,
        input.requestId,
        input,
        async () => {
          const t = await tx.nfcTerminal.findUniqueOrThrow({
            where: { id: terminalId },
          });
          requireState(t.version === input.expectedVersion);
          if (t.activeAttemptId) {
            const a = await tx.nfcAttempt.findUniqueOrThrow({
              where: { id: t.activeAttemptId },
            });
            const task = await tx.nfcTask.findUniqueOrThrow({
              where: { id: a.taskId },
            });
            if (
              !['SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED'].includes(
                task.status,
              )
            )
              await tx.nfcTask.update({
                where: { id: task.id },
                data: {
                  status: a.permitId ? 'UNKNOWN_RESULT' : 'CANCELLED',
                  cancelRequested: true,
                  version: { increment: 1 },
                },
              });
            if (task.batchId)
              await tx.nfcBatch.update({
                where: { id: task.batchId },
                data: { version: { increment: 1 } },
              });
          }
          const result = await tx.nfcTerminal.update({
            where: { id: terminalId },
            data: {
              revoked: true,
              sessionEnabled: false,
              phase: 'PAUSED',
              version: { increment: 1 },
            },
          });
          await audit(tx, user, 'terminal.revoke', terminalId, t.merchantId, {
            reason: input.reason,
          });
          return terminalView(result);
        },
      );
    });
  }
}
