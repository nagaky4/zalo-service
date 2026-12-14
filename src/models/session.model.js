import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config/index.js';
import { assertKey, isValidKey } from '../utils/accountKey.js';

const { sessionsDir } = config.storage;
const fileOf = (key) => path.join(sessionsDir, `${assertKey(key)}.json`);

/** Credentials đăng nhập Zalo của một tài khoản: { cookie, imei, userAgent } */
export const exists = (key) => fs.existsSync(fileOf(key));

export const load = (key) => JSON.parse(fs.readFileSync(fileOf(key), 'utf8'));

/** Ghi nguyên tử (file tạm + rename) để crash giữa chừng không làm hỏng session. */
export function save(key, { cookie, imei, userAgent }) {
  const file = fileOf(key);
  fs.mkdirSync(sessionsDir, { recursive: true, mode: 0o700 });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ cookie, imei, userAgent }), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export const remove = (key) => fs.rmSync(fileOf(key), { force: true });

/** Các account key đã có phiên lưu trên máy này (để khôi phục khi khởi động). */
export function keys() {
  try {
    return fs
      .readdirSync(sessionsDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -5))
      .filter(isValidKey);
  } catch {
    return [];
  }
}
