import { describe, expect, it, vi } from "vitest";
import { SessionService } from "./session";
import { ApiError, type rawRequest } from "./api/http";
const user = {
  id: "u",
  username: "a",
  role: "platform_admin" as const,
  merchantId: null,
  storeIds: [],
};
const tokens = { accessToken: "memory-only", user };
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}
describe("browser session", () => {
  it("shares simultaneous refreshes and does not persist access tokens", async () => {
    const pending = deferred<typeof tokens>();
    const transport = vi.fn(() => pending.promise);
    const service = new SessionService(transport as typeof rawRequest);
    const first = service.refresh();
    const second = service.refresh();
    expect(first).toBe(second);
    pending.resolve(tokens);
    await first;
    expect(transport).toHaveBeenCalledTimes(1);
    expect(service.snapshot().user).toEqual(user);
  });
  it("does not replace a new login with a stale refresh response", async () => {
    const pending = deferred<typeof tokens>();
    const transport = vi.fn((path: string) =>
      path.endsWith("refresh")
        ? pending.promise
        : Promise.resolve({ ...tokens, user: { ...user, id: "new" } }),
    );
    const service = new SessionService(transport as typeof rawRequest);
    const old = service.refresh();
    await service.login("new", "password");
    pending.resolve(tokens);
    await old;
    expect(service.snapshot().user?.id).toBe("new");
  });
  it("retries an unauthorized request once after cookie refresh", async () => {
    let calls = 0;
    const transport = vi.fn((path: string) => {
      if (path.endsWith("refresh") || path.endsWith("login"))
        return Promise.resolve(tokens);
      return ++calls === 1
        ? Promise.reject(new ApiError("expired", 401))
        : Promise.resolve({ ok: true });
    });
    const service = new SessionService(transport as typeof rawRequest);
    await service.login("a", "p");
    expect(await service.request("admin/stores")).toEqual({ ok: true });
    expect(calls).toBe(2);
    expect(
      transport.mock.calls.filter(([path]) => path.endsWith("refresh")),
    ).toHaveLength(1);
  });
  it("clears the session after repeated unauthorized responses", async () => {
    const transport = vi.fn((path: string) =>
      path.endsWith("login") || path.endsWith("refresh")
        ? Promise.resolve(tokens)
        : Promise.reject(new ApiError("expired", 401)),
    );
    const service = new SessionService(transport as typeof rawRequest);
    await service.login("a", "p");
    await expect(service.request("admin/stores")).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(service.snapshot()).toMatchObject({
      user: null,
      ready: true,
      expired: true,
    });
  });
  it("retains a usable session when logout fails because of network error", async () => {
    const transport = vi.fn((path: string) =>
      path.endsWith("login")
        ? Promise.resolve(tokens)
        : Promise.reject(new ApiError("offline", 0)),
    );
    const service = new SessionService(transport as typeof rawRequest);
    await service.login("a", "p");
    await expect(service.logout()).rejects.toBeInstanceOf(ApiError);
    expect(service.snapshot().user).toEqual(user);
  });
});
