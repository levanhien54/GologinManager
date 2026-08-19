# 📋 TÀI LIỆU YÊU CẦU ĐÁNH GIÁ, KIỂM THỬ VÀ ÁP DỤNG THỰC TẾ
## Hệ Thống Quản Lý Hồ Sơ Trình Duyệt GologinManager Enterprise (V3.0)

> **Dành cho**: Claude Code (Anthropic CLI), Đội ngũ QA/QC, và Kỹ Sư Vận Hành Hệ Thống.  
> **Mục tiêu**: Đánh giá toàn diện kiến trúc, xác minh độ bảo mật chống phát hiện (Anti-Detect Stealth), kiểm thử tải và nghiệm thu thực tế trên môi trường sản xuất.

---

## 🏗️ 1. YÊU CẦU MÔI TRƯỜNG & HẠ TẦNG HỆ THỐNG

### 1.1. Máy Chủ Quản Trị Trung Tâm (Control Plane / Gateway Server)
* **Hệ điều hành**: Windows Server 2019/2022 hoặc Linux (Ubuntu 22.04 LTS / Debian 12 / Docker).
* **Cấu hình phần cứng tối thiểu**:
  * CPU: 4 Cores trở lên.
  * RAM: 8GB - 16GB RAM.
  * Ổ cứng: 50GB NVMe SSD.
* **Dịch vụ bắt buộc**:
  * Node.js `>= 20.x` hoặc `>= 22.x LTS`.
  * PostgreSQL `>= 15.x` hoặc `>= 16.x`.
  * Mở Port `4000` nội bộ (hoặc qua VPN WireGuard/Tailscale).

### 1.2. Máy Trạm Nhân Viên / Nuôi Nick (Data Plane / Worker Nodes)
* **Hệ điều hành**: Windows 10 / Windows 11 (64-bit).
* **Cấu hình phần cứng tối thiểu**:
  * CPU: 6 - 8 Cores (Core i5/i7 gen 10+ hoặc AMD Ryzen 5/7).
  * RAM: 16GB - 32GB RAM (Đảm bảo mở đồng thời 10 - 25 cửa sổ Orbita mượt mà).
  * Ổ cứng: SSD còn trống tối thiểu 20GB.
* **Kết nối mạng**: Kết nối LAN/VPN tốc độ cao tới Gateway Server (Ping < 30ms).

---

## ⚡ 2. CÁC LỆNH KIỂM TOÁN TỰ ĐỘNG BẰNG CLI (DÀNH CHO CLAUDE CODE)

Khi Claude Code hoặc kỹ sư nhận mã nguồn, hãy chạy tuần tự các lệnh sau trong thư mục gốc dự án:

```bash
# 1. Kiểm tra toàn vẹn kiểu dữ liệu tĩnh (Yêu cầu: 0 lỗi)
npm run typecheck

# 2. Chạy toàn bộ 57 bộ kiểm thử tự động (Yêu cầu: 323/323 tests PASS 100%)
npm test

# 3. Đóng gói bộ cài đặt Windows Server
npm run package:server:win

# 4. Đóng gói bộ cài đặt Windows Desktop Setup EXE
npm run electron:build
```

---

## 🛡️ 3. TIÊU CHÍ KIỂM TOÁN 7 ĐIỀU RĂN CHỐNG CHẶN (ANTI-BLOCKING AUDIT)

Mọi đánh giá viên **PHẢI** kiểm tra và xác nhận 7 tiêu chuẩn bảo mật sau trong mã nguồn:

| STT | Tiêu Chuẩn Bảo Mật | Vị Trí Mã Nguồn Cần Kiểm Tra | Tiêu Chí Đạt (Pass Criteria) |
| :---: | :--- | :--- | :--- |
| **1** | **Zero Key ở Client** | `src/desktop/` | Tuyệt đối không chứa chuỗi API Key của GoLogin Master Account. |
| **2** | **Master Store Nội Bộ** | `src/backend/database/` | Toàn bộ Fingerprints, Proxies và Cookies lưu trong PostgreSQL; đọc danh sách không gọi GoLogin Cloud. |
| **3** | **Sanitization Payload** | `src/backend/services/payload-sanitizer.service.ts` | Làm sạch dữ liệu và tạo `CleanLaunchPayload` trước khi gửi xuống máy Worker. |
| **4** | **Multi-Layer Injection** | `src/desktop/main/services/client-injector.service.ts` | Nạp Vân tay (`fingerprint-injector`), Cookies qua CDP, và cờ chống bot `--disable-blink-features=AutomationControlled`. |
| **5** | **Rate Limiter Queue** | `src/backend/services/gologin-cloud-guard.service.ts` | Giới hạn tối đa **30 requests/phút** lên GoLogin Cloud qua `p-queue`. |
| **6** | **Session Lock & Heartbeat** | `src/backend/services/session-lock.service.ts` | Khóa phiên độc quyền chống mở trùng, gửi Heartbeat mỗi 30s. |
| **7** | **Proxy Auth Tunneling** | `src/desktop/main/services/proxy-tunnel.service.ts` | Dùng `proxy-chain` tạo tunnel nội bộ cho Proxy có User/Pass, chống hiện popup xác thực Chromium. |

---

## 🧪 4. KỊCH BẢN KIỂM THỬ THỰC TẾ CHI TIẾT (UAT TEST CASES)

