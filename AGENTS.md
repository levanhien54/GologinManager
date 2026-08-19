# GologinManager — Universal AI Agent Guidelines (Codex, Claude Code & LLM Rules)

<!--
  UNIVERSAL AI AGENT INSTRUCTION FILE
  Target AI Models & Tools:
  - Claude Code (Anthropic CLI / Claude 3.5 / 3.7)
  - OpenAI Codex / GPT-4o / o1 / o3-mini (Cursor, GitHub Copilot)
  - Google Gemini (Antigravity IDE, Gemini CLI)
  - Auto-discovered via: AGENTS.md, CLAUDE.md, .cursorrules
-->

> **BẮT BUỘC VÀ BẤT BIẾN**: Tài liệu này áp dụng cho **mọi AI Agent / LLM** khi đọc, phân tích và sinh mã nguồn cho dự án GologinManager.
> **Nguyên tắc tối cao**: Zero-Reinvention (Tận dụng 20 gói Open Source đã chọn) & Anti-Blocking Architecture (Bảo vệ tuyệt đối GoLogin Master Account).

---

## ⚡ Quick Commands Reference (Dành cho Claude Code & CLI Agents)

```bash
# Development
npm run dev:server          # Khởi chạy Backend Gateway Server (Port 4000)
npm run dev:desktop         # Khởi chạy Electron Desktop Client (Renderer + Main)

# Database & Migrations
npx prisma migrate dev      # Áp dụng migration mới vào PostgreSQL
npx prisma db seed          # Nạp dữ liệu mẫu ban đầu (Admin user, Groups)
npx prisma studio           # Mở GUI quản lý Database

# Code Quality & Tests
npm run lint                # Chạy ESLint kiểm tra cú pháp (0 warning policy)
npm run typecheck           # Kiểm tra TypeScript static types (tsc --noEmit)
npm test                    # Chạy toàn bộ Unit & Integration tests với Vitest

# Build & Deployment
docker compose up -d        # Triển khai Backend Gateway + PostgreSQL 1-click
npm run electron:build      # Đóng gói bộ cài Windows Setup (.exe / .msi)
```

---

## 🔴 7 ĐIỀU RĂN BẮT BUỘC ĐỂ TRÁNH BỊ GOLOGIN CHẶN

```
╔════════════════════════════════════════════════════════════════════════════════════════════╗
║                   🔴 7 ĐIỀU RĂN BẮT BUỘC ĐỂ TRÁNH BỊ GOLOGIN CHẶN                         ║
╠════════════════════════════════════════════════════════════════════════════════════════════╣
║ 1. ZERO KEY Ở CLIENT: Client Desktop TUYỆT ĐỐI KHÔNG chứa GoLogin API Key.                 ║
║ 2. SERVER MASTER STORE: Server lưu trữ TOÀN BỘ Fingerprint, Proxy và Cookies phiên bản mới.║
║ 3. SANITIZATION: Server làm sạch payload (CleanLaunchPayload) trước khi gửi xuống Client.  ║
║ 4. MULTI-LAYER INJECTION: Client inject Flags, Proxy Auth và Cookies qua CDP khi mở Orbita.║
║ 5. LOCAL-FIRST READ: Đọc danh sách Profile từ PostgreSQL nội bộ, KHÔNG gọi GoLogin Cloud.  ║
║ 6. RATE LIMITER QUEUE: Mọi request lên GoLogin Cloud phải qua Hàng đợi (Max 30 req/phút).  ║
║ 7. SESSION LOCK & DIFF: Khóa phiên chống mở trùng và chỉ sync Cookie khi có thay đổi thực.║
╚════════════════════════════════════════════════════════════════════════════════════════════╝
```

---

## 📦 BẮT BUỘC DÙNG 20 GÓI MÃ NGUỒN MỞ (ZERO-REINVENTION)

Mọi AI Agent **NGHIÊM CẤM** tự viết lại các chức năng đã có trong 20 thư viện sau:

| Khi cần làm | BẮT BUỘC DÙNG | NGHIÊM CẤM TỰ VIẾT |
|-------------|---------------|-------------------|
| **CRUD UI** (bảng, form, view) | **Refine** (`useTable`, `useForm`, `useShow`) | Custom data fetching hooks, `useState` lists |
| **Auth & Phân quyền RBAC** | **Refine** (`authProvider`, `accessControlProvider`) | Custom auth context, `if (role === 'admin')` |
| **Kịch bản Automation Node** | **React Flow** (`@xyflow/react`) | Tự vẽ Canvas, custom SVG connector |
| **Hàng đợi Job & Cron** | **Graphile Worker** (PostgreSQL queue) | `setTimeout`, `setInterval`, node-cron |
| **Khởi chạy Orbita Browser** | **`gologin` SDK** (npm package) | Tự spawn Chrome binary |
| **Fingerprint Injection** | **`fingerprint-injector`** (Apify) | Tự viết script evaluate override JS |
| **Proxy Auth Tunneling** | **`proxy-chain`** (Apify) | Bỏ quên auth khiến hiện popup Chromium |
| **Anti-Detection Stealth** | **`puppeteer-extra-plugin-stealth`** | Tự code bypass webdriver |
| **Làm sạch Cookie (RFC 6265)**| **`tough-cookie`** + **`set-cookie-parser`** | Tự viết regex parse cookie header |
| **Rate Limit Queue Server** | **`p-queue`** | Bắn request không kiểm soát |
| **Đo độ trễ Proxy** | **`socks-proxy-agent`** + **`http-proxy-agent`** | Raw TCP socket checker |
| **Bộ UI Components** | **Shadcn/ui** + **Radix UI** | Custom buttons, dialogs, tables, selects |
| **Icons** | **Lucide React** (`lucide-react`) | Custom SVG, FontAwesome |
| **Cuộn danh sách 10.000+ items**| **`@tanstack/react-virtual`** | Custom scroll listener |
| **CSV & Excel Import/Export** | **`papaparse`** + **`exceljs`** | Regex CSV parser, custom xlsx builder |
| **Trình soạn thảo Code IDE** | **Monaco Editor** (`@monaco-editor/react`) | Custom textarea, CodeMirror |
| **Biểu đồ thống kê** | **Recharts** | Chart.js, D3.js |
| **Lưu cấu hình Desktop** | **`electron-store`** | Tự đọc/ghi file JSON |
| **Logging ra file & xoay vòng**| **`electron-log`** | `console.log`, custom fs logger |
| **Database ORM** | **Prisma** (qua Repository pattern) | Raw SQL, Knex, TypeORM |
| **Form validation** | **React Hook Form** + **Zod** | Custom validation regex |

---

## 🏗️ KIẾN TRÚC PHÂN TẦNG: TÁCH CONTROL PLANE & DATA PLANE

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
- **Data Plane (Worker Node / Client Desktop)**: Nơi cài đặt Orbita binary. Chỉ nhận dữ liệu đã được biên dịch sẵn hoặc thông qua proxy trung gian nội bộ.

```
DATA PLANE (Worker Node / Desktop) ──▶ Chỉ giao tiếp với Control Plane qua Client JWT Token
                                   ──▶ Nhận CleanLaunchPayload từ Control Plane
                                   ──▶ Dùng `proxy-chain` tạo local proxy tunnel (nếu có auth)
                                   ──▶ Dùng `fingerprint-injector` nạp Fingerprint & CDP Cookies
                                   ──▶ Tuyệt đối KHÔNG gọi trực tiếp GoLogin Cloud API

CONTROL PLANE (Central Server)     ──▶ Lớp trung gian duy nhất giữ GoLogin Master API Key
                                   ──▶ Lưu trữ toàn bộ Master Fingerprint, Proxy và Cookies
                                   ──▶ Làm sạch dữ liệu (Sanitization) và cấp Launch Payload
                                   ──▶ Quản lý Session Lock (Redis / PostgreSQL)
                                   ──▶ Dùng `p-queue` kiểm soát lưu lượng gọi GoLogin (Max 30 req/min)
```

---

## 💻 CODE PATTERNS MẪU BẮT BUỘC

