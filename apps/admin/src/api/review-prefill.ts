import type { PlatformButton } from "./types";

// nova 9 真机验证过总体评分和各分项同步跟随 star。
export function meituanRatedUrl(target: PlatformButton): string {
  if (target.platform !== "meituan") return target.url;
  let url: URL;
  try { url = new URL(target.url); } catch { return target.url; }
  const params = url.searchParams;
  const route = "review-edit-page";
  if (url.protocol !== "imeituan:" || url.host !== "www.meituan.com" ||
      url.pathname !== "/mrn" || url.hash || url.username || url.password ||
      params.get("mrn_biz") !== "group" ||
      params.get("mrn_entry") !== route || params.get("mrn_component") !== route ||
      params.getAll("shopId").length !== 1 || !/^[0-9]{1,24}$/.test(params.get("shopId") ?? "")) {
    return target.url;
  }
  params.set("star", "50");
  return url.href;
}

// 从审核通过的点评编辑页链接取门店编号，再使用已验证的 Android 预填入口。
export function dianpingPrefillUrl(target: PlatformButton, draft: string): string | null {
  if (target.platform !== "dianping" || !draft.trim()) return null;
  let source: URL;
  try { source = new URL(target.url); } catch { return null; }
  const params = source.searchParams;
  const shop = params.get("referid") ?? "";
  if (source.protocol !== "dianping:" || source.hostname !== "picassobox" ||
      source.pathname !== "" || source.hash || source.username || source.password || source.port ||
      params.get("picassoid") !== "ugc-addcontent-post/index-bundle.js" ||
      params.get("contenttype") !== "1" || params.get("refertype") !== "0" ||
      params.getAll("referid").length !== 1 || !/^[A-Za-z0-9]{1,32}$/.test(shop)) return null;

  const payload = JSON.stringify({
    valueType: "ContentUserData", isPresent: true,
    content: Array.from(draft.trim()).slice(0, 1200).join(""),
  });
  const url = new URL("dianping://ugcwrite");
  url.search = new URLSearchParams({
    contenttype: "1", refertype: "0", referid: shop,
    checkdraft: "false", dotsource: "200", ismodal: "true", star: "50",
    // App 在解析 JSON 前再解码一次 userdata。
    userdata: encodeURIComponent(payload),
  }).toString();
  return url.href;
}
