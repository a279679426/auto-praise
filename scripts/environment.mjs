import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));

// 系统环境变量优先，根目录配置次之；旧后端配置只补充缺失项。
export function loadProjectEnvironment() {
  for (const relative of ['../.env', '../apps/server/.env']) {
    const path = fileURLToPath(new URL(relative, import.meta.url));
    if (existsSync(path)) loadEnvFile(path);
  }
}
