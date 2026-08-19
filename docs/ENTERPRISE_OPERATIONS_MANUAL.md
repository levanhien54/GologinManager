# Sổ Tay Hướng Dẫn Vận Hành Doanh Nghiệp (Enterprise Operations Manual)

> **Tài liệu chuẩn hóa dành cho Quản trị viên (Admin), Trưởng nhóm (Manager) và Nhân viên vận hành (Operator)**  
> Áp dụng cho hệ thống **GologinManager Enterprise**

---

## 📑 MỤC LỤC
1. [Hướng Dẫn Triển Khai Server Central Gateway (Dành cho Admin)](#1-hướng-dẫn-triển-khai-server-central-gateway)
2. [Cấu Hình Bảo Mật, SSL/HTTPS & Tên Miền](#2-cấu-hình-bảo-mật-sslhttps--tên-miền)
3. [Quản Lý Người Dùng & Phân Quyền Vận Hành](#3-quản-lý-người-dùng--phân-quyền-vận-hành)
4. [Quản Trị Kho Proxy Thông Minh (Smart Proxy Pool)](#4-quản-trị-kho-proxy-thông-minh)
5. [Hướng Dẫn Vận Hành Máy Trạm (Dành Cho Operator)](#5-hướng-dẫn-vận-hành-máy-trạm-operator)
6. [Quy Trình Sao Lưu & Khôi Phục Dữ Liệu (Backup & Disaster Recovery)](#6-quy-trình-sao-lưu--khôi-phục-dữ-liệu)

---

## 1. Hướng Dẫn Triển Khai Server Central Gateway

### 1.1. Yêu Cầu Phần Cứng & Môi Trường Máy Chủ
- **Hệ điều hành khuyến nghị**: Ubuntu 22.04 LTS / 24.04 LTS hoặc Debian 12.
- **Cấu hình tối thiểu**: 2 Core CPU, 4GB RAM, 40GB SSD.
- **Cấu hình khuyến nghị (cho 20-50 máy trạm / 2000+ profile)**: 4 Core CPU, 8GB RAM, 100GB SSD NVMe.
- **Công cụ yêu cầu**: Đã cài đặt Docker Engine và Docker Compose v2.

### 1.2. Các Bước Cài Đặt 1-Click (Quick Deployment)

1. **Clone mã nguồn vào thư mục `/opt/gologin-manager`**:
   ```bash
   git clone <URL_REPO_CỦA_BẠN> /opt/gologin-manager
   cd /opt/gologin-manager
   ```

2. **Khởi tạo file cấu hình môi trường Production**:
   ```bash
   cp .env.production.example .env.production
   nano .env.production
   ```
   *Điền các thông số quan trọng:*
   - `DB_PASSWORD`: Mật khẩu bảo mật cho cơ sở dữ liệu PostgreSQL.
   - `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`: Khóa bí mật (sinh bằng `openssl rand -hex 32`).
   - `DATA_ENCRYPTION_KEY`: Chuỗi 64 ký tự hex dùng mã hóa mật khẩu proxy (sinh bằng `openssl rand -hex 32`).
   - `GOLOGIN_MASTER_API_KEY`: API Key GoLogin Master duy nhất của công ty.

3. **Khởi chạy hệ thống bằng Docker Compose**:
   ```bash
   docker compose -f docker-compose.prod.yml up -d --build
   ```

4. **Kiểm tra trạng thái các dịch vụ**:
   ```bash
   docker compose -f docker-compose.prod.yml ps
   ```
   *Đảm bảo cả 3 dịch vụ `gologin_postgres_prod`, `gologin_gateway_prod`, và `gologin_nginx_prod` đều ở trạng thái `healthy` hoặc `running`.*

---

## 2. Cấu Hình Bảo Mật, SSL/HTTPS & Tên Miền

### 2.1. Cấu Hình Let's Encrypt SSL Miễn Phí (Certbot)
Để kết nối an toàn từ máy trạm nhân viên về Server qua giao thức `https://api.yourdomain.com`:

1. **Cài đặt Certbot trên máy chủ**:
   ```bash
   sudo apt-get update && sudo apt-get install -y certbot python3-certbot-nginx
   ```
2. **Cấp phát chứng chỉ SSL**:
   ```bash
   sudo certbot certonly --standalone -d api.yourdomain.com
   ```
3. **Copy chứng chỉ vào thư mục Docker Nginx**:
   ```bash
   mkdir -p /opt/gologin-manager/docker/nginx/ssl
   cp /etc/letsencrypt/live/api.yourdomain.com/fullchain.pem /opt/gologin-manager/docker/nginx/ssl/cert.pem
   cp /etc/letsencrypt/live/api.yourdomain.com/privkey.pem /opt/gologin-manager/docker/nginx/ssl/key.pem
   ```
4. **Cập nhật Nginx cấu hình SSL và reload**:
   ```bash
   docker compose -f docker-compose.prod.yml restart nginx
   ```

---

## 3. Quản Lý Người Dùng & Phân Quyền Vận Hành

### 3.1. Các Cấp Bậc Người Dùng (4-Tier RBAC)
| Vai Trò | Quyền Hạn | Phạm Vi Sử Dụng |
|---|---|---|
| **ADMIN** | Toàn quyền hệ thống: Quản lý user, cài đặt Master API Key, cấu hình Proxy, xem toàn bộ log, phân quyền profile, bỏ qua quota. | Quản trị viên kỹ thuật / Chủ doanh nghiệp. |
| **MANAGER** | Quản lý profile của team, gán quyền profile cho Operator, xem Live Session Monitor, force unlock session, xuất báo cáo KPI Excel. | Trưởng nhóm / Leader vận hành. |
| **OPERATOR** | Chỉ nhìn thấy và vận hành các profile được phân công trong tab "Bàn Làm Việc Nhân Viên", giới hạn mở tối đa 10 profile cùng lúc. | Nhân viên trực tiếp nuôi/chăm sóc tài khoản. |
| **VIEWER** | Chỉ xem thống kê và danh sách, bị vô hiệu hóa toàn bộ nút khởi chạy trình duyệt. | Khách xem / Thực tập sinh. |

### 3.2. Quy Trình Tạo Tài Khoản Nhân Viên & Gán Profile
1. Đăng nhập với quyền `ADMIN` -> Vào mục **"Quản Lý Nhân Viên"**.
2. Bấm **"Thêm nhân viên mới"** -> Nhập Username, Email, Mật khẩu và chọn Role là `OPERATOR`.
3. Chuyển sang mục **"Danh Sách Profile"**:
   - Chọn các profile cần giao cho nhân viên (dùng checkbox hoặc chọn cả nhóm).
   - Trên thanh công cụ nổi, bấm nút **"Phân Quyền"** (màu tím).
   - Chọn tên nhân viên vừa tạo, tích chọn *Quyền Khởi Chạy (canLaunch)* và bấm **"Gán Quyền"**.
4. Khi nhân viên đăng nhập vào máy trạm, họ sẽ thấy ngay các profile này trong tab **"Bàn Làm Việc Nhân Viên"**.

---

## 4. Quản Trị Kho Proxy Thông Minh

### 4.1. Quy Chuẩn Định Dạng Khi Nhập Proxy Hàng Loạt
Hệ thống hỗ trợ nhập tự động nhiều định dạng thông dụng:
1. `host:port:username:password:country` (Ví dụ: `103.152.112.25:8080:user1:pass1:US`)
2. `socks5://user:pass@host:port` hoặc `http://user:pass@host:port`
3. `host:port` (Proxy mở không cần mật khẩu)

### 4.2. Cơ Chế Auto-Failover Khi Proxy Lỗi
- Hệ thống tự động đo Ping (ms) định kỳ.
- Nếu tỷ lệ Proxy `DEAD` trong kho vượt quá **20%**, hệ thống hiển thị ngay banner cảnh báo màu vàng trên màn hình.
- Khi nhân viên mở một profile có proxy bị `DEAD`, Server tự động chọn một proxy sống (`ACTIVE`) có ping thấp nhất cùng quốc gia để thay thế ngay trong phiên làm việc đó mà không làm gián đoạn công việc của nhân viên.

---

## 5. Hướng Dẫn Vận Hành Máy Trạm (Operator)

### 5.1. Cài Đặt Ứng Dụng Desktop Client
1. Tải file `GologinManager-Setup-1.0.0.exe` được Quản trị viên cung cấp.
2. Chạy file cài đặt. Ứng dụng sẽ tự động tạo icon trên Desktop.
3. Lần đầu mở app:
   - Điền Gateway Server URL: `https://api.yourdomain.com` (hoặc IP mạng nội bộ của công ty).
   - Đăng nhập bằng Username & Mật khẩu được cấp.

### 5.2. Mở So-Le Hàng Loạt (Staggered Launch)
1. Trong tab **"Bàn Làm Việc Nhân Viên"**, tích chọn các profile cần mở (ví dụ: 5 profile).
2. Bấm nút **"Mở So-Le"**:
   - Chọn thời gian giãn cách (Khuyến nghị: **2.5 giây**).
   - Bấm **"Bắt Đầu Khởi Chạy"**.
   - Theo dõi thanh tiến trình cho đến khi tất cả các cửa sổ trình duyệt Orbita được mở thành công.

### 5.3. Tự Động Dọn Dẹp Bộ Nhớ Đệm (Disk Cache Cleanup)
- Sau khi đóng các profile, hệ thống tự động dọn sạch rác cache của trình duyệt để máy tính không bị đầy ổ C:.
- Nhân viên có thể chủ động chọn các profile và bấm **"Dọn Rác Cache"** trên thanh công cụ để giải phóng hàng GB dung lượng ngay lập tức.

---

## 6. Quy Trình Sao Lưu & Khôi Phục Dữ Liệu

### 6.1. Thiết Lập Tự Động Sao Lưu Hàng Ngày (Crontab)
Trên máy chủ Linux, mở crontab:
```bash
sudo crontab -e
```
Thêm dòng sau để tự động sao lưu lúc **02:00 sáng mỗi ngày**:
```cron
0 2 * * * /opt/gologin-manager/scripts/backup-db.sh >> /var/log/gologin_backup.log 2>&1
```

### 6.2. Khôi Phục Dữ Liệu Từ File Sao Lưu (Disaster Recovery)
Khi cần khôi phục lại dữ liệu sang máy chủ mới:
```bash
# Giải nén và nạp vào database
gunzip -c /var/backups/gologin-db/gologin_backup_YYYYMMDD_HHMMSS.sql.gz | docker exec -i gologin_postgres_prod psql -U gologin_admin -d gologin_db
```
