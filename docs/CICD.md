# 🚀 CI/CD Pipeline

> **Platform**: GitHub Actions  
> **Last Updated**: 2026-08-18

---

## 1. Tổng Quan Pipeline

```
┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐
│   Lint   │───▶│   Test   │───▶│ Security │───▶│  Build   │
│          │    │          │    │  Audit   │    │          │
└──────────┘    └──────────┘    └──────────┘    └──────────┘
                                                      │
                                                      ▼
                                                ┌──────────┐
                                                │ Release  │
                                                │ (tagged) │
                                                └──────────┘
```

---

## 2. CI Pipeline Hiện Tại

File: `.github/workflows/ci.yml`

```yaml
name: CI

on:
  push:
    branches: [main, master]
    tags: ['v*']
  pull_request:

jobs:
  verify:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16
        env:
          POSTGRES_USER: postgres
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: gologin_manager
        ports: ['5432:5432']
        options: >-
          --health-cmd "pg_isready -U postgres -d gologin_manager"
          --health-interval 10s --health-timeout 5s --health-retries 5
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npx prisma generate
      - run: npx prisma migrate deploy
      - run: npm run lint
      - run: npm run typecheck
      - run: npm run typecheck:test
      - run: npm run test:ci
      - run: npm run build:server
      - name: Smoke test compiled Gateway
        run: |
          node dist/backend/server.js &
          SERVER_PID=$!
          trap 'kill $SERVER_PID 2>/dev/null || true' EXIT
          for attempt in {1..20}; do
            curl --fail --silent http://127.0.0.1:4000/api/v1/health/ready && exit 0
            sleep 1
          done
          exit 1
        env:
          NODE_ENV: production
      - run: npm run build:desktop
      - name: Validate Docker Compose model
        run: docker compose --profile bootstrap config --quiet
      - name: Build production Gateway image
        run: docker build --file Dockerfile.server --tag gologin-manager-backend:ci .
      - name: Verify non-root image runtime
        run: test "$(docker image inspect --format '{{.Config.User}}' gologin-manager-backend:ci)" = "node"
      - name: Audit production dependencies
        continue-on-error: ${{ startsWith(github.ref, 'refs/tags/v') == false }}
        run: npm run audit:release
```

---

## 3. Package.json Scripts

```json
{
  "scripts": {
    // Development
    "dev:desktop": "electron-vite dev",
    "dev:server": "tsx watch src/backend/server.ts",

    // Build
    "build:desktop": "tsc --noEmit && electron-vite build",
    "build:server": "tsc -p tsconfig.server.json --noEmit && tsup --config tsup.server.config.ts",
    "build": "npm run build:server && npm run build:desktop",

    // Electron Packaging
    "electron:build": "npm run build:desktop && electron-builder --win",

    // Database
    "db:setup": "tsx scripts/setup-db.ts",
    "db:migrate": "prisma migrate dev",
    "db:generate": "prisma generate",
    "db:seed": "tsx prisma/seed.ts",
    "db:deploy": "prisma migrate deploy",

    // Code Quality
    "lint": "eslint . --ext .ts,.tsx --max-warnings 0",
    "typecheck": "tsc --noEmit",
    "typecheck:test": "tsc -p tsconfig.test.json --noEmit",

    // Testing
    "test": "vitest run",
    "test:ci": "vitest run --coverage",

    // Health & Security
    "health": "tsx scripts/health-check.ts",
    "audit:release": "npm audit --omit=dev --audit-level=high"
  }
}
```

---

## 4. Electron Builder Configuration

File: `electron-builder.yml`

```yaml
appId: com.gologinmanager.app
productName: GologinManager Enterprise
directories:
  output: dist
  buildResources: build
files:
  - out/**/*
  - package.json
win:
  target:
    - target: nsis
      arch:
        - x64
nsis:
  oneClick: false
  allowToChangeInstallationDirectory: true
  createDesktopShortcut: always
  createStartMenuShortcut: true
  shortcutName: GologinManager Enterprise
publish:
  provider: github
  owner: gologinmanager
  repo: gologinmanager-app
```

---

## 5. Versioning Strategy

### Semantic Versioning

```
MAJOR.MINOR.PATCH[-prerelease]

v1.0.0        # First stable release
v1.1.0        # New feature (backward compatible)
v1.1.1        # Bug fix
v2.0.0        # Breaking changes
v2.1.0-beta.1 # Pre-release
```

### Commit Convention

```
feat: add profile bulk delete
fix: proxy health check timeout issue
docs: update API integration guide
refactor: extract proxy pool logic
test: add auth service unit tests
chore: update dependencies
perf: virtualize profile list rendering
security: upgrade bcrypt to v5.2
```

### Release Flow

```
develop ──▶ feature/* ──▶ PR ──▶ develop ──▶ main ──▶ tag v1.x.x ──▶ Release
                              ▲
                              │
                          Code Review
                          + CI Pass
```

---

## 6. Auto-Update

