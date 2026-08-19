# 🛠️ Technology Stack (Tối Ưu Với 20 Gói Open-Source)

> **Last Updated**: 2026-08-14

---

## 1. Core Stack

### 1.1 Runtime & Framework

| Technology | Version | Vai trò | Lý do chọn |
|-----------|---------|---------|-------------|
| **Electron** | 34+ | Desktop runtime | Cross-platform, native OS API access, Chromium engine |
| **electron-vite** | 3.x | Build & Dev tool | Cấu hình sẵn IPC bridge, Hot Module Reload siêu tốc |
| **Node.js** | 22 LTS | Backend runtime | Main process, network socket proxy agents, worker threads |
| **TypeScript** | 5.7+ | Language | Static typing, IntelliSense, compile-time type safety |

### 1.2 Frontend (Desktop Client / Renderer)

| Technology | Version | Vai trò | Lý do chọn |
|-----------|---------|---------|-------------|
| **React** | 19 | UI framework | Component model, concurrent features, modern React |
| **Refine** | 4.x | Admin & Data Core | Headless CRUD hooks, Auth, RBAC, i18n, Audit log |
| **React Flow (`@xyflow/react`)** | 12.x | Visual Workflow Builder | Kéo thả node kịch bản automation mượt mà |
| **`fingerprint-injector`** | 2.x | Fingerprint Injection | Inject toàn bộ thông số WebGL/Canvas/UA vào Puppeteer |
| **`proxy-chain`** | 2.x | Proxy Auth Tunneling | Tạo local proxy tunnel giải quyết triệt để lỗi proxy có user/pass |
| **`puppeteer-extra-plugin-stealth`** | 2.x | Anti-Detection Stealth | Ẩn `navigator.webdriver`, bypass bot-detection |
| **Shadcn/ui** | latest | UI Component Library | Accessible Radix UI primitives, Tailwind-based |
| **Tailwind CSS** | 3.4+ / 4.x | Styling | Utility-first, design tokens consistency |
| **@tanstack/react-virtual** | 3.x | Grid Virtualization | Cuộn mượt mà danh sách 10,000+ profiles không drop frame |
| **Monaco Editor** | 4.x | In-App Code Editor | VS Code editor core, TypeScript IntelliSense |
| **Recharts** | 2.x | Analytics Charts | React-native charts composable |
| **Lucide React** | latest | Icons | 1000+ icons hiện đại, đồng bộ thiết kế |
| **Framer Motion** | 12.x | Micro-animations | Hiệu ứng chuyển động mượt mà |
| **Sonner** | 1.x | Toast notifications | Toasts hiện đại, responsive |
| **Zustand** | 5.x | Client State Store | Lightweight, TypeScript-first, zero boilerplate |
| **React Hook Form + Zod** | 7.x / 3.x | Form Handling & Validation | Type-safe form validation |

### 1.3 Backend Gateway Server & Infrastructure

| Technology | Version | Vai trò | Lý do chọn |
|-----------|---------|---------|-------------|
| **Prisma** | 6.x | ORM | Type-safe queries, migration system, schema-first |
| **PostgreSQL** | 16 | Database | ACID, JSON column support, high concurrency |
| **Graphile Worker** | 0.16+ | Job Queue & Cron | Task queue chạy trực tiếp trên PostgreSQL (không cần Redis!) |
| **`p-queue`** | 8.x | Rate Limiting Queue | Giới hạn 30 req/phút lên GoLogin Cloud, tránh bị chặn HTTP 429 |
| **`tough-cookie` + `set-cookie-parser`** | 5.x / 2.x | Cookie Sanitizer | Chuẩn hóa, validate và serialize Cookies RFC 6265 |
| **`gologin` SDK** | 3.x | Gologin Cloud Master | Quản lý profile, launch Orbita browser |
| **`puppeteer-core`** | 24.x | Browser Automation | Điều khiển browser qua WebSocket URL từ Gologin |
| **`socks-proxy-agent`** | 8.x | SOCKS Proxy Routing | Kết nối SOCKS4/5 proxy kiểm tra và điều hướng |
| **`http-proxy-agent`** | 7.x | HTTP Proxy Routing | Kết nối HTTP/HTTPS proxy kiểm tra và điều hướng |
| **`papaparse`** | 5.x | CSV Import/Export | Parse CSV file lớn siêu tốc |
| **`exceljs`** | 4.x | XLSX Import/Export | Đọc ghi file Excel đa sheet, định dạng chuẩn |
| **`electron-store`** | 10.x | Desktop Preferences | Lưu config local (window size, theme, column visibility) |
| **`electron-log`** | 5.x | Desktop Logging | Tự động log file rotation, transport IPC |
| **`electron-updater`** | 6.x | Auto-updater | Tự động cập nhật ứng dụng OTA từ GitHub Releases |

---

## 2. Dev Tooling & Testing

| Tool | Vai trò |
|------|---------|
| **ESLint + Prettier** | Linter & Code formatter |
| **Vitest** | Unit testing & Integration testing |
| **Playwright** | E2E automation testing |
| **Husky + commitlint** | Git pre-commit & conventional commit validation |
| **GitHub Actions** | CI/CD automation pipeline |
| **electron-builder** | Đóng gói bộ cài đặt Windows (NSIS .exe, .msi) |

---

## 3. Bản Quyền & Tương Thích (License Compliance)

Phần lớn thư viện được chọn dùng giấy phép permissive. Tuy nhiên,
`gologin@3.0.3` hiện khai báo **GPL-3.0**, vì vậy phát hành phần mềm độc quyền
đang bị chặn cho tới khi có quyết định pháp lý hoặc thay thế SDK. Xem
`RELEASE_BLOCKERS.md` để biết trạng thái kiểm tra hiện tại.
