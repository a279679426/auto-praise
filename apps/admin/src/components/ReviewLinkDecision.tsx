import { useState } from "react";
import Button from "@douyinfe/semi-ui/lib/es/button";
import Input from "@douyinfe/semi-ui/lib/es/input";
import Modal from "@douyinfe/semi-ui/lib/es/modal";
import type { Store } from "../api/types";
import { reviewStoreLinks } from "../api/workspace";
import { ErrorMessage, message } from "./Dialogs";

export function ReviewLinkDecision({ store, close, saved }: {
  store: Store;
  close: () => void;
  saved: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const request = store.reviewLinkRequest;
  if (!request || request.status !== "pending") return null;
  const requestId = request.id;
  const links = [
    { label: "美团", current: store.meituanReviewUrl, proposed: request.meituanReviewUrl },
    { label: "大众点评", current: store.dianpingReviewUrl, proposed: request.dianpingReviewUrl },
  ];
  async function decide(decision: "approved" | "rejected") {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await reviewStoreLinks(store.id, { requestId, decision, reason: decision === "rejected" ? reason.trim() : undefined });
      saved();
      close();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setPending(false);
    }
  }

  return <Modal visible title="审核评价链接" width="min(640px, calc(100vw - 32px))" maskClosable={false} closable={!pending}
    closeOnEsc={!pending} onCancel={close} footer={<div className="actions">
      <Button disabled={pending} onClick={close}>取消</Button>
      <Button type="danger" disabled={pending || !reason.trim()} onClick={() => void decide("rejected")}>驳回</Button>
      <Button theme="solid" disabled={pending} onClick={() => void decide("approved")}>通过并生效</Button>
    </div>}>
    <p className="dialog-context">{store.name}</p>
    {links.map(({ label, current, proposed }) => <dl className="review-link-comparison" key={label}>
      <dt>{label} · 当前</dt><dd>{current || "未设置"}</dd>
      <dt>{label} · 申请</dt><dd>{proposed || "未设置"}
        {proposed && <> <a href={proposed} target={/^https?:/i.test(proposed) ? "_blank" : undefined} rel="noopener noreferrer">核对{label}链接</a></>}
      </dd>
    </dl>)}
    <p>申请默认平台 · {request.defaultPlatform === "meituan" ? "美团" : request.defaultPlatform === "dianping" ? "大众点评" : "不指定"}</p>
    <label className="field">驳回原因<Input aria-label="驳回原因" maxLength={500} value={reason} onChange={setReason} disabled={pending} /></label>
    <ErrorMessage error={error} />
  </Modal>;
}
