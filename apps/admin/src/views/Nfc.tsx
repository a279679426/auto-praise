import { useCallback, useEffect, useState } from "react";
import type { ReactNode } from "react";
import Button from "@douyinfe/semi-ui/lib/es/button";
import Modal from "@douyinfe/semi-ui/lib/es/modal";
import { IconWifi, IconTickCircle, IconPause } from "@douyinfe/semi-icons";
import Select from "@douyinfe/semi-ui/lib/es/select";
import Table from "@douyinfe/semi-ui/lib/es/table";
import Tag from "@douyinfe/semi-ui/lib/es/tag";
import { useSearchParams } from "react-router-dom";
import { useSession } from "../session";
import * as api from "../api/nfc";
import * as workspace from "../api/workspace";
import type { Merchant, Page, QrEntry, Store } from "../api/types";
import { DispatchDialog, NfcActionDialog, PairDialog } from "../components/NfcDialogs";
import { NfcCardEdit } from "../components/NfcCardEdit";
import { ErrorMessage, message } from "../components/Dialogs";
import { CopyIdentifier, ListFilter, ListPager, ListSummary, ListToolbar } from "../components/AdminList";
import { usePagedList } from "../hooks/usePagedList";

const pages = { tasks: "写卡任务", batches: "批次进度", terminals: "终端", detections: "卡片记录" } as const;
type Section = keyof typeof pages;
const finished = new Set<api.TaskStatus>(["SUCCEEDED", "FAILED", "UNKNOWN_RESULT", "CANCELLED", "EXPIRED"]);
const formatTime = (date: string | null) => date ? new Date(date).toLocaleString("zh-CN", { hour12: false }) : "—";
const eventNames: Record<string, string> = {
  received: "终端已领取", waiting_tag: "等待贴卡", tag_detected: "已读取标签", precheck_passed: "标签检查通过", writing: "开始写入",
  verifying: "读回验证", verified: "读回一致", failed: "写入失败", uncertain: "待核对", tag_removed: "确认移卡", write_aborted_before_start: "写入前停止",
};

async function fetchAll<T>(fetcher: (page: number, signal: AbortSignal) => Promise<Page<T>>, signal: AbortSignal) {
  const first = await fetcher(1, signal);
  const items = [...first.items];
  for (let page = 2; page <= Math.ceil(first.total / first.pageSize); page++) {
    items.push(...(await fetcher(page, signal)).items);
  }
  return items;
}

export default function Nfc() {
  const user = useSession().user!;
  const [query, setQuery] = useSearchParams();
  const sectionValue = query.get("section");
  const admin = user.role !== "store_operator";
  const section: Section = sectionValue === "batches" || sectionValue === "terminals" || (admin && sectionValue === "detections") ? sectionValue : "tasks";
  const [merchants, setMerchants] = useState<Merchant[]>([]);
  const [lookupError, setLookupError] = useState("");
  const [lookupVersion, setLookupVersion] = useState(0);
  const isPlatform = user.role === "platform_admin";
  const merchantId = isPlatform ? query.get("merchant") ?? "" : user.merchantId ?? "";
  useEffect(() => {
    if (!isPlatform) return;
    const controller = new AbortController();
    void fetchAll(workspace.merchants, controller.signal).then(setMerchants).catch((cause) => {
      if (!controller.signal.aborted) setLookupError(message(cause));
    });
    return () => controller.abort();
  }, [isPlatform, lookupVersion]);
  return <>
    <header className="page-heading"><div className="list-heading-label"><span className="list-heading-icon" aria-hidden="true"><IconWifi /></span><h1>NFC 写卡</h1></div></header>
    {isPlatform && <div className="nfc-merchant">
      <span id="nfc-select-merchant">商家</span><Select aria-labelledby="nfc-select-merchant" placeholder="选择商家" filter value={merchantId || undefined}
        optionList={merchants.map((merchant) => ({ label: merchant.name, value: merchant.id }))}
        onChange={(value) => setQuery({ merchant: String(value), section })} />
      <ErrorMessage error={lookupError} />
      {lookupError && <Button onClick={() => { setLookupError(""); setLookupVersion((v) => v + 1); }}>重试</Button>}
    </div>}
    {merchantId ? <NfcWorkspace key={`${merchantId}:${section}:${query.get("batch") ?? ""}`} merchantId={merchantId} section={section}
      batchId={section === "tasks" ? query.get("batch") ?? "" : ""} admin={admin}
      navigate={(next, batch) => setQuery({ ...(isPlatform ? { merchant: merchantId } : {}), section: next, ...(batch ? { batch } : {}) })} /> :
      <div className="empty"><p>请选择商家</p></div>}
  </>;
}

