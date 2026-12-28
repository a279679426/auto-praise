import { useCallback, useEffect, useRef, useState } from "react";
import { rawRequest } from "../api/http";

interface Task {
  id: string;
  status: string;
  result: string | null;
  message: string;
}
interface Credential {
  requestId: string;
  token: string;
  createdAt: number;
}
function loadCredential(code: string): Credential | undefined {
  try {
    const value = JSON.parse(
      sessionStorage.getItem("public-generation:" + code) ?? "null",
    ) as Credential | null;
    if (
      value &&
      typeof value.requestId === "string" &&
      typeof value.createdAt === "number" &&
      Date.now() >= value.createdAt &&
      Date.now() - value.createdAt < 3600000 &&
      /^[a-zA-Z0-9_-]{43}$/.test(value.token)
    )
      return value;
  } catch {
    /* Storage is optional. */
  }
}
export function useGeneration(code: string, autoStart = true) {
  const [task, setTask] = useState<Task | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const credential = useRef<Credential>();
  const activeCode = useRef("");
  const generation = useRef(0);
  const controller = useRef<AbortController>();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const start = useCallback(
    async (fresh = false) => {
      controller.current?.abort();
      clearTimeout(timer.current);
      const current = new AbortController();
      controller.current = current;
      const revision = ++generation.current;
      const valid = () =>
        !current.signal.aborted && revision === generation.current;
      if (activeCode.current !== code) {
        credential.current = loadCredential(code);
        activeCode.current = code;
        setText("");
      }
      if (fresh || !credential.current) {
        credential.current = {
          requestId: crypto.randomUUID(),
          createdAt: Date.now(),
          token: btoa(
            String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
          )
            .replaceAll("+", "-")
            .replaceAll("/", "_")
            .replaceAll("=", ""),
        };
        try {
          sessionStorage.setItem(
            "public-generation:" + code,
            JSON.stringify(credential.current),
          );
        } catch {
          /* Continue without persistence. */
        }
      }
      const headers = { "X-Generation-Token": credential.current.token };
      const path = `public/entries/${encodeURIComponent(code)}/generations`;
      setConnecting(true);
      setError("");
      setTask(null);
      function accept(value: Task) {
        if (!valid()) return;
        setTask(value);
        if (value.status === "succeeded") setText(value.result ?? "");
        if (["queued", "running"].includes(value.status))
          timer.current = setTimeout(() => {
            void rawRequest<Task>(`${path}/${encodeURIComponent(value.id)}`, {
              headers,
              signal: current.signal,
            })
              .then(accept)
              .catch(fail);
          }, 1500);
      }
      function fail(cause: unknown) {
        if (valid())
          setError(
            cause instanceof Error ? cause.message : "连接中断，请重新连接",
          );
      }
      try {
        accept(
          await rawRequest<Task>(path, {
            method: "POST",
            headers,
            body: JSON.stringify({ requestId: credential.current.requestId }),
            signal: current.signal,
          }),
        );
      } catch (cause) {
        fail(cause);
      } finally {
        if (valid()) setConnecting(false);
      }
    },
    [code],
  );
  const stop = useCallback(() => {
    generation.current++;
    controller.current?.abort();
    clearTimeout(timer.current);
  }, []);
  useEffect(() => {
    if (autoStart) void start();
    return stop;
  }, [autoStart, start, stop]);
  async function cancel() {
    if (!task || !credential.current) return;
    controller.current?.abort();
    clearTimeout(timer.current);
    const revision = ++generation.current;
    const current = new AbortController();
    controller.current = current;
    setConnecting(true);
    try {
      const value = await rawRequest<Task>(
        `public/entries/${encodeURIComponent(code)}/generations/${encodeURIComponent(task.id)}/cancel`,
        {
          method: "POST",
          headers: { "X-Generation-Token": credential.current.token },
          signal: current.signal,
        },
      );
      if (!current.signal.aborted && revision === generation.current) {
        setTask(value);
        setError("");
        if (value.status === "succeeded") setText(value.result ?? "");
      }
    } catch (cause) {
      if (!current.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : "取消失败，请重新连接",
        );
    } finally {
      if (!current.signal.aborted && revision === generation.current)
        setConnecting(false);
    }
  }
  return {
    task,
    text,
    setText,
    error,
    connecting,
    working: connecting || ["queued", "running"].includes(task?.status ?? ""),
    start,
    cancel,
  };
}
