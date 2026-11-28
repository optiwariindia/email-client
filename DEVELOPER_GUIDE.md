# Patralaya Developer Guide

This guide explains the architecture, backend modules, security model, offline sync engine, REST API surface, and troubleshooting procedures for **Patralaya**.

---

## 1. Architecture Overview

Patralaya runs as a single Node.js + Express application (`server.ts`) on port `3000`:

- **Development (`NODE_ENV !== 'production'`)**: Mounts Vite as Express middleware (`vite.createServer({ server: { middlewareMode: true } })`) alongside `/api/*` routes.
- **Production (`NODE_ENV === 'production'`)**: Serves the static Vite bundle from `dist/` and routes all `/api/*` traffic through Express.

```text
Browser (React SPA + IndexedDB + Service Worker)
   │  Authorization: Bearer <opaque-session-token> (in-memory only)
   ▼
Express Server (server.ts -> server/routes.ts)
   ├── Auth, RBAC, Rate Limiting, IP Allowlist, Audit Logging
   ├── Credential Vault & TOTP MFA (server/crypto.ts)
   ├── IMAP / SMTP Engine (server/mailProtocol.ts -> imapflow + mailparser + nodemailer)
   └── Persistence Layer (server/storage.ts)
         ├── MongoDB 7 via Mongoose (when MONGODB_URI is set)
         └── Local JSON Fallback (data/patralaya-store.json)
```

---

## 2. Directory Structure

```text
/
├── server.ts                       # Express entrypoint (mounts API router + Vite/static dist)
├── shared/
│   └── types.ts                    # Shared TypeScript interfaces, roles, permission constants
├── server/
│   ├── crypto.ts                   # AES-256-GCM vault, scrypt password hashing, Bearer tokens, RFC 6238 TOTP
│   ├── storage.ts                  # Dual MongoDB (Mongoose) + local JSON persistence & DTO sanitizers
│   ├── routes.ts                   # All /api/* endpoints, auth middleware, RBAC checks, audit logger
│   ├── mailProtocol.ts             # Live IMAP sync, flag push, SMTP send, socket connection tester
│   └── validation.ts               # Email/address parser, host SSRF validation, NoSQL operator guard
├── src/
│   ├── App.tsx                     # App shell, auth bootstrap, offline sync reconciliation, keyboard shortcuts
│   ├── lib/
│   │   ├── api.ts                  # Typed fetch client, in-memory Bearer token, strict JSON checks
│   │   ├── offlineDb.ts            # IndexedDB wrapper (accounts, messages, syncQueue, meta)
│   │   ├── htmlSanitizer.ts        # DOMPurify sanitization + sandboxed iframe srcDoc + remote image blocker
│   │   ├── id.ts                   # HTTP/HTTPS-safe RFC 4122 UUID v4 generator
│   │   └── formatters.ts           # Date, byte-size, sender label, and avatar helpers
│   └── components/
│       ├── AuthScreen.tsx          # Clean employee/admin sign-in screen (with dynamic MFA prompt)
│       ├── LandingPage.tsx         # Product overview & env-gated Create Organization page (/landing)
│       ├── Sidebar.tsx             # Org header, Mail/Admin switcher, mailbox picker, folders, profile trigger
│       ├── MessageList.tsx         # Searchable/filterable message list
│       ├── MessageReader.tsx       # Permission-gated toolbar, sandboxed HTML reader, attachments, quick reply
│       ├── ComposeModal.tsx        # Permission-filtered composer, attachments, draft saving
│       ├── AdminConsole.tsx        # 6-tab B2B governance workspace
│       ├── ProfileSecurityModal.tsx# Password update, TOTP MFA enrollment, personal active sessions
│       └── SettingsModal.tsx       # Offline mode toggle, IndexedDB cache metrics, outbox queue, Docker info
├── public/
│   └── sw.js                       # Service Worker for offline static shell caching
├── Dockerfile                      # Multi-stage production container image
└── docker-compose.yml              # App + MongoDB 7 + optional Mailpit SMTP profile
```

