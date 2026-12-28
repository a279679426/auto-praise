import { describe, expect, it } from "vitest";
import type { PlatformButton } from "./types";
import { meituanRatedUrl } from "./review-prefill";
import { meituanPrefillUrl } from "./meituan-prefill-experiment";

const meituanTarget: PlatformButton = {
  platform: "meituan", label: "美团",
  url: "imeituan://www.meituan.com/mrn?mrn_biz=group&mrn_entry=review-edit-page&mrn_component=review-edit-page&shopId=1772363789",
};

describe("Android Meituan food feedback prefill", () => {
  it("uses the food feedback entry and preserves the current draft with one decoding layer", () => {
    const content = '中文🍲\n& + # ? / = %；引号："测试"';
    const url = new URL(meituanPrefillUrl(meituanTarget, content)!);
    expect(url.protocol).toBe("imeituan:");
    expect(url.host).toBe("www.meituan.com");
    expect(url.searchParams.get("mrn_entry")).toBe("review-main");
    expect(url.searchParams.get("mrn_biz")).toBe("meishi");
    expect(url.searchParams.get("source")).toBe("103");
    expect(url.searchParams.get("content")).toBe(content);
    expect(url.searchParams.get("referid")).toBe("1772363789");
    expect(url.searchParams.get("shopid")).toBe("1772363789");
    expect(url.searchParams.get("scoreValue")).toBe("50");
    expect(url.searchParams.has("userdata")).toBe(false);
    expect(new URL(meituanPrefillUrl(meituanTarget, "修改后的文字")!).searchParams.get("content")).toBe("修改后的文字");
  });

  it.each([
    "invalid-url",
    "https://i.meituan.com/shop/1772363789",
    meituanTarget.url + "&shopId=123",
    meituanTarget.url + "&mrn_biz=other",
    meituanTarget.url + "#fragment",
    meituanTarget.url.replace("1772363789", "1772363789%26shopid%3D123"),
    meituanTarget.url.replace("mrn_entry=review-edit-page", "mrn_entry=other"),
  ])("keeps unsupported or ambiguous source links on the fallback: %s", (url) => {
    expect(meituanPrefillUrl({ ...meituanTarget, url }, "文案")).toBeNull();
  });

  it("keeps the existing rating-only entry and platform/empty-draft fallbacks", () => {
    expect(new URL(meituanRatedUrl(meituanTarget)).searchParams.get("star")).toBe("50");
    expect(new URL(meituanRatedUrl(meituanTarget)).searchParams.get("mrn_entry")).toBe("review-edit-page");
    expect(meituanPrefillUrl({ ...meituanTarget, platform: "dianping" }, "文案")).toBeNull();
    expect(meituanPrefillUrl(meituanTarget, "  ")).toBeNull();
  });
});
