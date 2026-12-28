import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFile, mkdir } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { loadProjectEnvironment, projectRoot } from '../../scripts/environment.mjs';
import { isolatedDatabase, openDatabase, prepareUsers } from './business-fixture.mjs';
loadProjectEnvironment();
const results = []; let child, db; let mode = 'success'; let calls = 0; let active = 0; let peak = 0; let base;
const password = randomBytes(20).toString('hex');
const text = '店里有茶饮，也有地方可以坐下来看看书，早上九点到晚上八点营业。';
const stub = createServer(async (req, res) => {
  let data = ''; for await (const chunk of req) data += chunk;
  const body = JSON.parse(data); assert.equal(body.model, 'agnes-3.0-flash'); assert.equal(req.url, '/v1/chat/completions');
  const targetLength = JSON.parse(body.messages[1].content).targetLength;
  assert.ok(Number.isInteger(targetLength) && targetLength >= 15 && targetLength <= 50);
  calls++; active++; peak = Math.max(peak, active);
  const chosen = mode;
  await delay(chosen === 'slow' ? 2300 : 250);
  active--;
  if (res.destroyed) return;
  if (chosen === 'auth') { res.writeHead(401).end('secret upstream'); return; }
  res.setHeader('Content-Type', 'application/json');
  res.end(chosen === 'invalid' ? '{broken' : JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: text } }] }));
});
await new Promise(resolve => stub.listen(0, '127.0.0.1', resolve));
const stubUrl = `http://127.0.0.1:${stub.address().port}/v1`;
async function stop() {
  if (child && child.exitCode === null && child.signalCode === null) { const closed = new Promise(resolve => child.once('exit', resolve)); child.kill(); await closed; }
}
async function serve(url, key = 'fixture-only', extra = {}) {
  const probe = createServer(); await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve)); const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['scripts/start-server.mjs'], { cwd: projectRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env,
    DATABASE_URL: url, PORT: String(port), APP_BASE_URL: base, NODE_ENV: 'test', JWT_SECRET: randomBytes(32).toString('hex'),
    AI_PROVIDER: 'agnes', AI_API_KEY: key, AI_BASE_URL: stubUrl, AI_MODEL: 'agnes-3.0-flash', AI_CONCURRENCY: '2', AI_QUEUE_LIMIT: '2',
    AI_TIMEOUT_MS: '1500', AI_WAIT_TIMEOUT_MS: '2500', AI_REQUESTS_PER_MINUTE: '1000', AI_RATE_LIMIT_PER_MERCHANT_PER_DAY: '50', LOG_LEVEL: 'error', ...extra } });
  let logs = ''; child.stdout.on('data', data => logs += data); child.stderr.on('data', data => logs += data);
  for (let i = 0; i < 100; i++) {
    if (child.exitCode !== null) { await writeFile('test/reports/generation-startup.log', logs); throw new Error('隔离服务启动失败'); }
    try { if ((await fetch(base + '/health/ready')).ok) return; } catch { /* 等待启动 */ }
    await delay(100);
  }
  throw new Error('服务启动超时');
}
async function request(path, options = {}) {
  const response = await fetch(base + '/api/' + path, { ...options, headers: { 'Content-Type': 'application/json', ...options.headers } });
  return { status: response.status, data: await response.json() };
}
const credential = () => ({ requestId: randomUUID(), token: randomBytes(32).toString('base64url') });
const entryPath = code => `public/entries/${code}`;
async function submit(code, cred = credential()) {
  const value = await request(entryPath(code) + '/generations', { method: 'POST', headers: { 'X-Generation-Token': cred.token }, body: JSON.stringify({ requestId: cred.requestId }) });
  return { ...value, cred };
}
async function read(code, task) { return request(entryPath(code) + '/generations/' + task.data.id, { headers: { 'X-Generation-Token': task.cred.token } }); }
async function terminal(code, task) {
  for (let i = 0; i < 70; i++) { const value = await read(code, task); if (!['queued', 'running'].includes(value.data.status)) return value.data; await delay(100); }
  throw new Error('任务未按时结束');
}
const pass = name => results.push({ name, status: 'PASS' });
try {
  await mkdir('test/reports', { recursive: true });
  const isolated = await isolatedDatabase(process.env.DATABASE_URL, results); db = await openDatabase(isolated.url);
  const fixture = await prepareUsers(db, password);
  const code = randomBytes(18).toString('base64url');
  const entry = await db.device.create({ data: { deviceNo: randomUUID(), type: 'qr', merchantId: fixture.a.id, storeId: fixture.a1.id, entryCode: code } });
  await serve(isolated.url);
  assert.equal((await request(entryPath(code))).data.status, 'setup_required');
  assert.equal((await submit(code)).status, 503); assert.equal(calls, 0); pass('无已审核平台入口时零调用');
  await db.store.update({ where: { id: fixture.a1.id }, data: { meituanReviewUrl: 'https://links.example.org/meituan' } });
  assert.equal((await request(entryPath(code))).data.status, 'ready');
  const cred = credential(); const before = calls;
  const [one, duplicate] = await Promise.all([submit(code, cred), submit(code, cred)]);
  assert.equal(one.data.id, duplicate.data.id); assert.equal((await terminal(code, one)).result, text); assert.equal(calls - before, 1); pass('无文案配置可生成，同会话并发防重');
  const newGuest = await submit(code);
  assert.notEqual(newGuest.data.id, one.data.id);
  assert.equal((await terminal(code, newGuest)).status, 'succeeded');
  assert.equal((await read(code, { ...one, cred: newGuest.cred })).status, 404);
  assert.equal((await submit(code, { requestId: cred.requestId, token: newGuest.cred.token })).status, 409); pass('不同顾客独立生成且不能读取彼此草稿');
  const login = await request('admin/auth/login', { method: 'POST', body: JSON.stringify({ username: 'manager_a', password }) }); assert.equal(login.status, 200);
  const headers = { Authorization: 'Bearer ' + login.data.accessToken };
  const configPath = `admin/devices/${entry.id}/generation-config`;
  assert.equal((await request(configPath)).status, 401);
  assert.equal((await request(configPath, { method: 'PATCH', headers, body: JSON.stringify({ enabled: true, facts: '', rules: '' }) })).status, 400);
  assert.equal((await request(configPath, { method: 'PATCH', headers, body: JSON.stringify({ enabled: true, facts: '提供茶饮和阅读空间，营业时间九点到二十点。', rules: '语气自然' }) })).status, 200);
  const other = await request('admin/auth/login', { method: 'POST', body: JSON.stringify({ username: 'manager_b', password }) });
  assert.equal((await request(configPath, { headers: { Authorization: 'Bearer ' + other.data.accessToken } })).status, 403); pass('配置验证、登录保护与跨商家权限');
  mode = 'slow'; const group = await Promise.all([submit(code), submit(code), submit(code), submit(code)]);
  assert.ok(group.every(item => item.status === 201)); assert.equal((await submit(code)).status, 429); pass('有界容量拒绝超额请求');
  await delay(400);
  const cancelled = await request(entryPath(code) + '/generations/' + group[0].data.id + '/cancel', { method: 'POST', headers: { 'X-Generation-Token': group[0].cred.token } });
  assert.equal(cancelled.data.status, 'cancelled');
  const states = await Promise.all(group.map(item => terminal(code, item))); assert.ok(states.some(item => item.status === 'timed_out'));
  await delay(2500); assert.equal((await read(code, group[0])).data.status, 'cancelled'); pass('超时、取消和迟到响应不覆盖终态');
  // 模拟器的已中止连接可能仍执行计时，先等所有上游完成再测并发峰值。
  active = 0; peak = 0; mode = 'success';
  const concurrent = await Promise.all([submit(code), submit(code), submit(code), submit(code)]);
  await Promise.all(concurrent.map(item => terminal(code, item))); assert.ok(peak <= 2); pass('实际外部请求并发不超过配置');
  for (const [next, message] of [['auth', '暂不可用'], ['invalid', '不符合要求']]) {
    mode = next; const task = await submit(code); const done = await terminal(code, task); assert.equal(done.status, 'failed'); assert.ok(done.message.includes(message));
  } pass('厂商认证失败及异常响应映射');
  mode = 'slow'; const interrupted = await submit(code);
  for (let i = 0; i < 20 && (await read(code, interrupted)).data.status !== 'running'; i++) await delay(100);
  const secondRunning = await submit(code);
  for (let i = 0; i < 20 && (await read(code, secondRunning)).data.status !== 'running'; i++) await delay(50);
  const queued = await submit(code); assert.equal(queued.data.status, 'queued');
  const beforeRestart = calls; await stop(); mode = 'success'; await serve(isolated.url);
  assert.equal((await read(code, interrupted)).data.status, 'interrupted');
  assert.equal((await read(code, secondRunning)).data.status, 'interrupted');
  assert.equal((await terminal(code, queued)).status, 'succeeded'); assert.equal(calls, beforeRestart + 1); pass('重启中断不重发，等待任务恢复');
  mode = 'success'; await stop(); await serve(isolated.url, 'fixture-only', { AI_REQUESTS_PER_MINUTE: '1' });
  const beforeRate = calls;
  const rateTasks = await Promise.all([submit(code), submit(code), submit(code)]);
  const rateStates = await Promise.all(rateTasks.map(item => terminal(code, item)));
  assert.equal(calls - beforeRate, 1); assert.equal(rateStates.filter(item => item.status === 'timed_out').length, 2); pass('全局RPM限制与等待超时');
  await stop(); await serve(isolated.url, '');
  assert.equal((await request(entryPath(code))).data.status, 'setup_required'); assert.equal((await submit(code)).status, 503); pass('缺 Key 不伪造可用或生成成功');
  await stop(); await serve(isolated.url);
  if (process.env.GENERATION_UI === '1') {
    const ui = spawn('python', ['-X', 'utf8', 'test/ui/generation-workflow.py'], { cwd: projectRoot, windowsHide: true, stdio: 'inherit', env: { ...process.env, UI_BASE_URL: base, UI_PASSWORD: password, UI_ENTRY_CODE: code } });
    assert.equal(await new Promise(resolve => ui.once('exit', resolve)), 0); pass('真实浏览器自动生成、编辑、复制及移动布局');
  }
  const used = await db.generationTask.count({ where: { merchantId: fixture.a.id } });
  await db.generationTask.createMany({ data: Array.from({ length: 50 - used }, () => ({ id: randomUUID(), deviceId: entry.id, merchantId: fixture.a.id, storeId: fixture.a1.id, requestId: randomUUID(), accessHash: 'fixture', storeName: 'quota fixture', facts: '', rules: '', model: 'agnes-3.0-flash', status: 'succeeded' })) });
  assert.equal((await submit(code)).status, 429); pass('商家每日配额限制');
  await db.device.update({ where: { id: entry.id }, data: { status: 'disabled' } }); assert.equal((await submit(code)).status, 404); pass('停用入口拒绝生成');
} catch (error) { results.push({ name: '文案生成验收', status: 'FAIL', reason: error.message }); process.exitCode = 1; }
finally {
  await stop(); stub.closeAllConnections(); await new Promise(resolve => stub.close(resolve)); await db?.$disconnect();
  await writeFile('test/reports/generation-acceptance.json', JSON.stringify({ results, upstream: '本地协议模拟器，非真实Agnes', passed: !process.exitCode }, null, 2)); console.log(JSON.stringify(results, null, 2));
}
