# Cẩm Nang Xử Lý Sự Cố & Câu Hỏi Thường Gặp (Troubleshooting & Incident FAQ)

> **Cẩm nang khắc phục sự cố kỹ thuật nhanh chóng dành cho đội ngũ vận hành hệ thống GologinManager**

---

## 🚨 NHÓM 1: SỰ CỐ KHÓA PHIÊN & TRÌNH DUYỆT (SESSION & ORBITA)

### ❓ 1. Profile báo lỗi "PROFILE_LOCKED" hoặc "Profile đang được mở bởi máy khác" dù máy đó đã tắt?
- **Nguyên nhân**: Máy trạm bị tắt nguồn đột ngột, sập nguồn hoặc mất mạng trước khi gửi lệnh đóng phiên (Stop Session).
- **Cách khắc phục**:
  - **Cách 1 (Tự động)**: Chờ 2 phút (120 giây). Server có tiến trình `expiredLocksCleanup` tự động giải phóng các khóa không còn nhận được Heartbeat.
  - **Cách 2 (Cưỡng chế mở khóa ngay)**:
    1. Quản lý (Manager/Admin) truy cập vào trang **"Session Monitor"**.
    2. Tìm profile đang bị kẹt trong danh sách.
    3. Bấm nút **"Cưỡng Chế Mở Khóa" (Force Unlock)** để giải phóng phiên ngay lập tức.

---

### ❓ 2. Nhân viên mở profile bị báo lỗi "QUOTA_EXCEEDED" (Vượt quá giới hạn)?
- **Nguyên nhân**: Tài khoản `OPERATOR` đang mở đồng thời từ 10 profile trở lên trên máy trạm.
- **Cách khắc phục**:
  - Hướng dẫn nhân viên kiểm tra các cửa sổ Orbita đang chạy và đóng bớt những profile không cần dùng nữa.
  - Sau khi đóng 1-2 profile, quota sẽ tự động giảm và nhân viên có thể tiếp tục mở profile mới.

---

### ❓ 3. Trình duyệt Orbita không tự động mở lên khi bấm nút "Mở"?
- **Nguyên nhân**:
  1. Chưa tải xong Orbita core trên máy trạm.
  2. Phần mềm diệt virus (Windows Defender) chặn file thực thi `orbita-browser.exe`.
- **Cách khắc phục**:
  - Đảm bảo máy trạm có kết nối Internet ổn định ở lần mở đầu tiên để ứng dụng tự động tải Orbita vào thư mục `%USERPROFILE%/.gologin/browser/`.
  - Thêm thư mục `%USERPROFILE%/.gologin/` vào danh sách ngoại lệ (Exclusions) của Windows Defender / Antivirus.

---

## 🌐 NHÓM 2: SỰ CỐ PROXY & KẾT NỐI MẠNG (NETWORK & PROXY POOL)

### ❓ 4. Khi mở profile xuất hiện lỗi "Proxy Error" hoặc không vào được web?
- **Nguyên nhân**: Proxy được gán cho profile đã hết hạn, bị nhà cung cấp chặn hoặc IP bị die.
- **Cách khắc phục**:
  - Hệ thống đã tích hợp **Auto-Failover**: Server sẽ tự động chọn một proxy sống khác trong cùng quốc gia để thay thế.
  - Nếu toàn bộ kho proxy của quốc gia đó đều bị lỗi, Admin truy cập trang **"Kho Proxy"** -> Bấm **"Kiểm Tra Toàn Bộ"** để lọc lại danh sách và nạp thêm proxy mới bằng nút **"Nhập Đa Định Dạng"**.

---

### ❓ 5. Trình duyệt hiện bảng Popup yêu cầu nhập Username & Password của Proxy?
- **Nguyên nhân**: Không sử dụng cơ chế Proxy Tunneling chuẩn khiến Chromium bật popup mặc định.
- **Cách xử lý của hệ thống**:
  - Ứng dụng Desktop sử dụng thư viện `proxy-chain` để tự động chuyển tiếp (tunneling) qua cổng cục bộ `127.0.0.1:[random_port]`, tự động xác thực ngầm và **hoàn toàn loại bỏ 100% lỗi hiện popup**.

---

## 💾 NHÓM 3: SỰ CỐ DUNG LƯỢNG Ổ CỨNG & DỮ LIỆU (DISK & STORAGE)

### ❓ 6. Ổ đĩa C: của máy trạm bị đầy sau một thời gian nuôi nhiều tài khoản?
- **Nguyên nhân**: Chromium tự động sinh ra hàng chục GB file rác trong các thư mục `Cache`, `Code Cache`, `GPUCache`, `DawnCache`.
- **Cách khắc phục**:
  - Tính năng **Dọn Rác Cache Tự Động (Disk Cache Purge Engine)** của hệ thống sẽ tự động dọn sạch rác sau mỗi lần tắt profile, giảm dung lượng profile từ ~500MB xuống dưới **~15MB** mà vẫn bảo toàn nguyên vẹn 100% Cookies và LocalStorage.
  - Nhân viên có thể tích chọn hàng loạt profile trên Bàn làm việc và bấm nút **"Dọn Rác Cache"** để giải phóng ổ đĩa ngay lập tức.

---

## 🔒 NHÓM 4: BẢO MẬT & SAO LƯU SERVER (SECURITY & BACKUP)

### ❓ 7. Cần làm gì khi muốn chuyển đổi toàn bộ hệ thống sang một máy chủ mới?
1. Chạy lệnh sao lưu trên máy chủ cũ:
   ```bash
   /opt/gologin-manager/scripts/backup-db.sh
   ```
2. Copy file `.sql.gz` mới nhất trong `/var/backups/gologin-db/` và file `.env.production` sang máy chủ mới.
3. Trên máy chủ mới, khởi chạy Docker và nạp dữ liệu:
   ```bash
   docker compose -f docker-compose.prod.yml up -d
   gunzip -c gologin_backup_*.sql.gz | docker exec -i gologin_postgres_prod psql -U gologin_admin -d gologin_db
   ```
4. Toàn bộ tài khoản, phân quyền nhân viên, proxy và cookies sẽ được khôi phục nguyên vẹn 100% trong 2 phút.
