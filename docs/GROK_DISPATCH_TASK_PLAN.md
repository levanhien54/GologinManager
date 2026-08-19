# BẢN KẾ HOẠCH BÀN GIAO & PHÂN CÔNG NHIỆM VỤ DÀNH CHO GROK (AI DISPATCH PLAN)

> **Dự án**: GologinManager — Enterprise Multi-Account TikTok Management & Automation System  
> **Kiến trúc cốt lõi**: Control Plane (Gateway API + PostgreSQL) + Data Plane (Electron Client + Orbita Browser)  
> **Nguyên tắc bất biến**: Tuân thủ 7 Điều Răn Chống Khóa (`AGENTS.md`) & 20 Thư viện Mã Nguồn Mở chuẩn.

---

## 📌 TỔNG KẾT TIẾN ĐỘ ĐÃ HOÀN THÀNH (PHASE 1 - 5)

1. **Cơ sở hạ tầng & Bảo mật (100%)**:
   - Zero-Key Architecture (Client không chứa GoLogin API Key).
   - Docker Compose 1-click, PostgreSQL 16 + Prisma Migration, Gateway API Rate Limiter (`p-queue` 30 req/min).
   - Cơ chế Session Lock phân tán + Heartbeat 30s + Session Stop Spool an toàn khi tắt app đột ngột.
2. **Anti-Detection & Tối ưu Tài nguyên (100%)**:
   - Tích hợp Orbita Browser, Apify `fingerprint-injector`, Apify `proxy-chain` chống popup Basic Auth.
   - Cơ chế dọn dẹp bộ nhớ đệm `DiskCacheCleanerService` giải phóng 95%+ ổ cứng máy nhân viên.
   - Khởi chạy hàng loạt Staggered Delay (giãn cách 2-3s) chống nghẽn CPU.
