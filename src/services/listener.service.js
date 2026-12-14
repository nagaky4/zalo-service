import { ThreadType } from 'zca-js';
import { config } from '../config/index.js';
import * as messageService from './message.service.js';
import * as webhookService from './webhook.service.js';

/** Bọc handler để một payload lạ không làm sập process. */
const safe = (name, fn) => async (...args) => {
  try {
    await fn(...args);
  } catch (e) {
    console.error(`Xử lý "${name}" lỗi:`, e.message);
  }
};

/** Realtime (WebSocket zca-js) của MỘT tài khoản Zalo. */
export class Listener {
  constructor(account) {
    this.account = account;
    this.current = null;
    this.alive = false; // WebSocket Zalo đang kết nối
    this.reconnectTimer = null;
  }

  /** Realtime có đang nhận được tin không (khác với "đã đăng nhập"). */
  isAlive() {
    return this.alive;
  }

  detach() {
    clearTimeout(this.reconnectTimer);
    this.alive = false;
    if (!this.current) return;
    try {
      this.current.removeAllListeners();
      this.current.on('error', () => {}); // tránh 'error' không có handler làm sập process
      this.current.stop();
    } catch {}
    this.current = null;
  }

  /** Gắn các handler realtime và bắt đầu lắng nghe. */
  attach(api) {
    this.detach();
    const listener = api.listener;
    this.current = listener;
    const { account } = this;

    listener.on(
      'message',
      safe('message', async (message) => {
        messageService.recordLive(account, message);
        await webhookService.forward(account.key, message);
      }),
    );

    this.attachHistorySync(listener);

    listener.on('connected', () => {
      this.alive = true;
    });
    listener.on('disconnected', () => {
      this.alive = false; // zca-js phát sự kiện này ở mỗi lần đứt, rồi tự retry
    });
    listener.on('error', (e) => console.error(`Zalo listener [${account.key}] lỗi:`, e?.message || e));
    // 'closed' chỉ phát khi zca-js đã bỏ cuộc (hết lượt retry) → tự nối lại sau một lúc
    listener.on('closed', (code, reason) => {
      this.alive = false;
      console.warn(`Zalo listener [${account.key}] đóng hẳn:`, code, reason);
      this.scheduleReconnect(listener);
    });

    this.start(listener);
  }

  start(listener) {
    try {
      listener.start({ retryOnClose: true });
    } catch (e) {
      console.error(`Không start được listener [${this.account.key}]:`, e.message);
      this.scheduleReconnect(listener);
    }
  }

  scheduleReconnect(listener) {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => {
      if (this.current !== listener) return; // đã đăng xuất hoặc đổi tài khoản
      console.log(`Nối lại Zalo listener [${this.account.key}]...`);
      this.start(listener);
    }, config.listener.reconnectDelayMs);
    this.reconnectTimer.unref();
  }

  /**
   * Kéo lịch sử chat 1-1 và nhóm theo từng trang (mỗi loại có con trỏ riêng).
   * Chờ cipher_key để server trả lời giải mã được.
   */
  attachHistorySync(listener) {
    const { pages: maxPages, fallbackDelayMs } = config.history;
    const types = [ThreadType.User, ThreadType.Group];
    const progress = new Map(); // type -> { pages, lastCursor }
    let requested = false;

    const requestHistory = () => {
      if (requested) return;
      requested = true;
      for (const type of types) {
        progress.set(type, { pages: 0, lastCursor: null });
        listener.requestOldMessages(type);
      }
    };

    listener.on('connected', () => {
      requested = false;
      setTimeout(requestHistory, fallbackDelayMs).unref(); // dự phòng nếu cipher_key không phát
    });
    listener.on('cipher_key', requestHistory);

    listener.on(
      'old_messages',
      safe('old_messages', (messages, type) => {
        const state = progress.get(type);
        if (!state || !messages?.length) return;
        messageService.recordHistory(this.account, messages);

        // Trang kế tiếp: bắt đầu từ tin cũ nhất vừa nhận
        if (++state.pages < maxPages) {
          const oldest = messages.reduce((a, b) => (Number(a.data.ts) <= Number(b.data.ts) ? a : b));
          const cursor = String(oldest.data.msgId);
          if (cursor === state.lastCursor) return;
          state.lastCursor = cursor;
          listener.requestOldMessages(type, cursor);
        }
      }),
    );
  }
}
