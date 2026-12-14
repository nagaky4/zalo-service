import { Zalo } from 'zca-js';
import { config } from '../config/index.js';
import * as messageModel from '../models/message.model.js';
import * as sessionModel from '../models/session.model.js';
import { assertKey } from '../utils/accountKey.js';
import { AppError, notLoggedIn, StaleSessionError } from '../utils/errors.js';
import { imageMetadata } from '../utils/image.js';
import { Listener } from './listener.service.js';
import { LoginFlow } from './login.service.js';

// selfListen: nhận cả tin mình gửi từ điện thoại / Zalo web. Dùng chung được: mỗi lần login tạo một API riêng.
const zalo = new Zalo({ selfListen: true, imageMetadataGetter: imageMetadata });

/**
 * Một tài khoản Zalo đang được bridge giữ (định danh bởi `key` do Laravel đặt, vd user id).
 * Mỗi tài khoản có phiên đăng nhập, realtime listener, kho tin, luồng đăng nhập QR và file lưu riêng.
 */
export class ZaloAccount {
  constructor(key) {
    this.key = key;
    this.api = null;
    this.me = null; // { id, name, avatar }
    /**
     * Tăng mỗi lần đăng xuất. Các thao tác bất đồng bộ (đăng nhập QR, khôi phục phiên)
     * ghi lại epoch lúc bắt đầu và bị loại bỏ nếu epoch đã đổi khi chúng hoàn tất.
     */
    this.epoch = 0;
    this.listener = new Listener(this);
    this.login = new LoginFlow(this);
  }

  get store() {
    return messageModel.forAccount(this.key);
  }

  currentEpoch() {
    return this.epoch;
  }

  isConnected() {
    return this.api !== null;
  }

  isRealtimeAlive() {
    return this.api !== null && this.listener.isAlive();
  }

  getAccount() {
    return this.me;
  }

  /** Trả về API đang đăng nhập, hoặc ném 503 not_logged_in. */
  requireApi() {
    if (!this.api) throw notLoggedIn();
    return this.api;
  }

  /** Đăng nhập bằng QR; `onEvent` nhận các sự kiện của zca-js. */
  loginQR(onEvent) {
    return zalo.loginQR({}, onEvent);
  }

  /**
   * Kích hoạt một phiên đã đăng nhập: lấy thông tin tài khoản và bật realtime.
   * Ném StaleSessionError nếu trong lúc chờ đã có người đăng xuất.
   */
  async activate(newApi, expectedEpoch = this.epoch) {
    const { profile } = await newApi.fetchAccountInfo();
    if (expectedEpoch !== this.epoch) throw new StaleSessionError();

    this.api = newApi;
    this.me = {
      id: String(profile.userId),
      name: profile.displayName || profile.zaloName || '',
      avatar: profile.avatar || null,
    };
    this.listener.attach(this.api);
  }

  /** Khôi phục phiên từ file khi khởi động. */
  async restoreSession() {
    if (this.api || !sessionModel.exists(this.key)) return;
    const startEpoch = this.epoch;
    try {
      const restored = await zalo.login(sessionModel.load(this.key));
      // Trong lúc chờ có thể đã đăng nhập bằng QR hoặc đã đăng xuất
      if (this.api || startEpoch !== this.epoch) return;
      await this.activate(restored, startEpoch);
      console.log(`Đã khôi phục phiên Zalo [${this.key}]:`, this.me.name);
    } catch (e) {
      if (e instanceof StaleSessionError) return;
      console.error(`Khôi phục phiên [${this.key}] thất bại, cần quét QR lại:`, e.message);
    }
  }

  logout() {
    this.epoch++;
    this.listener.detach();
    this.api = null;
    this.me = null;
    sessionModel.remove(this.key);
    // Xoá tin nhắn của tài khoản này để tài khoản đăng nhập sau không thấy
    this.store.clear();
  }

  /** Dừng realtime khi tắt server (không xoá phiên). */
  shutdown() {
    this.listener.detach();
  }
}

const accounts = new Map();

/** Lấy (hoặc tạo) tài khoản theo key. Ném 422 nếu key không hợp lệ, 503 nếu quá số tài khoản tối đa. */
export function getAccount(key) {
  assertKey(key);
  let acct = accounts.get(key);
  if (!acct) {
    if (accounts.size >= config.storage.maxAccounts) throw new AppError(503, 'too_many_accounts');
    accounts.set(key, (acct = new ZaloAccount(key)));
  }
  return acct;
}

/** Khôi phục mọi phiên đã lưu trên máy này, lần lượt để không dồn tải lúc khởi động. */
export async function restoreAll() {
  for (const key of sessionModel.keys()) {
    await getAccount(key).restoreSession();
  }
}

/** Số tài khoản đang đăng nhập. */
export const connectedCount = () => [...accounts.values()].filter((a) => a.isConnected()).length;

export function shutdownAll() {
  for (const acct of accounts.values()) acct.shutdown();
}
