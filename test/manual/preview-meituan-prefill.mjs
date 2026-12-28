// Local-only fixture server for the built PublicEntry page; never calls the live API.
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createPreviewServer } from '../../scripts/preview-admin.mjs';
import { meituanPrefillUrl } from '../../apps/admin/src/api/meituan-prefill-experiment.ts';

const staticServer = createPreviewServer(fileURLToPath(new URL('../../apps/admin/dist/', import.meta.url)));
const text = 'MT-网页实测：请按真实体验修改评价。\n特殊字符 & + # ? = % / 🍲 请勿发布。';
const platforms = [
  { platform: 'meituan', label: '美团', url: 'imeituan://www.meituan.com/mrn?mrn_biz=group&mrn_entry=review-edit-page&mrn_component=review-edit-page&shopId=1772363789' },
  { platform: 'dianping', label: '大众点评', url: 'dianping://picassobox?contenttype=1&refertype=0&referid=k1UqlGO6QTaq0r46&picassoid=ugc-addcontent-post%2Findex-bundle.js' },
];
const server = createServer((request, response) => {
  const pathname = new URL(request.url, 'http://localhost').pathname;
  let body;
  if (request.method === 'GET' && pathname === '/meituan-prefill-experiment') {
    const href = meituanPrefillUrl(platforms[0], text).replaceAll('&', '&amp;').replaceAll('"', '&quot;');
    response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    response.end(`<meta name="viewport" content="width=device-width,initial-scale=1"><title>独立文案实验</title><h1>独立文案实验</h1><p>此入口只带文案和总体评分，四个分项需手动选择。正式页面保留原五星流程。</p><a href="${href}">测试文案入口</a>`);
    return;
  }
  if (request.method === 'GET' && pathname === '/api/public/entries/meituan-test') {
    body = { storeName: '文案预填测试（请勿发布）', status: 'ready', platforms };
  } else if (request.method === 'POST' && pathname === '/api/public/entries/meituan-test/generations') {
    body = { id: 'local-fixture', status: 'succeeded', result: text, message: '' };
  } else if (request.method === 'GET' && pathname === '/fixture') {
    body = { text };
  } else if (pathname.startsWith('/api/')) {
    response.writeHead(404);
    response.end();
    return;
  } else {
    staticServer.emit('request', request, response);
    return;
  }
  response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(body));
});
server.listen(4178, '127.0.0.1', () => console.log('Local test page: http://127.0.0.1:4178/t/meituan-test'));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {
  server.close();
  server.closeAllConnections();
});
