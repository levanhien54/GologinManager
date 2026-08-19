# 🤖 Quy Tắc Viết Code Dành Cho AI Agents (Bảo Vệ GoLogin & Chuẩn Công Nghiệp)

> **Phiên bản**: 4.0 (Server Storage, Payload Sanitization & Client Injection Architecture)  
> **Áp dụng cho**: Mọi AI Agent / LLM khi sinh mã nguồn cho dự án GologinManager  
> **Mục tiêu**: Đảm bảo lưu trữ toàn bộ Fingerprint/Proxy/Cookies trên Server, làm sạch (Sanitization) thành CleanLaunchPayload và inject chuẩn xác vào Orbita Browser phía Client qua CDP  
> **Last Updated**: 2026-08-14

---

## 1. 🏛️ Mẫu Kiến Trúc Tổng Quan: Tách Control Plane & Data Plane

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

- **Control Plane (Central Server)**: Nơi duy nhất nắm giữ GoLogin Master Key. Đảm nhận việc tạo token công việc ngắn hạn (Task Token), tải cấu hình profile, và đồng bộ dữ liệu sau khi chạy.
- **Data Plane (Worker Node)**: Nơi cài đặt Orbita binary. Chỉ nhận dữ liệu đã được biên dịch sẵn hoặc thông qua proxy trung gian nội bộ.

---

## 2. 🛡️ 7 Quy Tắc Vàng Bắt Buộc

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                   7 NGUYÊN TẮC BẢO VỆ GOLOGIN & INJECT DỮ LIỆU CHUẨN XÁC               │
│                                                                                        │
│  1. ZERO CLIENT KEY    : Client tuyệt đối không gọi api.gologin.com.                   │
│  2. SERVER MASTER STORE: Server lưu trữ TOÀN BỘ Fingerprint, Proxy và Cookies.         │
│  3. SANITIZATION       : Server làm sạch payload (CleanLaunchPayload) trước khi gửi.   │
│  4. MULTI-LAYER INJECT : Client inject Flags, Proxy Auth và Cookies qua CDP khi mở.   │
│  5. LOCAL-FIRST READ   : Đọc danh sách Profile từ PostgreSQL nội bộ.                   │
│  6. RATE LIMIT QUEUE   : Mọi request lên GoLogin Cloud phải qua Hàng đợi (Max 30/phút).│
│  7. SESSION LOCK & DIFF: Khóa phiên chống mở trùng và chỉ sync Cookie khi có thay đổi. │
└────────────────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. 💻 Quy Trình Sanitization & Multi-Layer Injection

### 3.1 Backend Gateway (Sanitization)
1. Lấy thông tin `Profile` và `Proxy` từ PostgreSQL.
2. Lọc bỏ toàn bộ GoLogin Cloud metadata nhạy cảm.
3. Giải mã mật khẩu Proxy bằng `AES-256-GCM`.
4. Chuẩn hóa Cookies sang mảng định dạng CDP (`name`, `value`, `domain`, `path`, `httpOnly`, `secure`, `sameSite`).
5. Trả về `CleanLaunchPayload` cho Client.

### 3.2 Client Desktop App (Injection khi khởi chạy)
1. **Lớp 1 (Chromium Flags)**: Nạp `--user-agent`, `--window-size`, `--proxy-server`, `--lang`, `--tz` vào tham số khởi chạy của Orbita.
2. **Lớp 2 (CDP Cookies)**: Kết nối WebSocket DevTools, gọi `cdp.send('Network.setCookies', { cookies })`.
3. **Lớp 3 (Proxy Auth)**: Gọi `page.authenticate({ username, password })` để tự động điền tài khoản proxy.
4. **Lớp 4 (Canvas/WebGL Spoofing)**: Sử dụng `page.evaluateOnNewDocument` để override các thuộc tính WebGL renderer & vendor.

---

## 4. 📦 Danh Mục 16 Gói Mã Nguồn Mở Bắt Buộc Sử Dụng

| Thành phần | Gói mã nguồn mở PHẢI DÙNG | CẤM tự viết |
|------------|---------------------------|-------------|
| **CRUD Data Tables** | Refine `useTable` + Shadcn DataTable | Tự code `useState` load danh sách |
| **Forms & Input** | Refine `useForm` + `react-hook-form` + `zod` | Tự viết `onChange` và regex validate |
| **Auth & RBAC** | Refine `authProvider` + `accessControlProvider` | Custom Auth Context, `if (role === 'admin')` |
| **Visual Workflow** | React Flow (`@xyflow/react`) | Tự vẽ Canvas, custom SVG lines |
| **Background Jobs & Cron** | Graphile Worker (PostgreSQL queue) | `setTimeout`, `setInterval`, `node-cron` |
| **Browser Engine** | `gologin` SDK + `puppeteer-core` | Custom Axios client gọi API GoLogin |
| **Proxy Agents & Testing** | `socks-proxy-agent` + `http-proxy-agent` | Raw net.Socket TCP checker |
| **Data Virtualization** | `@tanstack/react-virtual` | Tự tính toán window scroll |
| **Data Import/Export** | `papaparse` (CSV) + `exceljs` (XLSX) | Tự parse string bằng split/regex |
| **Code Editor** | Monaco Editor (`@monaco-editor/react`) | Custom `<textarea>` |
| **Analytics Charts** | Recharts | Tự vẽ SVG biểu đồ |
| **Desktop Local Storage** | `electron-store` | Tự đọc/ghi file `config.json` |
| **Logging ra File** | `electron-log` | `console.log`, tự viết fs.appendFile |

---

## 5. 📋 Checklist Trước Khi Merge Code

- [ ] **Full Storage on Server**: PostgreSQL lưu trữ đầy đủ `fingerprintRaw`, `cachedCookies`, `cachedLocalStorage`, `cookieHash`.
- [ ] **Sanitized Payload**: `CleanLaunchPayload` được làm sạch, không để lộ secrets.
- [ ] **CDP Injection Complete**: Client nạp đầy đủ Flags, Cookies và Proxy Auth qua CDP trước khi người dùng tương tác.
- [ ] **Zero Key Leak**: Không có GoLogin API Key ở Client.
- [ ] **Rate Limiter Protected**: Mọi request lên GoLogin Cloud đi qua Queue 30 req/phút.
- [ ] **Session Lock Active**: Kiểm tra Lock và gửi Heartbeat 30s.
