import type { PlatformButton } from "./types";

// 独立实验入口，不接入公开评价页，不替换原有总体及分项五星流程。
function meituanEditorUrl(target: PlatformButton): URL | null {
  if (target.platform !== "meituan") return null;
  let url: URL;
  try { url = new URL(target.url); } catch { return null; }
  const params = url.searchParams;
  const route = "review-edit-page";
  if (url.protocol !== "imeituan:" || url.host !== "www.meituan.com" ||
      url.pathname !== "/mrn" || url.hash || url.username || url.password ||
      params.get("mrn_biz") !== "group" ||
      params.get("mrn_entry") !== route || params.get("mrn_component") !== route ||
      ["mrn_biz", "mrn_entry", "mrn_component"].some((key) => params.getAll(key).length !== 1) ||
      params.getAll("shopId").length !== 1 || !/^[0-9]{1,24}$/.test(params.get("shopId") ?? "")) {
    return null;
  }
  return url;
}

// 2026-11-25 Android 真机验证：餐饮轻反馈入口接收 content，普通 URL 编码即可。
// scoreValue 只预填总体评分，四个分项仍由用户选择。
export function meituanPrefillUrl(target: PlatformButton, draft: string): string | null {
  if (!draft.trim()) return null;
  const source = meituanEditorUrl(target);
  if (!source) return null;
  const shop = source.searchParams.get("shopId")!;
  const url = new URL("imeituan://www.meituan.com/mrn");
  url.search = new URLSearchParams({
    mrn_biz: "meishi", mrn_entry: "review-main", mrn_component: "review-main",
    source: "103", refertype: "164", referid: shop, shopid: shop, entryId: shop,
    scoreValue: "50", content: draft.trim(),
  }).toString();
  return url.href;
}

