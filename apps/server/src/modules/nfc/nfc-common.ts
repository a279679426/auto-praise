import { HttpException } from '@nestjs/common';
import { Ajv, type ValidateFunction } from 'ajv';
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import type {
  Prisma,
  NfcTerminal,
  NfcTask,
  NfcAttempt,
} from '../../generated/prisma/client.js';
import type { Principal } from '../auth/auth.types.js';
import { schemas } from './nfc-contract.js';
import type { Task, Terminal, TagObservation } from './nfc-contract.js';

export type Tx = Prisma.TransactionClient;
export const now = () => new Date();
export const iso = () => now().toISOString();
export const id = () => randomUUID();
export function fail(code: string, message: string, status = 409): never {
  throw new HttpException({ code, message }, status);
}
export function requireState(
  value: unknown,
  message = '状态已变化，请同步后重试',
): asserts value {
  if (!value) fail('STATE_CONFLICT', message);
}
export const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object')
    return (
      '{' +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ':' + canonical(v))
        .join(',') +
      '}'
    );
  return JSON.stringify(value);
}
export const hash = (value: string) =>
  createHash('sha256').update(value).digest('hex');
export const digest = (value: unknown) => hash(canonical(value));
const validator = new Ajv({
  strict: false,
  allErrors: false,
  validateFormats: true,
});
const addFormats = createRequire(import.meta.url)('ajv-formats') as (
  instance: Ajv,
) => void;
addFormats(validator);
validator.addSchema(
  JSON.parse(
    JSON.stringify({ $id: 'nfc', definitions: schemas }).replaceAll(
      '#/components/schemas/',
      '#/definitions/',
    ),
  ),
);
const validators = new Map<string, ValidateFunction>();
export function check<T>(name: keyof typeof schemas, body: unknown): T {
  let fn = validators.get(name);
  if (!fn) {
    fn = validator.compile({ $ref: `nfc#/definitions/${name}` });
    validators.set(name, fn);
  }
  if (!fn(body)) fail('VALIDATION_ERROR', '请求参数不符合要求', 400);
  return body as T;
}
export const done = (status: string) =>
  ['SUCCEEDED', 'FAILED', 'CANCELLED', 'EXPIRED'].includes(status);
