import { session } from "../session";
import type {
  Merchant,
  Store,
  QrEntry,
  Page,
  NameInput,
} from "./types";
export interface StoreUpdateInput {
  name?: string;
  meituanReviewUrl?: string | null;
  dianpingReviewUrl?: string | null;
  defaultPlatform?: "meituan" | "dianping" | null;
}
const list = <T>(resource: string, page: number, signal: AbortSignal | undefined, pageSize: number, filters: Record<string, string>) =>
  session.request<Page<T>>(`admin/${resource}?` + new URLSearchParams({
    page: String(page), pageSize: String(pageSize), ...Object.fromEntries(Object.entries(filters).filter(([, value]) => value)),
  }), { signal });
export const merchants = (page = 1, signal?: AbortSignal, pageSize = 20, filters = {}) =>
  list<Merchant>("merchants", page, signal, pageSize, filters);
export const stores = (page = 1, signal?: AbortSignal, pageSize = 20, filters = {}) =>
  list<Store>("stores", page, signal, pageSize, filters);
export const entries = (page = 1, signal?: AbortSignal, pageSize = 20, filters = {}) =>
  list<QrEntry>("devices", page, signal, pageSize, filters);

export async function allPages<T>(fetcher: (page: number, signal: AbortSignal, pageSize: number) => Promise<Page<T>>, signal: AbortSignal) {
  const first = await fetcher(1, signal, 100);
  const items = [...first.items];
  for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) {
    items.push(...(await fetcher(page, signal, 100)).items);
  }
  return items;
}
export const createMerchant = (input: NameInput) =>
  session.request<Merchant>("admin/merchants", {
    method: "POST",
    body: JSON.stringify(input),
  });
export const createStore = (input: NameInput & { merchantId?: string }) =>
  session.request<Store>("admin/stores", {
    method: "POST",
    body: JSON.stringify(input),
  });
export const updateStore = (id: string, input: StoreUpdateInput) =>
  session.request<Store>(`admin/stores/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
export const entry = (id: string, signal?: AbortSignal) =>
  session.request<QrEntry>(`admin/devices/${encodeURIComponent(id)}`, { signal });
export const storeQr = (storeId: string) =>
  session.request<QrEntry>(`admin/devices/store/${encodeURIComponent(storeId)}`, { method: "POST" });
export const reviewStoreLinks = (id: string, body: { requestId: string; decision: "approved" | "rejected"; reason?: string }) =>
  session.request<Store>(`admin/stores/${encodeURIComponent(id)}/review-links`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
export const changeEntryStatus = (id: string, status: QrEntry["status"]) =>
  session.request<QrEntry>(`admin/devices/${encodeURIComponent(id)}/status`, {
    method: "PATCH",
    body: JSON.stringify({ status }),
  });
export const entryImage = (id: string) =>
  session.request<Blob>(
    `admin/devices/${encodeURIComponent(id)}/qrcode`,
    {},
    true,
  );
