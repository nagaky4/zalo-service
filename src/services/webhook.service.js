import { config } from '../config/index.js';

/** Chuyển tiếp tin đến (không phải tin mình gửi) sang Laravel. Không retry, lỗi chỉ được log. */
export async function forward(accountKey, message) {
  const { url, timeoutMs } = config.webhook;
  if (message.isSelf || !url) return;

  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Bridge-Secret': config.secret },
      body: JSON.stringify({ account: accountKey, type: message.type, data: message.data }),
      redirect: 'error', // không để X-Bridge-Secret bị chuyển tiếp sang host khác
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    console.error('Webhook lỗi:', e.message);
  }
}
