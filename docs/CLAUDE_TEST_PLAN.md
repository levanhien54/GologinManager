# Context

Người dùng đang yêu cầu **đánh giá lại toàn bộ dự án trước khi áp dụng thực tế**, với trọng tâm mới là kiểm tra tuyên bố: **“Direct Orbita Launcher (Zero-Cloud Token) đã hoàn thành”** có đúng với thiết kế và hiện trạng code hay không. Ngoài việc xác minh claim này, người dùng còn muốn có **một kế hoạch kiểm tra/đánh giá thực tế** để đội Antigravity thực hiện, thay vì chỉ dựa vào unit test hoặc báo cáo hoàn thành.

Qua exploration, phần Direct Orbita Launcher có **một phần đúng và một phần bị nói quá**:
- Đúng: Desktop hiện đã có đường chạy **spawn Orbita cục bộ trực tiếp** qua `OrbitaProcessLauncher`, không dùng flow launch profile bằng token của GoLogin SDK, và không thấy GoLogin Master API key được đưa xuống client.
- Không đúng nếu hiểu theo nghĩa mạnh: hệ thống **không hề “zero cloud” hoặc “zero API dependency”**. Desktop vẫn phụ thuộc Gateway để auth, lấy `CleanLaunchPayload`, heartbeat, stop-session và sync trạng thái. Ngoài ra, nếu máy chưa có Orbita hợp lệ thì `orbita-downloader.ts` vẫn dùng `gologin` SDK để hỏi thông tin phiên bản và tải browser từ hạ tầng GoLogin.
- Chưa đủ bằng chứng production: phần lớn test hiện tại vẫn là mocked/service-level; chưa có bằng chứng runtime thật trên workstation Windows sạch cho toàn bộ vòng đời launch → inject → proxy → heartbeat → stop → crash recovery.

Vì vậy, kế hoạch nên tập trung vào 3 đầu việc rõ ràng:
1. **Xác minh claim kỹ thuật** của Direct Orbita Launcher theo đúng phạm vi thật.
2. **Đánh giá readiness toàn dự án để đưa vào vận hành thực tế**, theo release gates chứ không theo cảm giác “đã có code”.
3. **Viết một test/audit plan thực chiến cho Antigravity** với ma trận kiểm thử, bằng chứng cần thu thập, và tiêu chí pass/fail.

# Recommended approach

## 1. Lập “claim ledger” cho Direct Orbita Launcher và chốt lại tuyên bố chính xác

**Mục tiêu:** không dùng wording mơ hồ như “zero-cloud” nếu code không chứng minh được; thay vào đó chốt claim nào đúng, claim nào chỉ đúng một phần, claim nào bị contradicted.

**Files/doc nguồn chính:**
- `src/desktop/main/services/session-lifecycle.manager.ts`
- `src/desktop/main/services/client-injector.service.ts`
- `src/desktop/main/services/orbita-process-launcher.ts`
- `src/desktop/main/services/orbita-downloader.ts`
- `src/desktop/main/services/launch-credential.provider.ts`
- `src/backend/services/payload-sanitizer.service.ts`
- `src/backend/services/gologin-cloud.service.ts`
- `docs/ADR-001-gologin-launch-credential.md`
- `docs/API_INTEGRATION.md`
- `docs/RELEASE_BLOCKERS.md`
- `docs/ARCHITECTURE.md`
- `docs/SETUP.md`

**Kết luận kỹ thuật cần phản ánh trong plan:**
- Claim đúng: **Direct local Orbita spawning is implemented**.
- Claim đúng có điều kiện: **Desktop không dùng GoLogin SDK token-launch path và không nhận Master API key**.
- Claim sai hoặc quá đà: **“Zero-Cloud” / “Zero API dependency”**.
- Claim chưa được chứng minh: **production-ready**, **offline-capable launch**, **crash-safe reconciliation**, **full proxy failover**.

**Cách dùng khi triển khai đánh giá:**
- Mỗi claim phải có: file chứng minh, test case chứng minh, bằng chứng runtime, và trạng thái: `Confirmed`, `Scope-limited`, `Contradicted`, `Not verified`, hoặc `Release blocker`.

## 2. Đánh giá readiness toàn dự án theo release gates thay vì theo test mock

**Mục tiêu:** biến việc “đánh giá lại toàn bộ dự án” thành một chuỗi gate thực tế, có tiêu chí pass/fail rõ ràng.

### Gate G0 — Static, dependency, config, security baseline

**Phạm vi:**
- Verify `lint`, `typecheck`, unit/integration tests, build scripts.
- So khớp docs với code/build thực tế.
- Rà license/vulnerability/release blockers.
- Kiểm tra boundary secret thực tế trong source, bundle, config.

**Files chính:**
- `package.json`
- `.github/workflows/ci.yml`
- `electron-builder.yml`
- `vitest.config.ts`
- `docs/RELEASE_BLOCKERS.md`
- `docs/DEVELOPMENT_PLAN.md`
- `docs/PRODUCTION_DEPLOYMENT_PLAN.md`
- `docs/README.md`
- `docs/CICD.md`

