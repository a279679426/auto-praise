import { useCallback, useEffect, useRef, useState } from "react";
import type { Page } from "../api/types";

export function usePagedList<T>(
  fetcher: (page: number, signal: AbortSignal, pageSize: number) => Promise<Page<T>>,
) {
  const [items, setItems] = useState<T[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setSize] = useState(10);
  const [summary, setSummary] = useState<Page<T>["summary"]>();
  const [pending, setPending] = useState(true);
  const [error, setError] = useState("");
  const [updatedAt, setUpdatedAt] = useState(0);
  const controller = useRef<AbortController>();
  const load = useCallback(async () => {
    controller.current?.abort();
    const current = new AbortController();
    controller.current = current;
    setPending(true);
    setError("");
    try {
      const value = await fetcher(page, current.signal, pageSize);
      if (current.signal.aborted) return;
      setItems(value.items);
      setTotal(value.total);
      setSummary(value.summary);
      const lastPage = Math.max(1, Math.ceil(value.total / value.pageSize));
      if (page > lastPage) setPage(lastPage);
    } catch (cause) {
      if (!current.signal.aborted)
        setError(cause instanceof Error ? cause.message : "读取失败");
    } finally {
      if (!current.signal.aborted) {
        setPending(false);
        setUpdatedAt((version) => version + 1);
      }
    }
  }, [fetcher, page, pageSize]);
  useEffect(() => {
    void load();
    return () => controller.current?.abort();
  }, [load]);
  function setPageSize(size: number) {
    setSize(size);
    setPage(1);
  }
  return { items, total, page, setPage, pageSize, setPageSize, summary, pending, error, load, updatedAt };
}
