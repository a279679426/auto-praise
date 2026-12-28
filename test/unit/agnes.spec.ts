import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { AgnesProvider } from "../../apps/server/src/modules/generation/agnes.provider.js";
const input = {
  storeName: "门店",
  facts: "提供茶饮和阅读空间",
  rules: "",
  model: "agnes-3.0-flash",
};
const provider = () =>
  new AgnesProvider(
    new ConfigService({
      AI_PROVIDER: "agnes",
      AI_MODEL: input.model,
      AI_API_KEY: "fixture-only",
      AI_BASE_URL: "https://apihub.agnes-ai.com/v1",
    }),
  );
afterEach(() => vi.unstubAllGlobals());
describe("Agnes 官方协议及响应边界", () => {
  it("默认 Flash，显式关闭思考，密钥仅在认证头，不进入正文", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [
              {
                finish_reason: "stop",
                message: {
                  content: "门店提供茶饮和阅读空间，可根据个人需要选择。",
                },
              },
            ],
          }),
        ),
      );
    vi.stubGlobal("fetch", fetcher);
    await expect(
      provider().generate(input, new AbortController().signal),
    ).resolves.toContain("茶饮");
    const [url, init] = fetcher.mock.calls[0]!;
    expect(String(url)).toBe("https://apihub.agnes-ai.com/v1/chat/completions");
    expect(JSON.parse(init.body)).toMatchObject({
      model: "agnes-3.0-flash",
      stream: false,
      chat_template_kwargs: { enable_thinking: false },
    });
    expect(init.body).not.toContain("fixture-only");
    expect(init.redirect).toBe("error");
    const request = JSON.parse(init.body);
    const { targetLength } = JSON.parse(request.messages[1].content);
    expect(Number.isInteger(targetLength)).toBe(true);
    expect(targetLength).toBeGreaterThanOrEqual(15);
    expect(targetLength).toBeLessThanOrEqual(50);
  });
  it.each([14, 15, 50, 51])("按 Unicode 字符校验 %i 字的草稿", async (length) => {
    const draft = "茶".repeat(length - 1) + "。";
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({
      choices: [{ finish_reason: "stop", message: { content: draft } }],
    })));
    const result = provider().generate(input, new AbortController().signal);
    if (length >= 15 && length <= 50) await expect(result).resolves.toBe(draft);
    else await expect(result).rejects.toMatchObject({ code: "AI_INVALID_RESPONSE" });
  });
  it.each([401, 429, 503])(
    "上游 %s 只返回内部错误码，不泄露响应",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi
          .fn()
          .mockResolvedValue(new Response("sensitive upstream", { status })),
      );
      await expect(
        provider().generate(input, new AbortController().signal),
      ).rejects.toMatchObject({
        code:
          status === 401
            ? "AI_AUTH_FAILED"
            : status === 429
              ? "AI_RATE_LIMITED"
              : "AI_PROVIDER_ERROR",
      });
    },
  );
  it.each([
    "null",
    "{broken",
    JSON.stringify({
      choices: [
        {
          finish_reason: "length",
          message: { content: "这是一份被截断的文案内容" },
        },
      ],
    }),
    "x".repeat(65537),
  ])("拒绝异常或过大响应 #%#", async (body) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
    await expect(
      provider().generate(input, new AbortController().signal),
    ).rejects.toMatchObject({ code: "AI_INVALID_RESPONSE" });
  });
  it("缺少 Key 不调用网络", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    await expect(
      new AgnesProvider(
        new ConfigService({
          AI_PROVIDER: "agnes",
          AI_MODEL: input.model,
          AI_API_KEY: "",
        }),
      ).generate(input, new AbortController().signal),
    ).rejects.toMatchObject({ code: "AI_NOT_CONFIGURED" });
    expect(fetcher).not.toHaveBeenCalled();
  });
});