Code: `src/desktop/main/updater.ts`

```typescript
import { autoUpdater } from 'electron-updater';
import log from 'electron-log';
import { BrowserWindow } from 'electron';

export function initAutoUpdater(mainWindow?: BrowserWindow) {
  autoUpdater.logger = log;
  autoUpdater.autoDownload = false;

  autoUpdater.on('checking-for-update', () => {
    log.info('[Updater] Checking for updates...');
  });

  autoUpdater.on('update-available', (info) => {
    log.info('[Updater] Update available:', info.version);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('updater:available', info);
    }
  });

  autoUpdater.on('update-not-available', () => {
    log.info('[Updater] Up to date.');
  });

  autoUpdater.on('error', (err) => {
    log.warn('[Updater] Error checking updates:', err.message);
  });

  // Check on startup if packaged
  if (process.env.NODE_ENV !== 'development') {
    autoUpdater.checkForUpdatesAndNotify().catch((err) => {
      log.warn('[Updater] Could not check updates:', err.message);
    });
  }
}
```

---

## 7. Release Blockers

**Trạng thái**: Xem `docs/RELEASE_BLOCKERS.md` (2026-08-15)

### Các vấn đề chặn production:

1. **GoLogin SDK license**: Package `gologin@3.0.3` khai báo GPL-3.0, cần quyết định phân phối từ bộ phận pháp lý hoặc thay thế SDK.

2. **Unpatched archive vulnerabilities**: Sau khi override `adm-zip`, `tar`, `dompurify`, audit 2026-08-15 vẫn báo 28 findings (1 critical, 4 high, 18 moderate, 5 low). `decompress` (critical path traversal) và `extract-zip` (high symlink traversal) đến từ chuỗi dependency của GoLogin/Puppeteer không có bản vá tương thích.

3. **Desktop launch credential**: Master GoLogin API key phải ở Gateway, nhưng SDK yêu cầu credential trên workstation. Thiết kế credential được phê duyệt chưa xác định (xem ADR-001-gologin-launch-credential.md).

4. **Desktop crash reconciliation**: Entry trong encrypted stop spool có thể blocked relaunch nếu crash xảy ra sau khi Orbita exit nhưng trước khi ghi `markReady`. Cần cơ chế reconcile process identity được verified khi khởi động lại.

### Exit criteria:

```bash
npm ci
npm run audit:release  # Phải pass với zero high/critical findings
```

- GoLogin SDK license hoặc thay thế được tài liệu hóa và phê duyệt
- `npm run audit:release` pass hoàn toàn cho production dependencies
- Scoped desktop launch credential được triển khai không lộ Master key
- Unready stop entries được reconcile sau crash không kill process không liên quan
- Signed Windows package pass smoke test với real Orbita lifecycle

---

## 8. CI Workflow Details

### Test Stage

- **PostgreSQL 16** service container với health checks
- **Prisma migrate deploy** áp dụng schema
- **Vitest** chạy unit + integration tests với coverage
- CI chạy thêm `npm run typecheck:test` để kiểm tra TypeScript cho test files
- Coverage được enforce bởi Vitest ở mức hiện tại: statements/lines/functions ≥ 30%, branches ≥ 60%; báo cáo gồm text, JSON summary, HTML và `coverage/lcov.info`

### Security Audit

- `npm audit --omit=dev --audit-level=high`
- **Blocking** trên v* tags (release builds)
- **Non-blocking** trên branch/PR builds (hiển thị cảnh báo nhưng không fail)

### Docker Build

- Validate Docker Compose config
- Build production Gateway image từ `Dockerfile.server`
- Verify image chạy với non-root user (`node`)

### Desktop Build

- **Chưa có tự động packaging trong CI hiện tại**
- Build desktop chỉ chạy `npm run build:desktop` (compile Electron/Vite)
- Để package installer `.exe`: chạy local `npm run electron:build` trên Windows

---

## 9. Deployment

### Backend Gateway

```bash
# Docker Compose (Production)
docker compose up -d

# Manual
npm ci
npx prisma migrate deploy
npm run build:server
node dist/backend/server.js
```

### Desktop App

```bash
# Local Windows packaging
npm run electron:build
# Output: dist/*.exe
```

**Lưu ý**: Electron Builder yêu cầu Windows host để build Windows installer.

---

## 10. Health Checks

### Gateway Endpoints

| Endpoint                | Kết quả                                                      |
|-------------------------|--------------------------------------------------------------|
| `GET /api/v1/health`    | Trả `{status: "ok"}` luôn                                    |
| `GET /api/v1/health/ready` | Kiểm tra DB + Graphile Worker; trả 503 nếu không ready   |

### Health Check Script

```bash
npm run health
# Hoặc: tsx scripts/health-check.ts
```

Kiểm tra:
- PostgreSQL connection + latency
- Table counts (profiles, proxies, users, tasks)
- Proxy pool health (active/dead ratio)
- GoLogin Master Token configuration
