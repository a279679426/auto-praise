import { cp, mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const releaseRoot = resolve(root, 'exe/releases/auto-praise');
const versionFile = join(root, 'release-version.json');

// 版本号：每次打包自动递增 patch，绝不覆盖已有更新包。
function nextVersion(current) {
  const [major, minor, patch] = current.split('.').map((value) => parseInt(value, 10));
  return `${major}.${minor}.${patch + 1}`;
}
async function allocateVersion() {
  let current = '0.1.0';
  if (existsSync(versionFile)) {
    try {
      const saved = JSON.parse(await readFile(versionFile, 'utf8'));
      if (typeof saved.version === 'string' && /^\d+\.\d+\.\d+$/.test(saved.version)) current = saved.version;
    } catch {
      /* 版本文件损坏时回退默认值。 */
    }
  }
  let candidate = nextVersion(current);
  while (
    existsSync(join(releaseRoot, candidate)) ||
    existsSync(join(releaseRoot, `auto-praise-server-${candidate}.zip`))
  ) {
    candidate = nextVersion(candidate);
  }
  await writeFile(versionFile, JSON.stringify({ version: candidate }, null, 2) + '\n');
  return candidate;
}

function run(command, args, cwd = root, shell = false) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit', windowsHide: true, shell });
  if (result.status !== 0) throw new Error(`命令失败：${command} ${args.join(' ')}`);
}

// 1) 构建后端与前端
run(process.execPath, ['scripts/build-server.mjs']);
run('npm run build', [], join(root, 'apps/admin'), true);

// 2) 分配新版本号并创建输出目录（已存在同名包时自动继续递增，不删除旧包）
const version = process.env.RELEASE_VERSION ?? (await allocateVersion());
const versionDir = join(releaseRoot, version);
const platformDir = join(versionDir, 'windows-x64');
const output = join(platformDir, 'server');
if (process.env.RELEASE_VERSION && existsSync(versionDir))
  throw new Error(`指定版本 ${version} 的更新包已存在，拒绝覆盖。`);
await mkdir(output, { recursive: true });
for (const directory of ['apps/server', 'apps/admin', 'runtime', 'tools', 'data', 'logs']) {
  await mkdir(join(output, directory), { recursive: true });
}

// 3) 复制构建产物与必要文件。按要求不打包 apps/server/node_modules，
//    由服务器上的 start.bat/update.bat 首次运行时自动 npm 安装生产依赖。
const copies = [
  ['apps/server/dist', 'apps/server/dist'],
  ['apps/server/src/generated', 'apps/server/src/generated'],
  ['apps/server/prisma', 'apps/server/prisma'],
  ['apps/server/package.json', 'apps/server/package.json'],
  ['apps/server/package-lock.json', 'apps/server/package-lock.json'],
  ['apps/server/prisma.config.ts', 'apps/server/prisma.config.ts'],
  ['apps/admin/dist', 'apps/admin/dist'],
];
for (const [source, destination] of copies) {
  await cp(join(root, source), join(output, destination), { recursive: true, force: true });
}

// 4) 复制部署脚本、配置模板与说明
await cp(join(root, 'scripts/windows-deploy'), output, { recursive: true, force: true });

// 5) 定位一台带有 npm 的真实 Node 运行时（避免打包机自身的内嵌 node），
//    既内嵌 node.exe，也内嵌 npm，供服务器离线执行依赖安装。
function resolveNodeHome() {
  const candidates = [];
  if (process.env.BUNDLE_NODE) candidates.push(process.env.BUNDLE_NODE);
  if (process.env.NODE_HOME) candidates.push(join(process.env.NODE_HOME, 'node.exe'));
  candidates.push('D:\\Node\\node.exe');
  const where = spawnSync('where node', { shell: true, windowsHide: true, encoding: 'utf8' });
  if (where.stdout) {
    for (const line of where.stdout.split(/\r?\n/)) {
      const path = line.trim();
      if (path.toLowerCase().endsWith('node.exe') && !path.toLowerCase().includes('cursor')) candidates.push(path);
    }
  }
  candidates.push(process.execPath);
  for (const candidate of candidates) {
    if (!candidate || !existsSync(candidate)) continue;
    const dir = resolve(candidate, '..');
    return { exe: candidate, dir };
  }
  throw new Error('无法定位 Node 运行时（node.exe）');
}
const nodeHome = resolveNodeHome();
await cp(nodeHome.exe, join(output, 'runtime/node.exe'));
const bundledNpmCli = join(nodeHome.dir, 'node_modules', 'npm', 'bin', 'npm-cli.js');
if (existsSync(bundledNpmCli)) {
  await cp(join(nodeHome.dir, 'node_modules', 'npm'), join(output, 'runtime/node_modules/npm'), { recursive: true, force: true });
  // 便携 npm 包装脚本，使用同目录的 node.exe 运行自带的 npm-cli.js。
  await writeFile(
    join(output, 'runtime/npm.cmd'),
    '@echo off\r\nsetlocal\r\n"%~dp0node.exe" "%~dp0node_modules\\npm\\bin\\npm-cli.js" %*\r\nexit /b %errorlevel%\r\n',
  );
} else {
  await writeFile(
    join(output, 'runtime/NO_BUNDLED_NPM.txt'),
    'npm was not bundled at package time. Ensure Node.js with npm is installed on the target server, or set BUNDLE_NODE to a Node install directory before packaging.\r\n',
  );
}

// 7) 复制 PostgreSQL 客户端工具（备份与环境检查用），找不到时部署脚本回退 PATH
const pgBin = process.env.PG_BIN ?? 'D:\\PostgreSQL\\bin';
if (existsSync(join(pgBin, 'pg_dump.exe'))) {
  for (const file of ['pg_dump.exe', 'psql.exe']) {
    if (existsSync(join(pgBin, file))) await cp(join(pgBin, file), join(output, 'tools', file));
  }
  for (const entry of await readdir(pgBin)) {
    if (entry.toLowerCase().endsWith('.dll')) await cp(join(pgBin, entry), join(output, 'tools', entry));
  }
}

await writeFile(join(output, 'VERSION'), `${version}\n`);
await writeFile(
  join(output, 'package.json'),
  JSON.stringify({ name: 'auto-praise', version, private: true, type: 'module' }, null, 2) + '\n',
);

// 8) 生成清单（校验完整性）
const files = [];
async function walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) await walk(file);
    else {
      const relative = file.slice(output.length + 1).replaceAll('\\', '/');
      if (relative !== 'manifest.json')
        files.push({ path: relative, sha256: createHash('sha256').update(await readFile(file)).digest('hex') });
    }
  }
}
await walk(output);
await writeFile(
  join(output, 'manifest.json'),
  JSON.stringify({ name: 'auto-praise', version, createdAt: new Date().toISOString(), files }, null, 2) + '\n',
);

// 9) 打包为 zip（Windows 自带 tar 处理长路径）
const zip = join(platformDir, `auto-praise-server-${version}.zip`);
run('tar', ['-a', '-c', '-f', zip, '-C', output, '.']);
console.log(JSON.stringify({ output, zip, version, files: files.length }, null, 2));