**Điểm đặc biệt cần xác minh:**
- Có mismatch giữa docs và reality: release workflow, artifact type, MSI/portable claims, E2E claims, “production ready” wording.
- `gologin@3.0.3` và các dependency issues phải được xem là release gate thật.

### Gate G1 — Real Gateway + DB + auth/session boundary

**Phạm vi:**
- Chạy backend trong môi trường production-shaped.
- Verify login/refresh/logout/expired token.
- Verify session lock, heartbeat, stop-session, idempotent receipt, cookie outbox.
- Verify role/permission boundary.
- Kiểm tra response nào đang lộ thông tin nhạy cảm không cần thiết.

**Files chính:**
- `src/backend/routes/profile.routes.ts`
- `src/backend/services/session-lock.service.ts`
- `src/backend/services/session-stop.service.ts`
- `src/backend/services/profile-cloud-sync-outbox.service.ts`
- `src/backend/services/gologin-cloud.service.ts`
- `src/backend/services/payload-sanitizer.service.ts`

**Rủi ro cần chú ý:**
- `publicProfileSelect` hiện đang chứa các field nhạy cảm như `twoFactorSecret`, `accountPassword`, `recoveryEmail`; phải xác minh đây là chủ đích và đúng RBAC, nếu không thì là blocker.

### Gate G2 — Packaged Electron trên máy Windows sạch

**Phạm vi:**
- Test đúng artefact release chứ không test dev mode.
- Install/uninstall/upgrade.
- Verify startup, auth, Gateway connectivity, settings, updater behavior.
- Ghi nhận hành vi dưới quyền user thường, Windows Defender/AV, disk/temp permissions.

**Files chính:**
- `electron-builder.yml`
- `src/desktop/main/index.ts`
- `src/desktop/main/updater.ts`
- `src/desktop/renderer/src/pages/SettingsPage.tsx`
- `dist/` artifacts

**Điểm cần chứng minh:**
- Bản đóng gói thực sự chạy được, không chỉ `npm run electron:build` thành công.
- Tài liệu deployment phải khớp với artifact thực sự được build.

### Gate G3 — Real Orbita lifecycle

**Phạm vi:**
- Provision/install Orbita thật.
- Launch Orbita thật qua desktop app.
- Verify CDP endpoint, cookie injection, localStorage injection, fingerprint settings, proxy routing.
- Verify relaunch/stop/cleanup thực tế.

**Files chính:**
- `src/desktop/main/services/orbita-downloader.ts`
- `src/desktop/main/services/orbita-process-launcher.ts`
- `src/desktop/main/services/client-injector.service.ts`
- `src/desktop/main/services/proxy-tunnel.service.ts`
- `src/desktop/main/services/session-lifecycle.manager.ts`

**Điểm phải chốt rõ:**
- Nếu máy đã có Orbita hợp lệ thì direct launch có thể không gọi GoLogin infra.
- Nếu chưa có Orbita, downloader vẫn chạm GoLogin-hosted API/S3 → claim “zero-cloud” không đứng vững.
- Cần test cả 2 trường hợp: pre-provisioned workstation và clean workstation.

### Gate G4 — Failure injection & crash recovery

**Phạm vi:**
- Kill Electron.
- Kill Orbita.
- Mất Gateway giữa launch/heartbeat/stop.
- Crash trước/sau spool staging, trước/sau `markReady`.
- OS restart đột ngột.

**Files chính:**
- `src/desktop/main/services/session-lifecycle.manager.ts`
- `src/desktop/main/services/session-stop-spool.service.ts`
- `src/desktop/main/services/client-injector.service.ts`
- `src/backend/services/session-stop.service.ts`
- `src/backend/services/session-lock.service.ts`
- `docs/RELEASE_BLOCKERS.md`

**Kết luận cần giữ trong plan:**
- Hiện chưa thấy persisted process identity / restart reconciliation đủ mạnh.
- Đây phải được xem là **release blocker** cho rollout rộng.

### Gate G5 — State durability & cookie/cloud sync

**Phạm vi:**
- No-op cookie sync.
- One-cookie change.
- delete/expire/add cookie.
- localStorage đa origin.
- Gateway outage trong lúc stop.
- replay/idempotency.

**Files chính:**
- `src/backend/services/cookie-state.service.ts`
- `src/backend/services/session-stop.service.ts`
- `src/backend/services/profile-cloud-sync-outbox.service.ts`
- `src/desktop/main/services/session-stop-spool.service.ts`

**Điểm cần nhấn mạnh:**
- Không được nói “desktop đã làm cookie diff hoàn chỉnh” nếu phần quyết định canonical diff đang ở backend.

### Gate G6 — Proxy behavior & scale

**Phạm vi:**
- direct/no-proxy
- authenticated HTTP proxy
- authenticated SOCKS5 proxy
- dead proxy before launch
- live proxy failure after launch
- concurrency theo mức pilot dự kiến

**Files chính:**
- `src/desktop/main/services/proxy-tunnel.service.ts`
- `src/backend/services/proxy-pool.service.ts`
- `src/backend/jobs/proxy-cron.worker.ts`
- `src/backend/services/session-lock.service.ts`

