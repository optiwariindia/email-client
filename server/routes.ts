import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  ALL_MAILBOX_PERMISSIONS,
  type AttachmentMeta,
  type AuditAction,
  type MailAccountStored,
  type MailMessage,
  type MailboxAssignment,
  type MailboxPermission,
  type Organization,
  type SyncBatchResponse,
  type SyncMutation,
  type UserRole,
  type UserSessionStored,
  type UserStored,
} from '../shared/types.ts';
import {
  CredentialDecryptionError,
  buildTotpOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateOpaqueSessionToken,
  generateTotpSecret,
  hashPassword,
  hashSessionToken,
  verifyPasswordHash,
  verifyTotpCode,
} from './crypto.ts';
import {
  pushImapFlagUpdate,
  sendViaSmtp,
  syncImapMailbox,
  testAccountConnections,
} from './mailProtocol.ts';
import {
  storage,
  toPublicAccount,
  toPublicSession,
  toPublicUser,
} from './storage.ts';
import {
  asPort,
  asString,
  containsNoSqlOperator,
  isValidEmail,
  parseEmailAddresses,
  sanitizeFilename,
} from './validation.ts';

interface AuthContext {
  user: UserStored;
  organization: Organization;
  session: UserSessionStored;
}

type AuthedRequest = Request & { auth?: AuthContext };

// Sliding-window brute-force login rate limiter (max 10 failed attempts / 15 min per key)
const loginAttempts = new Map<string, number[]>();
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;

function isLoginRateLimited(key: string): boolean {
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  loginAttempts.set(key, recent);
  return recent.length >= MAX_LOGIN_FAILURES;
}

function recordLoginFailure(key: string): void {
  const now = Date.now();
  const recent = (loginAttempts.get(key) || []).filter((ts) => now - ts < LOGIN_WINDOW_MS);
  recent.push(now);
  loginAttempts.set(key, recent);
}

function clearLoginFailures(key: string): void {
  loginAttempts.delete(key);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function parseDeviceName(ua: string): string {
  if (!ua) return 'Web Browser';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua) && !/Chromium/.test(ua)
    ? 'Chrome'
    : /Firefox\//.test(ua)
    ? 'Firefox'
    : /Safari\//.test(ua) && !/Chrome\//.test(ua)
    ? 'Safari'
    : 'Browser';
  const os = /Windows/.test(ua)
    ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua)
    ? 'macOS'
    : /Android/.test(ua)
    ? 'Android'
    : /iPhone|iPad/.test(ua)
    ? 'iOS'
    : /Linux/.test(ua)
    ? 'Linux'
    : 'Desktop';
  return `${browser} on ${os}`;
}

function isAdminRole(role: UserRole): boolean {
  return role === 'owner' || role === 'admin';
}

function slugifyOrg(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return base || `org-${crypto.randomBytes(3).toString('hex')}`;
}

function ipMatchesPolicy(ip: string, allowedRanges: string[]): boolean {
  if (!allowedRanges || allowedRanges.length === 0) return true;
  const cleanIp = ip.replace(/^::ffff:/, '').trim();
  for (const rawRule of allowedRanges) {
    const rule = rawRule.trim();
    if (!rule) continue;
    if (rule === '*' || rule === cleanIp) return true;
    if (rule.endsWith('*') && cleanIp.startsWith(rule.slice(0, -1))) return true;
    if (rule.endsWith('.') && cleanIp.startsWith(rule)) return true;
  }
  return false;
}

function extractBearer(req: Request): string {
  const header = req.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }
  return '';
}

