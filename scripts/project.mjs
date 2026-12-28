import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const tasks = {
  setup: [['apps/server', 'ci'], ['apps/admin', 'ci']],
  check: [['apps/server', 'run', 'type-check'], ['apps/admin', 'run', 'type-check']],
  build: [['apps/server', 'run', 'build'], ['apps/admin', 'run', 'build']],
  test: [
    ['.', 'run', 'test:engineering'],
    ['apps/server', 'test'],
    ['apps/server', 'run', 'test:e2e'],
    ['apps/admin', 'test'],
  ],
};

const action = process.argv[2];
const npmCli = process.env.npm_execpath;
if (!tasks[action] || !npmCli) {
  console.error('请从项目根目录运行 npm run setup、check、build 或 test。');
  process.exit(1);
}

const results = [];
for (const [directory, ...args] of tasks[action]) {
  console.log(`\n[${directory}] npm ${args.join(' ')}`);
  const started = Date.now();
  const result = spawnSync(process.execPath, [npmCli, ...args], {
    cwd: join(root, directory),
    stdio: 'inherit',
    windowsHide: true,
    timeout: action === 'setup' ? 600_000 : 120_000,
    env: { ...process.env, CI: 'true' },
  });
  results.push({ directory, command: ['npm', ...args], exitCode: result.status,
    durationMs: Date.now() - started, error: result.error?.code ?? null });
  if (result.status !== 0) process.exitCode = 1;
  if (action === 'setup' && result.status !== 0) break;
}
const reports = join(root, 'test/reports');
mkdirSync(reports, { recursive: true });
writeFileSync(join(reports, `${action}.json`), JSON.stringify({
  action, timestamp: new Date().toISOString(), node: process.version,
  status: process.exitCode ? 'FAIL' : 'PASS', results,
}, null, 2) + '\n');
