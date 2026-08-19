# 🗄️ Database Design (Mô Hình Lưu Trữ Fingerprint & Session Lock)

> **Database**: PostgreSQL 16  
> **ORM**: Prisma 6.x  
> **Áp dụng**: Backend Gateway Server (Lưu trữ Master Profile, Full Fingerprint, Proxy, Cookie Cache)  
> **Last Updated**: 2026-08-14

---

## 1. Entity Relationship Diagram (ERD)

```mermaid
erDiagram
    User ||--o{ ProfilePermission : has_permissions
    User ||--o{ SessionLock : currently_locks
    User ||--o{ AutomationTask : creates
    User ||--o{ AuditLog : generates

    Profile ||--o{ ProfilePermission : assigned_to
    Profile ||--o| SessionLock : locked_by
    Profile }o--o| Proxy : uses
    Profile }o--o| ProfileGroup : belongs_to
    Profile ||--o{ AutomationTask : target_of

    User {
        string id PK
        string email UK
        string username UK
        string passwordHash
        enum role
        boolean isActive
        datetime lastLoginAt
        datetime createdAt
        datetime updatedAt
    }

    Profile {
        string id PK
        string gologinId UK
        string name
        enum status
        string notes
        string[] tags
        string os
        string browserType
        string userAgent
        string screenResolution
        string language
        string timezone
        string webglVendor
        string webglRenderer
        json fingerprintRaw
        json cachedCookies
        json cachedLocalStorage
        string cookieHash
        string proxyId FK
        string groupId FK
        datetime lastUsedAt
        datetime createdAt
        datetime updatedAt
    }

    SessionLock {
        string id PK
        string profileId UK,FK
        string userId FK
        string clientId
        string ipAddress
        datetime lockedAt
        datetime expiresAt
    }

    ProfilePermission {
        string id PK
        string userId FK
        string profileId FK
        boolean canLaunch
        boolean canEdit
        boolean canDelete
        datetime createdAt
    }

    Proxy {
        string id PK
        string host
        int port
        enum protocol
        string username
        string password
        enum status
        string country
        int latencyMs
        datetime lastCheckAt
        datetime createdAt
        datetime updatedAt
    }

    ProfileGroup {
        string id PK
        string name UK
        string description
        string color
        datetime createdAt
    }

    AutomationTask {
        string id PK
        string name
        string type
        enum status
        enum priority
        text script
        json result
        string profileId FK
        string createdById FK
        datetime scheduledAt
        datetime createdAt
    }

    AuditLog {
        string id PK
        string action
        string entity
        string entityId
        json details
        string ipAddress
        string userId FK
        datetime createdAt
    }
```

---

## 2. Prisma Schema Hoàn Chỉnh

