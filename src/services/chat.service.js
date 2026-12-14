import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { upstream } from '../utils/errors.js';

/** Gửi tin nhắn text tới một hội thoại. Trả về id tin vừa gửi (hoặc null). */
export async function sendText(account, { threadId, text, type = 0 }) {
  const api = account.requireApi();
  let result;
  try {
    result = await api.sendMessage(String(text), String(threadId), Number(type));
  } catch (e) {
    throw upstream(e);
  }

  const msgId = result?.message?.msgId;
  return { id: msgId != null ? String(msgId) : null };
}

/**
 * Gửi một tệp (ảnh/video/tệp bất kỳ) kèm chú thích tuỳ chọn.
 * zca-js nhận đường dẫn tệp nên ghi buffer ra thư mục tạm riêng rồi xoá ngay sau khi gửi.
 */
export async function sendAttachment(account, { threadId, type = 0, filename, data, caption = '' }) {
  const api = account.requireApi();
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'zalo-up-'));
  const file = path.join(dir, filename);
  try {
    await fs.promises.writeFile(file, data, { mode: 0o600 });
    const result = await api.sendMessage({ msg: String(caption), attachments: [file] }, String(threadId), Number(type));
    const id = result?.attachment?.[0]?.msgId ?? result?.message?.msgId;
    return { id: id != null ? String(id) : null };
  } catch (e) {
    throw upstream(e);
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}
