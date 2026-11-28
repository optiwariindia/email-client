# Patralaya (पत्रालय)

**Share email access, never email passwords.**

Patralaya is a self-hostable, multi-tenant B2B shared email access and governance platform. Connect shared organizational mailboxes (such as `sales@`, `support@`, `accounts@`, or `info@`) once via IMAP and SMTP, then grant individual employees scoped access and granular permissions—without ever exposing mailbox credentials to employee browsers.

---

## Core Capabilities

- **Zero Credential Exposure**: Shared mailbox IMAP/SMTP passwords are encrypted at rest with AES-256-GCM on the server and are never returned to the frontend. Non-admin employees do not even see underlying mail server hostnames or ports.
- **Multi-Tenant Organizations & Roles**: Isolated organization workspaces with `Owner`, `Admin`, `Supervisor` (audit read-only), and `Employee` roles, plus configurable session lifetimes, optional device approval, and IP allowlists.
- **Granular Per-Mailbox Permissions**: Employees start with access to **zero** mailboxes by default. Assign specific mailboxes to specific employees (e.g., `sales@` to sales staff, `support@` to support agents) using 4 preset templates (*Read Only*, *Support Agent*, *Full Representative*, *Mailbox Manager*) or 10 individual permissions (`read`, `send`, `reply`, `forward`, `draft`, `delete`, `move`, `manage_folders`, `manage_rules`, `manage_access`).
- **One-Click Employee Offboarding**: Immediately deactivate an employee, revoke all active browser sessions, and remove all mailbox assignments without changing shared mailbox passwords or disrupting other team members.
- **Two-Factor Authentication & Device Sessions**: Built-in RFC 6238 TOTP MFA (compatible with Google Authenticator, 1Password, Authy) and centralized device/session tracking with instant revocation.
- **Activity Audit Ledger**: Chronological, filterable organization audit log covering logins, failed attempts, sent/replied/forwarded/moved/deleted emails, permission changes, offboarding, and denied attempts—with one-click CSV export.
- **Minimalist Email Client + Offline Sync**: Responsive 3-pane inbox (`Inbox`, `Starred`, `Sent`, `Drafts`, `Archive`, `Trash`), keyboard shortcuts (`c`, `/`, `j`, `k`, `e`, `s`, `r`), sanitized HTML rendering with remote image blocking, and full IndexedDB offline reading/composing/queuing with automatic FIFO reconciliation upon reconnect.
- **Works With Any IMAP/SMTP Provider**: Built-in presets for Google Workspace, Microsoft 365, Fastmail, Zoho Mail, and Docker Mailpit, plus explicit implicit-TLS/STARTTLS controls and opt-in self-signed TLS support for self-hosted servers (Stalwart, Postfix, Dovecot).

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Lucide Icons, DOMPurify, IndexedDB + Service Worker
- **Backend**: ExpressJS, TypeScript (`tsx` in dev, Node in prod), `imapflow`, `mailparser`, `nodemailer`
- **Database**: MongoDB 7 (via Mongoose) with automatic local JSON fallback (`data/patralaya-store.json`) when `MONGODB_URI` is unset
- **Deployment**: Docker & Docker Compose

---

## Quick Start

### Option 1: Docker Compose (Recommended for Production)

```bash
# 1. Generate a persistent 32-byte encryption key for the mailbox credential vault
export ENCRYPTION_KEY=$(openssl rand -hex 32)

# 2. Build and start Patralaya + MongoDB 7 on port 3000
docker compose up -d --build
```

To also launch a local **Mailpit** SMTP test server (SMTP on port `1025`, web inbox on `http://localhost:8025`):

```bash
docker compose --profile dev-smtp up -d --build
```

Open `http://localhost:3000` in your browser.

> **Important:** Always persist `ENCRYPTION_KEY` (for example in a `.env` file next to `docker-compose.yml`). If `ENCRYPTION_KEY` changes between restarts, previously vaulted mailbox passwords will need to be re-entered.

### Option 2: Local Development (Node.js 22+)

```bash
# Install dependencies
npm install

# Copy example environment configuration
cp .env.example .env

# Start Express API + Vite dev server on http://localhost:3000
npm run dev
```

Available scripts:

| Script | Description |
| --- | --- |
| `npm run dev` | Starts Express + Vite middleware on port `3000` |
| `npm run build` | Builds the production React bundle into `dist/` |
| `npm run start` | Runs `server.ts` in production mode serving `dist/` |
| `npm run lint` | Runs TypeScript type-checking (`tsc --noEmit`) |

---

## Environment Variables

Configure these in `.env` or your Docker Compose environment (see `.env.example`):

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `3000` | HTTP port for the Express server |
| `APP_URL` | `http://localhost:3000` | Public base URL of the deployment |
| `MONGODB_URI` | *(unset)* | MongoDB connection string (e.g., `mongodb://mongo:27017/patralaya`). Falls back to `data/patralaya-store.json` when unset. |
| `ENCRYPTION_KEY` | *(required in prod)* | 32-byte hex string or strong passphrase used for AES-256-GCM encryption of vaulted IMAP/SMTP passwords and MFA secrets. |
| `ALLOW_PRIVATE_MAIL_HOSTS` | `false` (`true` in Compose) | Set to `true` to allow IMAP/SMTP connections to private LAN/Docker hostnames (e.g., `mailpit`, internal Dovecot/Stalwart). |
| `ALLOW_ORG_REGISTRATION` | `true` | Set to `false` to hide the Create Organization form/links and disable `POST /api/auth/register` after initial setup. |

---

## First-Run Walkthrough

1. **Register Your Organization**: Open Patralaya, select **Create Organization**, and register the initial **Owner** account.
2. **Connect Shared Mailboxes**: Switch to **Admin → Shared Mailboxes → Connect Mailbox**. Enter your IMAP and SMTP settings, click **Test Connection** to verify live sockets, and save.
3. **Add Employees**: Go to **Admin → Team & Offboarding → Add Employee** and create individual logins with roles (`Employee`, `Supervisor`, `Admin`, or `Owner`).
4. **Assign Mailbox Access**: Go to **Admin → Access & Permissions**, select a mailbox from the dropdown, and grant access to specific employees using templates or individual checkboxes.
5. **Instant Offboarding**: When an employee leaves, open **Admin → Team & Offboarding** and click **Offboard** next to their name. Their sessions terminate immediately and all mailbox access is revoked.

---

## Documentation

- [`DEVELOPER_GUIDE.md`](./DEVELOPER_GUIDE.md) — Architecture, data models, REST API reference, offline sync mechanics, and troubleshooting.
- [`AGENTS.md`](./AGENTS.md) — Engineering conventions and security invariants for automated agents and contributors.
