import { session } from "../session";
import type { Page } from "./types";

export const taskLabels = {
  QUEUED: "待领取", ASSIGNED: "已领取", WAITING_TAG: "等待贴卡", PRECHECK: "检查标签",
  WRITING: "写入中", VERIFYING: "读回验证", SUCCEEDED: "写入成功", FAILED: "失败",
  UNKNOWN_RESULT: "待核对", CANCELLED: "已取消", EXPIRED: "已过期",
} as const;
export type TaskStatus = keyof typeof taskLabels;
export const batchLabels = { QUEUED: "待领取", RUNNING: "进行中", PAUSED: "已暂停", COMPLETED: "已结束", CANCELLED: "已取消" } as const;
export interface Terminal {
  id: string;
  name: string;
  storeIds: string[];
  online: boolean;
  nfcEnabled: boolean;
  revoked: boolean;
  sessionEnabled: boolean;
  phase: string;
  version: number;
  lastHeartbeatAt: string | null;
  deviceInfo: { model: string };
}
export interface Task {
  id: string;
  storeId: string;
  terminalId: string;
  targetUrl: string;
  status: TaskStatus;
  writePolicy: "EMPTY_ONLY" | "OVERWRITE";
  cancelRequested: boolean;
  writeAuthorized: boolean;
  slotHeld: boolean;
  expiresAt: string;
  createdAt: string;
  version: number;
}
export interface Batch {
  id: string;
  storeId: string;
  terminalId: string;
  status: keyof typeof batchLabels;
  version: number;
  total: number;
  succeeded: number;
  failed: number;
  unknown: number;
  cancelled: number;
  pending: number;
}
export interface Destination {
  merchantId: string;
  storeId: string;
  terminalId: string;
  writePolicy: Task["writePolicy"];
  overwriteReason?: string;
  expiresAt: string;
}
export interface ImportPreview {
  validationId: string;
  previewHash: string;
  expiresAt: string;
  totalRows: number;
  validRows: number;
  errors: { row: number; message: string }[];
  warnings: { row: number; message: string }[];
  rows?: { sequence: number; targetUrl: string }[];
}
export interface TaskEvidence {
  task: Task;
  attempts: { attemptId: string; events: { eventId: string; eventType: string; occurredAt: string; payload: { readbackUrl?: string; code?: string } }[] }[];
}
export interface RecoveryOption {
  id: string;
  observedAt: string;
  readbackUrl: string;
  matches: boolean;
}
export interface Detection {
  id: string;
  uid: string;
  terminalName: string;
  observedAt: string;
  connected: boolean;
  editable: boolean;
  sessionId: string | null;
  storeIds: string[];
  content: "EMPTY" | "NONEMPTY" | "UNKNOWN";
  capacity: number | null;
  writable: boolean | null;
  readbackUrl: string | null;
}

const prefix = "admin/nfc/";
const list = <T>(resource: string, merchantId: string, page: number, signal?: AbortSignal, filters: Record<string, string> = {}, pageSize = 20) =>
  session.request<Page<T>>(prefix + resource + "?" + new URLSearchParams({ merchantId, page: String(page), pageSize: String(pageSize), ...filters }), { signal });
const post = <T>(path: string, body: object) => session.request<T>(prefix + path, { method: "POST", body: JSON.stringify(body) });
const ref = (resource: string, id: string) => `${resource}/${encodeURIComponent(id)}`;

export const terminals = (merchantId: string, page: number, signal?: AbortSignal, pageSize = 20) => list<Terminal>("terminals", merchantId, page, signal, {}, pageSize);
export const tasks = (merchantId: string, page: number, signal?: AbortSignal, filters?: Record<string, string>, pageSize = 20) => list<Task>("tasks", merchantId, page, signal, filters, pageSize);
export const batches = (merchantId: string, page: number, signal?: AbortSignal, pageSize = 20) => list<Batch>("batches", merchantId, page, signal, {}, pageSize);
export const detections = (merchantId: string, page: number, signal?: AbortSignal, pageSize = 20, filters?: Record<string, string>) => list<Detection>("detections", merchantId, page, signal, filters, pageSize);
export const writeConnectedCard = (uid: string, body: { requestId: string; sessionId: string; storeId: string; targetUrl: string; reason: string }) =>
  post<Task>(ref("cards", uid) + "/write", body);
export const pair = (body: { requestId: string; pairCode: string; merchantId: string; storeIds: string[]; terminalName: string }) => post("pairings/confirm", body);
export const createTask = (body: Destination & { requestId: string; entryId?: string; targetUrl?: string }) => post<Task>("tasks", body);
export const evidence = (id: string, signal?: AbortSignal) => session.request<TaskEvidence>(prefix + ref("tasks", id) + "/evidence", { signal });
export const recoveryOptions = (id: string, signal?: AbortSignal) => session.request<RecoveryOption[]>(prefix + ref("tasks", id) + "/recovery-options", { signal });
export const validateBatch = (file: File, body: Destination & { requestId: string }) => {
  const form = new FormData();
  form.append("metadata", JSON.stringify(body));
  form.append("file", file);
  return session.request<ImportPreview>(prefix + "batches/validate", { method: "POST", body: form });
};
export const confirmBatch = (body: { requestId: string; validationId: string; previewHash: string }) => post<Batch>("batches", body);
export const change = (resource: "tasks" | "terminals" | "batches", id: string, action: string, body: object) => post(ref(resource, id) + "/" + action, body);
