import { config } from '../config/index.js';

/**
 * URL redirect sau đăng nhập có hợp lệ không: cùng origin với ALLOWED_RETURN và
 * path nằm dưới path đó. So sánh bằng URL đã parse nên "https://a.com.evil.com" không lọt.
 */
export function isAllowedReturn(value) {
  if (!config.returnPrefix) return false;
  try {
    const url = new URL(value);
    const allowed = new URL(config.returnPrefix);
    return url.origin === allowed.origin && url.pathname.startsWith(allowed.pathname);
  } catch {
    return false;
  }
}
