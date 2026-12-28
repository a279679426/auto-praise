import React, { Suspense, lazy, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { session, useSession } from "./session";
import "@douyinfe/semi-ui/lib/es/_base/base.css";
import "./styles.css";

const Admin = lazy(() => import("./views/Admin"));
const Login = lazy(() => import("./views/Login"));
const PublicEntry = lazy(() => import("./views/PublicEntry"));
function Guard() {
  const current = useSession();
  const location = useLocation();
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    void session.ensure().catch(() => undefined);
  }, [retry]);
  if (!current.ready)
    return (
      <main className="connection-state">
        {current.error ? (
          <>
            <p role="alert">{current.error}</p>
            <button onClick={() => setRetry((n) => n + 1)}>重试</button>
          </>
        ) : (
          <p role="status">正在连接…</p>
        )}
      </main>
    );
  if (!current.user)
    return (
      <Navigate
        replace
        to={`/admin/login?redirect=${encodeURIComponent(location.pathname + location.search)}${current.expired ? "&expired=1" : ""}`}
      />
    );
  return <Outlet />;
}
function App() {
  return (
    <BrowserRouter>
      <Suspense
        fallback={
          <p className="connection-state" role="status">
            加载中…
          </p>
        }
      >
        <Routes>
          <Route path="/" element={<Navigate replace to="/admin/codes" />} />
          <Route path="/admin/login" element={<Login />} />
          <Route element={<Guard />}>
            <Route path="/admin/*" element={<Admin />} />
          </Route>
          <Route path="/t/:entryCode" element={<PublicEntry />} />
          <Route
            path="*"
            element={
              <main className="connection-state">
                <h1>页面不存在</h1>
                <a href="/admin/codes">返回后台</a>
              </main>
            }
          />
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