type Row = api.Task | api.Batch | api.Terminal | api.Detection;
type Command = { title: string; detail?: ReactNode; reason?: boolean; safety?: boolean; run: (requestId: string, reason: string) => Promise<unknown> };

function NfcWorkspace({ merchantId, section, batchId, admin, navigate }: { merchantId: string; section: Section; batchId: string; admin: boolean; navigate: (section: Section, batchId?: string) => void }) {
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [connection, setConnection] = useState("");
  const [stores, setStores] = useState<Store[]>([]);
  const [entries, setEntries] = useState<QrEntry[]>([]);
  const [terminals, setTerminals] = useState<api.Terminal[]>([]);
  const [lookupError, setLookupError] = useState("");
  const [lookupVersion, setLookupVersion] = useState(0);
  const [dialog, setDialog] = useState<"pair" | "dispatch" | "batch">();
  const [selectedTask, setSelectedTask] = useState<string>();
  const [editingCard, setEditingCard] = useState<api.Detection>();
  const [command, setCommand] = useState<Command>();
  const [notice, setNotice] = useState("");
  const fetcher = useCallback((page: number, signal: AbortSignal, size: number): Promise<Page<Row>> => {
    if (section === "terminals") return api.terminals(merchantId, page, signal, size);
    if (section === "batches") return api.batches(merchantId, page, signal, size);
    if (section === "detections") return api.detections(merchantId, page, signal, size, {
      ...(search ? { search } : {}), ...(connection ? { connection } : {}),
    });
    return api.tasks(merchantId, page, signal, { ...(batchId ? { batchId } : {}), ...(status ? { status } : {}) }, size);
  }, [merchantId, section, status, batchId, search, connection]);
  const list = usePagedList(fetcher);
  const { load, pending } = list;
  useEffect(() => {
    if (pending || dialog || command || selectedTask) return;
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setTimeout(refresh, section === "detections" ? 1500 : 2500);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearTimeout(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [load, pending, dialog, command, selectedTask, list.updatedAt, section]);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void Promise.all([
      fetchAll(workspace.stores, signal), fetchAll(workspace.entries, signal),
      fetchAll((page, abort) => api.terminals(merchantId, page, abort, 100), signal),
    ]).then(([allStores, allEntries, allTerminals]) => {
      if (signal.aborted) return;
      const scoped = allStores.filter((store) => store.merchantId === merchantId);
      setStores(scoped);
      setEntries(allEntries.filter((entry) => entry.status === "active" && scoped.some((store) => store.id === entry.storeId)));
      setTerminals(allTerminals);
      setLookupError("");
    }).catch((cause) => { if (!signal.aborted) setLookupError(message(cause)); });
    return () => controller.abort();
  }, [merchantId, lookupVersion, dialog]);
  const storeName = (id: string) => stores.find((store) => store.id === id)?.name ?? "—";
  const terminalName = (id: string) => terminals.find((terminal) => terminal.id === id)?.name ?? "—";
  const saved = (feedback: string) => { setNotice(feedback); void load(); };
  const modalOptions = { merchantId, stores: stores.filter((store) => store.status === "active"), entries, terminals, admin };
  const base = { rowKey: "id", loading: list.pending && !list.items.length, pagination: false as const, empty: <div className="empty">{search || connection || status ? "没有匹配的记录" : "暂无" + pages[section]}</div> };
  const cardRows = section === "detections" ? list.items as api.Detection[] : [];
  const editingConnection = !list.error && cardRows.some((row) => row.uid === editingCard?.uid && row.sessionId === editingCard.sessionId && row.editable);
  function taskCommand(task: api.Task, action: "cancel" | "retry") {
    setCommand({ title: action === "cancel" ? "取消任务" : "重试任务", reason: true,
      detail: action === "cancel" && task.writeAuthorized ? "已发放写入许可，取消请求不会撤回已发生的写入。请以终端回传结果为准。" : undefined,
      run: (requestId, reason) => api.change("tasks", task.id, action, { requestId, expectedVersion: task.version, reason }) });
  }
  return <>
    <div className="nfc-tabs" aria-label="NFC 写卡分类">
      {(Object.keys(pages) as Section[]).filter((key) => key !== "detections" || admin).map((key) => <Button key={key} aria-pressed={section === key} theme={section === key ? "solid" : "borderless"} onClick={() => navigate(key)}>{pages[key]}</Button>)}
    </div>
    {notice && <p role="status" className="nfc-notice">{notice}</p>}
    <ErrorMessage error={list.error || lookupError} />
    {lookupError && <Button onClick={() => setLookupVersion((v) => v + 1)}>重新加载选项</Button>}
    {section === "detections" && !list.error && list.summary && <ListSummary metrics={[
      { label: "卡片总数", value: list.summary.total, icon: <IconWifi /> },
      { label: "已连接", value: list.summary.active, icon: <IconTickCircle />, tone: "success" },
      { label: "未连接", value: list.summary.disabled, icon: <IconPause />, tone: "muted" },
    ]} />}
    <section className="admin-list-panel">
    <ListToolbar label={section === "detections" ? "搜索标签编号或终端" : undefined} search={search}
      onSearch={(value) => { setSearch(value); list.setPage(1); }} refresh={() => void load()}>
      {section === "detections" && <ListFilter label="连接状态" value={connection}
        options={[["", "全部状态"], ["connected", "已连接"], ["disconnected", "未连接"]]}
        onChange={(value) => { setConnection(value); list.setPage(1); }} />}
      {section === "tasks" && <ListFilter label="按状态筛选" value={status}
        options={[["", "全部状态"], ...Object.entries(api.taskLabels)]}
        onChange={(value) => { setStatus(value); list.setPage(1); }} />}
      {batchId && <Button theme="borderless" onClick={() => navigate("batches")}>返回批次</Button>}
      {section === "tasks" && <Button theme="solid" onClick={() => setDialog("dispatch")}>新建任务</Button>}
      {section === "batches" && <Button theme="solid" onClick={() => setDialog("batch")}>批量导入</Button>}
      {section === "terminals" && admin && <Button theme="solid" onClick={() => setDialog("pair")}>配对终端</Button>}
    </ListToolbar>
    <div className="table-region" role="region" aria-label={pages[section]} tabIndex={0}>
      {section === "tasks" && <Table<api.Task> {...base} dataSource={list.items as api.Task[]} columns={[
        { title: "写入网址", dataIndex: "targetUrl", render: (url: string) => <span className="nfc-url" title={url}>{url}</span> },
        { title: "门店 / 终端", render: (_, task) => <>{storeName(task.storeId)}<small>{terminalName(task.terminalId)}</small></> },
        { title: "状态", render: (_, task) => <Tag color={task.status === "SUCCEEDED" ? "green" : task.status === "UNKNOWN_RESULT" ? "orange" : task.status === "FAILED" ? "red" : "grey"}>{task.cancelRequested && !finished.has(task.status) ? "已请求取消" : api.taskLabels[task.status]}</Tag> },
        { title: "创建时间", dataIndex: "createdAt", render: (value: string) => formatTime(value) },
        { title: "操作", render: (_, task) => <div className="actions">
          <Button theme="borderless" onClick={() => setSelectedTask(task.id)}>详情</Button>
          {!finished.has(task.status) && !task.cancelRequested && <Button theme="borderless" onClick={() => taskCommand(task, "cancel")}>取消</Button>}
          {!task.slotHeld && (task.status === "FAILED" || task.status === "CANCELLED") && Date.parse(task.expiresAt) > Date.now() && (admin || task.writePolicy === "EMPTY_ONLY") && <Button theme="borderless" onClick={() => taskCommand(task, "retry")}>重试</Button>}
        </div> },
      ]} />}
      {section === "batches" && <Table<api.Batch> {...base} dataSource={list.items as api.Batch[]} columns={[
        { title: "门店 / 终端", render: (_, batch) => <>{storeName(batch.storeId)}<small>{terminalName(batch.terminalId)}</small></> },
        { title: "状态", render: (_, batch) => <Tag>{api.batchLabels[batch.status]}</Tag> },
        { title: "进度", render: (_, batch) => <div className="nfc-batch-progress">
          <progress value={batch.total - batch.pending} max={batch.total || 1} aria-label="批次处理进度" />
          <span>成功 {batch.succeeded} / {batch.total} · 待处理 {batch.pending} · 待核对 {batch.unknown} · 失败 {batch.failed} · 取消 {batch.cancelled}</span>
        </div> },
        { title: "操作", render: (_, batch) => <div className="actions">
          <Button theme="borderless" onClick={() => navigate("tasks", batch.id)}>查看任务</Button>
          {batch.status !== "COMPLETED" && batch.status !== "CANCELLED" && <>
            <Button theme="borderless" onClick={() => {
              const action = batch.status === "PAUSED" ? "resume" : "pause";
              setCommand({ title: action === "resume" ? "继续批次" : "暂停批次", detail: action === "pause" ? "暂停后，终端不再领取该批次的新任务。" : "继续后，终端可领取该批次的待处理任务。",
                run: (requestId) => api.change("batches", batch.id, action, { requestId, expectedVersion: batch.version }) });
            }}>{batch.status === "PAUSED" ? "继续" : "暂停"}</Button>
            <Button theme="borderless" onClick={() => setCommand({ title: "取消批次", reason: true, detail: "未开始的任务将取消，已发放许可的任务仍以实际结果为准。",
              run: (requestId, reason) => api.change("batches", batch.id, "cancel", { requestId, expectedVersion: batch.version, reason }) })}>取消</Button>
          </>}
        </div> },
      ]} />}
      {section === "terminals" && <Table<api.Terminal> {...base} dataSource={list.items as api.Terminal[]} columns={[
        { title: "终端名称", render: (_, terminal) => <><span>{terminal.name}</span><small>{terminal.deviceInfo?.model}</small></> },
        { title: "授权门店", render: (_, terminal) => terminal.storeIds.map(storeName).join("、") },
        { title: "状态", render: (_, terminal) => <Tag color={!terminal.revoked && terminal.online ? "green" : "grey"}>{terminal.revoked ? "已撤销" : terminal.online ? terminal.sessionEnabled ? "在线 · 工作台已开启" : "在线" : "离线"}</Tag> },
        { title: "最近在线", render: (_, terminal) => formatTime(terminal.lastHeartbeatAt) },
        ...(admin ? [{ title: "操作", render: (_: unknown, terminal: api.Terminal) => !terminal.revoked && <Button theme="borderless" onClick={() => setCommand({ title: "撤销终端", reason: true, detail: `${terminal.name} 将无法继续领取写卡任务。`,
          run: (requestId, reason) => api.change("terminals", terminal.id, "revoke", { requestId, expectedVersion: terminal.version, reason }) })}>撤销</Button> }] : []),
      ]} />}
      {section === "detections" && <Table<api.Detection> {...base} dataSource={cardRows} columns={[
        { title: "标签编号", render: (_, row) => <CopyIdentifier value={row.uid} label={"复制标签编号 " + row.uid} /> },
        { title: "终端", dataIndex: "terminalName" },
        { title: "连接状态", render: (_, row) => <Tag color={!list.error && row.connected ? "green" : "grey"}>{list.error ? "连接状态未知" : row.connected ? "已连接" : "未连接"}</Tag> },
        { title: "标签内容", render: (_, row) => <Tag color={row.content === "EMPTY" ? "green" : "grey"}>{row.content === "EMPTY" ? "空白标签" : row.content === "NONEMPTY" ? "已有内容" : "内容未知"}</Tag> },
        { title: "容量", render: (_, row) => row.capacity == null ? "—" : `${row.capacity} B` },
        { title: "可写", render: (_, row) => row.writable == null ? "—" : row.writable ? "是" : "否" },
        { title: "读回网址", render: (_, row) => row.readbackUrl ? <span className="nfc-url" title={row.readbackUrl}>{row.readbackUrl}</span> : "—" },
        { title: "检测时间", render: (_, row) => formatTime(row.observedAt) },
        { title: "操作", render: (_, row) => <Button theme="borderless" disabled={!!list.error || !row.editable}
          title={!row.connected ? "请先在手机上读取并保持贴卡" : undefined} onClick={() => setEditingCard(row)}>修改</Button> },
      ]} />}
    </div>
    <ListPager {...list} />
    </section>
    {dialog === "pair" && <PairDialog options={modalOptions} close={() => setDialog(undefined)} saved={() => saved("已确认配对，请在手机上完成配对。" )} />}
    {(dialog === "batch" || dialog === "dispatch") && <DispatchDialog options={modalOptions} batch={dialog === "batch"} close={() => setDialog(undefined)} saved={() => saved(dialog === "batch" ? "批次已创建" : "任务已派发，请在手机上开始写卡。")} />}
    {editingCard && <NfcCardEdit card={editingCard} stores={stores} connected={editingConnection} close={() => setEditingCard(undefined)}
      saved={() => { setEditingCard(undefined); saved("写入已提交，请保持贴卡，结果可在写卡任务查看。"); }} />}
    {command && <NfcActionDialog title={command.title} detail={command.detail} requireReason={command.reason} requireSafety={command.safety} close={() => setCommand(undefined)}
      save={async (requestId, reason) => { await command.run(requestId, reason); saved("操作已完成"); }} />}
    {selectedTask && <TaskDetails id={selectedTask} admin={admin} close={() => setSelectedTask(undefined)} saved={() => { setSelectedTask(undefined); saved("核对结果已提交"); }} />}
  </>;
}

