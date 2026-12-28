import { useCallback, useEffect, useState } from "react";
import Banner from "@douyinfe/semi-ui/lib/es/banner";
import Button from "@douyinfe/semi-ui/lib/es/button";
import LocaleProvider from "@douyinfe/semi-ui/lib/es/locale/localeProvider";
import Table from "@douyinfe/semi-ui/lib/es/table";
import Tag from "@douyinfe/semi-ui/lib/es/tag";
import { IconQrCode, IconHome, IconUserGroup, IconWifi, IconPlus, IconPlay, IconPause } from "@douyinfe/semi-icons";
import zhCN from "@douyinfe/semi-ui/lib/es/locale/source/zh_CN";
import {
  NavLink,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useSearchParams,
} from "react-router-dom";
import { session, useSession } from "../session";
import * as api from "../api/workspace";
import type { Merchant, QrEntry, Store } from "../api/types";
import { usePagedList } from "../hooks/usePagedList";
import Nfc from "./Nfc";
import { ReviewLinkDecision } from "../components/ReviewLinkDecision";
import { CopyIdentifier, ListFilter, ListPager, ListSummary, ListToolbar, formatListTime, statusOptions } from "../components/AdminList";
import {
  ErrorMessage,
  message,
  NameDialog,
  QrPreview,
  StoreSettings,
} from "../components/Dialogs";