function sanitizePermissions(input: unknown): MailboxPermission[] {
  if (!Array.isArray(input)) return ['read'];
  const allowed = new Set<string>(ALL_MAILBOX_PERMISSIONS);
  const unique = new Set<MailboxPermission>();
  for (const item of input) {
    if (typeof item === 'string' && allowed.has(item)) {
      unique.add(item as MailboxPermission);
    }
  }
  if (unique.size > 0) unique.add('read');
  return Array.from(unique);
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  // Security headers
  router.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // Block NoSQL operator injection
  router.use((req: Request, res: Response, next: NextFunction) => {
    if (containsNoSqlOperator(req.body) || containsNoSqlOperator(req.query)) {
      res.status(400).json({ error: 'Request contains disallowed operator syntax.' });
      return;
    }
    next();
  });

  async function logAudit(params: {
    organizationId: string;
    actorUserId: string | null;
    actorName: string;
    actorEmail: string;
    action: AuditAction;
    result: 'success' | 'denied' | 'error';
    ipAddress: string;
    sessionId?: string | null;
    mailboxId?: string | null;
    mailboxEmail?: string | null;
    resourceRef?: string;
    source?: 'patralaya' | 'provider';
    details?: string;
  }): Promise<void> {
    try {
      await storage.appendAuditLog({
        id: crypto.randomUUID(),
        organizationId: params.organizationId,
        actorUserId: params.actorUserId,
        actorName: params.actorName,
        actorEmail: params.actorEmail,
        mailboxId: params.mailboxId ?? null,
        mailboxEmail: params.mailboxEmail ?? null,
        action: params.action,
        resourceRef: params.resourceRef,
        source: params.source ?? 'patralaya',
        result: params.result,
        details: params.details,
        sessionId: params.sessionId ?? null,
        ipAddress: params.ipAddress,
        timestamp: new Date().toISOString(),
      });
    } catch {
      // Never block primary request if audit write fails
    }
  }

  async function resolveAuthContext(req: Request): Promise<AuthContext | null> {
    const token = extractBearer(req);
    if (!token) return null;
    const tokenHash = hashSessionToken(token);
    const session = await storage.getSessionByTokenHash(tokenHash);
    if (!session || session.revokedAt) return null;
    if (new Date(session.expiresAt).getTime() <= Date.now()) return null;

    const user = await storage.getUserById(session.userId);
    if (!user || user.status !== 'active') return null;

    const organization = await storage.getOrganization(user.organizationId);
    if (!organization) return null;

    return { user, organization, session };
  }

  async function getUserPermissionsForMailbox(
    auth: AuthContext,
    mailbox: MailAccountStored
  ): Promise<MailboxPermission[]> {
    if (mailbox.organizationId !== auth.organization.id) return [];
    if (isAdminRole(auth.user.role)) {
      return [...ALL_MAILBOX_PERMISSIONS];
    }
    const assignment = await storage.getAssignment(
      auth.organization.id,
      mailbox.id,
      auth.user.id
    );
    if (!assignment || !assignment.active) return [];
    return assignment.permissions;
  }

  async function getAccessibleMailboxes(auth: AuthContext): Promise<
    Array<{ account: MailAccountStored; permissions: MailboxPermission[] }>
  > {
    const orgAccounts = await storage.listAccountsByOrg(auth.organization.id);
    if (isAdminRole(auth.user.role)) {
      return orgAccounts.map((account) => ({
        account,
        permissions: [...ALL_MAILBOX_PERMISSIONS],
      }));
    }

    const activeAssignments = await storage.listActiveAssignmentsForUser(
      auth.organization.id,
      auth.user.id
    );
    const permByMailbox = new Map(activeAssignments.map((a) => [a.mailboxId, a.permissions]));

    return orgAccounts
      .filter((acc) => acc.status !== 'disconnected' && permByMailbox.has(acc.id))
      .map((account) => ({
        account,
        permissions: permByMailbox.get(account.id) || [],
      }))
      .filter((entry) => entry.permissions.includes('read'));
  }

  async function checkMailboxPermissionOrDeny(
    req: AuthedRequest,
    res: Response,
    mailboxId: string,
    requiredPerm: MailboxPermission
  ): Promise<MailAccountStored | null> {
    const auth = req.auth!;
    const mailbox = await storage.getAccount(mailboxId, auth.organization.id);
    if (!mailbox) {
      await logAudit({
        organizationId: auth.organization.id,
        actorUserId: auth.user.id,
        actorName: auth.user.name,
        actorEmail: auth.user.email,
        mailboxId,
        action: 'email.unauthorized_attempt',
        result: 'denied',
        ipAddress: getClientIp(req),
        sessionId: auth.session.id,
        details: `Attempted "${requiredPerm}" on unknown or cross-organization mailbox.`,
      });
      res.status(404).json({ error: 'Mailbox not found or access denied.' });
      return null;
    }

    if (mailbox.status === 'disconnected' && !isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'This mailbox is currently disconnected by your administrator.' });
      return null;
    }

    const perms = await getUserPermissionsForMailbox(auth, mailbox);
    if (!perms.includes(requiredPerm)) {
      await logAudit({
        organizationId: auth.organization.id,
        actorUserId: auth.user.id,
        actorName: auth.user.name,
        actorEmail: auth.user.email,
        mailboxId: mailbox.id,
        mailboxEmail: mailbox.email,
        action: 'email.unauthorized_attempt',
        result: 'denied',
        ipAddress: getClientIp(req),
        sessionId: auth.session.id,
        details: `Denied "${requiredPerm}" permission on ${mailbox.email}.`,
      });
      res.status(403).json({
        error: `You do not have "${requiredPerm}" permission on ${mailbox.email}.`,
      });
      return null;
    }

    return mailbox;
  }

  // --- Public Health & Bootstrap ---
  router.get('/health', async (_req: Request, res: Response) => {
    res.json({
      ok: true,
      storage: storage.getBackendType(),
    });
  });

  function isOrgRegistrationEnabled(): boolean {
    const raw = (process.env.ALLOW_ORG_REGISTRATION ?? 'true').trim().toLowerCase();
    return !['false', '0', 'no', 'off'].includes(raw);
  }

  router.get('/auth/bootstrap', async (req: Request, res: Response) => {
    const [hasAnyOrganization, hasLegacyMailboxes, auth] = await Promise.all([
      storage.hasAnyOrganization(),
      storage.hasLegacyAccounts(),
      resolveAuthContext(req),
    ]);
    const allowOrgRegistration = isOrgRegistrationEnabled();

    if (auth && auth.session.approved) {
      res.json({
        authenticated: true,
        hasAnyOrganization,
        hasLegacyMailboxes,
        allowOrgRegistration,
        storageBackend: storage.getBackendType(),
        user: toPublicUser(auth.user),
        organization: auth.organization,
        sessionId: auth.session.id,
      });
      return;
    }

    res.json({
      authenticated: false,
      hasAnyOrganization,
      hasLegacyMailboxes,
      allowOrgRegistration,
      storageBackend: storage.getBackendType(),
    });
  });

  // --- Organization Registration (Workflow A) ---
  router.post('/auth/register', async (req: Request, res: Response) => {
    if (!isOrgRegistrationEnabled()) {
      res.status(403).json({
        error: 'New organization registration is disabled by server configuration.',
      });
      return;
    }

    const body = req.body || {};
    const orgName = asString(body.organizationName, 120);
    const domain = asString(body.domain, 120).toLowerCase();
    const ownerName = asString(body.name, 120);
    const email = asString(body.email, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';

    if (!orgName || orgName.length < 2) {
      res.status(400).json({ error: 'Organization name must be at least 2 characters.' });
      return;
    }
    if (!ownerName || ownerName.length < 2) {
      res.status(400).json({ error: 'Owner full name is required.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const existingUser = await storage.getUserByEmail(email);
    if (existingUser) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const orgId = crypto.randomUUID();
    const organization: Organization = {
      id: orgId,
      name: orgName,
      slug: slugifyOrg(orgName),
      domain: domain || email.split('@')[1] || '',
      plan: 'growth',
      sessionExpiryHours: 24,
      requireDeviceApproval: false,
      allowedIpRanges: [],
      createdAt: now,
      updatedAt: now,
    };

    const userId = crypto.randomUUID();
    const ownerUser: UserStored = {
      id: userId,
      organizationId: orgId,
      name: ownerName,
      email,
      role: 'owner',
      status: 'active',
      passwordHash: hashPassword(password),
      mfaEnabled: false,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    };

    await storage.saveOrganization(organization);
    await storage.saveUser(ownerUser);

    // Adopt any previously configured legacy mailboxes (e.g. before multi-tenant upgrade) into the first org
    const hadLegacy = await storage.hasLegacyAccounts();
    if (hadLegacy) {
      await storage.adoptLegacyAccountsIntoOrg(orgId);
    } else {
      await storage.seedStarterMailboxForOrg(organization, toPublicUser(ownerUser));
    }

    // Create initial revocable session
    const rawToken = generateOpaqueSessionToken();
    const ua = asString(req.headers['user-agent'], 300);
    const ip = getClientIp(req);
    const session: UserSessionStored = {
      id: crypto.randomUUID(),
      organizationId: orgId,
      userId,
      tokenHash: hashSessionToken(rawToken),
      deviceName: parseDeviceName(ua),
      userAgent: ua,
      ipAddress: ip,
      approved: true,
      revokedAt: null,
      lastActiveAt: now,
      expiresAt: new Date(Date.now() + organization.sessionExpiryHours * 3600_000).toISOString(),
      createdAt: now,
    };
    await storage.createSession(session);

    await logAudit({
      organizationId: orgId,
      actorUserId: userId,
      actorName: ownerUser.name,
      actorEmail: ownerUser.email,
      action: 'org.registered',
      result: 'success',
      ipAddress: ip,
      sessionId: session.id,
      details: `Registered organization "${organization.name}".`,
    });

    res.status(201).json({
      token: rawToken,
      user: toPublicUser(ownerUser),
      organization,
      sessionId: session.id,
    });
  });

  // --- Individual Employee & Admin Login ---
  router.post('/auth/login', async (req: Request, res: Response) => {
    const body = req.body || {};
    const email = asString(body.email, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const mfaCode = asString(body.mfaCode, 16);
    const ip = getClientIp(req);
    const rateKey = `${ip}:${email}`;

    if (isLoginRateLimited(rateKey)) {
      res.status(429).json({
        error: 'Too many failed login attempts. Please wait 15 minutes before trying again.',
      });
      return;
    }

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const user = await storage.getUserByEmail(email);
    if (!user || !verifyPasswordHash(password, user.passwordHash)) {
      recordLoginFailure(rateKey);
      if (user) {
        await logAudit({
          organizationId: user.organizationId,
          actorUserId: user.id,
          actorName: user.name,
          actorEmail: user.email,
          action: 'auth.login_failed',
          result: 'denied',
          ipAddress: ip,
          details: 'Invalid password.',
        });
      }
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.status !== 'active') {
      await logAudit({
        organizationId: user.organizationId,
        actorUserId: user.id,
        actorName: user.name,
        actorEmail: user.email,
        action: 'auth.login_failed',
        result: 'denied',
        ipAddress: ip,
        details: `Account status is "${user.status}".`,
      });
      res.status(403).json({
        error:
          user.status === 'deactivated'
            ? 'Your account has been deactivated by your organization administrator.'
            : 'Your account is currently suspended. Contact your administrator.',
      });
      return;
    }

    const organization = await storage.getOrganization(user.organizationId);
    if (!organization) {
      res.status(403).json({ error: 'Organization workspace not found.' });
      return;
    }

    if (!ipMatchesPolicy(ip, organization.allowedIpRanges)) {
      await logAudit({
        organizationId: organization.id,
        actorUserId: user.id,
        actorName: user.name,
        actorEmail: user.email,
        action: 'auth.login_failed',
        result: 'denied',
        ipAddress: ip,
        details: `Blocked login from IP ${ip} outside organization allowlist.`,
      });
      res.status(403).json({ error: 'Sign-in blocked by your organization IP access policy.' });
      return;
    }

    if (user.mfaEnabled && user.mfaSecretEnc) {
      if (!mfaCode) {
        res.status(200).json({ mfaRequired: true });
        return;
      }
      let secret = '';
      try {
        secret = decryptSecret(user.mfaSecretEnc);
      } catch {
        res.status(500).json({ error: 'MFA verification failed due to key rotation. Contact admin.' });
        return;
      }
      if (!verifyTotpCode(secret, mfaCode)) {
        recordLoginFailure(rateKey);
        await logAudit({
          organizationId: organization.id,
          actorUserId: user.id,
          actorName: user.name,
          actorEmail: user.email,
          action: 'auth.login_failed',
          result: 'denied',
          ipAddress: ip,
          details: 'Invalid 6-digit MFA code.',
        });
        res.status(401).json({ error: 'Invalid 6-digit authenticator code.', mfaRequired: true });
        return;
      }
    }

    clearLoginFailures(rateKey);

    const now = new Date().toISOString();
    const rawToken = generateOpaqueSessionToken();
    const ua = asString(req.headers['user-agent'], 300);
    const approved = !organization.requireDeviceApproval || isAdminRole(user.role);

    const session: UserSessionStored = {
      id: crypto.randomUUID(),
      organizationId: organization.id,
      userId: user.id,
      tokenHash: hashSessionToken(rawToken),
      deviceName: parseDeviceName(ua),
      userAgent: ua,
      ipAddress: ip,
      approved,
      revokedAt: null,
      lastActiveAt: now,
      expiresAt: new Date(
        Date.now() + Math.max(1, organization.sessionExpiryHours || 24) * 3600_000
      ).toISOString(),
      createdAt: now,
    };

    await storage.createSession(session);
    await storage.saveUser({ ...user, lastLoginAt: now, updatedAt: now });

    await logAudit({
      organizationId: organization.id,
      actorUserId: user.id,
      actorName: user.name,
      actorEmail: user.email,
      action: 'auth.login',
      result: 'success',
      ipAddress: ip,
      sessionId: session.id,
      details: approved
        ? `Signed in from ${session.deviceName}.`
        : `Device ${session.deviceName} registered and awaiting admin approval.`,
    });

    if (!approved) {
      res.status(403).json({
        error:
          'This device has been registered and requires administrator approval before accessing mailboxes.',
        pendingApproval: true,
      });
      return;
    }

    res.json({
      token: rawToken,
      user: toPublicUser({ ...user, lastLoginAt: now }),
      organization,
      sessionId: session.id,
    });
  });

  // --- Protect all remaining routes with server-backed session auth ---
  router.use(async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const auth = await resolveAuthContext(req);
    if (!auth) {
      res.status(401).json({ error: 'Session expired or revoked. Please sign in.' });
      return;
    }
    if (!auth.session.approved) {
      res.status(403).json({ error: 'Device session is pending administrator approval.' });
      return;
    }
    const ip = getClientIp(req);
    if (!ipMatchesPolicy(ip, auth.organization.allowedIpRanges)) {
      res.status(403).json({ error: 'Access blocked by organization IP policy.' });
      return;
    }
    req.auth = auth;
    // Update lastActiveAt quietly if older than 60s
    if (Date.now() - new Date(auth.session.lastActiveAt).getTime() > 60_000) {
      void storage.touchSession(auth.session.id);
    }
    next();
  });

  // --- Logout & Personal Security / MFA ---
  router.post('/auth/logout', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    await storage.revokeSession(auth.organization.id, auth.session.id);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      action: 'auth.logout',
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Signed out from ${auth.session.deviceName}.`,
    });
    res.json({ ok: true });
  });

  router.post('/auth/password', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    if (!verifyPasswordHash(currentPassword, auth.user.passwordHash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters.' });
      return;
    }
    await storage.saveUser({
      ...auth.user,
      passwordHash: hashPassword(newPassword),
      updatedAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  });

  router.post('/auth/mfa/setup', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const secret = generateTotpSecret();
    const otpauthUri = buildTotpOtpAuthUri(auth.user.email, secret, 'Patralaya');
    await storage.saveUser({
      ...auth.user,
      mfaSecretEnc: encryptSecret(secret),
      updatedAt: new Date().toISOString(),
    });
    res.json({ secret, otpauthUri });
  });

  router.post('/auth/mfa/verify', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const code = asString(req.body?.code, 16);
    if (!auth.user.mfaSecretEnc) {
      res.status(400).json({ error: 'Start MFA setup before verifying a code.' });
      return;
    }
    const secret = decryptSecret(auth.user.mfaSecretEnc);
    if (!verifyTotpCode(secret, code)) {
      res.status(400).json({ error: 'Invalid 6-digit code. Check your authenticator clock and retry.' });
      return;
    }
    const updated: UserStored = {
      ...auth.user,
      mfaEnabled: true,
      updatedAt: new Date().toISOString(),
    };
    await storage.saveUser(updated);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      action: 'auth.mfa_enabled',
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: 'Enabled TOTP two-factor authentication.',
    });
    res.json({ user: toPublicUser(updated) });
  });

  router.post('/auth/mfa/disable', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const updated: UserStored = {
      ...auth.user,
      mfaEnabled: false,
      mfaSecretEnc: '',
      updatedAt: new Date().toISOString(),
    };
    await storage.saveUser(updated);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      action: 'auth.mfa_disabled',
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: 'Disabled TOTP two-factor authentication.',
    });
    res.json({ user: toPublicUser(updated) });
  });

  // --- Organization Settings ---
  router.get('/organization', async (req: AuthedRequest, res: Response) => {
    res.json({ organization: req.auth!.organization });
  });

  router.put('/organization', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'Only organization administrators can update settings.' });
      return;
    }

    const body = req.body || {};
    const name = asString(body.name, 120) || auth.organization.name;
    const domain = body.domain !== undefined ? asString(body.domain, 120).toLowerCase() : auth.organization.domain;
    const plan =
      body.plan === 'starter' || body.plan === 'growth' || body.plan === 'business'
        ? body.plan
        : auth.organization.plan;
    const sessionExpiryHours = Math.min(
      Math.max(Number(body.sessionExpiryHours) || auth.organization.sessionExpiryHours || 24, 1),
      720
    );
    const requireDeviceApproval =
      typeof body.requireDeviceApproval === 'boolean'
        ? body.requireDeviceApproval
        : auth.organization.requireDeviceApproval;
    const allowedIpRanges = Array.isArray(body.allowedIpRanges)
      ? body.allowedIpRanges
          .filter((x: unknown): x is string => typeof x === 'string')
          .map((x: string) => x.trim())
          .filter(Boolean)
          .slice(0, 50)
      : auth.organization.allowedIpRanges;

    const updated: Organization = {
      ...auth.organization,
      name,
      domain,
      plan: auth.user.role === 'owner' ? plan : auth.organization.plan,
      sessionExpiryHours,
      requireDeviceApproval,
      allowedIpRanges,
      updatedAt: new Date().toISOString(),
    };

    await storage.saveOrganization(updated);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      action: 'org.updated',
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Updated organization settings (session TTL: ${sessionExpiryHours}h, device approval: ${requireDeviceApproval}).`,
    });
    res.json({ organization: updated });
  });

  // --- Team Management & Employee Offboarding ---
  router.get('/users', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role) && auth.user.role !== 'supervisor') {
      res.status(403).json({ error: 'Administrator or supervisor access required.' });
      return;
    }
    const users = await storage.listUsersByOrg(auth.organization.id);
    res.json({ users: users.map(toPublicUser) });
  });

  router.post('/users', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'Only administrators can add employees.' });
      return;
    }

    const body = req.body || {};
    const name = asString(body.name, 120);
    const email = asString(body.email, 254).toLowerCase();
    const password = typeof body.password === 'string' ? body.password : '';
    const requestedRole = body.role as UserRole;
    const validRoles: UserRole[] = ['owner', 'admin', 'supervisor', 'employee'];
    const role: UserRole = validRoles.includes(requestedRole) ? requestedRole : 'employee';

    if (role === 'owner' && auth.user.role !== 'owner') {
      res.status(403).json({ error: 'Only an Organization Owner can add another Owner.' });
      return;
    }
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Employee name is required.' });
      return;
    }
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Enter a valid employee email address.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Initial password must be at least 8 characters.' });
      return;
    }

    const exists = await storage.getUserByEmail(email);
    if (exists) {
      res.status(409).json({ error: 'A Patralaya user with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const newUser: UserStored = {
      id: crypto.randomUUID(),
      organizationId: auth.organization.id,
      name,
      email,
      role,
      status: 'active',
      passwordHash: hashPassword(password),
      mfaEnabled: false,
      lastLoginAt: null,
      createdAt: now,
      updatedAt: now,
    };

    await storage.saveUser(newUser);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      action: 'user.created',
      resourceRef: newUser.id,
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Added ${newUser.email} with role "${role}".`,
    });

    res.status(201).json({ user: toPublicUser(newUser) });
  });

  router.patch('/users/:id', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'Only administrators can update users.' });
      return;
    }

    const targetId = asString(req.params.id, 128);
    const target = await storage.getUserById(targetId);
    if (!target || target.organizationId !== auth.organization.id) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }

    if (target.role === 'owner' && auth.user.role !== 'owner') {
      res.status(403).json({ error: 'Only an Owner can modify an Organization Owner.' });
      return;
    }

    const body = req.body || {};
    const validRoles: UserRole[] = ['owner', 'admin', 'supervisor', 'employee'];
    const nextRole: UserRole =
      typeof body.role === 'string' && validRoles.includes(body.role as UserRole)
        ? (body.role as UserRole)
        : target.role;

    if (nextRole === 'owner' && auth.user.role !== 'owner') {
      res.status(403).json({ error: 'Only an Owner can assign the Owner role.' });
      return;
    }

    const nextStatus =
      body.status === 'active' || body.status === 'suspended' || body.status === 'deactivated'
        ? body.status
        : target.status;

    if (target.id === auth.user.id && nextStatus !== 'active') {
      res.status(400).json({ error: 'You cannot suspend or deactivate your own active account.' });
      return;
    }

    const newPassword = typeof body.password === 'string' && body.password.length >= 8 ? body.password : '';

    const updated: UserStored = {
      ...target,
      name: asString(body.name, 120) || target.name,
      role: nextRole,
      status: nextStatus,
      passwordHash: newPassword ? hashPassword(newPassword) : target.passwordHash,
      updatedAt: new Date().toISOString(),
    };

    await storage.saveUser(updated);

    if (nextStatus !== 'active') {
      await storage.revokeAllUserSessions(auth.organization.id, target.id);
    }

    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      action: 'user.updated',
      resourceRef: target.id,
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Updated ${target.email} (role: ${updated.role}, status: ${updated.status}).`,
    });

    res.json({ user: toPublicUser(updated) });
  });

  // Workflow D: One-click Employee Offboarding
  router.post('/users/:id/offboard', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'Only administrators can offboard employees.' });
      return;
    }

    const targetId = asString(req.params.id, 128);
    const target = await storage.getUserById(targetId);
    if (!target || target.organizationId !== auth.organization.id) {
      res.status(404).json({ error: 'Employee not found.' });
      return;
    }
    if (target.id === auth.user.id) {
      res.status(400).json({ error: 'You cannot offboard your own active account.' });
      return;
    }
    if (target.role === 'owner' && auth.user.role !== 'owner') {
      res.status(403).json({ error: 'Only an Organization Owner can offboard another Owner.' });
      return;
    }

    const updated: UserStored = {
      ...target,
      status: 'deactivated',
      updatedAt: new Date().toISOString(),
    };
    await storage.saveUser(updated);

    const revokedSessions = await storage.revokeAllUserSessions(auth.organization.id, target.id);
    await storage.deactivateAssignmentsForUser(auth.organization.id, target.id);

    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      action: 'user.offboarded',
      resourceRef: target.id,
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Offboarded ${target.email}: revoked ${revokedSessions} session(s) and disabled all mailbox assignments.`,
    });

    res.json({ user: toPublicUser(updated), revokedSessions });
  });

  // --- Mailbox Assignments & Permissions ---
  router.get('/assignments', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (isAdminRole(auth.user.role) || auth.user.role === 'supervisor') {
      const assignments = await storage.listAssignmentsByOrg(auth.organization.id);
      res.json({ assignments });
      return;
    }
    const assignments = await storage.listActiveAssignmentsForUser(
      auth.organization.id,
      auth.user.id
    );
    res.json({ assignments });
  });

  router.put('/assignments', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const mailboxId = asString(req.body?.mailboxId, 128);
    const userId = asString(req.body?.userId, 128);
    const active = req.body?.active !== false;
    const permissions = sanitizePermissions(req.body?.permissions);

    const mailbox = await storage.getAccount(mailboxId, auth.organization.id);
    if (!mailbox) {
      res.status(404).json({ error: 'Mailbox not found.' });
      return;
    }

    // Allow Owner/Admin or an employee granted `manage_access` on that specific mailbox
    if (!isAdminRole(auth.user.role)) {
      const callerPerms = await getUserPermissionsForMailbox(auth, mailbox);
      if (!callerPerms.includes('manage_access')) {
        res.status(403).json({ error: 'Missing "manage_access" permission for this mailbox.' });
        return;
      }
    }

    const targetUser = await storage.getUserById(userId);
    if (!targetUser || targetUser.organizationId !== auth.organization.id) {
      res.status(404).json({ error: 'Employee not found in this organization.' });
      return;
    }

    const existing = await storage.getAssignment(auth.organization.id, mailboxId, userId);
    const now = new Date().toISOString();
    const assignment: MailboxAssignment = {
      id: existing?.id || crypto.randomUUID(),
      organizationId: auth.organization.id,
      mailboxId,
      userId,
      permissions: active ? permissions : [],
      active,
      assignedByUserId: auth.user.id,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };

    await storage.upsertAssignment(assignment);

    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      mailboxId: mailbox.id,
      mailboxEmail: mailbox.email,
      action: 'permission.updated',
      resourceRef: targetUser.id,
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: active
        ? `Assigned ${targetUser.email} to ${mailbox.email} with [${assignment.permissions.join(', ')}].`
        : `Revoked ${targetUser.email} access to ${mailbox.email}.`,
    });

    res.json({ assignment });
  });

  // --- Device & Session Management ---
  router.get('/sessions', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const isAdmin = isAdminRole(auth.user.role);
    const rawSessions = isAdmin
      ? await storage.listSessionsByOrg(auth.organization.id)
      : await storage.listSessionsForUser(auth.organization.id, auth.user.id);

    const users = isAdmin
      ? await storage.listUsersByOrg(auth.organization.id)
      : [auth.user];
    const userMap = new Map(users.map((u) => [u.id, u]));

    const sessions = rawSessions.map((s) => {
      const u = userMap.get(s.userId);
      return toPublicSession(s, {
        userName: u?.name || 'Unknown',
        userEmail: u?.email || '',
        isCurrent: s.id === auth.session.id,
      });
    });

    res.json({ sessions });
  });

  router.post('/sessions/:id/approve', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'Only administrators can approve device sessions.' });
      return;
    }
    const id = asString(req.params.id, 128);
    const updated = await storage.approveSession(auth.organization.id, id);
    if (!updated) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      action: 'device.approved',
      resourceRef: updated.id,
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Approved device session "${updated.deviceName}" (${updated.ipAddress}).`,
    });
    res.json({ session: toPublicSession(updated) });
  });

  router.post('/sessions/:id/revoke', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = asString(req.params.id, 128);
    const target = await storage.getSessionById(id);
    if (!target || target.organizationId !== auth.organization.id) {
      res.status(404).json({ error: 'Session not found.' });
      return;
    }
    if (!isAdminRole(auth.user.role) && target.userId !== auth.user.id) {
      res.status(403).json({ error: 'You can only revoke your own sessions.' });
      return;
    }

    await storage.revokeSession(auth.organization.id, id);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      action: 'session.revoked',
      resourceRef: target.id,
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Revoked session "${target.deviceName}" (${target.ipAddress}).`,
    });
    res.json({ ok: true });
  });

  // --- Activity Audit Logs ---
  router.get('/audit-logs', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role) && auth.user.role !== 'supervisor') {
      res.status(403).json({ error: 'Audit logs require owner, admin, or supervisor role.' });
      return;
    }
    const logs = await storage.listAuditLogs(auth.organization.id, {
      action: asString(req.query.action, 64) || undefined,
      result: asString(req.query.result, 32) || undefined,
      mailboxId: asString(req.query.mailboxId, 128) || undefined,
      limit: Number(req.query.limit) || 200,
    });
    res.json({ logs });
  });

  // --- Shared Mailboxes (Accounts) ---
  router.get('/accounts', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const includeServerConfig = isAdminRole(auth.user.role);
    const accessible = await getAccessibleMailboxes(auth);

    res.json({
      accounts: accessible.map(({ account, permissions }) =>
        toPublicAccount(account, {
          includeServerConfig,
          assignedPermissions: permissions,
        })
      ),
      storageBackend: storage.getBackendType(),
    });
  });

  router.post('/accounts/test-draft', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'Only administrators can test or configure mail servers.' });
      return;
    }

    const body = req.body || {};
    const existingId = asString(body.accountId, 128);
    const existing = existingId
      ? await storage.getAccount(existingId, auth.organization.id)
      : null;

    let imapPassword = '';
    let smtpPassword = '';
    try {
      imapPassword =
        typeof body.imapPassword === 'string' && body.imapPassword.length > 0
          ? body.imapPassword
          : existing
          ? decryptSecret(existing.imapPasswordEnc)
          : '';

      smtpPassword =
        typeof body.smtpPassword === 'string' && body.smtpPassword.length > 0
          ? body.smtpPassword
          : existing && existing.smtpPasswordEnc
          ? decryptSecret(existing.smtpPasswordEnc)
          : imapPassword;
    } catch (err) {
      if (err instanceof CredentialDecryptionError) {
        res.status(400).json({ error: err.message });
        return;
      }
      throw err;
    }

    const imapUser = asString(body.imapUser || body.email, 254);
    const smtpUser = asString(body.smtpUser || body.imapUser || body.email, 254);

    const result = await testAccountConnections({
      imapHost: asString(body.imapHost, 253),
      imapPort: asPort(body.imapPort, 993),
      imapSecure: body.imapSecure !== false,
      imapUser,
      imapPassword,
      smtpHost: asString(body.smtpHost, 253),
      smtpPort: asPort(body.smtpPort, 465),
      smtpSecure: Boolean(body.smtpSecure),
      smtpUser,
      smtpPassword,
      allowSelfSignedTls: Boolean(body.allowSelfSignedTls),
    });

    res.json(result);
  });

  router.post('/accounts', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'Only administrators can connect shared mailboxes.' });
      return;
    }

    const body = req.body || {};
    const email = asString(body.email, 254);
    const label = asString(body.label, 80) || email;
    const displayName = asString(body.displayName, 120) || label;
    const imapHost = asString(body.imapHost, 253);
    const smtpHost = asString(body.smtpHost, 253);
    const mode = imapHost || smtpHost ? 'imap_smtp' : body.mode === 'local' ? 'local' : 'imap_smtp';

    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }

    if (mode === 'imap_smtp' && !imapHost && !smtpHost) {
      res.status(400).json({ error: 'Provide at least an IMAP or SMTP host.' });
      return;
    }

    const imapPasswordRaw = typeof body.imapPassword === 'string' ? body.imapPassword : '';
    const smtpPasswordRaw =
      typeof body.smtpPassword === 'string' && body.smtpPassword.length > 0
        ? body.smtpPassword
        : imapPasswordRaw;

    const imapUser = asString(body.imapUser, 254) || email;
    const smtpUser = asString(body.smtpUser, 254) || imapUser;

    const now = new Date().toISOString();
    const account: MailAccountStored = {
      id: crypto.randomUUID(),
      organizationId: auth.organization.id,
      label,
      displayName,
      email,
      mode,
      status: 'active',
      imapHost,
      imapPort: asPort(body.imapPort, 993),
      imapSecure: body.imapSecure !== false,
      imapUser,
      imapPasswordEnc: imapPasswordRaw ? encryptSecret(imapPasswordRaw) : '',
      smtpHost,
      smtpPort: asPort(body.smtpPort, 465),
      smtpSecure: Boolean(body.smtpSecure),
      smtpUser,
      smtpPasswordEnc: smtpPasswordRaw ? encryptSecret(smtpPasswordRaw) : '',
      allowSelfSignedTls: Boolean(body.allowSelfSignedTls),
      hasImapPassword: Boolean(imapPasswordRaw),
      hasSmtpPassword: Boolean(smtpPasswordRaw),
      lastSyncedAt: null,
      lastSyncError: null,
      createdAt: now,
      updatedAt: now,
    };

    await storage.saveAccount(account);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      mailboxId: account.id,
      mailboxEmail: account.email,
      action: 'mailbox.created',
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Connected shared mailbox "${account.label}" (${account.email}).`,
    });

    res.status(201).json({
      account: toPublicAccount(account, {
        includeServerConfig: true,
        assignedPermissions: [...ALL_MAILBOX_PERMISSIONS],
      }),
    });
  });

  router.put('/accounts/:id', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'Only administrators can update mailbox settings.' });
      return;
    }

    const id = asString(req.params.id, 128);
    const existing = await storage.getAccount(id, auth.organization.id);
    if (!existing) {
      res.status(404).json({ error: 'Mailbox not found.' });
      return;
    }

    const body = req.body || {};
    const email = asString(body.email, 254) || existing.email;
    if (!isValidEmail(email)) {
      res.status(400).json({ error: 'Invalid email address.' });
      return;
    }

    const newImapPass = typeof body.imapPassword === 'string' ? body.imapPassword : '';
    const newSmtpPass = typeof body.smtpPassword === 'string' ? body.smtpPassword : '';
    const imapHost = body.imapHost !== undefined ? asString(body.imapHost, 253) : existing.imapHost;
    const smtpHost = body.smtpHost !== undefined ? asString(body.smtpHost, 253) : existing.smtpHost;
    const imapUser =
      body.imapUser !== undefined ? asString(body.imapUser, 254) || email : existing.imapUser;
    const smtpUser =
      body.smtpUser !== undefined
        ? asString(body.smtpUser, 254) || imapUser
        : existing.smtpUser || imapUser;

    const resolvedMode =
      imapHost || smtpHost
        ? 'imap_smtp'
        : body.mode === 'local'
        ? 'local'
        : body.mode === 'imap_smtp'
        ? 'imap_smtp'
        : existing.mode;

    const nextStatus =
      body.status === 'disconnected' || body.status === 'active'
        ? body.status
        : existing.status || 'active';

    const updated: MailAccountStored = {
      ...existing,
      label: asString(body.label, 80) || existing.label,
      displayName: asString(body.displayName, 120) || existing.displayName,
      email,
      mode: resolvedMode,
      status: nextStatus,
      imapHost,
      imapPort: body.imapPort !== undefined ? asPort(body.imapPort, 993) : existing.imapPort,
      imapSecure: typeof body.imapSecure === 'boolean' ? body.imapSecure : existing.imapSecure,
      imapUser,
      imapPasswordEnc: newImapPass ? encryptSecret(newImapPass) : existing.imapPasswordEnc,
      smtpHost,
      smtpPort: body.smtpPort !== undefined ? asPort(body.smtpPort, 465) : existing.smtpPort,
      smtpSecure: typeof body.smtpSecure === 'boolean' ? body.smtpSecure : existing.smtpSecure,
      smtpUser,
      smtpPasswordEnc: newSmtpPass
        ? encryptSecret(newSmtpPass)
        : newImapPass && !existing.smtpPasswordEnc
        ? encryptSecret(newImapPass)
        : existing.smtpPasswordEnc,
      allowSelfSignedTls:
        typeof body.allowSelfSignedTls === 'boolean'
          ? body.allowSelfSignedTls
          : Boolean(existing.allowSelfSignedTls),
      hasImapPassword: Boolean(newImapPass || existing.imapPasswordEnc),
      hasSmtpPassword: Boolean(newSmtpPass || newImapPass || existing.smtpPasswordEnc),
      updatedAt: new Date().toISOString(),
    };

    await storage.saveAccount(updated);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      mailboxId: updated.id,
      mailboxEmail: updated.email,
      action: nextStatus === 'disconnected' ? 'mailbox.disconnected' : 'mailbox.updated',
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Updated mailbox "${updated.label}" (status: ${updated.status}).`,
    });

    res.json({
      account: toPublicAccount(updated, {
        includeServerConfig: true,
        assignedPermissions: [...ALL_MAILBOX_PERMISSIONS],
      }),
    });
  });

  router.delete('/accounts/:id', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    if (!isAdminRole(auth.user.role)) {
      res.status(403).json({ error: 'Only administrators can remove mailboxes.' });
      return;
    }

    const id = asString(req.params.id, 128);
    const existing = await storage.getAccount(id, auth.organization.id);
    if (!existing) {
      res.status(404).json({ error: 'Mailbox not found.' });
      return;
    }
    await storage.deleteAccount(id, auth.organization.id);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      mailboxId: existing.id,
      mailboxEmail: existing.email,
      action: 'mailbox.deleted',
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Removed mailbox "${existing.label}" (${existing.email}).`,
    });
    res.json({ ok: true });
  });

  router.post('/accounts/:id/sync', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = asString(req.params.id, 128);
    const account = await checkMailboxPermissionOrDeny(req, res, id, 'read');
    if (!account) return;

    const now = new Date().toISOString();
    let newCount = 0;

    if (account.mode === 'imap_smtp' && account.imapHost) {
      try {
        const existingKeys = await storage.getExistingRemoteKeys(account.id);
        const fetched = await syncImapMailbox(account, existingKeys);
        for (const msg of fetched) {
          await storage.upsertMessage({ ...msg, organizationId: auth.organization.id });
        }
        newCount = fetched.length;
        account.lastSyncedAt = now;
        account.lastSyncError = null;
        account.updatedAt = now;
        await storage.saveAccount(account);

        await logAudit({
          organizationId: auth.organization.id,
          actorUserId: auth.user.id,
          actorName: auth.user.name,
          actorEmail: auth.user.email,
          mailboxId: account.id,
          mailboxEmail: account.email,
          action: 'mailbox.synced',
          source: newCount > 0 ? 'provider' : 'patralaya',
          result: 'success',
          ipAddress: getClientIp(req),
          sessionId: auth.session.id,
          details: `Synced ${newCount} new message(s) from IMAP provider.`,
        });
      } catch (err) {
        const errMsg = err instanceof Error ? err.message : 'IMAP sync failed';
        account.lastSyncError = errMsg;
        account.updatedAt = now;
        await storage.saveAccount(account);
        await logAudit({
          organizationId: auth.organization.id,
          actorUserId: auth.user.id,
          actorName: auth.user.name,
          actorEmail: auth.user.email,
          mailboxId: account.id,
          mailboxEmail: account.email,
          action: 'mailbox.synced',
          source: 'provider',
          result: 'error',
          ipAddress: getClientIp(req),
          sessionId: auth.session.id,
          details: errMsg,
        });
        res.status(502).json({
          error: errMsg,
          account: toPublicAccount(account, {
            includeServerConfig: isAdminRole(auth.user.role),
            assignedPermissions: await getUserPermissionsForMailbox(auth, account),
          }),
        });
        return;
      }
    } else {
      account.lastSyncedAt = now;
      account.lastSyncError = null;
      account.updatedAt = now;
      await storage.saveAccount(account);
    }

    const perms = await getUserPermissionsForMailbox(auth, account);
    const messages = await storage.listMessages({
      allowedAccountIds: [account.id],
      accountId: account.id,
      folder: 'all',
      limit: 300,
    });
    const counts = await storage.getFolderCounts([account.id], account.id);
    res.json({
      account: toPublicAccount(account, {
        includeServerConfig: isAdminRole(auth.user.role),
        assignedPermissions: perms,
      }),
      newCount,
      messages,
      counts,
      syncedAt: now,
    });
  });

  // --- Messages (Strictly scoped to authorized mailboxes & permissions) ---
  router.get('/messages', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const accessible = await getAccessibleMailboxes(auth);
    const allowedIds = accessible.map((a) => a.account.id);

    const accountId = asString(req.query.accountId, 128) || undefined;
    const folder = asString(req.query.folder, 64) || 'all';
    const search = asString(req.query.search, 200) || undefined;
    const since = asString(req.query.since, 64) || undefined;
    const unreadOnly = req.query.unreadOnly === 'true';
    const limit = Number(req.query.limit) || 250;

    const messages = await storage.listMessages({
      allowedAccountIds: allowedIds,
      accountId,
      folder,
      search,
      since,
      unreadOnly,
      limit,
    });
    const counts = await storage.getFolderCounts(allowedIds, accountId);
    res.json({
      messages,
      counts,
      serverTime: new Date().toISOString(),
    });
  });

  router.get('/messages/:id', async (req: AuthedRequest, res: Response) => {
    const id = asString(req.params.id, 128);
    const msg = await storage.getMessage(id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const mailbox = await checkMailboxPermissionOrDeny(req, res, msg.accountId, 'read');
    if (!mailbox) return;
    res.json({ message: msg });
  });

  router.get('/messages/:id/attachments/:attachmentId', async (req: AuthedRequest, res: Response) => {
    const id = asString(req.params.id, 128);
    const attachmentId = asString(req.params.attachmentId, 128);
    const msg = await storage.getMessage(id);
    if (!msg) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }
    const mailbox = await checkMailboxPermissionOrDeny(req, res, msg.accountId, 'read');
    if (!mailbox) return;

    const att = msg.attachments.find((a) => a.id === attachmentId);
    if (!att || !att.contentBase64) {
      res.status(404).json({ error: 'Attachment content not cached.' });
      return;
    }
    const buf = Buffer.from(att.contentBase64, 'base64');
    const safeName = sanitizeFilename(att.filename);
    res.setHeader('Content-Type', att.contentType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
    res.send(buf);
  });

  router.patch('/messages/:id', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = asString(req.params.id, 128);
    const existing = await storage.getMessage(id);
    if (!existing) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const body = req.body || {};
    const isMoving =
      typeof body.folder === 'string' &&
      body.folder.trim().length > 0 &&
      body.folder.trim() !== existing.folder;

    const requiredPerm: MailboxPermission = isMoving ? 'move' : 'read';
    const account = await checkMailboxPermissionOrDeny(req, res, existing.accountId, requiredPerm);
    if (!account) return;

    const updated: MailMessage = {
      ...existing,
      isRead: typeof body.isRead === 'boolean' ? body.isRead : existing.isRead,
      isStarred: typeof body.isStarred === 'boolean' ? body.isStarred : existing.isStarred,
      folder: isMoving ? asString(body.folder, 64) : existing.folder,
      updatedAt: new Date().toISOString(),
      syncStatus: 'synced',
    };

    await storage.upsertMessage(updated);

    if (isMoving) {
      await logAudit({
        organizationId: auth.organization.id,
        actorUserId: auth.user.id,
        actorName: auth.user.name,
        actorEmail: auth.user.email,
        mailboxId: account.id,
        mailboxEmail: account.email,
        action: 'email.moved',
        resourceRef: updated.id,
        result: 'success',
        ipAddress: getClientIp(req),
        sessionId: auth.session.id,
        details: `Moved "${updated.subject}" to ${updated.folder}.`,
      });
    }

    if (account.mode === 'imap_smtp') {
      void pushImapFlagUpdate(account, updated, {
        isRead: typeof body.isRead === 'boolean' ? body.isRead : undefined,
        isStarred: typeof body.isStarred === 'boolean' ? body.isStarred : undefined,
      });
    }

    res.json({ message: updated });
  });

  router.delete('/messages/:id', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const id = asString(req.params.id, 128);
    const existing = await storage.getMessage(id);
    if (!existing) {
      res.status(404).json({ error: 'Message not found.' });
      return;
    }

    const account = await checkMailboxPermissionOrDeny(req, res, existing.accountId, 'delete');
    if (!account) return;

    const permanent = req.query.permanent === 'true' || existing.folder === 'trash';
    if (permanent) {
      await storage.deleteMessagePermanently(id);
      if (account.mode === 'imap_smtp') {
        void pushImapFlagUpdate(account, existing, { deleteRemote: true });
      }
      await logAudit({
        organizationId: auth.organization.id,
        actorUserId: auth.user.id,
        actorName: auth.user.name,
        actorEmail: auth.user.email,
        mailboxId: account.id,
        mailboxEmail: account.email,
        action: 'email.deleted',
        resourceRef: id,
        result: 'success',
        ipAddress: getClientIp(req),
        sessionId: auth.session.id,
        details: `Permanently deleted "${existing.subject}".`,
      });
      res.json({ ok: true, deleted: true });
      return;
    }

    const trashed: MailMessage = {
      ...existing,
      folder: 'trash',
      updatedAt: new Date().toISOString(),
      syncStatus: 'synced',
    };
    await storage.upsertMessage(trashed);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      mailboxId: account.id,
      mailboxEmail: account.email,
      action: 'email.deleted',
      resourceRef: id,
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Moved "${existing.subject}" to Trash.`,
    });
    res.json({ ok: true, message: trashed });
  });

  router.post('/messages/draft', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = req.body || {};
    const accountId = asString(body.accountId, 128);
    const account = await checkMailboxPermissionOrDeny(req, res, accountId, 'draft');
    if (!account) return;

    const draftId = asString(body.id, 128) || crypto.randomUUID();
    const to = parseEmailAddresses(body.to);
    const cc = parseEmailAddresses(body.cc);
    const subject = asString(body.subject, 500) || '(No subject)';
    const textBody = typeof body.textBody === 'string' ? body.textBody.slice(0, 200_000) : '';
    const now = new Date().toISOString();

    const draft: MailMessage = {
      id: draftId,
      organizationId: auth.organization.id,
      accountId: account.id,
      threadId: asString(body.threadId, 128) || crypto.randomUUID().slice(0, 16),
      inReplyTo: asString(body.inReplyTo, 256) || undefined,
      folder: 'drafts',
      from: { name: account.displayName, address: account.email },
      to,
      cc,
      subject,
      snippet: textBody.replace(/\s+/g, ' ').trim().slice(0, 180),
      textBody,
      date: now,
      isRead: true,
      isStarred: false,
      attachments: [],
      sentByUserId: auth.user.id,
      sentByUserName: auth.user.name,
      syncStatus: 'synced',
      updatedAt: now,
    };

    await storage.upsertMessage(draft);
    await logAudit({
      organizationId: auth.organization.id,
      actorUserId: auth.user.id,
      actorName: auth.user.name,
      actorEmail: auth.user.email,
      mailboxId: account.id,
      mailboxEmail: account.email,
      action: 'email.draft_saved',
      resourceRef: draft.id,
      result: 'success',
      ipAddress: getClientIp(req),
      sessionId: auth.session.id,
      details: `Saved draft "${draft.subject}".`,
    });
    res.json({ message: draft });
  });

  router.post('/messages/send', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const body = req.body || {};
    const accountId = asString(body.accountId, 128);
    const inReplyTo = asString(body.inReplyTo, 256) || undefined;
    const isForward = Boolean(body.isForward);
    const requiredPerm: MailboxPermission = inReplyTo
      ? 'reply'
      : isForward
      ? 'forward'
      : 'send';

    const account = await checkMailboxPermissionOrDeny(req, res, accountId, requiredPerm);
    if (!account) return;

    const to = parseEmailAddresses(body.to);
    const cc = parseEmailAddresses(body.cc);
    const bcc = parseEmailAddresses(body.bcc);
    if (to.length === 0) {
      res.status(400).json({ error: 'At least one valid recipient email address is required.' });
      return;
    }

    const subject = asString(body.subject, 500) || '(No subject)';
    const textBody = typeof body.textBody === 'string' ? body.textBody.slice(0, 200_000) : '';
    const references = Array.isArray(body.references)
      ? body.references.filter((r: unknown): r is string => typeof r === 'string').slice(0, 20)
      : undefined;

    const rawAttachments: AttachmentMeta[] = Array.isArray(body.attachments)
      ? body.attachments
          .slice(0, 5)
          .filter(
            (a: unknown): a is AttachmentMeta =>
              Boolean(a && typeof a === 'object' && typeof (a as AttachmentMeta).filename === 'string')
          )
          .map((a: AttachmentMeta) => ({
            id: a.id || crypto.randomUUID(),
            filename: sanitizeFilename(a.filename),
            contentType: asString(a.contentType, 120) || 'application/octet-stream',
            size: Number(a.size) || 0,
            contentBase64:
              typeof a.contentBase64 === 'string' && a.contentBase64.length <= 4_000_000
                ? a.contentBase64
                : undefined,
          }))
      : [];

    const auditAction: AuditAction = inReplyTo
      ? 'email.replied'
      : isForward
      ? 'email.forwarded'
      : 'email.sent';

    try {
      const sentInfo = await sendViaSmtp(account, {
        to,
        cc,
        bcc,
        subject,
        textBody,
        inReplyTo,
        references,
        attachments: rawAttachments,
      });

      const now = new Date().toISOString();
      const messageId = asString(body.clientMessageId, 128) || crypto.randomUUID();
      const threadId = asString(body.threadId, 128) || crypto.randomUUID().slice(0, 16);

      const sentMessage: MailMessage = {
        id: messageId,
        organizationId: auth.organization.id,
        accountId: account.id,
        messageIdHeader: sentInfo.messageId,
        inReplyTo,
        references,
        threadId,
        folder: 'sent',
        from: { name: account.displayName, address: account.email },
        to,
        cc,
        bcc,
        subject,
        snippet: textBody.replace(/\s+/g, ' ').trim().slice(0, 180),
        textBody,
        date: now,
        isRead: true,
        isStarred: false,
        attachments: rawAttachments,
        sentByUserId: auth.user.id,
        sentByUserName: auth.user.name,
        syncStatus: 'synced',
        updatedAt: now,
      };

      await storage.upsertMessage(sentMessage);

      const draftId = asString(body.draftId, 128);
      if (draftId && draftId !== sentMessage.id) {
        await storage.deleteMessagePermanently(draftId);
      }

      if (
        account.mode === 'local' &&
        to.some((recipient) => recipient.address.toLowerCase() === account.email.toLowerCase())
      ) {
        const selfCopy: MailMessage = {
          ...sentMessage,
          id: crypto.randomUUID(),
          folder: 'inbox',
          isRead: false,
        };
        await storage.upsertMessage(selfCopy);
      }

      await logAudit({
        organizationId: auth.organization.id,
        actorUserId: auth.user.id,
        actorName: auth.user.name,
        actorEmail: auth.user.email,
        mailboxId: account.id,
        mailboxEmail: account.email,
        action: auditAction,
        resourceRef: sentMessage.id,
        result: 'success',
        ipAddress: getClientIp(req),
        sessionId: auth.session.id,
        details: `Sent "${sentMessage.subject}" to ${to.map((r) => r.address).join(', ')}.`,
      });

      res.status(201).json({ message: sentMessage });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'SMTP delivery failed';
      await logAudit({
        organizationId: auth.organization.id,
        actorUserId: auth.user.id,
        actorName: auth.user.name,
        actorEmail: auth.user.email,
        mailboxId: account.id,
        mailboxEmail: account.email,
        action: auditAction,
        result: 'error',
        ipAddress: getClientIp(req),
        sessionId: auth.session.id,
        details: msg,
      });
      res.status(502).json({ error: msg });
    }
  });

  // --- Offline Sync Batch Reconciliation (Permission-Enforced) ---
  router.post('/sync/batch', async (req: AuthedRequest, res: Response) => {
    const auth = req.auth!;
    const mutations = Array.isArray(req.body?.mutations)
      ? (req.body.mutations as SyncMutation[]).slice(0, 100)
      : [];

    const appliedIds: string[] = [];
    const failed: Array<{ id: string; error: string }> = [];
    const updatedMessages: MailMessage[] = [];
    const ip = getClientIp(req);

    for (const mut of mutations) {
      if (!mut || typeof mut.id !== 'string' || typeof mut.type !== 'string') continue;

      try {
        const account = await storage.getAccount(mut.accountId, auth.organization.id);
        if (!account || (account.status === 'disconnected' && !isAdminRole(auth.user.role))) {
          throw new Error('Mailbox unavailable or access revoked');
        }
        const perms = await getUserPermissionsForMailbox(auth, account);

        const required: MailboxPermission =
          mut.type === 'send'
            ? mut.payload?.inReplyTo
              ? 'reply'
              : mut.payload?.isForward
              ? 'forward'
              : 'send'
            : mut.type === 'saveDraft'
            ? 'draft'
            : mut.type === 'move'
            ? 'move'
            : mut.type === 'delete'
            ? 'delete'
            : 'read';

        if (!perms.includes(required)) {
          await logAudit({
            organizationId: auth.organization.id,
            actorUserId: auth.user.id,
            actorName: auth.user.name,
            actorEmail: auth.user.email,
            mailboxId: account.id,
            mailboxEmail: account.email,
            action: 'email.unauthorized_attempt',
            result: 'denied',
            ipAddress: ip,
            sessionId: auth.session.id,
            details: `Denied offline queued "${mut.type}" (missing "${required}" permission).`,
          });
          throw new Error(`Missing "${required}" permission on ${account.email}`);
        }

        if (mut.type === 'markRead' && mut.messageId) {
          const msg = await storage.getMessage(mut.messageId);
          if (msg && msg.accountId === account.id) {
            const next: MailMessage = {
              ...msg,
              isRead: Boolean(mut.payload?.isRead),
              updatedAt: new Date().toISOString(),
              syncStatus: 'synced',
            };
            await storage.upsertMessage(next);
            updatedMessages.push(next);
          }
          appliedIds.push(mut.id);
        } else if (mut.type === 'toggleStar' && mut.messageId) {
          const msg = await storage.getMessage(mut.messageId);
          if (msg && msg.accountId === account.id) {
            const next: MailMessage = {
              ...msg,
              isStarred: Boolean(mut.payload?.isStarred),
              updatedAt: new Date().toISOString(),
              syncStatus: 'synced',
            };
            await storage.upsertMessage(next);
            updatedMessages.push(next);
          }
          appliedIds.push(mut.id);
        } else if (mut.type === 'move' && mut.messageId) {
          const msg = await storage.getMessage(mut.messageId);
          if (msg && msg.accountId === account.id) {
            const next: MailMessage = {
              ...msg,
              folder: asString(mut.payload?.folder, 64) || 'archive',
              updatedAt: new Date().toISOString(),
              syncStatus: 'synced',
            };
            await storage.upsertMessage(next);
            updatedMessages.push(next);
          }
          appliedIds.push(mut.id);
        } else if (mut.type === 'delete' && mut.messageId) {
          const msg = await storage.getMessage(mut.messageId);
          if (msg && msg.accountId === account.id) {
            if (mut.payload?.permanent || msg.folder === 'trash') {
              await storage.deleteMessagePermanently(msg.id);
            } else {
              const trashed: MailMessage = {
                ...msg,
                folder: 'trash',
                updatedAt: new Date().toISOString(),
                syncStatus: 'synced',
              };
              await storage.upsertMessage(trashed);
              updatedMessages.push(trashed);
            }
          }
          appliedIds.push(mut.id);
        } else if (mut.type === 'saveDraft') {
          const now = new Date().toISOString();
          const textBody = typeof mut.payload?.textBody === 'string' ? mut.payload.textBody : '';
          const draft: MailMessage = {
            id: mut.messageId || crypto.randomUUID(),
            organizationId: auth.organization.id,
            accountId: account.id,
            threadId: asString(mut.payload?.threadId, 128) || crypto.randomUUID().slice(0, 16),
            folder: 'drafts',
            from: { name: account.displayName, address: account.email },
            to: parseEmailAddresses(mut.payload?.to),
            cc: parseEmailAddresses(mut.payload?.cc),
            subject: asString(mut.payload?.subject, 500) || '(No subject)',
            snippet: textBody.replace(/\s+/g, ' ').trim().slice(0, 180),
            textBody,
            date: now,
            isRead: true,
            isStarred: false,
            attachments: [],
            sentByUserId: auth.user.id,
            sentByUserName: auth.user.name,
            syncStatus: 'synced',
            updatedAt: now,
          };
          await storage.upsertMessage(draft);
          updatedMessages.push(draft);
          appliedIds.push(mut.id);
        } else if (mut.type === 'send') {
          const to = parseEmailAddresses(mut.payload?.to);
          const cc = parseEmailAddresses(mut.payload?.cc);
          if (to.length === 0) throw new Error('No valid recipient address');
          const subject = asString(mut.payload?.subject, 500) || '(No subject)';
          const textBody = typeof mut.payload?.textBody === 'string' ? mut.payload.textBody : '';
          const sentInfo = await sendViaSmtp(account, {
            to,
            cc,
            subject,
            textBody,
            inReplyTo: asString(mut.payload?.inReplyTo, 256) || undefined,
          });
          const now = new Date().toISOString();
          const sentMsg: MailMessage = {
            id: mut.messageId || crypto.randomUUID(),
            organizationId: auth.organization.id,
            accountId: account.id,
            messageIdHeader: sentInfo.messageId,
            threadId: asString(mut.payload?.threadId, 128) || crypto.randomUUID().slice(0, 16),
            folder: 'sent',
            from: { name: account.displayName, address: account.email },
            to,
            cc,
            subject,
            snippet: textBody.replace(/\s+/g, ' ').trim().slice(0, 180),
            textBody,
            date: now,
            isRead: true,
            isStarred: false,
            attachments: [],
            sentByUserId: auth.user.id,
            sentByUserName: auth.user.name,
            syncStatus: 'synced',
            updatedAt: now,
          };
          await storage.upsertMessage(sentMsg);
          updatedMessages.push(sentMsg);
          await logAudit({
            organizationId: auth.organization.id,
            actorUserId: auth.user.id,
            actorName: auth.user.name,
            actorEmail: auth.user.email,
            mailboxId: account.id,
            mailboxEmail: account.email,
            action: mut.payload?.inReplyTo ? 'email.replied' : 'email.sent',
            resourceRef: sentMsg.id,
            result: 'success',
            ipAddress: ip,
            sessionId: auth.session.id,
            details: `Flushed offline queued email "${sentMsg.subject}" to ${to.map((r) => r.address).join(', ')}.`,
          });
          appliedIds.push(mut.id);
        } else {
          failed.push({ id: mut.id, error: `Unsupported mutation type: ${mut.type}` });
        }
      } catch (err) {
        failed.push({
          id: mut.id,
          error: err instanceof Error ? err.message : 'Failed to apply mutation',
        });
      }
    }

    const response: SyncBatchResponse = {
      appliedIds,
      failed,
      updatedMessages,
      syncedAt: new Date().toISOString(),
    };
    res.json(response);
  });

  return router;
}
