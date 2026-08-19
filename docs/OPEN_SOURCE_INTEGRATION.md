# 🔗 Tích Hợp Dự Án Mã Nguồn Mở (Mở Rộng Toàn Diện v2.0)

> **Mục tiêu**: Tối đa hóa việc tích hợp các thư viện & framework mã nguồn mở đỉnh cao (Battle-tested Open-Source Projects) phục vụ:
> - **Lưu trữ & Làm sạch (Sanitization) Fingerprint, Proxy, Cookie trên Server**.
> - **Inject Fingerprint & Proxy tự động, không lỗi xác thực trên Client**.
> - **Chống bị GoLogin chặn (Rate Limit Queue) & Chống Antidetect Detection**.  
> **Last Updated**: 2026-08-14

---

## 1. Bảng Tổng Hợp 20 Gói Mã Nguồn Mở Cốt Lõi (Zero-Reinvention Matrix)

| # | Hạng mục / Chức năng | Dự án Open Source | Đơn vị / Tác giả | Vai trò & Giá trị mang lại |
|---|----------------------|-------------------|------------------|-----------------------------|
| 1 | **Fingerprint Injection** | **`fingerprint-injector`** | Apify / Crawlee | Inject chuẩn xác 50+ thông số Fingerprint vào Puppeteer/Orbita |
| 2 | **Proxy Auth Tunneling** | **`proxy-chain`** | Apify | Tạo local tunnel giải quyết triệt để lỗi proxy có user/pass trên Chromium |
| 3 | **Anti-Detection Stealth** | **`puppeteer-extra-plugin-stealth`** | Berstend | Ẩn `navigator.webdriver`, fix WebGL/Canvas spoofing |
| 4 | **Cookie Sanitization** | **`tough-cookie`** + **`set-cookie-parser`** | Salesforce / npm | Chuẩn hóa, parse và serialize Cookie đúng chuẩn RFC 6265 / CDP |
| 5 | **Rate Limit Queue Server** | **`p-queue`** | Sindre Sorhus | Hàng đợi giới hạn 30 req/phút, bảo vệ GoLogin Master Key |
| 6 | **Admin & RBAC Core** | **Refine** (`@refinedev/core`) | RefineDev (30k⭐) | CRUD hooks, Auth JWT, RBAC 4 roles, Audit log, i18n |
| 7 | **Visual Workflow Studio** | **React Flow** (`@xyflow/react`) | xyflow (26k⭐) | Trình dựng kịch bản automation kéo thả node graph |
| 8 | **Background Job & Cron** | **Graphile Worker** | Graphile | Queue chạy trên PostgreSQL, Transactional, Auto Stale Lock cleanup |
| 9 | **Desktop App Shell** | **`electron-vite`** | alex8088 | HMR siêu tốc, cấu hình bảo mật Electron sẵn |
| 10| **UI Component System** | **Shadcn/ui** + **Radix UI** | shadcn (80k⭐) | Bộ 40+ accessible UI components |
| 11| **Data Virtualization** | **`@tanstack/react-virtual`** | TanStack | Cuộn mượt 10,000+ profiles không drop frame |
| 12| **CSV Import/Export** | **`papaparse`** | mholt | Parse CSV dung lượng lớn siêu tốc |
| 13| **Excel Import/Export** | **`exceljs`** | exceljs | Xuất/nhập file Excel (.xlsx) chuẩn định dạng |
| 14| **In-App Code IDE** | **Monaco Editor** | Microsoft | Trình viết script TypeScript chuẩn VS Code |
| 15| **Analytics Charts** | **Recharts** | recharts (24k⭐) | Biểu đồ trạng thái profile, proxy health, task success |
| 16| **Proxy Testing Agent** | **`socks-proxy-agent`** + **`http-proxy-agent`** | TooTallNate | Đo độ trễ proxy SOCKS/HTTP đa luồng |
| 17| **Local Desktop Cache** | **`electron-store`** | Sindre Sorhus | Lưu trữ preferences desktop không query DB |
| 18| **Desktop Logging** | **`electron-log`** | megahertz | Tự động log rotation ra file, gom log renderer |
| 19| **Icons & Animation** | **`lucide-react`** + **`framer-motion`** | Lucide / Motion | Icons hiện đại, micro-animations mượt mà |
| 20| **Toast Notifications** | **`sonner`** | emilkowalski | Toasts hiện đại, responsive |

