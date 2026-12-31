# Static Wallet Reconnect Storage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save wallet metadata on logout. Reconnect with the original primary passkey. Remove reconnect file import and export.

**Architecture:** Next.js routes use one server-only storage interface. Local SQLite ships first. Cloudflare D1 can implement the same contract when chosen for hosting.

**Tech Stack:** Node 24 `node:sqlite`, SQLite-compatible migrations, optional D1 binding, pinned WebAuthn server verifier, Playwright.

**Spec:** This plan and [current reconnect behavior](../../../../../apps/static-wallet/README.md#log-out-and-reconnect), under the [repository security boundary](../../../../../AGENTS.md). Follow [WebAuthn](https://www.w3.org/TR/webauthn-3/).

## Global Constraints

- Read repository instructions, [research](../../research/2026-09-16-personal-vault-research.md), [security-core plan](2026-09-16-personal-vault-security-core.md), [signer evaluation](../../security/signer-provider-evaluation.md), app instructions and installed Next.js docs before code changes. Resolve conflicts explicitly.
- Server stores reconnect metadata only. No signing keys, signer changes, onchain writes, extra RPC forwarding, retired apps, or mainnet. Keep existing Sepolia RPC allowlist.
- Feature off by default. Local tests use disposable SQLite and chain 31337. Any later Sepolia check is manual on an authorized disposable Safe. Review boundary before hosted enablement.
- Store only wallet format version, chain ID, Safe, salt, initializer, primary and optional secondary credential ID/public key/signer, and optional withdrawal recipients. Add deployment scope, record revision and timestamps. Authentication rows hold RP ID, primary credential ID, pinned public key, discoverable user handle and verifier-required authenticator state. Challenges expire in five minutes. No persistent login session. Exclude pending operations from backup and block logout while any active-wallet operation is pending.
- Treat backup and assertion data as private. Bind SQL parameters. Restrict store access. Keep database paths, bindings and credentials server-only. Keep raw assertions, challenges, identifiers and wallet data out of logs. Document retention, deletion and recovery before hosted use.
- First save migrates a supported wallet from existing browser storage. File-only backups have no migration path. Identify affected users before rollout.

## Review Focus

- Legacy discoverable credential lacks a saved handle and COSE key. Test first save using the existing passkey.
- Replayed assertion, stale revision, or mid-write error. Test single consume, idempotent retry and atomic writes on each connector.
- Claimed credential ID or Safe with a different key. Test no overwrite and no disclosure.
- Wrong network, same-chain profile or fresh local fixture. Test scope isolation and onchain rejection.
- Failed save or stale tab. Test local record retention and wallet-scoped logout.

---

### Task 1: Storage contract and local SQLite

**Files:** Create `apps/static-wallet/migrations/001_wallet_reconnect.sql`, `apps/static-wallet/src/app/api/wallet-backup/walletBackupStore.ts`, `apps/static-wallet/src/app/api/wallet-backup/sqliteWalletBackupStore.ts` and `apps/static-wallet/tests/wallet-backup-store.spec.mjs`.

**Interfaces:** `BackupRecord = Omit<WalletRecord, "pending">`. `WalletBackupStore` exposes async `putAttempt(attempt)`, `consumeAttempt(id, scope, now)`, `findCredential(lookup)`, `commitSave(input)`, `commitRestore(input)` and `pruneExpiredAttempts(now)`. Type payloads in the shared module. Save returns committed revision. Restore returns scoped records and revisions. Commit inputs include the verified binding and prior verifier state. Routes consume this interface only.

- [x] Add reusable contract tests. Assert scoped lookup, expired attempt rejection, one winner on concurrent consume, no overwrite by different key, stable exact retry, no stale overwrite, no partial write, and reopen persistence. Use two connections to one temp SQLite file for concurrency.
- [x] Run new tests. Confirm missing connector fails.
- [x] Add one versioned SQLite-compatible schema. Distinguish same-chain profiles and fresh local fixtures using server-configured deployment scopes. Reject ambiguous legacy scope. Key records by verified credential binding, deployment and Safe.
- [x] Implement local connector with Node 24 `DatabaseSync`. Keep file and sidecars in a private directory outside the repo. Use parameterized statements, short transactions and bounded lock timeout. Run migrations explicitly before serving requests. Pick `sqlite` at server composition only. Feature disabled if unset. Fail closed on bad configuration, missing schema or unavailable store. Do not silently switch to another store. [Node SQLite docs](https://nodejs.org/docs/latest-v24.x/api/sqlite.html)
- [x] Consume attempts atomically. Use expected revision and prior credential state in conditional commits. Pin public key and immutable setup fields. Existing records without a revision may insert or match exact stored contents. Changed records require matching revision. Exact retry keeps revision. Save success only after durable commit. Bind or update credential state and record in one atomic operation. Commit restore against fresh verified credential state. Re-run contract tests.

### Task 2: Passkey save and restore routes

**Files:** Create `apps/static-wallet/src/app/api/wallet-backup/walletBackupAuth.ts`, `apps/static-wallet/src/app/api/wallet-backup/options/route.ts`, `apps/static-wallet/src/app/api/wallet-backup/verify/route.ts` and `apps/static-wallet/tests/wallet-backup.spec.mjs`.

**Interfaces:** `POST /api/wallet-backup/options` takes `{ purpose: "save" | "restore", record?, expectedRevision? }`. Returns `{ attemptId, options }`. Save requires the record. Restore takes purpose only. `POST /api/wallet-backup/verify` takes `{ attemptId, assertion }`. Returns `{ revision }` for save or `{ records: [{ record, revision }] }` for restore.

- [x] Write failing tests for legacy first save, invalid signature, missing user verification or handle, wrong origin or RP ID, changed purpose or payload, replay, expiry, oversized input and outage. Assert no metadata disclosure on failure.
- [x] Implement discoverable assertion with empty `allowCredentials` and required user verification for both actions. Pin origin, RP ID, purpose and deployment. Bind save attempt to validated record and expected revision. Consume attempt once before verification. Require fresh options after failure.
- [x] On first save, match the asserted credential ID to the record's primary ID. Verify against the record's public key before binding it. Convert existing P-256 key bytes through reviewed library support. Capture discoverable user handle. On later attempts, use RP ID, credential ID and handle to locate the pinned key. Verify signature and authenticator state before commit. Enforce verifier counter rules for synced passkeys. Identifiers locate records. Valid assertions authorize access.
- [x] Restrict both routes to same-origin requests. Bound bodies, outstanding attempts and request rates. Use generic auth errors and `Cache-Control: no-store`. Prune expired attempts. Bind restore to verified credential and active deployment. Pin dependencies and record review in `packages/core/docs/security/dependency-review.md`. Re-run route and connector tests.

### Task 3: Replace reconnect and logout UI

**Files:** Create `apps/static-wallet/src/lib/walletBackup.ts`. Modify `ReconnectWallet.tsx`, `LogoutWallet.tsx`, `src/lib/session.ts` and wallet-session actions, storage and call sites. Remove `src/app/api/logout/route.ts` after removing its caller. Paths relative to `apps/static-wallet`. Update `tests/wallet.spec.mjs`.

- [x] Replace file-based tests. Cover first save, reconnect from empty browser storage with same authenticator, multiple records, cancel, outage, disabled store, pending operation, stale revision, rejected onchain state, stale tabs, legacy aliases and another deployment in storage.
- [x] Replace file import with **Connect with passkey**. Call the restore ceremony. Match returned primary ID to the asserted ID. Keep existing onchain inspection and local primary verification before persist. Scope saved revision to the matching browser wallet slot. A second passkey prompt is acceptable in the first version.
- [x] Make **Log out** save under the existing operation lock. Snapshot the active record. Reject pending or ambiguous records. Require commit acknowledgement and unchanged snapshot before local removal. Clear the active record, backup revision, per-wallet cache and validated matching legacy alias. Preserve other wallets. Reject ambiguous aliases. Invalidate matching tabs and block stale actions. On cancellation, conflict or outage, keep browser data and report failure.
- [x] Delete file import, export, serialization and download UI. Remove origin-wide clear. Verify `npm run wallet:test` using local fixtures. Confirm no file controls or downloads.

### Task 4: D1 connector when hosting target is chosen

Deferred. Static-wallet hosting has no selected D1 runtime. The local SQLite implementation and recovery checks proceed independently.

**Files:** Add `apps/static-wallet/src/app/api/wallet-backup/d1WalletBackupStore.ts` and binding composition for the chosen server runtime. Reuse shared schema and connector tests. Keep current Next.js hosting setup for local SQLite work.

- [ ] If D1 is selected, verify the hosting runtime can supply a server-side `WALLET_BACKUP_DB` binding to the existing Next.js routes. Use runtime preview and a disposable D1 database. Keep `node:sqlite` out of the Worker bundle. Check compatibility of the pinned WebAuthn verifier. Treat any app runtime migration as a separate review. [Cloudflare Next.js guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/nextjs/)
- [ ] Implement the same store contract with bound prepared statements. Apply the same migrations through D1 tooling. Use atomic conditional statements and D1 `batch()` for grouped writes. D1 rejects explicit transaction control statements. Guard every dependent mutation on the expected state. A zero-row conditional write does not roll back a batch by itself. Keep auth reads on the primary for first release. [D1 SQL transactions](https://developers.cloudflare.com/d1/sql-api/sql-statements/)
- [ ] Run the shared contract suite against D1 local runtime, including forced failure between writes and concurrent finish requests. Verify a fresh runtime can restore a committed backup. Verify missing binding fails closed. Keep local SQLite data local. A backend switch in an active deployment requires a separate data migration and recovery check.

### Task 5: Evidence and handoff

**Files:** Update `apps/static-wallet/README.md`, `packages/core/docs/security/call-graph.md` and `packages/core/docs/security/dependency-review.md`.

- [x] Document store selection, migrations, backup and restore, retention, first-save migration, outage behavior and private data handling. Reconnect requires the original hostname, primary passkey and committed record. Document D1 setup only if its connector ships.
- [x] Run `pnpm --filter @tiered-spending-guard/static-wallet lint`, `pnpm --filter @tiered-spending-guard/static-wallet format:check`, `npm run wallet:build` and `npm run wallet:test`. Run connector tests against a freshly migrated database. Restore a database backup and repeat reconnect with the same passkey.
- [x] Record test evidence and residual limits. Confirm existing Sepolia RPC boundary and dependency pins. Gate hosted rollout on independent review and explicit authorization.