3. **Chuyên biệt hóa TikTok 30 Cột & Bàn làm việc (100%)**:
   - Giao diện Bảng Profile 30 cột động tùy biến ẩn/hiện ([ColumnVisibilityModal.tsx](file:///d:/GologinManager/src/desktop/renderer/src/components/ColumnVisibilityModal.tsx)).
   - Bàn làm việc nhân viên Pro Creator ([OperatorWorkspace.tsx](file:///d:/GologinManager/src/desktop/renderer/src/pages/OperatorWorkspace.tsx)) kèm Checklist ca làm việc.
   - Xuất Báo Cáo Excel chuẩn 30 cột TikTok ([data-importer.ts](file:///d:/GologinManager/src/shared/utils/data-importer.ts)).
   - **Thuật toán CDP Passive API Sniffing** ([tiktok-passive-sniffing.service.ts](file:///d:/GologinManager/src/desktop/main/services/tiktok-passive-sniffing.service.ts)): Tự động bắt gói tin TikTok và cập nhật realtime số liệu $Balance, $Earned, RPM, Followers mà không gây nghi ngờ bot.

---

## 🎯 CÁC GÓI CÔNG VIỆC CẦN GROK TIẾP TỤC TRIỂN KHAI (TASKS FOR GROK)

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                       DANH SÁCH NHIỆM VỤ TIẾP THEO                          │
├─────────────────────────────────────────────────────────────────────────────┤
│ Task 1: Xây dựng Canvas Kịch Bản Automation Kéo-Thả (React Flow @xyflow)    │
│ Task 2: Triển khai Bộ Thực Thi Node TikTok Automation (Post Video & Warm-up)│
│ Task 3: Hệ Thống Tự Động Luân Chuyển Proxy (Auto-Rotate & Auto-Failover)    │
│ Task 4: Tính Năng Kháng Checkpoint Tự Động & Hộp Thư Thông Báo Telegram     │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

### 🔹 TASK 1: Canvas Kịch Bản Tự Động Hóa Kéo - Thả (React Flow Canvas)
- **Mục tiêu**: Cho phép Leader tạo chuỗi hành vi nuôi nick tự động dạng sơ đồ khối (Node Workflow).
- **Yêu cầu kỹ thuật**:
  - BẮT BUỘC dùng `@xyflow/react` (Zero-Reinvention).
  - Các loại Node cần có:
    1. `StartNode`: Điểm bắt đầu kịch bản.
    2. `OpenUrlNode`: Điều hướng tới URL chỉ định (ví dụ: `https://www.tiktok.com/explore`).
    3. `FeedScrollNode`: Lướt video ngẫu nhiên từ $X$ đến $Y$ giây (mô phỏng thao tác cuộn tự nhiên).
    4. `LikeCommentNode`: Thả tim theo tỷ lệ xác suất (ví dụ: 15% like, 5% comment).
    5. `UploadVideoNode`: Lấy video từ `uploadFolderPath` và tải lên Creator Center.
    6. `DelayNode`: Nghỉ ngẫu nhiên từ $Min$ đến $Max$ giây.
  - Lưu trữ đồ thị kịch bản vào bảng `AutomationWorkflow` trong PostgreSQL.

---

### 🔹 TASK 2: Worker Engine Thực Thi Node Automation
- **Mục tiêu**: Chạy kịch bản tự động theo lịch hẹn (Cron) hoặc theo danh sách profile đã chọn.
- **Yêu cầu kỹ thuật**:
  - BẮT BUỘC dùng **Graphile Worker** để quản lý hàng đợi và phân phối job.
  - Tích hợp với `ClientProfileInjectorService`:
    - Mỗi khi chạy task, lấy CleanLaunchPayload từ Gateway.
    - Kết nối CDP, thực thi các bước theo thứ tự Node trong kịch bản.
    - Áp dụng Random Human Jitter (độ trễ gõ phím ngẫu nhiên 50-150ms, quỹ đạo chuột cong).
  - Tự động ghi Log chi tiết từng bước vào bảng `AutomationTaskLog`.

---

### 🔹 TASK 3: Tự Động Luân Chuyển & Đổi Proxy Khi Chết (Auto Proxy Failover)
- **Mục tiêu**: Khi phát hiện Proxy gán cho profile bị die hoặc timeout quá 3000ms, tự động gán proxy dự phòng cùng Quốc gia (Country) từ Smart Proxy Pool.
- **Yêu cầu kỹ thuật**:
  - Lắng nghe sự kiện lỗi mạng từ CDP (`Network.loadingFailed` với net errors `ERR_PROXY_CONNECTION_FAILED`, `ERR_TIMED_OUT`).
  - Gọi Gateway API `POST /proxies/auto-rotate` để cấp proxy thay thế.
  - Thông báo realtime cho nhân viên qua Desktop Toast notification.

---

### 🔹 TASK 4: Hệ Thống Cảnh Báo & Webhook Telegram Bot
- **Mục tiêu**: Báo cáo tức thời cho Quản lý khi tài khoản có biến động lớn.
- **Yêu cầu kỹ thuật**:
  - Gửi thông báo Telegram khi:
    - Kênh đạt mốc doanh thu mới (ví dụ: $Balance tăng > $100).
    - Kênh bị gậy vi phạm chính sách mới (`violationCount` tăng).
    - Profile bị die cookie hoặc bị checkpoint.
  - Cấu hình Telegram Bot Token & Chat ID trong phần Cài đặt Hệ thống.

---

## 🔒 BẢNG KIỂM TRA CHẤT LƯỢNG MÃ NGUỒN CHO GROK (MANDATORY CHECKLIST)

Mọi đoạn mã Grok thực hiện phải thỏa mãn:
1. `npm test` vượt qua 100% test suites (Hiện tại: 36 test files, 226 tests).
2. `npm run lint` đạt chính sách 0 lỗi (0 warning policy).
3. `npm run typecheck` đạt chuẩn TypeScript Strict Mode (`tsc --noEmit`).
4. `npm run build:desktop` biên dịch thành công bộ cài Electron.
