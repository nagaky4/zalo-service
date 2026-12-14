import { config } from '../config/index.js';
import { AppError } from '../utils/errors.js';

const { maxClients, maxBufferedBytes, retryMs, heartbeatMs } = config.sse;
// Mỗi tài khoản có tập kết nối riêng: tin của người này không bao giờ đẩy sang trình duyệt của người khác
const clients = new Map(); // accountKey -> Set<res>
let total = 0;

function drop(key, res) {
  const set = clients.get(key);
  if (set?.delete(res)) total--;
  if (set && set.size === 0) clients.delete(key);
}

function write(key, res, chunk) {
  // Client quá chậm: bộ đệm phình mãi, ngắt để không ngốn bộ nhớ
  if (res.writableLength > maxBufferedBytes) {
    drop(key, res);
    res.destroy();
    return;
  }
  try {
    res.write(chunk);
  } catch {
    drop(key, res);
  }
}

/** Mở một kết nối SSE cho tài khoản `key` và đăng ký nhận broadcast của tài khoản đó. */
export function subscribe(key, req, res) {
  if (total >= maxClients) throw new AppError(503, 'too_many_connections');

  res.set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  res.write(`retry: ${retryMs}\n\n`);

  if (!clients.has(key)) clients.set(key, new Set());
  clients.get(key).add(res);
  total++;
  req.on('close', () => drop(key, res));
  res.on('error', () => drop(key, res));
}

/** Đẩy một payload tới mọi trình duyệt đang kết nối của tài khoản `key`. */
export function broadcast(key, payload) {
  const set = clients.get(key);
  if (!set) return;
  const frame = `data: ${JSON.stringify(payload)}\n\n`;
  for (const res of [...set]) write(key, res, frame);
}

/** Đóng mọi kết nối SSE (khi tắt server, nếu không server.close() sẽ chờ mãi). */
export function closeAll() {
  for (const set of clients.values()) for (const res of set) res.end();
  clients.clear();
  total = 0;
}

/** Ping định kỳ để proxy không cắt kết nối nhàn rỗi. */
export function startHeartbeat() {
  return setInterval(() => {
    for (const [key, set] of clients) for (const res of [...set]) write(key, res, ': ping\n\n');
  }, heartbeatMs).unref();
}
