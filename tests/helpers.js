import crypto from 'node:crypto';

export const SECRET = 'test-secret';
export const RETURN_URL = 'http://localhost:8000/messenger/zalo/callback';

export const hmac = (value) => crypto.createHmac('sha256', SECRET).update(value).digest('hex');
export const nowSec = () => Math.floor(Date.now() / 1000);
export const authHeaders = { 'x-bridge-secret': SECRET, 'x-account-key': 'u1', 'content-type': 'application/json' };

/** Chạy app Express thật trên cổng ngẫu nhiên. */
export async function startServer() {
  const { createApp } = await import('../src/app.js');
  const server = await new Promise((resolve) => {
    const s = createApp().listen(0, () => resolve(s));
  });
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

/** Một API Zalo giả đủ để zalo.service.activate() chạy. */
export const fakeApi = (delayMs = 0) => ({
  listener: { on() {}, removeAllListeners() {}, stop() {}, start() {}, requestOldMessages() {} },
  fetchAccountInfo: () =>
    new Promise((resolve) =>
      setTimeout(() => resolve({ profile: { userId: 1, displayName: 'Tester' } }), delayMs),
    ),
});

export const fakeRes = () => ({
  statusCode: 200,
  body: undefined,
  json(b) {
    this.body = b;
    return this;
  },
});
