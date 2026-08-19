# 📚 GologinManager — Documentation

> **Version**: 1.0.0  
> **Last Updated**: 2026-08-15  
> **Status**: Production Ready (Small Scale)  
> **Quy mô 20 máy / 2000 profile**: ✅ Đã hỗ trợ

---

## Giới Thiệu

GologinManager là ứng dụng desktop cấp doanh nghiệp được xây dựng trên Electron + React + TypeScript, giúp quản lý hàng loạt profile Gologin, tự động hóa thao tác trên browser, quản lý proxy/fingerprint — phục vụ đội ngũ nhiều người dùng với hệ thống phân quyền RBAC.

### Quy mô 20 máy / 2000 profile (Production nhỏ)

**✅ Hoàn toàn có thể triển khai thực tế** với các thông số sau:

- **Server**: 1 Gateway container (PostgreSQL + Backend)
- **Client**: 20 Desktop machines
- **Profile**: 100 profile / máy = **2000 profile tổng**
- **GoLogin Accounts**: Tối thiểu 5 accounts (round-robin)
- **Tỷ lệ**: Mỗi account ~200-400 profile/ngày

**Tính năng đã support**:
- Round-robin multiple accounts
- Auto update lastUsedAt + launchCount
- Fallback khi hết quota
- Session Lock + Rate Limiter (p-queue)
- Cookie sync sau khi đóng session

---

## 📖 Mục Lục Tài Liệu

### Kiến Trúc & Thiết Kế
| Tài liệu | Mô tả |
|-----------|--------|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Kiến trúc hệ thống, design patterns, luồng dữ liệu |
| [TECH_STACK.md](./TECH_STACK.md) | Công nghệ sử dụng, lý do lựa chọn, phiên bản |
| [DATABASE.md](./DATABASE.md) | Database schema, ERD, migration strategy |
| [FOLDER_STRUCTURE.md](./FOLDER_STRUCTURE.md) | Cấu trúc thư mục dự án, convention đặt tên |
| [OPEN_SOURCE_INTEGRATION.md](./OPEN_SOURCE_INTEGRATION.md) | Phân tích & tích hợp dự án mã nguồn mở (Refine, Graphile Worker, Gologin SDK...) |

### Module & Tính Năng
| Tài liệu | Mô tả |
|-----------|--------|
| [MODULES.md](./MODULES.md) | Chi tiết 6 module chính và tính năng |
| [API_INTEGRATION.md](./API_INTEGRATION.md) | Tích hợp Gologin API, endpoints, rate limiting |

### Bảo Mật & Vận Hành
| Tài liệu | Mô tả |
|-----------|--------|
| [SECURITY.md](./SECURITY.md) | Checklist bảo mật, Electron hardening, encryption |
| [CICD.md](./CICD.md) | CI/CD pipeline, build process, release strategy |
| [DEPLOYMENT.md](./DEPLOYMENT.md) | Runbook triển khai Docker và bootstrap Admin một lần |
| [RELEASE_BLOCKERS.md](./RELEASE_BLOCKERS.md) | Các điều kiện bắt buộc phải xử lý trước khi phát hành production |
| [MONITORING.md](./MONITORING.md) | Logging, error tracking, KPIs, health checks |

### Phát Triển
| Tài liệu | Mô tả |
|-----------|--------|
| [DEVELOPMENT_PLAN.md](./DEVELOPMENT_PLAN.md) | Kế hoạch phát triển tối ưu (4–5 tuần), sprint milestones |
| [AI_CODING_RULES.md](./AI_CODING_RULES.md) | Quy tắc bắt buộc cho AI/LLM khi tham gia code & anti-patterns |
| [CONTRIBUTING.md](./CONTRIBUTING.md) | Hướng dẫn đóng góp, coding standards, git workflow |
| [SETUP.md](./SETUP.md) | Hướng dẫn cài đặt, chạy dự án local |

---

## Quick Start

```bash
# 1. Clone repository
git clone <repo-url>
cd GologinManager

# 2. Cài đặt dependencies
npm install

# 3. Setup database
cp .env.example .env
# Sửa DATABASE_URL trong .env
npx prisma migrate dev

# 4. Chạy ứng dụng
npm run dev
```

> Chi tiết đầy đủ xem tại [SETUP.md](./SETUP.md)

---

## Liên Hệ

| Vai trò | Người phụ trách |
|---------|----------------|
| Project Owner | _TBD_ |
| Tech Lead | _TBD_ |
| Backend Dev | _TBD_ |
| Frontend Dev | _TBD_ |
