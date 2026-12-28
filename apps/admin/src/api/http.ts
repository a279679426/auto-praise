export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function rawRequest<T>(
  path: string,
  init: RequestInit = {},
  blob = false,
): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (init.signal?.aborted) abort();
  else init.signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, 15000);
  try {
    return await readResponse<T>(path, init, controller.signal, blob);
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", abort);
  }
}

async function readResponse<T>(path: string, init: RequestInit, signal: AbortSignal, blob: boolean): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/" + path.replace(/^\/+/, ""), {
      ...init,
      signal,
      credentials: "same-origin",
      headers: {
        ...(init.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
        ...init.headers,
      },
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError("暂时无法连接服务，请检查网络后重试", 0);
  }
  if (!response.ok) {
    let message = "请求未完成，请稍后重试";
    try {
      const body: { message?: unknown } = await response.json();
      if (
        typeof body.message === "string" &&
        /[\u3400-\u9fff]/.test(body.message)
      )
        message = body.message;
    } catch {
      message = response.status === 401 ? "登录已失效，请重新登录" : message;
    }
    throw new ApiError(message, response.status);
  }
  try {
    return (blob ? await response.blob() : await response.json()) as T;
  } catch {
    throw new ApiError("服务响应异常，请稍后重试", response.status);
  }
}
