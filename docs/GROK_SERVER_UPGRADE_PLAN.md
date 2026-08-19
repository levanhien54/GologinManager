# 🚀 BẢN KẾ HOẠCH TRIỂN KHAI CHO GROK: NÂNG CẤP GIAO DIỆN MÁY CHỦ & ĐỘNG CƠ PHÁT HIỆN BẤT THƯỜNG
## (GologinManager Server Operations & Real-time Anomaly Radar)

> **DÀNH CHO**: Grok / AI Coding Agent & Kỹ sư triển khai hệ thống.  
> **MỤC TIÊU**: Nâng cấp giao diện máy chủ trung tâm (Control Plane), quản lý cụm máy trạm (Worker Nodes), tích hợp động cơ phát hiện bất thường thời gian thực (Anomaly Detection Engine) và thực hiện đầy đủ quy trình kiểm thử tự động.  
> **QUY TẮC CỐT LÕI**: Zero-Reinvention (Tuân thủ 20 thư viện chuẩn), Anti-Blocking Architecture (Bảo vệ Master Key GoLogin), 100% Strict TypeScript (Không dùng `any`), 100% Tests Pass.

---

## 📌 PHẦN 1: NGUYÊN TẮC BẮT BUỘC & CÁC RÀNG BUỘC KỸ THUẬT

1. **Zero Secret Leak**: Tuyệt đối không để lộ GoLogin API Key xuống Client hay Worker Node. Chỉ Server Gateway được giữ Master Key.
2. **Zero-Reinvention**:
   - Sử dụng **Refine** (`@refinedev/core`) cho CRUD state, RBAC access control.
   - Sử dụng **Recharts** cho biểu đồ thời gian thực (Time-series CPU/RAM/Network, Radar, Bar chart).
   - Sử dụng **Lucide React** cho Icons và **Shadcn/Radix UI** cho components.
   - Sử dụng **Prisma ORM** qua Repository Pattern.
   - Sử dụng **Graphile Worker** & `p-queue` (Max 30 req/min) cho hàng đợi tác vụ nền.
3. **Phân quyền RBAC**: Tab "Quản Trị Máy Chủ (Server Hub)" chỉ hiển thị và cho phép truy cập với người dùng có vai trò `ADMIN`.
4. **Cơ chế Anomaly Sentinel**: Không làm chậm luồng chính (Non-blocking); chạy quét ngầm theo chu kỳ (30s) hoặc nhận sự kiện đẩy (Event-driven).

---

## 🏗️ PHẦN 2: PHÂN RÃ KẾ HOẠCH TRIỂN KHAI 5 GIAI ĐOẠN (5 PHASES)

```
┌────────────────────────────────────────────────────────────────────────────────────────┐
│                        QUY TRÌNH 5 GIAI ĐOẠN CHO GROK                                  │
├───────────────────┬───────────────────┬───────────────────┬────────────────────────────┤
│ GIAI ĐOẠN 1       │ GIAI ĐOẠN 2       │ GIAI ĐOẠN 3       │ GIAI ĐOẠN 4 & 5            │
│ Schema & DB Model │ Backend Services  │ Gateway API       │ UI Hub & Test Verification │
│ (Prisma)          │ & Anomaly Engine  │ Endpoints         │ (Refine + Vitest Suite)    │
└───────────────────┴───────────────────┴───────────────────┴────────────────────────────┘
```

---

### 🔹 GIAI ĐOẠN 1: CẬP NHẬT DATABASE SCHEMA & REPOSITORIES

#### 1.1. Cập nhật `prisma/schema.prisma`
Thêm các Enums và Models sau vào cuối file `prisma/schema.prisma`:

```prisma
// ─── ANOMALY DETECTION & SERVER HEALTH ────────────────

enum AnomalySeverity {
  CRITICAL
  WARNING
  INFO
}

enum AnomalyType {
  ZOMBIE_SESSION
  PROXY_SPIKE
  CLOUD_RATE_EXCEEDED
  COOKIE_CHECKPOINT_SURGE
  SYSTEM_RESOURCE_EXHAUSTED
  SECURITY_MISMATCH
}

model ServerAnomaly {
  id          String          @id @default(cuid())
  type        AnomalyType
  severity    AnomalySeverity @default(WARNING)
  title       String
  description String
  details     Json?
  resolved    Boolean         @default(false)
  resolvedAt  DateTime?       @map("resolved_at")
  createdAt   DateTime        @default(now()) @map("created_at")

  @@index([resolved, severity])
  @@index([type])
  @@index([createdAt])
  @@map("server_anomalies")
}

model WorkerNodeHeartbeat {
  id             String   @id @default(cuid())
  clientId       String   @unique @map("client_id")
  ipAddress      String?  @map("ip_address")
  hardwareId     String?  @map("hardware_id")
  clientVersion  String?  @map("client_version")
  activeSessions Int      @default(0) @map("active_sessions")
  lastSeenAt     DateTime @default(now()) @map("last_seen_at")
  createdAt      DateTime @default(now()) @map("created_at")

  @@index([lastSeenAt])
  @@map("worker_node_heartbeats")
}

model ServerSetting {
  key         String   @id
  value       Json
  updatedAt   DateTime @updatedAt @map("updated_at")

  @@map("server_settings")
}
```

#### 1.2. Chạy Migration & Generate Prisma Client
```bash
npx prisma migrate dev --name add_server_anomalies_and_worker_nodes
npx prisma generate
```

---

### 🔹 GIAI ĐOẠN 2: XÂY DỰNG CÁC BACKEND SERVICES & ANOMALY ENGINE

#### 2.1. Tạo Service Đo Lường Hệ Thống: `src/backend/services/server-metrics.service.ts`
- **Nhiệm vụ**: Thu thập CPU, Memory (Vật lý + Node.js Heap), Disk I/O, Event Loop Lag, PostgreSQL connection latency, Active sessions count.
- **Tính năng Buffer**: Lưu trữ rolling buffer 60 phút (mỗi phút 1 snapshot) để phục vụ vẽ biểu đồ thời gian thực.

```typescript
import os from 'node:os';
import v8 from 'node:v8';
import { prisma } from '../database/prisma';

export interface MetricSnapshot {
  timestamp: string;
  cpuUsagePercent: number;
  memory: {
    totalMb: number;
    usedMb: number;
    freeMb: number;
    usagePercent: number;
    heapUsedMb: number;
    heapTotalMb: number;
  };
  eventLoopLagMs: number;
  activeSessions: number;
  outboxBacklog: number;
  dbLatencyMs: number;
}

export class ServerMetricsService {
  private static metricHistory: MetricSnapshot[] = [];
  private static readonly MAX_HISTORY_ITEMS = 60; // 60 phút

  static async collectCurrentMetrics(): Promise<MetricSnapshot> {
    const totalMem = os.totalmem();
    const freeMem = os.freemem();
    const usedMem = totalMem - freeMem;
    const heapStats = v8.getHeapStatistics();

    // Đo độ trễ Database
    const dbStart = performance.now();
    await prisma.$queryRaw`SELECT 1`;
    const dbLatencyMs = Math.round(performance.now() - dbStart);

    // Đếm sessions và outbox
    const now = new Date();
    const [activeSessions, outboxBacklog] = await Promise.all([
      prisma.sessionLock.count({ where: { expiresAt: { gt: now } } }),
      prisma.profileCloudSyncOutbox.count(),
    ]);

    // Đo tải CPU (ước tính từ load average)
    const loadAvg = os.loadavg()[0];
    const cpuCount = os.cpus().length || 1;
    const cpuUsagePercent = Math.min(100, Math.round((loadAvg / cpuCount) * 100));

    const snapshot: MetricSnapshot = {
      timestamp: new Date().toISOString(),
      cpuUsagePercent,
      memory: {
        totalMb: Math.round(totalMem / (1024 * 1024)),
        usedMb: Math.round(usedMem / (1024 * 1024)),
        freeMb: Math.round(freeMem / (1024 * 1024)),
        usagePercent: Math.round((usedMem / totalMem) * 100),
        heapUsedMb: Math.round(process.memoryUsage().heapUsed / (1024 * 1024)),
        heapTotalMb: Math.round(heapStats.heap_size_limit / (1024 * 1024)),
      },
      eventLoopLagMs: 0,
      activeSessions,
      outboxBacklog,
      dbLatencyMs,
    };

    this.metricHistory.push(snapshot);
    if (this.metricHistory.length > this.MAX_HISTORY_ITEMS) {
      this.metricHistory.shift();
    }

    return snapshot;
  }

  static getHistory(): MetricSnapshot[] {
    return [...this.metricHistory];
  }
}
```

