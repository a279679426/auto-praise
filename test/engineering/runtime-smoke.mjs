import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { projectRoot } from '../../scripts/environment.mjs';

const results = [];
let child;
let pid;
const deadline = setTimeout(() => {
  child?.kill();
  console.error('运行验证超过 15 秒，已终止本次创建的预览进程。');
  process.exitCode = 1;
}, 15_000);

try {
  const probe = createServer();
  await new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', resolve);
  });
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  child = spawn(process.execPath, ['scripts/preview-admin.mjs'], {
    cwd: projectRoot, windowsHide: true,
    env: { ...process.env, ADMIN_PREVIEW_PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  pid = child.pid;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('预览服务启动超时')), 5000);
    child.once('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', () => { clearTimeout(timer); reject(new Error('预览服务提前退出')); });
    child.stdout.on('data', data => {
      if (data.toString().includes('静态预览：http://')) { clearTimeout(timer); resolve(); }
    });
  });
  const base = `http://127.0.0.1:${port}`;
  const get = path => fetch(base + path, { signal: AbortSignal.timeout(3000) });
  const index = await get('/');
  assert.equal(index.status, 200);
  const html = await index.text();
  const script = html.match(/src="([^"]+\.js)"/)?.[1];
  assert.ok(script, '实际构建页面应包含 JavaScript 资源');
  const asset = await get(script);
  assert.equal(asset.status, 200);
  assert.match(asset.headers.get('content-type'), /javascript/);
  assert.equal((await get('/stores/preview')).status, 200);
  assert.equal((await get('/api/admin/stores')).status, 404);
  assert.equal((await get('/missing.js')).status, 404);
  results.push({ item: '实际前端构建产物与静态预览', status: 'PASS',
    checks: ['首页', '实际 JS 资源', 'SPA 路由刷新', 'API 边界', '缺失静态资源'] });
} catch (error) {
  results.push({ item: '实际前端构建产物与静态预览', status: 'FAIL', reason: error.message });
  process.exitCode = 1;
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    await new Promise(resolve => {
      child.once('exit', resolve);
      child.kill();
    });
  }
  clearTimeout(deadline);
  await mkdir(join(projectRoot, 'test/reports'), { recursive: true });
  const report = { timestamp: new Date().toISOString(), pid,
    processStopped: !child || child.exitCode !== null || child.signalCode !== null, results };
  await writeFile(join(projectRoot, 'test/reports/runtime-smoke.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
