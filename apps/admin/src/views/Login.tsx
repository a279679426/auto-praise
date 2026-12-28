import { useEffect, useState } from "react";
import Button from "@douyinfe/semi-ui/lib/es/button";
import Input from "@douyinfe/semi-ui/lib/es/input";
import Banner from "@douyinfe/semi-ui/lib/es/banner";
import LocaleProvider from "@douyinfe/semi-ui/lib/es/locale/localeProvider";
import zhCN from "@douyinfe/semi-ui/lib/es/locale/source/zh_CN";
import { useNavigate, useSearchParams } from "react-router-dom";
import { session, useSession } from "../session";

export default function Login() {
  const current = useSession();
  const navigate = useNavigate();
  const [query] = useSearchParams();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const redirect = query.get("redirect");
  const destination =
    redirect?.startsWith("/admin/") && !redirect.startsWith("/admin/login")
      ? redirect
      : "/admin/codes";
  useEffect(() => {
    document.title = "登录 · 商家后台";
    void session.ensure().catch(() => undefined);
  }, []);
  useEffect(() => {
    if (current.user) navigate(destination, { replace: true });
  }, [current.user, destination, navigate]);
  return (
    <LocaleProvider locale={zhCN}>
      <main className="login-page">
        <section className="login-panel">
          <h1>登录商家后台</h1>
          {query.has("expired") && <p role="status">登录已失效，请重新登录</p>}
          {(error || current.error) && (
            <Banner
              type="danger"
              closeIcon={null}
              description={error || current.error}
            />
          )}
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              if (pending) return;
              setAttempted(true);
              if (!username || !password) {
                setError(!username ? "请输入账号" : "请输入密码");
                return;
              }
              setPending(true);
              setError("");
              try {
                await session.login(username.trim(), password);
                navigate(destination, { replace: true });
              } catch (cause) {
                setError(cause instanceof Error ? cause.message : "登录失败");
              } finally {
                setPending(false);
              }
            }}
          >
            <label className="field">
              <span>账号</span>
              <Input
                aria-label="账号"
                value={username}
                onChange={setUsername}
                autoFocus
                autoComplete="username"
                maxLength={64}
                disabled={pending}
              />
            </label>
            <label className="field">
              <span>密码</span>
              <Input
                aria-label="密码"
                value={password}
                onChange={setPassword}
                mode="password"
                autoComplete="current-password"
                maxLength={72}
                disabled={pending}
              />
            </label>
            <Button htmlType="submit" theme="solid" block loading={pending}>
              登录
            </Button>
          </form>
          {attempted && !error && pending && (
            <span role="status" className="sr-only">
              登录中
            </span>
          )}
        </section>
      </main>
    </LocaleProvider>
  );
}
