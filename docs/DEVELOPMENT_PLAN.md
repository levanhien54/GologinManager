# 📅 Kế Hoạch Hoàn Thiện Dự Án (Production Roadmap v1.0.0)

> **Mô hình kiến trúc**: Tách biệt triệt để **Control Plane (Central Server)** & **Data Plane (Worker Node/Desktop)**  
> **Cơ chế trọng tâm**: **Hybrid Multi-Layer Injection Architecture** (Đã phê duyệt theo [ADR-001](file:///d:/GologinManager/docs/ADR-001-gologin-launch-credential.md))  
> **Trạng thái hiện tại**: Đã hoàn thành nền tảng Core Backend, Database, Sanitizer, Distributed Rate Limiter & UI Refine (36/36 test files passed, 221 tests).  
> **Last Updated**: 2026-08-15

---

## 1. 📊 Ma Trận Tiến Độ & Trạng Thái Các Module

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                               TRẠNG THÁI HIỆN TẠI (2026-08-15)                        │
├────────────────────────────────┬──────────────┬────────────────────────────────────────┤
│ Module / Thành Phần            │ Trạng Thái   │ Chi Tiết Đã Đạt Được                   │
├────────────────────────────────┼──────────────┼────────────────────────────────────────┤
│ 1. Gateway Server & Auth       │ ✅ 100% Xong │ JWT, bcrypt, Refresh Token, RBAC       │
│ 2. PostgreSQL & Outbox Sync    │ ✅ 100% Xong │ Prisma Schema, Outbox Pattern, Queue   │
│ 3. Distributed Rate Limiter    │ ✅ 100% Xong │ P-Queue (30 req/min), 429 Breaker Guard│
│ 4. Payload Sanitizer           │ ✅ 100% Xong │ CleanLaunchPayload, AES-256 Decrypt    │
│ 5. Session Lock & Heartbeat    │ ✅ 100% Xong │ Lock Engine, 30s Heartbeat, Cleanup    │
│ 6. Refine Desktop UI Core      │ ✅ 90% Xong  │ Refine Tables, Forms, Layout, Theme    │
│ 7. Multi-Layer Client Launcher │ 🟡 85% Xong  │ Proxy-chain, Fingerprint-injector, CDP │
│ 8. Automation Studio (Workflow)│ 🟡 75% Xong  │ React Flow, Monaco Editor, Worker Task │
│ 9. Crash Reconciliation        │ 🟡 80% Xong  │ Stop Spool, Process Identity Hook      │
│ 10. Production Packaging & CI  │ 🟡 80% Xong  │ Build Server & Desktop passed          │
└────────────────────────────────┴──────────────┴────────────────────────────────────────┘
```

---

## 2. 🎯 Kế Hoạch 4 Giai Đoạn Hoàn Thiện Dự Án (Actionable Phases)

```
  Giai Đoạn 1: Live Launch & CDP Injection     Giai Đoạn 2: Automation Studio Engine
  ┌────────────────────────────────────────┐   ┌────────────────────────────────────────┐
  │ • Tích hợp hoàn chỉnh Client Injector  │   │ • Trình dựng kịch bản React Flow Node  │
  │ • Test thực tế với Proxy & Cookies CDP │   │ • Monaco Editor kịch bản TypeScript    │
  │ • Tự động dọn dẹp Cache khi tắt browser│   │ • Worker Task Dispatcher đa luồng      │
  └────────────────────────────────────────┘   └────────────────────────────────────────┘
                       │                                            │
                       ▼                                            ▼
  Giai Đoạn 3: Crash Reconciliation & Audit    Giai Đoạn 4: Production Release v1.0.0
  ┌────────────────────────────────────────┐   ┌────────────────────────────────────────┐
  │ • Thu hồi process mồ côi sau crash     │   │ • Dashboard Analytics với Recharts     │
  │ • Audit bảo mật & cô lập dependency    │   │ • Đóng gói Windows Setup (.exe/.msi)   │
  │ • Smoke Test toàn diện trên môi trường │   │ • Kích hoạt OTA Auto-Updater           │
  └────────────────────────────────────────┘   └────────────────────────────────────────┘
```

---

### 🔹 GIAI ĐOẠN 1: Hoàn Thiện Client Launcher & CDP Injection (Ưu tiên cao)

> **Mục tiêu**: Đảm bảo máy trạm khởi chạy trình duyệt Orbita mượt mà bằng `CleanLaunchPayload`, không lộ secret, proxy chạy ổn định và đồng bộ cookie 100%.

1. **Client Injector Service (`src/desktop/main/services/client-injector.service.ts`)**:
   - Hoàn thiện kết nối subprocess Orbita với các cờ Chromium bảo mật (`--disable-blink-features=AutomationControlled`, `--webrtc-ip-handling-policy=disable_non_proxied_udp`).
   - Mở local proxy tunnel qua `proxy-chain` cho mọi upstream proxy có username/password.
   - Nạp Cookies qua `cdp.send('Network.setCookies')` và đính kèm `fingerprint-injector`.
2. **Lifecycle & Cookie Diff Hook**:
   - Bắt sự kiện tắt browser (`cdp.on('disconnect')` và `childProcess.on('exit')`).
   - Trích xuất Cookies mới, băm SHA-256 (`cookieHash`), lưu vào Stop Spool và gửi về Gateway (`POST /api/v1/profiles/:id/stop-session`).
   - Xóa sạch thư mục tạm `userDataDir` / `Cache` / `GPUCache`.
3. **Kiểm thử xác thực**:
   - Chạy test case khởi chạy Orbita thực tế với proxy HTTP và SOCKS5.

---

### 🔹 GIAI ĐOẠN 2: Hoàn Thiện Automation Studio & Workflow Engine

> **Mục tiêu**: Cung cấp công cụ tự động hóa thao tác trình duyệt dạng kéo thả trực quan và viết code script tự do.

1. **Visual Workflow Editor (`src/desktop/renderer/src/pages/automation/`)**:
   - Sử dụng `@xyflow/react` hoàn thiện các Node thao tác:
     - `StartNode` (Khởi đầu)
     - `NavigateNode` (Mở URL)
     - `ClickNode` (Click phần tử theo CSS/XPath)
     - `TypeNode` (Nhập dữ liệu / gõ phím ngẫu nhiên chống phát hiện)
     - `WaitNode` (Chờ phần tử / delay ngẫu nhiên)
     - `ScreenshotNode` (Chụp ảnh màn hình lưu log)
     - `LoopNode` / `ConditionNode` (Vòng lặp và rẽ nhánh)
2. **Monaco Script Editor (`src/desktop/renderer/src/components/automation/MonacoEditor.tsx`)**:
   - Hỗ trợ viết script Puppeteer / JavaScript tùy chỉnh với IntelliSense và Zod validation.
3. **Automation Task Runner**:
   - Kết nối với `Graphile Worker` để thực thi tác vụ theo hàng đợi và độ ưu tiên (`HIGH`, `MEDIUM`, `LOW`).
   - Cập nhật trạng thái tiến trình và log theo thời gian thực lên giao diện.

---

### 🔹 GIAI ĐOẠN 3: Xử Lý Crash Reconciliation & An Toàn Phụ Thuộc

> **Mục tiêu**: Xử lý triệt để 4 Release Blockers trong [RELEASE_BLOCKERS.md](file:///d:/GologinManager/docs/RELEASE_BLOCKERS.md).

1. **Crash Reconciliation Protocol (`shutdown-coordinator.service.ts`)**:
   - Khi Desktop khởi động: Đọc danh sách session chưa hoàn tất trong Stop Spool.
   - Đối chiếu `processIdentity` (PID + StartTime) với tiến trình thực tế của OS:
     - Nếu tiến trình đã chết: Tự động gửi payload cuối về Gateway và xóa lock mồ côi.
     - Nếu tiến trình còn chạy ngầm: Chủ động kill tiến trình và thu hồi tài nguyên an toàn.
2. **Dependency & License Audit**:
   - Kiểm tra và cô lập các package phục vụ local execution.
   - Đảm bảo `npm run audit:release` vượt qua tiêu chuẩn phát hành.

---

### 🔹 GIAI ĐOẠN 4: Analytics Dashboard, Đóng Gói Windows & Phát Hành v1.0.0

> **Mục tiêu**: Hoàn thiện trải nghiệm người dùng, dashboard thống kê và phát hành bộ cài Windows hoàn chỉnh.

1. **Analytics Dashboard (`src/desktop/renderer/src/pages/dashboard/`)**:
   - Thống kê trực quan bằng `Recharts`:
     - Tỷ lệ hoạt động của Profile (Active, Locked, Error).
     - Biểu đồ độ trễ và tỷ lệ sống/chết của Proxy Pool.
     - Biểu đồ tỷ lệ thành công của các tác vụ Automation.
2. **Đóng gói bộ cài Windows (`electron-builder`)**:
   - Build bộ cài đặt `.exe` (NSIS Installer) và `.msi`.
   - Cấu hình code signing và tích hợp `electron-updater` hỗ trợ tự động cập nhật qua GitHub Releases.
3. **Kiểm thử E2E & Nghiệm thu v1.0.0**:
   - Chạy toàn bộ test suite (Unit, Integration, Smoke Test).
   - Kiểm tra bootstrap tài khoản Admin và phân quyền 4 role (Admin, Manager, Operator, Viewer).

---

## 3. 📋 Tiêu Chí Nghiệm Thu Phát Hành (Release Exit Criteria)

- [ ] **Zero Secret Leak**: Tuyệt đối không có GoLogin API Key ở Client Desktop.
- [ ] **100% Automated Tests Passed**: Toàn bộ unit tests và integration tests đạt tỷ lệ 100%.
- [ ] **Zero Warning Lint**: `npm run lint` đạt 0 lỗi và 0 cảnh báo.
- [ ] **Successful Build**: Cả Backend Gateway (`dist/backend/server.js`) và Desktop App (`out/main`, `out/renderer`) build thành công.
- [ ] **Live Orbita Launch Validated**: Khởi chạy thành công trình duyệt với đầy đủ Cookie, Proxy và Fingerprint.
- [ ] **Clean Session Lifecycle**: Mở, khóa phiên, đóng trình duyệt và sync cookie về Server hoạt động trơn tru không xung đột.
- [ ] **Installer Ready**: File cài đặt Windows Setup `.exe` được đóng gói hoàn chỉnh.
