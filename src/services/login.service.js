import { LoginQRCallbackEventType as QR } from 'zca-js';
import { config } from '../config/index.js';
import * as sessionModel from '../models/session.model.js';
import { randomToken } from '../utils/crypto.js';
import { invalidCode, StaleSessionError } from '../utils/errors.js';

const idle = () => ({ status: 'idle', qr: null, name: null, error: null });
const failed = (error) => ({ status: 'error', qr: null, name: null, error });

// Mã dùng một lần để Laravel đổi lấy thông tin tài khoản: code -> { key, expires }. Mã gắn với đúng tài khoản đã đăng nhập.
const pendingCodes = new Map();

/** Luồng đăng nhập QR của MỘT tài khoản: idle | waiting | scanned | done | error */
export class LoginFlow {
  constructor(account) {
    this.account = account;
    this.state = idle();
    // Mỗi lần quét QR có một id; reset() làm id cũ mất hiệu lực để lần chạy cũ không ghi đè state mới
    this.runId = 0;
  }

  isInProgress() {
    return this.state.status === 'waiting' || this.state.status === 'scanned';
  }

  reset() {
    this.runId++;
    this.state = idle();
  }

  start() {
    if (this.isInProgress()) return;

    const { account } = this;
    const id = ++this.runId;
    const epoch = account.currentEpoch();
    const isCurrent = () => id === this.runId;
    this.state = { status: 'waiting', qr: null, name: null, error: null };

    let abort = null;
    // Bỏ trang QR đó thì dừng vòng tự làm mới QR sau một lúc
    const timer = setTimeout(() => {
      if (!isCurrent() || !this.isInProgress()) return;
      this.state = failed('Hết thời gian chờ quét mã QR');
      this.runId++; // vô hiệu hoá lần chạy này
      abort?.();
    }, config.login.qrTimeoutMs);
    timer.unref();

    account
      .loginQR((event) => {
        abort = event.actions?.abort ?? abort;
        if (!isCurrent()) {
          event.actions?.abort?.(); // lần chạy cũ: dừng hẳn, không retry QR nữa
          return;
        }
        this.handleQrEvent(event);
      })
      .then(async (api) => {
        if (!isCurrent()) return;
        await account.activate(api, epoch);
        if (isCurrent()) this.state.status = 'done';
      })
      .catch((e) => {
        // Bị huỷ/lỗi thời, hoặc đã có thông báo cụ thể (vd: từ chối trên điện thoại) thì giữ nguyên
        if (!isCurrent() || e instanceof StaleSessionError || this.state.status === 'error') return;
        this.state = failed(e.message);
      })
      .finally(() => clearTimeout(timer));
  }

  handleQrEvent(event) {
    switch (event.type) {
      case QR.QRCodeGenerated:
        this.state.qr = event.data.image.startsWith('data:')
          ? event.data.image
          : `data:image/png;base64,${event.data.image}`;
        break;
      case QR.QRCodeExpired:
        event.actions.retry();
        break;
      case QR.QRCodeScanned:
        this.state.status = 'scanned';
        this.state.name = event.data.display_name;
        break;
      case QR.QRCodeDeclined:
        this.state = failed('Đã từ chối đăng nhập trên điện thoại');
        event.actions.abort();
        break;
      case QR.GotLoginInfo:
        try {
          sessionModel.save(this.account.key, event.data);
        } catch (e) {
          console.error(`Không ghi được phiên [${this.account.key}]:`, e.message);
        }
        break;
    }
  }

  /** Trạng thái hiện tại để trang đăng nhập poll. */
  getStatus() {
    if (this.account.isConnected() && !this.isInProgress()) this.state.status = 'done';
    const { status, qr, name, error } = this.state;
    return { status, qr, name, error };
  }

  /** Cấp URL redirect kèm mã dùng một lần sau khi đăng nhập xong. */
  buildRedirect(returnUrl, loginState) {
    purgeExpiredCodes();
    const code = randomToken();
    pendingCodes.set(code, { key: this.account.key, expires: Date.now() + config.login.codeTtlMs });

    const url = new URL(returnUrl);
    url.searchParams.set('state', loginState);
    url.searchParams.set('code', code);
    return url.toString();
  }

  /** Đổi mã một lần lấy thông tin tài khoản; mã bị huỷ dù hợp lệ hay không. Mã của tài khoản khác bị từ chối. */
  exchangeCode(code) {
    const entry = pendingCodes.get(code);
    pendingCodes.delete(code);

    const me = this.account.getAccount();
    if (!entry || entry.key !== this.account.key || entry.expires < Date.now() || !this.account.isConnected() || !me) {
      throw invalidCode();
    }
    return me;
  }
}

function purgeExpiredCodes() {
  const now = Date.now();
  for (const [code, { expires }] of pendingCodes) if (expires < now) pendingCodes.delete(code);
}
