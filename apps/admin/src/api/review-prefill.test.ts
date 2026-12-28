import { describe, expect, it } from "vitest";
import type { PlatformButton } from "./types";
import { dianpingPrefillUrl } from "./review-prefill";

const target: PlatformButton = {
  platform: "dianping", label: "大众点评",
  url: "dianping://picassobox?contenttype=1&refertype=0&referid=shop123&picassoid=ugc-addcontent-post%2Findex-bundle.js",
};
describe("Android Dianping prefill", () => {
  it("preserves Chinese, newlines, emoji and URI punctuation through both decoding layers", () => {
    const content = '中文🍲\n& + # ? / = %；引号："测试"';
    const url = new URL(dianpingPrefillUrl(target, content)!);
    const payload = JSON.parse(decodeURIComponent(url.searchParams.get("userdata")!));
    expect(payload.content).toBe(content);
    expect(url.hostname).toBe("ugcwrite");
    expect(url.searchParams.get("referid")).toBe("shop123");
    expect(url.searchParams.get("star")).toBe("50");
    expect(url.searchParams.has("score")).toBe(false);
    expect(url.searchParams.has("scores")).toBe(false);
  });
  it("uses the current edited draft on every call", () => {
    const first = dianpingPrefillUrl(target, "原文");
    const second = dianpingPrefillUrl(target, "用户修改后的文字");
    expect(second).not.toBe(first);
    expect(JSON.parse(decodeURIComponent(new URL(second!).searchParams.get("userdata")!)).content).toBe("用户修改后的文字");
  });
  it.each([
    "https://www.dianping.com/shop/shop123",
    "dianping://shopinfo?referid=shop123",
    target.url.replace("refertype=0", "refertype=1"),
    target.url.replace("shop123", "shop123%26otherShop%3D1"),
    target.url + "&referid=otherShop",
    target.url + "#fragment",
    target.url.replace("index-bundle", "other-bundle"),
    "invalid-url",
  ])("keeps unsupported or ambiguous URLs on the existing fallback: %s", (url) => {
    expect(dianpingPrefillUrl({ ...target, url }, "文案")).toBeNull();
  });
  it("leaves other platforms and empty drafts on the existing fallback", () => {
    expect(dianpingPrefillUrl({ ...target, platform: "meituan" }, "文案")).toBeNull();
    expect(dianpingPrefillUrl(target, "  ")).toBeNull();
  });
  it("limits oversized input without splitting an emoji", () => {
    const url = new URL(dianpingPrefillUrl(target, "🍲".repeat(1201))!);
    expect(JSON.parse(decodeURIComponent(url.searchParams.get("userdata")!)).content).toBe("🍲".repeat(1200));
  });
});
