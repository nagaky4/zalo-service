import './setup.js';
import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { hmac, nowSec, RETURN_URL, startServer } from './helpers.js';

const { safeEq } = await import('../src/utils/crypto.js');
const { isAllowedReturn } = await import('../src/utils/url.js');

describe('safeEq', () => {
  it('so khớp đúng/sai', () => {
    assert.equal(safeEq('abc', 'abc'), true);
    assert.equal(safeEq('abc', 'abd'), false);
    assert.equal(safeEq('abc', 'abcd'), false);
  });

  it('không ném lỗi với ký tự non-ASCII (cùng số ký tự, khác số byte)', () => {
    assert.equal(safeEq('tést', 'test'), false);
    assert.equal(safeEq('é', 'ab'), false);
  });
});

describe('isAllowedReturn', () => {
  it('chấp nhận URL dưới ALLOWED_RETURN', () => {
    assert.equal(isAllowedReturn(RETURN_URL), true);
    assert.equal(isAllowedReturn(`${RETURN_URL}?x=1`), true);
  });

  it('từ chối origin khác, kể cả khi bắt đầu giống prefix', () => {
    assert.equal(isAllowedReturn('http://localhost:8000.evil.com/messenger/zalo/callback'), false);
    assert.equal(isAllowedReturn('http://localhost:8000@evil.com/messenger/zalo/callback'), false);
    assert.equal(isAllowedReturn('http://localhost:8001/messenger/zalo/callback'), false);
    assert.equal(isAllowedReturn('http://localhost:8000/other'), false);
    assert.equal(isAllowedReturn('not a url'), false);
  });
});

describe('HTTP: xác thực', () => {
  let srv;
  before(async () => (srv = await startServer()));
  after(() => srv.close());

  const get = (path, headers) => fetch(srv.url + path, { headers });
  const secret = { 'x-bridge-secret': 'test-secret', 'x-account-key': 'u1' };

  it('API Laravel cần X-Bridge-Secret', async () => {
    assert.equal((await get('/status')).status, 401);
    assert.equal((await get('/status', { 'x-bridge-secret': 'sai' })).status, 401);
    assert.equal((await get('/status', { 'x-bridge-secret': 'tést' })).status, 401); // trước đây là 500
    assert.equal((await get('/status', secret)).status, 200);
  });

  it('header bảo mật được gắn, không lộ x-powered-by', async () => {
    const res = await get('/status');
    assert.equal(res.headers.get('x-powered-by'), null);
    assert.equal(res.headers.get('x-frame-options'), 'DENY');
    assert.equal(res.headers.get('referrer-policy'), 'no-referrer');
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  });

  describe('chữ ký /login/status', () => {
    const q = (extra, sig) =>
      `/login/status?${new URLSearchParams({ account: 'u1', state: 's1', return: RETURN_URL, ...extra, sig })}`;
    const payload = (exp, account = 'u1') => hmac(`${account}|s1|${RETURN_URL}|${exp}`);

    it('có exp hợp lệ', async () => {
      const exp = nowSec() + 60;
      const res = await get(q({ exp }, payload(exp)));
      assert.equal(res.status, 200);
      assert.equal((await res.json()).status, 'idle');
    });

    it('thiếu exp (kiểu cũ) bị từ chối', async () => {
      assert.equal((await get(q({}, hmac(`u1|s1|${RETURN_URL}`)))).status, 403);
    });

    it('exp đã hết hạn hoặc quá xa bị từ chối', async () => {
      const past = nowSec() - 5;
      const far = nowSec() + 10 * 3600;
      assert.equal((await get(q({ exp: past }, payload(past)))).status, 403);
      assert.equal((await get(q({ exp: far }, payload(far)))).status, 403);
    });

    it('chữ ký của tài khoản này không dùng được cho tài khoản khác', async () => {
      const exp = nowSec() + 60;
      const url = `/login/status?${new URLSearchParams({ account: 'u2', state: 's1', return: RETURN_URL, exp, sig: payload(exp, 'u1') })}`;
      assert.equal((await get(url)).status, 403);
    });

    it('account key không hợp lệ bị từ chối dù chữ ký đúng', async () => {
      const exp = nowSec() + 60;
      const bad = '../x';
      const url = `/login/status?${new URLSearchParams({ account: bad, state: 's1', return: RETURN_URL, exp, sig: hmac(`${bad}|s1|${RETURN_URL}|${exp}`) })}`;
      assert.equal((await get(url)).status, 403);
    });

    it('return URL ngoài danh sách bị từ chối dù chữ ký đúng', async () => {
      const evil = 'http://evil.com/messenger/zalo/callback';
      const exp = nowSec() + 60;
      const url = `/login/status?${new URLSearchParams({ account: 'u1', state: 's1', return: evil, exp, sig: hmac(`u1|s1|${evil}|${exp}`) })}`;
      assert.equal((await get(url)).status, 403);
    });
  });

  describe('chữ ký /events', () => {
    it('exp hợp lệ → mở luồng SSE', async () => {
      const exp = nowSec() + 60;
      const ctrl = new AbortController();
      const res = await fetch(`${srv.url}/events?account=u1&exp=${exp}&sig=${hmac(`events|u1|${exp}`)}`, { signal: ctrl.signal });
      assert.equal(res.status, 200);
      assert.match(res.headers.get('content-type'), /text\/event-stream/);
      assert.equal(res.headers.get('access-control-allow-origin'), 'http://localhost:8000');
      ctrl.abort();
    });

    it('sai chữ ký, hết hạn, exp quá xa → 403', async () => {
      const exp = nowSec() + 60;
      const past = nowSec() - 5;
      const far = nowSec() + 30 * 24 * 3600;
      assert.equal((await get(`/events?account=u1&exp=${exp}&sig=bad`)).status, 403);
      assert.equal((await get(`/events?account=u1&exp=${past}&sig=${hmac(`events|u1|${past}`)}`)).status, 403);
      assert.equal((await get(`/events?account=u1&exp=${far}&sig=${hmac(`events|u1|${far}`)}`)).status, 403);
      assert.equal((await get(`/events?account=u2&exp=${exp}&sig=${hmac(`events|u1|${exp}`)}`)).status, 403); // chữ ký của account khác
    });
  });
});
