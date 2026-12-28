import { useRef, useState } from "react";
import type { ReactNode } from "react";
import Button from "@douyinfe/semi-ui/lib/es/button";
import Checkbox from "@douyinfe/semi-ui/lib/es/checkbox";
import Input from "@douyinfe/semi-ui/lib/es/input";
import Modal from "@douyinfe/semi-ui/lib/es/modal";
import Select from "@douyinfe/semi-ui/lib/es/select";
import * as api from "../api/nfc";
import type { QrEntry, Store } from "../api/types";
import { ErrorMessage, message } from "./Dialogs";

type Options = { merchantId: string; stores: Store[]; entries: QrEntry[]; terminals: api.Terminal[]; admin: boolean };
type Props = { close: () => void; saved: () => void };

// Preserve the request ID and the submitted values when the server response is lost.
function useRequest() {
  const last = useRef<{ signature: string; requestId: string }>();
  return (body: object) => {
    const signature = JSON.stringify(body);
    if (last.current?.signature !== signature) last.current = { signature, requestId: crypto.randomUUID() };
    return last.current.requestId;
  };
}

export function NfcActionDialog({ title, detail, requireReason, requireSafety, close, save }: {
  title: string; detail?: ReactNode; requireReason?: boolean; requireSafety?: boolean;
  close: () => void; save: (requestId: string, reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  const [safe, setSafe] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const requestId = useRequest();
  return <Modal title={title} visible onCancel={close} closable={!pending} maskClosable={false} closeOnEsc={!pending}
    okText="确认" confirmLoading={pending} okButtonProps={{ disabled: (requireReason && !reason.trim()) || (requireSafety && !safe) }}
    onOk={async () => {
      if (pending) return;
      setError("");
      setPending(true);
      try { await save(requestId({ reason }), reason.trim()); close(); }
      catch (cause) { setError(message(cause)); }
      finally { setPending(false); }
    }}>
    <div className="nfc-form">
      {detail}
      {requireReason && <Field label="原因"><Input aria-label="原因" maxLength={180} value={reason} onChange={setReason} disabled={pending} /></Field>}
      {requireSafety && <Checkbox checked={safe} onChange={(event) => setSafe(!!event.target.checked)}>已停止手机写卡并移开原卡</Checkbox>}
      <ErrorMessage error={error} />
    </div>
  </Modal>;
}

function Field({ label, id, children }: { label: string; id?: string; children: ReactNode }) {
  return <div className="nfc-field"><span id={id}>{label}</span>{children}</div>;
}

export function PairDialog({ options, close, saved }: Props & { options: Options }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [stores, setStores] = useState<string[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRequest();
  return <Modal title="配对终端" visible onCancel={close} closable={!pending} maskClosable={false} closeOnEsc={!pending}
    okText="确认配对" confirmLoading={pending} okButtonProps={{ disabled: !/^\d{8}$/.test(code) || !name.trim() || stores.length === 0 }}
    onOk={async () => {
      if (pending) return;
      setError("");
      setPending(true);
      const body = { pairCode: code, terminalName: name.trim(), merchantId: options.merchantId, storeIds: [...stores].sort() };
      try { await api.pair({ ...body, requestId: requestId(body) }); saved(); close(); }
      catch (cause) { setError(message(cause)); }
      finally { setPending(false); }
    }}>
    <div className="nfc-form">
      <Field label="手机配对码"><Input aria-label="手机配对码" inputMode="numeric" value={code} maxLength={8} onChange={setCode} disabled={pending} /></Field>
      <Field label="终端名称"><Input aria-label="终端名称" value={name} maxLength={80} onChange={setName} disabled={pending} /></Field>
      <Field label="授权门店" id="nfc-pair-stores"><Select aria-labelledby="nfc-pair-stores" multiple filter position="topLeft" maxHeight={180} value={stores} onChange={(value) => setStores(value as string[])} disabled={pending}
        optionList={options.stores.map((store) => ({ label: store.name, value: store.id }))} /></Field>
      <ErrorMessage error={error} />
    </div>
  </Modal>;
}

export function DispatchDialog({ options, batch, close, saved }: Props & { options: Options; batch: boolean }) {
  const [storeId, setStoreId] = useState("");
  const [terminalId, setTerminalId] = useState("");
  const [entryId, setEntryId] = useState("");
  const [url, setUrl] = useState("");
  const [direct, setDirect] = useState(false);
  const [overwrite, setOverwrite] = useState(false);
  const [reason, setReason] = useState("");
  const [expiry, setExpiry] = useState(24);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<api.ImportPreview>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRequest();
  const deadline = useRef<{ hours: number; date: string }>();
  const readOnly = pending || !!preview;
  const targetTerminals = options.terminals.filter((terminal) => !terminal.revoked && terminal.storeIds.includes(storeId));
  const disabled = !storeId || !terminalId || (overwrite && !reason.trim()) || (batch ? !file : direct ? !url.trim() : !entryId);
  async function submit() {
    if (pending || disabled) return;
    setError("");
    setPending(true);
    try {
      if (preview) {
        const body = { validationId: preview.validationId, previewHash: preview.previewHash };
        await api.confirmBatch({ ...body, requestId: requestId(body) });
      } else {
        if (deadline.current?.hours !== expiry) deadline.current = { hours: expiry, date: new Date(Date.now() + expiry * 3600000).toISOString() };
        const body: api.Destination = { merchantId: options.merchantId, storeId, terminalId, expiresAt: deadline.current.date,
          writePolicy: overwrite ? "OVERWRITE" : "EMPTY_ONLY", ...(overwrite ? { overwriteReason: reason.trim() } : {}) };
        if (batch && file) {
          setPreview(await api.validateBatch(file, { ...body, requestId: requestId({ ...body, file: file.name, size: file.size, changedAt: file.lastModified }) }));
          return;
        }
        const task = { ...body, ...(direct ? { targetUrl: url.trim() } : { entryId }) };
        await api.createTask({ ...task, requestId: requestId(task) });
      }
      saved();
      close();
    } catch (cause) { setError(message(cause)); }
    finally { setPending(false); }
  }
  return <Modal title={batch ? "批量导入" : "新建写卡任务"} visible onCancel={close} closable={!pending} maskClosable={false} closeOnEsc={!pending}
    okText={preview ? "确认创建批次" : batch ? "预检文件" : "派发任务"} confirmLoading={pending}
    okButtonProps={{ disabled: disabled || !!preview && (preview.errors.length > 0 || !preview.validRows) }} onOk={submit}>
    <div className="nfc-form">
      <Field label="门店" id="nfc-dispatch-store"><Select aria-labelledby="nfc-dispatch-store" value={storeId || undefined} filter disabled={readOnly}
        optionList={options.stores.map((store) => ({ label: store.name, value: store.id }))}
        onChange={(value) => { setStoreId(String(value)); setTerminalId(""); setEntryId(""); }} /></Field>
      <Field label="写卡终端" id="nfc-dispatch-terminal"><Select aria-labelledby="nfc-dispatch-terminal" value={terminalId || undefined} filter disabled={readOnly || !storeId}
        optionList={targetTerminals.map((terminal) => ({ label: `${terminal.name} · ${terminal.online ? "在线" : "离线"}`, value: terminal.id }))}
        onChange={(value) => setTerminalId(String(value))} /></Field>
      {storeId && targetTerminals.length === 0 && <p className="nfc-muted">该门店还没有已配对的终端。</p>}
      {!batch && <>
        {options.admin && <Checkbox checked={direct} onChange={(e) => setDirect(!!e.target.checked)}>使用自定义网址</Checkbox>}
        {direct ? <Field label="HTTPS 网址"><Input aria-label="HTTPS 网址" value={url} onChange={setUrl} maxLength={2048} /></Field> :
          <Field label="二维码入口" id="nfc-dispatch-entry"><Select aria-labelledby="nfc-dispatch-entry" value={entryId || undefined} filter disabled={!storeId}
            optionList={options.entries.filter((entry) => entry.storeId === storeId).map((entry) => ({ label: entry.name, value: entry.id }))}
            onChange={(value) => setEntryId(String(value))} /></Field>}
      </>}
      <Field label="领取期限" id="nfc-dispatch-expiry"><Select aria-labelledby="nfc-dispatch-expiry" value={expiry} disabled={readOnly} onChange={(value) => setExpiry(Number(value))}
        optionList={[{value: 1, label: "1 小时"}, {value: 24, label: "24 小时"}, {value: 72, label: "3 天"}]} /></Field>
      {options.admin && <>
        <Checkbox checked={overwrite} disabled={readOnly} onChange={(e) => setOverwrite(!!e.target.checked)}>允许覆盖已有内容</Checkbox>
        {overwrite && <Field label="覆盖原因"><Input aria-label="覆盖原因" value={reason} maxLength={180} disabled={readOnly} onChange={setReason} /></Field>}
      </>}
      {batch && <Field label="导入文件">
        <input type="file" aria-label="导入文件" accept=".csv,.xlsx" disabled={readOnly} onChange={(e) => setFile(e.target.files?.[0])} />
        <span className="nfc-muted">CSV 或 XLSX，列名为 sequence、{options.admin ? "url 或 " : ""}entryId。每行一个任务。</span>
      </Field>}
      {preview && <div className="nfc-preview">
        <strong>{preview.validRows} / {preview.totalRows} 行通过预检</strong>
        {(preview.errors.length > 0 || preview.warnings.length > 0) && <ul>
          {[...preview.errors.map((issue) => ({ ...issue, label: "错误" })), ...preview.warnings.map((issue) => ({ ...issue, label: "提醒" }))]
            .map((issue, index) => <li key={index}>{issue.label} · 第 {issue.row} 行：{issue.message}</li>)}
        </ul>}
        {!!preview.rows?.length && <>
          <ul>{preview.rows.map((row) => <li className="nfc-wrap" key={row.sequence}>{row.sequence} · {row.targetUrl}</li>)}</ul>
          {preview.validRows > preview.rows.length && <span className="nfc-muted">预览显示前 {preview.rows.length} 条。</span>}
        </>}
        <Button disabled={pending} onClick={() => { setPreview(undefined); setError(""); }}>返回修改</Button>
      </div>}
      <ErrorMessage error={error} />
    </div>
  </Modal>;
}
