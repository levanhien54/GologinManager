# 📁 Cấu Trúc Thư Mục Dự Án (Project Structure)

> **Mô hình**: Monorepo hoặc Cấu trúc phân tầng rõ ràng (Backend Gateway + Desktop Client + Shared)  
> **Last Updated**: 2026-08-14

---

## 1. Tổng Quan Cấu Trúc Monorepo

```
GologinManager/
├── docs/                        # 📚 Toàn bộ tài liệu kỹ thuật
│   ├── README.md                #   Index mục lục tài liệu
│   ├── ARCHITECTURE.md          #   Kiến trúc hệ thống 3 tầng
│   ├── TECH_STACK.md            #   Danh mục công nghệ & thư viện OSS
│   ├── DATABASE.md              #   Prisma Schema, ERD & Session Locks
│   ├── FOLDER_STRUCTURE.md      #   Cấu trúc thư mục (File này)
│   ├── MODULES.md               #   Chi tiết 6 module hệ thống
│   ├── API_INTEGRATION.md       #   API Gateway & GoLogin Integration
│   ├── OPEN_SOURCE_INTEGRATION.md # Phân tích 16 thư viện mã nguồn mở
│   ├── SECURITY.md              #   Bảo mật Zero-Secret & Session Lock
│   ├── CICD.md                  #   Pipeline build & Release
│   ├── MONITORING.md            #   Logging, Sentry & Audit trail
│   ├── DEVELOPMENT_PLAN.md      #   Kế hoạch phát triển 4–5 tuần
│   ├── CONTRIBUTING.md          #   Quy tắc đóng góp & Git workflow
│   ├── SETUP.md                 #   Hướng dẫn cài đặt môi trường
│   └── AI_CODING_RULES.md       #   Quy tắc bắt buộc cho AI Agents
│
├── AGENTS.md                    # 🤖 Quy tắc AI gốc tại Root
│
├── prisma/                      # 🗄️ Database ORM (Dùng chung / Backend)
│   ├── schema.prisma            #   Định nghĩa Models (User, Profile, Lock, Proxy)
│   ├── migrations/              #   Lịch sử migrations
│   └── seed.ts                  #   Dữ liệu mẫu ban đầu (Admin, Groups)
│
├── src/
│   ├── backend/                 # 🚀 1. CUSTOM BACKEND GATEWAY SERVER
│   │   ├── server.ts            #     Entry point server (Express/Fastify/NestJS)
│   │   ├── routes/              #     REST API Endpoints
│   │   │   ├── auth.routes.ts   #       /api/v1/auth
│   │   │   ├── profile.routes.ts#       /api/v1/profiles (start/stop/heartbeat)
│   │   │   ├── proxy.routes.ts  #       /api/v1/proxies
│   │   │   ├── user.routes.ts   #       /api/v1/users
│   │   │   └── monitor.routes.ts#       /api/v1/monitor (Force Unlock)
│   │   ├── services/            #     Business Logic Server
│   │   │   ├── gologin-cloud.service.ts # GoLogin Master API Wrapper
│   │   │   ├── session-lock.service.ts  # Cơ chế khóa phiên chống mở trùng
│   │   │   ├── proxy-checker.service.ts # Đa luồng kiểm tra proxy
│   │   │   ├── auth.service.ts          # JWT & Bcrypt password
│   │   │   └── task-queue.service.ts    # Graphile Worker tasks & cron
│   │   ├── middleware/          #     Auth guards & validation
│   │   │   ├── auth.guard.ts    #       JWT Verification
│   │   │   ├── rbac.guard.ts    #       Kiểm tra quyền Role / Profile
│   │   │   └── validate.ts      #       Zod request validator
│   │   └── config/              #     Server Configuration (.env)
│   │
│   ├── desktop/                 # 💻 2. CLIENT DESKTOP APP (Electron)
│   │   ├── main/                #     Electron Main Process
│   │   │   ├── index.ts         #       Tạo BrowserWindow, Lifecycle
│   │   │   ├── ipc/             #       IPC Handlers kết nối Renderer
│   │   │   └── services/        #       Local services (Orbita runner, CDP hook)
│   │   │       ├── orbita-downloader.ts # Tải Orbita từ S3 GoLogin
│   │   │       ├── local-launcher.ts    # Khởi chạy Orbita local
│   │   │       └── cdp-cookie-hook.ts   # Hook CDP trích xuất cookie khi tắt
│   │   ├── preload/             #     Preload Bridge (contextBridge)
│   │   │   └── index.ts         #       Expose API an toàn vào Renderer
│   │   └── renderer/            #     Electron Renderer (React 19)
│   │       ├── App.tsx          #       Refine Provider & Routing
│   │       ├── pages/           #       Các trang giao diện
│   │       │   ├── Dashboard.tsx
│   │       │   ├── ProfileList.tsx     # Danh sách Profile + Session Lock Badge
│   │       │   ├── ProxyList.tsx       # Quản lý Proxy
│   │       │   ├── AutomationStudio.tsx# React Flow Node Canvas
│   │       │   ├── SessionMonitor.tsx  # Giám sát & Force Unlock
│   │       │   ├── Settings.tsx
│   │       │   └── Login.tsx
│   │       ├── components/      #       Shadcn/ui & Custom Components
│   │       │   ├── ui/          #         Bộ 40+ Shadcn components
│   │       │   ├── automation/  #         React Flow custom nodes
│   │       │   └── shared/      #         Virtualized Table, Status Badges
│   │       ├── providers/       #       Refine Custom Providers
│   │       │   ├── data-provider.ts    # Gọi REST API lên Gateway
│   │       │   ├── auth-provider.ts    # Quản lý JWT Token
│   │       │   └── access-control.ts   # Phân quyền UI
│   │       └── stores/          #       Zustand Stores (theme, ui state)
│   │
│   └── shared/                  # 📦 3. DÙNG CHUNG (Shared Types & Schemas)
│       ├── types/               #     TypeScript Interfaces & DTOs
│       │   ├── profile.types.ts
│       │   ├── session.types.ts
│       │   ├── proxy.types.ts
│       │   └── auth.types.ts
│       ├── schemas/             #     Zod Validation Schemas
│       │   ├── profile.schema.ts
│       │   ├── proxy.schema.ts
│       │   └── user.schema.ts
│       └── constants/           #     Enums & Constants
│           └── enums.ts
│
├── electron-builder.yml         # 📦 Cấu hình đóng gói installer Windows
├── package.json                 # 📦 Dependencies dự án
├── tsconfig.json                # ⚙️ Cấu hình TypeScript Paths
└── vite.config.ts               # ⚙️ Cấu hình Vite
```
