import { connectedCount } from '../services/zalo.service.js';
import { ok } from '../utils/response.js';

export function status(req, res) {
  const acct = req.account;
  ok(res, {
    connected: acct.isConnected(),
    realtime: acct.isRealtimeAlive(), // WebSocket Zalo đang nhận tin
    account: acct.getAccount(),
  });
}

export function me(req, res) {
  ok(res, req.account.getAccount());
}

/** Tổng quan để giám sát (không lộ thông tin từng tài khoản). */
export function list(req, res) {
  ok(res, { connected: connectedCount() });
}