---

## 3. Data Model & Storage Layer (`server/storage.ts`)

`server/storage.ts` provides a unified async repository API backed by **MongoDB (Mongoose)** when `MONGODB_URI` is configured and reachable, or `data/patralaya-store.json` as a zero-config local fallback.

### Collections / Entities
- **`organizations`**: Tenant record (`id`, `name`, `slug`, `domain`, `plan`, `sessionExpiryHours`, `requireDeviceApproval`, `allowedIpRanges`).
- **`users`**: Individual accounts (`id`, `organizationId`, `name`, `email`, `role`, `status`, `passwordHash`, `mfaEnabled`, `mfaSecretEnc`).
- **`accounts`** (Shared Mailboxes): Connected IMAP/SMTP or local mailboxes (`organizationId`, `status`, encrypted `imapPasswordEnc`/`smtpPasswordEnc`, `allowSelfSignedTls`, sync metadata).
- **`assignments`**: Per-user, per-mailbox permission grants (`organizationId`, `mailboxId`, `userId`, `permissions[]`, `active`).
- **`sessions`**: Server-tracked revocable sessions (`tokenHash` SHA-256 of the opaque Bearer token, `deviceName`, `ipAddress`, `approved`, `revokedAt`, `expiresAt`).
- **`messages`**: Cached emails (`organizationId`, `accountId`, `remoteUid`, `remoteFolder`, `folder`, `from`, `to`, `cc`, `subject`, `textBody`, `htmlBody`, `attachments`, `sentByUserId`, `sentByUserName`).
- **`auditLogs`**: Append-only organization activity records (`actorUserId`, `action`, `mailboxId`, `source: 'patralaya' | 'provider'`, `result: 'success' | 'denied' | 'error'`, `ipAddress`, `timestamp`).

### DTO Sanitization
- `toPublicUser()` strips `passwordHash` and `mfaSecretEnc`.
- `toPublicSession()` strips `tokenHash`.
- `toPublicAccount(acc, { includeServerConfig, assignedPermissions })` **always** strips `imapPasswordEnc` and `smtpPasswordEnc`. When `includeServerConfig` is `false` (all non-admin roles), it also strips `imapHost`, `imapPort`, `imapUser`, `smtpHost`, `smtpPort`, `smtpUser`, `hasImapPassword`, and `hasSmtpPassword`.

---

## 4. Security Architecture

1. **Password Hashing (`server/crypto.ts`)**: `crypto.scryptSync` with a random 16-byte salt and `crypto.timingSafeEqual` verification.
2. **Credential Vault (`server/crypto.ts`)**: AES-256-GCM authenticated encryption (`v1:<iv>:<tag>:<ciphertext>`). Decryption failures throw `CredentialDecryptionError` so the server returns an explicit error instead of silently sending blank credentials to IMAP/SMTP.
3. **Revocable Sessions**: Tokens are 32-byte random hex strings stored **only in browser JS memory** (`src/lib/api.ts`)—never in `localStorage` or `sessionStorage`. Only SHA-256 hashes are persisted server-side.
4. **MFA (`server/crypto.ts`)**: Pure-Node RFC 6238 TOTP (SHA-1, 30s period, ±1 step clock-skew tolerance, 6 digits) with Base32 secret generation and `otpauth://` URI builder.
5. **Authorization & Tenant Isolation (`server/routes.ts`)**:
   - Every protected route validates the session is non-revoked, unexpired, approved, belongs to an `active` user, and satisfies the organization's `allowedIpRanges`.
   - `checkMailboxPermissionOrDeny()` verifies tenant ownership and the required `MailboxPermission` on every read/send/reply/forward/draft/move/delete request (and inside `/api/sync/batch`). Denied attempts return HTTP `403` and append an `email.unauthorized_attempt` audit entry.
