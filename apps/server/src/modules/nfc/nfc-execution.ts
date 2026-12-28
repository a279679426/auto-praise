import { Injectable } from '@nestjs/common';
import type {
  NfcAttempt,
  NfcTask,
  NfcTerminal,
} from '../../generated/prisma/client.js';
import type {
  AuthorizeWrite,
  Claim,
  EventBatch,
  Heartbeat,
  TagObservation,
  TaskEvent,
  DetectionReport,
} from './nfc-contract.js';
import { NfcStore } from './nfc-store.js';
import { NfcIdentity } from './nfc-identity.js';
import { cardUid, NfcCards } from './nfc-cards.js';
import {
  assignment,
  digest,
  done,
  fail,
  id,
  iso,
  json,
  now,
  precheck,
  requireState,
  taskView,
  terminalView,
  type Tx,
} from './nfc-common.js';

@Injectable()
export class NfcExecution {
  constructor(
    private readonly data: NfcStore,
    private readonly identity: NfcIdentity,
    private readonly cards: NfcCards,
  ) {}
  async version(authorization?: string) {
    return this.data.transaction(async (tx) => {
      await this.identity.authenticate(tx, authorization);
      return { release: null };
    });
  }
  private async current(tx: Tx, terminal: NfcTerminal, attemptId?: string) {
    requireState(
      terminal.activeAttemptId &&
        (!attemptId || terminal.activeAttemptId === attemptId),
    );
    const attempt = await tx.nfcAttempt.findUniqueOrThrow({
      where: { id: terminal.activeAttemptId! },
    });
    const task = await tx.nfcTask.findUniqueOrThrow({
      where: { id: attempt.taskId },
    });
    requireState(
      attempt.terminalId === terminal.id &&
        !attempt.retired &&
        task.currentAttemptId === attempt.id,
    );
    return { task, attempt };
  }
  async refresh(tx: Tx, terminal: NfcTerminal) {
    if (!terminal.activeAttemptId) return;
    const { attempt, task } = await this.current(tx, terminal);
    if (
      !done(task.status) &&
      task.status !== 'UNKNOWN_RESULT' &&
      (attempt.leaseExpiresAt <= now() || task.expiresAt <= now())
    ) {
      await tx.nfcTask.update({
        where: { id: task.id },
        data: {
          status: attempt.permitId ? 'UNKNOWN_RESULT' : 'EXPIRED',
          version: { increment: 1 },
        },
      });
      if (!attempt.permitId)
        await tx.nfcAttempt.update({
          where: { id: attempt.id },
          data: { resultAck: true },
        });
      await tx.nfcTerminal.update({
        where: { id: terminal.id },
        data: {
          phase: 'PAUSED',
          sessionEnabled: false,
          version: { increment: 1 },
        },
      });
      await this.touchBatch(tx, task.batchId);
    }
  }
  async syncView(tx: Tx, terminalId: string) {
    let terminal = await tx.nfcTerminal.findUniqueOrThrow({
      where: { id: terminalId },
    });
    await this.refresh(tx, terminal);
    terminal = await tx.nfcTerminal.findUniqueOrThrow({
      where: { id: terminalId },
    });
    const active = terminal.activeAttemptId
      ? await this.current(tx, terminal)
      : null;
    return {
      terminal: terminalView(terminal),
      assignment: active ? assignment(active.task, active.attempt) : null,
      lastAcceptedSequence: active?.attempt.lastSequence ?? 0,
      releaseRequired:
        !!active &&
        (active.task.status === 'UNKNOWN_RESULT' ||
          (active.attempt.resultAck && !active.attempt.removed)),
      serverTime: iso(),
    };
  }
  async sync(authorization?: string) {
    return this.data.transaction(async (tx) => {
      const { terminal } = await this.identity.authenticate(tx, authorization);
      return this.syncView(tx, terminal.id);
    });
  }
  async heartbeat(authorization: string | undefined, input: Heartbeat) {
    return this.data.transaction(async (tx) => {
      const { terminal } = await this.identity.authenticate(tx, authorization);
      await this.refresh(tx, terminal);
      return this.data.once(
        tx,
        terminal.id,
        'heartbeat',
        input.requestId,
        input,
        async () => {
          if (
            input.activeAttemptId &&
            input.activeAttemptId !== terminal.activeAttemptId
          )
            fail('STALE_ATTEMPT', '终端持有的尝试已过期');
          const active = terminal.activeAttemptId
            ? await this.current(tx, terminal)
            : null;
          if (active)
            requireState(
              input.lastAcceptedSequence <= active.attempt.lastSequence,
              '事件确认序号不一致',
            );
          const missing =
            !!active && input.activeAttemptId !== active.attempt.id;
          let phase = input.phase;
          let sessionEnabled = input.sessionEnabled;
          if (missing) {
            phase = 'PAUSED';
            sessionEnabled = false;
            if (
              active!.attempt.permitId &&
              !done(active!.task.status) &&
              active!.task.status !== 'UNKNOWN_RESULT'
            )
              await tx.nfcTask.update({
                where: { id: active!.task.id },
                data: { status: 'UNKNOWN_RESULT', version: { increment: 1 } },
              });
          }
          if (
            active &&
            !missing &&
            !done(active.task.status) &&
            active.task.status !== 'UNKNOWN_RESULT' &&
            input.foreground &&
            input.nfcEnabled &&
            sessionEnabled
          )
            await tx.nfcAttempt.update({
              where: { id: active.attempt.id },
              data: { leaseExpiresAt: new Date(Date.now() + 60000) },
            });
          if (active?.task.status === 'UNKNOWN_RESULT') {
            phase = 'PAUSED';
            sessionEnabled = false;
          } else if (active?.attempt.resultAck && !active.attempt.removed)
            phase = 'WAITING_REMOVAL';
          await tx.nfcTerminal.update({
            where: { id: terminal.id },
            data: {
              phase,
              nfcEnabled: input.nfcEnabled,
              foreground: input.foreground,
              sessionEnabled,
              lastHeartbeatAt: now(),
              version: { increment: 1 },
            },
          });
          return this.syncView(tx, terminal.id);
        },
      );
    });
  }
  async claim(authorization: string | undefined, input: Claim, cardSessionId: string | null = null) {
    return this.data.transaction(async (tx) => {
      const { terminal } = await this.identity.authenticate(tx, authorization);
      await this.refresh(tx, terminal);
      return this.data.once(
        tx,
        terminal.id,
        'claim',
        input.requestId,
        cardSessionId ? { ...input, cardSessionId } : input,
        async () => {
          const t = await tx.nfcTerminal.findUniqueOrThrow({
            where: { id: terminal.id },
          });
          if (t.activeAttemptId) {
            const a = await this.current(tx, t);
            requireState(!cardSessionId || a.task.cardSessionId === cardSessionId, '终端正在处理另一张卡');
            return {
              assignment: assignment(a.task, a.attempt),
              serverTime: iso(),
              retryAfterMs: 0,
            };
          }
          if (cardSessionId) {
            requireState(await tx.nfcCard.findFirst({
              where: { terminalId: t.id, sessionId: cardSessionId, connectedUntil: { gt: now() } },
              select: { uid: true },
            }), '卡片未连接，请重新读卡');
          }
          requireState(
            t.phase === 'IDLE' &&
              t.sessionEnabled &&
              t.nfcEnabled &&
              t.foreground &&
              t.lastHeartbeatAt &&
              Date.now() - t.lastHeartbeatAt.getTime() < 45000,
            '请先开启前台写卡工作台',
          );
          const stores = await tx.store.findMany({
            where: {
              id: { in: t.storeIds },
              merchantId: t.merchantId,
              status: 'active',
            },
            select: { id: true },
          });
          const expired = await tx.nfcTask.findMany({
            where: {
              terminalId: t.id,
              status: 'QUEUED',
              expiresAt: { lte: now() },
            },
            select: { id: true, batchId: true },
          });
          if (expired.length) {
            await tx.nfcTask.updateMany({
              where: { id: { in: expired.map((v) => v.id) } },
              data: { status: 'EXPIRED', version: { increment: 1 } },
            });
            for (const batchId of new Set(expired.map((v) => v.batchId)))
              await this.touchBatch(tx, batchId);
          }
          const task = await tx.nfcTask.findFirst({
            where: {
              terminalId: t.id,
              cardSessionId,
              storeId: { in: stores.map((s) => s.id) },
              status: 'QUEUED',
              expiresAt: { gt: now() },
              OR: [
                { batchId: null },
                { batch: { is: { status: { in: ['QUEUED', 'RUNNING'] } } } },
              ],
            },
            orderBy: [{ createdAt: 'asc' }, { sequence: 'asc' }, { id: 'asc' }],
          });
          if (!task)
            return { assignment: null, serverTime: iso(), retryAfterMs: 3000 };
          const attemptId = id();
          const fence = t.fencingToken + 1;
          const attempt = await tx.nfcAttempt.create({
            data: {
              id: attemptId,
              taskId: task.id,
              terminalId: t.id,
              slotKey: t.id,
              fencingToken: fence,
              leaseExpiresAt: new Date(Date.now() + 60000),
            },
          });
          const next = await tx.nfcTask.update({
            where: { id: task.id },
            data: {
              currentAttemptId: attemptId,
              status: 'ASSIGNED',
              slotHeld: true,
              writeAuthorized: false,
              version: { increment: 1 },
            },
          });
          await tx.nfcTerminal.update({
            where: { id: t.id },
            data: {
              activeAttemptId: attemptId,
              fencingToken: fence,
              phase: 'WAITING_TAG',
              version: { increment: 1 },
            },
          });
          if (task.batchId)
            await tx.nfcBatch.update({
              where: { id: task.batchId },
              data: { status: 'RUNNING', version: { increment: 1 } },
            });
          return {
            assignment: assignment(next, attempt),
            serverTime: iso(),
            retryAfterMs: 0,
          };
        },
      );
    });
  }
  async authorize(
    authorization: string | undefined,
    attemptId: string,
    input: AuthorizeWrite,
  ) {
    return this.data.transaction(async (tx) => {
      const { terminal } = await this.identity.authenticate(tx, authorization);
      await this.refresh(tx, terminal);
      const { task, attempt } = await this.current(tx, terminal, attemptId);
      return this.data.once(
        tx,
        terminal.id,
        'permit:' + attemptId,
        input.requestId,
        input,
        async () => {
          requireState(
            task.version === input.taskVersion &&
              task.status === 'PRECHECK' &&
              attempt.phase === 'PRECHECK' &&
              !task.cancelRequested &&
              !attempt.permitId &&
              attempt.fencingToken === input.fencingToken,
          );
          requireState(
            attempt.leaseExpiresAt > now() &&
              task.expiresAt > now() &&
              terminal.sessionEnabled &&
              terminal.nfcEnabled &&
              terminal.foreground &&
              terminal.lastHeartbeatAt &&
              Date.now() - terminal.lastHeartbeatAt.getTime() < 45000,
            '工作台已暂停或许可条件已失效',
          );
          requireState(
            terminal.storeIds.includes(task.storeId) &&
              !!(await tx.store.findFirst({
                where: {
                  id: task.storeId,
                  merchantId: task.merchantId,
                  status: 'active',
                },
              })),
            '门店不可用',
          );
          if (task.batchId)
            requireState(
              ['QUEUED', 'RUNNING'].includes(
                (
                  await tx.nfcBatch.findUniqueOrThrow({
                    where: { id: task.batchId },
                  })
                ).status,
              ),
              '批次已暂停',
            );
          const event = await tx.nfcEvent.findUnique({
            where: { eventId: input.precheckEventId },
          });
          requireState(event?.attemptId === attempt.id);
          const pre = event!.envelope as TaskEvent;
          requireState(
            pre.eventType === 'precheck_passed' &&
              event!.sequence === attempt.lastSequence,
          );
          requireState(
            digest(pre.payload) ===
              digest({
                observation: input.observation,
                messageSizeBytes: input.messageSizeBytes,
              }),
            '预检证据不一致',
          );
          precheck(task, input.observation, input.messageSizeBytes);
          const card = task.cardSessionId ? await tx.nfcCard.findFirst({
            where: {
              uid: task.cardUid!, sessionId: task.cardSessionId, terminalId: terminal.id,
              connectedUntil: { gt: now() },
            },
          }) : null;
          if (task.cardSessionId)
            requireState(card && card.uid === cardUid(input.observation.uid), '连接已断开或不是所选卡片');
          const permitId = id();
          const issued = now();
          const startBefore = new Date(
            Math.min(
              issued.getTime() + 10000,
              task.expiresAt.getTime(),
              attempt.leaseExpiresAt.getTime(),
              card?.connectedUntil?.getTime() ?? Infinity,
            ),
          );
          requireState(startBefore.getTime() > issued.getTime());
          await tx.nfcAttempt.update({
            where: { id: attempt.id },
            data: {
              permitId,
              permitIssuedAt: issued,
              startBefore,
              observation: json(input.observation),
            },
          });
          const updated = await tx.nfcTask.update({
            where: { id: task.id },
            data: { writeAuthorized: true, version: { increment: 1 } },
          });
          return {
            permitId,
            startBefore: startBefore.toISOString(),
            serverTime: issued.toISOString(),
            targetDigest: task.targetDigest,
            taskVersion: updated.version,
            fencingToken: attempt.fencingToken,
          };
        },
      );
    });
  }
  async events(
    authorization: string | undefined,
    attemptId: string,
    input: EventBatch,
  ) {
    return this.data.transaction(async (tx) => {
      const { terminal } = await this.identity.authenticate(tx, authorization);
      const attempt = await tx.nfcAttempt.findUnique({
        where: { id: attemptId },
      });
      requireState(attempt?.terminalId === terminal.id);
      const accepted: string[] = [];
      for (const event of input.events) {
        requireState(
          event.attemptId === attemptId &&
            event.terminalId === terminal.id &&
            event.taskId === attempt!.taskId,
        );
        const old = await tx.nfcEvent.findUnique({
          where: { eventId: event.eventId },
        });
        if (old) {
          if (old.attemptId !== attemptId || old.digest !== digest(event))
            fail('IDEMPOTENCY_CONFLICT', '事件编号已用于不同内容');
          accepted.push(event.eventId);
          continue;
        }
        const current = await tx.nfcAttempt.findUniqueOrThrow({
          where: { id: attemptId },
        });
        const liveTerminal = await tx.nfcTerminal.findUniqueOrThrow({
          where: { id: terminal.id },
        });
        if (
          current.retired ||
          !current.slotHeld ||
          liveTerminal.activeAttemptId !== attemptId ||
          event.fencingToken !== current.fencingToken
        )
          fail('STALE_ATTEMPT', '尝试已失效，请保留本地记录并同步');
        if (event.sequence !== current.lastSequence + 1)
          fail(
            'SEQUENCE_GAP',
            `事件缺序，请从第 ${current.lastSequence + 1} 条补传`,
          );
        requireState(
          new Date(event.occurredAt).getTime() <= Date.now() + 5000 &&
            new Date(event.occurredAt) >= current.createdAt,
          '事件时间无效',
        );
        const task = await tx.nfcTask.findUniqueOrThrow({
          where: { id: current.taskId },
        });
        await this.applyEvent(tx, terminal, task, current, event);
        await tx.nfcEvent.create({
          data: {
            eventId: event.eventId,
            attemptId,
            sequence: event.sequence,
            digest: digest(event),
            envelope: json(event),
          },
        });
        await tx.nfcAttempt.update({
          where: { id: attemptId },
          data: { lastSequence: event.sequence },
        });
        accepted.push(event.eventId);
      }
      const current = await tx.nfcAttempt.findUniqueOrThrow({
        where: { id: attemptId },
      });
      const task = await tx.nfcTask.findUniqueOrThrow({
        where: { id: current.taskId },
      });
      return {
        acceptedEventIds: accepted,
        lastAcceptedSequence: current.lastSequence,
        task: taskView(task),
        releaseRequired:
          task.status === 'UNKNOWN_RESULT' ||
          (current.resultAck && !current.removed),
        serverTime: iso(),
      };
    });
  }
  private async applyEvent(
    tx: Tx,
    terminal: NfcTerminal,
    task: NfcTask,
    a: NfcAttempt,
    event: TaskEvent,
  ) {
    let status = task.status;
    let phase = a.phase;
    const readOnlyLate =
      !a.permitId && ['CANCELLED', 'EXPIRED'].includes(status);
    const transition = (from: string, to: string) => {
      requireState(phase === from && (!done(status) || readOnlyLate));
      phase = to;
      if (status !== 'UNKNOWN_RESULT' && !readOnlyLate) status = to;
    };
    switch (event.eventType) {
      case 'received':
        transition('ASSIGNED', 'RECEIVED');
        break;
      case 'waiting_tag':
        transition('RECEIVED', 'WAITING_TAG');
        break;
      case 'tag_detected':
        transition('WAITING_TAG', 'PRECHECK');
        await tx.nfcAttempt.update({
          where: { id: a.id },
          data: { observation: json(event.payload.observation) },
        });
        break;
      case 'precheck_passed':
        requireState(
          phase === 'PRECHECK' &&
            !a.permitId &&
            (!done(status) || readOnlyLate),
        );
        precheck(
          task,
          event.payload.observation,
          event.payload.messageSizeBytes,
        );
        requireState(
          digest(a.observation) === digest(event.payload.observation),
          '读卡与预检观察不一致',
        );
        break;
      case 'writing':
        requireState(
          a.permitId === event.payload.permitId &&
            a.startBefore &&
            a.permitIssuedAt &&
            new Date(event.occurredAt) <= a.startBefore &&
            new Date(event.occurredAt) >= a.permitIssuedAt,
        );
        transition('PRECHECK', 'WRITING');
        await tx.nfcAttempt.update({
          where: { id: a.id },
          data: { writingAt: new Date(event.occurredAt) },
        });
        break;
      case 'verifying':
        requireState(a.permitId === event.payload.permitId);
        transition('WRITING', 'VERIFYING');
        break;
      case 'verified':
        requireState(
          phase === 'VERIFYING' &&
            !done(status) &&
            a.permitId === event.payload.permitId &&
            event.payload.readbackUrl === task.targetUrl &&
            a.writingAt &&
            new Date(event.payload.observedAt) >= a.writingAt &&
            new Date(event.payload.observedAt).getTime() <= Date.now() + 5000,
          '实时读回证据不一致',
        );
        status = 'SUCCEEDED';
        await tx.nfcAttempt.update({
          where: { id: a.id },
          data: { resultAck: true },
        });
        break;
      case 'failed':
        requireState(!done(status) || readOnlyLate);
        status =
          a.permitId || event.payload.writeMayHaveOccurred
            ? 'UNKNOWN_RESULT'
            : readOnlyLate ? status : 'FAILED';
        if (
          a.permitId &&
          phase === 'VERIFYING' &&
          event.payload.code === 'VERIFY_MISMATCH' &&
          event.payload.readbackUrl &&
          event.payload.readbackUrl !== task.targetUrl
        ) {
          const proof = await tx.nfcDetection.findFirst({
            where: {
              terminalId: terminal.id,
              createdAt: { gte: a.writingAt ?? a.createdAt },
            },
            orderBy: { createdAt: 'desc' },
          });
          if (proof) {
            const p = proof.body as DetectionReport;
            const ob = a.observation as TagObservation | null;
            if (
              p.liveRead &&
              a.writingAt &&
              new Date(p.observedAt) >= a.writingAt &&
              Date.now() - new Date(p.observedAt).getTime() < 300000 &&
              p.observation.readOutcome === 'OK' &&
              p.recordsTotal === 1 &&
              p.uriRecordCount === 1 &&
              p.readbackUrl === event.payload.readbackUrl &&
              !!ob &&
              (ob.uid ? ob.uid === p.observation.uid : p.observation.sampleLabel === ob.sampleLabel)
            )
              status = 'FAILED';
          }
        }
        await tx.nfcAttempt.update({
          where: { id: a.id },
          data: { resultAck: done(status) },
        });
        break;
      case 'uncertain':
        requireState(!done(status));
        status = 'UNKNOWN_RESULT';
        break;
      case 'write_aborted_before_start':
        requireState(
          status === 'PRECHECK' &&
            phase === 'PRECHECK' &&
            !a.writingAt &&
            a.permitId === event.payload.permitId &&
            a.leaseExpiresAt > now() &&
            terminal.foreground &&
            terminal.sessionEnabled,
        );
        status = task.cancelRequested ? 'CANCELLED' : 'FAILED';
        await tx.nfcAttempt.update({
          where: { id: a.id },
          data: { resultAck: true, startBefore: now() },
        });
        break;
      case 'tag_removed':
        requireState(
          done(status) || status === 'UNKNOWN_RESULT',
          '请先补传本次结果',
        );
        await tx.nfcAttempt.update({
          where: { id: a.id },
          data: { removed: true },
        });
        break;
    }
    await tx.nfcAttempt.update({ where: { id: a.id }, data: { phase } });
    if (['verified', 'failed', 'uncertain', 'write_aborted_before_start'].includes(event.eventType)) {
      const observedUid = cardUid((a.observation as TagObservation | null)?.uid ?? null);
      if (event.eventType === 'verified' && observedUid)
        await this.cards.verified(tx, observedUid, terminal.id, event.payload.readbackUrl, new Date(event.payload.observedAt));
      const currentCard = observedUid && await tx.nfcCard.findUnique({ where: { uid: observedUid } });
      const sessionId = task.cardSessionId ?? (currentCard && currentCard.observedAt <= new Date(event.occurredAt) ? currentCard.sessionId : null);
      if (sessionId) await this.cards.disconnect(tx, terminal.id, sessionId);
    }
    const updated = await tx.nfcTask.update({
      where: { id: task.id },
      data: { status, version: { increment: 1 } },
    });
    const current = await tx.nfcAttempt.findUniqueOrThrow({
      where: { id: a.id },
    });
    if (done(status) && current.resultAck && current.removed)
      await this.release(tx, terminal.id, updated, current);
    else
      await tx.nfcTerminal.update({
        where: { id: terminal.id },
        data: {
          phase:
            status === 'UNKNOWN_RESULT'
              ? 'PAUSED'
              : done(status)
                ? 'WAITING_REMOVAL'
                : phase === 'RECEIVED'
                  ? 'WAITING_TAG'
                  : phase === 'ASSIGNED'
                    ? 'WAITING_TAG'
                    : phase,
          ...(status === 'UNKNOWN_RESULT' ? { sessionEnabled: false } : {}),
        },
      });
    await this.touchBatch(tx, task.batchId);
  }
  async release(
    tx: Tx,
    terminalId: string,
    task: NfcTask,
    attempt: NfcAttempt,
  ) {
    await tx.nfcAttempt.update({
      where: { id: attempt.id },
      data: { slotHeld: false, slotKey: null },
    });
    await tx.nfcTask.update({
      where: { id: task.id },
      data: { slotHeld: false },
    });
    await tx.nfcTerminal.update({
      where: { id: terminalId },
      data: { activeAttemptId: null, phase: 'IDLE', version: { increment: 1 } },
    });
  }
  async touchBatch(tx: Tx, batchId: string | null) {
    if (!batchId) return;
    const batch = await tx.nfcBatch.findUniqueOrThrow({
      where: { id: batchId },
    });
    const pending = await tx.nfcTask.count({
      where: {
        batchId,
        status: { notIn: ['SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED'] },
      },
    });
    await tx.nfcBatch.update({
      where: { id: batchId },
      data: {
        version: { increment: 1 },
        ...(!pending && batch.status !== 'CANCELLED'
          ? { status: 'COMPLETED' }
          : {}),
      },
    });
  }
  async detection(authorization: string | undefined, input: DetectionReport) {
    return this.data.transaction(async (tx) => {
      const { terminal } = await this.identity.authenticate(tx, authorization);
      return this.data.once(
        tx,
        terminal.id,
        'detection',
        input.requestId,
        input,
        async () => {
          requireState(
            new Date(input.observedAt).getTime() <= Date.now() + 5000,
            '检测时间无效',
          );
          const uid = await this.cards.record(tx, terminal, input);
          const result = input.purpose === 'DETECTION' && uid ? { id: uid } : await tx.nfcDetection.create({
            data: { id: id(), terminalId: terminal.id, body: json(input) },
          });
          return {
            id: result.id,
            terminalId: terminal.id,
            observedAt: input.observedAt,
            observation: input.observation,
            readbackUrl: input.readbackUrl,
            liveRead: input.liveRead,
          };
        },
      );
    });
  }
}
