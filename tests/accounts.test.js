import './setup.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fakeApi, hmac, nowSec, RETURN_URL, startServer } from './helpers.js';

const zaloMod = await import('../src/services/zalo.service.js');
const sessionModel = await import('../src/models/session.model.js');
const messages = await import('../src/services/message.service.js');
const sse = await import('../src/services/sse.service.js');
const { getAccount } = zaloMod;

const msg = (id, text) => ({ type: 0, threadId: 'T', isSelf: false, data: { msgId: id, ts: String(Number(id) * 10), content: text } });

describe('mỗi tài khoản một phiên riêng', () => {
  it('đăng nhập / đăng xuất của A không ảnh hưởng B', async () => {
    const a = getAccount('ua');
    const b = getAccount('ub');
    await a.activate(fakeApi(1));
    assert.equal(a.isConnected(), true);
    assert.equal(b.isConnected(), false);

    await b.activate(fakeApi(1));
    a.logout();
    assert.equal(a.isConnected(), false);
    assert.equal(b.isConnected(), true);
    b.logout();
  });

  it('tin nhắn tách riêng theo tài khoản, đăng xuất chỉ xoá tin của tài khoản đó', () => {
    const a = getAccount('ua');
    const b = getAccount('ub');
    messages.recordLive(a, msg(1, 'của A'));
    messages.recordLive(b, msg(2, 'của B'));

    assert.deepEqual(messages.listMessages(a, 'T').map((m) => m.text), ['của A']);
    assert.deepEqual(messages.listMessages(b, 'T').map((m) => m.text), ['của B']);

    a.logout();
    assert.equal(messages.listMessages(a, 'T').length, 0);
    assert.equal(messages.listMessages(b, 'T').length, 1);
    b.logout();
  });

  it('SSE: tin của A không đẩy sang trình duyệt của B', () => {
    const framesA = [];
    const framesB = [];
    const mk = (frames) => ({ set() {}, flushHeaders() {}, write: (c) => frames.push(c), end() {}, on() {} });
    sse.subscribe('ua', { on() {} }, mk(framesA));
    sse.subscribe('ub', { on() {} }, mk(framesB));

    messages.recordLive(getAccount('ua'), msg(5, 'riêng A'));
    const count = (f) => f.filter((x) => x.startsWith('data:')).length;
    assert.equal(count(framesA), 1);
    assert.equal(count(framesB), 0);
    sse.closeAll();
    getAccount('ua').logout();
  });

  it('mỗi tài khoản một file phiên; keys() liệt kê để khôi phục khi khởi động', () => {
    sessionModel.save('ua', { cookie: 'a', imei: 'i', userAgent: 'u' });
    sessionModel.save('ub', { cookie: 'b', imei: 'i', userAgent: 'u' });
    assert.ok(fs.existsSync(path.join(process.env.DATA_DIR, 'sessions', 'ua.json')));
    assert.equal(sessionModel.load('ua').cookie, 'a');
    assert.equal(sessionModel.load('ub').cookie, 'b');
    assert.ok(['ua', 'ub'].every((k) => sessionModel.keys().includes(k)));
    sessionModel.remove('ua');
    assert.equal(sessionModel.exists('ua'), false);
    assert.equal(sessionModel.exists('ub'), true);
    sessionModel.remove('ub');
  });

  it('key không hợp lệ bị từ chối (chống path traversal)', () => {
    for (const bad of ['', '../x', 'a/b', 'a b', 'x'.repeat(65)]) {
      assert.throws(() => getAccount(bad), (e) => e.status === 422, bad);
      assert.throws(() => sessionModel.exists(bad), (e) => e.status === 422, bad);
    }
  });

  it('mã đăng nhập chỉ đổi được bởi đúng tài khoản đã đăng nhập', async () => {
    const a = getAccount('ua');
    const b = getAccount('ub');
    await a.activate(fakeApi(1));
    await b.activate(fakeApi(1));
    const code = new URL(a.login.buildRedirect(RETURN_URL, 'st')).searchParams.get('code');
    assert.throws(() => b.login.exchangeCode(code), (e) => e.message === 'invalid_code'); // mã của A không dùng được cho B
    assert.throws(() => a.login.exchangeCode(code), (e) => e.message === 'invalid_code'); // và đã bị huỷ
    a.logout();
    b.logout();
  });
});

describe('HTTP: chọn tài khoản qua X-Account-Key', () => {
  let srv;
  before(async () => (srv = await startServer()));
  after(() => srv.close());
  const H = (key) => ({ 'x-bridge-secret': 'test-secret', ...(key ? { 'x-account-key': key } : {}) });

  it('thiếu hoặc sai account key → 422', async () => {
    assert.equal((await fetch(`${srv.url}/status`, { headers: H() })).status, 422);
    assert.equal((await fetch(`${srv.url}/status`, { headers: H('../etc') })).status, 422);
  });

  it('trạng thái từng tài khoản độc lập', async () => {
    await getAccount('h1').activate(fakeApi(1));
    const s1 = await (await fetch(`${srv.url}/status`, { headers: H('h1') })).json();
    const s2 = await (await fetch(`${srv.url}/status`, { headers: H('h2') })).json();
    assert.equal(s1.data.connected, true);
    assert.equal(s2.data.connected, false);
    // h2 chưa đăng nhập nên gửi tin bị chặn, h1 thì qua được bước kiểm tra đăng nhập
    const send = (key) => fetch(`${srv.url}/send-message`, { method: 'POST', headers: { ...H(key), 'content-type': 'application/json' }, body: JSON.stringify({ threadId: 'x', text: 'hi' }) });
    assert.equal((await send('h2')).status, 503);
    getAccount('h1').logout();
  });

  it('/logout của một tài khoản không đăng xuất tài khoản khác', async () => {
    await getAccount('h3').activate(fakeApi(1));
    await getAccount('h4').activate(fakeApi(1));
    assert.equal((await fetch(`${srv.url}/logout`, { method: 'POST', headers: H('h3') })).status, 200);
    assert.equal(getAccount('h3').isConnected(), false);
    assert.equal(getAccount('h4').isConnected(), true);
    getAccount('h4').logout();
  });
});

void hmac;
void nowSec;