export const adminOnly = (user: Principal) => {
  if (user.role === 'store_operator')
    fail('FORBIDDEN', '没有执行此操作的权限', 403);
};
export async function merchant(
  tx: Tx,
  user: Principal,
  merchantId: string,
  active = true,
) {
  if (user.role !== 'platform_admin' && user.merchantId !== merchantId)
    fail('FORBIDDEN', '无权访问该商家', 403);
  if (
    !(await tx.merchant.findFirst({
      where: {
        id: merchantId,
        ...(active ? { status: 'active' as const } : {}),
      },
    }))
  )
    fail('FORBIDDEN', '商家不可用', 403);
}
export async function store(
  tx: Tx,
  user: Principal,
  merchantId: string,
  storeId: string,
  active = true,
) {
  await merchant(tx, user, merchantId, active);
  if (user.role === 'store_operator' && !user.storeIds.includes(storeId))
    fail('FORBIDDEN', '无权访问该门店', 403);
  if (
    !(await tx.store.findFirst({
      where: {
        id: storeId,
        merchantId,
        ...(active ? { status: 'active' as const } : {}),
      },
    }))
  )
    fail('FORBIDDEN', '门店不可用', 403);
}
export function terminalView(t: NfcTerminal, user?: Principal): Terminal {
  return {
    id: t.id,
    merchantId: t.merchantId,
    storeIds:
      user?.role === 'store_operator'
        ? t.storeIds.filter((v) => user.storeIds.includes(v))
        : t.storeIds,
    name: t.name,
    phase: t.phase as Terminal['phase'],
    online:
      !!t.lastHeartbeatAt && Date.now() - t.lastHeartbeatAt.getTime() < 45000,
    nfcEnabled: t.nfcEnabled,
    foreground: t.foreground,
    sessionEnabled: t.sessionEnabled,
    revoked: t.revoked,
    version: t.version,
    lastHeartbeatAt: t.lastHeartbeatAt?.toISOString() ?? null,
    deviceInfo: t.deviceInfo as Terminal['deviceInfo'],
  };
}
export function taskView(t: NfcTask): Task {
  return {
    id: t.id,
    merchantId: t.merchantId,
    storeId: t.storeId,
    terminalId: t.terminalId,
    entryId: t.entryId,
    batchId: t.batchId,
    sequence: t.sequence,
    targetUrl: t.targetUrl,
    targetDigest: t.targetDigest,
    writePolicy: t.writePolicy as Task['writePolicy'],
    status: t.status as Task['status'],
    version: t.version,
    cancelRequested: t.cancelRequested,
    writeAuthorized: t.writeAuthorized,
    slotHeld: t.slotHeld,
    currentAttemptId: t.currentAttemptId,
    expiresAt: t.expiresAt.toISOString(),
    createdAt: t.createdAt.toISOString(),
  };
}
export async function audit(
  tx: Tx,
  user: Principal,
  action: string,
  target: string,
  merchantId: string,
  details: unknown,
) {
  await tx.auditLog.create({
    data: {
      userId: user.id,
      merchantId,
      action: 'nfc.' + action,
      target,
      after: json(details),
    },
  });
}
export function target(value: string) {
  if (
    value !== value.trim() ||
    // eslint-disable-next-line no-control-regex -- Control characters must not reach NFC URLs.
    /[\s\x00-\x1f\x7f]/u.test(value) ||
    value.length > 2048 ||
    !value.startsWith('https://')
  )
    fail('URL_INVALID', '请输入完整的 HTTPS 网址', 400);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    fail('URL_INVALID', '网址格式不正确', 400);
  }
  if (
    url.username ||
    url.password ||
    url.hash ||
    ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'].includes(url.hostname)
  )
    fail('URL_INVALID', '网址包含不支持的内容', 400);
  // Android NdefRecord.createUri: lowercase scheme; longest NFC Forum URI prefix.
  const prefixes = ['https://www.', 'https://'];
  const prefix = prefixes.find((p) => value.startsWith(p))!;
  const payload = 1 + Buffer.byteLength(value.slice(prefix.length), 'utf8');
  return {
    targetUrl: value,
    targetDigest: hash(value),
    messageSizeBytes: (payload < 256 ? 4 : 7) + payload,
  };
}
export function precheck(
  task: Pick<NfcTask, 'writePolicy' | 'messageSizeBytes'>,
  observation: TagObservation,
  size: number,
) {
  if (observation.readOutcome === 'NOT_NDEF' || !observation.ndefType)
    fail('TAG_NOT_NDEF', '标签不支持 NDEF');
  if (observation.readOutcome !== 'OK')
    fail('TAG_READ_FAILED', '标签尚未通过实时读取');
  if (observation.writable !== true) fail('TAG_READ_ONLY', '标签不可写');
  if (observation.maxSizeBytes === null || size > observation.maxSizeBytes)
    fail('TAG_CAPACITY', '标签容量不足或未知');
  if (
    observation.existingContent === 'UNKNOWN' ||
    observation.recordCount === null
  )
    fail('TAG_CONTENT_UNKNOWN', '无法确认标签内容');
  requireState(size === task.messageSizeBytes, '编码结果不一致');
  if (
    task.writePolicy === 'EMPTY_ONLY' &&
    (observation.existingContent !== 'EMPTY' || observation.recordCount !== 0)
  )
    fail('TAG_NONEMPTY', '标签已有内容，不允许覆盖');
}
export function assignment(task: NfcTask, attempt: NfcAttempt) {
  return {
    task: taskView(task),
    attemptId: attempt.id,
    fencingToken: attempt.fencingToken,
    leaseExpiresAt: attempt.leaseExpiresAt.toISOString(),
  };
}