### TC-01: Khởi động 1-Click Server & Nạp Database
* **Thao tác**: Giải nén `dist/GologinManager-Server-Windows-v1.0.0.zip` -> Nhấp đúp `1_START_SERVER.bat`.
* **Kỳ vọng**: Máy chủ khởi động trên `http://127.0.0.1:4000`, nạp schema database và tài khoản Admin mẫu thành công.

### TC-02: Phân Quyền & Che Giấu Mật Khẩu (Data Masking)
* **Thao tác**: Đăng nhập bằng tài khoản vai trò `OPERATOR` hoặc `VIEWER`.
* **Kỳ vọng**: Mật khẩu tài khoản TikTok, mã 2FA, và Recovery Email hiển thị dạng chấm tròn (`••••••••`), không cho phép copy plaintext.

### TC-03: Kiểm Tra Proxy Chết Siêu Tốc (Pre-Launch Proxy Health Ping)
* **Thao tác**: Tạo 1 profile gắn Proxy sai IP/Port (ví dụ `10.255.255.1:9999`) -> Nhấn **Mở Profile**.
* **Kỳ vọng**: Hệ thống phản hồi lỗi *"Proxy gián đoạn hoặc không thể kết nối"* trong vòng `< 300ms`, **không mở cửa sổ trình duyệt bị trắng màn hình**.

### TC-04: Tự Động Dọn Dẹp Tiến Trình Rác (Startup Zombie Cleaner)
* **Thao tác**: Mở ứng dụng Desktop sau khi tắt máy tính đột ngột.
* **Kỳ vọng**: Ứng dụng tự động quét và diệt các tiến trình `orbita.exe` còn sót lại, xóa sạch các thư mục tạm `orbita-*` trong `%TEMP%`.

### TC-05: Tự Động Chia Lưới Cửa Sổ (Window Grid Layout Manager)
* **Thao tác**: Mở đồng thời 4 profile -> Nhấp menu **Chia Lưới** -> Chọn chế độ **2x2**.
* **Kỳ vọng**: 4 cửa sổ Orbita tự động sắp xếp vào 4 góc màn hình chính xác từng pixel với viền cách 5px.

### TC-06: Đồng Bộ Thao Tác Chuột & Phím Sinh Học (Multi-Browser Synchronizer)
* **Thao tác**: Mở 2 profile trở lên -> Bật nút **Đồng Bộ Phím** -> Thao tác click và gõ chữ trên cửa sổ Master.
* **Kỳ vọng**: Cửa sổ Slave nhận thao tác đồng bộ với **độ lệch tọa độ ±2px** và **độ trễ ngẫu nhiên 5 - 25ms**, hàm lắng nghe được ẩn khỏi `Object.keys(window)`.

### TC-07: Lá Chắn Tiết Kiệm RAM & CPU (Resource Throttler & Memory Shield)
* **Thao tác**: Mở 10 profile -> Bấm nút **RAM Shield** trên thanh công cụ.
* **Kỳ vọng**: Các tab nền được đưa về trạng thái ngủ đông (`frozen`), tài nguyên RAM/CPU giảm 30% - 50%.

### TC-08: Tự Động Thu Hồi Khóa Phiên Khi Sập Nguồn (Automated Session Reaper)
* **Thao tác**: Rút cáp mạng hoặc tắt máy Worker đột ngột khi đang mở profile -> Chờ 90 giây.
* **Kỳ vọng**: Máy chủ tự động giải phóng khóa phiên và ghi bản ghi `SESSION_AUTO_REAPED` vào bảng `audit_logs`.

### TC-09: Kiểm Thử Độ Trễ Proxy Định Kỳ (Proxy Benchmarker & Auto-Pruner)
* **Thao tác**: Gọi API `POST /api/v1/telemetry/benchmark-proxies`.
* **Kỳ vọng**: Hệ thống đo lường độ trễ của toàn bộ Proxy trong DB, cập nhật `latencyMs` và đổi trạng thái `ACTIVE` / `DEAD` tự động.

### TC-10: Sao Lưu Cấu Hình Toàn Diện 1-Click (Zero-Secret DB Snapshot)
* **Thao tác**: Gọi API `GET /api/v1/telemetry/snapshot`.
* **Kỳ vọng**: Tải về tệp JSON hoàn chỉnh của toàn bộ cấu hình hệ thống, **tuyệt đối không chứa mật khẩu băm hay API Key bí mật**.

---

## 🏆 5. TIÊU CHÍ NGHIỆM THU ĐƯA VÀO VẬN HÀNH THỰC TẾ

Hệ thống được coi là **ĐẠT CHUẨN NGHIỆM THU (Production-Ready)** khi đáp ứng đủ các điều kiện:
- [x] **100% Tests Pass**: 57/57 test suites (323/323 tests) vượt qua thành công.
- [x] **0 TypeScript Errors**: Không có bất kỳ lỗi cú pháp hoặc cảnh báo kiểu dữ liệu nào.
- [x] **Zero Cloud Blocking**: Không bị GoLogin Cloud chặn request hoặc khóa tài khoản Master trong suốt quá trình test tải cao.
- [x] **Sẵn sàng bộ cài**: Đã xuất ra đầy đủ tệp cài đặt `dist/GologinManager Enterprise Setup 1.0.0.exe` và `dist/GologinManager-Server-Windows-v1.0.0.zip`.
