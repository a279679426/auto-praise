import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { rawRequest } from "../api/http";
import { dianpingPrefillUrl, meituanRatedUrl } from "../api/review-prefill";
import type { PlatformButton } from "../api/types";
import { useGeneration } from "../hooks/useGeneration";

interface Entry {
  storeName: string;
  status: "ready" | "setup_required";
  platforms?: PlatformButton[];
}
const platformIcons = {
  meituan: new URL("../assets/platforms/meituan.jpg", import.meta.url).href,
  dianping: new URL("../assets/platforms/dianping.jpg", import.meta.url).href,
};
const isAppLink = (url: string) => /^(?:imeituan|dianping):/.test(url);

function Review({ code, platforms, generationReady }: {
  code: string;
  platforms: PlatformButton[];
  generationReady: boolean;
}) {
  const [selected, setSelected] = useState<PlatformButton["platform"]>();
  const draft = useGeneration(code, generationReady && !!selected);
  const [notice, setNotice] = useState("");
  const [opening, setOpening] = useState(false);
  const platform = platforms.find((item) => item.platform === selected);
  const text = draft.task?.status === "succeeded" ? draft.text.trim() : "";
  const preparing = generationReady && !text && !draft.error && (!draft.task || draft.working);
  const inWeChat = /MicroMessenger/i.test(navigator.userAgent);
  const onAndroid = /Android/i.test(navigator.userAgent);
  const targetUrl = platform && (onAndroid ? meituanRatedUrl(platform) : platform.url);
  const prefillUrl = platform && onAndroid ? dianpingPrefillUrl(platform, text) : null;

  async function copyAndOpen(target: PlatformButton, url: string) {
    if (!text || opening) return;
    let opened: Window | null = null;
    setOpening(true);
    setNotice("");
    try {
      // 两个操作都在用户点击期间发起，等待复制成功后再导航。
      const copying = navigator.clipboard.writeText(text);
      if (!isAppLink(url)) {
        opened = window.open("about:blank", "_blank");
        if (opened) opened.opener = null;
      }
      await copying;
    } catch {
      opened?.close();
      setOpening(false);
      setNotice("复制失败，请允许浏览器使用剪贴板后重试。");
      return;
    }
    try {
      setNotice("文案已复制，请在评价页粘贴并核对评分。");
      if (opened && !opened.closed) opened.location.replace(url);
      else window.location.assign(url);
    } catch {
      opened?.close();
      setNotice(`文案已复制，请手动打开${target.label}并粘贴。`);
    } finally {
      setOpening(false);
    }
  }

  return (
    <section className="review">
      <fieldset className="review-platform-picker" disabled={opening}>
        <legend>选择评价平台</legend>
        <div className="review-platform-options">
          {platforms.map((item) => (
            <label className="review-platform-option" key={item.platform}>
              <input type="radio" name="review-platform" value={item.platform}
                checked={item.platform === selected}
                onChange={() => { setSelected(item.platform); setNotice(""); }} />
              <span className="review-platform-tile">
                <img src={platformIcons[item.platform]} width="48" height="48" alt="" />
                <span>{item.label}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {platform && targetUrl && (prefillUrl ? (
        <a className="public-button review-open-link primary" href={prefillUrl}>
          打开{platform.label}评价页
        </a>
      ) : generationReady ? (
        <button className="public-button primary" type="button" disabled={opening || preparing}
          onClick={() => {
            if (text) void copyAndOpen(platform, targetUrl);
            else void draft.start(!draft.error);
          }}>
          {preparing ? "正在准备评价文案…" : text ? `打开${platform.label}评价页` : "重新准备文案"}
        </button>
      ) : (
        <a className="public-button review-open-link primary" href={targetUrl}
          target={isAppLink(targetUrl) ? undefined : "_blank"} rel="noopener noreferrer">
          打开{platform.label}评价页
        </a>
      ))}
      {platform && generationReady && !preparing && !text &&
        <p role="alert">{draft.error || draft.task?.message || "暂未取得评价文案，请重试。"}</p>}
      {platform && generationReady && (
        <p role="status">{notice || (prefillUrl ? "请在评价页核对文案和总体评分，并选择分项。" :
          text ? "打开时自动复制文案，请在评价页粘贴。" : preparing ? "正在生成评价文案。" : "")}</p>
      )}
      {platform && inWeChat && <p>如果微信无法打开平台，请使用手机系统浏览器访问此门店页。</p>}
    </section>
  );
}
export default function PublicEntry() {
  const code = useParams().entryCode ?? "";
  const [entry, setEntry] = useState<Entry>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setEntry(undefined);
    setError("");
    void rawRequest<Entry>(`public/entries/${encodeURIComponent(code)}`, {
      signal: controller.signal,
    })
      .then((value) => {
        if (!controller.signal.aborted) {
          setEntry(value);
          document.title = value.storeName;
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted)
          setError(cause instanceof Error ? cause.message : "暂时无法打开");
      });
    return () => controller.abort();
  }, [code, retry]);
  return (
    <main className="public-page">
      {error ? (
        <>
          <h1>暂时无法打开</h1>
          <p role="alert">{error}</p>
          <button
            className="public-button"
            onClick={() => setRetry((n) => n + 1)}
          >
            重试
          </button>
        </>
      ) : !entry ? (
        <p role="status">加载中…</p>
      ) : (
        <>
          <header className="public-store">{entry.storeName}</header>
          {!entry.platforms?.length ? (
            <>
              <h1>评价入口尚未配置</h1>
              <p>请联系店员</p>
            </>
          ) : (
            <Review key={code} code={code} platforms={entry.platforms} generationReady={entry.status === "ready"} />
          )}
        </>
      )}
    </main>
  );
}
