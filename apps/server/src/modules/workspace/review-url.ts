import { BadRequestException } from "@nestjs/common";

export type ReviewPlatform = "meituan" | "dianping";

const PLATFORM_LABEL: Record<ReviewPlatform, string> = {
  meituan: "美团",
  dianping: "大众点评",
};

const MEITUAN_REVIEW_ROUTE = {
  mrn_biz: "group",
  mrn_entry: "review-edit-page",
  mrn_component: "review-edit-page",
};

function isMeituanReviewEditor(url: URL): boolean {
  if (url.host !== "www.meituan.com" || url.pathname !== "/mrn" || url.hash) return false;
  const params = url.searchParams;
  const keys = [...params.keys()];
  const shopId = params.get("shopId") ?? "";
  const allowed = new Map(Object.entries({
    ...MEITUAN_REVIEW_ROUTE, shopId, entryId: shopId, referId: shopId, referid: shopId,
    referType: "164", refertype: "164", source: "101", isOreo: "true", bu_type: "food",
  }));
  return new Set(keys).size === keys.length &&
    /^[0-9]{1,24}$/.test(shopId) &&
    Object.entries(MEITUAN_REVIEW_ROUTE).every(([key, value]) => params.get(key) === value) &&
    [...params].every(([key, value]) => allowed.get(key) === value);
}

function isDianpingReviewEditor(url: URL): boolean {
  if (url.host !== "picassobox" || url.pathname !== "" || url.hash) return false;
  const params = url.searchParams;
  const referid = params.get("referid") ?? "";
  const expected = {
    contenttype: "1", food: "1", refertype: "0", checkdraft: "true",
    ismodal: "true", referid, dotsource: "200",
    picassoid: "ugc-addcontent-post/index-bundle.js", loadstrategy: "1",
    present: "true", isShowLoading: "false", notitlebar: "1", needLogin: "true",
    isshowloading: "true", divaminversion: "1.1.1137", disabledroplet: "true",
  };
  const entries = Object.entries(expected);
  return /^[A-Za-z0-9]{1,32}$/.test(referid) && [...params].length === entries.length &&
    entries.every(([key, value]) => params.getAll(key).length === 1 && params.get(key) === value);
}

/** 校验链接格式，不主动访问链接。空值表示未配置。 */
export function normalizeReviewUrl(input: unknown, platform?: ReviewPlatform): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim();
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new BadRequestException("请填写完整的 HTTP、HTTPS 网址或对应平台的评价页直达链接");
  }
  if (url.username || url.password) {
    throw new BadRequestException("评价链接不能包含账号信息");
  }
  if (platform === "meituan" && url.protocol === "imeituan:") {
    if (!isMeituanReviewEditor(url)) throw new BadRequestException("美团直达链接仅支持指定店铺的评价编辑页");
    return url.href;
  }
  if (platform === "dianping" && url.protocol === "dianping:") {
    if (!isDianpingReviewEditor(url)) throw new BadRequestException("大众点评直达链接仅支持已验证的店铺评价编辑页格式");
    return url.href;
  }
  if (!/^https?:\/\//i.test(value))
    throw new BadRequestException("请填写完整的 HTTP、HTTPS 网址或对应平台的评价页直达链接");
  return value;
}

export interface PlatformButton {
  platform: ReviewPlatform;
  label: string;
  url: string;
}

/** 根据门店配置生成公开页按钮，默认平台优先，未配置平台不出现。 */
export function buildPlatformButtons(
  store: {
    meituanReviewUrl?: string | null;
    dianpingReviewUrl?: string | null;
    defaultPlatform?: ReviewPlatform | null;
  },
): PlatformButton[] {
  const candidates: Array<{ platform: ReviewPlatform; url: string | null }> = [
    { platform: "meituan", url: store.meituanReviewUrl ?? null },
    { platform: "dianping", url: store.dianpingReviewUrl ?? null },
  ];
  const buttons: PlatformButton[] = [];
  for (const candidate of candidates) {
    const normalized = normalizeOptional(candidate.url, candidate.platform);
    if (normalized) {
      buttons.push({
        platform: candidate.platform,
        label: PLATFORM_LABEL[candidate.platform],
        url: normalized,
      });
    }
  }
  if (store.defaultPlatform) {
    buttons.sort((a, b) => {
      if (a.platform === store.defaultPlatform) return -1;
      if (b.platform === store.defaultPlatform) return 1;
      return 0;
    });
  }
  return buttons;
}

function normalizeOptional(url: string | null, platform: ReviewPlatform) {
  if (!url) return null;
  try {
    return normalizeReviewUrl(url, platform);
  } catch {
    return null;
  }
}
