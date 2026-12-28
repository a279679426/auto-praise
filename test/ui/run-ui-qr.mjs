import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { loadProjectEnvironment, projectRoot } from '../../scripts/environment.mjs';
import { isolatedDatabase, openDatabase, prepareUsers } from '../integration/business-fixture.mjs';
import { qrApiCases } from '../integration/qr-api-cases.mjs';

loadProjectEnvironment();
const results = []; let db, child, isolated;
const password = randomBytes(20).toString('base64url');
const started = Date.now();
const deadline = setTimeout(() => { child?.kill(); process.exitCode = 1; }, 240000);

async function serve(url) {
  const probe = createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, ['scripts/start-server.mjs'], { cwd: projectRoot, windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, DATABASE_URL: url, PORT: String(port), APP_BASE_URL: base,
      NODE_ENV: 'test', AI_PROVIDER: 'agnes', AI_API_KEY: 'fixture-only', AI_MODEL: 'agnes-3.0-flash',
      AI_BASE_URL: 'http://127.0.0.1:1/v1', JWT_SECRET: randomBytes(32).toString('hex'), AUTH_IP_LIMIT: '1000', AUTH_LOGIN_LIMIT: '1000', LOG_LEVEL: 'error' } });
  let diagnostics = ''; child.stdout.on('data', data => { diagnostics += data; }); child.stderr.on('data', data => { diagnostics += data; });
  for (let index = 0; index < 70; index++) {
    if (child.exitCode !== null) {
      await writeFile(join(projectRoot, 'test/reports/ui-server-startup.log'), diagnostics);
      throw new Error('隔离 UI 服务提前退出，请检查本地诊断日志');
    }
    try { if ((await fetch(base + '/health/ready', { signal: AbortSignal.timeout(500) })).status === 200) return base; }
    catch (error) { if (index === 69) throw new Error(`隔离 UI 服务超时（${error.name}）`); }
    await delay(100);
  }
  throw new Error('隔离 UI 服务未就绪');
}

async function browser(base, scenario) {
  const result = spawn(process.env.PYTHON_PATH ?? 'python', ['test/ui/ui-workflow-semi.py', scenario], {
    cwd: projectRoot, windowsHide: true, stdio: 'inherit', env: { ...process.env, PYTHONIOENCODING: 'utf-8',
      UI_BASE_URL: base, UI_USERNAME: scenario === 'roles' ? 'operator_a' : scenario === 'nfc' ? 'manager_a' : 'ui_admin', UI_PASSWORD: password },
  });
  const code = await new Promise((resolve, reject) => { result.once('error', reject); result.once('exit', resolve); });
  if (code !== 0) throw new Error(`浏览器 ${scenario} 验收失败`);
  results.push({ name: `真实浏览器 ${scenario}`, status: 'PASS' });
}

try {
  await mkdir(join(projectRoot, 'test/reports'), { recursive: true });
  isolated = await isolatedDatabase(process.env.DATABASE_URL, results); db = await openDatabase(isolated.url);
  const { initializeAdministrator } = await import('../../apps/server/dist/modules/auth/bootstrap-admin.js');
  await initializeAdministrator(db, 'ui_admin', password);
  const base = await serve(isolated.url);
  const nfcOnly = process.argv.includes('--nfc-only');
  if (!nfcOnly) { await browser(base, 'onboarding'); await browser(base, 'edges'); }
  const fixture = await prepareUsers(db, password);
  if (!nfcOnly) { await qrApiCases(base, db, fixture, password, results); await browser(base, 'roles'); }
  await browser(base, 'nfc');
} catch (error) {
  results.push({ name: 'UI／二维码验收', status: 'FAIL', reason: error.message }); process.exitCode = 1;
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    const closed = new Promise(resolve => child.once('exit', resolve)); child.kill(); await closed;
  }
  await db?.$disconnect(); clearTimeout(deadline);
  const report = { status: process.exitCode ? 'FAIL' : 'PASS', timestamp: new Date().toISOString(), durationMs: Date.now() - started,
    database: isolated?.name, temporaryServerStopped: true, results };
  await writeFile(join(projectRoot, 'test/reports/ui-qr-acceptance.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
