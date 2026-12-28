import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Principal } from '../auth/auth.types.js';
import type { Prisma, NfcTask } from '../../generated/prisma/client.js';
import type {
  TaskInput,
  ReasonAction,
  Resolution,
  DetectionReport,
  TagObservation,
  ImportMetadata,
  BatchConfirm,
  EmptyAction,
} from './nfc-contract.js';
import { NfcStore } from './nfc-store.js';
import { NfcIdentity } from './nfc-identity.js';
import { NfcExecution } from './nfc-execution.js';
import {
  adminOnly,
  audit,
  check,
  digest,
  done,
  fail,
  id,
  json,
  merchant,
  now,
  requireState,
  store,
  target,
  taskView,
  terminalView,
  type Tx,
} from './nfc-common.js';
import { parseImport } from './nfc-import.js';

interface Query {
  page: number;
  pageSize: number;
  merchantId: string;
  terminalId?: string;
  batchId?: string;
  status?: string;
  search?: string;
  connection?: 'connected' | 'disconnected';
}

function recoveryUrl(
  report: DetectionReport,
  before: TagObservation | null,
  start: Date,
  current: number,
) {
  const observed = Date.parse(report.observedAt);
  return report.purpose !== 'DETECTION' &&
    report.liveRead &&
    observed >= start.getTime() &&
    current - observed < 300000 &&
    report.observation.readOutcome === 'OK' &&
    report.recordsTotal === 1 &&
    report.uriRecordCount === 1 &&
    !!before &&
    (before.uid ? before.uid === report.observation.uid : report.observation.sampleLabel === before.sampleLabel)
    ? report.readbackUrl
    : null;
}
@Injectable()
export class NfcAdmin {
  constructor(
    private readonly data: NfcStore,
    private readonly identity: NfcIdentity,
    private readonly execution: NfcExecution,
    private readonly config: ConfigService,
  ) {}
  private async notify(tx: Tx, terminalId: string) {
    await tx.nfcTerminal.update({
      where: { id: terminalId },
      data: { version: { increment: 1 } },
    });
  }
  query(user: Principal, input: Record<string, unknown>, kind: string): Query {
    const allowed = [
      'page',
      'pageSize',
      'merchantId',
      ...(kind === 'tasks'
        ? ['terminalId', 'batchId', 'status']
        : kind === 'batches'
          ? ['terminalId']
          : kind === 'detections' ? ['search', 'connection'] : []),
    ];
    if (
      Object.keys(input).some((k) => !allowed.includes(k)) ||
      Object.values(input).some((v) => typeof v !== 'string')
    )
      fail('VALIDATION_ERROR', '查询参数不符合要求', 400);
    const page = Number(input.page ?? 1),
      pageSize = Number(input.pageSize ?? 20);
    const values = input as Record<string, string | undefined>;
    const merchantId = values.merchantId ?? user.merchantId ?? '';
    if (
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > 100000 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > 100 ||
      !merchantId ||
      Object.entries(input).some(
        ([k, v]) =>
          !['page', 'pageSize'].includes(k) &&
          k !== 'search' &&
          !/^[A-Za-z0-9_-]{1,64}$/.test(String(v)),
      )
    )
      fail('VALIDATION_ERROR', '请指定有效商家与分页参数', 400);
    if (input.status) check('TaskStatus', input.status);
    if ((values.search?.length ?? 0) > 100 ||
        (values.connection && values.connection !== 'connected' && values.connection !== 'disconnected'))
      fail('VALIDATION_ERROR', '卡片筛选条件无效', 400);
    return {
      page,
      pageSize,
      merchantId,
      search: values.search?.trim(),
      connection: values.connection as Query['connection'],
      ...(values.terminalId ? { terminalId: values.terminalId } : {}),
      ...(values.batchId ? { batchId: values.batchId } : {}),
      ...(values.status ? { status: values.status } : {}),
    };
  }
  private async task(tx: Tx, user: Principal, taskId: string) {
    const task = await tx.nfcTask.findUnique({ where: { id: taskId } });
    if (!task) fail('NOT_FOUND', '任务不存在', 404);
    await store(tx, user, task.merchantId, task.storeId, false);
    return task;
  }
  private async batch(tx: Tx, user: Principal, batchId: string) {
    const b = await tx.nfcBatch.findUnique({ where: { id: batchId } });
    if (!b) fail('NOT_FOUND', '批次不存在', 404);
    await store(tx, user, b.merchantId, b.storeId, false);
    return b;
  }
  private async batchView(tx: Tx, batchId: string) {
    const b = await tx.nfcBatch.findUniqueOrThrow({ where: { id: batchId } });
    const groups = await tx.nfcTask.groupBy({
      by: ['status'],
      where: { batchId },
      _count: { _all: true },
    });
    const count = (s: string) =>
      groups.find((g) => g.status === s)?._count._all ?? 0;
    const total = groups.reduce((n, g) => n + g._count._all, 0);
    const succeeded = count('SUCCEEDED'),
      failed = count('FAILED') + count('EXPIRED'),
      unknown = count('UNKNOWN_RESULT'),
      cancelled = count('CANCELLED');
    return {
      id: b.id,
      merchantId: b.merchantId,
      storeId: b.storeId,
      terminalId: b.terminalId,
      status: b.status,
      total,
      succeeded,
      failed,
      unknown,
      cancelled,
      pending: total - succeeded - failed - unknown - cancelled,
      version: b.version,
    };
  }
  async list(
    user: Principal,
    kind: 'terminals' | 'tasks' | 'batches',
    query: Record<string, unknown>,
  ) {
    const q = this.query(user, query, kind);
    return this.data.transaction(async (tx) => {
      await merchant(tx, user, q.merchantId, false);
      const restricted = user.role === 'store_operator';
      const paging = { skip: (q.page - 1) * q.pageSize, take: q.pageSize };
      let total: number;
      let items: unknown[];
      if (kind === 'terminals') {
        const where: Prisma.NfcTerminalWhereInput = {
          merchantId: q.merchantId,
          retentionPurged: false,
          ...(restricted ? { storeIds: { hasSome: user.storeIds } } : {}),
        };
        const rows = await tx.nfcTerminal.findMany({
          where,
          ...paging,
          orderBy: { createdAt: 'desc' },
        });
        total = await tx.nfcTerminal.count({ where });
        items = rows.map((t) => terminalView(t, user));
      } else if (kind === 'tasks') {
        const where: Prisma.NfcTaskWhereInput = {
          merchantId: q.merchantId,
          ...(restricted ? { storeId: { in: user.storeIds } } : {}),
          ...(q.terminalId ? { terminalId: q.terminalId } : {}),
          ...(q.batchId ? { batchId: q.batchId } : {}),
          ...(q.status ? { status: q.status } : {}),
        };
        const rows = await tx.nfcTask.findMany({
          where,
          ...paging,
          orderBy: [{ createdAt: 'desc' }, { sequence: 'asc' }],
        });
        total = await tx.nfcTask.count({ where });
        items = rows.map(taskView);
      } else {
        const where: Prisma.NfcBatchWhereInput = {
          merchantId: q.merchantId,
          ...(restricted ? { storeId: { in: user.storeIds } } : {}),
          ...(q.terminalId ? { terminalId: q.terminalId } : {}),
        };
        const rows = await tx.nfcBatch.findMany({
          where,
          ...paging,
          orderBy: { createdAt: 'desc' },
        });
        total = await tx.nfcBatch.count({ where });
        items = await Promise.all(rows.map((b) => this.batchView(tx, b.id)));
      }
      return { items, total, page: q.page, pageSize: q.pageSize };
    });
  }
  async detail(user: Principal, kind: string, resourceId: string) {
    return this.data.transaction(async (tx) => {
      if (kind === 'terminals')
        return terminalView(
          await this.identity.visible(tx, user, resourceId),
          user,
        );
      if (kind === 'batches') {
        await this.batch(tx, user, resourceId);
        return this.batchView(tx, resourceId);
      }
      const task = await this.task(tx, user, resourceId);
      await this.execution.refresh(
        tx,
        await tx.nfcTerminal.findUniqueOrThrow({
          where: { id: task.terminalId },
        }),
      );
      const current = await tx.nfcTask.findUniqueOrThrow({
        where: { id: task.id },
      });
      if (kind === 'evidence') {
        const attempts = await tx.nfcAttempt.findMany({
          where: { taskId: task.id },
          include: { events: { orderBy: { sequence: 'asc' } } },
          orderBy: { createdAt: 'asc' },
        });
        return {
          task: taskView(current),
          attempts: attempts.map((a) => ({
            attemptId: a.id,
            fencingToken: a.fencingToken,
            events: a.events.map((e) => e.envelope),
          })),
        };
      }
      return taskView(current);
    });
  }