```prisma
// prisma/schema.prisma

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ─── User & Roles ────────────────────────────────────

enum UserRole {
  ADMIN
  MANAGER
  OPERATOR
  VIEWER
}

model User {
  id            String    @id @default(cuid())
  email         String    @unique
  username      String    @unique
  passwordHash  String    @map("password_hash")
  role          UserRole  @default(OPERATOR)
  isActive      Boolean   @default(true) @map("is_active")
  lastLoginAt   DateTime? @map("last_login_at")
  createdAt     DateTime  @default(now()) @map("created_at")
  updatedAt     DateTime  @updatedAt @map("updated_at")

  permissions   ProfilePermission[]
  sessionLocks  SessionLock[]
  tasks         AutomationTask[]
  auditLogs     AuditLog[]

  @@map("users")
}

// ─── Profile Management (Full Fingerprint & Storage) ─

enum ProfileStatus {
  ACTIVE      // Sẵn sàng để mở
  LOCKED      // Đang có người mở (Session Active)
  INACTIVE    // Tạm dừng
  ERROR       // Lỗi proxy / cấu hình
}

model Profile {
  id                 String        @id @default(cuid())
  gologinId          String        @unique @map("gologin_id") // ID trên GoLogin Cloud
  name               String
  status             ProfileStatus @default(ACTIVE)
  notes              String?
  tags               String[]      @default([])

  // Fingerprint Normalized Metadata
  os                 String?
  browserType        String?       @map("browser_type")
  userAgent          String?       @map("user_agent")
  screenResolution   String?       @map("screen_resolution")
  language           String?       @default("vi-VN,vi,en-US")
  timezone           String?       @default("Asia/Ho_Chi_Minh")
  webglVendor        String?       @map("webgl_vendor")
  webglRenderer      String?       @map("webgl_renderer")

  // Full Raw Fingerprint (Canvas, WebGL, Audio, WebRTC, Fonts, MediaDevices)
  fingerprintRaw     Json?         @map("fingerprint_raw")

  // Server-Side Cached Cookies & Session State
  cachedCookies      Json?         @map("cached_cookies")        // Array các Cookies chuẩn RFC 6265
  cachedLocalStorage Json?         @map("cached_local_storage")  // Key-value LocalStorage
  cookieHash         String?       @map("cookie_hash")           // Hash MD5 để so sánh diff nhanh

  // Relations
  proxyId            String?       @map("proxy_id")
  proxy              Proxy?        @relation(fields: [proxyId], references: [id])
  groupId            String?       @map("group_id")
  group              ProfileGroup? @relation(fields: [groupId], references: [id])
  
  sessionLock        SessionLock?
  permissions        ProfilePermission[]
  tasks              AutomationTask[]

  lastUsedAt         DateTime?     @map("last_used_at")
  createdAt          DateTime      @default(now()) @map("created_at")
  updatedAt          DateTime      @updatedAt @map("updated_at")

  @@index([status])
  @@index([groupId])
  @@map("profiles")
}

// ─── Session Lock Engine (Chống mở trùng Profile) ────

model SessionLock {
  id        String   @id @default(cuid())
  profileId String   @unique @map("profile_id")
  profile   Profile  @relation(fields: [profileId], references: [id], onDelete: Cascade)
  
  userId    String   @map("user_id")
  user      User     @relation(fields: [userId], references: [id])
  
  clientId  String   @map("client_id")   // ID định danh máy Client
  ipAddress String?  @map("ip_address")  // IP của Client đang giữ lock
  lockedAt  DateTime @default(now()) @map("locked_at")
  expiresAt DateTime @map("expires_at")  // Heartbeat timeout (tránh lock vĩnh viễn nếu client crash)

  @@index([userId])
  @@index([expiresAt])
  @@map("session_locks")
}

// ─── Fine-Grained Permissions per Profile ───────────

model ProfilePermission {
  id        String   @id @default(cuid())
  userId    String   @map("user_id")
  user      User     @relation(fields: [userId], references: [id], onDelete: Cascade)
  
  profileId String   @map("profile_id")
  profile   Profile  @relation(fields: [profileId], references: [id], onDelete: Cascade)

  canLaunch Boolean  @default(true)  @map("can_launch")
  canEdit   Boolean  @default(false) @map("can_edit")
  canDelete Boolean  @default(false) @map("can_delete")

  createdAt DateTime @default(now()) @map("created_at")

  @@unique([userId, profileId])
  @@map("profile_permissions")
}

// ─── Profile Groups ─────────────────────────────────

model ProfileGroup {
  id          String    @id @default(cuid())
  name        String    @unique
  description String?
  color       String?
  profiles    Profile[]
  createdAt   DateTime  @default(now()) @map("created_at")

  @@map("profile_groups")
}

// ─── Proxy Management ───────────────────────────────

enum ProxyProtocol {
  HTTP
  HTTPS
  SOCKS4
  SOCKS5
}

enum ProxyStatus {
  ACTIVE
  DEAD
  CHECKING
}

model Proxy {
  id            String        @id @default(cuid())
  host          String
  port          Int
  protocol      ProxyProtocol @default(HTTP)
  username      String?
  password      String?       // Encrypted AES-256-GCM
  status        ProxyStatus   @default(ACTIVE)
  country       String?
  city          String?
  provider      String?

  latencyMs     Int?          @map("latency_ms")
  lastCheckAt   DateTime?     @map("last_check_at")
  failCount     Int           @default(0) @map("fail_count")
  successCount  Int           @default(0) @map("success_count")

  profiles      Profile[]
  createdAt     DateTime      @default(now()) @map("created_at")
  updatedAt     DateTime      @updatedAt @map("updated_at")

  @@unique([host, port])
  @@index([status])
  @@map("proxies")
}

// ─── Automation Tasks ───────────────────────────────

enum TaskStatus {
  PENDING
  QUEUED
  RUNNING
  COMPLETED
  FAILED
  CANCELLED
}

enum TaskPriority {
  LOW
  MEDIUM
  HIGH
}

model AutomationTask {
  id          String       @id @default(cuid())
  name        String
  type        String       // 'visual_flow' | 'script'
  status      TaskStatus   @default(PENDING)
  priority    TaskPriority @default(MEDIUM)

  script      String?      @db.Text // JSON workflow từ React Flow hoặc TS code
  result      Json?
  errorMsg    String?      @map("error_msg")

  scheduledAt DateTime?    @map("scheduled_at")
  startedAt   DateTime?    @map("started_at")
  completedAt DateTime?    @map("completed_at")
  retryCount  Int          @default(0) @map("retry_count")
  maxRetries  Int          @default(3) @map("max_retries")

  profileId   String       @map("profile_id")
  profile     Profile      @relation(fields: [profileId], references: [id])
  createdById String       @map("created_by_id")
  createdBy   User         @relation(fields: [createdById], references: [id])

  createdAt   DateTime     @default(now()) @map("created_at")
  updatedAt   DateTime     @updatedAt @map("updated_at")

  @@index([status])
  @@index([profileId])
  @@map("automation_tasks")
}

// ─── Audit & Activity Logging ───────────────────────

model AuditLog {
  id        String   @id @default(cuid())
  action    String   // 'LAUNCH_PROFILE' | 'STOP_PROFILE' | 'SYNC_COOKIES' | 'CREATE_PROFILE'
  entity    String   // 'Profile' | 'Proxy' | 'User'
  entityId  String   @map("entity_id")
  details   Json?
  ipAddress String?  @map("ip_address")

  userId    String   @map("user_id")
  user      User     @relation(fields: [userId], references: [id])

  createdAt DateTime @default(now()) @map("created_at")

  @@index([userId])
  @@index([entity, entityId])
  @@index([createdAt])
  @@map("audit_logs")
}
```
