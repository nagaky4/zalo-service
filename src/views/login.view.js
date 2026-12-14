/** Trang đăng nhập QR. `queryString` được truyền lại cho /login/status để giữ chữ ký. */
export function renderLoginPage(queryString) {
  // Chặn "</script>" trong chuỗi nhúng vào <script>
  const qs = JSON.stringify(queryString).replace(/</g, '\\u003c');

  return `<!doctype html><meta charset="utf-8"><title>Đăng nhập Zalo</title>
<body style="font-family:sans-serif;text-align:center;padding:40px">
<h2>Quét mã QR bằng ứng dụng Zalo</h2>
<img id="qr" width="256" height="256" alt="">
<p id="msg">Đang tạo mã QR...</p>
<script>
const qs = ${qs};
async function tick() {
  let r;
  try {
    const res = await fetch('/login/status?' + qs);
    if (res.status === 403) { document.getElementById('msg').textContent = 'Liên kết đăng nhập đã hết hạn, hãy mở lại từ ứng dụng'; return; }
    r = await res.json();
  } catch (e) {
    document.getElementById('msg').textContent = 'Mất kết nối tới máy chủ, đang thử lại...';
    return setTimeout(tick, 3000);
  }
  if (r.qr) document.getElementById('qr').src = r.qr;
  if (r.status === 'scanned') document.getElementById('msg').textContent = 'Xác nhận đăng nhập trên điện thoại (' + (r.name || '') + ')';
  if (r.status === 'error') { document.getElementById('msg').textContent = r.error; return; }
  if (r.status === 'done') { location.href = r.redirect; return; }
  setTimeout(tick, 1500);
}
tick();
</script></body>`;
}
