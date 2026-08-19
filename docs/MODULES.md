# 📦 Chi Tiết Các Module Hệ Thống (Mô Hình Tập Trung)

> **Mô hình**: 1 Master GoLogin Account + Custom Backend Gateway + Multi-Client Desktop App  
> **Last Updated**: 2026-08-14

---

## 1. Danh Sách 6 Module Cốt Lõi

```
┌────────────────────────────────────────────────────────────────────────┐
│                        GologinManager Enterprise                       │
│                                                                        │
│  ┌───────────────────────┐  ┌───────────────────────┐  ┌────────────┐  │
│  │ 1. Auth & RBAC        │  │ 2. Profile Manager    │  │ 3. Proxy   │  │
│  │    Gateway Auth & JWT │  │    Session Lock & Sync│  │    Manager │  │
│  └───────────────────────┘  └───────────────────────┘  └────────────┘  │
│  ┌───────────────────────┐  ┌───────────────────────┐  ┌────────────┐  │
│  │ 4. Automation Studio  │  │ 5. Session Monitor    │  │ 6. Settings│  │
│  │    React Flow + Monaco│  │    Force Unlock & Dash│  │    & Config│  │
│  └───────────────────────┘  └───────────────────────┘  └────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Chi Tiết Từng Module

---

### 2.1 🔑 Module 1: Authentication & RBAC (Gateway Auth)

- **Đăng nhập hệ thống**: Đăng nhập bằng tài khoản nội bộ công ty (Email / Password).
- **Cấp phát JWT**: Gateway cấp Access Token (15 phút) và Refresh Token (7 ngày).
- **Phân quyền 4 Roles**:
  * **Admin**: Toàn quyền cấu hình GoLogin Master API Key, quản lý User, gán quyền Profile, Force Unlock mọi session.
  * **Manager**: Quản lý nhóm Profile, gán Proxy, xem báo cáo của team, Force Unlock session trong nhóm.
  * **Operator**: Chỉ xem và mở các Profile được phân quyền (`canLaunch = true`), chạy automation.
  * **Viewer**: Chỉ xem danh sách và báo cáo trạng thái, không thể mở profile.

---

### 2.2 👤 Module 2: Profile Manager & Session Lock Lifecycle (Trọng Tâm)

- **Hiển thị Danh sách Profile**:
  * Sử dụng Refine `useTable` + Shadcn DataTable + `@tanstack/react-virtual` (cuộn mượt 10,000+ items).
  * Hiển thị trạng thái trực quan:
    * 🟢 **ACTIVE**: Sẵn sàng mở.
    * 🔒 **LOCKED**: Đang có người sử dụng (hiển thị rõ: *Đang mở bởi: Nam Nguyễn - Máy: Desk-03 từ 10:15*). Nút "Mở" bị vô hiệu hóa để chống mở trùng.
    * 🔴 **ERROR**: Lỗi cấu hình / Proxy chết.
- **Nút "Mở Profile" (Start Session)**:
  1. Kiểm tra core Orbita local (nếu chưa có -> tự động tải từ S3 GoLogin qua SDK).
  2. Gửi request lên Gateway nhận Launch Payload.
  3. Khởi chạy Orbita local kèm Proxy, Fingerprint và Cookies mới nhất.
  4. Lắng nghe tiến trình qua WebSocket DevTools (CDP).
  5. Gửi Heartbeat định kỳ 30s để duy trì quyền giữ Lock.
- **Nút "Đóng Profile" & Auto-Sync (Stop Session)**:
  1. Khi người dùng đóng cửa sổ trình duyệt hoặc bấm "Dừng":
  2. Client App tự động trích xuất toàn bộ Cookies và LocalStorage mới.
  3. Gửi payload về Gateway để update lên GoLogin Cloud.
  4. Gateway giải phóng Session Lock, đưa Profile về trạng thái `ACTIVE`.
- **Phân quyền Profile chi tiết (Profile Permissions)**:
  * Admin/Manager có thể gán từng Profile cụ thể cho từng User hoặc Group.

---

### 2.3 🌐 Module 3: Proxy Manager & Routing Agents

- **Quản lý danh sách Proxy**: Hỗ trợ đầy đủ HTTP, HTTPS, SOCKS4, SOCKS5.
- **Nhập / Xuất dữ liệu**:
  * Nhập hàng loạt qua file CSV hoặc text (`host:port:user:pass`) bằng `papaparse`.
  * Xuất báo cáo trạng thái proxy ra Excel (.xlsx) bằng `exceljs`.
- **Kiểm tra sức khỏe tự động (Health Checker)**:
  * Chạy đa luồng ngầm với `socks-proxy-agent` và `http-proxy-agent`.
  * Đo đạc chính xác độ trễ (Latency ms), tỷ lệ sống/chết (Uptime rate), vị trí Quốc gia (IP Geo).
  * Tự động cảnh báo và ngắt gán nếu proxy chết.
- **Proxy Pool & Auto-Rotation**:
  * Tự động gán proxy theo quốc gia hoặc xoay vòng cho profile.

---

### 2.4 ⚡ Module 4: Automation Studio (Visual Node Graph + Script IDE)

- **Trình dựng kịch bản trực quan kéo-thả (`@xyflow/react`)**:
  * Kéo thả các node hành động: Mở URL, Click nút, Nhập văn bản, Chờ đợi, Chụp ảnh màn hình, Vòng lặp (Loop), Điều kiện (If/Else).
  * Nối dây các node kịch bản, cấu hình tham số trực quan.
  * Xuất kịch bản ra định dạng chuẩn JSON.
- **Trình soạn thảo kịch bản code (Monaco Editor)**:
  * Cho phép lập trình viên viết kịch bản nâng cao bằng JavaScript / TypeScript.
  * Hỗ trợ đầy đủ IntelliSense, auto-complete của Puppeteer API.
- **Thực thi hàng loạt (Batch Execution)**:
  * Chạy kịch bản tự động trên hàng loạt profile (tuần tự hoặc song song).
  * Thu thập kết quả, live log và báo cáo tỷ lệ thành công/thất bại.

---

### 2.5 🛡️ Module 5: Session Monitor & Force Unlock (Giám Sát Phiên)

- **Giám sát phiên làm việc toàn hệ thống (Realtime)**:
  * Hiển thị bảng điều khiển tất cả các Profile đang chạy trong toàn bộ công ty.
  * Thông tin chi tiết: Tên Profile, Người đang mở, IP máy trạm, Thời gian bắt đầu, Lần Heartbeat gần nhất.
- **Cơ chế Force Unlock (Giải phóng cưỡng chế)**:
  * Trong trường hợp nhân viên quên tắt máy hoặc Client bị lỗi khiến Profile bị kẹt trạng thái LOCKED:
  * Admin / Manager có thể bấm nút **"Force Unlock"** trên Dashboard.
  * Gateway sẽ lập tức thu hồi Session Lock, đưa Profile về trạng thái sẵn sàng để nhân viên khác sử dụng.
- **Tự động dọn dẹp Lock mồ côi (Stale Lock Cleanup)**:
  * Graphile Worker tự động chạy quét mỗi 1 phút: Nếu một session không gửi Heartbeat quá 2 phút -> Tự động giải phóng Lock.

---

### 2.6 ⚙️ Module 6: Settings & Gateway Configuration

- **Cấu hình Master GoLogin API Key (Admin Only)**:
  * Lưu trữ an toàn trên Backend Server, hỗ trợ kiểm tra kết nối tới GoLogin Cloud API.
- **Cấu hình Database & Redis Connection**:
  * Quản lý chuỗi kết nối PostgreSQL và các tham số pool.
- **Cấu hình Heartbeat & Timeout**:
  * Tùy chỉnh tần suất gửi Heartbeat (mặc định 30s) và thời gian hết hạn Lock (mặc định 2 phút).
- **Giao diện Client (Shadcn Theme & Preferences)**:
  * Chuyển đổi Dark / Light mode.
  * Lưu cấu hình hiển thị cột, kích thước cửa sổ qua `electron-store`.
