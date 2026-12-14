import { tmpDir } from './setup.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { authHeaders, fakeRes, startServer } from './helpers.js';

const modelMod = await import('../src/models/message.model.js');
const zaloMod = await import('../src/services/zalo.service.js');
const A = zaloMod.getAccount('u1');
const model = modelMod.forAccount('u1');
const messages = await import('../src/services/message.service.js');
const sse = await import('../src/services/sse.service.js');
const { send } = await import('../src/controllers/message.controller.js');

const live = (id, ts, extra = {}) => ({
  type: 0,
  threadId: 'T1',
  isSelf: false,
  data: { msgId: id, ts: String(ts), content: `m${id}` },
  ...extra,
});

describe('message.service', () => {
  it('lưu tin 1-1 và nhóm (kèm người gửi), bỏ tin trùng, phát SSE mỗi tin một lần', () => {
    const frames = [];
    const res = { set() {}, flushHeaders() {}, write: (c) => frames.push(c), end() {}, on() {} };
    sse.subscribe('u1', { on() {} }, res);

    messages.recordLive(A, live(1, 100));
    messages.recordLive(A, live(1, 100)); // trùng
    messages.recordLive(A, { type: 1, threadId: 'G1', isSelf: false, data: { msgId: 2, ts: '200', content: 'hi nhóm', dName: 'An' } });
    messages.recordLive(A, { type: 2, threadId: 'X', isSelf: false, data: { msgId: 3, ts: '300', content: 'loại khác' } });

    const data = frames.filter((f) => f.startsWith('data:')).map((f) => JSON.parse(f.slice(5)));
    assert.equal(data.length, 2);
    assert.equal(data[1].type, 1);
    assert.deepEqual(messages.listMessages(A, 'T1').map((m) => m.id), ['1']);
    assert.deepEqual(messages.listMessages(A, 'G1'), [
      { id: '2', direction: 'in', text: 'hi nhóm', ts: 200, group: true, sender: 'An' },
    ]);
    assert.equal(messages.listMessages(A, 'X').length, 0);
    sse.closeAll();
  });

  it('lịch sử được chèn đúng thứ tự và không phát SSE', () => {
    const frames = [];
    sse.subscribe('u1', { on() {} }, { set() {}, flushHeaders() {}, write: (c) => frames.push(c), end() {}, on() {} });
    messages.recordHistory(A, [
      { type: 0, threadId: 'T1', isSelf: true, data: { msgId: 0, ts: '50', content: 'cũ' } },
      { type: 0, threadId: 'T1', data: { msgId: 9, ts: 0, content: 'không ts' } }, // bị bỏ
    ]);
    assert.deepEqual(messages.listMessages(A, 'T1').map((m) => m.id), ['0', '1']);
    assert.equal(frames.filter((f) => f.startsWith('data:')).length, 0);
    sse.closeAll();
  });

  it('?after lọc theo ts và trả bản sao (sửa không ảnh hưởng kho)', () => {
    const list = messages.listMessages(A, 'T1', 50);
    assert.deepEqual(list.map((m) => m.id), ['1']);
    list[0].text = 'bị sửa';
    assert.equal(messages.listMessages(A, 'T1', 50)[0].text, 'm1');
  });

  it('listThreads trả tin cuối', () => {
    assert.deepEqual(messages.listThreads(A), [
      { threadId: 'T1', text: 'm1', ts: 100, direction: 'in', kind: null, name: null, type: 0 },
      { threadId: 'G1', text: 'hi nhóm', ts: 200, direction: 'in', kind: null, name: null, type: 1 },
    ]);
  });

  it('chỉ giữ tối đa 500 tin mỗi hội thoại', () => {
    for (let i = 0; i < 600; i++) model.add('BIG', { id: `b${i}`, direction: 'in', text: '', ts: i + 1 });
    const list = model.findByThread('BIG');
    assert.equal(list.length, 500);
    assert.equal(list[0].id, 'b100');
  });
});

describe('message.model: lưu file', () => {
  it('flush() ghi ra file và load() đọc lại', () => {
    model.flush();
    const saved = JSON.parse(fs.readFileSync(model.file, 'utf8'));
    assert.ok(saved.T1.length >= 2);
    assert.equal(fs.statSync(model.file).mode & 0o777, 0o600);
  });

  it('ghi bất đồng bộ tự chạy sau debounce', async () => {
    fs.rmSync(model.file, { force: true });
    model.add('ASYNC', { id: 'a1', direction: 'in', text: 'x', ts: 1 });
    await new Promise((r) => setTimeout(r, 900));
    assert.ok(JSON.parse(fs.readFileSync(model.file, 'utf8')).ASYNC);
  });

  it('clear() không bị lần ghi đang chờ hồi sinh dữ liệu', async () => {
    model.add('GONE', { id: 'g1', direction: 'in', text: 'x', ts: 1 });
    model.clear();
    await new Promise((r) => setTimeout(r, 900));
    assert.equal(fs.existsSync(model.file), false);
    assert.deepEqual(model.lastMessages(), []);
  });
});

