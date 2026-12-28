import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { projectRoot } from './environment.mjs';

const reports = join(projectRoot, 'test/reports');
mkdirSync(reports, { recursive: true });
const report = join(reports, 'server-build.json');
const started = Date.now();
const record = status => writeFileSync(report, JSON.stringify({
  status, timestamp: new Date().toISOString(), durationMs: Date.now() - started,
}, null, 2) + '\n');
// 失败的编译可能留下部分 JS，启动入口必须确认最后一次编译成功。
record('BUILDING');
const generated = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', 'generate'], {
  cwd: join(projectRoot, 'apps/server'), stdio: 'inherit', windowsHide: true, timeout: 120_000,
});
if (generated.status !== 0) {
  record('FAIL');
  console.error('Prisma 客户端生成失败，已停止编译。');
  process.exit(1);
}
const result = spawnSync(process.execPath, ['node_modules/@nestjs/cli/bin/nest.js', 'build'], {
  cwd: join(projectRoot, 'apps/server'), stdio: 'inherit', windowsHide: true, timeout: 120_000,
});
record(result.status === 0 ? 'PASS' : 'FAIL');
if (result.error) console.error(`后端构建进程异常（${result.error.code}）`);
process.exitCode = result.status === 0 ? 0 : 1;
