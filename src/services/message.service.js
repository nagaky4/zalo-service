import { ThreadType } from 'zca-js';
import * as sse from './sse.service.js';

const MAX_RETURNED = 200;

export function textOf(content) {
  if (typeof content === 'string') return content;
  return content?.title || content?.description || '[Tệp đính kèm]';
}

const parseJson = (v) => {
  try {
    return typeof v === 'string' ? JSON.parse(v) : v || {};
  } catch {
    return {};
  }
};

const httpUrl = (v) => (typeof v === 'string' && /^https?:\/\//i.test(v) ? v : null);

/**
 * Tin đa phương tiện → { media, caption } hoặc null nếu là tin văn bản.
 * media: { kind: image|video|voice|file|sticker|link, url, thumb, name, size, duration, width, height }
 */
export function mediaOf(data) {
  const c = data.content;
  if (!c || typeof c === 'string') return null;
  const params = parseJson(c.params);

  switch (data.msgType) {
    case 'chat.photo':
    case 'chat.gif':
      return {
        caption: typeof c.title === 'string' ? c.title : '',
        media: {
          kind: 'image',
          url: httpUrl(params.hd) || httpUrl(c.href) || httpUrl(c.thumb),
          thumb: httpUrl(c.thumb) || httpUrl(c.href),
          width: Number(params.width) || undefined,
          height: Number(params.height) || undefined,
        },
      };
    case 'chat.video.msg':
      return {
        caption: '',
        media: {
          kind: 'video',
          url: httpUrl(c.href),
          thumb: httpUrl(c.thumb),
          duration: Number(params.duration) || undefined,
          width: Number(params.video_width) || undefined,
          height: Number(params.video_height) || undefined,
        },
      };
    case 'chat.voice':
      return { caption: '', media: { kind: 'voice', url: httpUrl(c.href), duration: Number(params.duration) || undefined } };
    case 'share.file':
      return {
        caption: '',
        media: { kind: 'file', url: httpUrl(c.href), name: c.title || 'file', size: Number(params.fileSize) || undefined },
      };
    case 'chat.sticker':
      return {
        caption: '',
        media: {
          kind: 'sticker',
          url: c.id ? `https://zalo-api.zadn.vn/api/emoticon/sticker/webpc?eid=${encodeURIComponent(c.id)}&size=130` : null,
        },
      };
    case 'chat.recommended':
    case 'chat.link':
      return {
        caption: '',
        media: { kind: 'link', url: httpUrl(c.href), thumb: httpUrl(c.thumb), name: c.title || '', description: c.description || '' },
      };
    default:
      return null;
  }
}

const isChat = (type) => type === ThreadType.User || type === ThreadType.Group;

/** Tin nhóm kèm `group: true` và tên người gửi (nếu là tin đến) để UI hiển thị. */
const toEntry = (message, ts) => {
  const parsed = mediaOf(message.data);
  const entry = {
    id: String(message.data.msgId),
    direction: message.isSelf ? 'out' : 'in',
    text: parsed ? parsed.caption : textOf(message.data.content),
    ts,
  };
  if (parsed) entry.media = parsed.media;
  if (message.type === ThreadType.Group) {
    entry.group = true;
    if (!message.isSelf) entry.sender = message.data.dName || '';
  }
  return entry;
};

/** Lưu tin realtime (chat 1-1 và nhóm) rồi đẩy tới trình duyệt qua SSE. */
export function recordLive(account, message) {
  if (!isChat(message.type)) return;

  const threadId = String(message.threadId);
  const entry = toEntry(message, Number(message.data.ts) || Date.now());
  if (account.store.add(threadId, entry)) sse.broadcast(account.key, { threadId, type: entry.group ? 1 : 0, message: entry });
}

/** Lưu một trang lịch sử (không phát SSE vì không phải tin mới). */
export function recordHistory(account, messages) {
  for (const m of messages) {
    const ts = Number(m.data.ts);
    if (!ts || !isChat(m.type)) continue;
    account.store.add(String(m.threadId), toEntry(m, ts));
  }
}

export function listThreads(account) {
  return account.store.lastMessages().map(({ threadId, last }) => ({
    threadId,
    text: last.text,
    // Loại tệp để phía Laravel/UI tự dịch nhãn xem trước ('[Hình ảnh]'...) theo ngôn ngữ người dùng
    kind: last.media?.kind ?? null,
    name: last.media?.name ?? null,
    ts: last.ts,
    direction: last.direction,
    type: last.group ? ThreadType.Group : ThreadType.User,
  }));
}

export function listMessages(account, threadId, after = 0) {
  return account.store.findByThread(String(threadId), after).slice(-MAX_RETURNED);
}
