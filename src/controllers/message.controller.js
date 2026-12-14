import { ThreadType } from 'zca-js';
import { config } from '../config/index.js';
import * as chatService from '../services/chat.service.js';
import * as messageService from '../services/message.service.js';
import { validation } from '../utils/errors.js';
import { ok } from '../utils/response.js';

const THREAD_TYPES = new Set(Object.values(ThreadType).filter(Number.isInteger));

/** Tin cuối của mỗi hội thoại (cho danh sách bên trái). */
export function threads(req, res) {
  ok(res, messageService.listThreads(req.account));
}

/** Tin nhắn của một hội thoại (cũ → mới); ?after=<ts> chỉ lấy tin mới hơn. */
export function index(req, res) {
  const after = Number(req.query.after);
  ok(res, messageService.listMessages(req.account, req.params.threadId, Number.isFinite(after) ? after : 0));
}

export async function send(req, res) {
  const { threadId, text, type = ThreadType.User } = req.body || {};
  if (!threadId || !text) throw validation('threadId and text required');
  if (!['string', 'number'].includes(typeof threadId)) throw validation('threadId must be a string');
  if (typeof text !== 'string') throw validation('text must be a string');
  if (text.length > config.limits.maxTextLength) {
    throw validation(`text must be at most ${config.limits.maxTextLength} characters`);
  }
  if (!THREAD_TYPES.has(Number(type))) throw validation('type must be 0 (user) or 1 (group)');

  ok(res, await chatService.sendText(req.account, { threadId, text, type }));
}

/** Tên tệp an toàn: chỉ lấy phần cuối, ký tự an toàn, bắt buộc có đuôi. */
export function safeFilename(raw) {
  let name = '';
  try {
    name = decodeURIComponent(String(raw || ''));
  } catch {
    name = '';
  }
  name = name.split(/[\\/]/).pop().replace(/[^\p{L}\p{N}._ -]/gu, '_').slice(-120);
  if (!/^[^.].*\.[A-Za-z0-9]{1,10}$/.test(name)) throw validation('filename with extension required');
  return name;
}

/** Gửi tệp: thân request là nội dung tệp (octet-stream); threadId, type, caption, filename ở query/header. */
export async function sendAttachment(req, res) {
  const { threadId, type = ThreadType.User, caption = '' } = req.query;
  if (!threadId || typeof threadId !== 'string') throw validation('threadId required');
  if (!THREAD_TYPES.has(Number(type))) throw validation('type must be 0 (user) or 1 (group)');
  if (typeof caption !== 'string' || caption.length > config.limits.maxTextLength) throw validation('caption too long');
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw validation('file body required');

  const filename = safeFilename(req.get('x-filename'));
  ok(res, await chatService.sendAttachment(req.account, { threadId, type, caption, filename, data: req.body }));
}
