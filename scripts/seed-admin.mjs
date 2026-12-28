import { createRequire } from 'node:module';
import { loadProjectEnvironment } from './environment.mjs';

loadProjectEnvironment();
const require = createRequire(new URL('../apps/server/package.json', import.meta.url));
const { ConfigService } = require('@nestjs/config');
let db;
try {
  const username = process.env.BOOTSTRAP_ADMIN_USERNAME;
  const password = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  if (!username || !password) throw new Error('请在本地环境中配置 BOOTSTRAP_ADMIN_USERNAME 和 BOOTSTRAP_ADMIN_PASSWORD，不提供默认密码');
  const { PrismaService } = await import('../apps/server/dist/common/prisma.service.js');
  const { initializeAdministrator } = await import('../apps/server/dist/modules/auth/bootstrap-admin.js');
  db = new PrismaService(new ConfigService(process.env));
  await db.$connect();
  const result = await initializeAdministrator(db, username, password);
  console.log(JSON.stringify({ created: result.created, message: result.created ? '管理员已初始化，凭据仅保留在本地配置中' : '管理员已存在，未改写密码或权限' }));
} catch (error) {
  console.error(error.message?.startsWith('请在本地环境') ? error.message : '管理员初始化失败，请检查连接、账号名及密码要求；未覆盖既有账号');
  process.exitCode = 1;
} finally { await db?.$disconnect(); }
