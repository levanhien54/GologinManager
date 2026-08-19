# 🏗️ Kiến Trúc Hệ Thống Tập Trung (Centralized Master Architecture)

> **Mô hình**: 1 Master GoLogin Account + Custom Backend API Gateway + Multi-Client Desktop App  
> **Cơ chế trọng tâm**: **Lưu trữ toàn bộ Fingerprint/Proxy/Cookie trên Server -> Làm sạch (Sanitization) -> Inject chuẩn xác vào Browser phía Client khi khởi động**  
> **Status**: Approved theo [kehoach.md](file:///D:/GologinManager/kehoach.md)  
> **Last Updated**: 2026-08-14

---

## 1. Mẫu Kiến Trúc Tổng Quan: Tách Control Plane & Data Plane

Để đảm bảo an toàn, tuyệt đối không cho phép máy Worker giao tiếp trực tiếp với GoLogin API.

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

### Phân Định Trách Nhiệm (Separation of Concerns):
- **Control Plane (Central Server)**: Nơi duy nhất nắm giữ GoLogin Master Key. Đảm nhận việc tạo token công việc ngắn hạn (Task Token), tải cấu hình profile, và đồng bộ dữ liệu sau khi chạy.
- **Data Plane (Worker Node)**: Nơi cài đặt Orbita binary. Chỉ nhận dữ liệu đã được biên dịch sẵn hoặc thông qua proxy trung gian nội bộ.

---

## 2. Tổng Quan Kiến Trúc 3 Tầng & Luồng Dữ Liệu

```
┌────────────────────────────────────────────────────────────────────────┐
│                        1. GOLOGIN CLOUD API                            │
│           (https://api.gologin.com — Backup & Cloud Storage)           │
└──────────────────────────────────▲─────────────────────────────────────┘
                                   │ HTTPS (Master API Key — Chỉ Server giữ)
                                   │ Rate Limiting & Proxy Wrapper
┌──────────────────────────────────┴─────────────────────────────────────┐
│             2. CONTROL PLANE: CUSTOM BACKEND GATEWAY SERVER            │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │  • Master Database: Lưu Full Fingerprints, Proxies, Cookies/State │  │
│  │  • Sanitization Engine: Làm sạch & chuẩn hóa Launch Payload      │  │
│  │  • Session Lock Engine: Chống mở trùng phiên (Heartbeat 30s)     │  │
│  │  • Rate Limiter Queue: Bảo vệ an toàn tuyệt đối GoLogin Account  │  │
│  └──────────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────▲─────────────────────────────────────┘
                                   │ HTTPS (Client JWT Token — Gửi CleanLaunchPayload)
                                   │ Nhận Cookies mới sau khi đóng phiên
┌──────────────────────────────────┴─────────────────────────────────────┐
│               3. DATA PLANE: MULTI-CLIENT DESKTOP APPS / WORKERS       │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │  • Local Downloader: Tự động tải Orbita từ S3 GoLogin            │  │
│  │  • Client Injector Engine:                                       │  │
│  │    1. Inject Chromium Args & Flags (UA, Resolution, WebGL, Fonts)│  │
│  │    2. Inject Proxy Authentication (HTTP/SOCKS5 qua CDP/Args)     │  │
│  │    3. Inject Cookies & LocalStorage qua CDP (Network.setCookies) │  │
│  │  • Lifecycle Hook: Bắt CDP Disconnect -> Gom Cookie gửi về Server│  │
│  └──────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Chi Tiết Quy Trình: Lưu Trữ -> Làm Sạch -> Inject Vào Client

```
  ┌────────────────────────────────────────────────────────────────────┐
  │                    BƯỚC 1: SERVER LƯU TRỮ TOÀN BỘ                  │
  │  Server PostgreSQL lưu chi tiết:                                   │
  │  • Full Fingerprint: UA, Canvas, WebGL, Audio, WebRTC, Fonts, Res  │
  │  • Proxy: Host, Port, Protocol, Username, Password (AES-256)       │
  │  • Cookies & Storage: Danh sách Cookies chuẩn RFC 6265, LocalStorage│
  └─────────────────────────────────┬──────────────────────────────────┘
                                    │
                                    ▼
  ┌────────────────────────────────────────────────────────────────────┐
  │                    BƯỚC 2: SERVER LÀM SẠCH (SANITIZATION)          │
  │  Khi có request POST /start-session:                               │
  │  1. Lọc bỏ toàn bộ GoLogin IDs, Master Secrets nội bộ              │
  │  2. Giải mã Password Proxy                                         │
  │  3. Chuẩn hóa Cookies sang định dạng CDP params                    │
  │  4. Tạo Launch Args hoàn chỉnh cho Chromium                        │
  │  👉 Đóng gói thành: `CleanLaunchPayload`                           │
  └─────────────────────────────────┬──────────────────────────────────┘
                                    │ (Gửi qua HTTPS kèm JWT)
                                    ▼
  ┌────────────────────────────────────────────────────────────────────┐
  │                    BƯỚC 3: CLIENT INJECTION & KHỞI CHẠY            │
  │  Client nhận `CleanLaunchPayload` và thực hiện Inject 3 lớp:       │
  │                                                                    │
  │  [Lớp 1 - Launch Args]:                                            │
  │  • Khởi chạy Orbita với args: --user-agent, --window-size,         │
  │    --proxy-server, --lang, --timezone, --fingerprint-params        │
  │                                                                    │
  │  [Lớp 2 - CDP Protocol Injection]:                                 │
  │  • Kết nối WebSocket CDP (Chrome DevTools Protocol)                │
  │  • Gọi `Network.setCookies(payload.cookies)` nạp toàn bộ Cookie    │
  │  • Gọi `Page.addScriptToEvaluateOnNewDocument` ghi đè Canvas/WebGL │
  │                                                                    │
  │  [Lớp 3 - Proxy Auth Injection]:                                   │
  │  • Xử lý xác thực username/password proxy qua CDP Authenticate     │
  └─────────────────────────────────┬──────────────────────────────────┘
                                    │
                                    ▼
  ┌────────────────────────────────────────────────────────────────────┐
  │                    BƯỚC 4: THEO DÕI VÒNG ĐỜI & ĐỒNG BỘ NGƯỢC       │
  │  • Client gửi Heartbeat 30s để giữ Lock                            │
  │  • Khi tắt browser -> Bắt sự kiện CDP Disconnect                   │
  │  • Trích xuất Cookies mới qua CDP -> Gửi về Server lưu & sync      │
  └────────────────────────────────────────────────────────────────────┘
```

---

## 4. Các Thành Phần Trong `CleanLaunchPayload`

Cấu trúc dữ liệu đã được Server làm sạch và chuẩn hóa trước khi gửi xuống Client:

```typescript
export interface CleanLaunchPayload {
  sessionId: string;
  profileId: string;
  name: string;

  // 1. Cấu hình Flags khởi chạy Chromium
  browserArgs: {
    userAgent: string;
    windowSize: { width: number; height: number };
    locale: string;
    timezone: string;
    webrtcMode: 'disabled' | 'mimic' | 'real';
    webglVendor: string;
    webglRenderer: string;
    extraFlags: string[];
  };

  // 2. Cấu hình Proxy sạch (Đã giải mã)
  proxyConfig: {
    mode: 'http' | 'socks4' | 'socks5' | 'direct';
    serverUrl: string; // ví dụ: "http://103.152.112.25:8080" hoặc "socks5://..."
    auth?: {
      username: string;
      password: string;
    };
  };

  // 3. Danh sách Cookies chuẩn nạp trực tiếp qua CDP
  cookies: Array<{
    name: string;
    value: string;
    domain: string;
    path: string;
    expires?: number;
    httpOnly: boolean;
    secure: boolean;
    sameSite?: 'Strict' | 'Lax' | 'None';
  }>;

  // 4. Dữ liệu LocalStorage ban đầu (nếu có)
  localStorage?: Record<string, Record<string, string>>;
}
```

---

## 5. Nguyên Lý Bảo Mật & Độc Lập Dữ Liệu

1. **Server là nguồn chân lý duy nhất (Single Source of Truth)**:
   - Mọi thông tin về Fingerprint, Proxy và Cookies đều được lưu trữ kiên cố trong PostgreSQL trên Server.
   - Dù GoLogin Cloud có gặp sự cố gián đoạn kết nối, Server nội bộ vẫn có đầy đủ dữ liệu để cấp phát cho Client hoạt động bình thường.
2. **Client hoạt động ở chế độ Stateless (Không lưu trữ vĩnh viễn)**:
   - Sau khi tắt trình duyệt và gửi Cookie về Server, Client xóa sạch thư mục cache tạm thời.
   - Nếu máy trạm bị mất cắp hoặc nhân viên nghỉ việc, trên máy hoàn toàn **không lưu lại thông tin nhạy cảm hay tài khoản mạng xã hội**.
