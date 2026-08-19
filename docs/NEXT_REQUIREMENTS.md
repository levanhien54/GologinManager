# 📋 BẢNG YÊU CẦU PHÁT TRIỂN TIẾP THEO (NEXT REQUIREMENTS ROADMAP)

> **Dự án**: GologinManager Enterprise  
> **Định hướng**: Tập trung phát triển nền tảng **Quản lý đa người dùng (Multi-User RBAC)**, **Phân bổ Profile & Nhóm làm việc**, **Quản trị Proxy thông minh** và **Tối ưu vận hành máy trạm**.

---

## 🎯 1. PHÂN HỆ 1: QUẢN TRỊ ĐA NGƯỜI DÙNG & PHÂN BỔ PROFILE (RBAC & PROFILE ASSIGNMENT)

### 🔹 Yêu cầu 1.1: Gán Profile cho Nhân viên (Operator Profile Assignment)
- **Mô tả**: Cho phép `ADMIN` và `MANAGER` gán trực tiếp từng Profile hoặc cả Nhóm Profile (ProfileGroup) cho một hoặc nhiều `OPERATOR`.
- **Logic nghiệp vụ**:
  - `OPERATOR` khi đăng nhập chỉ thấy và chỉ được phép khởi chạy các Profile được phân công cho mình.
  - Quản lý Quota: Giới hạn số lượng Profile tối đa mà 1 `OPERATOR` được phép mở đồng thời (ví dụ: tối đa 5 profile cùng lúc để tránh quá tải RAM/CPU máy trạm).
- **Tiêu chí nghiệm thu**:
  - Thêm trường `assignedToUserId` và quan hệ User-Profile trong Database.
  - Bộ lọc danh sách profile trên Server Gateway tự động lọc theo `userId` khi người gọi là `OPERATOR`.
  - Giao diện Admin/Manager có modal phân công nhanh (Bulk Assign).

### 🔹 Yêu cầu 1.2: Quản lý Nhóm Độc Lập Theo Phòng Ban (Multi-Tenancy Groups)
- **Mô tả**: `MANAGER` chỉ quản lý các nhóm (Groups) và nhân viên thuộc quyền quản lý của mình.
- **Tiêu chí nghiệm thu**:
  - Phân tách quyền truy cập dữ liệu giữa các Manager (Manager A không xem/sửa profile của Manager B).

---

## 🎯 2. PHÂN HỆ 2: QUẢN TRỊ PROXY THÔNG MINH (SMART PROXY POOL & AUTO-ROTATION)

### 🔹 Yêu cầu 2.1: Kiểm Tra Sức Khỏe Proxy Tự Động (Proxy Health & Latency Cron)
- **Mô tả**: Nâng cấp Background Cron kiểm tra định kỳ trạng thái Proxy (Live/Dead, Ping ms, Quốc gia Geo-IP, ISP).
- **Tiêu chí nghiệm thu**:
  - Tự động cập nhật `ProxyStatus` (`ACTIVE` / `DEAD`) và `latencyMs` vào Database.
  - Cảnh báo trực quan trên giao diện khi tỷ lệ Proxy chết trong Pool vượt quá 20%.

### 🔹 Yêu cầu 2.2: Tự Động Gán & Thay Thế Proxy Khi Khởi Chạy (Auto-Assign & Failover)
- **Mô tả**: Khi người dùng mở Profile:
  - Nếu Proxy được gán đang bị `DEAD`, hệ thống tự động cảnh báo và đề xuất đổi sang Proxy dự phòng cùng quốc gia/khu vực.
  - Hỗ trợ chế độ **Auto-Assign from Pool**: Tự động lấy 1 Proxy sống tốt nhất trong Pool gán cho Profile chưa có Proxy.

