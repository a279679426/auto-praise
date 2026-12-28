import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import { randomBytes, randomUUID } from "node:crypto";
import { writeFile, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import {
  loadProjectEnvironment,
  projectRoot,
} from "../../scripts/environment.mjs";
import {
  isolatedDatabase,
  openDatabase,
  prepareUsers,
  require,
} from "./business-fixture.mjs";
import { check as contract } from "../../apps/server/dist/modules/nfc/nfc-common.js";
import { schemas } from "../../apps/server/dist/modules/nfc/nfc-contract.js";
const { WebSocket } = require("ws");
const Ajv = require("ajv");
const responseValidator = new Ajv({ strict: false });
require("ajv-formats")(responseValidator);
responseValidator.addSchema(
  JSON.parse(
    JSON.stringify({ $id: "nfc", definitions: schemas }).replaceAll(
      "#/components/schemas/",
      "#/definitions/",
    ),
  ),
);
function validateResponse(schema, value) {
  const validator = responseValidator.getSchema("nfc#/definitions/" + schema);
  if (!validator(value))
    throw new Error(
      "Response " + schema + ": " + JSON.stringify(validator.errors),
    );
}
loadProjectEnvironment();
const results = [];
const password = randomBytes(20).toString("base64url");
let db, isolated, child, base;
const sockets = [];
const started = Date.now();
const covered = new Set();
const deadline = setTimeout(() => {
  child?.kill();
  process.exitCode = 1;
}, 180000);
async function test(name, run) {
  await run();
  results.push({ name, status: "PASS" });
  console.log("PASS " + name);
}
async function serve(url) {
  const probe = createServer();
  await new Promise((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ["scripts/start-server.mjs"], {
    cwd: projectRoot,
    windowsHide: true,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env,
      DATABASE_URL: url,
      PORT: String(port),
      APP_BASE_URL: "https://nfc.example",
      NODE_ENV: "test",
      JWT_SECRET: "nfc-test-only-" + "x".repeat(40),
      LOG_LEVEL: "error",
      AUTH_IP_LIMIT: "1000",
      AUTH_LOGIN_LIMIT: "1000",
    },
  });
  let diagnostic = "";
  child.stdout.on("data", (d) => (diagnostic += d));
  child.stderr.on("data", (d) => (diagnostic += d));
  for (let n = 0; n < 100; n++) {
    if (child.exitCode !== null) {
      await writeFile("test/reports/nfc-startup.log", diagnostic);
      throw new Error("NFC 隔离服务启动失败");
    }
    try {
      if ((await fetch(base + "/health/ready")).ok) return;
    } catch {}
    await delay(100);
  }
  throw new Error("NFC 隔离服务启动超时");
}
async function request(method, path, body, token, status = 200, schema) {
  const headers = {
    ...(token ? { Authorization: "Bearer " + token } : {}),
    ...(body && !(body instanceof FormData)
      ? { "Content-Type": "application/json" }
      : {}),
  };
  const response = await fetch(base + "/api/" + path, {
    method,
    headers,
    body:
      body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10000),
  });
  const value = await response.json();
  assert.equal(
    response.status,
    status,
    `${method} ${path.split("/").slice(0, 3).join("/")} expected ${status}, actual ${response.status} ${value.code ?? ""}`,
  );
  if (path.startsWith("admin/nfc/") || path.startsWith("nfc-terminal/"))
    covered.add(
      method + " " + path.split("?")[0].replace(/[a-f0-9-]{36}/g, ":id").replace(/cards\/[A-Fa-f0-9]+\/write/, "cards/:uid/write"),
    );
  if (status >= 400) {
    assert.ok(value.trace_id);
    assert.equal(value.data, null);
  } else if (schema) validateResponse(schema, value);
  return value;
}
const reqId = () => randomUUID();
const token = () => randomBytes(32).toString("base64url");
const observation = {
  sampleLabel: "T001",
  techList: ["android.nfc.tech.NfcA", "android.nfc.tech.Ndef"],
  uid: "01020304",
  ndefType: "org.nfcforum.ndef.type2",
  maxSizeBytes: 137,
  writable: true,
  readOutcome: "OK",
  existingContent: "EMPTY",
  recordCount: 0,
};
const deviceInfo = {
  manufacturer: "HUAWEI",
  model: "NAM-AL00",
  osVersion: "HarmonyOS 4.2",
  sdkInt: 31,
  appVersion: "protocol-test",
  nfcSupported: true,
};
let admin,
  manager,
  operator,
  other,
  fixture,
  phone,
  second,
  task,
  claim,
  permit,
  seq = 0;
