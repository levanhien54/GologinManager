# Production Release Blockers

Status date: 2026-08-15

The repository can be built and tested, but it must not be represented as
production-ready until every item below is resolved and re-verified.

## 1. GoLogin SDK license

The installed `gologin@3.0.3` package declares `GPL-3.0`. This contradicts the
earlier assumption that every selected dependency is permissively licensed.
Obtain a documented distribution decision from legal counsel or replace the
SDK with an approved GoLogin integration before distributing a proprietary
desktop build.

## 2. Unpatched archive vulnerabilities

After applying compatible overrides for `adm-zip`, `tar`, and `dompurify`, the
2026-08-15 production audit still reports 28 findings: 1 critical, 4 high, 18
moderate, and 5 low. The critical `decompress` archive path traversal and high
`extract-zip` symlink traversal are present through the selected GoLogin and
Puppeteer dependency chains. Their published versions do not currently offer
a compatible patched release.

The authoritative check is always the current command output:

```bash
npm ci
npm run audit:release
```

Do not use `npm audit fix --force` or suppress these advisories. A `v*` tag is
configured to fail CI while a high/critical production advisory remains. On
branch and pull-request builds the audit is visible but non-blocking so other
verification results are still produced.

## 3. Desktop launch credential

The Master GoLogin API key must remain on the Gateway, while the installed SDK
requires a credential on the workstation that launches Orbita. The supported
credential design is unresolved; see `ADR-001-gologin-launch-credential.md`.
A real Orbita launch, injection, stop, and cookie-diff smoke test is mandatory
after that decision and before release.

## 4. Desktop crash reconciliation

The encrypted stop spool deliberately keeps an entry non-deliverable until the
Orbita child process exit is confirmed. A hard OS/process crash in the narrow
window after child exit and before the synchronous `markReady` write can leave
an unready entry that blocks profile relaunch. Before production release, the
approved launcher must persist a verifiable process identity and reconcile or
terminate that exact process on startup without relying on PID alone.

Puppeteer's `targetcreated` callback also runs after a popup's first document is
created. A production smoke test must decide whether browser-level CDP
auto-attach with `waitForDebuggerOnStart` is required for the target threat
model.

## Exit criteria

- An approved GoLogin SDK license or replacement is documented.
- `npm run audit:release` exits successfully for production dependencies.
- The scoped desktop launch credential design is implemented without exposing
  the Master key.
- Unready stop entries can be reconciled after a hard Desktop/OS crash without
  killing an unrelated process or unlocking a live Orbita instance.
- A signed Windows package passes the real Orbita lifecycle smoke test.
