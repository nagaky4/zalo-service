import { rateLimit } from 'express-rate-limit';
import { config } from '../config/index.js';
import { safeEq } from '../utils/crypto.js';

/** Header bảo mật cơ bản. Referrer-Policy quan trọng vì URL /login chứa chữ ký. */
export function securityHeaders(req, res, next) {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
  });
  next();
}

/**
 * Chống dò secret/chữ ký: chỉ đếm các request bị từ chối (401/403) theo IP,
 * request hợp lệ không bị giới hạn.
 * Request mang X-Bridge-Secret đúng (Laravel) được bỏ qua hoàn toàn: Laravel và trình duyệt
 * thường chung IP, một trình duyệt lỗi liên tục (vd: link SSE hết hạn) không được khoá luôn Laravel.
 */
export const authFailureLimiter = rateLimit({
  windowMs: config.rateLimit.windowMs,
  limit: config.rateLimit.maxAuthFailures,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  skip: (req) => safeEq(String(req.get('x-bridge-secret') || ''), config.secret),
  requestWasSuccessful: (req, res) => res.statusCode !== 401 && res.statusCode !== 403,
  handler: (req, res) => res.status(429).json({ success: false, error: 'too_many_requests' }),
});