#### 2.2. Tạo Động Cơ Phát Hiện Bất Thường: `src/backend/services/anomaly-detector.service.ts`
- **Nhiệm vụ**: Thực hiện các phép kiểm tra 5 nhóm bất thường và tự động lưu vào bảng `ServerAnomaly`, đồng thời gọi `TelegramAlertService` khi có sự cố nghiêm trọng (`CRITICAL`).

**5 Thuật toán kiểm tra cần cài đặt**:
1. `checkZombieLocks()`: Tìm các `SessionLock` có `heartbeatAt` cũ hơn 90 giây mà chưa được xóa.
2. `checkProxyPoolHealth()`: Tính tỷ lệ Proxy `DEAD` trên tổng số Proxy. Nếu > 20% hoặc có > 10 proxy chuyển sang DEAD trong 15 phút -> Báo động `PROXY_SPIKE`.
3. `checkCloudRateLimit()`: Đọc bảng `gologin_cloud_rate_limits`, nếu `reservationCount >= 25` trong cửa sổ 1 phút -> Cảnh báo `CLOUD_RATE_EXCEEDED` để tránh bị GoLogin chặn IP.
4. `checkCookieHealth()`: Đếm số lượng profile có `cookieStatus: 'DIE'` hoặc `kycStatus: 'CHECKPOINT'` tăng đột biến.
5. `checkSystemResources()`: Kiểm tra nếu Heap Used > 85% hoặc RAM > 90% hoặc Event Loop Lag > 100ms.

#### 2.3. Tạo Service Quản Lý Cụm Máy Trạm: `src/backend/services/worker-cluster.service.ts`
- Cập nhật bản ghi heartbeat khi client gửi ping: `upsertWorkerHeartbeat(clientId, ip, hardwareId, version, activeCount)`.
- Liệt kê danh sách Worker Nodes đang online (`lastSeenAt` trong vòng 2 phút).

---

### 🔹 GIAI ĐOẠN 3: XÂY DỰNG & NÂNG CẤP GATEWAY REST ENDPOINTS

Cập nhật `src/backend/routes/telemetry.routes.ts` với các endpoints:

| Phương thức | Endpoint | Vai trò | Chức năng |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/telemetry/overview` | `ADMIN` | Trả về tổng quan hệ thống, tài nguyên, trạng thái worker & GoLogin pool |
| `GET` | `/api/v1/telemetry/metrics-history` | `ADMIN` | Trả về mảng 60 snapshot phục vụ vẽ biểu đồ Recharts |
| `GET` | `/api/v1/telemetry/anomalies` | `ADMIN` | Lấy danh sách các bất thường kèm bộ lọc `resolved`, `severity`, `type` |
| `POST` | `/api/v1/telemetry/anomalies/:id/resolve`| `ADMIN` | Đánh dấu đã giải quyết sự cố |
| `POST` | `/api/v1/telemetry/anomalies/run-check` | `ADMIN` | Kích hoạt quét bất thường thủ công ngay lập tức |
| `GET` | `/api/v1/telemetry/worker-nodes` | `ADMIN` | Danh sách toàn bộ các máy trạm Worker Client |
| `POST` | `/api/v1/telemetry/maintenance-mode` | `ADMIN` | Bật/tắt chế độ bảo trì hệ thống (lưu vào `ServerSetting`) |
| `POST` | `/api/v1/telemetry/remedy/:action` | `ADMIN` | Kích hoạt khắc phục 1-Click: `reap-zombies`, `benchmark-proxies`, `flush-outbox` |
| `GET` | `/api/v1/telemetry/uptime-kuma/push` | Public / Key | Trả về HTTP 200 cho Uptime Kuma Push Monitor |

---

### 🔹 GIAI ĐOẠN 4: XÂY DỰNG GIAO DIỆN QUẢN TRỊ MÁY CHỦ (REFINE REACT)

#### 4.1. Tạo trang điều khiển chính: `src/desktop/renderer/src/pages/ServerManagementHub.tsx`
Thiết kế giao diện Dark Mode chuẩn Doanh nghiệp gồm **5 Tabs** điều khiển:

1. **Tab 1: Tổng Quan & Hạ Tầng (System Resources)**:
   - Các Metric Gauge Card: CPU %, RAM %, Disk Space, DB Latency (ms), Active Locks, Cloud Budget (x/30 req).
   - Biểu đồ **Recharts AreaChart**: Biến thiên tải CPU & RAM 60 phút qua.
   - Biểu đồ **Recharts BarChart**: Tần suất phiên hoạt động theo từng máy trạm.
2. **Tab 2: Radar Bất Thường (Real-time Anomaly Radar)**:
   - Live Feed hiển thị các bất thường (Badge `CRITICAL` màu đỏ nhấp nháy, `WARNING` vàng).
   - Nút hành động nhanh 1-Click: `[Thu hồi Zombie Locks]`, `[Kiểm tra lại Proxy]`, `[Xả hàng đợi Outbox]`.
   - Nút lọc theo trạng thái: Chưa xử lý (Active) / Đã xử lý (Resolved).
3. **Tab 3: Cụm Máy Trạm (Worker Nodes Cluster)**:
   - Bảng danh sách máy trạm: Tên Máy / Client ID, Địa chỉ IP, Hardware ID, Số Profile đang mở, Phiên bản App, Trạng thái (Online/Offline/Stale).
4. **Tab 4: Hàng Đợi & Tác Vụ Nền (Background Jobs & Outbox Queue)**:
   - Trạng thái Graphile Worker (Running, Phase, Concurrency).
   - Khối lượng Outbox Backlog đang chờ đồng bộ lên Cloud.
   - Nút kích hoạt đồng bộ cưỡng chế (Force Outbox Dispatch).
5. **Tab 5: Nâng Cấp & Bảo Trì (Upgrade & Maintenance)**:
   - Switch chuyển đổi `Chế Độ Bảo Trì (Maintenance Mode)`.
   - Nút `[Xuất JSON Snapshot Toàn Cục]` để sao lưu Database.
   - Trạng thái các bản Prisma Schema Migration đã áp dụng.

#### 4.2. Cập nhật Sidebar Navigation trong `src/desktop/renderer/src/App.tsx`
- Thêm Tab `server-hub` vào menu cho vai trò `ADMIN`.
- Đặt icon `<Server className="w-4 h-4 text-cyan-400" />` với tiêu đề `"Quản Trị Máy Chủ"`.
- Hiển thị chấm đỏ cảnh báo nếu số lượng Anomaly `CRITICAL` > 0.

---

## 🧪 PHẦN 3: YÊU CẦU KIỂM TRA & BỘ TEST BẮT BUỘC (VERIFICATION SUITE)

Grok **PHẢI** tạo các bài test tự động và chạy kiểm thử theo quy trình sau:

### 3.1. Viết Test Suite cho Động cơ Phát hiện Bất thường: `tests/anomaly-detector.test.ts`
Phải bao gồm ít nhất 5 ca kiểm thử (Test cases) với Vitest:
- `should detect zombie session locks when heartbeat is overdue`: Giả lập session có `heartbeatAt` cách đây 120s -> Kết quả trả về `AnomalyType.ZOMBIE_SESSION`.
- `should trigger PROXY_SPIKE when dead proxy ratio exceeds threshold`: Giả lập tạo 50 proxy trong đó 20 proxy chết -> Kết quả trả về `AnomalyType.PROXY_SPIKE`.
- `should warn when cloud rate limit reaches ceiling`: Giả lập `reservationCount = 28` -> Kết quả trả về `AnomalyType.CLOUD_RATE_EXCEEDED`.
- `should collect and retain 60-minute rolling metric history`: Kiểm tra `ServerMetricsService.collectCurrentMetrics()` lưu trữ đúng giới hạn 60 bản ghi.
- `should handle 1-click remediation action successfully`: Kiểm tra việc gọi hàm giải tỏa zombie lock hoạt động sạch sẽ.

### 3.2. Viết Test Suite cho Telemetry Endpoints & RBAC: `tests/telemetry-routes.test.ts`
- `should deny non-ADMIN users from accessing /api/v1/telemetry/anomalies`: Đăng nhập vai trò `OPERATOR` -> Nhận HTTP 403 Forbidden.
- `should allow ADMIN user to view anomalies and mark them resolved`: Đăng nhập vai trò `ADMIN` -> Nhận HTTP 200 OK và cập nhật trạng thái `resolved: true`.
- `should toggle maintenance mode safely`: Bật chế độ bảo trì và xác nhận cờ được ghi vào database.

---

## 📋 PHẦN 4: CHECKLIST NGHIỆM THU DÀNH CHO GROK (ACCEPTANCE CRITERIA)

Trước khi xác nhận hoàn thành, Grok phải tích đủ tất cả các mục sau:

- [ ] **TypeScript Static Check**: Chạy `npm run typecheck` đạt 0 lỗi (Exit Code 0).
- [ ] **ESLint Check**: Chạy `npm run lint` đạt 0 warning và 0 error.
- [ ] **Vitest Unit & Integration Tests**: Chạy `npm test` toàn bộ 100% test cases đều PASS (Xanh lá).
- [ ] **Database Integrity**: Đã tạo migration Prisma hợp lệ, `npx prisma migrate dev` chạy thành công không gây xung đột schema cũ.
- [ ] **Security Compliance**: Không gửi bất kỳ secret hay API key nào trong payload Telemetry.
- [ ] **UI Rendering**: Tab Quản Trị Máy Chủ render mượt mà, hỗ trợ Dark Mode, không bị giật lag khi tải biểu đồ Recharts.

---

## 💻 PHẦN 5: BẢNG LỆNH THỰC THI KIỂM TRA CHUẨN

```bash
# 1. Áp dụng Database Migration mới
npx prisma migrate dev --name add_server_anomalies_and_worker_nodes
npx prisma generate

# 2. Kiểm tra lỗi kiểu dữ liệu TypeScript
npm run typecheck

# 3. Kiểm tra cú pháp và quy tắc code
npm run lint

# 4. Chạy toàn bộ Test Suite (Bao gồm các bài test Anomaly mới)
npm test

# 5. Khởi chạy thử nghiệm Backend Server Gateway
npm run dev:server
```

> **LỜI NHẮC DÀNH CHO GROK**: Triển khai theo thứ tự từ Giai đoạn 1 đến Giai đoạn 5. Sau khi viết xong code mỗi giai đoạn, hãy chạy ngay `npm run typecheck` và `npm test` để xác minh tính đúng đắn trước khi chuyển sang giai đoạn tiếp theo!
