/** Lỗi nghiệp vụ có sẵn HTTP status, errorHandler sẽ trả về dạng { success: false, error }. */
export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AppError';
    this.status = status;
  }
}

/** Một thao tác bất đồng bộ đã lỗi thời vì người dùng đăng xuất / đăng nhập lại trong lúc chờ. */
export class StaleSessionError extends Error {
  constructor() {
    super('stale_session');
    this.name = 'StaleSessionError';
  }
}

export const unauthorized = () => new AppError(401, 'unauthorized');
export const notLoggedIn = () => new AppError(503, 'not_logged_in');
export const invalidCode = () => new AppError(400, 'invalid_code');
export const validation = (message) => new AppError(422, message);

/** Bọc lỗi từ phía Zalo: giữ nguyên thông điệp để Laravel hiển thị, status 502. */
export const upstream = (err) => new AppError(502, err?.message || 'zalo_error');
