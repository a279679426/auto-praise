import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigService } from "@nestjs/config";
import { AuthRateLimiter } from "../../apps/server/src/modules/auth/auth-rate-limiter.js";

describe("单实例登录限流", () => {
  afterEach(() => vi.useRealTimers());
  it("同一账号跨 IP 不能绕过限制，窗口到期后恢复", () => {
    vi.useFakeTimers();
    const limiter = new AuthRateLimiter(
      new ConfigService({ AUTH_LOGIN_LIMIT: 2, AUTH_IP_LIMIT: 50 }),
    );
    limiter.consume("login", "ip-a", "user");
    limiter.consume("login", "ip-b", "user");
    expect(() => limiter.consume("login", "ip-c", "user")).toThrow(
      /尝试次数过多/,
    );
    vi.advanceTimersByTime(60001);
    expect(() => limiter.consume("login", "ip-a", "user")).not.toThrow();
  });
  it("同一 IP 更换账号也受到限制", () => {
    const limiter = new AuthRateLimiter(
      new ConfigService({ AUTH_LOGIN_LIMIT: 50, AUTH_IP_LIMIT: 2 }),
    );
    limiter.consume("login", "ip-a", "one");
    limiter.consume("login", "ip-a", "two");
    expect(() => limiter.consume("login", "ip-a", "three")).toThrow();
  });
});
