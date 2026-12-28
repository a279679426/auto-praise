import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { projectRoot } from '../../scripts/environment.mjs';

export const require = createRequire(new URL('../../apps/server/package.json', import.meta.url));
const pg = require('pg');
const { ConfigService } = require('@nestjs/config');

export function migrate(url, command = ['migrate', 'deploy']) {
  const result = spawnSync(process.execPath, ['node_modules/prisma/build/index.js', ...command], {
    cwd: join(projectRoot, 'apps/server'), encoding: 'utf8', windowsHide: true, timeout: 30000,
    env: { ...process.env, DATABASE_URL: url },
  });
  if (result.status !== 0) throw new Error(`隔离库迁移检查失败（${result.error?.code ?? result.status}）`);
}

export async function isolatedDatabase(originalUrl, steps, backupRecord) {
  const original = new URL(originalUrl);
  const admin = new pg.Pool({ connectionString: originalUrl, connectionTimeoutMillis: 3000 });
  const name = `auto_praise_acceptance_${randomUUID().replaceAll('-', '')}`;
  if (!/^auto_praise_acceptance_[a-f0-9]{32}$/.test(name)) throw new Error('隔离数据库名无效');
  try {
    await admin.query(`CREATE DATABASE ${pg.escapeIdentifier(name)}`);
  } finally { await admin.end(); }
  const url = new URL(original);
  url.pathname = '/' + name;
  const record = backupRecord ?? JSON.parse(await readFile(join(projectRoot, 'test/reports/database-backup.json'), 'utf8'));
  const content = await readFile(record.file);
  if (createHash('sha256').update(content).digest('hex') !== record.sha256) throw new Error('数据库备份哈希不匹配');
  const restore = spawnSync(process.env.PG_RESTORE_PATH ?? 'pg_restore', [
    '--host', original.hostname, '--port', original.port || '5432', '--username', decodeURIComponent(original.username),
    '--dbname', name, '--no-owner', '--no-privileges', '--exit-on-error', record.file,
  ], { encoding: 'utf8', timeout: 30000, windowsHide: true,
    env: { ...process.env, PGPASSWORD: decodeURIComponent(original.password) } });
  if (restore.status !== 0) throw new Error(`隔离库备份恢复失败（${restore.error?.code ?? restore.status}）`);
  steps.push({ name: '备份哈希与隔离库实际恢复', status: 'PASS' });
  migrate(url.href);
  migrate(url.href);
  migrate(url.href, ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--exit-code']);
  steps.push({ name: '追加迁移、重复执行与模型漂移检查', status: 'PASS' });
  await writeFile(join(projectRoot, 'test/reports/business-database.json'), JSON.stringify({ name, retained: true }, null, 2));
  return { name, url: url.href };
}

export async function openDatabase(url) {
  const { PrismaService } = await import('../../apps/server/dist/common/prisma.service.js');
  const db = new PrismaService(new ConfigService({ DATABASE_URL: url }));
  await db.$connect();
  return db;
}

export async function prepareUsers(db, password) {
  const bcrypt = require('bcrypt');
  const { initializeAdministrator } = await import('../../apps/server/dist/modules/auth/bootstrap-admin.js');
  const platform = await initializeAdministrator(db, 'acceptance_admin', password);
  const original = await db.user.findUniqueOrThrow({ where: { id: platform.id } });
  const repeat = await initializeAdministrator(db, 'acceptance_admin', password + '-different');
  if (repeat.created || (await db.user.findUniqueOrThrow({ where: { id: platform.id } })).passwordHash !== original.passwordHash) {
    throw new Error('管理员初始化改写既有密码');
  }
  const a = await db.merchant.create({ data: { name: '隔离验收商家 A' } });
  const b = await db.merchant.create({ data: { name: '隔离验收商家 B' } });
  const a1 = await db.store.create({ data: { merchantId: a.id, name: 'A1' } });
  const a2 = await db.store.create({ data: { merchantId: a.id, name: 'A2' } });
  const b1 = await db.store.create({ data: { merchantId: b.id, name: 'B1' } });
  const hash = await bcrypt.hash(password, 12);
  const create = (username, merchantId, role, status = 'active') => db.user.create({ data: { username, merchantId, role, status, passwordHash: hash } });
  const managerA = await create('manager_a', a.id, 'merchant_admin');
  const managerB = await create('manager_b', b.id, 'merchant_admin');
  const operator = await create('operator_a', a.id, 'store_operator');
  await create('disabled_a', a.id, 'merchant_admin', 'disabled');
  await db.userStoreScope.createMany({ data: [
    { userId: operator.id, storeId: a1.id },
    // 合成的错误跨商家授权，验证服务端仍会按商家归属拒绝。
    { userId: operator.id, storeId: b1.id },
  ] });
  return { platform, a, b, a1, a2, b1, managerA, managerB, operator, initializeAdministrator };
}
