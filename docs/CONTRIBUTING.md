# 🤝 Contributing Guide

> **Last Updated**: 2026-08-14

---

## 1. Getting Started

Xem [SETUP.md](./SETUP.md) để cài đặt môi trường phát triển.

---

## 2. Git Workflow

### 2.1 Branch Strategy

```
main ─────────────────────────────────────────── Production
  │
  └── develop ────────────────────────────────── Integration
        │
        ├── feature/profile-crud ──────────────── Feature
        ├── feature/proxy-health-check ────────── Feature
        ├── fix/login-jwt-expiry ──────────────── Bugfix
        ├── refactor/proxy-pool-logic ─────────── Refactor
        └── hotfix/security-patch ─────────────── Hotfix → main
```

### 2.2 Branch Naming

```
<type>/<short-description>

# Types:
feature/    # Tính năng mới
fix/        # Sửa bug
refactor/   # Refactor code
docs/       # Cập nhật documentation
test/       # Thêm/sửa tests
chore/      # Cập nhật tooling, deps
hotfix/     # Fix khẩn cấp trên production

# Ví dụ:
feature/profile-bulk-delete
fix/proxy-timeout-handling
refactor/extract-task-queue
```

### 2.3 Pull Request Process

1. Tạo branch từ `develop`
2. Commit theo Conventional Commits
3. Push & tạo PR → `develop`
4. PR template tự động fill
5. CI pipeline chạy (lint, test, build)
6. Code review (≥ 1 approval)
7. Squash merge

---

## 3. Commit Convention

### Format

```
<type>(<scope>): <subject>

[optional body]

[optional footer(s)]
```

### Types

| Type | Mô tả | Ví dụ |
|------|--------|-------|
| `feat` | Tính năng mới | `feat(profile): add bulk delete support` |
| `fix` | Sửa bug | `fix(proxy): handle timeout in health check` |
| `docs` | Documentation | `docs(api): update Gologin endpoint list` |
| `style` | Formatting, whitespace | `style: fix indentation in proxy service` |
| `refactor` | Code refactor | `refactor(auth): extract JWT logic to helper` |
| `test` | Tests | `test(profile): add unit tests for sync` |
| `chore` | Tooling, deps | `chore: upgrade prisma to v6.1` |
| `perf` | Performance | `perf(ui): virtualize profile list` |
| `ci` | CI/CD changes | `ci: add security audit job` |
| `revert` | Revert commit | `revert: revert "feat(proxy): add rotation"` |

### Scope (Optional)

```
auth, profile, proxy, automation, dashboard, settings, db, ipc, ui, api, ci
```

### Rules

- Subject: imperative mood, lowercase, no period
- Body: wrap at 72 characters
- Footer: `BREAKING CHANGE:` for breaking changes, `Closes #123` for issue refs

---

## 4. Code Standards

### 4.1 TypeScript

```typescript
// ✅ DO: Use strict types
function getProfile(id: string): Promise<Profile | null> { }

// ❌ DON'T: Use 'any'
function getProfile(id: any): Promise<any> { }

// ✅ DO: Use enums for fixed values
enum ProfileStatus { ACTIVE = 'ACTIVE', INACTIVE = 'INACTIVE' }

// ❌ DON'T: Use magic strings
if (profile.status === 'active') { }

// ✅ DO: Use Zod for runtime validation
const schema = z.object({ name: z.string().min(1) });
const result = schema.safeParse(input);

// ❌ DON'T: Trust user input
const name = input.name; // Could be anything!
```

### 4.2 React Components

```tsx
// ✅ DO: Use functional components with TypeScript
interface ProfileCardProps {
  profile: Profile;
  onEdit: (id: string) => void;
  onDelete: (id: string) => void;
}

export function ProfileCard({ profile, onEdit, onDelete }: ProfileCardProps) {
  return ( /* ... */ );
}

// ❌ DON'T: Use class components or untyped props
export function ProfileCard(props: any) { }

// ✅ DO: Co-locate related files
// components/profiles/ProfileCard.tsx
// components/profiles/ProfileCard.test.tsx

// ✅ DO: Keep components focused
// Each component should do ONE thing well
```

### 4.3 Error Handling

```typescript
// ✅ DO: Use Result pattern for services
type Result<T, E = Error> = 
  | { success: true; data: T }
  | { success: false; error: E };

// ✅ DO: User-friendly error messages
throw new AppError('PROFILE_NOT_FOUND', 'Profile không tồn tại');

// ❌ DON'T: Swallow errors
try { await riskyOperation(); } catch (e) { /* nothing */ }

// ❌ DON'T: Expose internal errors to UI
catch (e) { showToast(e.stack); } // NO!
```

---

## 5. Testing Standards

### 5.1 Test File Location

- Unit tests: `tests/unit/` (mirror src structure)
- Integration tests: `tests/integration/`
- E2E tests: `tests/e2e/flows/`

### 5.2 Test Naming

```typescript
describe('ProfileService', () => {
  describe('createProfile', () => {
    it('should create a profile and sync with Gologin', async () => { });
    it('should throw if user does not have permission', async () => { });
    it('should validate input with Zod schema', async () => { });
  });
});
```

### 5.3 Coverage Requirements

| Metric | Minimum |
|--------|:-------:|
| Unit test coverage (services) | 80% |
| Unit test coverage (repositories) | 70% |
| Integration test coverage (IPC) | 60% |
| Overall coverage | 70% |

---

## 6. Code Review Checklist

Reviewer should check:

- [ ] Code follows TypeScript strict mode (no `any`)
- [ ] Proper error handling (no swallowed errors)
- [ ] Input validation with Zod at boundaries
- [ ] Tests added/updated for changes
- [ ] No security issues (hardcoded secrets, SQL injection)
- [ ] Performance impact considered
- [ ] Documentation updated (JSDoc, README)
- [ ] No console.log left in production code
- [ ] Proper loading/error states in UI
- [ ] Accessibility (keyboard nav, aria labels)

---

## 7. Release Process

1. All PRs merged to `develop`
2. Create release branch: `release/v1.x.x`
3. Run full test suite
4. Update `CHANGELOG.md`
5. Bump version in `package.json`
6. Merge to `main`
7. Tag: `git tag v1.x.x`
8. Push tag → triggers release pipeline
9. Verify GitHub Release & installer download
10. Merge `main` back to `develop`
