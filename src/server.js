import { createApp } from './app.js';
import { assertConfig, config } from './config/index.js';
import * as messageModel from './models/message.model.js';
import * as sse from './services/sse.service.js';
import * as zaloService from './services/zalo.service.js';

const SHUTDOWN_TIMEOUT_MS = 5000;

try {
  assertConfig();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}

sse.startHeartbeat();

const server = createApp().listen(config.port, (err) => {
  if (err) {
    console.error(`Không mở được cổng ${config.port}:`, err.message);
    process.exit(1);
  }
  console.log(`Zalo Bridge chạy tại cổng ${config.port}`);
  zaloService.restoreAll();
});

let shuttingDown = false;

/** Dừng nhận kết nối mới, đóng SSE và realtime, ghi nốt tin đang chờ lưu rồi thoát. */
function shutdown(reason, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`Đang tắt (${reason})...`);

  setTimeout(() => process.exit(exitCode), SHUTDOWN_TIMEOUT_MS).unref(); // chốt chặn cuối
  try {
    zaloService.shutdownAll();
    sse.closeAll();
    messageModel.flushAll();
  } finally {
    server.close(() => process.exit(exitCode));
    server.closeIdleConnections();
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  console.error('unhandledRejection:', reason);
});
process.on('uncaughtException', (err) => {
  console.error('uncaughtException:', err);
  shutdown('uncaughtException', 1);
});
