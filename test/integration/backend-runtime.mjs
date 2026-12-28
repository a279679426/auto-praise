import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { projectRoot } from '../../scripts/environment.mjs';

const results = [];
let child;
let logs = '';
const deadline = setTimeout(() => { child?.kill(); process.exitCode = 1; }, 15000);

function launch(extra) {
  const process = spawn(globalThis.process.execPath, ['scripts/start-server.mjs'], {
    cwd: projectRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...globalThis.process.env, ...extra },
  });
  process.stdout.on('data', data => { logs += data; });
  process.stderr.on('data', data => { logs += data; });
  return process;
}

try {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  child = launch({ PORT: String(port), LOG_LEVEL: 'info' });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('后端启动超时')), 5000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('后端提前退出')); });
    child.stdout.on('data', data => {
      if (data.toString().includes('Nest application successfully started')) { clearTimeout(timer); resolve(); }
    });
  });
  const base = `http://127.0.0.1:${port}`;
  const get = (path, extra = {}) => fetch(base + path, { signal: AbortSignal.timeout(3000), ...extra });
  const healthy = await get('/health', { headers: { 'x-trace-id': 'runtime-check-001' } });
  assert.equal(healthy.status, 200);
  assert.equal(healthy.headers.get('x-trace-id'), 'runtime-check-001');
  assert.equal((await healthy.json()).checks.process, 'up');
  const absent = await get('/api/absent?token=runtime-sensitive-marker');
  assert.equal(absent.status, 404);
  const error = await absent.json();
  assert.equal(error.message, '请求的资源不存在');
  assert.equal(error.trace_id, absent.headers.get('x-trace-id'));
  const malformed = await get('/api/absent', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{invalid',
  });
  assert.equal(malformed.status, 400);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(!logs.includes('runtime-sensitive-marker'), '日志不得包含查询令牌');
  const records = logs.trim().split(/\r?\n/).map(line => JSON.parse(line));
  assert.ok(records.some(record => record.phase === 'http_request' && record.trace_id === 'runtime-check-001'));
  results.push({ item: '编译产物真实 HTTP 与 JSON 日志', status: 'PASS', pid: child.pid });
  const stopped = new Promise(resolve => child.once('exit', resolve));
  child.kill();
  await stopped;

  logs = '';
  child = launch({ DATABASE_URL: 'private-invalid-connection-value' });
  const exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', resolve);
  });
  assert.notEqual(exitCode, 0);
  assert.ok(!logs.includes('private-invalid-connection-value'), '启动错误不得泄露配置值');
  assert.ok(logs.includes('配置校验失败'));
  results.push({ item: '非法配置阻止启动且不泄露配置值', status: 'PASS' });
} catch (error) {
  results.push({ item: '后端运行验证', status: 'FAIL', reason: error.message });
  process.exitCode = 1;
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    const stopped = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await stopped;
  }
  clearTimeout(deadline);
  await mkdir(join(projectRoot, 'test/reports'), { recursive: true });
  await writeFile(join(projectRoot, 'test/reports/backend-runtime-smoke.json'), JSON.stringify({
    timestamp: new Date().toISOString(), results, temporaryProcessesStopped: true,
  }, null, 2) + '\n');
  console.log(JSON.stringify(results, null, 2));
}
