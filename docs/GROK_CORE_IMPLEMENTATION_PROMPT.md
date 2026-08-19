# 📋 CHỈ THỊ LẬP TRÌNH CHO GROK: HOÀN THIỆN LÕI HỆ THỐNG GOLOGIN MANAGER

> **Dành cho**: Grok AI Agent / Coding Assistant  
> **Dự án**: GologinManager (Enterprise Centralized GoLogin & Automation Platform)  
> **Mục tiêu**: Hoàn thiện 100% tầng Lõi (Core Engine: Khởi chạy Trình duyệt Orbita, CDP Multi-Layer Injection, Cookie Diff Sync và Crash Reconciliation) đảm bảo hệ thống vận hành cực kỳ ổn định trước khi mở rộng UI/Automation.

---

## 🏛️ 1. CÁC QUY TẮC KIẾN TRÚC BẤT BIẾN (BẮT BUỘC TUÂN THỦ)

```
╔════════════════════════════════════════════════════════════════════════════════════════════╗
║                   🔴 7 ĐIỀU RĂN BẮT BUỘC ĐỂ TRÁNH BỊ GOLOGIN CHẶN                         ║
╠════════════════════════════════════════════════════════════════════════════════════════════╣
║ 1. ZERO KEY Ở CLIENT: Client Desktop TUYỆT ĐỐI KHÔNG chứa GoLogin API Key.                 ║
║ 2. SERVER MASTER STORE: Server lưu trữ TOÀN BỘ Fingerprint, Proxy và Cookies phiên bản mới.║
║ 3. SANITIZATION: Server làm sạch payload (CleanLaunchPayload) trước khi gửi xuống Client.  ║
║ 4. MULTI-LAYER INJECTION: Client inject Flags, Proxy Auth và Cookies qua CDP khi mở Orbita.║
║ 5. LOCAL-FIRST READ: Đọc danh sách Profile từ PostgreSQL nội bộ, KHÔNG gọi GoLogin Cloud.  ║
║ 6. RATE LIMITER QUEUE: Mọi request lên GoLogin Cloud phải qua Hàng đợi (Max 30 req/phút).  ║
║ 7. SESSION LOCK & DIFF: Khóa phiên chống mở trùng và chỉ sync Cookie khi có thay đổi thực.║
╚════════════════════════════════════════════════════════════════════════════════════════════╝
```

- **Mô hình**: Tách biệt hoàn toàn **Control Plane (Backend Server - Port 4000)** và **Data Plane (Desktop Client / Worker Node)**.
- **Tận dụng 20 gói Open Source đã tích hợp**: `fingerprint-injector` (Apify), `proxy-chain` (Apify), `puppeteer-core`, `gologin` SDK, `p-queue`, `graphile-worker`, `prisma`, `tough-cookie`, `zod`, `electron-store`, `electron-log`, v.v. Nghiêm cấm tự viết lại các chức năng này.
- **Tiêu chuẩn chất lượng**: 100% Strict TypeScript (Không dùng `any`), `npm run lint` đạt 0 warning, `npm test` pass 100%.

---

## 🎯 2. DANH SÁCH 4 NHIỆM VỤ CỐT LÕI CẦN GROK HOÀN THIỆN

### 📌 Nhiệm vụ 1: Hoàn thiện Bộ Khởi Chạy & Đa Lớp Tiêm (`ClientProfileInjectorService`)
- **File mục tiêu**: `src/desktop/main/services/client-injector.service.ts`
- **Mô tả yêu cầu**:
  1. Nhận `CleanLaunchPayload` đã được Gateway Server làm sạch.
  2. **Tạo Local Proxy Tunnel**: Nếu Proxy có username/password (`http` hoặc `socks5`), bắt buộc gọi `proxyChain.anonymizeProxy(upstreamUrl)` để tạo local tunnel `http://127.0.0.1:<port>`. Tránh tuyệt đối popup hỏi authentication của Chromium.
  3. **Khởi chạy Orbita**: Gọi `gologin.launch()` hoặc spawn Orbita process với đầy đủ cờ bảo mật:
     - `--disable-blink-features=AutomationControlled`
     - `--webrtc-ip-handling-policy=disable_non_proxied_udp`
     - `--lang=${payload.browserArgs.locale}`
     - `--user-agent=${payload.browserArgs.userAgent}`
     - `--window-size=${payload.browserArgs.windowSize.width},${payload.browserArgs.windowSize.height}`
     - `--proxy-server=${localProxyUrl}` (nếu có)
  4. **CDP Cookies & Fingerprint Injection**:
     - Kết nối `puppeteer-core` vào `browserWSEndpoint`.
     - Gọi `cdp.send('Network.setCookies', { cookies: payload.cookies })` để nạp toàn bộ cookie.
     - Sử dụng `fingerprintInjector.attachFingerprintToPuppeteer(page, { fingerprint: payload.browserArgs.fingerprint })` để override đối tượng JavaScript (Navigator, WebGL, Canvas, Audio, Battery).

