import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { join, resolve, dirname } from "node:path";
import { parseEnv } from "node:util";
import { loadProjectEnvironment, projectRoot } from "../../scripts/environment.mjs";
import { require } from "./business-fixture.mjs";

const zip = resolve(process.argv[2]);
const verifyQrOrigin = process.argv.includes("--verify-qr-origin");
const directory = join(projectRoot, "test/reports", "windows-package-" + randomUUID().slice(0, 8));
await mkdir(directory, { recursive: true });
const childEnv = { ...process.env };
for (const key of Object.keys(parseEnv(await readFile(join(projectRoot, ".env"), "utf8")))) delete childEnv[key];
loadProjectEnvironment();
const url = new URL(process.env.DATABASE_URL);
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
url.pathname = "/auto_praise_acceptance_" + randomUUID().replaceAll("-", "");
const probe = createServer();
await new Promise((done, reject) => { probe.once("error", reject); probe.listen(0, "127.0.0.1", done); });
const port = probe.address().port;
await new Promise((done) => probe.close(done));
const base = "http://127.0.0.1:" + port;

const run = (exe, args, extra) => spawnSync(exe, args, {
  cwd: directory, env: childEnv, encoding: "utf8", timeout: 170000, windowsHide: true, ...extra,
});
const bat = (action, options = "--no-pause", input) =>
  run("cmd.exe", ["/d", "/c", "call", action + ".bat", options], { input });
const record = { status: "FAIL", zip, directory, port, checks: [] };
let serviceStarted = false;
let db;

async function expectBat(action, expected = 0, options, input) {
  const result = bat(action, options, input);
  await writeFile(join(directory, action + "-" + (record.checks.length + 1) + ".log"),
    (result.stdout ?? "") + "\n" + (result.stderr ?? ""), "utf8");
  assert.equal(result.status, expected, action + " failed, inspect the deployment log");
  return result.stdout;
}

try {
  assert.equal(run("tar.exe", ["-xf", zip, "-C", directory]).status, 0);
  const manifest = JSON.parse(await readFile(join(directory, "manifest.json"), "utf8"));
  for (const entry of manifest.files) {
    const path = resolve(directory, entry.path);
    assert.ok(path.startsWith(resolve(directory) + "\\"));
    assert.equal(createHash("sha256").update(await readFile(path)).digest("hex"), entry.sha256, entry.path);
  }
  record.checks.push("包内文件与 SHA-256 清单一致");
  const failure = await expectBat("start", 1, "", "\n");
  assert.match(failure, /ENVIRONMENT CHECK: FAIL/);
  assert.match(failure, /Press any key|按任意键/i);
  record.checks.push("缺少配置时从真实 BAT 失败退出并停在提示窗口");
  const { Pool } = require("pg");
  db = new Pool({ connectionString: url.href, connectionTimeoutMillis: 3000 });
  const sentinel = join(directory, "data", "service.pid");
  await mkdir(dirname(sentinel), { recursive: true });
  await writeFile(sentinel, String(process.pid));
  assert.match(await expectBat("stop"), /No service process owned/);
  assert.equal((await readFile(sentinel, "utf8")).trim(), String(process.pid));
  record.checks.push("伪造为无关进程的 PID 未被停止");
  const config = {
    NODE_ENV: "production", PORT: port, DATABASE_URL: url.href,
    APP_BASE_URL: verifyQrOrigin ? "https://mt.thinkhub.icu" : "https://nfc.example",
    JWT_SECRET: randomBytes(36).toString("hex"), BOOTSTRAP_ADMIN_USERNAME: "stageg_admin",
    BOOTSTRAP_ADMIN_PASSWORD: randomBytes(20).toString("hex"), LOG_LEVEL: "error",
  };
  await writeFile(join(directory, ".env"), Object.entries(config).map(([k, v]) => k + "=" + v).join("\n") + "\n", "utf8");
  await expectBat("start");
  serviceStarted = true;
  assert.equal((await fetch(base + "/health/ready", { signal: AbortSignal.timeout(5000) })).status, 200);
  assert.equal((await fetch(base + "/admin/login", { signal: AbortSignal.timeout(5000) })).status, 200);
  const before = await db.query('SELECT "passwordHash" FROM "User" WHERE "username" = $1', [config.BOOTSTRAP_ADMIN_USERNAME]);
  assert.equal(before.rowCount, 1);
  assert.equal((await db.query('SELECT count(*)::int AS count FROM "NfcCard"')).rows[0].count, 0);
  const originalPid = await readFile(sentinel, "utf8");
  record.checks.push("空库首次启动完成依赖安装、建库、增量迁移及初始管理员创建");
  if (verifyQrOrigin) {
    const activeEnv = parseEnv(await readFile(join(directory, ".env"), "utf8"));
    assert.deepEqual(activeEnv, { ...Object.fromEntries(Object.entries(config).map(([key, value]) => [key, String(value)])),
      APP_BASE_URL: "https://nfccard.hxd.red" });
    const headers = { "Content-Type": "application/json" };
    const login = await fetch(base + "/api/admin/auth/login", { method: "POST", headers,
      body: JSON.stringify({ username: config.BOOTSTRAP_ADMIN_USERNAME, password: config.BOOTSTRAP_ADMIN_PASSWORD }),
      signal: AbortSignal.timeout(5000),
    });
    assert.equal(login.status, 200);
    headers.Authorization = "Bearer " + (await login.json()).accessToken;
    const post = async (route, body) => {
      const response = await fetch(base + "/api/admin/" + route, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
      assert.equal(response.status, 201);
      return response.json();
    };
    const merchant = await post("merchants", { requestId: randomUUID(), name: "验收商家" });
    const store = await post("stores", { requestId: randomUUID(), name: "验收门店", merchantId: merchant.id });
    const entry = await post("devices/store/" + store.id);
    assert.match(entry.url, /^https:\/\/nfccard\.hxd\.red\/t\/[\w-]+$/);
    const response = await fetch(base + "/api/admin/devices/" + entry.id + "/qrcode", { headers, signal: AbortSignal.timeout(5000) });
    assert.equal(response.status, 200);
    const png = join(directory, "public-origin-qr.png");
    await writeFile(png, Buffer.from(await response.arrayBuffer()));
    const decoded = run(process.env.PYTHON_PATH ?? "python", ["-c",
      "import cv2, sys; print(cv2.QRCodeDetector().detectAndDecode(cv2.imread(sys.argv[1]))[0])", png]);
    assert.equal(decoded.status, 0);
    assert.equal(decoded.stdout.trim(), entry.url);
    record.checks.push("旧模板配置自动迁移，实际二维码解码为 https://nfccard.hxd.red");
  }
  await expectBat("start");
  assert.equal(await readFile(sentinel, "utf8"), originalPid);
  assert.deepEqual((await db.query('SELECT "passwordHash" FROM "User" WHERE "username" = $1', [config.BOOTSTRAP_ADMIN_USERNAME])).rows, before.rows);
  record.checks.push("重复启动执行迁移检查并保留原进程和管理员账户");
  await expectBat("stop");
  serviceStarted = false;
  await assert.rejects(fetch(base + "/health/ready", { signal: AbortSignal.timeout(4000) }), TypeError);
  record.checks.push("停止后先前验证的监听端口关闭");
  record.status = "PASS";
} finally {
  if (serviceStarted) bat("stop");
  await db?.end();
  await writeFile(join(projectRoot, "test/reports/stage-g-windows-package.json"), JSON.stringify(record, null, 2) + "\n");
  console.log(JSON.stringify(record));
}
