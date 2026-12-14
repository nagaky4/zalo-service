import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index.js';
import { assertKey } from '../utils/accountKey.js';

const { messagesDir, maxMessagesPerThread, flushDelayMs, maxFlushWaitMs } = config.storage;

/**
 * Kho tin nhắn theo threadId của MỘT tài khoản Zalo, lưu file riêng để restart không mất.
 * Entry: { id, direction: 'in' | 'out', text, ts }
 */
class MessageStore {
  constructor(key) {
    this.file = path.join(messagesDir, `${assertKey(key)}.json`);
    this.tmpFile = `${this.file}.tmp`;
    this.store = new Map();
    this.saveTimer = null;
    this.firstDirtyAt = 0; // thời điểm có thay đổi đầu tiên chưa ghi
    this.saving = false;
    this.dirtyWhileSaving = false;
    this.generation = 0; // tăng khi clear() để lần ghi đang bay không "hồi sinh" dữ liệu đã xoá
    this.load();
  }

  load() {
    try {
      if (!fs.existsSync(this.file)) return;
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      for (const [threadId, list] of Object.entries(data)) {
        if (Array.isArray(list)) this.store.set(threadId, list.filter((m) => m && Number.isFinite(m.ts)));
      }
    } catch (e) {
      console.error(`Không đọc được ${path.basename(this.file)}:`, e.message);
    }
  }

  /** Thêm tin vào hội thoại. Trả về false nếu tin đã tồn tại (trùng id). */
  add(threadId, entry) {
    const list = this.store.get(threadId) || [];
    if (entry.id && list.some((m) => m.id === entry.id)) return false;

    list.push(entry);
    // Tin đến gần như luôn mới nhất, chỉ sắp xếp lại khi bị lệch thứ tự (vd: lịch sử)
    if (list.length > 1 && list[list.length - 2].ts > entry.ts) list.sort((a, b) => a.ts - b.ts);
    if (list.length > maxMessagesPerThread) list.splice(0, list.length - maxMessagesPerThread);

    this.store.set(threadId, list);
    this.flushSoon();
    return true;
  }

  /** Tin của một hội thoại (cũ → mới), chỉ lấy tin có ts > after. Trả về bản sao. */
  findByThread(threadId, after = 0) {
    return (this.store.get(threadId) || []).filter((m) => m.ts > after).map((m) => ({ ...m }));
  }

  /** Tin cuối của mỗi hội thoại. */
  lastMessages() {
    return [...this.store.entries()]
      .filter(([, list]) => list.length)
      .map(([threadId, list]) => ({ threadId, last: { ...list[list.length - 1] } }));
  }

  /** Xoá toàn bộ tin (kể cả file) — dùng khi đăng xuất. */
  clear() {
    this.generation++;
    clearTimeout(this.saveTimer);
    this.firstDirtyAt = 0;
    this.dirtyWhileSaving = false;
    this.store.clear();
    fs.rmSync(this.file, { force: true });
    fs.rmSync(this.tmpFile, { force: true });
  }

  /** Debounce, nhưng không trì hoãn quá maxFlushWaitMs dù tin đến liên tục. */
  flushSoon() {
    const now = Date.now();
    if (!this.firstDirtyAt) this.firstDirtyAt = now;
    clearTimeout(this.saveTimer);
    const wait = Math.min(flushDelayMs, Math.max(0, this.firstDirtyAt + maxFlushWaitMs - now));
    this.saveTimer = setTimeout(() => this.saveAsync(), wait);
  }

  /** Ghi không chặn event loop, mỗi lúc chỉ một lần ghi; nguyên tử (tmp + rename). */
  async saveAsync() {
    if (this.saving) {
      this.dirtyWhileSaving = true;
      return;
    }
    this.saving = true;
    this.firstDirtyAt = 0;
    const gen = this.generation;
    try {
      await fs.promises.mkdir(messagesDir, { recursive: true, mode: 0o700 });
      await fs.promises.writeFile(this.tmpFile, JSON.stringify(Object.fromEntries(this.store)), { mode: 0o600 });
      if (gen !== this.generation) return void (await fs.promises.rm(this.tmpFile, { force: true }));
      await fs.promises.rename(this.tmpFile, this.file);
    } catch (e) {
      console.error(`Không ghi được ${path.basename(this.file)}:`, e.message);
    } finally {
      this.saving = false;
      if (this.dirtyWhileSaving) {
        this.dirtyWhileSaving = false;
        this.flushSoon();
      }
    }
  }

  /** Ghi đồng bộ — chỉ dùng khi tắt server để chắc chắn dữ liệu xuống đĩa. */
  flush() {
    clearTimeout(this.saveTimer);
    this.firstDirtyAt = 0;
    try {
      fs.mkdirSync(messagesDir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(this.tmpFile, JSON.stringify(Object.fromEntries(this.store)), { mode: 0o600 });
      fs.renameSync(this.tmpFile, this.file);
    } catch (e) {
      console.error(`Không ghi được ${path.basename(this.file)}:`, e.message);
    }
  }
}

const stores = new Map();

/** Kho tin của một tài khoản (tạo và nạp từ file ở lần dùng đầu). */
export function forAccount(key) {
  let s = stores.get(key);
  if (!s) stores.set(key, (s = new MessageStore(key)));
  return s;
}

/** Ghi mọi kho đang mở xuống đĩa (khi tắt server). */
export function flushAll() {
  for (const s of stores.values()) s.flush();
}