**Kết luận cần bám sát:**
- Auto failover runtime sau khi browser đã chạy chưa được chứng minh đầy đủ.
- Chỉ nên claim phần nào thực sự test pass.

## 3. Viết kế hoạch kiểm tra cho Antigravity theo format evidence-driven

**Mục tiêu:** Antigravity không chỉ “đọc code và nhận xét”, mà phải có một gói audit chạy được trên môi trường thật.

**Bản kế hoạch giao Antigravity cần gồm:**
- Mục tiêu audit.
- Claim ledger.
- Test matrix theo Gate G0 → G6.
- Mỗi test case có: ID, precondition, steps, expected result, actual result, evidence required, severity if failed.
- Danh sách artifact phải nộp lại:
  - installer hash
  - version/app build info
  - screenshots
  - logs desktop/backend
  - process tree
  - proxy egress evidence
  - CDP/DevTools observations
  - DB/audit/outbox evidence
  - secret scan results
  - dependency/license results
- Kết luận cuối mỗi claim: `Confirmed`, `Scope-limited`, `Contradicted`, `Not verified`, `Blocked`.

**Representative docs cần Antigravity đối chiếu:**
- `docs/ADR-001-gologin-launch-credential.md`
- `docs/API_INTEGRATION.md`
- `docs/RELEASE_BLOCKERS.md`
- `docs/DEVELOPMENT_PLAN.md`
- `docs/PRODUCTION_DEPLOYMENT_PLAN.md`
- `docs/README.md`

## 4. Định hướng output cuối cùng khi triển khai đánh giá

**Output 1 — Đánh giá claim “Direct Orbita Launcher (Zero-Cloud Token)”**
Phải chốt theo wording chính xác:
- **Nên chấp nhận:** “Direct local Orbita spawning is implemented; Desktop không dùng GoLogin token-launch path và không giữ Master API key.”
- **Không nên chấp nhận:** “Zero-cloud”, “cloud-independent”, “production-complete”, “fully offline”, “đã sẵn sàng áp dụng thực tế rộng rãi”.

**Output 2 — Đánh giá toàn dự án trước khi áp dụng thực tế**
Kỳ vọng verdict hiện tại, trừ khi runtime audit chứng minh ngược lại:
- **Not production-ready / Pilot only**
- Có thể cho pilot nội bộ có kiểm soát sau khi qua G1–G3
- Chưa nên rollout rộng cho vận hành thực tế trước khi đóng G4 + release blockers

**Output 3 — Bản kế hoạch giao Antigravity**
- Một tài liệu kiểm tra thực chiến theo gates.
- Có checklist bằng chứng và điều kiện pass/fail.
- Nhấn mạnh rằng mocked tests và “completion report” không đủ làm bằng chứng release.

# Critical files to review or modify in the implementation phase

Nguồn kỹ thuật chính:
- `src/desktop/main/services/session-lifecycle.manager.ts`
- `src/desktop/main/services/client-injector.service.ts`
- `src/desktop/main/services/orbita-process-launcher.ts`
- `src/desktop/main/services/orbita-downloader.ts`
- `src/desktop/main/services/launch-credential.provider.ts`
- `src/desktop/main/services/session-stop-spool.service.ts`
- `src/backend/routes/profile.routes.ts`
- `src/backend/services/session-lock.service.ts`
- `src/backend/services/session-stop.service.ts`
- `src/backend/services/profile-cloud-sync-outbox.service.ts`
- `src/backend/services/gologin-cloud.service.ts`
- `src/backend/services/payload-sanitizer.service.ts`

Nguồn tài liệu cần đối chiếu/cập nhật:
- `docs/ADR-001-gologin-launch-credential.md`
- `docs/API_INTEGRATION.md`
- `docs/RELEASE_BLOCKERS.md`
- `docs/DEVELOPMENT_PLAN.md`
- `docs/PRODUCTION_DEPLOYMENT_PLAN.md`
- `docs/README.md`
- `docs/CICD.md`
- `electron-builder.yml`
- `.github/workflows/ci.yml`

# Verification

## Xác minh claim kỹ thuật
- Trace toàn bộ đường launch thực tế từ renderer → IPC → session lifecycle → injector → Orbita spawn.
- Ghi rõ điểm nào còn gọi Gateway, điểm nào còn gọi GoLogin infra, điểm nào thật sự local-only.
- Verify bundle/release artifacts không chứa Master API key hoặc token launch flow đang được dùng ở runtime.

## Xác minh runtime thực tế
- Chạy trên Windows sạch với packaged app.
- Test clean machine và pre-provisioned Orbita machine.
- Test login/launch/heartbeat/stop/relaunch với Gateway thật.
- Test proxy thật, crash thật, restart thật.
- Thu thập đầy đủ logs/evidence thay vì chỉ dựa vào pass/fail từ unit tests.

## Xác minh release readiness
- Đối chiếu docs với artifact/build/release workflow thật.
- Rà blocker license/vulnerability/credential design.
- Chỉ kết luận production-ready khi các gate đều có evidence pass; nếu không, giữ verdict pilot-only hoặc blocked.
