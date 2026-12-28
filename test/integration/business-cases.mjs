import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openDatabase, require } from './business-fixture.mjs';

export async function databaseCases(db, fixture, url, check) {
  await check('真实读写与独立连接持久化', async () => {
    const other = await openDatabase(url);
    try { assert.equal((await other.store.findUniqueOrThrow({ where: { id: fixture.a1.id } })).name, 'A1'); }
    finally { await other.$disconnect(); }
  });
  await check('唯一约束失败时事务整体回滚', async () => {
    const id = randomUUID();
    await assert.rejects(db.$transaction(async tx => {
      await tx.merchant.create({ data: { id, name: '应回滚' } });
      await tx.user.create({ data: { username: 'acceptance_admin', passwordHash: 'not-used', role: 'platform_admin' } });
    }));
    assert.equal(await db.merchant.findUnique({ where: { id } }), null);
  });
  await check('外键拒绝不存在的账号引用', async () => {
    await assert.rejects(db.userStoreScope.create({ data: { userId: 'missing-user', storeId: fixture.a1.id } }));
  });
  await check('初始化管理员防重且不提升同名商家账号权限', async () => {
    await assert.rejects(fixture.initializeAdministrator(db, 'manager_a', 'test-only-password-change'));
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: fixture.managerA.id } })).role, 'merchant_admin');
  });
}

