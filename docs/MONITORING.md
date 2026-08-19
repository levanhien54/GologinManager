# Monitoring và logging

> **Phạm vi**: Backend Gateway và ứng dụng Electron hiện tại
> **Cập nhật**: 2026-08-18

## 1. Logging

Ứng dụng desktop dùng `electron-log` qua `src/desktop/main/utils/logger.ts`.

- Mức ghi file: `info` trở lên.
- Giới hạn file: 10 MB mỗi file.
- Định dạng: `[YYYY-MM-DD HH:mm:ss.SSS] [level] message`.
- Auto-updater dùng cùng logger và ghi các sự kiện kiểm tra, có bản cập nhật, đã mới nhất và lỗi.
- Code hiện tại không cấu hình Winston, `winston-daily-rotate-file` hoặc Sentry. Không có transport ghi log vào database.

Các service desktop ghi chủ yếu các sự kiện vòng đời phiên, Orbita, proxy, cache, đồng bộ và lỗi shutdown. Không được ghi secret, access token hoặc Master GoLogin API key vào log.

### Vị trí log

`electron-log` chọn đường dẫn theo nền tảng và cấu hình mặc định của thư viện. Không có mã nguồn nào tạo thư mục `%APPDATA%/GologinManager/logs`, file `app-*.log`, `error-*.log` hoặc mục Settings để mở thư mục log; không nên dùng các đường dẫn đó như cam kết vận hành.

## 2. Health endpoint của Gateway

Backend lắng nghe mặc định tại `HOST=127.0.0.1`, `PORT=4000` (`src/backend/server.ts`):

| Endpoint | Kết quả |
|----------|---------|
| `GET /api/v1/health` | Trả HTTP 200 với `status: "ok"`, tên service và timestamp; đây là liveness cơ bản. |
| `GET /api/v1/health/ready` | Kiểm tra PostgreSQL và trạng thái Graphile Worker. Trả `status: "ready"` khi cả hai sẵn sàng; nếu không trả HTTP 503 với `status: "not_ready"` và nguyên nhân tương ứng. |

Gateway khởi động `SessionReaperService` với chu kỳ 60 giây. Việc kiểm tra sức khỏe proxy do lịch của Graphile Worker đảm nhiệm; không có lịch health-check tổng quát 30 giây/5 phút/10 phút như tài liệu cũ.

## 3. Metrics và telemetry

`ServerMetricsService` (`src/backend/services/server-metrics.service.ts`) thu thập snapshot khi được gọi, gồm:

- CPU ước tính từ load average;
- tổng, đã dùng, còn trống và phần trăm bộ nhớ; heap đã dùng và giới hạn heap;
- event-loop lag;
- số session đang active và backlog của profile cloud-sync outbox;
- độ trễ truy vấn `SELECT 1` tới PostgreSQL;
- tổng proxy, proxy `ACTIVE` và health ratio.

Lịch sử giữ tối đa 60 snapshot trong bộ nhớ tiến trình; không có persistence hoặc hệ thống time-series bên ngoài. Các route telemetry hiện được đăng ký tại `/api/v1/telemetry`; chi tiết payload và quyền truy cập phải theo `src/backend/routes/telemetry.routes.ts` và schema telemetry thực tế.

Không có mã thu thập KPI mục tiêu, Sentry crash-free rate, Prometheus exporter, alert rule, desktop notification alerting hoặc dashboard monitoring trong phạm vi hiện tại.

## 4. Chẩn đoán thủ công

Chạy:

```bash
npm run health
```

`health-check.ts` kiểm tra kết nối PostgreSQL, đếm profile/proxy/user/automation task, thống kê proxy `ACTIVE`/`DEAD` và xác nhận `GOLOGIN_MASTER_API_KEY` đã cấu hình. Nếu có lỗi hoặc thiếu secret, tiến trình đặt exit code `1`; script không chạy theo lịch và không gửi cảnh báo ra ngoài.

## 5. Auto-update desktop

`src/desktop/main/updater.ts` dùng `electron-updater` với logger `electron-log`:

- tắt tự động tải (`autoDownload = false`);
- chỉ gọi `checkForUpdatesAndNotify()` khi `NODE_ENV` khác `development`;
- kiểm tra khi khởi tạo cửa sổ sau `ready-to-show`;
- gửi IPC `updater:available` khi có bản cập nhật;
- không có timer kiểm tra mỗi 4 giờ và không có handler `update-downloaded` trong mã hiện tại.

Nguồn publish của `electron-builder` là GitHub với owner `gologinmanager`, repository `gologinmanager-app` (xem `electron-builder.yml`).