---

### 📌 Nhiệm vụ 2: Vòng Đời Đóng Trình Duyệt & Đồng Bộ Cookie Thông Minh (Cookie Diff Sync)
- **File mục tiêu**: `src/desktop/main/services/client-injector.service.ts` và `src/desktop/main/services/session-stop.service.ts`
- **Mô tả yêu cầu**:
  1. Lắng nghe cả 2 sự kiện: `cdp.on('disconnect')` và `childProcess.on('exit')`.
  2. Khi đóng: Trích xuất toàn bộ cookies mới nhất bằng `cdp.send('Network.getCookies')` (hoặc đọc từ SQLite `Cookies` file của Orbita profile directory nếu browser đã tắt).
  3. **Tính toán Cookie Diff & Hash**: Tính SHA-256 của tập cookie mới, chỉ gửi request sync nếu cookie có sự thay đổi thực sự so với snapshot lúc mở.
  4. **Lưu trữ Spool ngoại tuyến an toàn**: Ghi nhận stop receipt vào `session-stop-spool.service.ts` mã hóa trước khi gửi API `POST /api/v1/profiles/:id/stop-session` lên Gateway để giải phóng Session Lock.
  5. **Dọn dẹp rác bộ nhớ đệm (Cache Cleanup)**: Tự động xóa sạch thư mục tạm `userDataDir`, `Cache`, `GPUCache`, `Code Cache` để không làm đầy ổ đĩa của máy trạm.

---

### 📌 Nhiệm vụ 3: Cơ Chế Xử Lý Tiến Trình Mồ Côi & Chống Treo Máy (Crash Reconciliation)
- **File mục tiêu**: `src/desktop/main/services/shutdown-coordinator.service.ts`
- **Mô tả yêu cầu**:
  1. **Định danh tiến trình (Process Identity)**: Mỗi khi mở browser, ghi nhận `{ pid, sessionId, profileId, startTime }` vào bộ lưu trữ cục bộ.
  2. **Quét khi khởi động lại**: Khi ứng dụng Desktop khởi động (hoặc sau khi máy bị sập nguồn / kill đột ngột):
     - Đọc danh sách session chưa được `markReady` hoặc chưa đóng sạch sẽ.
     - Kiểm tra OS Process List:
       - Nếu PID tương ứng không còn tồn tại: Tự động gửi gói đóng khẩn cấp về Gateway để mở khóa Session Lock bị kẹt.
       - Nếu PID vẫn còn chạy ngầm vô thừa nhận: Gửi tín hiệu `SIGTERM` / `taskkill` để đóng triệt để, sau đó giải phóng tài nguyên.
  3. **Heartbeat Session 30s**: Đảm bảo duy trì gửi heartbeat định kỳ `POST /api/v1/profiles/:id/session/heartbeat` mỗi 30s khi browser đang mở.

---

### 📌 Nhiệm vụ 4: Kiểm Thử Tự Động & Đảm Bảo Tính Bền Vững (Test Suite & Verification)
- **Mô tả yêu cầu**:
  1. Viết bổ sung các test cases cho:
     - Xử lý đóng browser đột ngột (Hard crash).
     - Khởi chạy nhiều Profile đồng thời với các proxy khác nhau.
     - Bắt lỗi khi upstream proxy bị chết (Fail-closed).
  2. Đảm bảo toàn bộ lệnh sau vượt qua 100%:
     - `npm run lint` ➔ **0 errors, 0 warnings**
     - `npm run typecheck` ➔ **0 errors**
     - `npm test` ➔ **100% tests pass**
     - `npm run build` ➔ **Build Server & Desktop thành công**

---

## 🛠️ LỆNH ĐIỀU HÀNH & KIỂM TRA CHO GROK

```bash
# 1. Kiểm tra cú pháp và loại bỏ warning
npm run lint

# 2. Kiểm tra kiểu dữ liệu TypeScript
npm run typecheck

# 3. Chạy toàn bộ test suites
npm test

# 4. Kiểm tra build toàn diện Server + Desktop
npm run build
```
