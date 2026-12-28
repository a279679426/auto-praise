import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { loadProjectEnvironment, projectRoot } from '../../scripts/environment.mjs';
import { isolatedDatabase, openDatabase, prepareUsers } from './business-fixture.mjs';
import { databaseCases, authenticationCases } from './business-cases.mjs';

loadProjectEnvironment();
const results = [];
const started = Date.now();
const secret = randomBytes(32).toString('hex');
const password = randomBytes(20).toString('base64url');
let child, db, isolated;
const deadline = setTimeout(() => { child?.kill(); process.exitCode = 1; }, 120000);
const check = async (name, fn) => {
  const time = Date.now();
  try { await fn(); results.push({ name, status: 'PASS', durationMs: Date.now() - time }); }
  catch (error) { results.push({ name, status: 'FAIL', reason: error.message }); throw error; }
};

async function startApplication(url) {
  const probe = createServer();
  await new Promise((resolve, reject) => { probe.once('error', reject); probe.listen(0, '127.0.0.1', resolve); });
  const port = probe.address().port;
  await new Promise(resolve => probe.close(resolve));
  child = spawn(process.execPath, ['scripts/start-server.mjs'], {
    cwd: projectRoot, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DATABASE_URL: url, JWT_SECRET: secret, PORT: String(port), NODE_ENV: 'test',
      APP_NAME: 'auto-praise', AUTH_IP_LIMIT: '1000', AUTH_LOGIN_LIMIT: '10', LOG_LEVEL: 'error' },
  });
  child.stdout.resume(); child.stderr.resume();
  for (let attempt = 0; attempt < 60; attempt++) {
    if (child.exitCode !== null) throw new Error(`隔离应用提前退出（${child.exitCode}）`);
    try {
      const response = await fetch(`http://127.0.0.1:${port}/health/ready`, { signal: AbortSignal.timeout(500) });
      if (response.status === 200) return `http://127.0.0.1:${port}/api`;
    } catch (error) {
      if (attempt === 59) throw new Error(`隔离应用就绪检查超时（${error.name}）`);
    }
    await delay(100);
  }
  throw new Error('隔离应用未就绪');
}

try {
  await mkdir(join(projectRoot, 'test/reports'), { recursive: true });
  isolated = await isolatedDatabase(process.env.DATABASE_URL, results);
  db = await openDatabase(isolated.url);
  const fixture = await prepareUsers(db, password);
  await databaseCases(db, fixture, isolated.url, check);
  const base = await startApplication(isolated.url);
  results.push({ name: '真实应用启动与数据库就绪接口', status: 'PASS' });
  const call = async (method, path, body, token, expected = 200) => {
    const response = await fetch(base + path, {
      method, signal: AbortSignal.timeout(5000),
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const content = await response.json();
    if (path.startsWith('/admin/auth/') && response.status === 200) {
      assert.equal(response.headers.get('cache-control'), 'no-store');
    }
    if (expected === null) return { status: response.status, body: content };
    assert.equal(response.status, expected, `${method} ${path} 应返回 ${expected}，实际 ${response.status}`);
    return content;
  };
  const login = username => call('POST', '/admin/auth/login', { username, password });
  await authenticationCases({ db, fixture, call, login, check, password, secret });
} catch (error) {
  process.exitCode = 1;
  if (!results.some(item => item.status === 'FAIL')) results.push({ name: '验收环境或初始化', status: 'FAIL', reason: error.message });
} finally {
  if (child && child.exitCode === null && child.signalCode === null) {
    const stopped = new Promise(resolve => child.once('exit', resolve)); child.kill(); await stopped;
  }
  await db?.$disconnect();
  clearTimeout(deadline);
  const report = { timestamp: new Date().toISOString(), database: isolated?.name, retainedForReview: true,
    status: process.exitCode ? 'FAIL' : 'PASS', durationMs: Date.now() - started, results,
    temporaryApplicationStopped: true };
  await writeFile(join(projectRoot, 'test/reports/db-auth-acceptance.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
}
