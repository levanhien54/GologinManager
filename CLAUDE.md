# GologinManager — Claude Code Instructions

> This file is automatically loaded by **Claude Code** (Anthropic CLI).
> All rules defined in `AGENTS.md` and `docs/AI_CODING_RULES.md` are mandatory and strictly enforced.

## ⚡ Build, Test & Development Commands

```bash
# Development
npm run dev:server          # Start Backend Gateway Server (Express/Node.js on port 4000)
npm run dev:desktop         # Start Electron Desktop App (Vite + React 19)

# Database
npx prisma migrate dev      # Apply database migrations
npx prisma db seed          # Seed default database (Admin user, permissions)
npx prisma studio           # Open visual database browser

# Code Quality & Verification
npm run lint                # Run ESLint (zero-warning policy)
npm run typecheck           # Run TypeScript compiler check (tsc --noEmit)
npm test                    # Run unit & integration tests with Vitest

# Deployment
docker compose up -d        # Deploy Backend Gateway + PostgreSQL with 1 command
npm run electron:build      # Package production Windows setup installer (.exe / .msi)
```

## 🏗️ High-Level Architecture: Control Plane & Data Plane Separation

To ensure absolute safety, Worker Nodes are strictly forbidden from communicating directly with the GoLogin Cloud API.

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

- **Tier 1: GoLogin Cloud API**: Backup store & profile sync. Accessed **ONLY** by the Control Plane (Central Server) using the master API key.
- **Tier 2: Control Plane / Backend Gateway Server (`src/backend/`)**:
  - Holds Master GoLogin API key (Zero keys exposed to client/worker).
  - PostgreSQL (Prisma) stores full Fingerprints, Proxies, and latest RFC 6265 Cookies.
  - Rate Limiting Queue (`p-queue`): Max 30 req/min with exponential backoff on HTTP 429.
  - Session Lock Engine: Prevents concurrent launches of the same profile; 30s heartbeat.
  - Sanitization Engine: Produces `CleanLaunchPayload` for workers.
- **Tier 3: Data Plane / Client Desktop App & Worker Nodes (`src/desktop/`)**:
  - Electron 34 + React 19 + Refine + Shadcn/ui + Tailwind CSS.
  - Hosts and executes Orbita browser binary locally.
  - Auto-downloads Orbita browser core from GoLogin S3 public bucket.
  - Multi-layer injector: `proxy-chain` (local proxy tunnel) + `fingerprint-injector` (Apify) + CDP Cookie injection.
  - Lifecycle: CDP disconnect hook -> Extract latest cookies -> Send to gateway -> Auto-clean local disk cache.
- **Shared (`src/shared/`)**: Types, DTOs, Zod schemas, IPC channel constants.

## 📦 Mandatory Open Source Stack (Zero-Reinvention)

Never reinvent what is already implemented in the following libraries:
- **Admin UI & RBAC**: `Refine` (`@refinedev/core`, `@refinedev/react-router`, `@refinedev/react-hook-form`).
- **Visual Workflow**: React Flow (`@xyflow/react`).
- **Task Queue & Cron**: `Graphile Worker` on PostgreSQL.
- **Browser Control**: `gologin` SDK + `puppeteer-core`.
- **Fingerprint Injection**: `fingerprint-injector` (Apify) + `puppeteer-extra-plugin-stealth`.
- **Proxy Tunneling**: `proxy-chain` (Apify) for authenticated proxies.
- **Cookie Sanitization**: `tough-cookie` + `set-cookie-parser`.
- **UI Components**: `shadcn/ui` + `radix-ui` + `lucide-react` + `framer-motion`.
- **Large Lists**: `@tanstack/react-virtual`.
- **Data Import/Export**: `papaparse` + `exceljs`.
- **Code Editor**: `@monaco-editor/react`.
- **Charts**: `recharts`.
- **Desktop Storage & Logging**: `electron-store` + `electron-log`.

## 🔒 Strict Code & Security Rules

1. **Zero Secret Leak**: NEVER commit, expose, or pass the Master GoLogin API key to the client desktop app.
2. **Strict TypeScript**: Never use `any`. Always provide explicit types and validate with Zod at boundaries.
3. **Layer Compliance**: 
   - Renderer components NEVER query the database or call external APIs directly; always use Refine data providers.
   - IPC handlers only validate input (Zod) and delegate to services.
   - Services implement business logic; repositories handle Prisma queries.
4. **Proxy & Password Encryption**: Proxy passwords MUST be encrypted with `AES-256-GCM`. User passwords MUST be hashed with `bcryptjs` (rounds = 12).
5. **WebRTC Leak Prevention**: Always include `--webrtc-ip-handling-policy=disable_non_proxied_udp` in Chromium args.
6. **Disk Cache Cleanup**: Always purge temporary cache directories (`Cache`, `GPUCache`, `Code Cache`) on session close.
