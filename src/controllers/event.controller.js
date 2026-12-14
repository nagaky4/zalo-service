import { config } from '../config/index.js';
import * as sse from '../services/sse.service.js';

/** Luồng SSE đẩy tin mới tới trình duyệt. */
export function stream(req, res) {
  // CORS chỉ cho origin của vPlatform (lấy từ ALLOWED_RETURN)
  if (config.returnOrigin) res.set('Access-Control-Allow-Origin', config.returnOrigin);
  sse.subscribe(req.account.key, req, res);
}
