# 📖 GologinManager Enterprise — REST API Reference

Tài liệu tham chiếu toàn bộ 8 nhóm REST Endpoints trên Backend Gateway Server (`http://localhost:4000/api/v1`).

---

## 1. Xác Thực & Người Dùng (Auth & Users)

### `POST /api/v1/auth/login`
- **Mô tả**: Đăng nhập bằng Email/Password, trả về Access Token (15m) và Refresh Token (7d).
- **Request Body**:
  ```json
  {
    "email": "admin@gologinmanager.local",
    "password": "Admin@123456"
  }
  ```

### `GET /api/v1/users`
- **Mô tả**: Lấy danh sách toàn bộ nhân viên và phân quyền RBAC (yêu cầu role `ADMIN` / `MANAGER`).

### `POST /api/v1/users`
- **Mô tả**: Tạo tài khoản nhân viên mới kèm băm mật khẩu `bcryptjs` (salt=12).

---

## 2. Quản Lý Profiles & Khởi Chạy (Profiles)

### `GET /api/v1/profiles`
- **Mô tả**: Đọc danh sách Profile từ cơ sở dữ liệu nội bộ (Local-First Read).
- **Query Parameters**: `status`, `tag`, `groupId`, `search`.

### `POST /api/v1/profiles`
- **Mô tả**: Tạo Profile mới với Fingerprint sinh tự động chuẩn công nghiệp.

### `POST /api/v1/profiles/:id/start-session`
- **Mô tả**: Yêu cầu mở Profile, tạo Session Lock (2 phút lease) và cấp `CleanLaunchPayload`.
- **Response**:
  ```json
  {
    "success": true,
    "sessionId": "ses_123456",
    "launchPayload": {
      "sessionId": "ses_123456",
      "profileId": "prof_123",
      "browserArgs": { ... },
      "proxyConfig": { ... },
      "cookies": [ ... ]
    }
  }
  ```

### `PUT /api/v1/profiles/:id/heartbeat`
- **Mô tả**: Gia hạn Session Lock thêm 2 phút (gửi định kỳ mỗi 30s từ client).

### `POST /api/v1/profiles/:id/stop-session`
- **Mô tả**: Đóng phiên, mở khóa Profile và thu thập Cookie mới về lưu trữ tại PostgreSQL.

### `POST /api/v1/profiles/batch-start` & `POST /api/v1/profiles/batch-stop`
- **Mô tả**: Mở hoặc dừng hàng loạt profiles cùng lúc.

---

## 3. Quản Lý Proxy & Sức Khỏe Pool (Proxies)

### `GET /api/v1/proxies`
- **Mô tả**: Lấy danh sách Proxy Pool kèm trạng thái `ACTIVE` / `DEAD` và `latencyMs`.

### `POST /api/v1/proxies`
- **Mô tả**: Thêm Proxy mới (mật khẩu được mã hóa tự động bằng `AES-256-GCM`).

### `POST /api/v1/proxies/:id/check`
- **Mô tả**: Đo độ trễ round-trip và kiểm tra IP của 1 proxy.

### `POST /api/v1/proxies/check-all`
- **Mô tả**: Kích hoạt kiểm tra toàn bộ Proxy Pool đa luồng.

---

## 4. Tự Động Hóa & Kịch Bản (Automation Tasks)

### `GET /api/v1/tasks`
- **Mô tả**: Lấy danh sách task tự động hóa và lịch sử thực thi.

### `POST /api/v1/tasks`
- **Mô tả**: Tạo task mới và nạp vào hàng đợi Graphile Worker trên PostgreSQL.

### `POST /api/v1/tasks/:id/run`
- **Mô tả**: Kích hoạt thực thi task ngay lập tức trên máy trạm.

---

## 5. Thư Mục Nhóm (Profile Groups)

### `GET /api/v1/groups`
- **Mô tả**: Lấy danh sách thư mục nhóm phân loại profiles.

### `POST /api/v1/groups`
- **Mô tả**: Tạo thư mục nhóm mới kèm màu sắc nhận diện.

---

## 6. Nhật Ký Hệ Thống (Audit Logs)

### `GET /api/v1/audit-logs`
- **Mô tả**: Truy vấn toàn bộ lịch sử thao tác của nhân viên (phân trang, bộ lọc hành động, tìm kiếm).

---

## 7. Cổng Đồng Bộ GoLogin Cloud (Cloud Sync)

### `POST /api/v1/sync/pull`
- **Mô tả**: Đồng bộ profiles từ GoLogin Cloud về PostgreSQL cục bộ qua Rate Limiter Queue (`p-queue` Max 30 req/phút).

### `POST /api/v1/sync/push/:id`
- **Mô tả**: Xếp phiên bản cookie mới nhất của Profile vào transactional outbox; Graphile Worker mới là thành phần gửi lên GoLogin Cloud.
- **Phản hồi `202 Accepted`**: `{ "success": true, "queued": true, "cookiesQueued": 12, "jobDispatched": true, "queueAuditId": "..." }`.
- `queued` xác nhận outbox đã được lưu bền vững. `jobDispatched` chỉ xác nhận job tức thời đã được gửi tới Graphile Worker; nếu là `false`, worker định kỳ vẫn tiếp tục giao hàng.

---

## 8. Chẩn Đoán Sức Khỏe Hệ Thống (System Health)

### `GET /api/v1/health`
- **Mô tả**: Health check endpoint trả về trạng thái hoạt động của Backend Gateway.