6. **Input & Email Safety**:
   - `containsNoSqlOperator` middleware rejects MongoDB `$` operator keys or prototype-pollution keys in request bodies/queries.
   - `validateMailHost` blocks loopback/private/link-local/metadata IP targets unless `ALLOW_PRIVATE_MAIL_HOSTS=true`.
   - `buildSandboxedEmailHtml()` runs `DOMPurify`, strips scripts/styles/event handlers, blocks remote `http(s)` image URLs by default, and renders inside `<iframe sandbox="" srcDoc={...}>`.
   - `loginAttempts` applies a sliding-window rate limit (10 failed logins per 15 minutes per IP + email).

---

## 5. IMAP & SMTP Protocol Handling (`server/mailProtocol.ts`)

- **Explicit TLS Configuration**: `imapSecure` and `smtpSecure` are honored directly as configured by the admin (do **not** force implicit TLS based on port number—some servers such as Stalwart serve `STARTTLS` on port `993`).
- **Self-Signed Certificates**: TLS certificate verification is enforced by default (`rejectUnauthorized: true`). Admins can opt in per mailbox via `allowSelfSignedTls: true` for self-hosted servers (Stalwart, Postfix, Dovecot) with self-signed certs.
- **SNI Support**: `servername` is passed in TLS options when connecting to hostnames so reverse-proxied or multi-domain mail servers present the right certificate.
- **Connection Tester**: `POST /api/accounts/test-draft` performs live IMAP login + mailbox listing and SMTP `transporter.verify()` with latency measurements and actionable diagnostics.

---

## 6. Offline Sync Architecture (`src/lib/offlineDb.ts` & `src/App.tsx`)

- **IndexedDB Stores (`patralaya-offline-v1`)**: `accounts`, `messages`, `syncQueue`, and `meta`.
- **KeyPath Safety**: Every `put`/`delete` validates `item.id` before touching IndexedDB, and `src/lib/api.ts` validates `content-type: application/json` before parsing responses.
- **Optimistic Writes & FIFO Queue**: When offline (real browser offline or toggled via **Work Offline**), actions (`markRead`, `toggleStar`, `move`, `delete`, `saveDraft`, `send`) update IndexedDB optimistically and enqueue a `SyncMutation`.
- **Reconciliation**: When connectivity returns or the user triggers **Flush & Sync**, queued mutations are sent to `POST /api/sync/batch`, where each mutation is individually re-checked against live server RBAC permissions before execution.
- **Shared-Browser Isolation**: `offlineDb.clearAll()` is called automatically on logout, session revocation (`401`), or whenever a different `user.id` signs in on the same browser.
- **HTTP/LAN Compatibility**: Client-generated UUIDs use `src/lib/id.ts` (`generateId()`), which falls back to `crypto.getRandomValues` when `crypto.randomUUID()` is unavailable over non-HTTPS HTTP origins.

---

## 7. REST API Reference

All routes are prefixed with `/api`. Except `/health`, `/auth/bootstrap`, `/auth/register`, and `/auth/login`, every endpoint requires `Authorization: Bearer <token>`.

### Authentication & Personal Security
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/health` | Public | Health check & active storage backend |
| `GET` | `/api/auth/bootstrap` | Public / Auth | Checks org existence, legacy mailboxes, and current session |
| `POST` | `/api/auth/register` | Public | Creates a new Organization + Owner account (adopts legacy mailboxes if first org) |
| `POST` | `/api/auth/login` | Public | Authenticates employee/admin; returns `{ mfaRequired: true }` if TOTP is enabled |
| `POST` | `/api/auth/logout` | Authenticated | Revokes the active server session |
| `POST` | `/api/auth/password` | Authenticated | Updates current user's password |
| `POST` | `/api/auth/mfa/setup` | Authenticated | Generates encrypted TOTP secret and `otpauth://` URI |
| `POST` | `/api/auth/mfa/verify` | Authenticated | Verifies 6-digit TOTP code and enables MFA |
| `POST` | `/api/auth/mfa/disable` | Authenticated | Disables MFA for the current user |