async function pair() {
  const start = await request(
    "POST",
    "nfc-terminal/pairing-sessions",
    { requestId: reqId(), deviceInfo },
    null,
    201,
    "PairSession",
  );
  await request(
    "POST",
    "admin/nfc/pairings/confirm",
    {
      requestId: reqId(),
      pairCode: start.pairCode,
      merchantId: fixture.a.id,
      storeIds: [fixture.a1.id],
      terminalName: "隔离验收终端",
    },
    manager,
    200,
    "Ack",
  );
  const secret = token();
  const body = {
    requestId: reqId(),
    sessionId: start.sessionId,
    sessionSecret: start.sessionSecret,
    terminalToken: secret,
  };
  const binding = await request(
    "POST",
    "nfc-terminal/pairing-sessions/complete",
    body,
    null,
    200,
    "Binding",
  );
  return { token: secret, id: binding.terminal.id, body, start };
}
async function heartbeat(p = phone, extra = {}) {
  return request(
    "POST",
    "nfc-terminal/heartbeat",
    {
      requestId: reqId(),
      phase: "IDLE",
      nfcEnabled: true,
      foreground: true,
      sessionEnabled: true,
      activeAttemptId: null,
      lastAcceptedSequence: 0,
      ...extra,
    },
    p.token,
    200,
    "Sync",
  );
}
async function createTask(extra = {}, owner = manager, p = phone) {
  return request(
    "POST",
    "admin/nfc/tasks",
    {
      requestId: reqId(),
      merchantId: fixture.a.id,
      storeId: fixture.a1.id,
      terminalId: p.id,
      targetUrl: "https://example.org",
      writePolicy: "EMPTY_ONLY",
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
      ...extra,
    },
    owner,
    201,
    "Task",
  );
}
async function take(p = phone) {
  const c = await request(
    "POST",
    "nfc-terminal/tasks/claim",
    { requestId: reqId(), foreground: true, nfcEnabled: true, phase: "IDLE" },
    p.token,
    200,
    "ClaimResult",
  );
  assert.ok(c.assignment);
  claim = c.assignment;
  task = claim.task;
  seq = 0;
  return c;
}
function event(type, payload = {}, p = phone) {
  return {
    protocolVersion: "1.0",
    eventId: reqId(),
    terminalId: p.id,
    taskId: task.id,
    attemptId: claim.attemptId,
    sequence: ++seq,
    occurredAt: new Date().toISOString(),
    fencingToken: claim.fencingToken,
    eventType: type,
    payload,
  };
}
async function events(values, p = phone, status = 200) {
  const ack = await request(
    "POST",
    `nfc-terminal/attempts/${claim.attemptId}/events`,
    { events: values },
    p.token,
    status,
    status === 200 ? "EventAck" : undefined,
  );
  if (status === 200) task = ack.task;
  return ack;
}
async function preflight(p = phone, ob = observation, expectedStatus = 200) {
  const e = event(
    "precheck_passed",
    { observation: ob, messageSizeBytes: 16 },
    p,
  );
  await events(
    [
      eventAt("received", {}, 1, p),
      eventAt("waiting_tag", {}, 2, p),
      eventAt("tag_detected", { observation: ob }, 3, p),
      { ...e, sequence: 4 },
    ],
    p,
  );
  seq = 4;
  const input = {
    requestId: reqId(),
    taskVersion: task.version,
    fencingToken: claim.fencingToken,
    observation: ob,
    messageSizeBytes: 16,
    precheckEventId: e.eventId,
  };
  permit = await request(
    "POST",
    `nfc-terminal/attempts/${claim.attemptId}/authorize-write`,
    input,
    p.token,
    expectedStatus,
    expectedStatus === 200 ? "WritePermit" : undefined,
  );
  return input;
}
function eventAt(type, payload, sequence, p = phone) {
  return { ...event(type, payload, p), sequence };
}
async function stopChild() {
  if (child && child.exitCode === null && child.signalCode === null) {
    const finished = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await finished;
  }
  child = null;
}
try {
  isolated = await isolatedDatabase(process.env.DATABASE_URL, results);
  db = await openDatabase(isolated.url);
  fixture = await prepareUsers(db, password);
  await serve(isolated.url);
  const login = async (username) =>
    (await request("POST", "admin/auth/login", { username, password }))
      .accessToken;
  admin = await login("acceptance_admin");
  manager = await login("manager_a");
  operator = await login("operator_a");
  other = await login("manager_b");
  await test("配对、秘密摘要与重复领取保护", async () => {
    phone = await pair();
    const retry = await request(
      "POST",
      "nfc-terminal/pairing-sessions/complete",
      phone.body,
      null,
      200,
      "Binding",
    );
    assert.equal(retry.terminal.id, phone.id);
    await request(
      "POST",
      "nfc-terminal/pairing-sessions/complete",
      { ...phone.body, terminalToken: token() },
      null,
      409,
    );
    const pairRow = await db.nfcPairing.findUniqueOrThrow({
      where: { id: phone.start.sessionId },
    });
    assert.notEqual(pairRow.secretHash, phone.start.sessionSecret);
    assert.notEqual(pairRow.tokenHash, phone.token);
    assert.equal(await db.nfcTerminal.count(), 1);
  });
  await test("独立终端鉴权、商家隔离与角色范围", async () => {
    await request("GET", "nfc-terminal/sync", undefined, manager, 401);
    await request(
      "GET",
      `admin/nfc/terminals/${phone.id}`,
      undefined,
      phone.token,
      401,
    );
    await request(
      "GET",
      `admin/nfc/terminals/${phone.id}`,
      undefined,
      other,
      403,
    );
    await request("GET", "admin/nfc/terminals", undefined, admin, 400);
    await request(
      "GET",
      `admin/nfc/terminals?merchantId=${fixture.a.id}`,
      undefined,
      admin,
      200,
      "TerminalPage",
    );
    await request(
      "GET",
      `admin/nfc/terminals/${phone.id}`,
      undefined,
      operator,
      200,
      "Terminal",
    );
    await request(
      "POST",
      `admin/nfc/terminals/${phone.id}/revoke`,
      { requestId: reqId(), expectedVersion: 0, reason: "forbidden" },
      operator,
      403,
    );
  });
  await test("任务创建幂等、参数拒绝与网址固定", async () => {
    const body = {
      requestId: reqId(),
      merchantId: fixture.a.id,
      storeId: fixture.a1.id,
      terminalId: phone.id,
      targetUrl: "https://example.org",
      writePolicy: "EMPTY_ONLY",
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    };
    const values = await Promise.all(
      Array.from({ length: 4 }, () =>
        request("POST", "admin/nfc/tasks", body, manager, 201, "Task"),
      ),
    );
    assert.equal(new Set(values.map((v) => v.id)).size, 1);
    task = values[0];
    await request(
      "POST",
      "admin/nfc/tasks",
      { ...body, targetUrl: "https://example.com" },
      manager,
      409,
    );
    await request(
      "POST",
      "admin/nfc/tasks",
      { ...body, requestId: reqId(), entryId: "other" },
      manager,
      400,
    );
    await request(
      "POST",
      "admin/nfc/tasks",
      { ...body, requestId: reqId(), writePolicy: "OVERWRITE" },
      manager,
      400,
    );
    await request(
      "POST",
      "admin/nfc/tasks",
      { ...body, requestId: reqId() },
      operator,
      403,
    );
    await request(
      "POST",
      "admin/nfc/tasks",
      { ...body, requestId: reqId(), storeId: fixture.b1.id },
      manager,
      403,
    );
    await request(
      "POST",
      "admin/nfc/tasks",
      { ...body, requestId: reqId(), targetUrl: "http://example.org" },
      manager,
      400,
    );
  });
  await test("并发领取仅产生一个活动尝试和唯一执行槽", async () => {
    await heartbeat();
    const body = {
      requestId: reqId(),
      foreground: true,
      nfcEnabled: true,
      phase: "IDLE",
    };
    const values = await Promise.all(
      Array.from({ length: 5 }, () =>
        request(
          "POST",
          "nfc-terminal/tasks/claim",
          body,
          phone.token,
          200,
          "ClaimResult",
        ),
      ),
    );
    assert.equal(new Set(values.map((v) => v.assignment.attemptId)).size, 1);
    claim = values[0].assignment;
    task = claim.task;
    seq = 0;
    assert.equal(
      await db.nfcAttempt.count({ where: { slotKey: phone.id } }),
      1,
    );
  });
  await test("事件缺序与批量事务整体回滚", async () => {
    const first = eventAt("received", {}, 1);
    const third = eventAt("waiting_tag", {}, 3);
    await events([first, third], phone, 409);
    assert.equal(
      (
        await db.nfcAttempt.findUniqueOrThrow({
          where: { id: claim.attemptId },
        })
      ).lastSequence,
      0,
    );
    assert.equal(await db.nfcEvent.count(), 0);
    seq = 0;
  });
  let preInput;
  await test("实时预检与短时许可、许可重放不延长时间", async () => {
    preInput = await preflight();
    const again = await request(
      "POST",
      `nfc-terminal/attempts/${claim.attemptId}/authorize-write`,
      preInput,
      phone.token,
      200,
      "WritePermit",
    );
    assert.deepEqual(again, permit);
    assert.ok(
      new Date(permit.startBefore) - new Date(permit.serverTime) <= 10000,
    );
    await request(
      "POST",
      `nfc-terminal/attempts/${claim.attemptId}/authorize-write`,
      { ...preInput, messageSizeBytes: 17 },
      phone.token,
      409,
    );
  });
  await test("已验证结果和移除确认分别处理，重复事件不重复计数", async () => {
    const values = [
      event("writing", { permitId: permit.permitId }),
      event("verifying", { permitId: permit.permitId }),
      event("verified", {
        permitId: permit.permitId,
        readbackUrl: task.targetUrl,
        recordsTotal: 1,
        uriRecordCount: 1,
        liveRead: true,
        observedAt: new Date().toISOString(),
      }),
    ];
    const ack = await events(values);
    assert.equal(task.status, "SUCCEEDED");
    assert.equal(task.slotHeld, true);
    assert.equal(ack.releaseRequired, true);
    await events(values);
    assert.equal(
      await db.nfcEvent.count({ where: { attemptId: claim.attemptId } }),
      7,
    );
    const same = await request(
      "POST",
      "nfc-terminal/tasks/claim",
      { requestId: reqId(), foreground: true, nfcEnabled: true, phase: "IDLE" },
      phone.token,
      200,
      "ClaimResult",
    );
    assert.equal(same.assignment.attemptId, claim.attemptId);
    await events([event("tag_removed", { removalConfirmed: true })]);
    assert.equal(task.slotHeld, false);
    await request(
      "POST",
      `admin/nfc/tasks/${task.id}/cancel`,
      { requestId: reqId(), expectedVersion: task.version, reason: "no" },
      manager,
      409,
    );
    await request(
      "GET",
      `admin/nfc/tasks/${task.id}/evidence`,
      undefined,
      manager,
      200,
      "TaskEvidence",
    );
  });
  await test("未授权取消及显式安全重试保留原尝试", async () => {
    await createTask();
    await take();
    let result = await request(
      "POST",
      `admin/nfc/tasks/${task.id}/cancel`,
      { requestId: reqId(), expectedVersion: task.version, reason: "取消测试" },
      manager,
      200,
      "Task",
    );
    task = result;
    assert.equal(task.status, "CANCELLED");
    await request(
      "POST",
      `admin/nfc/tasks/${task.id}/retry`,
      {
        requestId: reqId(),
        expectedVersion: task.version,
        reason: "移除前拒绝",
      },
      manager,
      409,
    );
    await events([event("received"), event("waiting_tag")]);
    assert.equal(task.status, "CANCELLED");
    await events([event("failed", { code: "SESSION_PAUSED", message: "取消后只读确认", writeMayHaveOccurred: false })]);
    assert.equal(task.status, "CANCELLED");
    await events([event("tag_removed", { removalConfirmed: true })]);
    result = await request(
      "POST",
      `admin/nfc/tasks/${task.id}/retry`,
      { requestId: reqId(), expectedVersion: task.version, reason: "重新测试" },
      manager,
      200,
      "Task",
    );
    assert.equal(result.status, "QUEUED");
    await take();
    assert.equal(await db.nfcAttempt.count({ where: { taskId: task.id } }), 2);
    await preflight();
  });
  await test("许可后取消不冒充撤回，租约过期进入待核对且不重派", async () => {
    const latest = await request(
      "GET",
      `admin/nfc/tasks/${task.id}`,
      undefined,
      manager,
      200,
      "Task",
    );
    task = await request(
      "POST",
      `admin/nfc/tasks/${task.id}/cancel`,
      {
        requestId: reqId(),
        expectedVersion: latest.version,
        reason: "许可后取消",
      },
      manager,
      200,
      "Task",
    );
    assert.equal(task.cancelRequested, true);
    assert.equal(task.status, "PRECHECK");
    await db.nfcAttempt.update({
      where: { id: claim.attemptId },
      data: { leaseExpiresAt: new Date(Date.now() - 1000) },
    });
    const sync = await request(
      "GET",
      "nfc-terminal/sync",
      undefined,
      phone.token,
      200,
      "Sync",
    );
    task = sync.assignment.task;
    assert.equal(task.status, "UNKNOWN_RESULT");
    assert.equal(task.slotHeld, true);
    await request(
      "POST",
      `admin/nfc/tasks/${task.id}/retry`,
      { requestId: reqId(), expectedVersion: task.version, reason: "不能重写" },
      manager,
      409,
    );
  });
  await test("服务重启保留执行占用和待核对状态", async () => {
    const attemptId = claim.attemptId;
    await stopChild();
    await serve(isolated.url);
    const sync = await request(
      "GET",
      "nfc-terminal/sync",
      undefined,
      phone.token,
      200,
      "Sync",
    );
    assert.equal(sync.assignment.attemptId, attemptId);
    assert.equal(sync.assignment.task.status, "UNKNOWN_RESULT");
    task = sync.assignment.task;
  });
  await test("原卡独立只读证据核对，旧尝试隔离", async () => {
    await heartbeat(phone, {
      phase: "STOPPED",
      sessionEnabled: false,
      activeAttemptId: claim.attemptId,
      lastAcceptedSequence: 4,
    });
    const proof = await request(
      "POST",
      "nfc-terminal/detections",
      {
        requestId: reqId(),
        observedAt: new Date().toISOString(),
        observation: {
          ...observation,
          existingContent: "NONEMPTY",
          recordCount: 1,
        },
        readbackUrl: task.targetUrl,
        liveRead: true,
        recordsTotal: 1,
        uriRecordCount: 1,
      },
      phone.token,
      201,
      "Detection",
    );
    const standalone = await request("POST", "nfc-terminal/detections", {
      requestId: reqId(), purpose: "DETECTION", observedAt: new Date().toISOString(),
      observation: { ...observation, existingContent: "NONEMPTY", recordCount: 1 },
      readbackUrl: task.targetUrl, liveRead: true, recordsTotal: 1, uriRecordCount: 1,
    }, phone.token, 201, "Detection");
    const candidates = await request("GET", `admin/nfc/tasks/${task.id}/recovery-options`, undefined, manager, 200);
    assert.deepEqual(candidates.map((candidate) => candidate.id), [proof.id]);
    assert.equal(candidates[0].matches, true);
    const detections = await request("GET", "admin/nfc/detections", undefined, manager, 200);
    assert.deepEqual(detections.items.map((row) => row.id), [standalone.id]);
    await request("POST", `admin/nfc/tasks/${task.id}/resolve`, {
      requestId: reqId(), expectedVersion: task.version, action: "reconcile_matched", detectionId: standalone.id,
      reason: "日常检测不可用作核对", terminalStopped: true, tagRemoved: true,
    }, manager, 409);
    const resolved = await request(
      "POST",
      `admin/nfc/tasks/${task.id}/resolve`,
      {
        requestId: reqId(),
        expectedVersion: task.version,
        action: "reconcile_matched",
        detectionId: proof.id,
        reason: "现场读回一致",
        terminalStopped: true,
        tagRemoved: true,
      },
      manager,
      200,
      "Task",
    );
    assert.equal(resolved.status, "SUCCEEDED");
    assert.equal(resolved.slotHeld, false);
    await events(
      [event("uncertain", { code: "LATE", message: "late" })],
      phone,
      409,
    );
  });
  await test("CSV 预检和确认、错误行、重复 URL 与批次版本", async () => {
    const metadata = {
      requestId: reqId(),
      merchantId: fixture.a.id,
      storeId: fixture.a1.id,
      terminalId: phone.id,
      writePolicy: "EMPTY_ONLY",
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    };
    const upload = async (content, meta = metadata) => {
      const form = new FormData();
      form.append("file", new Blob([content]), "tasks.csv");
      form.append("metadata", JSON.stringify(meta));
      return request(
        "POST",
        "admin/nfc/batches/validate",
        form,
        manager,
        200,
        "ImportPreview",
      );
    };
    const bad = await upload("sequence,url\n0,https://example.org\n1,invalid");
    assert.equal(bad.errors.length, 1);
    await request(
      "POST",
      "admin/nfc/batches",
      {
        requestId: reqId(),
        validationId: bad.validationId,
        previewHash: bad.previewHash,
      },
      manager,
      409,
    );
    const good = await upload(
      "sequence,url\n0,https://example.org\n1,https://example.org",
      { ...metadata, requestId: reqId() },
    );
    assert.equal(good.warnings.length, 1);
    const body = {
      requestId: reqId(),
      validationId: good.validationId,
      previewHash: good.previewHash,
    };
    let batch = await request(
      "POST",
      "admin/nfc/batches",
      body,
      manager,
      201,
      "Batch",
    );
    assert.equal(batch.total, 2);
    assert.equal(
      (await request("POST", "admin/nfc/batches", body, manager, 201, "Batch"))
        .id,
      batch.id,
    );
    await request(
      "POST",
      "admin/nfc/batches",
      { ...body, requestId: reqId() },
      manager,
      409,
    );
    batch = await request(
      "POST",
      `admin/nfc/batches/${batch.id}/pause`,
      { requestId: reqId(), expectedVersion: batch.version },
      manager,
      200,
      "Batch",
    );
    assert.equal(batch.status, "PAUSED");
    await heartbeat();
    assert.equal(
      (
        await request(
          "POST",
          "nfc-terminal/tasks/claim",
          {
            requestId: reqId(),
            foreground: true,
            nfcEnabled: true,
            phase: "IDLE",
          },
          phone.token,
          200,
          "ClaimResult",
        )
      ).assignment,
      null,
    );
    batch = await request(
      "POST",
      `admin/nfc/batches/${batch.id}/resume`,
      { requestId: reqId(), expectedVersion: batch.version },
      manager,
      200,
      "Batch",
    );
    batch = await request(
      "POST",
      `admin/nfc/batches/${batch.id}/cancel`,
      {
        requestId: reqId(),
        expectedVersion: batch.version,
        reason: "停止批次",
      },
      manager,
      200,
      "Batch",
    );
    assert.equal(batch.cancelled, 2);
    assert.equal(batch.status, "CANCELLED");
    await request(
      "GET",
      `admin/nfc/batches/${batch.id}`,
      undefined,
      manager,
      200,
      "Batch",
    );
    await request(
      "GET",
      "admin/nfc/batches",
      undefined,
      manager,
      200,
      "BatchPage",
    );
    await request(
      "GET",
      "admin/nfc/tasks",
      undefined,
      manager,
      200,
      "TaskPage",
    );
  });
  await test("凭证轮换只允许短窗口重放，旧凭证不能读写业务", async () => {
    const previous = phone.token;
    const next = token();
    const body = { requestId: reqId(), newTerminalToken: next };
    await request(
      "POST",
      "nfc-terminal/credentials/rotate",
      body,
      previous,
      200,
      "Binding",
    );
    await request(
      "POST",
      "nfc-terminal/credentials/rotate",
      body,
      previous,
      200,
      "Binding",
    );
    await request("GET", "nfc-terminal/sync", undefined, previous, 401);
    await request(
      "POST",
      "nfc-terminal/credentials/rotate",
      { ...body, newTerminalToken: token() },
      previous,
      409,
    );
    phone.token = next;
    await request(
      "GET",
      "nfc-terminal/app-version",
      undefined,
      next,
      200,
      "VersionResult",
    );
  });
  await test("操作员复用已上线业务入口，未上线入口类型不能创建写卡目标", async () => {
    const entry = await request(
      "POST",
      "admin/devices",
      { requestId: reqId(), storeId: fixture.a1.id, name: "NFC 共用入口" },
      operator,
      201,
    );
    const input = {
      requestId: reqId(),
      merchantId: fixture.a.id,
      storeId: fixture.a1.id,
      terminalId: phone.id,
      entryId: entry.id,
      writePolicy: "EMPTY_ONLY",
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    };
    const created = await request(
      "POST",
      "admin/nfc/tasks",
      input,
      operator,
      201,
      "Task",
    );
    assert.equal(created.targetUrl, entry.url);
    await db.device.update({ where: { id: entry.id }, data: { type: "nfc" } });
    await request(
      "POST",
      "admin/nfc/tasks",
      { ...input, requestId: reqId() },
      operator,
      403,
    );
    await db.device.update({ where: { id: entry.id }, data: { type: "qr" } });
  });
  await test("WebSocket 鉴权与握手、通知不承载许可、撤销断开", async () => {
    const ws = new WebSocket(
      base.replace("http:", "ws:") + "/ws/nfc/terminal",
      { headers: { Authorization: "Bearer " + phone.token } },
    );
    sockets.push(ws);
    const messages = [];
    ws.on("message", (b) => messages.push(JSON.parse(b.toString())));
    await new Promise((resolve, reject) => {
      ws.once("open", resolve);
      ws.once("error", reject);
    });
    ws.send(JSON.stringify({ protocolVersion: "1.0" }));
    for (let i = 0; i < 30 && !messages.length; i++) await delay(100);
    assert.ok(messages.length);
    for (const m of messages) {
      contract("WsNotice", m);
      assert.equal(m.permitId, undefined);
    }
    const t = await request(
      "GET",
      `admin/nfc/terminals/${phone.id}`,
      undefined,
      manager,
      200,
      "Terminal",
    );
    await request(
      "POST",
      `admin/nfc/terminals/${phone.id}/revoke`,
      {
        requestId: reqId(),
        expectedVersion: t.version,
        reason: "终端撤销测试",
      },
      manager,
      200,
      "Terminal",
    );
    await request("GET", "nfc-terminal/sync", undefined, phone.token, 401);
    for (let i = 0; i < 40 && ws.readyState !== 3; i++) await delay(100);
    assert.equal(ws.readyState, 3);
  });
  await test("配对过期与参数额外字段被拒绝", async () => {
    second = await pair();
    await db.nfcPairing.update({
      where: { id: second.start.sessionId },
      data: { expiresAt: new Date(Date.now() - 1) },
    });
    await request(
      "POST",
      "nfc-terminal/pairing-sessions/complete",
      second.body,
      null,
      409,
    );
    await request(
      "POST",
      "nfc-terminal/heartbeat",
      { requestId: reqId(), extra: true },
      second.token,
      400,
    );
  });
  await test("读卡失败、只读、未知内容、已有内容与超容量均禁止许可", async () => {
    await createTask({}, manager, second);
    await heartbeat(second);
    await take(second);
    for (const changes of [
      { readOutcome: "FAILED" },
      { writable: false },
      { ndefType: null, readOutcome: "NOT_NDEF" },
      { existingContent: "UNKNOWN" },
      { existingContent: "NONEMPTY", recordCount: 1 },
      { maxSizeBytes: 15 },
    ]) {
      seq = 0;
      const ob = { ...observation, ...changes };
      await events(
        [
          eventAt("received", {}, 1, second),
          eventAt("waiting_tag", {}, 2, second),
          eventAt("tag_detected", { observation: ob }, 3, second),
          eventAt(
            "precheck_passed",
            { observation: ob, messageSizeBytes: 16 },
            4,
            second,
          ),
        ],
        second,
        409,
      );
      assert.equal(
        (
          await db.nfcAttempt.findUniqueOrThrow({
            where: { id: claim.attemptId },
          })
        ).lastSequence,
        0,
      );
      assert.equal(
        (
          await db.nfcAttempt.findUniqueOrThrow({
            where: { id: claim.attemptId },
          })
        ).permitId,
        null,
      );
    }
  });
  await test("一百条大事件补传及 JSON 上限，心跳重放不重复更新", async () => {
    seq = 0;
    const ob = {
      ...observation,
      techList: Array.from(
        { length: 16 },
        (_, i) => "tech" + i + "x".repeat(200),
      ),
    };
    const values = [
      event("received", {}, second),
      event("waiting_tag", {}, second),
      event("tag_detected", { observation: ob }, second),
    ];
    while (values.length < 100)
      values.push(
        event(
          "precheck_passed",
          { observation: ob, messageSizeBytes: 16 },
          second,
        ),
      );
    await events(values, second);
    assert.equal(
      (
        await db.nfcAttempt.findUniqueOrThrow({
          where: { id: claim.attemptId },
        })
      ).lastSequence,
      100,
    );
    permit = await request(
      "POST",
      `nfc-terminal/attempts/${claim.attemptId}/authorize-write`,
      {
        requestId: reqId(),
        taskVersion: task.version,
        fencingToken: claim.fencingToken,
        observation: ob,
        messageSizeBytes: 16,
        precheckEventId: values.at(-1).eventId,
      },
      second.token,
      200,
      "WritePermit",
    );
    const hb = {
      requestId: reqId(),
      phase: "PRECHECK",
      nfcEnabled: true,
      foreground: true,
      sessionEnabled: true,
      activeAttemptId: claim.attemptId,
      lastAcceptedSequence: 100,
    };
    const one = await request(
      "POST",
      "nfc-terminal/heartbeat",
      hb,
      second.token,
      200,
      "Sync",
    );
    const two = await request(
      "POST",
      "nfc-terminal/heartbeat",
      hb,
      second.token,
      200,
      "Sync",
    );
    assert.deepEqual(one, two);
    await request(
      "POST",
      "nfc-terminal/heartbeat",
      { ...hb, phase: "IDLE" },
      second.token,
      409,
    );
    const tooLarge = await fetch(base + "/api/nfc-terminal/heartbeat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: "x".repeat(1024 * 1024) }),
    });
    assert.equal(tooLarge.status, 413);
    await events(
      Array.from({ length: 101 }, () =>
        event("uncertain", { code: "TEST", message: "test" }, second),
      ),
      second,
      400,
    );
    seq = 100;
  });
  await test("过期许可拒绝开始，明确未开始可安全收尾", async () => {
    await db.nfcAttempt.update({
      where: { id: claim.attemptId },
      data: { startBefore: new Date(Date.now() - 1000) },
    });
    await events(
      [event("writing", { permitId: permit.permitId }, second)],
      second,
      409,
    );
    seq = 100;
    await events(
      [
        event(
          "write_aborted_before_start",
          { permitId: permit.permitId, intentPersisted: false },
          second,
        ),
      ],
      second,
    );
    assert.equal(task.status, "FAILED");
    await events(
      [event("tag_removed", { removalConfirmed: true }, second)],
      second,
    );
    assert.equal(task.slotHeld, false);
  });
  await test("旧检测不能核对，新的读回不一致可明确失败", async () => {
    await createTask({}, manager, second);
    await heartbeat(second);
    await take(second);
    await preflight(second);
    await events(
      [event("uncertain", { code: "TAG_LOST", message: "测试丢卡" }, second)],
      second,
    );
    await heartbeat(second, {
      phase: "STOPPED",
      sessionEnabled: false,
      activeAttemptId: claim.attemptId,
      lastAcceptedSequence: 5,
    });
    const body = {
      requestId: reqId(),
      observedAt: new Date(Date.now() - 86400000).toISOString(),
      observation: {
        ...observation,
        existingContent: "NONEMPTY",
        recordCount: 1,
      },
      readbackUrl: "https://example.com",
      liveRead: true,
      recordsTotal: 1,
      uriRecordCount: 1,
    };
    const old = await request(
      "POST",
      "nfc-terminal/detections",
      body,
      second.token,
      201,
      "Detection",
    );
    const resolution = {
      requestId: reqId(),
      expectedVersion: task.version,
      action: "reconcile_mismatched",
      reason: "现场核对",
      terminalStopped: true,
      tagRemoved: true,
    };
    await request(
      "POST",
      `admin/nfc/tasks/${task.id}/resolve`,
      { ...resolution, detectionId: old.id },
      manager,
      409,
    );
    const fresh = await request(
      "POST",
      "nfc-terminal/detections",
      { ...body, requestId: reqId(), observedAt: new Date().toISOString() },
      second.token,
      201,
      "Detection",
    );
    task = await request(
      "POST",
      `admin/nfc/tasks/${task.id}/resolve`,
      { ...resolution, requestId: reqId(), detectionId: fresh.id },
      manager,
      200,
      "Task",
    );
    assert.equal(task.status, "FAILED");
    assert.equal(task.slotHeld, false);
  });
  await test("覆盖策略只对管理员开放，未知结果隔离不增加成功", async () => {
    await createTask(
      { writePolicy: "OVERWRITE", overwriteReason: "显式覆盖测试" },
      manager,
      second,
    );
    await heartbeat(second);
    await take(second);
    await preflight(second, {
      ...observation,
      existingContent: "NONEMPTY",
      recordCount: 1,
    });
    await events(
      [
        event(
          "uncertain",
          { code: "WRITE_UNCERTAIN", message: "测试结果未知" },
          second,
        ),
      ],
      second,
    );
    const resolution = {
      requestId: reqId(),
      expectedVersion: task.version,
      action: "quarantine",
      reason: "隔离测试卡",
      terminalStopped: true,
      tagRemoved: true,
    };
    await request(
      "POST",
      `admin/nfc/tasks/${task.id}/resolve`,
      resolution,
      operator,
      403,
    );
    await heartbeat(second, {
      phase: "STOPPED",
      sessionEnabled: false,
      activeAttemptId: claim.attemptId,
      lastAcceptedSequence: 5,
    });
    task = await request(
      "POST",
      `admin/nfc/tasks/${task.id}/resolve`,
      resolution,
      manager,
      200,
      "Task",
    );
    assert.equal(task.status, "UNKNOWN_RESULT");
    assert.equal(task.slotHeld, false);
    await request(
      "POST",
      `admin/nfc/tasks/${task.id}/retry`,
      {
        requestId: reqId(),
        expectedVersion: task.version,
        reason: "禁止直接重写",
      },
      manager,
      409,
    );
  });
  await test("XLSX HTTP 预检、公式拒绝、导入范围不可伪造", async () => {
    const meta = {
      requestId: reqId(),
      merchantId: fixture.a.id,
      storeId: fixture.a1.id,
      terminalId: second.id,
      writePolicy: "EMPTY_ONLY",
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    };
    const upload = async (name, metadata = meta, status = 200) => {
      const form = new FormData();
      form.append(
        "file",
        new Blob([
          await readFile("test/fixtures/nfc-import/" + name + ".xlsx"),
        ]),
        "tasks.xlsx",
      );
      form.append("metadata", JSON.stringify(metadata));
      return request(
        "POST",
        "admin/nfc/batches/validate",
        form,
        manager,
        status,
        status === 200 ? "ImportPreview" : undefined,
      );
    };
    assert.equal((await upload("valid")).validRows, 1);
    await upload("formula", { ...meta, requestId: reqId() }, 400);
    await upload(
      "valid",
      { ...meta, requestId: reqId(), merchantId: fixture.b.id },
      403,
    );
  });
  await test("许可中撤销立即禁止凭证，保留未知结果与原卡占用", async () => {
    await createTask({}, manager, second);
    await heartbeat(second);
    await take(second);
    await preflight(second);
    const t = await request(
      "GET",
      `admin/nfc/terminals/${second.id}`,
      undefined,
      manager,
      200,
      "Terminal",
    );
    await request(
      "POST",
      `admin/nfc/terminals/${second.id}/revoke`,
      { requestId: reqId(), expectedVersion: t.version, reason: "执行中撤销" },
      manager,
      200,
      "Terminal",
    );
    const latest = await request(
      "GET",
      `admin/nfc/tasks/${task.id}`,
      undefined,
      manager,
      200,
      "Task",
    );
    assert.equal(latest.status, "UNKNOWN_RESULT");
    assert.equal(latest.slotHeld, true);
    await request(
      "POST",
      "nfc-terminal/tasks/claim",
      { requestId: reqId(), foreground: true, nfcEnabled: true, phase: "IDLE" },
      second.token,
      401,
    );
    task = await request(
      "POST",
      `admin/nfc/tasks/${task.id}/resolve`,
      {
        requestId: reqId(),
        expectedVersion: latest.version,
        action: "quarantine",
        reason: "撤销后隔离原卡",
        terminalStopped: true,
        tagRemoved: true,
      },
      manager,
      200,
      "Task",
    );
    assert.equal(task.status, "UNKNOWN_RESULT");
    assert.equal(task.slotHeld, false);
  });
  await test("卡号去重、连接切换、会话限定写入和读回断开", async () => {
    const reader = await pair();
    const uid = "A1B2C3D4";
    const report = (discoveredUid) => ({
      requestId: reqId(), purpose: "DETECTION", observedAt: new Date().toISOString(),
      observation: { ...observation, uid: discoveredUid, sampleLabel: "不可作为卡号" },
      readbackUrl: null, liveRead: true, recordsTotal: 0, uriRecordCount: 0,
    });
    const presence = (action, sessionId, discoveredUid) => request("POST", "nfc-terminal/cards/presence", {
      action, sessionId, ...(action === "open" ? { report: report(discoveredUid) } : {}),
    }, reader.token);
    const first = reqId(), secondSession = reqId(), active = reqId();
    await presence("open", first, uid.toLowerCase());
    await presence("open", secondSession, "A1B2C3D5");
    assert.equal((await presence("renew", first)).connected, false);
    const write = (sessionId, auth = manager, status = 201, requestId = reqId()) =>
      request("POST", "admin/nfc/cards/" + uid + "/write", {
        requestId, sessionId, storeId: fixture.a1.id, targetUrl: "https://example.org", reason: "隔离库验证",
      }, auth, status);
    await write(first, manager, 409);
    await presence("open", active, uid);
    await presence("close", first);
    await request("POST", "nfc-terminal/detections", report(uid), reader.token, 201, "Detection");
    const list = () => request("GET", "admin/nfc/detections", undefined, manager);
    const row = async () => (await list()).items.find((item) => item.uid === uid);
    const cards = await list();
    assert.equal(cards.items.filter((item) => item.uid === uid).length, 1);
    assert.equal((await row()).sampleLabel, uid);
    assert.equal((await row()).connected, true);
    assert.equal(cards.items.find((item) => item.uid === "A1B2C3D5").connected, false);
    await write(active, operator, 403);
    await write(active, other, 403);
    const editId = reqId();
    const created = await write(active, manager, 201, editId);
    assert.equal((await write(active, manager, 201, editId)).id, created.id);
    await write(active, manager, 409);
    assert.equal((await presence("renew", active)).pending, true);
    await heartbeat(reader);
    const claimBody = () => ({ requestId: reqId(), foreground: true, nfcEnabled: true, phase: "IDLE" });
    const normal = await request("POST", "nfc-terminal/tasks/claim", claimBody(), reader.token);
    assert.equal(normal.assignment, null);
    const claimed = await request("POST", "nfc-terminal/cards/" + active + "/claim", claimBody(), reader.token, 200, "ClaimResult");
    claim = claimed.assignment;
    assert.equal(claim.task.id, created.id);
    task = claim.task;
    seq = 0;
    const observationForCard = { ...observation, sampleLabel: uid, uid };
    await preflight(reader, observationForCard);
    const permitId = permit.permitId;
    await events([event("writing", { permitId }, reader), event("verifying", { permitId }, reader),
      event("verified", { permitId, readbackUrl: task.targetUrl, recordsTotal: 1, uriRecordCount: 1,
        liveRead: true, observedAt: new Date().toISOString() }, reader)], reader);
    assert.equal(task.status, "SUCCEEDED");
    assert.equal((await row()).connected, false);
    assert.equal((await row()).readbackUrl, created.targetUrl);
    assert.equal((await presence("renew", active)).connected, false);
    await write(active, manager, 409);
    await events([event("tag_removed", { removalConfirmed: true }, reader)], reader);
    assert.equal(task.slotHeld, false);
    const wrongCardSession = reqId();
    await presence("open", wrongCardSession, uid);
    await write(wrongCardSession);
    await heartbeat(reader);
    const wrongCardClaim = await request("POST", "nfc-terminal/cards/" + wrongCardSession + "/claim", claimBody(), reader.token, 200, "ClaimResult");
    claim = wrongCardClaim.assignment;
    task = claim.task;
    seq = 0;
    await preflight(reader, { ...observationForCard, uid: "A1B2C3D5" }, 409);
    assert.equal((await db.nfcAttempt.findUniqueOrThrow({ where: { id: claim.attemptId } })).permitId, null);
    await events([event("failed", { code: "WRONG_CARD", message: "卡号不同", writeMayHaveOccurred: false }, reader),
      event("tag_removed", { removalConfirmed: true }, reader)], reader);
    const expired = reqId();
    await presence("open", expired, uid);
    await db.nfcCard.update({ where: { uid }, data: { connectedUntil: new Date(Date.now() - 1000) } });
    assert.equal((await presence("renew", expired)).connected, false);
    assert.equal((await row()).connected, false);
    await write(expired, manager, 409);
  });
  await test("停用门店后仍可查看历史，不能新建写卡任务", async () => {
    await db.store.update({
      where: { id: fixture.a1.id },
      data: { status: "disabled" },
    });
    await request(
      "GET",
      `admin/nfc/tasks/${task.id}`,
      undefined,
      manager,
      200,
      "Task",
    );
    await request(
      "POST",
      "admin/nfc/tasks",
      {
        requestId: reqId(),
        merchantId: fixture.a.id,
        storeId: fixture.a1.id,
        terminalId: second.id,
        targetUrl: "https://example.org",
        writePolicy: "EMPTY_ONLY",
        expiresAt: new Date(Date.now() + 3600000).toISOString(),
      },
      manager,
      403,
    );
  });
  await test("按最后在线保留 90 天，清理终端资料且卡片仍可去重", async () => {
    await db.store.update({ where: { id: fixture.a1.id }, data: { status: "active" } });
    const expired = await pair();
    const current = await pair();
    const neverOnline = await pair();
    const incomplete = await request("POST", "nfc-terminal/pairing-sessions",
      { requestId: reqId(), deviceInfo }, null, 201, "PairSession");
    const uid = "A1B2C3E1";
    const report = () => ({
      requestId: reqId(), purpose: "DETECTION", observedAt: new Date().toISOString(),
      observation: { ...observation, uid }, readbackUrl: null,
      liveRead: true, recordsTotal: 0, uriRecordCount: 0,
    });
    await heartbeat(expired);
    await heartbeat(current);
    await request("POST", "nfc-terminal/detections", report(), expired.token, 201, "Detection");
    const cardBefore = await db.nfcCard.findUniqueOrThrow({ where: { uid } });
    const age = new Date(Date.now() - 90 * 86400000);
    await db.nfcTerminal.update({ where: { id: expired.id }, data: { lastHeartbeatAt: age } });
    await db.nfcTerminal.updateMany({
      where: { id: { in: [current.id, neverOnline.id] } }, data: { createdAt: age },
    });
    await db.nfcPairing.update({ where: { id: incomplete.sessionId }, data: { expiresAt: age } });
    await request("GET", "nfc-terminal/sync", undefined, expired.token, 401);

    await stopChild();
    await serve(isolated.url);
    for (let i = 0; i < 24; i++) {
      if ((await db.nfcTerminal.findUniqueOrThrow({ where: { id: expired.id } })).retentionPurged) break;
      await delay(500);
    }
    const terminal = await db.nfcTerminal.findUniqueOrThrow({ where: { id: expired.id } });
    assert.equal(terminal.retentionPurged, true);
    assert.equal(terminal.revoked, true);
    assert.deepEqual(terminal.deviceInfo, {});
    assert.deepEqual(terminal.storeIds, []);
    assert.equal(terminal.lastHeartbeatAt, null);
    assert.equal((await db.nfcTerminal.findUniqueOrThrow({ where: { id: neverOnline.id } })).retentionPurged, true);
    assert.equal((await db.nfcTerminal.findUniqueOrThrow({ where: { id: current.id } })).retentionPurged, false);
    assert.equal(await db.nfcCredential.count({ where: { terminalId: expired.id } }), 0);
    assert.equal(await db.nfcPairing.count({ where: { id: { in: [expired.start.sessionId, incomplete.sessionId] } } }), 0);
    const audit = await db.auditLog.findFirstOrThrow({ where: { action: "nfc.pair.confirm", target: expired.start.sessionId } });
    assert.deepEqual(audit.after, {});
    assert.deepEqual(await db.nfcCard.findUniqueOrThrow({ where: { uid } }), cardBefore);
    await request("GET", "nfc-terminal/sync", undefined, expired.token, 401);
    const list = await request("GET", "admin/nfc/terminals?pageSize=100", undefined, manager);
    assert.ok(list.items.some((item) => item.id === current.id));
    assert.ok(!list.items.some((item) => item.id === expired.id || item.id === neverOnline.id));
    await request("POST", "nfc-terminal/detections", report(), current.token, 201, "Detection");
    const cards = await db.nfcCard.findMany({ where: { uid } });
    assert.equal(cards.length, 1);
    assert.equal(cards[0].terminalId, current.id);
  });
  await test("配对确认后角色降权不能继续领取终端凭证", async () => {
    await db.store.update({
      where: { id: fixture.a1.id },
      data: { status: "active" },
    });
    const start = await request(
      "POST",
      "nfc-terminal/pairing-sessions",
      { requestId: reqId(), deviceInfo },
      null,
      201,
      "PairSession",
    );
    await request(
      "POST",
      "admin/nfc/pairings/confirm",
      {
        requestId: reqId(),
        pairCode: start.pairCode,
        merchantId: fixture.a.id,
        storeIds: [fixture.a1.id],
        terminalName: "待降权检查",
      },
      manager,
      200,
      "Ack",
    );
    await db.user.update({
      where: { id: fixture.managerA.id },
      data: { role: "store_operator" },
    });
    await request(
      "POST",
      "nfc-terminal/pairing-sessions/complete",
      {
        requestId: reqId(),
        sessionId: start.sessionId,
        sessionSecret: start.sessionSecret,
        terminalToken: token(),
      },
      null,
      403,
    );
  });
  assert.equal(covered.size, 33, "33 个 REST 操作应全部覆盖");
  assert.ok(
    (await db.auditLog.count({ where: { action: { startsWith: "nfc." } } })) >
      5,
  );
} catch (error) {
  results.push({
    name: "NFC 服务端验收",
    status: "FAIL",
    reason: error.message,
  });
  process.exitCode = 1;
} finally {
  for (const s of sockets) s.terminate();
  await stopChild();
  await db?.$disconnect();
  clearTimeout(deadline);
  const report = {
    status: process.exitCode ? "FAIL" : "PASS",
    timestamp: new Date().toISOString(),
    durationMs: Date.now() - started,
    database: isolated?.name,
    coveredOperations: covered.size,
    temporaryServerStopped: true,
    physicalNfcTest: false,
    results,
  };
  await writeFile(
    "test/reports/nfc-stage-g.json",
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
}
