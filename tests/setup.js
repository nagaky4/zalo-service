// Phải được import đầu tiên trong mỗi file test: config đọc env lúc import.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'zalo-bridge-test-'));

process.env.BRIDGE_SECRET ??= 'test-secret';
process.env.ALLOWED_RETURN ??= 'http://localhost:8000/messenger/zalo/callback';
process.env.DATA_DIR ??= dir;
process.env.LARAVEL_WEBHOOK_URL = '';

export const tmpDir = dir;
