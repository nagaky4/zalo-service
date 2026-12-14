process.env.RATE_LIMIT_AUTH_FAILURES = '3';
import './setup.js';
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { startServer } from './helpers.js';

it('chặn 429 sau nhiều lần xác thực thất bại, request hợp lệ không bị đếm', async () => {
  const srv = await startServer();
  try {
    const ok = { 'x-bridge-secret': 'test-secret', 'x-account-key': 'u1' };
    for (let i = 0; i < 10; i++) assert.equal((await fetch(`${srv.url}/status`, { headers: ok })).status, 200);

    for (let i = 0; i < 3; i++) assert.equal((await fetch(`${srv.url}/status`)).status, 401);
    const blocked = await fetch(`${srv.url}/status`);
    assert.equal(blocked.status, 429);
    assert.deepEqual(await blocked.json(), { success: false, error: 'too_many_requests' });
    // Dù IP đang bị chặn, request mang secret đúng vẫn qua
    assert.equal((await fetch(`${srv.url}/status`, { headers: ok })).status, 200);
  } finally {
    await srv.close();
  }
});
