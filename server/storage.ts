import crypto from 'crypto';
import fs from 'fs';
import mongoose, { Schema } from 'mongoose';
import path from 'path';
import type {
  AuditLogEntry,
  FolderCounts,
  MailAccountPublic,
  MailAccountStored,
  MailMessage,
  MailboxAssignment,
  MailboxPermission,
  Organization,
  UserPublic,
  UserSessionPublic,
  UserSessionStored,
  UserStored,
} from '../shared/types.ts';
import { escapeRegex } from './validation.ts';

// --- Mongoose Schemas (MongoDB primary persistence) ---
const OrganizationSchema = new Schema<Organization>(
  {
    id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    slug: { type: String, required: true, index: true },
    domain: { type: String, default: '' },
    plan: { type: String, enum: ['starter', 'growth', 'business'], default: 'growth' },
    sessionExpiryHours: { type: Number, default: 24 },
    requireDeviceApproval: { type: Boolean, default: false },
    allowedIpRanges: { type: [String], default: [] },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

const UserSchema = new Schema<UserStored>(
  {
    id: { type: String, required: true, unique: true, index: true },
    organizationId: { type: String, required: true, index: true },
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true, index: true },
    role: { type: String, enum: ['owner', 'admin', 'supervisor', 'employee'], required: true },
    status: { type: String, enum: ['active', 'suspended', 'deactivated'], default: 'active' },
    passwordHash: { type: String, required: true },
    mfaEnabled: { type: Boolean, default: false },
    mfaSecretEnc: { type: String, default: '' },
    lastLoginAt: { type: String, default: null },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

const AssignmentSchema = new Schema<MailboxAssignment>(
  {
    id: { type: String, required: true, unique: true, index: true },
    organizationId: { type: String, required: true, index: true },
    mailboxId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    permissions: { type: [String], default: ['read'] },
    active: { type: Boolean, default: true },
    assignedByUserId: { type: String, required: true },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);
AssignmentSchema.index({ organizationId: 1, mailboxId: 1, userId: 1 }, { unique: true });

const SessionSchema = new Schema<UserSessionStored>(
  {
    id: { type: String, required: true, unique: true, index: true },
    organizationId: { type: String, required: true, index: true },
    userId: { type: String, required: true, index: true },
    tokenHash: { type: String, required: true, unique: true, index: true },
    deviceName: { type: String, required: true },
    userAgent: { type: String, default: '' },
    ipAddress: { type: String, default: '' },
    approved: { type: Boolean, default: true },
    revokedAt: { type: String, default: null },
    lastActiveAt: { type: String, required: true },
    expiresAt: { type: String, required: true },
    createdAt: { type: String, required: true },
  },
  { versionKey: false }
);

const AuditLogSchema = new Schema<AuditLogEntry>(
  {
    id: { type: String, required: true, unique: true, index: true },
    organizationId: { type: String, required: true, index: true },
    actorUserId: { type: String, default: null },
    actorName: { type: String, required: true },
    actorEmail: { type: String, required: true },
    mailboxId: { type: String, default: null },
    mailboxEmail: { type: String, default: null },
    action: { type: String, required: true, index: true },
    resourceRef: { type: String },
    source: { type: String, enum: ['patralaya', 'provider'], default: 'patralaya' },
    result: { type: String, enum: ['success', 'denied', 'error'], required: true },
    details: { type: String },
    sessionId: { type: String, default: null },
    ipAddress: { type: String, default: '' },
    timestamp: { type: String, required: true, index: true },
  },
  { versionKey: false }
);
AuditLogSchema.index({ organizationId: 1, timestamp: -1 });

const AccountSchema = new Schema<MailAccountStored>(
  {
    id: { type: String, required: true, unique: true, index: true },
    organizationId: { type: String, required: true, index: true },
    label: { type: String, required: true },
    displayName: { type: String, required: true },
    email: { type: String, required: true },
    mode: { type: String, enum: ['imap_smtp', 'local'], required: true },
    status: { type: String, enum: ['active', 'disconnected'], default: 'active' },
    imapHost: { type: String, default: '' },
    imapPort: { type: Number, default: 993 },
    imapSecure: { type: Boolean, default: true },
    imapUser: { type: String, default: '' },
    imapPasswordEnc: { type: String, default: '' },
    smtpHost: { type: String, default: '' },
    smtpPort: { type: Number, default: 465 },
    smtpSecure: { type: Boolean, default: true },
    smtpUser: { type: String, default: '' },
    smtpPasswordEnc: { type: String, default: '' },
    allowSelfSignedTls: { type: Boolean, default: false },
    hasImapPassword: { type: Boolean, default: false },
    hasSmtpPassword: { type: Boolean, default: false },
    lastSyncedAt: { type: String, default: null },
    lastSyncError: { type: String, default: null },
    createdAt: { type: String, required: true },
    updatedAt: { type: String, required: true },
  },
  { versionKey: false }
);

const EmailAddressSchema = new Schema(
  {
    name: { type: String },
    address: { type: String, required: true },
  },
  { _id: false }
);

const AttachmentSchema = new Schema(
  {
    id: { type: String, required: true },
    filename: { type: String, required: true },
    contentType: { type: String, required: true },
    size: { type: Number, required: true },
    contentBase64: { type: String },
  },
  { _id: false }
);

const MessageSchema = new Schema<MailMessage>(
  {
    id: { type: String, required: true, unique: true, index: true },
    organizationId: { type: String, index: true },
    accountId: { type: String, required: true, index: true },
    remoteUid: { type: Number },
    remoteFolder: { type: String },
    messageIdHeader: { type: String },
    inReplyTo: { type: String },
    references: { type: [String], default: [] },
    threadId: { type: String, required: true, index: true },
    folder: { type: String, required: true, index: true },
    from: { type: EmailAddressSchema, required: true },
    to: { type: [EmailAddressSchema], default: [] },
    cc: { type: [EmailAddressSchema], default: [] },
    bcc: { type: [EmailAddressSchema], default: [] },
    subject: { type: String, default: '(No subject)' },
    snippet: { type: String, default: '' },
    textBody: { type: String, default: '' },
    htmlBody: { type: String },
    date: { type: String, required: true, index: true },
    isRead: { type: Boolean, default: false },
    isStarred: { type: Boolean, default: false },
    attachments: { type: [AttachmentSchema], default: [] },
    sentByUserId: { type: String },
    sentByUserName: { type: String },
    syncStatus: { type: String, default: 'synced' },
    updatedAt: { type: String, required: true, index: true },
  },
  { versionKey: false }
);
MessageSchema.index({ accountId: 1, folder: 1, date: -1 });
MessageSchema.index({ accountId: 1, remoteFolder: 1, remoteUid: 1 });

const OrganizationModel =
  (mongoose.models.Organization as mongoose.Model<Organization>) ||
  mongoose.model<Organization>('Organization', OrganizationSchema);

const UserModel =
  (mongoose.models.User as mongoose.Model<UserStored>) ||
  mongoose.model<UserStored>('User', UserSchema);

const AssignmentModel =
  (mongoose.models.MailboxAssignment as mongoose.Model<MailboxAssignment>) ||
  mongoose.model<MailboxAssignment>('MailboxAssignment', AssignmentSchema);

const SessionModel =
  (mongoose.models.UserSession as mongoose.Model<UserSessionStored>) ||
  mongoose.model<UserSessionStored>('UserSession', SessionSchema);

const AuditLogModel =
  (mongoose.models.AuditLog as mongoose.Model<AuditLogEntry>) ||
  mongoose.model<AuditLogEntry>('AuditLog', AuditLogSchema);

const AccountModel =
  (mongoose.models.MailAccount as mongoose.Model<MailAccountStored>) ||
  mongoose.model<MailAccountStored>('MailAccount', AccountSchema);

const MessageModel =
  (mongoose.models.MailMessage as mongoose.Model<MailMessage>) ||
  mongoose.model<MailMessage>('MailMessage', MessageSchema);

interface LocalStoreData {
  organizations: Organization[];
  users: UserStored[];
  assignments: MailboxAssignment[];
  sessions: UserSessionStored[];
  auditLogs: AuditLogEntry[];
  accounts: MailAccountStored[];
  messages: MailMessage[];
}

export function toPublicUser(u: UserStored): UserPublic {
  return {
    id: u.id,
    organizationId: u.organizationId,
    name: u.name,
    email: u.email,
    role: u.role,
    status: u.status,
    mfaEnabled: Boolean(u.mfaEnabled),
    lastLoginAt: u.lastLoginAt ?? null,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

export function toPublicSession(
  s: UserSessionStored,
  extra?: { userName?: string; userEmail?: string; isCurrent?: boolean }
): UserSessionPublic {
  return {
    id: s.id,
    organizationId: s.organizationId,
    userId: s.userId,
    userName: extra?.userName ?? s.userName,
    userEmail: extra?.userEmail ?? s.userEmail,
    deviceName: s.deviceName,
    userAgent: s.userAgent,
    ipAddress: s.ipAddress,
    approved: Boolean(s.approved),
    revokedAt: s.revokedAt ?? null,
    lastActiveAt: s.lastActiveAt,
    expiresAt: s.expiresAt,
    createdAt: s.createdAt,
    isCurrent: extra?.isCurrent,
  };
}

export function toPublicAccount(
  acc: MailAccountStored,
  options: { includeServerConfig: boolean; assignedPermissions?: MailboxPermission[] }
): MailAccountPublic {
  // FR-PERM-006 & §8.1: Employees never receive IMAP/SMTP server config or credentials
  return {
    id: acc.id,
    organizationId: acc.organizationId || 'org-legacy',
    label: acc.label,
    displayName: acc.displayName,
    email: acc.email,
    mode: acc.mode,
    status: acc.status === 'disconnected' ? 'disconnected' : 'active',
    imapHost: options.includeServerConfig ? acc.imapHost : '',
    imapPort: options.includeServerConfig ? acc.imapPort : 993,
    imapSecure: options.includeServerConfig ? acc.imapSecure : true,
    imapUser: options.includeServerConfig ? acc.imapUser : '',
    smtpHost: options.includeServerConfig ? acc.smtpHost : '',
    smtpPort: options.includeServerConfig ? acc.smtpPort : 465,
    smtpSecure: options.includeServerConfig ? acc.smtpSecure : true,
    smtpUser: options.includeServerConfig ? acc.smtpUser : '',
    allowSelfSignedTls: options.includeServerConfig ? Boolean(acc.allowSelfSignedTls) : false,
    hasImapPassword: options.includeServerConfig
      ? Boolean(acc.imapPasswordEnc || acc.hasImapPassword)
      : false,
    hasSmtpPassword: options.includeServerConfig
      ? Boolean(acc.smtpPasswordEnc || acc.hasSmtpPassword)
      : false,
    lastSyncedAt: acc.lastSyncedAt ?? null,
    lastSyncError: acc.lastSyncError ?? null,
    assignedPermissions: options.assignedPermissions,
    createdAt: acc.createdAt,
    updatedAt: acc.updatedAt,
  };
}

class MailStorage {
  private backend: 'mongodb' | 'local-store' = 'local-store';
  private localFilePath: string;
  private localData: LocalStoreData = {
    organizations: [],
    users: [],
    assignments: [],
    sessions: [],
    auditLogs: [],
    accounts: [],
    messages: [],
  };
  private initialized = false;

  constructor() {
    const dataDir = path.resolve(process.cwd(), 'data');
    this.localFilePath = path.resolve(dataDir, 'patralaya-store.json');
  }

  getBackendType(): 'mongodb' | 'local-store' {
    return this.backend;
  }

  async init(): Promise<void> {
    if (this.initialized) return;

    const mongoUri = process.env.MONGODB_URI?.trim();
    const isProduction = process.env.NODE_ENV === 'production';
    if (mongoUri) {
      const maxAttempts = isProduction ? 5 : 1;
      let lastErr: unknown = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          await mongoose.connect(mongoUri, {
            serverSelectionTimeoutMS: 3000,
            connectTimeoutMS: 3000,
          });
          this.backend = 'mongodb';
          console.log('[Patralaya] Connected to MongoDB.');
          lastErr = null;
          break;
        } catch (err) {
          lastErr = err;
          if (attempt < maxAttempts) {
            await new Promise((resolve) => setTimeout(resolve, 1500));
          }
        }
      }

      if (lastErr) {
        if (isProduction) {
          throw new Error(
            `Unable to connect to MongoDB in production: ${
              lastErr instanceof Error ? lastErr.message : String(lastErr)
            }`
          );
        }
        console.warn(
          '[Patralaya] MongoDB unreachable, falling back to local JSON store:',
          lastErr instanceof Error ? lastErr.message : String(lastErr)
        );
        this.backend = 'local-store';
      }
    }

    if (this.backend === 'local-store') {
      this.loadLocalStore();
    }

    this.initialized = true;
  }

  private loadLocalStore(): void {
    try {
      if (fs.existsSync(this.localFilePath)) {
        const raw = fs.readFileSync(this.localFilePath, 'utf8');
        const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
        this.localData = {
          organizations: Array.isArray(parsed.organizations) ? parsed.organizations : [],
          users: Array.isArray(parsed.users) ? parsed.users : [],
          assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
          accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
          messages: Array.isArray(parsed.messages) ? parsed.messages : [],
        };
      }
    } catch {
      this.localData = {
        organizations: [],
        users: [],
        assignments: [],
        sessions: [],
        auditLogs: [],
        accounts: [],
        messages: [],
      };
    }
  }

  private saveLocalStore(): void {
    try {
      const dir = path.dirname(this.localFilePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(this.localFilePath, JSON.stringify(this.localData, null, 2), 'utf8');
    } catch (err) {
      console.error('[Patralaya] Failed to persist local store:', err);
    }
  }

  async hasAnyOrganization(): Promise<boolean> {
    if (this.backend === 'mongodb') {
      const count = await OrganizationModel.countDocuments({});
      return count > 0;
    }
    return this.localData.organizations.length > 0;
  }

  async hasLegacyAccounts(): Promise<boolean> {
    if (this.backend === 'mongodb') {
      const count = await AccountModel.countDocuments({
        $or: [{ organizationId: { $exists: false } }, { organizationId: '' }, { organizationId: 'org-legacy' }],
      });
      return count > 0;
    }
    return this.localData.accounts.some((a) => !a.organizationId || a.organizationId === 'org-legacy');
  }

  async adoptLegacyAccountsIntoOrg(organizationId: string): Promise<number> {
    let adopted = 0;
    if (this.backend === 'mongodb') {
      const legacy = await AccountModel.find({
        $or: [{ organizationId: { $exists: false } }, { organizationId: '' }, { organizationId: 'org-legacy' }],
      }).lean();
      if (legacy.length > 0) {
        const ids = legacy.map((a) => a.id);
        await AccountModel.updateMany({ id: { $in: ids } }, { $set: { organizationId, status: 'active' } });
        await MessageModel.updateMany({ accountId: { $in: ids } }, { $set: { organizationId } });
        adopted = legacy.length;
      }
      return adopted;
    }

    const adoptedIds = new Set<string>();
    for (const acc of this.localData.accounts) {
      if (!acc.organizationId || acc.organizationId === 'org-legacy') {
        acc.organizationId = organizationId;
        acc.status = acc.status || 'active';
        adoptedIds.add(acc.id);
        adopted += 1;
      }
    }
    if (adoptedIds.size > 0) {
      for (const msg of this.localData.messages) {
        if (adoptedIds.has(msg.accountId)) {
          msg.organizationId = organizationId;
        }
      }
      this.saveLocalStore();
    }
    return adopted;
  }

  async seedStarterMailboxForOrg(org: Organization, owner: UserPublic): Promise<void> {
    const existing = await this.listAccountsByOrg(org.id);
    if (existing.length > 0) return;

    const now = Date.now();
    const mailboxId = crypto.randomUUID();
    const domain = org.domain || `${org.slug}.local`;
    const mailboxEmail = `support@${domain}`;
    const createdAt = new Date(now - 600_000).toISOString();

    const starterMailbox: MailAccountStored = {
      id: mailboxId,
      organizationId: org.id,
      label: 'Support Desk (Sandbox)',
      displayName: `${org.name} Support`,
      email: mailboxEmail,
      mode: 'local',
      status: 'active',
      imapHost: '',
      imapPort: 993,
      imapSecure: true,
      imapUser: '',
      smtpHost: '',
      smtpPort: 465,
      smtpSecure: true,
      smtpUser: '',
      allowSelfSignedTls: false,
      hasImapPassword: false,
      hasSmtpPassword: false,
      lastSyncedAt: new Date(now).toISOString(),
      lastSyncError: null,
      createdAt,
      updatedAt: createdAt,
    };

    await this.saveAccount(starterMailbox);

    const welcomeMessages: MailMessage[] = [
      {
        id: crypto.randomUUID(),
        organizationId: org.id,
        accountId: mailboxId,
        threadId: `thread-welcome-${org.id.slice(0, 8)}`,
        folder: 'inbox',
        from: { name: 'Patralaya Platform', address: 'platform@patralaya.local' },
        to: [{ name: `${org.name} Support`, address: mailboxEmail }],
        cc: [],
        subject: `Welcome ${owner.name} — Share email access, never passwords`,
        snippet:
          'Connect shared company mailboxes in Admin Console, invite employees with individual logins, and enforce granular permissions.',
        textBody: [
          `Welcome to Patralaya (${org.name}).`,
          '',
          'Your isolated organization workspace is ready. Here is how to get started:',
          '',
          '1. Connect Shared Mailboxes: Open Admin Console → Shared Mailboxes to connect sales@, support@, or info@ over IMAP/SMTP. Credentials stay encrypted with AES-256-GCM on the server.',
          '2. Add Team Members: Open Admin Console → Team & Offboarding to create individual employee accounts (Owner, Admin, Supervisor, Employee).',
          '3. Assign Granular Permissions: Open Admin Console → Access & Permissions to grant Read, Send, Reply, Forward, Draft, Move, or Delete permissions per employee and mailbox.',
          '4. Monitor & Revoke Instantly: View active device sessions, enforce MFA, review the Activity Audit Log, and offboard employees in one click without ever rotating shared mailbox passwords.',
        ].join('\n'),
        date: new Date(now - 1000 * 60 * 5).toISOString(),
        isRead: false,
        isStarred: true,
        attachments: [],
        syncStatus: 'synced',
        updatedAt: new Date(now - 1000 * 60 * 5).toISOString(),
      },
      {
        id: crypto.randomUUID(),
        organizationId: org.id,
        accountId: mailboxId,
        threadId: `thread-offline-${org.id.slice(0, 8)}`,
        folder: 'inbox',
        from: { name: 'Patralaya Sync', address: 'sync@patralaya.local' },
        to: [{ name: `${org.name} Support`, address: mailboxEmail }],
        cc: [],
        subject: 'Offline IndexedDB sync & Docker Compose deployment',
        snippet:
          'Authorized mailboxes sync into IndexedDB for fast offline reading and queued outbox delivery, backed by ExpressJS and MongoDB.',
        textBody: [
          'Patralaya combines centralized access governance with offline resilience:',
          '',
          '- Employees only cache messages for mailboxes they are explicitly authorized to read.',
          '- Offline replies, read/star updates, and moves queue in IndexedDB and reconcile automatically via POST /api/sync/batch when online.',
          '- Backend permission checks run on every live and batched mutation, logging denied attempts in the Activity Audit Log.',
          '- Ship in production with MongoDB 7 using: docker compose up -d --build',
        ].join('\n'),
        date: new Date(now - 1000 * 60 * 45).toISOString(),
        isRead: true,
        isStarred: false,
        attachments: [],
        syncStatus: 'synced',
        updatedAt: new Date(now - 1000 * 60 * 45).toISOString(),
      },
    ];

    for (const msg of welcomeMessages) {
      await this.upsertMessage(msg);
    }
  }

  // --- Organizations ---
  async getOrganization(id: string): Promise<Organization | null> {
    if (this.backend === 'mongodb') {
      const doc = await OrganizationModel.findOne({ id }).lean();
      return (doc as Organization) || null;
    }
    return this.localData.organizations.find((o) => o.id === id) || null;
  }

  async saveOrganization(org: Organization): Promise<Organization> {
    if (this.backend === 'mongodb') {
      await OrganizationModel.updateOne({ id: org.id }, { $set: org }, { upsert: true });
      return org;
    }
    const idx = this.localData.organizations.findIndex((o) => o.id === org.id);
    if (idx >= 0) this.localData.organizations[idx] = org;
    else this.localData.organizations.push(org);
    this.saveLocalStore();
    return org;
  }

  // --- Users ---
  async getUserById(id: string): Promise<UserStored | null> {
    if (this.backend === 'mongodb') {
      const doc = await UserModel.findOne({ id }).lean();
      return (doc as UserStored) || null;
    }
    return this.localData.users.find((u) => u.id === id) || null;
  }

  async getUserByEmail(email: string): Promise<UserStored | null> {
    const normalized = email.trim().toLowerCase();
    if (this.backend === 'mongodb') {
      const doc = await UserModel.findOne({ email: normalized }).lean();
      return (doc as UserStored) || null;
    }
    return this.localData.users.find((u) => u.email.toLowerCase() === normalized) || null;
  }

  async listUsersByOrg(organizationId: string): Promise<UserStored[]> {
    if (this.backend === 'mongodb') {
      const docs = await UserModel.find({ organizationId }).sort({ createdAt: 1 }).lean();
      return docs as UserStored[];
    }
    return this.localData.users
      .filter((u) => u.organizationId === organizationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async saveUser(user: UserStored): Promise<UserStored> {
    const normalized: UserStored = { ...user, email: user.email.trim().toLowerCase() };
    if (this.backend === 'mongodb') {
      await UserModel.updateOne({ id: normalized.id }, { $set: normalized }, { upsert: true });
      return normalized;
    }
    const idx = this.localData.users.findIndex((u) => u.id === normalized.id);
    if (idx >= 0) this.localData.users[idx] = normalized;
    else this.localData.users.push(normalized);
    this.saveLocalStore();
    return normalized;
  }

  // --- Mailbox Assignments ---
  async listAssignmentsByOrg(organizationId: string): Promise<MailboxAssignment[]> {
    if (this.backend === 'mongodb') {
      const docs = await AssignmentModel.find({ organizationId }).lean();
      return docs as MailboxAssignment[];
    }
    return this.localData.assignments.filter((a) => a.organizationId === organizationId);
  }

  async listActiveAssignmentsForUser(
    organizationId: string,
    userId: string
  ): Promise<MailboxAssignment[]> {
    if (this.backend === 'mongodb') {
      const docs = await AssignmentModel.find({ organizationId, userId, active: true }).lean();
      return docs as MailboxAssignment[];
    }
    return this.localData.assignments.filter(
      (a) => a.organizationId === organizationId && a.userId === userId && a.active
    );
  }

  async getAssignment(
    organizationId: string,
    mailboxId: string,
    userId: string
  ): Promise<MailboxAssignment | null> {
    if (this.backend === 'mongodb') {
      const doc = await AssignmentModel.findOne({ organizationId, mailboxId, userId }).lean();
      return (doc as MailboxAssignment) || null;
    }
    return (
      this.localData.assignments.find(
        (a) =>
          a.organizationId === organizationId && a.mailboxId === mailboxId && a.userId === userId
      ) || null
    );
  }

  async upsertAssignment(assignment: MailboxAssignment): Promise<MailboxAssignment> {
    if (this.backend === 'mongodb') {
      await AssignmentModel.updateOne(
        {
          organizationId: assignment.organizationId,
          mailboxId: assignment.mailboxId,
          userId: assignment.userId,
        },
        { $set: assignment },
        { upsert: true }
      );
      return assignment;
    }
    const idx = this.localData.assignments.findIndex(
      (a) =>
        a.organizationId === assignment.organizationId &&
        a.mailboxId === assignment.mailboxId &&
        a.userId === assignment.userId
    );
    if (idx >= 0) this.localData.assignments[idx] = assignment;
    else this.localData.assignments.push(assignment);
    this.saveLocalStore();
    return assignment;
  }

  async deactivateAssignmentsForUser(organizationId: string, userId: string): Promise<void> {
    const now = new Date().toISOString();
    if (this.backend === 'mongodb') {
      await AssignmentModel.updateMany(
        { organizationId, userId },
        { $set: { active: false, updatedAt: now } }
      );
      return;
    }
    for (const a of this.localData.assignments) {
      if (a.organizationId === organizationId && a.userId === userId) {
        a.active = false;
        a.updatedAt = now;
      }
    }
    this.saveLocalStore();
  }

  async deleteAssignmentsForMailbox(organizationId: string, mailboxId: string): Promise<void> {
    if (this.backend === 'mongodb') {
      await AssignmentModel.deleteMany({ organizationId, mailboxId });
      return;
    }
    this.localData.assignments = this.localData.assignments.filter(
      (a) => !(a.organizationId === organizationId && a.mailboxId === mailboxId)
    );
    this.saveLocalStore();
  }

  // --- Sessions ---
  async createSession(session: UserSessionStored): Promise<UserSessionStored> {
    if (this.backend === 'mongodb') {
      await SessionModel.create(session);
      return session;
    }
    this.localData.sessions.push(session);
    this.saveLocalStore();
    return session;
  }

  async getSessionByTokenHash(tokenHash: string): Promise<UserSessionStored | null> {
    if (this.backend === 'mongodb') {
      const doc = await SessionModel.findOne({ tokenHash }).lean();
      return (doc as UserSessionStored) || null;
    }
    return this.localData.sessions.find((s) => s.tokenHash === tokenHash) || null;
  }

  async getSessionById(id: string): Promise<UserSessionStored | null> {
    if (this.backend === 'mongodb') {
      const doc = await SessionModel.findOne({ id }).lean();
      return (doc as UserSessionStored) || null;
    }
    return this.localData.sessions.find((s) => s.id === id) || null;
  }

  async listSessionsByOrg(organizationId: string): Promise<UserSessionStored[]> {
    if (this.backend === 'mongodb') {
      const docs = await SessionModel.find({ organizationId }).sort({ createdAt: -1 }).limit(200).lean();
      return docs as UserSessionStored[];
    }
    return this.localData.sessions
      .filter((s) => s.organizationId === organizationId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 200);
  }

  async listSessionsForUser(organizationId: string, userId: string): Promise<UserSessionStored[]> {
    if (this.backend === 'mongodb') {
      const docs = await SessionModel.find({ organizationId, userId })
        .sort({ createdAt: -1 })
        .limit(50)
        .lean();
      return docs as UserSessionStored[];
    }
    return this.localData.sessions
      .filter((s) => s.organizationId === organizationId && s.userId === userId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 50);
  }

  async touchSession(id: string): Promise<void> {
    const now = new Date().toISOString();
    if (this.backend === 'mongodb') {
      await SessionModel.updateOne({ id }, { $set: { lastActiveAt: now } });
      return;
    }
    const found = this.localData.sessions.find((s) => s.id === id);
    if (found) {
      found.lastActiveAt = now;
      this.saveLocalStore();
    }
  }

  async approveSession(organizationId: string, id: string): Promise<UserSessionStored | null> {
    if (this.backend === 'mongodb') {
      await SessionModel.updateOne({ id, organizationId }, { $set: { approved: true } });
      return this.getSessionById(id);
    }
    const found = this.localData.sessions.find((s) => s.id === id && s.organizationId === organizationId);
    if (!found) return null;
    found.approved = true;
    this.saveLocalStore();
    return found;
  }

  async revokeSession(organizationId: string, id: string): Promise<boolean> {
    const now = new Date().toISOString();
    if (this.backend === 'mongodb') {
      const res = await SessionModel.updateOne(
        { id, organizationId, revokedAt: null },
        { $set: { revokedAt: now } }
      );
      return res.modifiedCount > 0;
    }
    const found = this.localData.sessions.find(
      (s) => s.id === id && s.organizationId === organizationId && !s.revokedAt
    );
    if (!found) return false;
    found.revokedAt = now;
    this.saveLocalStore();
    return true;
  }

  async revokeAllUserSessions(organizationId: string, userId: string): Promise<number> {
    const now = new Date().toISOString();
    if (this.backend === 'mongodb') {
      const res = await SessionModel.updateMany(
        { organizationId, userId, revokedAt: null },
        { $set: { revokedAt: now } }
      );
      return res.modifiedCount;
    }
    let count = 0;
    for (const s of this.localData.sessions) {
      if (s.organizationId === organizationId && s.userId === userId && !s.revokedAt) {
        s.revokedAt = now;
        count += 1;
      }
    }
    if (count > 0) this.saveLocalStore();
    return count;
  }

  // --- Audit Logs ---
  async appendAuditLog(entry: AuditLogEntry): Promise<void> {
    if (this.backend === 'mongodb') {
      await AuditLogModel.create(entry);
      return;
    }
    this.localData.auditLogs.unshift(entry);
    if (this.localData.auditLogs.length > 2000) {
      this.localData.auditLogs = this.localData.auditLogs.slice(0, 2000);
    }
    this.saveLocalStore();
  }

  async listAuditLogs(
    organizationId: string,
    filters: { action?: string; result?: string; mailboxId?: string; limit?: number } = {}
  ): Promise<AuditLogEntry[]> {
    const limit = Math.min(Math.max(filters.limit || 200, 1), 500);
    if (this.backend === 'mongodb') {
      const q: Record<string, unknown> = { organizationId };
      if (filters.action) q.action = filters.action;
      if (filters.result) q.result = filters.result;
      if (filters.mailboxId) q.mailboxId = filters.mailboxId;
      const docs = await AuditLogModel.find(q).sort({ timestamp: -1 }).limit(limit).lean();
      return docs as AuditLogEntry[];
    }
    return this.localData.auditLogs
      .filter((log) => {
        if (log.organizationId !== organizationId) return false;
        if (filters.action && log.action !== filters.action) return false;
        if (filters.result && log.result !== filters.result) return false;
        if (filters.mailboxId && log.mailboxId !== filters.mailboxId) return false;
        return true;
      })
      .slice(0, limit);
  }

  // --- Mailboxes / Accounts ---
  async listAccountsByOrg(organizationId: string): Promise<MailAccountStored[]> {
    if (this.backend === 'mongodb') {
      const docs = await AccountModel.find({ organizationId }).sort({ createdAt: 1 }).lean();
      return docs as MailAccountStored[];
    }
    return this.localData.accounts
      .filter((a) => a.organizationId === organizationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async getAccount(id: string, organizationId?: string): Promise<MailAccountStored | null> {
    if (this.backend === 'mongodb') {
      const q: Record<string, unknown> = { id };
      if (organizationId) q.organizationId = organizationId;
      const doc = await AccountModel.findOne(q).lean();
      return (doc as MailAccountStored) || null;
    }
    return (
      this.localData.accounts.find(
        (a) => a.id === id && (!organizationId || a.organizationId === organizationId)
      ) || null
    );
  }

  async saveAccount(account: MailAccountStored): Promise<MailAccountStored> {
    if (this.backend === 'mongodb') {
      await AccountModel.updateOne({ id: account.id }, { $set: account }, { upsert: true });
      return account;
    }
    const idx = this.localData.accounts.findIndex((a) => a.id === account.id);
    if (idx >= 0) this.localData.accounts[idx] = account;
    else this.localData.accounts.push(account);
    this.saveLocalStore();
    return account;
  }

  async deleteAccount(id: string, organizationId: string): Promise<void> {
    await this.deleteAssignmentsForMailbox(organizationId, id);
    if (this.backend === 'mongodb') {
      await AccountModel.deleteOne({ id, organizationId });
      await MessageModel.deleteMany({ accountId: id });
      return;
    }
    this.localData.accounts = this.localData.accounts.filter(
      (a) => !(a.id === id && a.organizationId === organizationId)
    );
    this.localData.messages = this.localData.messages.filter((m) => m.accountId !== id);
    this.saveLocalStore();
  }

  // --- Messages ---
  async getExistingRemoteKeys(accountId: string): Promise<Set<string>> {
    if (this.backend === 'mongodb') {
      const docs = await MessageModel.find(
        { accountId, remoteUid: { $exists: true } },
        { remoteFolder: 1, remoteUid: 1 }
      ).lean();
      return new Set(
        docs
          .filter((d) => d.remoteFolder && typeof d.remoteUid === 'number')
          .map((d) => `${d.remoteFolder}:${d.remoteUid}`)
      );
    }
    return new Set(
      this.localData.messages
        .filter((m) => m.accountId === accountId && m.remoteFolder && typeof m.remoteUid === 'number')
        .map((m) => `${m.remoteFolder}:${m.remoteUid}`)
    );
  }

  async listMessages(params: {
    allowedAccountIds: string[];
    accountId?: string;
    folder?: string;
    search?: string;
    since?: string;
    unreadOnly?: boolean;
    limit?: number;
  }): Promise<MailMessage[]> {
    const limit = Math.min(Math.max(params.limit || 200, 1), 500);
    const targetIds = params.accountId
      ? params.allowedAccountIds.filter((id) => id === params.accountId)
      : params.allowedAccountIds;

    if (targetIds.length === 0) return [];

    if (this.backend === 'mongodb') {
      const filter: Record<string, unknown> = { accountId: { $in: targetIds } };
      if (params.folder === 'starred') {
        filter.isStarred = true;
        filter.folder = { $ne: 'trash' };
      } else if (params.folder && params.folder !== 'all') {
        filter.folder = params.folder;
      }
      if (params.unreadOnly) filter.isRead = false;
      if (params.since) filter.updatedAt = { $gt: params.since };
      if (params.search) {
        const rx = new RegExp(escapeRegex(params.search), 'i');
        filter.$or = [
          { subject: rx },
          { snippet: rx },
          { textBody: rx },
          { 'from.name': rx },
          { 'from.address': rx },
        ];
      }
      const docs = await MessageModel.find(filter).sort({ date: -1 }).limit(limit).lean();
      return docs as MailMessage[];
    }

    const allowedSet = new Set(targetIds);
    let items = this.localData.messages.filter((m) => allowedSet.has(m.accountId));
    if (params.folder === 'starred') {
      items = items.filter((m) => m.isStarred && m.folder !== 'trash');
    } else if (params.folder && params.folder !== 'all') {
      items = items.filter((m) => m.folder === params.folder);
    }
    if (params.unreadOnly) {
      items = items.filter((m) => !m.isRead);
    }
    if (params.since) {
      items = items.filter((m) => m.updatedAt > params.since!);
    }
    if (params.search) {
      const q = params.search.toLowerCase();
      items = items.filter(
        (m) =>
          m.subject.toLowerCase().includes(q) ||
          m.snippet.toLowerCase().includes(q) ||
          m.textBody.toLowerCase().includes(q) ||
          (m.from.name || '').toLowerCase().includes(q) ||
          m.from.address.toLowerCase().includes(q)
      );
    }
    items.sort((a, b) => b.date.localeCompare(a.date));
    return items.slice(0, limit);
  }

  async getMessage(id: string): Promise<MailMessage | null> {
    if (this.backend === 'mongodb') {
      const doc = await MessageModel.findOne({ id }).lean();
      return (doc as MailMessage) || null;
    }
    return this.localData.messages.find((m) => m.id === id) || null;
  }

  async upsertMessage(message: MailMessage): Promise<MailMessage> {
    if (this.backend === 'mongodb') {
      await MessageModel.updateOne({ id: message.id }, { $set: message }, { upsert: true });
      return message;
    }
    const idx = this.localData.messages.findIndex((m) => m.id === message.id);
    if (idx >= 0) this.localData.messages[idx] = message;
    else this.localData.messages.push(message);
    this.saveLocalStore();
    return message;
  }

  async deleteMessagePermanently(id: string): Promise<void> {
    if (this.backend === 'mongodb') {
      await MessageModel.deleteOne({ id });
      return;
    }
    this.localData.messages = this.localData.messages.filter((m) => m.id !== id);
    this.saveLocalStore();
  }

  async getFolderCounts(allowedAccountIds: string[], accountId?: string): Promise<FolderCounts> {
    const msgs = await this.listMessages({
      allowedAccountIds,
      accountId,
      folder: 'all',
      limit: 500,
    });
    const counts: FolderCounts = {
      inbox: 0,
      inboxUnread: 0,
      starred: 0,
      sent: 0,
      drafts: 0,
      archive: 0,
      trash: 0,
    };
    for (const m of msgs) {
      if (m.folder === 'inbox') {
        counts.inbox += 1;
        if (!m.isRead) counts.inboxUnread += 1;
      } else if (m.folder === 'sent') {
        counts.sent += 1;
      } else if (m.folder === 'drafts') {
        counts.drafts += 1;
      } else if (m.folder === 'archive') {
        counts.archive += 1;
      } else if (m.folder === 'trash') {
        counts.trash += 1;
      }
      if (m.isStarred && m.folder !== 'trash') {
        counts.starred += 1;
      }
    }
    return counts;
  }
}

export const storage = new MailStorage();
