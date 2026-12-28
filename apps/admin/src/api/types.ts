export type Role = "platform_admin" | "merchant_admin" | "store_operator";
export interface User {
  id: string;
  username: string;
  role: Role;
  merchantId: string | null;
  storeIds: string[];
}
export interface Tokens {
  accessToken: string;
  user: User;
}
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  summary?: { total: number; active: number; disabled: number };
}
export interface Merchant {
  id: string;
  name: string;
  status: "active" | "disabled";
  updatedAt?: string;
  storeCount?: number;
}
export type Platform = "meituan" | "dianping";
export interface Store extends Merchant {
  merchantId: string;
  qrEntryId?: string | null;
  merchantName?: string;
  meituanReviewUrl?: string | null;
  reviewLinkRequest?: {
    id: string;
    status: "pending" | "approved" | "rejected";
    reason: string | null;
    meituanReviewUrl: string | null;
    dianpingReviewUrl: string | null;
    defaultPlatform: "meituan" | "dianping" | null;
    submittedAt: string;
  } | null;
  dianpingReviewUrl?: string | null;
  defaultPlatform?: Platform | null;
}
export interface PlatformButton {
  platform: Platform;
  label: string;
  url: string;
}
export interface QrEntry extends Merchant {
  platforms?: PlatformButton[];
  defaultPlatform?: Platform | null;
  generationEnabled: boolean;
  deviceNo: string;
  storeId: string;
  storeName: string;
  url: string;
  access: "local" | "network" | "public";
  createdAt: string;
}
export interface NameInput {
  name: string;
  requestId: string;
}
