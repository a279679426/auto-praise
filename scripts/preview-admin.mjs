import { createServer } from 'node:http';
import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProjectEnvironment } from './environment.mjs';

const mime = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2',
};

function inside(directory, target) {
  const path = relative(directory, target);
  return path !== '..' && !path.startsWith('../') && !path.startsWith('..\\') && !isAbsolute(path);
}

// 仅预览构建后的静态页面，不代理业务接口，不提供生产托管能力。
export function createPreviewServer(directory) {
  return createServer(async (request, response) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    const fail = (status, message) => {
      response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(request.method === 'HEAD' ? undefined : message);
    };
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.setHeader('Allow', 'GET, HEAD');
      return fail(405, '不支持此请求方法');
    }
    try {
      const originalPath = decodeURIComponent((request.url ?? '/').split('?')[0]);
      const pathname = originalPath.startsWith('/admin/') ? originalPath.slice(6) : originalPath === '/admin' ? '/' : originalPath;
      if (pathname.includes('\0') || pathname.includes('\\') || pathname.split('/').some(p => p.startsWith('.'))) {
        return fail(403, '禁止访问此路径');
      }
      if (/^\/api(?:\/|$)/.test(pathname)) return fail(404, '静态预览不提供业务接口');
      let target = resolve(directory, '.' + pathname);
      if (!inside(directory, target)) return fail(403, '禁止访问此路径');
      let info;
      try { info = await stat(target); } catch (error) {
        if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') throw error;
      }
      if (!info?.isFile()) {
        if (extname(pathname) && pathname !== '/') return fail(404, '文件不存在');
        target = resolve(directory, 'index.html');
      }
      const actual = await realpath(target);
      if (!inside(await realpath(directory), actual)) return fail(403, '禁止访问此路径');
      const content = await readFile(actual);
      response.writeHead(200, {
        'Content-Type': mime[extname(actual)] ?? 'application/octet-stream',
        'Content-Length': content.length,
      });
      response.end(request.method === 'HEAD' ? undefined : content);
    } catch (error) {
      if (error instanceof URIError) return fail(400, '请求路径无效');
      fail(error.code === 'ENOENT' ? 404 : 500, '无法读取预览文件，请检查构建产物');
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  loadProjectEnvironment();
  const directory = fileURLToPath(new URL('../apps/admin/dist/', import.meta.url));
  try {
    await stat(resolve(directory, 'index.html'));
    const port = Number(process.env.ADMIN_PREVIEW_PORT ?? 4173);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口配置无效');
    const server = createPreviewServer(directory);
    server.on('error', error => {
      console.error(`静态预览启动失败（${error.code ?? error.name}）`);
      process.exitCode = 1;
    });
    server.listen(port, '127.0.0.1', () => console.log(`静态预览：http://127.0.0.1:${port}`));
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
      server.close();
      server.closeAllConnections();
    });
  } catch {
    console.error('请先构建前端，并检查 ADMIN_PREVIEW_PORT（默认 4173）。');
    process.exitCode = 1;
  }
}
