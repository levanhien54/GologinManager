# Gateway Deployment Runbook

This runbook deploys PostgreSQL and the Gateway with Docker Compose. Review
`RELEASE_BLOCKERS.md` before creating a production tag or distributing the
desktop application.

## 1. Configure secrets

Copy `.env.example` to `.env` and populate every required value. In
particular, `DOCKER_DATABASE_URL` is supplied as one complete URI so Docker
Compose never interpolates a raw password into a URI. Percent-encode reserved
characters in the password and use `postgres` as the host:

```text
postgresql://USER:URL_ENCODED_PASSWORD@postgres:5432/DATABASE?schema=public
```

Generate independent secrets. Do not reuse examples from documentation:

```bash
openssl rand -base64 48  # JWT_ACCESS_SECRET
openssl rand -base64 48  # JWT_REFRESH_SECRET
openssl rand -hex 32     # DATA_ENCRYPTION_KEY
```

Create the one-time admin password file outside source control:

```bash
install -d -m 700 secrets
openssl rand -base64 32 > secrets/seed-admin-password.txt
chmod 600 secrets/seed-admin-password.txt
```

### Multiple GoLogin Accounts (Bắt buộc cho quy mô 20 máy / 2000 profile)

Để tránh bị GoLogin rate limit / block account, **bắt buộc** dùng **multiple GoLogin accounts** (tối thiểu 3–5 accounts).

**Cách 1: Tạo accounts (Script)**

```bash
# Tạo 5 accounts (dùng bcrypt rounds = 12)
SEED_ADMIN_PASSWORD_FILE=secrets/seed-admin-password.txt \
  npm run script:seed-gologin-accounts
```

**Cách 2: Hoặc tạo thủ công**

```sql
INSERT INTO gologin_accounts (email, masterKey, isActive) VALUES
('account1@gologin.com', 'your_encrypted_key_here', true),
('account2@gologin.com', 'your_encrypted_key_here', true),
('account3@gologin.com', 'your_encrypted_key_here', true);
```

**Cách 3: Round-robin tự động** (đã được implement trong `gologin-cloud.service.ts`)
```
GologinAccount:
  - round-robin theo thứ tự (accountIndex++)
  - auto update lastUsedAt + launchCount
  - fallback khi hết account
```

## 2. Validate and start

```bash
docker compose config --quiet
docker compose up -d --build postgres backend-gateway
docker compose ps
```

### Quy mô 20 máy / 2000 profile (Production nhỏ)

- **Server**: 1 Gateway container (PostgreSQL + Backend)
- **Client**: 20 Desktop machines
- **Accounts**: Tối thiểu 5 GoLogin accounts (round-robin)
- **Profile**: 100 profile / máy = **2000 profile tổng**

**Lưu ý quan trọng**:  
- Mỗi account GoLogin có thể launch ~200-400 profile/ngày  
- Dùng round-robin để cân bằng tải  
- Nếu 1 account hết quota → script tự động chuyển sang account khác

The image runs as the unprivileged `node` user. Its entrypoint applies
`prisma migrate deploy` and then uses `exec`, so the Gateway receives container
termination signals directly.

Readiness must return HTTP 200 before placing the Gateway behind a proxy:

```bash
curl --fail http://127.0.0.1:4000/api/v1/health/ready
```

## 3. Bootstrap the first administrator

The bootstrap service is behind the `bootstrap` profile and is never started
by a normal `docker compose up`. Run it once after the database is healthy:

```bash
docker compose --profile bootstrap run --rm --build bootstrap-admin
```

The command hashes the supplied password with bcrypt cost 12 and upserts the
administrator. Re-running it intentionally resets that account password, so
restrict access to this command and remove the plaintext password file after
successful bootstrap.

## 4. Encrypt legacy TikTok credentials

The `twoFactorSecret`, `accountPassword`, and `recoveryEmail` fields are encrypted with the existing `DATA_ENCRYPTION_KEY` on new TikTok-stat writes. After taking and verifying a database backup, migrate legacy plaintext values once:

```bash
npm run db:encrypt-credentials
```

The migration processes profiles in bounded batches and is intended to be idempotent. Run it only with the same key that the Gateway uses; changing the key before all existing ciphertext is migrated makes encrypted values unreadable.

## 5. Upgrade

```bash
docker compose pull postgres
docker compose build --pull backend-gateway
docker compose stop backend-gateway
docker compose up -d backend-gateway
```

Database migrations are forward-only. Back up PostgreSQL before an upgrade;
rollback requires restoring a compatible backup and the previous image.

The `profile_session_lineage` migration requires a drained deployment. Every
old Gateway instance must be stopped before the new container runs migrations,
and no old binary may be restarted afterward. An old binary can create a
session lock without its matching lineage fields; a newer binary must reject a
late stop for that lock rather than risk applying state to the wrong session.
For orchestrated deployments, scale the Gateway to zero and verify all old pods
have exited. Do not use a rolling overlap for this migration.