  async recoveryOptions(user: Principal, taskId: string) {
    adminOnly(user);
    return this.data.transaction(async (tx) => {
      const task = await this.task(tx, user, taskId);
      if (
        task.status !== 'UNKNOWN_RESULT' ||
        !task.slotHeld ||
        !task.currentAttemptId
      )
        return [];
      const attempt = await tx.nfcAttempt.findUniqueOrThrow({
        where: { id: task.currentAttemptId },
      });
      const before = attempt.observation as TagObservation | null;
      if (!before) return [];
      const start = attempt.permitIssuedAt ?? attempt.createdAt;
      const current = Date.now();
      const proofs = await tx.nfcDetection.findMany({
        where: {
          resolvedAttemptId: null,
          createdAt: {
            gte: new Date(Math.max(start.getTime(), current - 300000)),
          },
          terminal: {
            merchantId: task.merchantId,
            storeIds: { has: task.storeId },
          },
          AND: [
            {
              body: {
                path: ['observation', 'sampleLabel'],
                equals: before.sampleLabel,
              },
            },
            ...(before.uid
              ? [{ body: { path: ['observation', 'uid'], equals: before.uid } }]
              : []),
          ],
        },
        select: { id: true, body: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });
      return proofs.flatMap((proof) => {
        const report = proof.body as DetectionReport;
        const readbackUrl = recoveryUrl(report, before, start, current);
        return readbackUrl
          ? [
              {
                id: proof.id,
                readbackUrl,
                observedAt: report.observedAt,
                matches: readbackUrl === task.targetUrl,
              },
            ]
          : [];
      });
    });
  }

  private async prepare(tx: Tx, user: Principal, input: TaskInput) {
    await store(tx, user, input.merchantId, input.storeId);
    const t = await this.identity.visible(tx, user, input.terminalId);
    requireState(
      !t.revoked &&
        t.merchantId === input.merchantId &&
        t.storeIds.includes(input.storeId),
      '终端未授权该门店',
    );
    if (input.writePolicy === 'OVERWRITE') {
      adminOnly(user);
      requireState(input.overwriteReason?.trim(), '请填写覆盖原因');
    }
    requireState(new Date(input.expiresAt) > now(), '任务期限已过');
    let url = input.targetUrl;
    if (input.entryId) {
      const entry = await tx.device.findFirst({
        where: {
          id: input.entryId,
          merchantId: input.merchantId,
          storeId: input.storeId,
          type: 'qr',
          status: 'active',
        },
      });
      if (!entry) fail('FORBIDDEN', '入口不可用或不属于该门店', 403);
      url = new URL(
        '/t/' + entry.entryCode,
        this.config.getOrThrow<string>('APP_BASE_URL'),
      ).href;
    } else adminOnly(user);
    return {
      ...target(url!),
      merchantId: input.merchantId,
      storeId: input.storeId,
      terminalId: input.terminalId,
      entryId: input.entryId ?? null,
      writePolicy: input.writePolicy,
      overwriteReason: input.overwriteReason ?? null,
      expiresAt: new Date(input.expiresAt),
    };
  }
  async createTask(user: Principal, input: TaskInput) {
    return this.data.transaction(async (tx) => {
      await store(tx, user, input.merchantId, input.storeId);
      return this.data.once(
        tx,
        user.id,
        'task.create',
        input.requestId,
        input,
        async () => {
          const payload = await this.prepare(tx, user, input);
          const task = await tx.nfcTask.create({
            data: { id: id(), ...payload },
          });
          await this.notify(tx, task.terminalId);
          await audit(tx, user, 'task.create', task.id, task.merchantId, {
            terminalId: task.terminalId,
            storeId: task.storeId,
            writePolicy: task.writePolicy,
            targetDigest: task.targetDigest,
            overwriteReason: task.overwriteReason,
          });
          return taskView(task);
        },
      );
    });
  }
  async changeTask(
    user: Principal,
    taskId: string,
    action: 'cancel' | 'retry',
    input: ReasonAction,
  ) {
    return this.data.transaction(async (tx) => {
      await this.task(tx, user, taskId);
      return this.data.once(
        tx,
        user.id,
        'task.' + action + ':' + taskId,
        input.requestId,
        input,
        async () => {
          const task = await this.task(tx, user, taskId);
          requireState(
            task.version === input.expectedVersion && input.reason.trim(),
          );
          if (action === 'retry') {
            requireState(!task.cardSessionId, '连接已结束，请重新读卡并修改');
            await store(tx, user, task.merchantId, task.storeId);
            requireState(
              ['FAILED', 'CANCELLED', 'EXPIRED'].includes(task.status) &&
                !task.slotHeld,
              '任务结果或标签移除尚未确认',
            );
            if (task.writePolicy === 'OVERWRITE') adminOnly(user);
            requireState(task.expiresAt > now(), '任务已过期，请创建新任务');
            const t = await this.identity.visible(tx, user, task.terminalId);
            requireState(!t.revoked && t.storeIds.includes(task.storeId));
            if (task.batchId)
              requireState(
                (await this.batch(tx, user, task.batchId)).status !==
                  'CANCELLED',
                '已取消批次不能重试',
              );
            await tx.nfcTask.update({
              where: { id: task.id },
              data: {
                status: 'QUEUED',
                currentAttemptId: null,
                writeAuthorized: false,
                cancelRequested: false,
                version: { increment: 1 },
              },
            });
          } else await this.cancel(tx, task);
          await this.notify(tx, task.terminalId);
          await this.execution.touchBatch(tx, task.batchId);
          await audit(tx, user, 'task.' + action, task.id, task.merchantId, {
            reason: input.reason,
          });
          return taskView(
            await tx.nfcTask.findUniqueOrThrow({ where: { id: task.id } }),
          );
        },
      );
    });
  }
  private async cancel(tx: Tx, task: NfcTask) {
    requireState(
      !done(task.status) && task.status !== 'UNKNOWN_RESULT',
      '任务已结束或需要核对',
    );
    await tx.nfcTask.update({
      where: { id: task.id },
      data: {
        cancelRequested: true,
        ...(!task.writeAuthorized ? { status: 'CANCELLED' } : {}),
        version: { increment: 1 },
      },
    });
    if (task.currentAttemptId && !task.writeAuthorized)
      await tx.nfcAttempt.update({
        where: { id: task.currentAttemptId },
        data: { resultAck: true },
      });
  }
  async resolve(user: Principal, taskId: string, input: Resolution) {
    adminOnly(user);
    return this.data.transaction(async (tx) => {
      await this.task(tx, user, taskId);
      return this.data.once(
        tx,
        user.id,
        'task.resolve:' + taskId,
        input.requestId,
        input,
        async () => {
          const task = await this.task(tx, user, taskId);
          requireState(
            task.version === input.expectedVersion &&
              task.status === 'UNKNOWN_RESULT' &&
              task.currentAttemptId &&
              input.reason.trim(),
          );
          const t = await tx.nfcTerminal.findUniqueOrThrow({
            where: { id: task.terminalId },
          });
          const a = await tx.nfcAttempt.findUniqueOrThrow({
            where: { id: task.currentAttemptId! },
          });
          requireState(
            t.revoked ||
              (!t.sessionEnabled &&
                ['STOPPED', 'PAUSED'].includes(t.phase) &&
                t.lastHeartbeatAt &&
                t.lastHeartbeatAt.getTime() >=
                  (a.permitIssuedAt ?? a.createdAt).getTime() &&
                Date.now() - t.lastHeartbeatAt.getTime() < 45000),
            '请先停止原终端工作台或撤销终端',
          );
          let status = 'UNKNOWN_RESULT';
          if (input.action !== 'quarantine') {
            const proof = await tx.nfcDetection.findUnique({
              where: { id: input.detectionId! },
            });
            requireState(
              proof &&
                !proof.resolvedAttemptId &&
                proof.createdAt >= (a.permitIssuedAt ?? a.createdAt) &&
                Date.now() - proof.createdAt.getTime() < 300000,
              '需提供新的独立读回记录',
            );
            const reader = await tx.nfcTerminal.findUniqueOrThrow({
              where: { id: proof!.terminalId },
            });
            requireState(
              reader.merchantId === task.merchantId &&
                reader.storeIds.includes(task.storeId),
            );
            const readbackUrl = recoveryUrl(
              proof!.body as DetectionReport,
              a.observation as TagObservation | null,
              a.permitIssuedAt ?? a.createdAt,
              Date.now(),
            );
            requireState(readbackUrl, '原标签读回证据不完整');
            requireState(
              (readbackUrl === task.targetUrl) ===
                (input.action === 'reconcile_matched'),
              '核对结果与请求不一致',
            );
            status =
              input.action === 'reconcile_matched' ? 'SUCCEEDED' : 'FAILED';
            await tx.nfcDetection.update({
              where: { id: proof!.id },
              data: { resolvedAttemptId: a.id },
            });
          }
          const next = await tx.nfcTask.update({
            where: { id: task.id },
            data: { status, version: { increment: 1 } },
          });
          await tx.nfcAttempt.update({
            where: { id: a.id },
            data: {
              retired: true,
              removed: true,
              slotHeld: false,
              slotKey: null,
              startBefore: now(),
              resultAck: status !== 'UNKNOWN_RESULT',
            },
          });
          await this.execution.release(tx, t.id, next, a);
          await tx.nfcTerminal.update({
            where: { id: t.id },
            data: {
              fencingToken: { increment: 1 },
              sessionEnabled: false,
              phase: 'STOPPED',
            },
          });
          await audit(tx, user, 'task.resolve', task.id, task.merchantId, {
            action: input.action,
            reason: input.reason,
            detectionId: input.detectionId ?? null,
          });
          await this.execution.touchBatch(tx, task.batchId);
          return taskView(
            await tx.nfcTask.findUniqueOrThrow({ where: { id: task.id } }),
          );
        },
      );
    });
  }
  async validate(
    user: Principal,
    metadata: ImportMetadata,
    file: { originalname: string; buffer: Buffer },
  ) {
    if (metadata.writePolicy === 'OVERWRITE') adminOnly(user);
    const rows = await parseImport(file);
    return this.data.transaction(async (tx) => {
      await store(tx, user, metadata.merchantId, metadata.storeId);
      return this.data.once(
        tx,
        user.id,
        'batch.validate',
        metadata.requestId,
        { metadata, fileDigest: digest(file.buffer.toString('base64')) },
        async () => {
          const errors: { row: number; code: string; message: string }[] = [];
          const warnings: { row: number; code: string; message: string }[] = [];
          const prepared: (Awaited<ReturnType<NfcAdmin['prepare']>> & {
            sequence: number;
          })[] = [];
          const sequences = new Set<number>(),
            urls = new Set<string>();
          for (let index = 0; index < rows.length; index++) {
            const row = rows[index];
            const sequence = row.sequence?.trim()
              ? Number(row.sequence)
              : index;
            try {
              if (
                !Number.isSafeInteger(sequence) ||
                sequence < 0 ||
                sequences.has(sequence)
              )
                fail('IMPORT_INVALID', '顺序编号无效或重复', 400);
              sequences.add(sequence);
              const input = check<TaskInput>('TaskInput', {
                ...metadata,
                ...(row.entryId ? { entryId: row.entryId } : {}),
                ...(row.url ? { targetUrl: row.url } : {}),
              });
              const value = await this.prepare(tx, user, input);
              if (urls.has(value.targetUrl))
                warnings.push({
                  row: index + 2,
                  code: 'DUPLICATE_URL',
                  message: '网址重复，将保留为独立任务',
                });
              urls.add(value.targetUrl);
              prepared.push({ ...value, sequence });
            } catch {
              errors.push({
                row: index + 2,
                code: 'IMPORT_INVALID',
                message: '请检查网址、入口归属、写入策略与顺序编号',
              });
            }
          }
          const validationId = id();
          const expiresAt = new Date(Date.now() + 600000).toISOString();
          const previewHash = digest({ metadata, prepared, errors });
          const preview = {
            validationId,
            previewHash,
            expiresAt,
            totalRows: rows.length,
            validRows: prepared.length,
            rows: prepared
              .slice(0, 50)
              .map(({ sequence, targetUrl }) => ({ sequence, targetUrl })),
            errors,
            warnings,
          };
          await tx.nfcImport.create({
            data: {
              id: validationId,
              userId: user.id,
              merchantId: metadata.merchantId,
              storeId: metadata.storeId,
              terminalId: metadata.terminalId,
              previewHash,
              expiresAt: new Date(expiresAt),
              metadata: json(metadata),
              rows: json(prepared),
              errors: json(errors),
              preview: json(preview),
            },
          });
          return preview;
        },
      );
    });
  }
  async confirmBatch(user: Principal, input: BatchConfirm) {
    return this.data.transaction(async (tx) => {
      const preview = await tx.nfcImport.findUnique({
        where: { id: input.validationId },
      });
      requireState(preview?.userId === user.id, '预检不存在或不可访问');
      await store(tx, user, preview!.merchantId, preview!.storeId);
      return this.data.once(
        tx,
        user.id,
        'batch.create',
        input.requestId,
        input,
        async () => {
          requireState(
            preview!.expiresAt > now() &&
              preview!.previewHash === input.previewHash &&
              Array.isArray(preview!.errors) &&
              preview!.errors.length === 0,
            '预检已过期或仍有错误',
          );
          // A preview is consumable once, even when another requestId is used.
          const existing = await tx.nfcBatch.findUnique({
            where: { id: preview!.id },
          });
          if (existing) fail('IDEMPOTENCY_CONFLICT', '预检已创建批次');
          const metadata = preview!.metadata as ImportMetadata;
          const rows = preview!.rows as unknown as (Record<string, unknown> & {
            targetUrl: string;
            entryId: string | null;
            sequence: number;
          })[];
          const created = await tx.nfcBatch.create({
            data: {
              id: preview!.id,
              merchantId: metadata.merchantId,
              storeId: metadata.storeId,
              terminalId: metadata.terminalId,
            },
          });
          for (const row of rows) {
            const payload = await this.prepare(tx, user, {
              ...metadata,
              ...(row.entryId
                ? { entryId: row.entryId }
                : { targetUrl: row.targetUrl }),
            });
            requireState(
              payload.targetUrl === row.targetUrl,
              '业务入口已变化，请重新预检',
            );
            await tx.nfcTask.create({
              data: {
                id: id(),
                ...payload,
                batchId: created.id,
                sequence: row.sequence,
              },
            });
          }
          await this.notify(tx, created.terminalId);
          await audit(
            tx,
            user,
            'batch.create',
            created.id,
            created.merchantId,
            { total: rows.length, previewHash: input.previewHash },
          );
          return this.batchView(tx, created.id);
        },
      );
    });
  }
  async changeBatch(
    user: Principal,
    batchId: string,
    action: 'pause' | 'resume' | 'cancel',
    input: EmptyAction | ReasonAction,
  ) {
    return this.data.transaction(async (tx) => {
      await this.batch(tx, user, batchId);
      return this.data.once(
        tx,
        user.id,
        'batch.' + action + ':' + batchId,
        input.requestId,
        input,
        async () => {
          const batch = await this.batch(tx, user, batchId);
          requireState(
            batch.version === input.expectedVersion &&
              !['COMPLETED', 'CANCELLED'].includes(batch.status),
          );
          if (action === 'resume') {
            requireState(batch.status === 'PAUSED');
            await store(tx, user, batch.merchantId, batch.storeId);
          }
          if (action === 'cancel') {
            const tasks = await tx.nfcTask.findMany({
              where: {
                batchId,
                status: {
                  notIn: [
                    'SUCCEEDED',
                    'FAILED',
                    'CANCELLED',
                    'EXPIRED',
                    'UNKNOWN_RESULT',
                  ],
                },
              },
            });
            for (const task of tasks) await this.cancel(tx, task);
          }
          await tx.nfcBatch.update({
            where: { id: batchId },
            data: {
              status:
                action === 'pause'
                  ? 'PAUSED'
                  : action === 'resume'
                    ? 'RUNNING'
                    : 'CANCELLED',
              version: { increment: 1 },
            },
          });
          await this.notify(tx, batch.terminalId);
          await audit(
            tx,
            user,
            'batch.' + action,
            batchId,
            batch.merchantId,
            'reason' in input ? { reason: input.reason } : {},
          );
          return this.batchView(tx, batchId);
        },
      );
    });
  }
}
