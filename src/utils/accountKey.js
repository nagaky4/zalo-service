import { validation } from './errors.js';

/** Định danh tài khoản Zalo do Laravel đặt (vd user id). Chỉ ký tự an toàn vì được dùng làm tên file. */
const KEY_RE = /^[A-Za-z0-9_-]{1,64}$/;

export const isValidKey = (key) => typeof key === 'string' && KEY_RE.test(key);

export function assertKey(key) {
  if (!isValidKey(key)) throw validation('invalid account key');
  return key;
}
