# ADR-001: GoLogin Launch Credential

## Context

The target architecture requires the GoLogin Master API key to remain on the
Gateway. The installed `gologin@3.0.3` SDK, however, requires a token on the
machine that starts Orbita and fetches profile parameters from GoLogin Cloud.
`CleanLaunchPayload` alone is not sufficient for an SDK local launch.

This was re-verified against the official GoLogin documentation on
2026-08-15:

- The [Node.js SDK guide](https://gologin.com/docs/api-reference/sdks/nodejs-sdk)
  marks `token` as required for a local `GL.start()` call.
- The [Local Agent Browser guide](https://gologin.com/docs/cli-tools/local-agent-browser)
  requires `GOLOGIN_TOKEN` for its local `open` command and states that its
  daemon launches Orbita through the official SDK.
- GoLogin documents a [Create dev token endpoint](https://gologin.com/docs/api-reference/user/create-dev-token),
  but the published request accepts only a token name. The documentation does
  not define a profile scope, expiry, or one-time-use constraint. It therefore
  cannot currently satisfy this project's zero-key-on-client requirement.

The installed SDK also calls an undocumented
`profile-params-for-orbita-token` endpoint internally. Depending directly on
an undocumented vendor endpoint would be an unsupported implementation, so it
is not treated as an approved credential exchange.

## Decision: Hybrid Multi-Layer Injection Architecture (Approved)

Sau khi đánh giá các phương án, hệ thống chính thức phê duyệt giải pháp **Hybrid Multi-Layer Injection (Option 1 & Sanitized Direct Injection)** nhằm bảo đảm tuyệt đối nguyên tắc **Zero GoLogin Key on Client Desktop**:

```
┌──────────────────────────────────────────────────────────────────────────────────────────┐
│                      KIẾN TRÚC HYBRID MULTI-LAYER INJECTION (APPROVED)                   │
├──────────────────────────────────────────────────────────────────────────────────────────┤
│ 1. Control Plane (Gateway Server):                                                       │
│    - Sử dụng GoLogin Master API Key để đồng bộ Profile, Proxy, Fingerprint vào Database.  │
│    - Khi nhận yêu cầu khởi chạy: Giải mã proxy, sanitize và tạo `CleanLaunchPayload`.    │
│    - Cấp Task Token tạm thời (TTL: 2 phút, chỉ dùng 1 lần) cho Desktop Client.           │
│                                                                                          │
│ 2. Data Plane (Desktop Client / Worker Node):                                            │
│    - Sử dụng nhân Orbita binary đã tải sẵn từ S3 public bucket qua `downloadBrowser()`.  │
│    - KHÔNG gọi `api.gologin.com` từ Client; khởi chạy Orbita với `CleanLaunchPayload`:   │
│      • Lớp 1 (Chromium Flags): Cấu hình UA, Window Size, Lang, Timezone, WebRTC non-proxy│
│      • Lớp 2 (Local Proxy Tunnel): `proxy-chain` tạo tunnel ngầm xác thực User/Pass      │
│      • Lớp 3 (CDP Cookies): Nạp trực tiếp qua `cdp.send('Network.setCookies')`           │
│      • Lớp 4 (Fingerprint Injection): Apify `fingerprint-injector` override JS context   │
│                                                                                          │
│ 3. Đồng bộ dữ liệu & Dọn dẹp an toàn:                                                    │
│    - Lắng nghe CDP Disconnect / Process Exit -> Gom Cookie mới -> Gửi về Gateway.        │
│    - Xóa sạch toàn bộ thư mục Cache tạm thời (`userDataDir`) sau khi đóng browser.       │
└──────────────────────────────────────────────────────────────────────────────────────────┘
```

## Technical Implementation Plan

1. **Launcher Adapter (`client-injector.service.ts`)**:
   - Sử dụng `proxy-chain` để tạo local proxy tunnel tự động cho các proxy có auth (`http`, `socks5`).
   - Khởi chạy tiến trình Orbita bằng `gologin` SDK / Chrome launcher với các tham số flags sạch từ `CleanLaunchPayload`.
   - Kết nối Chrome DevTools Protocol (CDP) qua WebSocket URL nội bộ `127.0.0.1`.
   - Inject toàn bộ Cookies qua `Network.setCookies` và Fingerprint qua `fingerprint-injector`.

2. **Crash & Process Reconciliation (`shutdown-coordinator.service.ts`)**:
   - Ghi nhận `processIdentity` (PID + StartTime + SessionId) vào file spool mã hóa.
   - Khi Desktop khởi động lại sau sự cố: Quét và thu hồi các session mồ côi, dọn dẹp process cũ trước khi cho phép mở profile mới.

3. **Status & Consequences**:
   - **Status**: **Approved & Active**
   - **Bảo mật**: 100% tuân thủ Zero-Secret tại Client. Không bao giờ gửi GoLogin Master Key xuống máy trạm.
   - **Độc lập**: Client có thể mở profile và tự động hóa ngay cả khi đường truyền lên GoLogin Cloud bị gián đoạn (Local-First).
