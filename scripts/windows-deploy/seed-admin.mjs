import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

// Runs from the package root (this file is copied next to apps/).
const root = fileURLToPath(new URL('./', import.meta.url));

const envPath = join(root, '.env');
if (existsSync(envPath)) {
  for (const raw of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = raw.match(/^\s*([^#=\s]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const key = match[1];
    let value = match[2].trim();
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

const require = createRequire(join(root, 'apps/server/package.json'));
let db;
try {
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME;
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!username || !password)
    throw new Error(
      'BOOTSTRAP_ADMIN_USERNAME / BOOTSTRAP_ADMIN_PASSWORD are not set; skipping admin bootstrap.',
    );
  const { ConfigService } = require('@nestjs/config');
  const { PrismaService } = await import('./apps/server/dist/common/prisma.service.js');
  const { initializeAdministrator } = await import('./apps/server/dist/modules/auth/bootstrap-admin.js');
  db = new PrismaService(new ConfigService(process.env));
  await db.$connect();
  const result = await initializeAdministrator(db, username, password);
  console.log(
    JSON.stringify({
      created: result.created,
      message: result.created
        ? 'Bootstrap administrator created.'
        : 'Administrator already exists; password/role unchanged.',
    }),
  );
} catch (error) {
  console.error(
    error?.message?.startsWith('BOOTSTRAP_ADMIN')
      ? error.message
      : 'Admin bootstrap failed. Check credentials format and database access; existing accounts are not overwritten.',
  );
  process.exitCode = 1;
} finally {
  await db?.$disconnect();
}
