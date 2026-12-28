import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { projectRoot } from '../../scripts/environment.mjs';

export async function qrApiCases(base, db, fixture, password, results) {
  const check = async (name, fn) => { await fn(); results.push({ name, status: 'PASS' }); };
  const api = async (method, path, body, token, expected = 200, extra = {}) => {
    const response = await fetch(base + '/api/' + path, { method, signal: AbortSignal.timeout(5000),
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...extra },
      body: body ? JSON.stringify(body) : undefined });
    assert.equal(response.status, expected, `${method} ${path} 应返回 ${expected}，实际 ${response.status}`);
    return response;
  };
  const login = async username => (await api('POST', 'admin/auth/login', { username, password })).json();
  const admin = await login('acceptance_admin');
  const manager = await login('manager_a'); const other = await login('manager_b'); const operator = await login('operator_a');
  const browser = { 'X-Client-Type': 'browser', Origin: base };
  await check('浏览器凭证使用 HttpOnly Strict Cookie，响应不含刷新凭证', async () => {
    const response = await api('POST', 'admin/auth/login', { username: 'manager_a', password }, undefined, 200, browser);
    const body = await response.json();
    assert.ok(body.accessToken && !body.refreshToken);
    const cookie = response.headers.get('set-cookie');
    assert.match(cookie, /HttpOnly/i); assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /Path=\/api\/admin\/auth/i);
    const old = cookie.split(';')[0];
    const refreshed = await api('POST', 'admin/auth/refresh', {}, undefined, 200, { ...browser, Cookie: old });
    assert.notEqual(refreshed.headers.get('set-cookie').split(';')[0], old);
    await api('POST', 'admin/auth/refresh', {}, undefined, 401, { ...browser, Cookie: old });
    await api('POST', 'admin/auth/refresh', {}, undefined, 401, { Cookie: old });
  });
  await check('浏览器登录和刷新拒绝不可信 Origin', async () => {
    await api('POST', 'admin/auth/login', { username: 'manager_a', password }, undefined, 403,
      { ...browser, Origin: 'https://untrusted.example' });
    await api('POST', 'admin/auth/refresh', {}, undefined, 403, { ...browser, Origin: 'https://untrusted.example' });
  });
  await check('建档写接口角色与商家隔离有效', async () => {
    await api('POST', 'admin/merchants', { name: '禁止创建', requestId: randomUUID() }, manager.accessToken, 403);
    await api('POST', 'admin/stores', { name: '禁止创建', requestId: randomUUID() }, operator.accessToken, 403);
    await api('POST', 'admin/stores', { name: '禁止跨商家', merchantId: fixture.b.id, requestId: randomUUID() }, manager.accessToken, 403);
  });
  await check('商家和门店创建重复请求不会重复建档', async () => {
    const input = { name: '接口验收商家', requestId: randomUUID() };
    const first = await (await api('POST', 'admin/merchants', input, admin.accessToken, 201)).json();
    const again = await (await api('POST', 'admin/merchants', input, admin.accessToken, 201)).json();
    assert.equal(first.id, again.id);
    await api('POST', 'admin/merchants', { ...input, name: '冲突名称' }, admin.accessToken, 409);
    const storeInput = { name: '接口验收门店', merchantId: first.id, requestId: randomUUID() };
    const store = await (await api('POST', 'admin/stores', storeInput, admin.accessToken, 201)).json();
    assert.equal((await (await api('POST', 'admin/stores', storeInput, admin.accessToken, 201)).json()).id, store.id);
  });
  let qr;
  await check('二维码创建有界校验和请求防重', async () => {
    const input = { name: '接口验收入口', storeId: fixture.a1.id, requestId: randomUUID() };
    qr = await (await api('POST', 'admin/devices', input, manager.accessToken, 201)).json();
    const again = await (await api('POST', 'admin/devices', input, manager.accessToken, 201)).json();
    assert.equal(again.id, qr.id); assert.equal(again.url, qr.url);
    await api('POST', 'admin/devices', { ...input, name: '冲突入口' }, manager.accessToken, 409);
    await api('POST', 'admin/devices', { ...input, requestId: randomUUID(), merchantId: fixture.b.id }, manager.accessToken, 400);
    await api('POST', 'admin/devices', { ...input, requestId: randomUUID(), name: '过长'.repeat(40) }, manager.accessToken, 400);
  });
  await check('二维码 PNG 受鉴权和数据范围保护', async () => {
    await api('GET', `admin/devices/${qr.id}/qrcode`, undefined, undefined, 401);
    await api('GET', `admin/devices/${qr.id}/qrcode`, undefined, other.accessToken, 403);
    const image = await api('GET', `admin/devices/${qr.id}/qrcode`, undefined, operator.accessToken);
    assert.match(image.headers.get('content-type'), /image\/png/);
    await writeFile(join(projectRoot, 'test/reports/qr-api-proof.png'), Buffer.from(await image.arrayBuffer()));
    await writeFile(join(projectRoot, 'test/reports/qr-api-proof.json'), JSON.stringify({ url: qr.url, id: qr.id }));
  });
  await check('门店二维码复用历史入口并防止并发重复生成', async () => {
    const token = (await login('manager_a')).accessToken;
    const route = storeId => `admin/devices/store/${storeId}`;
    const ensure = async storeId => (await api('POST', route(storeId), undefined, token, 201)).json();
    assert.equal((await ensure(fixture.a1.id)).id, qr.id);
    const [first, second] = await Promise.all([ensure(fixture.a2.id), ensure(fixture.a2.id)]);
    assert.equal(first.id, second.id);
    assert.equal(first.url, second.url);
    assert.equal(await db.device.count({ where: { storeId: fixture.a2.id, type: 'qr' } }), 1);
    const entry = await (await api('GET', `admin/devices/${first.id}`, undefined, token)).json();
    assert.equal(entry.url, first.url);
    assert.equal((await (await api('GET', 'admin/stores', undefined, token)).json()).items.find(store => store.id === fixture.a2.id).qrEntryId, first.id);
  });
  await check('跨门店及错误跨商家授权不能用于创建或停用二维码', async () => {
    for (const storeId of [fixture.a2.id, fixture.b1.id]) {
      await api('POST', 'admin/devices', { name: '禁止创建', storeId, requestId: randomUUID() }, operator.accessToken, 403);
    }
    await api('PATCH', `admin/devices/${qr.id}/status`, { status: 'disabled' }, other.accessToken, 403);
  });
  await check('公开信息仅含门店名、状态与平台入口，启停后链接不变', async () => {
    const code = new URL(qr.url).pathname.split('/').pop();
    const read = () => api('GET', `public/entries/${code}`);
    const entry = await (await read()).json();
    assert.deepEqual(Object.keys(entry).sort(), ['defaultPlatform', 'platforms', 'status', 'storeName']);
    assert.equal(entry.status, 'setup_required'); assert.equal(entry.defaultPlatform, null); assert.deepEqual(entry.platforms, []);
    const disabled = await (await api('PATCH', `admin/devices/${qr.id}/status`, { status: 'disabled' }, manager.accessToken)).json();
    assert.equal(disabled.url, qr.url);
    await api('GET', `public/entries/${code}`, undefined, undefined, 404);
    const enabled = await (await api('PATCH', `admin/devices/${qr.id}/status`, { status: 'active' }, manager.accessToken)).json();
    assert.equal(enabled.url, qr.url); await read();
  });
  await check('停用门店或商家不能通过旧二维码提供入口', async () => {
    const code = new URL(qr.url).pathname.split('/').pop();
    await db.store.update({ where: { id: fixture.a1.id }, data: { status: 'disabled' } });
    await api('GET', `public/entries/${code}`, undefined, undefined, 404);
    await db.store.update({ where: { id: fixture.a1.id }, data: { status: 'active' } });
    await db.merchant.update({ where: { id: fixture.a.id }, data: { status: 'disabled' } });
    await api('GET', `public/entries/${code}`, undefined, undefined, 404);
    await db.merchant.update({ where: { id: fixture.a.id }, data: { status: 'active' } });
  });
  await check('评价链接仅在平台审核通过后发布，旧申请和越权审核被拒绝', async () => {
    const reviewer = await login('acceptance_admin');
    const submitter = await login('manager_a');
    const outsideMerchant = await login('manager_b');
    const storeOperator = await login('operator_a');
    const path = `admin/stores/${fixture.a1.id}`;
    const update = (body, token = submitter.accessToken, status = 200) => api('PATCH', path, body, token, status);
    const approve = (id, token = reviewer.accessToken, status = 200) =>
      api('PATCH', path + '/review-links', { requestId: id, decision: 'approved' }, token, status);
    const code = new URL(qr.url).pathname.split('/').pop();
    const urls = async () => (await (await api('GET', `public/entries/${code}`)).json()).platforms.map(item => item.url);
    const oldUrl = 'http://example.org/first-approved';
    const newUrl = 'https://links.example.org/replacement';
    await update({ meituanReviewUrl: 'javascript:alert(1)' }, submitter.accessToken, 400);
    await update({ meituanReviewUrl: oldUrl }, outsideMerchant.accessToken, 403);
    await update({ meituanReviewUrl: oldUrl }, storeOperator.accessToken, 403);
    const staged = await (await update({ meituanReviewUrl: oldUrl, defaultPlatform: 'meituan' })).json();
    assert.equal(staged.meituanReviewUrl, null);
    assert.equal(staged.reviewLinkRequest.status, 'pending');
    await approve(staged.reviewLinkRequest.id, submitter.accessToken, 403);
    assert.deepEqual(await urls(), []);
    await approve(staged.reviewLinkRequest.id);
    const replaced = await (await update({ meituanReviewUrl: 'https://example.org/stale' })).json();
    const latest = await (await update({ meituanReviewUrl: newUrl })).json();
    await approve(replaced.reviewLinkRequest.id, reviewer.accessToken, 409);
    assert.deepEqual(await urls(), [oldUrl]);
    assert.equal((await db.store.findUniqueOrThrow({ where: { id: fixture.a1.id } })).meituanReviewUrl, oldUrl);
    await approve(latest.reviewLinkRequest.id);
    await approve(latest.reviewLinkRequest.id);
    assert.deepEqual(await urls(), [newUrl]);
    const direct = 'imeituan://www.meituan.com/mrn?mrn_biz=group&mrn_entry=review-edit-page&mrn_component=review-edit-page&shopId=123';
    await update({ meituanReviewUrl: direct + '&userId=123' }, submitter.accessToken, 400);
    await update({ dianpingReviewUrl: direct }, submitter.accessToken, 400);
    const editor = await (await update({ meituanReviewUrl: direct })).json();
    assert.deepEqual(await urls(), [newUrl]);
    await approve(editor.reviewLinkRequest.id);
    assert.deepEqual(await urls(), [direct]);
    const dianping = 'dianping://picassobox?contenttype=1&food=1&refertype=0&checkdraft=true&ismodal=true&referid=shop123&dotsource=200&picassoid=ugc-addcontent-post%2Findex-bundle.js&loadstrategy=1&present=true&isShowLoading=false&notitlebar=1&needLogin=true&isshowloading=true&divaminversion=1.1.1137&disabledroplet=true';
    await update({ dianpingReviewUrl: dianping + '&session_id=private' }, submitter.accessToken, 400);
    const pendingDianping = await (await update({ dianpingReviewUrl: dianping })).json();
    assert.deepEqual(await urls(), [direct]);
    await approve(pendingDianping.reviewLinkRequest.id);
    assert.deepEqual(await urls(), [direct, dianping]);
  });
  await check('公开入口执行限流，不能无限提交探测请求', async () => {
    const code = new URL(qr.url).pathname.split('/').pop();
    let limited = false;
    for (let index = 0; index < 65; index++) {
      const response = await fetch(`${base}/api/public/entries/${code}`, { signal: AbortSignal.timeout(3000) });
      if (response.status === 429) { limited = true; break; }
      assert.equal(response.status, 200);
    }
    assert.ok(limited);
  });
}
