import crypto from 'node:crypto';
import { config } from '../config/index.js';

export const sign = (value) =>
  crypto.createHmac('sha256', config.secret).update(value).digest('hex');

const digest = (value) => crypto.createHash('sha256').update(String(value)).digest();

/** So sánh hằng-thời-gian. Băm trước nên luôn cùng độ dài, kể cả khi có ký tự non-ASCII. */
export const safeEq = (a, b) => crypto.timingSafeEqual(digest(a), digest(b));

export const randomToken = (bytes = 24) => crypto.randomBytes(bytes).toString('hex');
