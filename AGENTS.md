# AGENTS.md

Guidance for AI coding agents and human contributors working on **Patralaya** (Secure Shared Email Access & Management Platform).

---

## Project Snapshot

- **Stack**: React 19 + TypeScript + Tailwind CSS v4 (Vite 8) on the frontend; ExpressJS + TypeScript (`server.ts`) on the backend; MongoDB 7 (Mongoose) with local JSON fallback (`data/patralaya-store.json`); `imapflow`, `mailparser`, `nodemailer` for mail protocols; IndexedDB for offline sync.
- **Entry Points**:
  - Backend & dev server: `server.ts` (runs on port `3000`; mounts Vite middleware in dev, serves `dist/` in prod).
  - API routes & RBAC: `server/routes.ts`
  - Storage layer: `server/storage.ts`
  - Cryptography & MFA: `server/crypto.ts`
  - Mail protocols: `server/mailProtocol.ts`
  - Shared types & permission constants: `shared/types.ts`
  - Frontend root: `src/App.tsx`

---

## Essential Commands

```bash
npm run dev     # Express + Vite middleware on http://localhost:3000
npm run lint    # TypeScript check (tsc --noEmit)
npm run build   # Production Vite client (dist/) + esbuild server (dist-server/) build
npm run start   # Production server (node dist-server/server.mjs)
```

Always run both `npm run build` and `npm run lint` after code changes to verify clean compilation and types.

---

## Non-Negotiable Security & Multi-Tenant Invariants

When modifying any file in this repository, **never violate** these rules:

1. **Zero Credential Exposure**:
   - Never return `imapPasswordEnc`, `smtpPasswordEnc`, `passwordHash`, `mfaSecretEnc`, or `tokenHash` in any API response. Always pass records through `toPublicAccount`, `toPublicUser`, and `toPublicSession`.
   - For non-admin users (`employee`, `supervisor`), `toPublicAccount` MUST be called with `includeServerConfig: false` so IMAP/SMTP hosts, ports, and usernames are never sent to employee browsers.
2. **Server-Side RBAC & Tenant Isolation**:
   - Every mailbox, message, attachment, and offline batch mutation MUST call `checkMailboxPermissionOrDeny()` (or filter strictly by `auth.organization.id` and `getAccessibleMailboxes(auth)`).
   - Employees are deny-by-default: they only access mailboxes with an active `MailboxAssignment` granting at least `read`.
   - Never rely solely on frontend button hiding for permission enforcement; always enforce on the server and log denied attempts (`email.unauthorized_attempt`).
3. **In-Memory Session Tokens & Shared-Browser Isolation**:
   - Keep the Bearer token strictly in module memory inside `src/lib/api.ts`. **Never** write session tokens to `localStorage` or `sessionStorage`.
   - Always call `offlineDb.clearAll()` on logout, `UnauthorizedError` (`401`), or user switch so cached emails never leak across employees sharing a browser.
4. **Input, SSRF, NoSQL & XSS Defenses**:
   - Preserve the `containsNoSqlOperator` middleware in `server/routes.ts`.
   - Keep `validateMailHost` checks in `server/mailProtocol.ts` (allowing private hosts only when `ALLOW_PRIVATE_MAIL_HOSTS=true`).
   - Always render HTML email bodies through `buildSandboxedEmailHtml()` (`DOMPurify` + `<iframe sandbox="" srcDoc={...}>`) with remote images blocked by default. Never use `dangerouslySetInnerHTML` for untrusted email content.
5. **Immediate Revocation & Offboarding**:
   - Sessions are validated against live server state (`revokedAt`, `expiresAt`, `approved`, and `user.status === 'active'`) on every request. Do not replace revocable server sessions with stateless unrevocable JWTs.

---

## Protocol & Runtime Gotchas

- **Do not override `imapSecure` / `smtpSecure` by port**: Some self-hosted servers (e.g., Stalwart) serve plaintext + `STARTTLS` on port `993`. Always honor the explicit `imapSecure` and `smtpSecure` booleans configured on the mailbox.
- **Self-Signed TLS is Opt-In**: Keep `rejectUnauthorized: true` by default; only disable certificate verification when a mailbox explicitly has `allowSelfSignedTls: true`.
- **Browser UUID Generation over Plain HTTP**: Never call `crypto.randomUUID()` directly in `src/`—browsers disable it on non-HTTPS LAN/Docker HTTP origins. Always import and use `generateId()` from `src/lib/id.ts`.
- **IndexedDB Write Guards**: Always validate `id` before calling `store.put()` / `store.delete()` in `src/lib/offlineDb.ts`, and verify `content-type: application/json` in `src/lib/api.ts`.
- **Credential Decryption Errors**: Keep `CredentialDecryptionError` propagating explicitly so users see a clear prompt to check `ENCRYPTION_KEY` / re-enter passwords instead of silently attempting auth with an empty password.
- **Dual Storage Parity**: Any schema or query addition in `server/storage.ts` MUST be implemented in **both** the Mongoose (MongoDB) path and the local JSON (`data/patralaya-store.json`) fallback path.

---

## Frontend & UI Conventions

- **Styling**: Tailwind CSS v4 (`@import "tailwindcss";` in `src/index.css`) with dual Light & Dark mode classes (`dark:...`). Avoid inline `style` attributes and separate CSS files.
- **Visual Discipline**: Maintain a calm, minimalist enterprise aesthetic—hairline `1px` borders, `tabular-nums` for counts and timestamps, clean inline metadata separated by `·` (avoid rounded pill badges on static text), single-line buttons (`whitespace-nowrap shrink-0`), and no `window.alert` / `window.open`.
- **Scope**: Do not add chatbots, AI assistant panels, or synthetic/mock telemetry cards. All counts and logs must reflect real persisted data.
