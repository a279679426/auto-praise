import { useSyncExternalStore } from "react";
import { ApiError, rawRequest } from "./api/http";
import type { Tokens, User } from "./api/types";

interface SessionState {
  user: User | null;
  ready: boolean;
  error: string;
  expired: boolean;
}
const browserHeaders = { "X-Client-Type": "browser" };

export class SessionService {
  private state: SessionState = {
    user: null,
    ready: false,
    error: "",
    expired: false,
  };
  private token: string | null = null;
  private pending: Promise<boolean> | null = null;
  private epoch = 0;
  private listeners = new Set<() => void>();
  constructor(private readonly transport: typeof rawRequest = rawRequest) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.state;
  private update(value: SessionState) {
    this.state = value;
    this.listeners.forEach((fn) => fn());
  }
  private clear(expired = !!this.state.user) {
    this.epoch++;
    this.token = null;
    this.update({ user: null, ready: true, error: "", expired });
  }
  private apply(value: Tokens) {
    this.token = value.accessToken;
    this.update({ user: value.user, ready: true, error: "", expired: false });
  }
  refresh = (): Promise<boolean> => {
    if (this.pending) return this.pending;
    const started = this.epoch;
    const run = async () => {
      if (started !== this.epoch) return false;
      try {
        const value = await this.transport<Tokens>("admin/auth/refresh", {
          method: "POST",
          headers: browserHeaders,
          body: "{}",
        });
        if (started !== this.epoch) return false;
        this.apply(value);
        return true;
      } catch (error) {
        if (started !== this.epoch) return false;
        if (error instanceof ApiError && error.status === 401) {
          this.clear();
          return false;
        }
        this.update({
          ...this.state,
          error: error instanceof Error ? error.message : "暂时无法连接服务",
        });
        throw error;
      }
    };
    const locks =
      typeof navigator !== "undefined" ? navigator.locks : undefined;
    this.pending = (
      locks ? locks.request("auto-praise-session", run) : run()
    ).finally(() => {
      this.pending = null;
    });
    return this.pending;
  };
  ensure = async () => {
    if (!this.state.ready) await this.refresh();
  };
  login = async (username: string, password: string) => {
    const started = ++this.epoch;
    const value = await this.transport<Tokens>("admin/auth/login", {
      method: "POST",
      headers: browserHeaders,
      body: JSON.stringify({ username, password }),
    });
    if (started === this.epoch) this.apply(value);
  };
  request = async <T>(
    path: string,
    init: RequestInit = {},
    blob = false,
  ): Promise<T> => {
    const started = this.epoch;
    const execute = () =>
      this.transport<T>(
        path,
        {
          ...init,
          headers: {
            ...init.headers,
            ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
          },
        },
        blob,
      );
    try {
      return await execute();
    } catch (error) {
      if (
        !(error instanceof ApiError) ||
        error.status !== 401 ||
        started !== this.epoch
      )
        throw error;
      if (!(await this.refresh()))
        throw new ApiError("登录已失效，请重新登录", 401);
      try {
        return await execute();
      } catch (retryError) {
        if (
          retryError instanceof ApiError &&
          retryError.status === 401 &&
          started === this.epoch
        )
          this.clear();
        throw retryError;
      }
    }
  };
  logout = async () => {
    try {
      await this.request("admin/auth/logout", {
        method: "POST",
        headers: browserHeaders,
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) throw error;
    }
    this.clear(false);
  };
}
export const session = new SessionService();
export const useSession = () =>
  useSyncExternalStore(session.subscribe, session.snapshot);