function Status({ status }: { status: string }) {
  return (
    <Tag color={status === "active" ? "green" : "grey"} type="light">
      {status === "active" ? "启用" : "停用"}
    </Tag>
  );
}
function Heading({
  title,
  children,
  icon,
}: {
  title: string;
  icon?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="page-heading">
      <div className="list-heading-label">{icon && <span className="list-heading-icon" aria-hidden="true">{icon}</span>}<h1>{title}</h1></div>
      <div className="actions">{children}</div>
    </header>
  );
}
function ListError({ error, retry }: { error: string; retry: () => void }) {
  return error ? (
    <div className="list-error">
      <ErrorMessage error={error} />
      <Button onClick={retry}>重试</Button>
    </div>
  ) : null;
}
function Merchants() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const fetcher = useCallback((page: number, signal: AbortSignal, size: number) =>
    api.merchants(page, signal, size, { search, status }), [search, status]);
  const list = usePagedList(fetcher);
  const [create, setCreate] = useState(false);
  const [parent, setParent] = useState<Merchant>();
  const navigate = useNavigate();
  return (
    <>
      <Heading title="商家" icon={<IconUserGroup />}>
        <Button theme="solid" icon={<IconPlus aria-hidden />} onClick={() => setCreate(true)}>
          新建商家
        </Button>
      </Heading>
      <ListError error={list.error} retry={() => void list.load()} />
      <section className="admin-list-panel">
        <ListToolbar label="搜索商家名称" search={search} onSearch={(value) => { setSearch(value); list.setPage(1); }} refresh={() => void list.load()}>
          <ListFilter label="状态" value={status} options={statusOptions} onChange={(value) => { setStatus(value); list.setPage(1); }} />
        </ListToolbar>
      <div
        className="table-region"
        role="region"
        aria-label="列表"
        tabIndex={0}
      >
        <Table
          rowKey="id"
          loading={list.pending}
          dataSource={list.items}
          pagination={false}
          empty={
            <div className="empty">
              <h2>{search || status ? "没有匹配的记录" : "还没有商家"}</h2>
            </div>
          }
          columns={[
            {
              title: "商家名称",
              dataIndex: "name",
              render: (name: string) => (
                <span className="record-name">{name}</span>
              ),
            },
            { title: "关联门店数", dataIndex: "storeCount", render: (value?: number) => value == null ? "—" : value },
            { title: "更新时间", dataIndex: "updatedAt", render: formatListTime },
            {
              title: "状态",
              width: 100,
              render: (_, row: Merchant) => <Status status={row.status} />,
            },
            {
              title: "操作",
              width: 210,
              render: (_, row: Merchant) => (
                <div className="actions">
                  <Button
                    theme="borderless"
                    disabled={row.status !== "active"}
                    onClick={() => setParent(row)}
                  >
                    添加门店
                  </Button>
                  <Button
                    theme="borderless"
                    onClick={() => navigate("/admin/stores?merchant=" + encodeURIComponent(row.id))}
                  >
                    前往门店
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </div>
        <ListPager {...list} />
      </section>
      {create && (
        <NameDialog
          title="新建商家"
          close={() => setCreate(false)}
          submit={async (name, requestId) => {
            await api.createMerchant({ name, requestId });
            await list.load();
          }}
        />
      )}
      {parent && (
        <NameDialog
          title="新建门店"
          close={() => setParent(undefined)}
          submit={async (name, requestId) => {
            await api.createStore({ name, requestId, merchantId: parent.id });
            await list.load();
          }}
        />
      )}
    </>
  );
}
function Stores() {
  const user = useSession().user!;
  const navigate = useNavigate();
  const [create, setCreate] = useState(false);
  const [settings, setSettings] = useState<Store>();
  const [review, setReview] = useState<Store>();
  const [qr, setQr] = useState<QrEntry>();
  const [qrLoading, setQrLoading] = useState("");
  const [qrError, setQrError] = useState("");
  const [query, setQuery] = useSearchParams();
  const merchantId = query.get("merchant") ?? "";
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const fetcher = useCallback((page: number, signal: AbortSignal, size: number) =>
    api.stores(page, signal, size, { search, status, merchantId }), [search, status, merchantId]);
  const list = usePagedList(fetcher);
  const canManage = user.role !== "store_operator";
  async function openQr(store: Store) {
    if (qrLoading) return;
    setQrLoading(store.id);
    setQrError("");
    try {
      setQr(store.qrEntryId ? await api.entry(store.qrEntryId) : await api.storeQr(store.id));
      if (!store.qrEntryId) void list.load();
    } catch (cause) {
      setQrError(message(cause));
    } finally {
      setQrLoading("");
    }
  }
  return (
    <>
      <Heading title="门店" icon={<IconHome />}>
        {canManage && (
          <Button
            theme="solid"
            onClick={() =>
              user.role === "platform_admin"
                ? navigate("/admin/merchants?intent=store")
                : setCreate(true)
            }
          >
            新建门店
          </Button>
        )}
      </Heading>
      {query.get("intent") === "qr" && (
        <Banner type="info" closeIcon={null} description="选择门店查看二维码" />
      )}
      <ListError error={list.error} retry={() => void list.load()} />
      <ErrorMessage error={qrError} />
      <section className="admin-list-panel">
        <ListToolbar label="搜索门店名称" search={search} onSearch={(value) => { setSearch(value); list.setPage(1); }} refresh={() => void list.load()}>
          <ListFilter label="状态" value={status} options={statusOptions} onChange={(value) => { setStatus(value); list.setPage(1); }} />
          {merchantId && <Button onClick={() => {
            const next = new URLSearchParams(query); next.delete("merchant"); setQuery(next); list.setPage(1);
          }}>查看全部商家门店</Button>}
        </ListToolbar>
      <div
        className="table-region"
        role="region"
        aria-label="列表"
        tabIndex={0}
      >
        <Table
          rowKey="id"
          dataSource={list.items}
          loading={list.pending}
          pagination={false}
          empty={
            <div className="empty">
              <h2>{search || status || merchantId ? "没有匹配的记录" : "还没有门店"}</h2>
            </div>
          }
          columns={[
            {
              title: "门店名称",
              dataIndex: "name",
              render: (name: string, row: Store) => (
                <div>
                  <span className="record-name">{name}</span>
                  {row.merchantName && <small>{row.merchantName}</small>}
                </div>
              ),
            },
            {
              title: "评价平台",
              render: (_, row: Store) => <div>{(
                [
                  row.meituanReviewUrl ? "美团" : "",
                  row.dianpingReviewUrl ? "大众点评" : "",
                ]
                  .filter(Boolean)
                  .join(" / ") || "未设置")}
                {row.reviewLinkRequest?.status === "pending" && <small>待审核</small>}
                {row.reviewLinkRequest?.status === "rejected" && <small>已驳回</small>}
              </div>,
            },
            {
              title: "状态",
              width: 90,
              render: (_, row: Store) => <Status status={row.status} />,
            },
            {
              title: "操作",
              width: 300,
              render: (_, row: Store) => (
                <div className="actions">
                  {canManage && (
                    <Button theme="borderless" onClick={() => setSettings(row)}>
                      评价设置
                    </Button>
                  )}
                  {user.role === "platform_admin" && row.reviewLinkRequest?.status === "pending" &&
                    <Button theme="borderless" onClick={() => setReview(row)}>审核链接</Button>}
                  <Button
                    theme="borderless"
                    disabled={!!qrLoading || (!row.qrEntryId && row.status !== "active")}
                    loading={qrLoading === row.id}
                    onClick={() => void openQr(row)}
                  >
                    {row.qrEntryId ? "查看二维码" : "生成二维码"}
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </div>
        <ListPager {...list} />
      </section>
      {create && (
        <NameDialog
          title="新建门店"
          close={() => setCreate(false)}
          submit={async (name, requestId) => {
            await api.createStore({ name, requestId });
            await list.load();
          }}
        />
      )}
      {qr && <QrPreview entry={qr} close={() => setQr(undefined)} />}
      {settings && (
        <StoreSettings
          store={settings}
          close={() => setSettings(undefined)}
          saved={() => void list.load()}
        />
      )}
      {review && <ReviewLinkDecision store={review} close={() => setReview(undefined)} saved={() => void list.load()} />}
    </>
  );
}
function Codes() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [storeId, setStoreId] = useState("");
  const [stores, setStores] = useState<Store[]>([]);
  const [storeError, setStoreError] = useState("");
  const [lookupVersion, setLookupVersion] = useState(0);
  const fetcher = useCallback((page: number, signal: AbortSignal, size: number) =>
    api.entries(page, signal, size, { search, status, storeId }), [search, status, storeId]);
  const list = usePagedList(fetcher);
  useEffect(() => {
    const controller = new AbortController();
    void api.allPages(api.stores, controller.signal).then((items) => {
      if (!controller.signal.aborted) { setStores(items); setStoreError(""); }
    }).catch((cause) => {
      if (!controller.signal.aborted) setStoreError(message(cause));
    });
    return () => controller.abort();
  }, [lookupVersion]);
  const navigate = useNavigate();
  const [query, setQuery] = useSearchParams();
  const [preview, setPreview] = useState<QrEntry>();
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const previewId = query.get("preview");
  useEffect(() => {
    if (!previewId) return;
    const controller = new AbortController();
    void api.entry(previewId, controller.signal).then((entry) => {
      if (controller.signal.aborted) return;
      setPreview(entry);
      setQuery((current) => {
        const next = new URLSearchParams(current);
        next.delete("preview");
        return next;
      }, { replace: true });
    }).catch((cause) => {
      if (!controller.signal.aborted) setError(message(cause));
    });
    return () => controller.abort();
  }, [previewId, setQuery]);
  async function toggle(row: QrEntry) {
    if (pending) return;
    setPending(row.id);
    setError("");
    try {
      await api.changeEntryStatus(
        row.id,
        row.status === "active" ? "disabled" : "active",
      );
      await list.load();
    } catch (e) {
      setError(message(e));
    } finally {
      setPending("");
    }
  }
  return (
    <>
      <Heading title="二维码入口" icon={<IconQrCode />}>
        <Button
          theme="solid"
          icon={<IconPlus aria-hidden />}
          onClick={() => navigate("/admin/stores?intent=qr")}
        >
          门店二维码
        </Button>
      </Heading>
      <ErrorMessage error={error} />
      <ListError error={list.error} retry={() => void list.load()} />
      {list.summary && !list.error && <ListSummary metrics={[
        { label: "二维码入口", value: list.summary.total, icon: <IconQrCode /> },
        { label: "已启用", value: list.summary.active, icon: <IconPlay />, tone: "success" },
        { label: "已停用", value: list.summary.disabled, icon: <IconPause />, tone: "muted" },
      ]} />}
      <ListError error={storeError} retry={() => setLookupVersion((version) => version + 1)} />
      <section className="admin-list-panel codes-panel">
        <ListToolbar label="搜索入口名称或编码" search={search} onSearch={(value) => { setSearch(value); list.setPage(1); }} refresh={() => void list.load()}>
          <ListFilter label="所属门店" value={storeId} options={[["", "全部门店"], ...stores.map((store) =>
            [store.id, store.merchantName ? store.merchantName + " · " + store.name : store.name] as const
          )]} onChange={(value) => { setStoreId(value); list.setPage(1); }} />
          <ListFilter label="状态" value={status} options={statusOptions} onChange={(value) => { setStatus(value); list.setPage(1); }} />
        </ListToolbar>
      <div
        className="table-region"
        role="region"
        aria-label="列表"
        tabIndex={0}
      >
        <Table
          rowKey="id"
          dataSource={list.items}
          loading={list.pending}
          pagination={false}
          empty={
            <div className="empty">
              <h2>{search || status || storeId ? "没有匹配的记录" : "还没有二维码入口"}</h2>
              {!search && !status && !storeId && <Button onClick={() => navigate("/admin/stores?intent=qr")}>选择门店</Button>}
            </div>
          }
          columns={[
            {
              title: "入口名称",
              dataIndex: "name",
              render: (name: string) => <span className="record-name">{name}</span>,
            },
            { title: "入口编码", dataIndex: "deviceNo", render: (value: string) => <CopyIdentifier value={value} label="复制入口编码" /> },
            { title: "所属门店", dataIndex: "storeName" },
            {
              title: "状态",
              width: 90,
              render: (_, row: QrEntry) => <Status status={row.status} />,
            },
            {
              title: "操作",
              width: 280,
              render: (_, row: QrEntry) => (
                <div className="actions">
                  <Button theme="borderless" onClick={() => setPreview(row)}>
                    查看二维码
                  </Button>
                  <Button
                    theme="borderless"
                    disabled={!!pending}
                    loading={pending === row.id}
                    onClick={() => void toggle(row)}
                  >
                    {row.status === "active" ? "停用" : "启用"}
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </div>
        <ListPager {...list} />
      </section>
      {preview && (
        <QrPreview entry={preview} close={() => setPreview(undefined)} />
      )}
    </>
  );
}
export default function Admin() {
  const user = useSession().user!;
  const [error, setError] = useState("");
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    document.title = "商家后台";
  }, []);
  return (
    <LocaleProvider locale={zhCN}>
      <div className="admin-shell">
        <aside className="sidebar">
          <div className="brand">商家后台</div>
          <nav aria-label="主导航">
            <NavLink to="/admin/codes">
              <IconQrCode aria-hidden />
              二维码入口
            </NavLink>
            <NavLink to="/admin/nfc"><IconWifi aria-hidden />NFC 写卡</NavLink>
            <NavLink to="/admin/stores">
              <IconHome aria-hidden />
              门店
            </NavLink>
            {user.role === "platform_admin" && (
              <NavLink to="/admin/merchants">
                <IconUserGroup aria-hidden />
                商家
              </NavLink>
            )}
          </nav>
        </aside>
        <div className="workspace">
          <header className="account-bar">
            <span>{user.username}</span>
            <Button
              theme="borderless"
              loading={leaving}
              onClick={() => {
                setLeaving(true);
                void session
                  .logout()
                  .catch((e) => setError(message(e)))
                  .finally(() => setLeaving(false));
              }}
            >
              退出登录
            </Button>
          </header>
          <main className="workspace-main">
            <ErrorMessage error={error} />
            <Routes>
              <Route index element={<Navigate replace to="codes" />} />
              <Route path="codes" element={<Codes />} />
              <Route path="nfc" element={<Nfc />} />
              <Route path="stores" element={<Stores />} />
              <Route
                path="merchants"
                element={
                  user.role === "platform_admin" ? (
                    <Merchants />
                  ) : (
                    <h1>无权访问此页面</h1>
                  )
                }
              />
              <Route path="*" element={<h1>页面不存在</h1>} />
            </Routes>
          </main>
        </div>
      </div>
    </LocaleProvider>
  );
}
