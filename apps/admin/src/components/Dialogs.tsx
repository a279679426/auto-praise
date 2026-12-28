import { useEffect, useRef, useState } from "react";
import Banner from "@douyinfe/semi-ui/lib/es/banner";
import Button from "@douyinfe/semi-ui/lib/es/button";
import Input from "@douyinfe/semi-ui/lib/es/input";
import Modal from "@douyinfe/semi-ui/lib/es/modal";
import Select from "@douyinfe/semi-ui/lib/es/select";
import type { QrEntry, Store } from "../api/types";
import * as api from "../api/workspace";

export const message = (cause: unknown) =>
  cause instanceof Error ? cause.message : "操作失败，请重试";
export function ErrorMessage({ error }: { error: string }) {
  return error ? (
    <Banner type="danger" closeIcon={null} description={error} />
  ) : null;
}
export function NameDialog({
  title,
  close,
  submit,
}: {
  title: string;
  close: () => void;
  submit: (name: string, requestId: string) => Promise<void>;
}) {
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(crypto.randomUUID());
  async function save() {
    if (pending) return;
    if (!name.trim()) {
      setError("请输入名称");
      return;
    }
    setPending(true);
    setError("");
    try {
      await submit(name.trim(), requestId.current);
      close();
    } catch (e) {
      setError(message(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <Modal
      visible
      title={title}
      width="min(480px, calc(100vw - 32px))"
      onCancel={close}
      maskClosable={false}
      closeOnEsc={!pending}
      closable={!pending}
      onOk={() => void save()}
      okText="创建"
      cancelText="取消"
      confirmLoading={pending}
      cancelButtonProps={{ disabled: pending, autoFocus: false }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <ErrorMessage error={error} />
        <label className="field">
          <span>名称</span>
          <Input
            aria-label="名称"
            autoFocus
            maxLength={80}
            value={name}
            onChange={setName}
            disabled={pending}
          />
        </label>
      </form>
    </Modal>
  );
}
export function StoreSettings({
  store,
  close,
  saved,
}: {
  store: Store;
  close: () => void;
  saved: () => void;
}) {
  const draft = store.reviewLinkRequest?.status === "pending" ? store.reviewLinkRequest : store;
  const [meituan, setMeituan] = useState(draft.meituanReviewUrl ?? "");
  const [dianping, setDianping] = useState(draft.dianpingReviewUrl ?? "");
  const [platform, setPlatform] = useState<string>(draft.defaultPlatform ?? "");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (pending) return;
    if (
      (platform === "meituan" && !meituan.trim()) ||
      (platform === "dianping" && !dianping.trim())
    ) {
      setError("请填写默认平台的评价链接");
      return;
    }
    try {
      if (meituan.trim() && !["http:", "https:", "imeituan:"].includes(new URL(meituan.trim()).protocol)) throw new Error();
      if (dianping.trim() && !["http:", "https:", "dianping:"].includes(new URL(dianping.trim()).protocol)) throw new Error();
    } catch {
      setError("请填写完整的 HTTP、HTTPS 链接，或对应平台的评价页直达链接。");
      return;
    }
    setPending(true);
    setError("");
    try {
      await api.updateStore(store.id, {
        meituanReviewUrl: meituan.trim() || null,
        dianpingReviewUrl: dianping.trim() || null,
        defaultPlatform: platform ? (platform as "meituan" | "dianping") : null,
      });
      saved();
      close();
    } catch (e) {
      setError(message(e));
    } finally {
      setPending(false);
    }
  }
  return (
    <Modal
      visible
      title="评价设置"
      width="min(560px, calc(100vw - 32px))"
      onCancel={close}
      maskClosable={false}
      closable={!pending}
      closeOnEsc={!pending}
      onOk={() => void save()}
      confirmLoading={pending}
      cancelButtonProps={{ disabled: pending, autoFocus: false }}
      okText="提交审核"
      okButtonProps={{ disabled: meituan.trim() === (draft.meituanReviewUrl ?? "") &&
        dianping.trim() === (draft.dianpingReviewUrl ?? "") && platform === (draft.defaultPlatform ?? "") }}
      cancelText="取消"
    >
      <ErrorMessage error={error} />
      <p className="dialog-context">{store.name}</p>
      {store.reviewLinkRequest?.status === "pending" && <p role="status">待审核 · 当前生效地址继续使用</p>}
      {store.reviewLinkRequest?.status === "rejected" && <p role="status">已驳回 · {store.reviewLinkRequest.reason}</p>}
      <label className="field">
        <span>美团评价链接</span>
        <Input
          aria-label="美团评价链接"
          autoFocus
          value={meituan}
          onChange={setMeituan}
          disabled={pending}
          maxLength={2048}
        />
        <small>支持 HTTP、HTTPS 和 imeituan:// 评价页直达链接。</small>
      </label>
      <label className="field">
        <span>大众点评评价链接</span>
        <Input
          aria-label="大众点评评价链接"
          value={dianping}
          onChange={setDianping}
          disabled={pending}
          maxLength={2048}
        />
        <small>支持 HTTP、HTTPS 和 dianping:// 评价页直达链接。</small>
      </label>
      <label className="field">
        <span>默认平台</span>
        <Select
          aria-label="默认平台"
          value={platform}
          disabled={pending}
          onChange={(v) => setPlatform(String(v))}
          optionList={[
            { value: "", label: "不指定" },
            { value: "meituan", label: "美团" },
            { value: "dianping", label: "大众点评" },
          ]}
        />
      </label>
    </Modal>
  );
}
export function QrPreview({
  entry,
  close,
}: {
  entry: QrEntry;
  close: () => void;
}) {
  const [image, setImage] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let disposed = false;
    let url = "";
    setError("");
    setImage("");
    void api
      .entryImage(entry.id)
      .then((blob) => {
        if (!disposed) {
          url = URL.createObjectURL(blob);
          setImage(url);
        }
      })
      .catch((e) => {
        if (!disposed) setError(message(e));
      });
    return () => {
      disposed = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [entry.id, retry]);
  return (
    <Modal
      visible
      title="二维码"
      width="min(480px, calc(100vw - 32px))"
      onCancel={close}
      footer={<Button onClick={close}>关闭</Button>}
    >
      <p className="dialog-context">
        {entry.storeName} · {entry.name}
      </p>
      <ErrorMessage error={error} />
      <div className="qr-image">
        {image ? (
          <img src={image} alt={`${entry.name}二维码`} />
        ) : error ? (
          <Button onClick={() => setRetry((n) => n + 1)}>重试</Button>
        ) : (
          <span role="status">加载中…</span>
        )}
      </div>
      {entry.access !== "public" && (
        <Banner
          type="warning"
          closeIcon={null}
          description={
            entry.access === "local"
              ? "当前链接仅本机可访问"
              : "当前链接仅局域网可访问"
          }
        />
      )}
      <div className="actions">
        {image && (
          <a
            className="download-link"
            href={image}
            download={`二维码-${entry.deviceNo}.png`}
          >
            下载二维码
          </a>
        )}
      </div>
    </Modal>
  );
}
