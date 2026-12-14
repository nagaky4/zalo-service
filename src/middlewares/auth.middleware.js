import { config } from '../config/index.js';
import * as zaloService from '../services/zalo.service.js';
import { safeEq, sign } from '../utils/crypto.js';
import { notLoggedIn, unauthorized } from '../utils/errors.js';
import { isValidKey } from '../utils/accountKey.js';
import { isAllowedReturn } from '../utils/url.js';

const nowSec = () => Math.floor(Date.now() / 1000);

/** exp hợp lệ: số nguyên, chưa hết hạn và không xa hơn `maxTtlSec` kể từ bây giờ. */
const validExp = (exp, maxTtlSec) =>
  Number.isInteger(exp) && exp >= nowSec() && exp - nowSec() <= maxTtlSec;

/** API cho Laravel: yêu cầu header X-Bridge-Secret. */
export function requireSecret(req, res, next) {
  const given = String(req.get('x-bridge-secret') || '');
  next(safeEq(given, config.secret) ? undefined : unauthorized());
}

/**
 * API cho Laravel: chọn tài khoản Zalo qua header X-Account-Key (vd user id).
 * Mỗi tài khoản có phiên/tin nhắn/realtime riêng; thiếu hoặc sai key → 422.
 */
export function withAccount(req, res, next) {
  try {
    req.account = zaloService.getAccount(String(req.get('x-account-key') || ''));
    next();
  } catch (e) {
    next(e);
  }
}

/** Chặn request khi tài khoản này chưa đăng nhập Zalo. */
export function requireLoggedIn(req, res, next) {
  next(req.account.isConnected() ? undefined : notLoggedIn());
}

const forbidLogin = (res) => res.status(403).send('Liên kết đăng nhập không hợp lệ');

/**
 * Trang đăng nhập QR (trình duyệt mở trực tiếp): xác thực bằng chữ ký do Laravel cấp.
 * sig = HMAC(account|state|return|exp); link hết hạn sau exp (tối đa signatureMaxTtlSec).
 * Gắn tài khoản vào req.account và kết quả vào req.loginParams.
 */
export function verifyLoginSignature(req, res, next) {
  const { account = '', state = '', return: ret = '', sig = '', exp } = req.query;
  if (!isValidKey(String(account)) || !state || !isAllowedReturn(String(ret))) return forbidLogin(res);
  if (exp === undefined || !validExp(Number(exp), config.login.signatureMaxTtlSec)) return forbidLogin(res);

  if (!safeEq(String(sig), sign(`${account}|${state}|${ret}|${exp}`))) return forbidLogin(res);
  try {
    req.account = zaloService.getAccount(String(account));
  } catch (e) {
    return next(e);
  }
  req.loginParams = { state: String(state), returnUrl: String(ret) };
  next();
}

/** SSE: trình duyệt kết nối trực tiếp bằng URL ký ngắn hạn (account + exp + sig) do Laravel cấp; chỉ nhận tin của account đó. */
export function verifyEventsSignature(req, res, next) {
  const account = String(req.query.account || '');
  const exp = Number(req.query.exp || 0);
  const sig = String(req.query.sig || '');

  if (!isValidKey(account) || !validExp(exp, config.events.signatureMaxTtlSec) || !safeEq(sig, sign(`events|${account}|${exp}`))) {
    return res.status(403).end();
  }
  try {
    req.account = zaloService.getAccount(account);
  } catch (e) {
    return next(e);
  }
  next();
}