describe('controller.send: kiểm tra đầu vào', () => {
  const run = (body) => send({ body }, fakeRes());
  const rejects = (body, re) => assert.rejects(run(body), (e) => e.status === 422 && re.test(e.message));

  it('từ chối đầu vào sai với 422', async () => {
    await rejects({}, /required/);
    await rejects({ threadId: 'a' }, /required/);
    await rejects({ threadId: { x: 1 }, text: 'hi' }, /threadId/);
    await rejects({ threadId: 'a', text: 123 }, /text must be a string/);
    await rejects({ threadId: 'a', text: 'x'.repeat(2001) }, /at most 2000/);
    await rejects({ threadId: 'a', text: 'hi', type: 7 }, /type/);
  });
});

describe('HTTP', () => {
  it('đầu vào hợp lệ nhưng chưa đăng nhập → 503; body quá lớn → 413; lỗi JSON → 400', async () => {
    const srv = await startServer();
    try {
      const post = (body) =>
        fetch(`${srv.url}/send-message`, { method: 'POST', headers: authHeaders, body });
      assert.equal((await post(JSON.stringify({ threadId: 'a', text: 'hi' }))).status, 503);
      assert.equal((await post(JSON.stringify({ text: 'x'.repeat(20_000), threadId: 'a' }))).status, 413);
      const bad = await post('{bad');
      assert.equal(bad.status, 400);
      assert.equal((await bad.json()).success, false);
    } finally {
      await srv.close();
    }
  });
});

void tmpDir;

describe('media', () => {
  it('nhận diện ảnh, tệp, video, giọng nói, link và đặt nhãn xem trước', () => {
    const photo = messages.mediaOf({ msgType: 'chat.photo', content: { title: 'cap', href: 'https://x/a.jpg', thumb: 'https://x/t.jpg', params: '{"width":10,"height":20}' } });
    assert.equal(photo.caption, 'cap');
    assert.deepEqual([photo.media.kind, photo.media.width, photo.media.height], ['image', 10, 20]);

    const file = messages.mediaOf({ msgType: 'share.file', content: { title: 'a.pdf', href: 'https://x/a.pdf', params: '{"fileSize":"2048"}' } });
    assert.deepEqual([file.media.kind, file.media.name, file.media.size], ['file', 'a.pdf', 2048]);

    assert.equal(messages.mediaOf({ msgType: 'chat.video.msg', content: { href: 'https://x/v.mp4', params: '{"duration":5000}' } }).media.duration, 5000);
    assert.equal(messages.mediaOf({ msgType: 'chat.voice', content: { href: 'https://x/v.aac' } }).media.kind, 'voice');
    assert.equal(messages.mediaOf({ msgType: 'webchat', content: 'hi' }), null);
    // URL không phải http(s) bị loại
    assert.equal(messages.mediaOf({ msgType: 'chat.photo', content: { href: 'javascript:alert(1)' } }).media.url, null);

  });

  it('tin ảnh được lưu kèm media, text là chú thích', () => {
    messages.recordLive(A, { type: 0, threadId: 'M1', isSelf: false, data: { msgId: 50, ts: '500', msgType: 'chat.photo', content: { href: 'https://x/a.jpg' } } });
    const [m] = messages.listMessages(A, 'M1');
    assert.equal(m.text, '');
    assert.equal(m.media.kind, 'image');
    const thread = messages.listThreads(A).find((t) => t.threadId === 'M1');
    assert.deepEqual([thread.text, thread.kind], ['', 'image']);
  });
});

describe('send-attachment', () => {
  it('safeFilename chặn đường dẫn và tên không có đuôi', async () => {
    const { safeFilename } = await import('../src/controllers/message.controller.js');
    assert.equal(safeFilename(encodeURIComponent('../../etc/pass wd.txt')), 'pass wd.txt');
    assert.throws(() => safeFilename('noext'), /filename/);
    assert.throws(() => safeFilename('.hidden'), /filename/);
  });

  it('chưa đăng nhập → 503', async () => {
    const srv = await startServer();
    try {
      const res = await fetch(`${srv.url}/send-attachment?threadId=a`, {
        method: 'POST',
        headers: { 'x-bridge-secret': authHeaders['x-bridge-secret'], 'x-account-key': 'u1', 'x-filename': 'a.txt', 'content-type': 'application/octet-stream' },
        body: 'hello',
      });
      assert.equal(res.status, 503);
    } finally {
      await srv.close();
    }
  });
});
