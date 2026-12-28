// 显式执行一次真实厂商请求；不输出密钥、草稿或原始响应。
import { writeFile, mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { loadProjectEnvironment } from '../../scripts/environment.mjs';
import { AgnesProvider } from '../../apps/server/dist/modules/generation/agnes.provider.js';
import { validateEnvironment } from '../../apps/server/dist/common/environment.js';
const require = createRequire(new URL('../../apps/server/package.json', import.meta.url));
const { ConfigService } = require('@nestjs/config');
loadProjectEnvironment();
const started = Date.now();
let record;
try {
  const config = new ConfigService(validateEnvironment(process.env));
  const provider = new AgnesProvider(config);
  if (!provider.available()) throw new Error('AI_NOT_CONFIGURED');
  const result = await provider.generate({ storeName: '接口连通性验证', facts: '这是一项接口测试，仅验证中文文本输出，不涉及真实门店或消费经历。', rules: '只描述本次接口测试。', model: config.get('AI_MODEL') }, AbortSignal.timeout(30000));
  record = { status: 'PASS', model: config.get('AI_MODEL'), durationMs: Date.now() - started, textLength: result.length, chinese: /[\u3400-\u9fff]/.test(result), billingVerified: false };
} catch (error) {
  record = { status: 'FAIL', code: error.code ?? 'AI_VERIFICATION_FAILED', durationMs: Date.now() - started };
  process.exitCode = 1;
}
await mkdir('test/reports', { recursive: true });
await writeFile('test/reports/agnes-live.json', JSON.stringify(record, null, 2) + '\n');
console.log(JSON.stringify(record));