### 🔹 Yêu cầu 2.3: Nhập / Xuất Proxy Hàng Loạt Chuẩn Đa Định Dạng
- **Mô tả**: Hỗ trợ nhập danh sách hàng ngàn Proxy với định dạng linh hoạt:
  - `ip:port:user:pass`
  - `protocol://user:pass@ip:port`
  - `ip:port` (Proxy không xác thực)

---

## 🎯 3. PHÂN HỆ 3: TỐI ƯU HÓA BỘ NHỚ & DỮ LIỆU PROFILE (LIFECYCLE & DISK CLEANUP)

### 🔹 Yêu cầu 3.1: Dọn Dẹp Ổ Cứng Tự Động Sau Khi Tắt Profile (Disk Cache Purge)
- **Mô tả**: Sau khi tắt trình duyệt Orbita, tiến trình tự động dọn sạch thư mục rác tạm thời (`Cache`, `Code Cache`, `GPUCache`, `DawnCache`, `Crashpad`) để giải phóng dung lượng ổ cứng trên máy Worker, nhưng giữ nguyên `Default/Cookies` và `Local Storage`.
- **Tiêu chí nghiệm thu**:
  - Dung lượng mỗi profile lưu trên máy trạm giảm từ ~500MB xuống dưới ~15MB.
  - Tốc độ mở lại profile trong những lần sau vẫn nhanh và giữ nguyên phiên đăng nhập.

### 🔹 Yêu cầu 3.2: Xuất / Nhập Cookie Trực Tiếp (Cookie Import/Export Tool)
- **Mô tả**: Cung cấp công cụ Import/Export Cookies đa định dạng (JSON array, Netscape, Base64) trực tiếp trên giao diện và kiểm tra tính hợp lệ của Cookie trước khi nạp vào profile.

---

## 🎯 4. PHÂN HỆ 4: TRẢI NGHIỆM VẬN HÀNH & BÀN LÀM VIỆC (OPERATOR WORKSPACE & BATCH OPS)

### 🔹 Yêu cầu 4.1: Thao Tác Khởi Chạy & Dừng Hàng Loạt (Bulk Launch / Bulk Stop)
- **Mô tả**: Khởi chạy đồng thời nhiều profile với cơ chế **Staggered Delay** (mở cách nhau 2-3 giây) để tránh nghẽn CPU và chống cờ bất thường từ các nền tảng mạng xã hội.
- **Tiêu chí nghiệm thu**:
  - Cho phép chọn nhiều profile và nhấn "Mở hàng loạt (X profile)".
  - Có thanh tiến trình (Progress bar) thể hiện trạng thái khởi chạy từng profile.

### 🔹 Yêu cầu 4.2: Nhật Ký Vận Hành Realtime (Live Session & Audit Logging)
- **Mô tả**: Ghi nhận chính xác:
  - Ai (User nào) mở Profile nào?
  - Mở từ máy Client nào (IP / Hostname)?
  - Thời lượng mở bao lâu và có phát sinh lỗi gì không?
  - Báo cáo thống kê thời gian làm việc của từng Operator theo ngày/tuần.

---

## 🎯 5. PHÂN HỆ 5: ĐÓNG GÓI & TRIỂN KHAI DOANH NGHIỆP (PACKAGING & 1-CLICK DEPLOY)

### 🔹 Yêu cầu 5.1: Docker Compose Triển Khai Server 1-Click
- **Mô tả**: Hoàn thiện file `docker-compose.yml` tích hợp:
  - `PostgreSQL 16`
  - `Backend Gateway Server`
  - `Database Migration & Seeding tự động`

### 🔹 Yêu cầu 5.2: Bộ Cài Windows Setup (.exe / .msi) Tự Động Cập Nhật
- **Mô tả**: Đóng gói bộ cài Electron Desktop bằng `electron-builder` chuẩn Windows:
  - Tự động kiểm tra phiên bản mới từ Server và cập nhật ngầm.
  - Đảm bảo ký code / đóng gói tối ưu tài nguyên.
