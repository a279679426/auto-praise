import { useId, useState, type ReactNode } from "react";
import Button from "@douyinfe/semi-ui/lib/es/button";
import Input from "@douyinfe/semi-ui/lib/es/input";
import { IconChevronLeft, IconChevronRight, IconCopy, IconRefresh, IconSearch } from "@douyinfe/semi-icons";
import "./admin-lists.css";

export function ListToolbar({ label, search, onSearch, refresh, children }: {
  label?: string;
  search?: string;
  onSearch?: (value: string) => void;
  refresh: () => void;
  children?: ReactNode;
}) {
  const [text, setText] = useState(search ?? "");
  return <div className="list-toolbar">
    {label && onSearch && <form className="list-search" onSubmit={(event) => { event.preventDefault(); onSearch(text.trim()); }}>
      <Input value={text} onChange={(value) => { setText(value); if (!value) onSearch(""); }}
        aria-label={label} placeholder={label} maxLength={100} prefix={<IconSearch aria-hidden />} />
      <Button htmlType="submit">搜索</Button>
    </form>}
    {children}
    <Button className="list-refresh" icon={<IconRefresh aria-hidden />} onClick={refresh}>刷新</Button>
  </div>;
}

export function ListFilter({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: readonly (readonly [string, string])[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return <div className="list-filter"><label htmlFor={id}>{label}</label>
    <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map(([key, text]) => <option key={key} value={key}>{text}</option>)}
    </select>
  </div>;
}

export function ListPager({ total, page, pageSize, setPage, setPageSize }: {
  total: number; page: number; pageSize: number;
  setPage: (page: number) => void;
  setPageSize: (size: number) => void;
}) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize));
  return <footer className="list-pager">
    <span>共 {total} 条</span>
    <div className="list-page-controls">
      <select aria-label="每页条数" value={pageSize} onChange={(event) => setPageSize(Number(event.target.value))}>
        {[5, 10, 20, 50].map((size) => <option key={size} value={size}>{size} 条／页</option>)}
      </select>
      {total > 0 && <nav className="list-page-buttons" aria-label="分页">
        <Button aria-label="上一页" icon={<IconChevronLeft aria-hidden />} disabled={page <= 1} onClick={() => setPage(page - 1)} />
        <span aria-current="page" aria-label={`第 ${page} 页，共 ${lastPage} 页`}>{page} / {lastPage}</span>
        <Button aria-label="下一页" icon={<IconChevronRight aria-hidden />} disabled={page >= lastPage} onClick={() => setPage(page + 1)} />
      </nav>}
    </div>
  </footer>;
}

export function ListSummary({ metrics }: { metrics: { label: string; value: number; icon: ReactNode; tone?: "success" | "muted" }[] }) {
  return <dl className="list-summary">{metrics.map(({ label, value, icon, tone }) => (
    <div className="list-metric" key={label}>
      <dt><span aria-hidden="true" className={`list-metric-icon ${tone ?? ""}`}>{icon}</span>{label}</dt>
      <dd>{value.toLocaleString("zh-CN")}</dd>
    </div>
  ))}</dl>;
}

export function CopyIdentifier({ value, label }: { value: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  return <div className="record-identifier">
    <span title={value}>{value}</span>
    <Button size="small" theme="borderless" icon={<IconCopy aria-hidden />} aria-label={label}
      onClick={async () => {
        try { await navigator.clipboard.writeText(value); setFeedback("已复制"); }
        catch { setFeedback("复制失败，请手动选中编号"); }
      }} />
    {feedback && <small role="status">{feedback}</small>}
  </div>;
}

export const statusOptions = [["", "全部状态"], ["active", "启用"], ["disabled", "停用"]] as const;
export const formatListTime = (value?: string | null) => value ? new Date(value).toLocaleString("zh-CN", { hour12: false }) : "—";
