# 🖥️ Hướng Dẫn Cài Đặt & Chạy Hệ Thống (Local Setup)

> **Mô hình**: Backend Gateway Server + Client Desktop App  
> **Last Updated**: 2026-08-14

---

## 1. Yêu Cầu Hệ Thống

| Phần mềm | Phiên bản | Ghi chú |
|----------|:---------:|---------|
| **Node.js** | 22 LTS | Môi trường chạy Backend & Desktop Client |
| **npm** | 10+ | Quản lý gói dependencies |
| **PostgreSQL** | 15–17 | Cơ sở dữ liệu tập trung (Lưu User, Profile, Lock, Log) |
| **Git** | 2.40+ | Quản lý mã nguồn |
| **Hệ điều hành Client** | Windows 10/11 x64 | Chạy ứng dụng Desktop Orbita Browser |

---

## 2. Cài Đặt Từng Bước

### Bước 1: Clone Repository & Cài đặt Dependencies

```bash
git clone <repository-url>
cd GologinManager
npm install
```

---

### Bước 2: Cấu Hình Biến Môi Trường (Environment Files)

#### 2.1 Cấu hình Backend Gateway (`.env` trên Server):

```env
# ─── Database ────────────────────────────────────
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:15433/gologin_manager"

# ─── Master GoLogin Account (Chỉ Server được giữ) ─
GOLOGIN_MASTER_API_KEY="your_master_gologin_api_key_here"
GOLOGIN_API_BASE_URL="https://api.gologin.com"

# ─── JWT Secrets ─────────────────────────────────
JWT_ACCESS_SECRET="super-secret-access-key-minimum-32-chars-length"
JWT_REFRESH_SECRET="super-secret-refresh-key-minimum-32-chars-length"

# ─── Data Encryption (AES-256-GCM) ───────────────
DATA_ENCRYPTION_KEY="<output of: openssl rand -hex 32>" # unique 64-character hex key

# ─── Server Port & Host ──────────────────────────
PORT=4000
HOST="0.0.0.0"
```

#### 2.2 Cấu hình Client Desktop App (`.env.client` trên máy trạm):

```env
# ─── Địa chỉ kết nối Backend Gateway ─────────────
VITE_API_GATEWAY_URL="http://localhost:4000/api/v1"
VITE_APP_ENV="development"
# CHÚ Ý: Client KHÔNG CẦN và KHÔNG ĐƯỢC CÓ Gologin API Key!
```

---

### Bước 3: Khởi Tạo Database & Dữ Liệu Mẫu (Seed)

```bash
# 1. Chạy migrations tạo bảng
npx prisma migrate dev --name init_centralized_db

# 2. Cấp mật khẩu riêng rồi tạo/cập nhật tài khoản Admin
SEED_ADMIN_PASSWORD='<mat-khau-rieng-toi-thieu-12-ky-tu>' npx prisma db seed
```

Seed không có mật khẩu mặc định và sẽ từ chối mật khẩu yếu/quen thuộc. Có thể
đổi email và username bằng `SEED_ADMIN_EMAIL` và `SEED_ADMIN_USERNAME`. Khi
triển khai Docker, dùng service bootstrap được mô tả trong `DEPLOYMENT.md`.

---

### Bước 4: Khởi Chạy Ứng Dụng Trong Môi Trường Development

Mở 2 terminal:

```bash
# Terminal 1: Khởi chạy Backend Gateway Server
npm run dev:server

# Terminal 2: Khởi chạy Client Desktop App (Electron)
npm run dev:desktop
```

Khi mở Desktop App lần đầu:
1. Ứng dụng tự động kiểm tra thư mục `~/.gologin/browser/`.
2. Nếu chưa có Orbita Browser, ứng dụng sẽ tự động tải từ S3 GoLogin (có thanh tiến trình hiển thị trực quan).
3. Đăng nhập bằng tài khoản `admin@company.com` để trải nghiệm đầy đủ các tính năng!

---

## 3. Các Lệnh Thao Tác Thường Dùng

```bash
# ─── Development ─────────────────────────────────
npm run dev:server        # Chạy Gateway Server với nodemon / tsx
npm run dev:desktop       # Chạy Electron Desktop App với Hot Reload

# ─── Database ─────────────────────────────────────
npx prisma studio         # Mở giao diện Web quản lý Database trực quan
npx prisma migrate dev    # Cập nhật schema khi có thay đổi models

# ─── Build & Đóng Gói Bộ Cài Đặt ──────────────────
npm run build:server      # Build code Backend sang dist/
npm run electron:build    # Đóng gói bộ cài đặt Windows (.exe / .msi)
```
