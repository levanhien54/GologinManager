# Kế Hoạch Toàn Diện: Đưa Hệ Thống GologinManager Vào Sử Dụng Thực Tế (Production Readiness & Enterprise Deployment Plan)

> **Mục tiêu**: Hoàn thiện toàn bộ hạ tầng, đóng gói phần mềm và quy trình vận hành để đưa **GologinManager** vào hoạt động thực tế cho đội ngũ nhân viên (Operator), quản lý (Manager) và quản trị viên (Admin) với độ ổn định 99.9%, bảo vệ tuyệt đối tài khoản GoLogin Master và chống rò rỉ dữ liệu.

---

## 🗺️ LỘ TRÌNH TRIỂN KHAI 5 GIAI ĐOẠN (5-PHASE ROADMAP)

```mermaid
graph TD
    A[Giai Đoạn 1: Đóng Gói & Triển Khai 1-Click] --> B[Giai Đoạn 2: Phân Quyền Vận Hành & Quota]
    B --> C[Giai Đoạn 3: Bảo Mật, Ổn Định & Chống Mất Dữ Liệu]
    C --> D[Giai Đoạn 4: Trải Nghiệm Vận Hành & Báo Cáo KPI]
    D --> E[Giai Đoạn 5: Đưa Vào Sử Dụng Thực Tế & Đào Tạo]
```

---

## 📦 GIAI ĐOẠN 1: ĐÓNG GÓI & TRIỂN KHAI 1-CLICK (PACKAGING & 1-CLICK DEPLOY)

### 1.1. Triển khai Central Gateway Server (Docker 1-Click)
- **Mục tiêu**: Giúp Admin triển khai toàn bộ hệ thống Backend lên VPS (Ubuntu/CentOS) hoặc Server nội bộ trong vòng 5 phút chỉ với 1 câu lệnh.
- **Hạng mục thực hiện**:
  - `docker-compose.prod.yml`: Đóng gói chuẩn hóa gồm 3 dịch vụ:
    1. **PostgreSQL 16**: Cơ sở dữ liệu chính, tối ưu hóa Connection Pool và tự động lưu trữ vào Docker Volume.
    2. **Backend Gateway (NodeJS Alpine)**: Chạy ở chế độ Production (chỉ bật REST API + Session Lock + Graphile Worker).
    3. **Nginx Reverse Proxy**: Tự động cấu hình SSL/TLS (HTTPS), Rate Limit IP và WebSockets Proxy.
  - Script tự động sao lưu dữ liệu (`scripts/backup-db.sh`): Tự động dump database PostgreSQL mỗi ngày 1 lần vào lúc 00:00 và lưu trữ 30 bản sao gần nhất.
  - File cấu hình môi trường mẫu `.env.production.example`.

### 1.2. Đóng gói Desktop Client Windows (.exe / .msi Installer)
- **Mục tiêu**: Nhân viên chỉ cần tải 1 file `.exe` cài đặt hoặc chạy trực tiếp mà không cần cài đặt Node.js hay công cụ lập trình.
- **Hạng mục thực hiện**:
  - Cấu hình `electron-builder` tạo bộ cài đặt NSIS (`GologinManager-Setup-1.0.0.exe`) và bản Portable (`.exe` chạy ngay).
  - Tích hợp **Orbita Auto-Provisioning**: Khi khởi động lần đầu trên máy mới, ứng dụng tự động kiểm tra xem máy đã có trình duyệt Orbita chưa; nếu chưa, tự động tải và giải nén Orbita binary vào `%USERPROFILE%/.gologin/browser/` trong suốt.
  - Cấu hình trỏ Gateway URL linh hoạt: Cho phép nhân viên nhập địa chỉ IP/Domain của Server công ty ở màn hình Login lần đầu.

---

## 👥 GIAI ĐOẠN 2: PHÂN QUYỀN VẬN HÀNH & GIỚI HẠN TÀI NGUYÊN (MULTI-TENANT & TEAM QUOTA)

### 2.1. Phân quyền Profile theo Nhân viên (Profile Assignment & Scope Guard)
- **Mục tiêu**: Bảo mật thông tin kinh doanh, nhân viên A không thể nhìn thấy hoặc thao tác trên tài khoản của nhân viên B.
- **Hạng mục thực hiện**:
  - Gán `assignedToUserId` hoặc `groupId` cho từng Profile:
    - **Admin / Manager**: Xem và quản lý toàn bộ Profile của công ty, phân quyền gán profile cho nhân viên.
    - **Operator (Nhân viên vận hành)**: Chỉ xem và chỉ được phép khởi chạy các Profile được gán cho chính mình trong tab **Bàn Làm Việc Nhân Viên (Operator Workspace)**.
    - **Viewer (Khách / Thực tập sinh)**: Chỉ được xem danh sách, bị vô hiệu hóa toàn bộ nút Khởi chạy và Sửa đổi.
  - Bộ lọc danh sách profile tự động áp dụng phân quyền ngay từ Database layer.

### 2.2. Kiểm soát Quota khởi chạy đồng thời (Concurrent Launch Limits)
- **Mục tiêu**: Tránh trường hợp 1 máy trạm mở quá nhiều profile gây treo máy hoặc nghẽn băng thông mạng công ty.
- **Hạng mục thực hiện**:
  - Cấu hình Quota tối đa (ví dụ: Mỗi Operator được mở tối đa 5 hoặc 10 profile cùng lúc).
  - Khi đạt giới hạn, hệ thống hiển thị thông báo yêu cầu đóng bớt profile cũ trước khi mở thêm profile mới.

---