### Organization, Team, Permissions, Sessions & Audit
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` / `PUT` | `/api/organization` | Auth / Admin | Read or update org profile, plan, session TTL, device approval, IP allowlist |
| `GET` / `POST` | `/api/users` | Admin/Sup / Admin | List org employees or create a new employee |
| `PATCH` | `/api/users/:id` | Admin | Update employee name, role, status, or reset password |
| `POST` | `/api/users/:id/offboard` | Admin | Deactivate employee, revoke all sessions, disable all mailbox assignments |
| `GET` / `PUT` | `/api/assignments` | Auth / Admin or `manage_access` | List or upsert per-employee mailbox permissions |
| `GET` | `/api/sessions` | Auth (own) / Admin (org) | List active/historical sessions |
| `POST` | `/api/sessions/:id/approve` | Admin | Approve a pending device session |
| `POST` | `/api/sessions/:id/revoke` | Own / Admin | Immediately revoke a session |
| `GET` | `/api/audit-logs` | Admin / Supervisor | Query audit logs (`action`, `result`, `mailboxId`, `limit`) |

### Shared Mailboxes, Messages & Offline Sync
| Method | Endpoint | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/accounts` | Authenticated | Lists mailboxes authorized for the current user (server config stripped for non-admins) |
| `POST` | `/api/accounts/test-draft` | Admin | Live IMAP & SMTP socket verification |
| `POST` / `PUT` / `DELETE` | `/api/accounts`, `/api/accounts/:id` | Admin | Connect, update/disconnect, or remove a shared mailbox |
| `POST` | `/api/accounts/:id/sync` | `read` permission | Triggers live IMAP fetch for the mailbox |
| `GET` | `/api/messages`, `/api/messages/:id` | `read` permission | Lists or fetches authorized messages |
| `GET` | `/api/messages/:id/attachments/:attId` | `read` permission | Downloads a cached attachment |
| `PATCH` | `/api/messages/:id` | `read` or `move` | Updates `isRead`, `isStarred`, or `folder` (pushes IMAP flags when applicable) |
| `DELETE` | `/api/messages/:id` | `delete` permission | Moves to Trash (or deletes permanently with `?permanent=true`) |
| `POST` | `/api/messages/draft` | `draft` permission | Saves or updates a draft |
| `POST` | `/api/messages/send` | `send` / `reply` / `forward` | Sends email via vaulted SMTP credentials and records `sentByUserId`/`sentByUserName` |
| `POST` | `/api/sync/batch` | Per-mutation RBAC | Reconciles offline mutation queue FIFO |

---

## 8. Troubleshooting

- **`IMAP TLS handshake mismatch (wrong version number)`**: The server is speaking plaintext + `STARTTLS` rather than implicit TLS (common on port `143` or Stalwart on port `993`). Uncheck **Use implicit TLS** in **Admin → Shared Mailboxes → Configure**.
- **`DEPTH_ZERO_SELF_SIGNED_CERT` / self-signed certificate error**: Enable **Allow self-signed / custom TLS certificate** on that specific mailbox if you control the self-hosted mail server.
- **`CredentialDecryptionError` after restart**: `ENCRYPTION_KEY` changed or was unset across container restarts. Set a fixed 32-byte `ENCRYPTION_KEY` in `.env` and re-enter the mailbox password once.
- **Cannot connect to local/LAN mail server**: Set `ALLOW_PRIVATE_MAIL_HOSTS=true` in `.env` or `docker-compose.yml`.
- **Docker rebuild after pulling updates**: Always run `docker compose up -d --build` so both the Express backend and the compiled Vite frontend in `dist/` are refreshed.