function TaskDetails({ id, admin, close, saved }: { id: string; admin: boolean; close: () => void; saved: () => void }) {
  const [data, setData] = useState<api.TaskEvidence>();
  const [options, setOptions] = useState<api.RecoveryOption[]>([]);
  const [error, setError] = useState("");
  const [resolve, setResolve] = useState<string>();
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    async function read() {
      let follow = true;
      try {
        const result = await api.evidence(id, controller.signal);
        if (controller.signal.aborted) return;
        setData(result);
        setError("");
        follow = !finished.has(result.task.status) || result.task.slotHeld;
        if (admin && result.task.status === "UNKNOWN_RESULT" && result.task.slotHeld) {
          const detections = await api.recoveryOptions(id, controller.signal);
          if (!controller.signal.aborted) setOptions(detections);
        }
      } catch (cause) {
        if (!controller.signal.aborted) setError(message(cause));
      } finally {
        if (follow && !controller.signal.aborted && !resolve) timer = window.setTimeout(() => void read(), 2500);
      }
    }
    if (!resolve) void read();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [id, admin, reload, resolve]);
  const candidate = options.find((option) => option.id === resolve);
  const recovery = data?.task.status === "UNKNOWN_RESULT" && data.task.slotHeld && admin;
  return <>
    <Modal title="写卡详情" visible closable={false} onCancel={close} footer={<Button onClick={close}>关闭</Button>} width="min(620px, calc(100vw - 32px))">
      <div className="nfc-form">
        <ErrorMessage error={error} />
        {data ? <>
          <div><Tag>{api.taskLabels[data.task.status]}</Tag> <span className="nfc-muted">{data.task.writePolicy === "OVERWRITE" ? "允许覆盖" : "仅空白标签"}</span></div>
          <div className="nfc-wrap">写入网址：{data.task.targetUrl}</div>
          {data.attempts.map((attempt, index) => <details key={attempt.attemptId} open={index === data.attempts.length - 1 || undefined}>
            <summary>第 {index + 1} 次写卡</summary>
            <ol className="nfc-timeline">{attempt.events.map((event) => <li key={event.eventId}>
              <span>{eventNames[event.eventType] ?? "状态更新"}</span><small>{formatTime(event.occurredAt)}</small>
              {event.payload.readbackUrl && <div className="nfc-wrap">读回网址：{event.payload.readbackUrl}</div>}
            </li>)}</ol>
          </details>)}
          {recovery && <div className="nfc-preview">
            <strong>核对原卡</strong>
            <p>请在手机上只读核对原卡，移开后停止工作台。</p>
            <div className="actions">
              <Button onClick={() => { setError(""); setReload((i) => i + 1); }}>查找读回记录</Button>
              <Button type="danger" theme="borderless" onClick={() => setResolve("quarantine")}>隔离任务</Button>
            </div>
            {options.map((option) => <div className="nfc-proof" key={option.id}>
              <span className="nfc-wrap">{option.readbackUrl}<small>{formatTime(option.observedAt)} · {option.matches ? "一致" : "不一致"}</small></span>
              <Button onClick={() => setResolve(option.id)}>确认此结果</Button>
            </div>)}
          </div>}
        </> : !error && <p>正在读取任务详情…</p>}
      </div>
    </Modal>
    {resolve && data && <NfcActionDialog title={candidate ? "确认读回结果" : "隔离任务"} requireReason requireSafety close={() => setResolve(undefined)} save={async (requestId, reason) => {
      await api.change("tasks", id, "resolve", { requestId, reason, expectedVersion: data.task.version, terminalStopped: true, tagRemoved: true,
        action: candidate ? candidate.matches ? "reconcile_matched" : "reconcile_mismatched" : "quarantine", ...(candidate ? { detectionId: candidate.id } : {}) });
      saved();
    }} />}
  </>;
}
