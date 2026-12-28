import { spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { loadProjectEnvironment, projectRoot } from './environment.mjs';

loadProjectEnvironment();
try {
  const url = new URL(process.env.DATABASE_URL);
  const directory = join(projectRoot, 'backup', `${new Date().toISOString().slice(0, 10)}-database-${randomUUID()}`);
  await mkdir(directory, { recursive: true });
  const file = join(directory, 'database.dump');
  const result = spawnSync(process.env.PG_DUMP_PATH ?? 'pg_dump', [
    '--host', url.hostname, '--port', url.port || '5432', '--username', decodeURIComponent(url.username),
    '--dbname', decodeURIComponent(url.pathname.slice(1)), '--format=custom', '--no-owner', '--no-privileges', '--file', file,
  ], { windowsHide: true, timeout: 60000, encoding: 'utf8', env: { ...process.env, PGPASSWORD: decodeURIComponent(url.password) } });
  if (result.status !== 0) throw new Error(`数据库备份失败（${result.error?.code ?? result.status}）`);
  const content = await readFile(file);
  const record = { file, sha256: createHash('sha256').update(content).digest('hex'), size: content.length, timestamp: new Date().toISOString() };
  await writeFile(join(directory, 'manifest.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  await mkdir(join(projectRoot, 'test/reports'), { recursive: true });
  await writeFile(join(projectRoot, 'test/reports/database-backup.json'), JSON.stringify(record, null, 2) + '\n');
  console.log(JSON.stringify(record, null, 2));
} catch (error) {
  console.error(error instanceof TypeError ? '数据库连接配置无效，未执行备份' : error.message);
  process.exitCode = 1;
}
