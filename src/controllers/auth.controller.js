import { ok } from '../utils/response.js';
import { renderLoginPage } from '../views/login.view.js';

export function showLogin(req, res) {
  if (!req.account.isConnected()) req.account.login.start();
  const qs = new URLSearchParams(req.query).toString();
  res.type('html').send(renderLoginPage(qs));
}

export function loginStatus(req, res) {
  const { state, returnUrl } = req.loginParams;
  const out = req.account.login.getStatus();
  if (out.status === 'done') out.redirect = req.account.login.buildRedirect(returnUrl, state);
  res.json(out);
}

/** Đổi code một lần lấy thông tin tài khoản. */
export function exchange(req, res) {
  ok(res, req.account.login.exchangeCode(req.body?.code));
}

export function logout(req, res) {
  req.account.logout();
  req.account.login.reset();
  ok(res);
}
