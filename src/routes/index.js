import express, { Router } from 'express';
import { config } from '../config/index.js';
import * as auth from '../controllers/auth.controller.js';
import * as account from '../controllers/account.controller.js';
import * as friend from '../controllers/friend.controller.js';
import * as group from '../controllers/group.controller.js';
import * as message from '../controllers/message.controller.js';
import * as event from '../controllers/event.controller.js';
import {
  requireLoggedIn,
  requireSecret,
  verifyEventsSignature,
  verifyLoginSignature,
  withAccount,
} from '../middlewares/auth.middleware.js';

const router = Router();

/* Trình duyệt truy cập trực tiếp — xác thực bằng chữ ký ngắn hạn */
router.get('/login', verifyLoginSignature, auth.showLogin);
router.get('/login/status', verifyLoginSignature, auth.loginStatus);
router.get('/events', verifyEventsSignature, event.stream);

/* API cho Laravel — yêu cầu header X-Bridge-Secret + X-Account-Key (mỗi account một phiên Zalo riêng) */
router.use(requireSecret);
router.get('/accounts', account.list); // không cần X-Account-Key: tổng quan để theo dõi
router.use(withAccount);

router.post('/auth/exchange', auth.exchange);
router.post('/logout', auth.logout);

router.get('/status', account.status);
router.get('/me', requireLoggedIn, account.me);
router.get('/friends', requireLoggedIn, friend.index);

router.get('/groups', requireLoggedIn, group.index);

router.get('/threads', message.threads);
router.get('/messages/:threadId', message.index);
router.post('/send-message', requireLoggedIn, message.send);
// Thân là nội dung tệp thô; parser JSON toàn cục bỏ qua vì khác content-type
router.post(
  '/send-attachment',
  requireLoggedIn,
  express.raw({ type: () => true, limit: config.limits.maxUploadBytes }),
  message.sendAttachment,
);

export default router;
