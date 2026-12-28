// @vitest-environment jsdom
import { StrictMode } from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { rawRequest } from "../api/http";
import { useGeneration } from "./useGeneration";
vi.mock("../api/http", () => ({ rawRequest: vi.fn() }));
const request = vi.mocked(rawRequest);
beforeEach(() => {
  sessionStorage.clear();
  request.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
it("reuses the same credential across StrictMode remounts and ignores aborted responses", async () => {
  request.mockImplementation(async (_path, init) => {
    await Promise.resolve();
    return {
      id: "task",
      status: "succeeded",
      result: init?.signal?.aborted ? "stale" : "fresh",
      message: "",
    };
  });
  const { result } = renderHook(() => useGeneration("entry"), {
    wrapper: StrictMode,
  });
  await waitFor(() => expect(result.current.text).toBe("fresh"));
  expect(request.mock.calls).toHaveLength(2);
  expect(request.mock.calls[0]?.[1]?.body).toBe(
    request.mock.calls[1]?.[1]?.body,
  );
  expect(request.mock.calls[0]?.[1]?.headers).toEqual(
    request.mock.calls[1]?.[1]?.headers,
  );
});
it("keeps edits across rerenders and only creates a fresh task on explicit regeneration", async () => {
  request.mockResolvedValue({
    id: "task",
    status: "succeeded",
    result: "draft",
    message: "",
  });
  const { result, rerender } = renderHook(() => useGeneration("entry"));
  await waitFor(() => expect(result.current.text).toBe("draft"));
  act(() => result.current.setText("edited"));
  rerender();
  expect(result.current.text).toBe("edited");
  const body = request.mock.calls[0]?.[1]?.body;
  await act(async () => {
    await result.current.start(true);
  });
  expect(request.mock.calls[1]?.[1]?.body).not.toBe(body);
});
it("aborts in-flight work on unmount", async () => {
  request.mockImplementation(() => new Promise(() => undefined));
  const { unmount } = renderHook(() => useGeneration("entry"));
  const signal = request.mock.calls[0]?.[1]?.signal;
  unmount();
  expect(signal?.aborted).toBe(true);
});
