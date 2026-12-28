import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createPreviewServer } from '../../scripts/preview-admin.mjs';

const root = resolve('.');
const version = JSON.parse(await readFile('release-version.json', 'utf8')).version;
const results = [];
for (const [name, directory] of [
  ['React Windows 包静态入口', `exe/releases/auto-praise/${version}/apps/admin/dist`],
  ['Vue 回退备份静态入口', 'backup/2026-11-17-stage-c/admin-vue-workspace/dist'],
]) {
  const server = createPreviewServer(resolve(root, directory));
  await new Promise((done, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', done); });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const path of ['/admin/login', '/admin/codes', '/t/artifact-check']) {
      const response = await fetch(base + path);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /text\/html/);
      const html = await response.text();
      const script = html.match(/<script[^>]+src="([^"]+)"/);
      assert.ok(script);
      const resource = await fetch(base + script[1]);
      assert.equal(resource.status, 200);
      assert.match(resource.headers.get('content-type'), /javascript/);
      assert.ok((await resource.text()).length > 100);
    }
    assert.equal((await fetch(base + '/api/admin/devices')).status, 404);
    results.push({ name, status: 'PASS' });
  } finally {
    server.closeAllConnections();
    await new Promise(done => server.close(done));
  }
}
const report = { status: 'PASS', version, results, scope: '静态产物及回退备份入口验证；未部署服务器、未切回业务目录' };
await writeFile('test/reports/stage-c-artifacts.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
