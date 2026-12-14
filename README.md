# zalo-bot-service

Bridge giữa **vPlatform (Laravel)** và **Zalo cá nhân**, viết bằng Node.js + Express và thư viện [`zca-js`](https://github.com/RFS-ADRENO/zca-js). Bridge giữ phiên đăng nhập Zalo, nhận tin realtime, lưu lịch sử và gửi tin thay cho Laravel. **Mỗi người dùng Laravel có một phiên Zalo riêng**, một tiến trình bridge phục vụ được nhiều người dùng.

> `zca-js` dùng API không chính thức của Zalo cá nhân. Tài khoản có thể bị Zalo giới hạn hoặc khoá, nhất là khi nhiều phiên chạy từ cùng một địa chỉ IP. Hãy cân nhắc trước khi dùng cho tài khoản quan trọng.

## 1. Kiến trúc

```
Trình duyệt ──(link ký: /login, /events)──┐
                                           ▼
Laravel ──(X-Bridge-Secret + X-Account-Key)──► Bridge ──(WebSocket + HTTP)──► Zalo
   ▲                                          │
   └──────── webhook tin đến ◄────────────────┘
```

- **Tài khoản (account)** là đơn vị cô lập. Laravel gửi `X-Account-Key` (id người dùng); với mỗi khoá bridge giữ riêng phiên đăng nhập, kết nối realtime, kho tin nhắn, luồng đăng nhập QR và các kết nối SSE.
- Có hai nhóm điểm vào: **API cho Laravel** (xác thực bằng secret dùng chung) và **trang cho trình duyệt** (`/login`, `/events`, xác thực bằng chữ ký ngắn hạn do Laravel cấp).
- Bridge không có cơ sở dữ liệu: phiên và tin nhắn lưu thành file JSON trong `DATA_DIR`.

## 2. Yêu cầu và khởi chạy

- Node.js **20.6 trở lên** (dùng `node --env-file`).

```bash
npm install
cp .env.example .env      # điền BRIDGE_SECRET và ALLOWED_RETURN
npm start                 # production
npm run dev               # phát triển: tự khởi động lại khi sửa src/
npm test                  # bộ kiểm thử (node:test)
```

Khi khởi động, bridge khôi phục lần lượt mọi phiên đã lưu trong `DATA_DIR/sessions`. Phiên hết hạn phía Zalo sẽ ghi log và người dùng cần quét QR lại.

## 3. Cấu hình

Đặt trong `.env`. Ba biến đầu là bắt buộc.

| Biến | Mặc định | Ý nghĩa |
|---|---|---|
| `BRIDGE_SECRET` | — | Secret dùng chung với Laravel (`ZALO_SERVICE_SECRET`); thiếu thì bridge không khởi động |
| `ALLOWED_RETURN` | — | URL callback của Laravel (`ZALO_REDIRECT_URI`). Chỉ cho phép chuyển hướng về đây sau khi đăng nhập và là origin được mở CORS cho `/events` |
| `PORT` | `3000` | Cổng lắng nghe |
| `LARAVEL_WEBHOOK_URL` | rỗng | Nếu đặt, mọi tin đến (không phải tin mình gửi) được POST sang URL này |
| `DATA_DIR` | `./data` | Nơi lưu phiên và tin nhắn |
| `MAX_ACCOUNTS` | `500` | Số tài khoản tối đa bridge giữ cùng lúc |
| `HISTORY_PAGES` | `10` | Số trang lịch sử kéo về sau khi kết nối |
| `TRUST_PROXY` | tắt | Khi chạy sau reverse proxy: số hop hoặc `true`, để giới hạn tốc độ nhận đúng IP |
| `EVENTS_MAX_TTL_SEC` | `86400` | Hạn dùng tối đa của link SSE |
| `SSE_MAX_CLIENTS` | `100` | Số kết nối SSE đồng thời tối đa (toàn bridge) |
| `RATE_LIMIT_AUTH_FAILURES` | `30` | Số lần xác thực thất bại tối đa mỗi IP trong 15 phút |

## 4. Lưu trữ theo từng máy

```
data/                     (quyền 700, không commit, không đóng vào Docker image)
  sessions/<khoá>.json    cookie, imei, userAgent của một tài khoản   (quyền 600)
  messages/<khoá>.json    tin nhắn theo hội thoại, tối đa 500 tin mỗi hội thoại
```

- Mỗi máy chạy bridge có `data/` riêng nên **mỗi máy/người dùng tự quét QR**; sao chép dự án sang máy khác không mang theo phiên (đã nằm trong `.gitignore` và `.dockerignore`).
- File được ghi nguyên tử (file tạm + rename), tin nhắn ghi có debounce và ghi nốt khi tắt máy chủ.
- Khi deploy bằng Docker, gắn `DATA_DIR` vào volume bền vững, nếu không mỗi lần tạo lại container sẽ mất phiên.
- Đăng xuất một tài khoản xoá phiên và tin của đúng tài khoản đó.

## 5. Xác thực

**API cho Laravel** — mọi request cần hai header:

| Header | Ý nghĩa |
|---|---|
| `X-Bridge-Secret` | Bằng `BRIDGE_SECRET`; so sánh thời gian hằng số |
| `X-Account-Key` | Khoá tài khoản: chữ, số, `_`, `-`, tối đa 64 ký tự (dùng làm tên file). Sai hoặc thiếu trả `422` |

**Trang cho trình duyệt** — xác thực bằng chữ ký HMAC-SHA256 (khoá `BRIDGE_SECRET`) do Laravel cấp:

| Endpoint | Tham số ký | Hạn dùng |
|---|---|---|
| `GET /login`, `/login/status` | `account\|state\|return\|exp` | `exp` tối đa 1 giờ kể từ lúc cấp |
| `GET /events` | `events\|account\|exp` | `exp` tối đa `EVENTS_MAX_TTL_SEC` |

Chữ ký của tài khoản này không dùng được cho tài khoản khác, link hết hạn hoặc `return` ngoài `ALLOWED_RETURN` bị từ chối (`403`). Chỉ đếm request bị từ chối (401/403) vào giới hạn tốc độ theo IP; request mang secret đúng được bỏ qua.

## 6. API

Mọi phản hồi dạng `{ "success": true, "data": … }` hoặc `{ "success": false, "error": "<mã>" }`.

### 6.1 Cho Laravel (`X-Bridge-Secret` + `X-Account-Key`)

| Method | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/status` | `{ connected, realtime, account }`. `realtime` cho biết WebSocket Zalo đang nhận tin |
| GET | `/me` | Hồ sơ tài khoản (`id`, `name`, `avatar`) |
| GET | `/friends`, `/groups` | Danh bạ: `[{ id, name, avatar }]` |
| GET | `/threads` | Tin cuối mỗi hội thoại: `threadId`, `text`, `kind`, `name`, `ts`, `direction`, `type` (0 cá nhân, 1 nhóm) |
| GET | `/messages/:threadId?after=<ts>` | Tin của một hội thoại (cũ → mới, tối đa 200); `after` chỉ lấy tin mới hơn |
| POST | `/send-message` | Body `{ threadId, text, type? }` (`type` 0 cá nhân, 1 nhóm; text ≤ 2000 ký tự). Trả `{ id }` |
| POST | `/send-attachment?threadId=&type=&caption=` | Thân là nội dung tệp thô (≤ 25 MB), header `X-Filename` (mã hoá URL, bắt buộc có đuôi). Trả `{ id }` |
| POST | `/auth/exchange` | Body `{ code }`: đổi mã đăng nhập dùng một lần lấy hồ sơ tài khoản |
| POST | `/logout` | Đăng xuất tài khoản này, xoá phiên và tin đã lưu |
| GET | `/accounts` | Tổng quan giám sát: số tài khoản đang đăng nhập (không cần `X-Account-Key`) |

Các endpoint cần đăng nhập trả `503 not_logged_in` khi tài khoản chưa kết nối.

### 6.2 Cho trình duyệt (link ký)

| Method | Đường dẫn | Mô tả |
|---|---|---|
| GET | `/login` | Trang quét QR (tự khởi động đăng nhập nếu chưa kết nối) |
| GET | `/login/status` | Trạng thái `idle | waiting | scanned | done | error`; khi `done` kèm `redirect` về Laravel với `code` và `state` |
| GET | `/events` | Luồng SSE: mỗi sự kiện `data: { threadId, type, message }` chỉ cho đúng tài khoản trong chữ ký |

Trang QR hiện chỉ có tiếng Việt.

### 6.3 Mã lỗi

| Mã | `error` | Nguyên nhân |
|---|---|---|
| 400 | `invalid_code` / lỗi JSON | Mã đăng nhập sai, hết hạn, đã dùng, hoặc của tài khoản khác |
| 401 | `unauthorized` | Sai `X-Bridge-Secret` |
| 403 | — | Chữ ký link sai, hết hạn hoặc `return` không hợp lệ |
| 413 | — | Thân request quá lớn (JSON > 16 KB) |
| 422 | thông điệp kiểm tra | Dữ liệu hoặc `X-Account-Key` không hợp lệ |
| 429 | `too_many_requests` | Quá nhiều lần xác thực thất bại từ một IP |
| 502 | thông điệp từ Zalo | Zalo từ chối hoặc lỗi khi gửi |
| 503 | `not_logged_in`, `too_many_connections`, `too_many_accounts` | Chưa đăng nhập, hết chỗ SSE hoặc hết số tài khoản |

## 7. Luồng đăng nhập

1. Laravel tạo link `/login?account=…&state=…&return=…&exp=…&sig=…` và chuyển trình duyệt tới đó.
2. Bridge kiểm tra chữ ký, tạo mã QR cho tài khoản (tự làm mới khi hết hạn; dừng sau 5 phút nếu không ai quét).
3. Người dùng quét bằng ứng dụng Zalo và xác nhận trên điện thoại; bridge lưu phiên vào `sessions/<khoá>.json` và bật realtime.
4. Trang QR chuyển hướng về `return` kèm `code` (dùng một lần, hiệu lực 2 phút, gắn với đúng tài khoản) và `state`.
5. Laravel gọi `POST /auth/exchange` với `code` để lấy hồ sơ rồi lưu tài khoản.

## 8. Tin đến và webhook

Mỗi tin đến được lưu vào kho của tài khoản, đẩy tới các kết nối SSE của đúng tài khoản đó, rồi (nếu có `LARAVEL_WEBHOOK_URL`) gửi:

```http
POST <LARAVEL_WEBHOOK_URL>
X-Bridge-Secret: <BRIDGE_SECRET>
Content-Type: application/json

{ "account": "<khoá>", "type": 0, "data": { …tin gốc từ zca-js… } }
```

Tin do chính tài khoản gửi (`isSelf`) không được chuyển tiếp. Webhook không retry, timeout 5 giây, lỗi chỉ ghi log; không theo chuyển hướng để secret không bị gửi sang host khác.

## 9. Vận hành

- **Realtime** tự kết nối lại khi đứt; nếu `zca-js` bỏ cuộc, bridge nối lại sau 30 giây.
- **Tin nhắn**: lịch sử được kéo về theo trang sau mỗi lần kết nối; mỗi hội thoại giữ tối đa 500 tin.
- **Tắt máy chủ** (`SIGINT`/`SIGTERM`): dừng realtime, đóng SSE, ghi nốt tin xuống đĩa rồi thoát (chốt chặn 5 giây).
- **Lỗi không bắt được** làm bridge ghi log và thoát; hãy chạy dưới trình quản lý tiến trình (systemd, pm2, Docker) để tự khởi động lại.
- **Tài nguyên**: mỗi tài khoản giữ một WebSocket tới Zalo và một kho tin trong bộ nhớ; đặt `MAX_ACCOUNTS` theo dung lượng máy.
- **Reverse proxy**: tắt đệm cho `/events` (bridge đã gửi `X-Accel-Buffering: no`), đặt `TRUST_PROXY` và dùng `https`. Nếu Laravel chạy `https` thì bridge cũng phải `https` để SSE không bị chặn mixed content.

## 10. Bảo mật

- Secret và chữ ký so sánh thời gian hằng số; `return` chỉ chấp nhận cùng origin và path con của `ALLOWED_RETURN`.
- Link đăng nhập và SSE ký kèm tài khoản và hạn dùng; mã đăng nhập dùng một lần và gắn với một tài khoản.
- Khoá tài khoản được kiểm tra chặt (chống duyệt đường dẫn khi dùng làm tên file); phiên lưu quyền `600`, thư mục `700`.
- Tên tệp gửi đi được làm sạch; thân JSON giới hạn 16 KB; tệp tối đa 25 MB.
- Header `Referrer-Policy: no-referrer` vì URL `/login` chứa chữ ký; `X-Frame-Options: DENY`.
- Lỗi bất ngờ chỉ ghi log, không lộ chi tiết nội bộ cho client.

## 11. Cấu trúc mã nguồn

```
src/
  server.js, app.js     khởi động, tắt an toàn, Express
  config/               đọc và kiểm tra cấu hình
  routes/               khai báo route (nhóm trình duyệt / nhóm Laravel)
  middlewares/          xác thực secret, chữ ký, chọn tài khoản, giới hạn tốc độ, lỗi
  controllers/          lớp HTTP mỏng
  services/
    zalo.service.js     ZaloAccount: phiên, đăng nhập, khôi phục, đăng xuất; registry theo khoá
    login.service.js    LoginFlow: luồng QR và mã đổi một lần
    listener.service.js Listener: WebSocket realtime và đồng bộ lịch sử
    message.service.js  chuẩn hoá tin (văn bản, ảnh, tệp, sticker, link, nhóm)
    chat.service.js     gửi tin và tệp
    friend/group.service.js, sse.service.js, webhook.service.js
  models/               session.model (file phiên), message.model (kho tin theo tài khoản)
  utils/                khoá tài khoản, lỗi, mật mã, URL
tests/                  phiên, bảo mật, tin nhắn, giới hạn tốc độ, cô lập giữa các tài khoản
```

## 12. Kiểm thử

```bash
npm test
```

Bộ test chạy trên thư mục dữ liệu tạm và máy chủ Express thật trên cổng ngẫu nhiên, không kết nối tới Zalo. Bao gồm: xác thực và chữ ký, race giữa đăng nhập và đăng xuất, lưu file nguyên tử, giới hạn đầu vào, giới hạn tốc độ, và **cô lập giữa các tài khoản** (phiên, tin nhắn, SSE, mã đăng nhập, đăng xuất, khoá tài khoản không hợp lệ).

## 13. Xử lý sự cố

| Triệu chứng | Nguyên nhân thường gặp |
|---|---|
| `/status` trả `422` | Thiếu hoặc sai `X-Account-Key` |
| `401` từ Laravel | `BRIDGE_SECRET` khác `ZALO_SERVICE_SECRET` |
| Trang QR báo "Liên kết đăng nhập đã hết hạn" | Link quá 10 phút hoặc đồng hồ hai máy lệch nhau |
| Sau khi quét QR không về lại Laravel | `ALLOWED_RETURN` khác `ZALO_REDIRECT_URI` |
| Không có tin realtime | Trình duyệt không truy cập được `ZALO_SERVICE_PUBLIC_URL`, hoặc mixed content (`http` bridge, `https` Laravel) |
| Tin đến không tạo lead | Chưa đặt `LARAVEL_WEBHOOK_URL`, hoặc tin không chứa số điện thoại |
| Mất phiên sau khi khởi động lại | `DATA_DIR` không nằm trên volume bền vững |
| Log "Khôi phục phiên … thất bại" | Zalo đã huỷ phiên (đăng xuất từ điện thoại, đổi mật khẩu); cần quét QR lại |