### 1. Server Payload Sanitization (`src/backend/services/payload-sanitizer.service.ts`)
```typescript
import type { Profile, Proxy } from '@prisma/client';
import { decryptSecret } from '../utils/crypto';
import type { CleanLaunchPayload } from '@shared/types/session.types';

export function sanitizeLaunchPayload(profile: Profile, proxy: Proxy | null, sessionId: string): CleanLaunchPayload {
  return {
    sessionId,
    profileId: profile.id,
    name: profile.name,
    browserArgs: {
      userAgent: profile.userAgent!,
      windowSize: { width: 1920, height: 1080 },
      locale: profile.language || 'vi-VN',
      timezone: profile.timezone || 'Asia/Ho_Chi_Minh',
      webrtcMode: 'disabled',
      webglVendor: profile.webglVendor || 'Google Inc.',
      webglRenderer: profile.webglRenderer || 'ANGLE...',
      extraFlags: [
        '--disable-blink-features=AutomationControlled',
        '--webrtc-ip-handling-policy=disable_non_proxied_udp',
        `--lang=${profile.language || 'vi-VN'}`,
      ],
      extensionPaths: (profile as any).extensions || [],
    },
    proxyConfig: proxy ? {
      mode: proxy.protocol.toLowerCase() as any,
      serverUrl: `${proxy.protocol.toLowerCase()}://${proxy.host}:${proxy.port}`,
      auth: proxy.username ? { username: proxy.username, password: decryptSecret(proxy.password!) } : undefined,
    } : { mode: 'direct', serverUrl: '' },
    cookies: (profile.cachedCookies as any[]) || [],
  };
}
```

### 2. Client Browser Launch & CDP Injection (`src/desktop/services/client-injector.service.ts`)
```typescript
import proxyChain from 'proxy-chain';
import { fingerprintInjector } from 'fingerprint-injector';
import { GologinApi } from 'gologin';
import puppeteer from 'puppeteer-core';
import type { CleanLaunchPayload } from '@shared/types/session.types';

export async function launchAndInject(payload: CleanLaunchPayload) {
  let proxyArg = '';
  let closeProxyTunnel: (() => Promise<void>) | null = null;

  // 1. Tạo Local Proxy Tunnel nếu Proxy có User/Pass (Chống lỗi auth popup)
  if (payload.proxyConfig.mode !== 'direct') {
    if (payload.proxyConfig.auth) {
      const upstream = `${payload.proxyConfig.mode}://${payload.proxyConfig.auth.username}:${payload.proxyConfig.auth.password}@${payload.proxyConfig.serverUrl.replace(/^.*:\/\//, '')}`;
      const localProxy = await proxyChain.anonymizeProxy(upstream);
      proxyArg = `--proxy-server=${localProxy}`;
      closeProxyTunnel = () => proxyChain.closeAnonymizedProxy(localProxy, true);
    } else {
      proxyArg = `--proxy-server=${payload.proxyConfig.serverUrl}`;
    }
  }

  // 2. Launch Orbita process
  const gl = GologinApi({ profileId: payload.profileId, autoUpdateBrowser: false });
  const { wsUrl } = await gl.launch({
    extra_params: [
      ...payload.browserArgs.extraFlags,
      `--user-agent=${payload.browserArgs.userAgent}`,
      `--window-size=${payload.browserArgs.windowSize.width},${payload.browserArgs.windowSize.height}`,
      `--tz=${payload.browserArgs.timezone}`,
      proxyArg,
    ].filter(Boolean),
  });

  // 3. Kết nối CDP và nạp Cookies
  const browser = await puppeteer.connect({ browserWSEndpoint: wsUrl, defaultViewport: null });
  const page = (await browser.pages())[0] || await browser.newPage();
  const cdp = await page.createCDPSession();

  if (payload.cookies.length > 0) {
    await cdp.send('Network.setCookies', { cookies: payload.cookies });
  }

  // 4. Inject Fingerprint bằng fingerprint-injector
  await fingerprintInjector.attachFingerprintToPuppeteer(page, {
    fingerprint: payload.browserArgs as any,
  });

  return { browser, page, closeProxyTunnel };
}
```

---

## 🔒 SECURITY & CODE QUALITY CHECKLIST (BẮT BUỘC)

Trước khi submit bất kỳ đoạn code nào, mọi AI Agent **PHẢI** tự kiểm tra:

- [ ] **Strict Typing**: 100% code TypeScript, không sử dụng `any`.
- [ ] **Zero Secret Leak**: Tuyệt đối không commit hay gửi GoLogin API Key xuống Client.
- [ ] **AES-256-GCM Encrypted**: Mật khẩu Proxy được mã hóa an toàn trong PostgreSQL.
- [ ] **Bcrypt Hashed**: Mật khẩu người dùng được băm với salt rounds = 12.
- [ ] **Rate Limiter Protected**: Mọi lời gọi API lên GoLogin Cloud nằm trong `p-queue` (Max 30 req/min).
- [ ] **Session Lock Enforced**: Có cơ chế kiểm tra Lock và gửi Heartbeat 30s.
- [ ] **WebRTC Leak Protected**: Đã thêm cờ `--webrtc-ip-handling-policy=disable_non_proxied_udp`.
- [ ] **Disk Cache Cleanup**: Đã có hàm dọn rác Cache/Code Cache sau khi tắt profile.