---

## 2. Chi Tiết Các Thư Viện Mới Bổ Sung Cho Quy Trình Sanitization & Injection

---

### 2.1 🧬 `fingerprint-injector` (Apify) — Tự Động Inject Fingerprint Đa Tầng

| | Chi tiết |
|---|---------|
| **Repo** | [github.com/apify/fingerprint-suite](https://github.com/apify/fingerprint-suite) |
| **npm** | `fingerprint-injector` |
| **License** | Apache-2.0 |
| **Vai trò** | Inject toàn bộ Fingerprint (UserAgent, Screen, WebGL, Audio, Battery, Fonts, Languages, Permissions) vào Browser |

#### Vấn đề giải quyết:
Thay vì phải tự viết hàng trăm dòng code JavaScript inject qua `page.evaluateOnNewDocument` (dễ bị website phát hiện hoặc thiếu thuộc tính), `fingerprint-injector` là thư viện mã nguồn mở chuyên dụng số 1 thế giới để nạp fingerprint vào Puppeteer mà không để lại bất kỳ dấu vết can thiệp (zero leak).

```typescript
// src/desktop/services/fingerprint-inject.helper.ts
import { fingerprintInjector } from 'fingerprint-injector';
import type { Page } from 'puppeteer-core';

export async function applyFingerprintToPage(page: Page, fingerprintData: any) {
  // Tự động inject và spoofing toàn bộ thông số WebGL, Canvas, Audio, Navigator
  await fingerprintInjector.attachFingerprintToPuppeteer(page, {
    fingerprint: fingerprintData,
  });
  console.log('[FingerprintInjector] Đã nạp Fingerprint thành công!');
}
```

---

### 2.2 🛡️ `proxy-chain` (Apify) — Giải Quyết Triệt Để Lỗi Proxy Auth Trên Chromium

| | Chi tiết |
|---|---------|
| **Repo** | [github.com/apify/proxy-chain](https://github.com/apify/proxy-chain) |
| **npm** | `proxy-chain` |
| **License** | Apache-2.0 |
| **Vai trò** | Tạo Proxy Tunnel cục bộ, loại bỏ hoàn toàn lỗi popup đòi user/pass của Chromium |

#### Vấn đề giải quyết:
Chromium/Orbita **không hỗ trợ** nạp trực tiếp Proxy có Username/Password qua tham số dòng lệnh `--proxy-server=http://user:pass@host:port`. Cách dùng `page.authenticate()` của CDP hay bị lỗi khi tải favicon hoặc web worker ban đầu.

`proxy-chain` giải quyết bằng cách:
1. Tạo 1 local proxy server tạm thời trên máy trạm: `http://127.0.0.1:random_port`.
2. Chuyển tiếp lưu lượng (forward) và tự động gắn header xác thực tới Proxy thực tế (upstream proxy).
3. Khi đóng profile, local proxy tự động đóng -> **An toàn, mượt mà 100% không bao giờ gặp popup hỏi mật khẩu**.

```typescript
// src/desktop/services/proxy-tunnel.service.ts
import proxyChain from 'proxy-chain';

export class ProxyTunnelService {
  /**
   * Tạo tunnel cục bộ cho Proxy có User/Pass
   */
  static async createLocalTunnel(proxyConfig: { host: string; port: number; username?: string; password?: string; protocol: string }): Promise<{ anonymizedUrl: string; close: () => Promise<void> }> {
    const auth = proxyConfig.username && proxyConfig.password
      ? `${encodeURIComponent(proxyConfig.username)}:${encodeURIComponent(proxyConfig.password)}@`
      : '';
    const upstreamUrl = `${proxyConfig.protocol.toLowerCase()}://${auth}${proxyConfig.host}:${proxyConfig.port}`;

    // Tạo local unauthenticated proxy URL
    const anonymizedUrl = await proxyChain.anonymizeProxy(upstreamUrl);
    // Ví dụ trả về: http://127.0.0.1:54321

    return {
      anonymizedUrl,
      close: async () => {
        await proxyChain.closeAnonymizedProxy(anonymizedUrl, true);
      },
    };
  }
}
```

---

### 2.3 🍪 `tough-cookie` + `set-cookie-parser` — Chuẩn Hóa & Làm Sạch Cookies

| | Chi tiết |
|---|---------|
| **npm** | `tough-cookie`, `set-cookie-parser` |
| **License** | BSD-3-Clause / MIT |
| **Vai trò** | Parse, validate, làm sạch và serialize Cookie đúng chuẩn RFC 6265 |

```typescript
// src/backend/services/cookie-sanitizer.service.ts
import { Cookie, CookieJar } from 'tough-cookie';

