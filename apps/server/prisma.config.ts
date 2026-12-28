import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

for (const relative of ['../../.env', './.env']) {
  const path = fileURLToPath(new URL(relative, import.meta.url));
  if (existsSync(path)) loadEnvFile(path);
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: { url: process.env['DATABASE_URL'] },
});
