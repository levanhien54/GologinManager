# 🔒 Security Architecture (Mô Hình Tập Trung)

> **Mô hình**: 1 Master GoLogin Account + Custom Backend Gateway + Multi-Client App  
> **Nguyên tắc cốt lõi**: **Zero GoLogin API Key ở Client**  
> **Last Updated**: 2026-08-14

---

## 1. Bảng Đánh Giá Mối Đe Dọa & Biện Pháp Phòng Thủ (Threat Model)

| Mối đe dọa (Threat) | Hậu quả tiềm ẩn | Giải pháp phòng thủ bắt buộc |
|---------------------|-----------------|-----------------------------|
| **Lộ GoLogin API Key** | Mất toàn bộ profile, tài khoản GoLogin bị chiếm quyền | **Tuyệt đối không lưu API Key ở Client**. Chỉ lưu duy nhất trên Backend Server (Environment variable / Vault). |
| **Xung đột Cookie (2 người mở 1 profile)** | Bị checkpoint, mất nick Facebook/TikTok, logout chéo | **Session Lock Engine** chặn mở đồng thời; gia hạn bằng Heartbeat 30s. |
| **Client bị hack / Reverse engineering** | Kẻ tấn công decompiled app tìm key | Client chỉ chứa **JWT Token tạm thời** (hết hạn sau 15p), không có secret hệ thống. |
| **Đánh cắp Cookie trên đường truyền** | Bị lộ session mạng xã hội | Toàn bộ giao tiếp Client ↔ Gateway đều qua **HTTPS (TLS 1.3)** và mã hóa payload. |
| **Nhân viên mở profile không được phân quyền** | Nhân viên xem/phá profile của team khác | **RBAC per Profile**: Gateway kiểm tra `ProfilePermission` trước khi cấp Launch Payload. |
| **Lộ thông tin Proxy & Password** | Kẻ xấu lợi dụng proxy của công ty | Password Proxy mã hóa bằng **AES-256-GCM** trong Database; chỉ decrypt khi gửi trong Launch Payload. |

---

## 2. Các Lớp Bảo Mật Chi Tiết

### 2.1 🛡️ Zero-Secret Client Architecture (Tách Control Plane & Data Plane)

Để đảm bảo an toàn tuyệt đối, hệ thống tách biệt nghiêm ngặt giữa Control Plane và Data Plane:

```
 [ GoLogin Cloud API ]
          ▲
          │ (Master Key - HTTPS)
 [ Control Plane / Central Server ]
          │
          │ (Short-lived Task Token / Pre-rendered Profile)
          ▼
   [ Worker Node ]  ──(Launch Local)──>  [ Orbita Browser Binary ]
```

- **Control Plane (Central Server)**: Nơi duy nhất nắm giữ GoLogin Master Key. Đảm nhận việc tạo token công việc ngắn hạn (Task Token), tải cấu hình profile, và đồng bộ dữ liệu sau khi chạy.
- **Data Plane (Worker Node / Client Desktop)**: Nơi cài đặt Orbita binary. Chỉ nhận dữ liệu đã được biên dịch sẵn hoặc thông qua proxy trung gian nội bộ. Tuyệt đối không cho phép máy Worker giao tiếp trực tiếp với GoLogin API.

```
[Kẻ xấu Decompile Client App] ──▶ Chỉ thấy: Mã nguồn React UI + Refine
                                ──▶ KHÔNG CÓ: GoLogin API Key
                                ──▶ KHÔNG CÓ: Database Connection String
                                ──▶ KHÔNG CÓ: Master Secrets
```

- Client chỉ nhận **Ephemeral Launch Payload / Task Token** có giá trị trong một phiên làm việc cụ thể.
- Khi phiên làm việc kết thúc, Client giải phóng toàn bộ dữ liệu tạm thời.

---

### 2.2 🔑 JWT Token Lifecycle

```
┌──────────────────┐               ┌──────────────────┐               ┌──────────────────┐
│   Client Login   │ ──(HTTPS)──▶  │ Backend Gateway  │ ──(Trả về)──▶ │ Access Token     │ (15 phút)
│ (email, password)│               │ (Verify bcrypt)  │               │ Refresh Token    │ (7 ngày)
└──────────────────┘               └──────────────────┘               └──────────────────┘
```

- **Access Token (15 phút)**: Dùng cho mọi request gọi API.
- **Refresh Token (7 ngày)**: Lưu trữ bảo mật trong `electron-store` (được bảo vệ bởi `safeStorage` của OS).
- Khi Access Token hết hạn, Client tự động gọi `/api/v1/auth/refresh` ngầm dưới nền để lấy token mới.

---

### 2.3 🔒 Session Lock & Heartbeat Security

```
1. Client A yêu cầu mở Profile #101
   └── Backend: Kiểm tra DB `session_locks`
       └── Chưa ai mở -> Tạo Lock { userId: "userA", expiresAt: now() + 2min }

2. Trong khi mở Browser:
   └── Client A gửi Heartbeat mỗi 30s -> Backend cập nhật `expiresAt = now() + 2min`

3. Nếu Client B yêu cầu mở Profile #101:
   └── Backend: Thấy Lock của userA còn hiệu lực -> Trả về HTTP 409 Conflict (Từ chối)

4. Khi Client A đóng Browser:
   └── Gửi Stop Session -> Backend xóa Lock -> Profile sẵn sàng cho người khác.

5. Trường hợp rủi ro (Client A cúp điện / crash):
   └── Sau 2 phút không có Heartbeat -> Cron Job tự động xóa Lock mồ côi.
```

---

### 2.4 🔐 Mã Hóa Dữ Liệu Nhạy Cảm Tại Rest (AES-256-GCM)

Mật khẩu Proxy và các thông tin cấu hình nhạy cảm được mã hóa trước khi lưu vào PostgreSQL:

```typescript
// src/backend/utils/crypto.ts
import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const MASTER_KEY = Buffer.from(process.env.DATA_ENCRYPTION_KEY!, 'hex'); // 32 bytes

export function encryptSecret(plainText: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGORITHM, MASTER_KEY, iv);
  
  let encrypted = cipher.update(plainText, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag();

  // Format: iv:authTag:encrypted
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted}`;
}

export function decryptSecret(cipherText: string): string {
  const [ivHex, authTagHex, encrypted] = cipherText.split(':');
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  
  const decipher = crypto.createDecipheriv(ALGORITHM, MASTER_KEY, iv);
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encrypted, 'hex', 'utf8');
  decrypted += decipher.final('utf8');
  return decrypted;
}
```

---

### 2.5 📝 Toàn Vẹn Audit Trail (Audit Logs)

Mọi thao tác thay đổi dữ liệu và khởi chạy session đều được ghi lại vào bảng `audit_logs`:
- **Ai** (User ID, Username, IP Address).
- **Làm gì** (`LAUNCH_PROFILE`, `STOP_PROFILE`, `SYNC_COOKIES`, `UPDATE_PROXY`).
- **Trên đối tượng nào** (Profile ID, Proxy ID).
- **Thời gian** (Timestamp chuẩn UTC).
- **Chi tiết** (Thời lượng phiên chạy, số lượng cookies đồng bộ).