## 🛡️ GIAI ĐOẠN 3: BẢO MẬT, ĐỘ ỔN ĐỊNH & KHẮC PHỤC SỰ CỐ (RESILIENCE & ZERO-KEY SECURITY)

### 3.1. Cơ chế Tự Phục Hồi Khi Máy Trạm Gặp Sự Cố (Crash Recovery & Orphan Lock Cleanup)
- **Mục tiêu**: Khi máy trạm mất điện, ngắt mạng hoặc sập nguồn đột ngột, profile không bị khóa vĩnh viễn.
- **Hạng mục thực hiện**:
  - Server duy trì tiến trình quét khóa hết hạn (`expiredLocksCleanup` chạy mỗi 60 giây).
  - Nếu quá 120 giây không nhận được Heartbeat từ máy trạm, Server tự động giải phóng khóa (`status: ACTIVE`), đưa profile về trạng thái sẵn sàng cho phiên làm việc tiếp theo và ghi log `SESSION_HEARTBEAT_TIMEOUT`.
  - Admin/Manager có nút **"Cưỡng Chế Mở Khóa" (Force Unlock)** trực tiếp trên giao diện `SessionMonitor`.

### 3.2. Bảo Vệ Dữ Liệu & Phiên Đăng Nhập Tuyệt Đối (Zero Data Loss)
- **Mục tiêu**: Cookies, LocalStorage, IndexedDB của tài khoản TikTok / E-commerce luôn được lưu trữ an toàn, không bao giờ bị mất đăng nhập.
- **Hạng mục thực hiện**:
  - Trích xuất toàn diện Cookies + LocalStorage qua giao thức CDP trước khi tắt tiến trình trình duyệt.
  - Tự động dọn dẹp thư mục rác tạm thời (`Cache`, `Code Cache`, `GPUCache`) sau khi tắt để tiết kiệm hàng chục GB dung lượng ổ cứng.

---

## 📈 GIAI ĐOẠN 4: TRẢI NGHIỆM VẬN HÀNH & BÁO CÁO HIỆU SUẤT (OPERATOR UX & KPI REPORTING)

### 4.1. Báo Cáo Hiệu Suất & Thời Gian Làm Việc
- **Mục tiêu**: Giúp chủ doanh nghiệp / Trưởng nhóm đánh giá chính xác năng suất làm việc của từng nhân viên.
- **Hạng mục thực hiện**:
  - Thống kê chi tiết thời gian vận hành trình duyệt theo ngày/tuần/tháng của từng Operator trên trang `AuditLogPage`.
  - Xuất báo cáo Excel chấm công / KPI thời gian chăm sóc tài khoản.

### 4.2. Phím Tắt & Thao Tác Nhanh
- **Mục tiêu**: Tối ưu tốc độ thao tác cho nhân viên khi phải quản lý hàng trăm tài khoản mỗi ngày.
- **Hạng mục thực hiện**:
  - Phím tắt tìm kiếm nhanh (`Ctrl + K` hoặc `Ctrl + F`).
  - Mở hàng loạt so-le cách nhau 2.5 giây (`Staggered Launch`) chỉ với 1 click.

---

## 🚀 GIAI ĐOẠN 5: ĐƯA VÀO VẬN HÀNH THỰC TẾ & BÀN GIAO (GO-LIVE & ONBOARDING)

### 5.1. Bộ Tài Liệu Hướng Dẫn Vận Hành
1. **Sổ tay Quản trị viên (Admin Deployment Manual)**:
   - Cách cài đặt Docker & khởi chạy Server trên VPS.
   - Cách thêm tài khoản nhân viên và gán quyền.
   - Cách nạp proxy và cấu hình GoLogin Master API Key.
2. **Sổ tay Nhân viên (Operator User Guide)**:
   - Cách cài đặt phần mềm trên Windows.
   - Cách đăng nhập và mở bàn làm việc cá nhân.
   - Cách mở so-le profile và dọn rác cache định kỳ.
3. **Cẩm nang Xử lý sự cố (Troubleshooting FAQ)**:
   - Xử lý khi proxy bị chậm hoặc chết (Auto-Failover).
   - Xử lý khi tài khoản bị khóa phiên do mất điện.

### 5.2. Kế Hoạch Thử Nghiệm Thực Tế (Pilot Testing)
- **Tuần 1**: Triển khai Pilot cho 2-3 nhân viên nòng cốt vận hành trên 20-50 profile thực tế để ghi nhận phản hồi và tinh chỉnh.
- **Tuần 2**: Mở rộng toàn bộ đội ngũ (toàn bộ nhân viên và hàng trăm/nghìn profile).

---

## 📋 BẢNG TỔNG HỢP TIẾN ĐỘ & PHÂN KỲ THỰC HIỆN

| Giai đoạn | Hạng mục công việc | Trạng thái hiện tại | Thời gian ước tính |
|---|---|:---:|:---:|
| **Giai đoạn 1** | Docker Compose Production & Đóng gói Windows .exe Setup | 🟡 Sẵn sàng cấu hình | 1-2 ngày |
| **Giai đoạn 2** | Profile Assignment theo User & Quota Giới hạn | 🟢 Đã có nền tảng RBAC | 1 ngày |
| **Giai đoạn 3** | Zero-Key Security, Auto-Failover & Dọn Rác Cache | 🟢 Đã hoàn thành 100% | Đã sẵn sàng |
| **Giai đoạn 4** | Staggered Batch Launch, Live Monitor & Báo cáo KPI | 🟢 Đã hoàn thành 100% | Đã sẵn sàng |
| **Giai đoạn 5** | Bộ tài liệu hướng dẫn & Triển khai thực tế | 🟡 Soạn thảo tài liệu | 1 ngày |
