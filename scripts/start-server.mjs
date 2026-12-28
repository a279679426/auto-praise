import { existsSync, readFileSync } from 'node:fs';
import { loadProjectEnvironment } from './environment.mjs';

loadProjectEnvironment();
const report = new URL('../test/reports/server-build.json', import.meta.url);
let buildStatus;
try { buildStatus = JSON.parse(readFileSync(report, 'utf8')).status; } catch { buildStatus = null; }
if (buildStatus !== 'PASS') {
  console.error('后端最近一次构建尚未通过，请先运行 npm --prefix apps/server run build；拒绝启动可能不完整的构建产物。');
  process.exit(1);
}
const entry = new URL('../apps/server/dist/main.js', import.meta.url);
if (!existsSync(entry)) {
  console.error('缺少后端构建产物，请先运行 npm --prefix apps/server run build 并修复构建错误。');
  process.exit(1);
}
try {
  await import(entry.href);
} catch (error) {
  console.error(`后端启动失败（${error.code ?? error.name}），请检查构建产物和运行配置。`);
  process.exitCode = 1;
}
