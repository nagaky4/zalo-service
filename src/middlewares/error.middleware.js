/**
 * Mọi lỗi (kể cả từ handler async của Express 5) đều về dạng { success: false, error }.
 * Lỗi có status (AppError, body-parser) trả nguyên thông điệp; lỗi bất ngờ chỉ ghi log,
 * không lộ chi tiết nội bộ ra client.
 */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  const known = Number.isInteger(err.status ?? err.statusCode);
  const status = known ? (err.status ?? err.statusCode) : 500;
  if (!known) console.error(`${req.method} ${req.originalUrl}:`, err);

  if (res.headersSent) return res.end();
  res.status(status).json({ success: false, error: known ? err.message : 'internal_error' });
}
