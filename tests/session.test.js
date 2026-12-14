import './setup.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fakeApi, fakeRes } from './helpers.js';

const zaloMod = await import('../src/services/zalo.service.js');
const zalo = zaloMod.getAccount('u1');
const sessionModel = await import('../src/models/session.model.js');
const { errorHandler } = await import('../src/middlewares/error.middleware.js');
const { AppError, StaleSessionError } = await import('../src/utils/errors.js');
const sse = await import('../src/services/sse.service.js');

describe('zalo.service: race giữa activate và logout', () => {
  it('logout trong lúc activate đang chờ → phiên cũ không sống lại', async () => {
    const pending = zalo.activate(fakeApi(80)).catch((e) => e);
    zalo.logout();
    assert.ok((await pending) instanceof StaleSessionError);
    assert.equal(zalo.isConnected(), false);
  });

  it('activate bình thường rồi logout', async () => {
    await zalo.activate(fakeApi(1));
    assert.equal(zalo.isConnected(), true);
    assert.deepEqual(zalo.getAccount(), { id: '1', name: 'Tester', avatar: null });
    zalo.logout();
    assert.equal(zalo.isConnected(), false);
    assert.equal(zalo.getAccount(), null);
  });

  it('requireApi ném 503 khi chưa đăng nhập', () => {
    assert.throws(() => zalo.requireApi(), (e) => e.status === 503 && e.message === 'not_logged_in');
  });
});

describe('login.service', () => {
  it('đổi mã sai/hết hạn → invalid_code; mã chỉ dùng được một lần', async () => {
    assert.throws(() => zalo.login.exchangeCode('khong-ton-tai'), (e) => e.status === 400);

    await zalo.activate(fakeApi(1));
    const url = new URL(zalo.login.buildRedirect('http://localhost:8000/messenger/zalo/callback', 'st'));
    assert.equal(url.searchParams.get('state'), 'st');
    const code = url.searchParams.get('code');
    assert.equal(zalo.login.exchangeCode(code).name, 'Tester');
    assert.throws(() => zalo.login.exchangeCode(code), (e) => e.message === 'invalid_code');
    zalo.logout();
  });

  it('getStatus báo done khi đã đăng nhập sẵn', async () => {
    zalo.login.reset();
    assert.equal(zalo.login.getStatus().status, 'idle');
    await zalo.activate(fakeApi(1));
    assert.equal(zalo.login.getStatus().status, 'done');
    zalo.logout();
    zalo.login.reset();
  });
});

describe('session.model', () => {
  it('lưu nguyên tử, quyền 0600, chỉ giữ các trường cần thiết', () => {
    sessionModel.save('u1', { cookie: 'c', imei: 'i', userAgent: 'u', extra: 'bỏ' });
    const file = path.join(process.env.DATA_DIR, 'sessions', 'u1.json');
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), { cookie: 'c', imei: 'i', userAgent: 'u' });
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
    assert.equal(fs.existsSync(`${file}.tmp`), false);
    sessionModel.remove('u1');
    assert.equal(sessionModel.exists('u1'), false);
  });
});

describe('errorHandler', () => {
  const run = (err) => {
    const res = fakeRes();
    res.status = (s) => ((res.statusCode = s), res);
    const orig = console.error;
    console.error = () => {};
    try {
      errorHandler(err, { method: 'GET', originalUrl: '/x' }, res, () => {});
    } finally {
      console.error = orig;
    }
    return res;
  };

  it('AppError giữ nguyên status và thông điệp', () => {
    const res = run(new AppError(422, 'sai'));
    assert.equal(res.statusCode, 422);
    assert.deepEqual(res.body, { success: false, error: 'sai' });
  });

  it('lỗi bất ngờ không lộ chi tiết nội bộ', () => {
    const res = run(new Error('ECONNREFUSED 10.0.0.5:5432'));
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { success: false, error: 'internal_error' });
  });
});

describe('sse.service', () => {
  it('từ chối khi quá số client tối đa', () => {
    const mk = () => ({ set() {}, flushHeaders() {}, write() {}, end() {}, on() {} });
    const max = Number(process.env.SSE_MAX_CLIENTS || 100);
    for (let i = 0; i < max; i++) sse.subscribe('u1', { on() {} }, mk());
    assert.throws(() => sse.subscribe('u1', { on() {} }, mk()), (e) => e.status === 503);
    sse.closeAll();
    sse.subscribe('u1', { on() {} }, mk()); // sau closeAll lại nhận được
    sse.closeAll();
  });

  it('ngắt client có bộ đệm quá lớn', () => {
    let destroyed = false;
    const slow = { set() {}, flushHeaders() {}, write() {}, end() {}, on() {}, writableLength: 10 * 1024 * 1024, destroy: () => (destroyed = true) };
    sse.subscribe('u1', { on() {} }, slow);
    sse.broadcast('u1', { x: 1 });
    assert.equal(destroyed, true);
    sse.closeAll();
  });
});