export async function authenticationCases({ db, fixture: f, call, login, check, password, secret }) {
  let platform, manager, operator;
  await check('真实密码登录、用户信息脱敏与匿名访问拒绝', async () => {
    await call('GET', '/admin/auth/me', undefined, undefined, 401);
    platform = await login('acceptance_admin');
    manager = await login('manager_a');
    operator = await login('operator_a');
    const me = await call('GET', '/admin/auth/me', undefined, manager.accessToken);
    assert.equal(me.role, 'merchant_admin');
    assert.ok(!JSON.stringify(me).includes('passwordHash'));
  });
  await check('错误密码、未知或停用账号及 SQL 特殊输入被拒绝', async () => {
    for (const [username, pass] of [['manager_a', 'wrong'], ['not_exists', password], ['disabled_a', password], ["' OR 1=1 --", password]]) {
      await call('POST', '/admin/auth/login', { username, password: pass }, undefined, 401);
    }
    await call('POST', '/admin/auth/login', { username: 'manager_a', password: '测'.repeat(30) }, undefined, 400);
  });
  await check('角色权限、跨商家与门店范围在真实接口生效', async () => {
    await call('GET', '/admin/merchants', undefined, manager.accessToken, 403);
    const merchants = await call('GET', '/admin/merchants', undefined, platform.accessToken);
    assert.equal(merchants.total, 2);
    const stores = await call('GET', '/admin/stores', undefined, manager.accessToken);
    assert.equal(stores.total, 2);
    assert.ok(stores.items.every(store => store.merchantId === f.a.id));
    const scoped = await call('GET', '/admin/stores', undefined, operator.accessToken);
    assert.deepEqual(scoped.items.map(store => store.id), [f.a1.id]);
    for (const token of [manager.accessToken, operator.accessToken]) {
      await call('GET', `/admin/stores/${f.b1.id}`, undefined, token, 403);
    }
    await call('GET', `/admin/stores/${f.a2.id}`, undefined, operator.accessToken, 403);
  });
  await check('分页有界，客户端不能注入商家范围或额外字段', async () => {
    const page = await call('GET', '/admin/stores?page=1&pageSize=1', undefined, manager.accessToken);
    assert.equal(page.items.length, 1);
    assert.equal(page.total, 2);
    for (const query of ['pageSize=101', 'page=0', `merchantId=${f.b.id}`]) {
      await call('GET', '/admin/stores?' + query, undefined, manager.accessToken, 400);
    }
  });
  await check('门店授权变更立即生效，错误跨商家授权仍被隔离', async () => {
    await db.userStoreScope.create({ data: { userId: f.operator.id, storeId: f.a2.id } });
    await call('GET', `/admin/stores/${f.a2.id}`, undefined, operator.accessToken);
    await db.userStoreScope.delete({ where: { userId_storeId: { userId: f.operator.id, storeId: f.a1.id } } });
    await call('GET', `/admin/stores/${f.a1.id}`, undefined, operator.accessToken, 403);
    await call('GET', `/admin/stores/${f.b1.id}`, undefined, operator.accessToken, 403);
  });
  await check('JWT 篡改、过期、错误用途和伪造角色均不能越权', async () => {
    const jwt = require('jsonwebtoken');
    const decoded = jwt.decode(manager.accessToken);
    const { exp, iat, iss, aud, ...payload } = decoded;
    const sign = (changes, options = {}) => jwt.sign({ ...payload, ...changes }, secret, {
      algorithm: 'HS256', expiresIn: 300, issuer: 'auto-praise', audience: 'admin', ...options,
    });
    const invalid = [manager.accessToken.slice(0, -20) + 'invalid', manager.refreshToken,
      sign({}, { expiresIn: -1 }), sign({ type: 'refresh' }), sign({}, { audience: 'public' }), sign({}, { algorithm: 'HS384' })];
    for (const token of invalid) await call('GET', '/admin/auth/me', undefined, token, 401);
    await call('GET', '/admin/merchants', undefined, sign({ role: 'platform_admin' }), 403);
  });
  await check('刷新凭证原子轮换，并发重复刷新只有一个成功', async () => {
    const token = platform.refreshToken;
    const outcomes = await Promise.all([200, 401].map(() => call('POST', '/admin/auth/refresh', { refreshToken: token }, undefined, null)));
    assert.deepEqual(outcomes.map(item => item.status).sort(), [200, 401]);
    platform = outcomes.find(item => item.status === 200).body;
    await call('POST', '/admin/auth/refresh', { refreshToken: token }, undefined, 401);
    await call('GET', '/admin/auth/me', undefined, platform.accessToken);
  });
  await check('退出后 access 与 refresh 同时失效', async () => {
    await call('POST', '/admin/auth/logout', undefined, platform.accessToken);
    await call('GET', '/admin/auth/me', undefined, platform.accessToken, 401);
    await call('POST', '/admin/auth/refresh', { refreshToken: platform.refreshToken }, undefined, 401);
  });
  await check('账号停用后立即拒绝，重新启用也不复活旧会话', async () => {
    const auth = await login('manager_b');
    await db.user.update({ where: { id: f.managerB.id }, data: { status: 'disabled' } });
    await call('GET', '/admin/auth/me', undefined, auth.accessToken, 401);
    await db.user.update({ where: { id: f.managerB.id }, data: { status: 'active' } });
    await call('POST', '/admin/auth/refresh', { refreshToken: auth.refreshToken }, undefined, 401);
  });
  await check('商家停用后立即拒绝，重新启用也不复活旧会话', async () => {
    await db.merchant.update({ where: { id: f.a.id }, data: { status: 'disabled' } });
    await call('GET', '/admin/auth/me', undefined, manager.accessToken, 401);
    await db.merchant.update({ where: { id: f.a.id }, data: { status: 'active' } });
    await call('POST', '/admin/auth/refresh', { refreshToken: manager.refreshToken }, undefined, 401);
  });
  await check('密码修改与会话到期均阻止旧凭证继续使用', async () => {
    const auth = await login('manager_b');
    await db.user.update({ where: { id: f.managerB.id }, data: { passwordHash: await require('bcrypt').hash(password + '-new', 12) } });
    await call('GET', '/admin/auth/me', undefined, auth.accessToken, 401);
    const expiring = await login('acceptance_admin');
    const id = require('jsonwebtoken').decode(expiring.accessToken).sid;
    await db.authSession.update({ where: { id }, data: { expiresAt: new Date(0) } });
    await call('POST', '/admin/auth/refresh', { refreshToken: expiring.refreshToken }, undefined, 401);
    await call('GET', '/admin/auth/me', undefined, expiring.accessToken, 401);
  });
  await check('登录审计已持久化，数据库只保存刷新凭证摘要', async () => {
    assert.ok(await db.auditLog.count({ where: { action: 'auth.login' } }) > 0);
    const sessions = await db.authSession.findMany({ take: 100 });
    assert.ok(sessions.length > 0 && sessions.every(session => /^[a-f0-9]{64}$/.test(session.tokenHash)));
  });
  await check('登录真实接口在账号尝试次数超限后返回 429', async () => {
    for (let index = 0; index < 10; index++) {
      await call('POST', '/admin/auth/login', { username: 'rate_limit_account', password }, undefined, 401);
    }
    await call('POST', '/admin/auth/login', { username: 'rate_limit_account', password }, undefined, 429);
  });
}
