import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Dữ liệu mặc định nằm ở <project>/data (đổi bằng DATA_DIR)
const dataDir = path.resolve(process.env.DATA_DIR || fileURLToPath(new URL('../../data', import.meta.url)));

const returnPrefix = process.env.ALLOWED_RETURN || ''; // vd http://localhost:8000/messenger/zalo/callback

// Chỉ chấp nhận http(s); "localhost:8000" sẽ bị parse thành scheme "localhost:" nên phải loại
const originOf = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : '';
  } catch {
    return '';
  }
};

// 'true' | 'false' | số hop | danh sách IP/subnet (xem Express "trust proxy")
function parseTrustProxy(value) {
  if (value === '' || value === undefined) return false;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return /^\d+$/.test(value) ? Number(value) : value;
}

export const config = Object.freeze({
  port: Number(process.env.PORT || 3000),

  // Dùng chung với Laravel (ZALO_SERVICE_SECRET)
  secret: process.env.BRIDGE_SECRET || '',

  // Đặt khi chạy sau reverse proxy để rate limit nhận đúng IP client
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),

  // URL callback được phép redirect về sau khi đăng nhập QR + origin để mở CORS cho SSE
  returnPrefix,
  returnOrigin: originOf(returnPrefix),

  // Tuỳ chọn: chuyển tiếp tin đến sang Laravel
  webhook: Object.freeze({
    url: process.env.LARAVEL_WEBHOOK_URL || '',
    timeoutMs: 5000,
  }),

  storage: Object.freeze({
    // Dữ liệu theo từng máy, mỗi tài khoản Zalo (account key) một file riêng: nằm ngoài git/image.
    dataDir,
    sessionsDir: path.join(dataDir, 'sessions'),
    messagesDir: path.join(dataDir, 'messages'),
    maxAccounts: Number(process.env.MAX_ACCOUNTS || 500),
    maxMessagesPerThread: 500,
    flushDelayMs: 500,
    maxFlushWaitMs: 5000, // tải liên tục cũng không trì hoãn việc ghi quá mức này
  }),

  login: Object.freeze({
    codeTtlMs: 2 * 60_000,
    qrTimeoutMs: 5 * 60_000, // bỏ trang QR đó thì dừng vòng làm mới QR
    signatureMaxTtlSec: 60 * 60,
  }),

  events: Object.freeze({
    signatureMaxTtlSec: Number(process.env.EVENTS_MAX_TTL_SEC || 24 * 60 * 60),
  }),

  sse: Object.freeze({
    heartbeatMs: 25_000,
    retryMs: 3000,
    maxClients: Number(process.env.SSE_MAX_CLIENTS || 100),
    maxBufferedBytes: 1024 * 1024, // client chậm quá mức này sẽ bị ngắt
  }),

  limits: Object.freeze({
    jsonBody: '16kb',
    maxTextLength: 2000,
    maxUploadBytes: 25 * 1024 * 1024, // giới hạn tệp của Zalo
  }),

  // Chỉ đếm request xác thực thất bại (401/403) theo IP
  rateLimit: Object.freeze({
    windowMs: 15 * 60_000,
    maxAuthFailures: Number(process.env.RATE_LIMIT_AUTH_FAILURES || 30),
  }),

  // Khi WebSocket Zalo đóng hẳn (hết lượt retry của zca-js), thử nối lại sau khoảng này
  listener: Object.freeze({
    reconnectDelayMs: 30_000,
  }),

  history: Object.freeze({
    pages: Number(process.env.HISTORY_PAGES || 10),
    fallbackDelayMs: 3000,
  }),
});

/** Gọi một lần khi khởi động: dừng sớm nếu cấu hình thiếu hoặc sai. */
export function assertConfig() {
  if (!config.secret) throw new Error('Thiếu BRIDGE_SECRET');
  if (!Number.isInteger(config.port) || config.port < 0) throw new Error('PORT không hợp lệ');
  if (config.returnPrefix && !config.returnOrigin) {
    throw new Error('ALLOWED_RETURN phải là URL đầy đủ, vd http://localhost:8000/messenger/zalo/callback');
  }
  if (config.webhook.url && !originOf(config.webhook.url)) {
    throw new Error('LARAVEL_WEBHOOK_URL không phải URL hợp lệ');
  }
}
