import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { request } from 'node:http';
import { createPreviewServer } from '../../scripts/preview-admin.mjs';

const directory = fileURLToPath(new URL('../fixtures/preview/', import.meta.url));
const server = createPreviewServer(directory);
let port;

before(async () => {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  port = server.address().port;
});
after(async () => {
  server.closeAllConnections();
  await new Promise(resolve => server.close(resolve));
});

function get(path, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path, method }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, headers: response.headers, body }));
    });
    req.setTimeout(3000, () => req.destroy(new Error('静态预览请求超时')));
    req.on('error', reject);
    req.end();
  });
}

test('首页与前端路由返回 HTML 构建入口', async () => {
  for (const path of ['/', '/stores/123', '/stores?query=test']) {
    const result = await get(path);
    assert.equal(result.status, 200);
    assert.match(result.body, /静态预览验证/);
    assert.match(result.headers['content-type'], /text\/html/);
  }
});

test('静态资源使用正确 MIME，缺失资源不能伪装成 HTML', async () => {
  const resource = await get('/app.js');
  assert.equal(resource.status, 200);
  assert.match(resource.headers['content-type'], /javascript/);
  assert.equal((await get('/missing.js')).status, 404);
});

test('业务接口返回 404，静态预览不能冒充业务服务', async () => {
  assert.equal((await get('/api/admin/stores')).status, 404);
});

test('拒绝路径穿越、隐藏文件、反斜杠及无效编码', async () => {
  for (const path of ['/../package.json', '/%2e%2e/package.json', '/.env', '/%5c..%5cpackage.json']) {
    assert.equal((await get(path)).status, 403, path);
  }
  assert.equal((await get('/%xx')).status, 400);
});

test('HEAD 无正文，不支持的写入方法明确拒绝', async () => {
  const result = await get('/', 'HEAD');
  assert.equal(result.status, 200);
  assert.equal(result.body, '');
  assert.equal((await get('/', 'POST')).status, 405);
});