export class CookieSanitizerService {
  static sanitizeForCdp(rawCookies: any[]): any[] {
    const jar = new CookieJar();

    return rawCookies.map((c) => {
      // Chuẩn hóa SameSite và HttpOnly
      return {
        name: String(c.name).trim(),
        value: String(c.value),
        domain: c.domain.startsWith('.') ? c.domain : `.${c.domain}`,
        path: c.path || '/',
        expires: c.expires || c.expirationDate || Math.floor(Date.now() / 1000) + 86400 * 30,
        httpOnly: Boolean(c.httpOnly),
        secure: Boolean(c.secure),
        sameSite: ['Strict', 'Lax', 'None'].includes(c.sameSite) ? c.sameSite : 'Lax',
      };
    }).filter(c => c.name && c.domain);
  }
}
```

---

### 2.4 🚦 `p-queue` — Hàng Đợi Rate Limiter Chống Bị GoLogin Chặn

| | Chi tiết |
|---|---------|
| **Repo** | `sindresorhus/p-queue` — 4k+ ⭐ |
| **npm** | `p-queue` |
| **License** | MIT |
| **Vai trò** | Điều phối lưu lượng gọi GoLogin Cloud API trên Backend Gateway |

```typescript
// src/backend/services/rate-limiter.service.ts
import PQueue from 'p-queue';

export const gologinApiQueue = new PQueue({
  concurrency: 1,       // Xử lý tuần tự từng request
  interval: 2000,       // Giãn cách tối thiểu 2 giây giữa mỗi request
  intervalCap: 1,       // Tối đa 30 requests / phút
});
```

---

## 3. Kiến Trúc Tích Hợp Toàn Diện (Full Integrated Stack)

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        CUSTOM BACKEND GATEWAY SERVER                                   │
│  • Storage: PostgreSQL (Prisma) ── Full Fingerprint + Encrypted Proxy + Cookies        │
│  • Cookie Engine: `tough-cookie` + `set-cookie-parser`                                 │
│  • Rate Limiter Queue: `p-queue` (Max 30 req/min -> Bảo vệ Master Key)                │
│  • Task Worker & Cron: `graphile-worker` (Auto cleanup stale locks)                    │
└───────────────────────────────────┬────────────────────────────────────────────────────┘
                                    │ HTTPS (Client JWT) ── Gửi CleanLaunchPayload
                                    ▼
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        CLIENT DESKTOP APP (Electron)                                   │
│  • Proxy Tunneling: `proxy-chain` (Tạo local tunnel giải quyết triệt để auth)          │
│  • Fingerprint Injector: `fingerprint-injector` + `puppeteer-extra-plugin-stealth`      │
│  • Visual Workflow Studio: `@xyflow/react` (React Flow)                                │
│  • Admin UI & RBAC: Refine (`@refinedev/core`) + `shadcn/ui`                           │
│  • Data Grid Virtualization: `@tanstack/react-virtual`                                 │
│  • Data Import/Export: `papaparse` + `exceljs`                                         │
│  • Local Storage & Logs: `electron-store` + `electron-log`                             │
└────────────────────────────────────────────────────────────────────────────────────────┘
```
