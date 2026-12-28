import { useState } from "react";
import Input from "@douyinfe/semi-ui/lib/es/input";
import Modal from "@douyinfe/semi-ui/lib/es/modal";
import type { Detection } from "../api/nfc";
import { writeConnectedCard } from "../api/nfc";
import type { Store } from "../api/types";
import { ErrorMessage, message } from "./Dialogs";

export function NfcCardEdit({ card, connected, stores, close, saved }: {
  card: Detection;
  connected: boolean;
  stores: Store[];
  close: () => void;
  saved: () => void;
}) {
  const options = stores.filter((store) => store.status === "active" && card.storeIds.includes(store.id));
  const [storeId, setStoreId] = useState(options.length === 1 ? options[0]?.id ?? "" : "");
  const [targetUrl, setTargetUrl] = useState(card.readbackUrl ?? "");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const canEdit = connected && !!card.sessionId;

  async function submit() {
    if (!canEdit || pending || !card.sessionId) return;
    setPending(true);
    setError("");
    try {
      await writeConnectedCard(card.uid, {
        requestId: crypto.randomUUID(), sessionId: card.sessionId,
        storeId, targetUrl: targetUrl.trim(), reason: reason.trim(),
      });
      saved();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setPending(false);
    }
  }

  return <Modal title="修改卡片网址" visible onCancel={close} onOk={submit} okText="提交写入"
    confirmLoading={pending} closable={!pending} maskClosable={false} closeOnEsc={!pending}
    cancelButtonProps={{ disabled: pending }}
    okButtonProps={{ disabled: !canEdit || !storeId || !targetUrl.trim() || !reason.trim() }}>
    <div className="nfc-form">
      <p>标签编号 <strong>{card.uid}</strong></p>
      {!canEdit && <p role="status">卡片已断开或连接已失效。请重新贴卡后再修改。</p>}
      <label className="nfc-field">授权门店
        <select className="nfc-status-filter" value={storeId} onChange={(event) => setStoreId(event.target.value)} disabled={!canEdit || pending}>
          <option value="">选择门店</option>
          {options.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
        </select>
      </label>
      <div className="nfc-field"><span>写入网址</span><Input aria-label="写入网址" maxLength={2048} value={targetUrl} onChange={setTargetUrl} disabled={!canEdit || pending} /></div>
      <div className="nfc-field"><span>覆盖原因</span><Input aria-label="覆盖原因" maxLength={500} value={reason} onChange={setReason} disabled={!canEdit || pending} /></div>
      <ErrorMessage error={error} />
    </div>
  </Modal>;
}
