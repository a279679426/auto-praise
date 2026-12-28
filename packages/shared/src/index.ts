export type Role = "platform_admin" | "merchant_admin" | "store_operator";

export type UserStatus = "active" | "disabled";

export type MerchantStatus = "active" | "disabled";

export type StoreStatus = "active" | "disabled";

export type ProductType = "product" | "package";

export type ProductSource = "manual" | "import" | "platform_sync";

export type ProductStatus = "active" | "inactive";

export type DraftStatus = "draft" | "approved" | "enabled" | "disabled";

export type DeviceType = "nfc" | "qr";

export type DeviceStatus = "active" | "disabled";

export type Platform = "meituan" | "dianping";

export type EventType = "entry_view" | "copy_success" | "jump_click";

export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
  trace_id?: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface Merchant {
  id: string;
  name: string;
  status: MerchantStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Store {
  id: string;
  merchantId: string;
  name: string;
  meituanStoreId?: string | null;
  dianpingStoreId?: string | null;
  defaultPlatform?: Platform | null;
  status: StoreStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  merchantId: string;
  storeId: string;
  bizCode: string;
  name: string;
  type: ProductType;
  spec?: string | null;
  price?: number | null;
  status: ProductStatus;
  source: ProductSource;
  platform?: Platform | null;
  platformProductId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReviewDraft {
  id: string;
  merchantId: string;
  storeId: string;
  productId?: string | null;
  platform: Platform;
  content: string;
  status: DraftStatus;
  version: number;
  approvedBy?: string | null;
  approvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Device {
  id: string;
  deviceNo: string;
  merchantId: string;
  storeId: string;
  type: DeviceType;
  entryCode: string;
  draftId?: string | null;
  status: DeviceStatus;
  sourceLabel?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicEntry {
  storeName: string;
  content: string;
  platform: Platform;
  defaultPlatform?: Platform | null;
  buttons: Array<{ platform: Platform; url: string; label: string }>;
  backupUrl?: string | null;
}
