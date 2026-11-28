export type FolderKey = 'inbox' | 'starred' | 'sent' | 'drafts' | 'archive' | 'trash';

export type UserRole = 'owner' | 'admin' | 'supervisor' | 'employee';
export type UserStatus = 'active' | 'suspended' | 'deactivated';

export type MailboxPermission =
  | 'read'
  | 'send'
  | 'reply'
  | 'forward'
  | 'draft'
  | 'delete'
  | 'move'
  | 'manage_folders'
  | 'manage_rules'
  | 'manage_access';

export const ALL_MAILBOX_PERMISSIONS: MailboxPermission[] = [
  'read',
  'send',
  'reply',
  'forward',
  'draft',
  'delete',
  'move',
  'manage_folders',
  'manage_rules',
  'manage_access',
];

export const PERMISSION_TEMPLATES: Record<string, { label: string; permissions: MailboxPermission[] }> = {
  read_only: {
    label: 'Read Only',
    permissions: ['read'],
  },
  support_agent: {
    label: 'Support Agent',
    permissions: ['read', 'reply', 'draft', 'move'],
  },
  full_rep: {
    label: 'Full Representative',
    permissions: ['read', 'send', 'reply', 'forward', 'draft', 'move', 'delete'],
  },
  mailbox_manager: {
    label: 'Mailbox Manager',
    permissions: [...ALL_MAILBOX_PERMISSIONS],
  },
};

export interface Organization {
  id: string;
  name: string;
  slug: string;
  domain: string;
  plan: 'starter' | 'growth' | 'business';
  sessionExpiryHours: number;
  requireDeviceApproval: boolean;
  allowedIpRanges: string[];
  createdAt: string;
  updatedAt: string;
}

export interface UserPublic {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  mfaEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserStored extends UserPublic {
  passwordHash: string;
  mfaSecretEnc?: string;
}

export interface MailboxAssignment {
  id: string;
  organizationId: string;
  mailboxId: string;
  userId: string;
  permissions: MailboxPermission[];
  active: boolean;
  assignedByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface UserSessionPublic {
  id: string;
  organizationId: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  approved: boolean;
  revokedAt: string | null;
  lastActiveAt: string;
  expiresAt: string;
  createdAt: string;
  isCurrent?: boolean;
}

export interface UserSessionStored extends UserSessionPublic {
  tokenHash: string;
}

export type AuditAction =
  | 'org.registered'
  | 'org.updated'
  | 'auth.login'
  | 'auth.login_failed'
  | 'auth.logout'
  | 'auth.mfa_enabled'
  | 'auth.mfa_disabled'
  | 'user.created'
  | 'user.updated'
  | 'user.offboarded'
  | 'mailbox.created'
  | 'mailbox.updated'
  | 'mailbox.disconnected'
  | 'mailbox.deleted'
  | 'mailbox.synced'
  | 'permission.updated'
  | 'email.read'
  | 'email.sent'
  | 'email.replied'
  | 'email.forwarded'
  | 'email.draft_saved'
  | 'email.moved'
  | 'email.deleted'
  | 'email.unauthorized_attempt'
  | 'session.revoked'
  | 'device.approved';

export interface AuditLogEntry {
  id: string;
  organizationId: string;
  actorUserId: string | null;
  actorName: string;
  actorEmail: string;
  mailboxId?: string | null;
  mailboxEmail?: string | null;
  action: AuditAction;
  resourceRef?: string;
  source: 'patralaya' | 'provider';
  result: 'success' | 'denied' | 'error';
  details?: string;
  sessionId?: string | null;
  ipAddress: string;
  timestamp: string;
}

export interface EmailAddress {
  name?: string;
  address: string;
}

export interface AttachmentMeta {
  id: string;
  filename: string;
  contentType: string;
  size: number;
  contentBase64?: string;
}

export type AccountMode = 'imap_smtp' | 'local';

export interface MailAccountPublic {
  id: string;
  organizationId: string;
  label: string;
  displayName: string;
  email: string;
  mode: AccountMode;
  status: 'active' | 'disconnected';
  // Server details are omitted for non-admin employees (FR-PERM-006)
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  imapUser: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  allowSelfSignedTls?: boolean;
  hasImapPassword: boolean;
  hasSmtpPassword: boolean;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
  assignedPermissions?: MailboxPermission[];
  createdAt: string;
  updatedAt: string;
}

export interface MailAccountStored extends MailAccountPublic {
  imapPasswordEnc?: string;
  smtpPasswordEnc?: string;
}

export interface MailMessage {
  id: string;
  organizationId?: string;
  accountId: string;
  remoteUid?: number;
  remoteFolder?: string;
  messageIdHeader?: string;
  inReplyTo?: string;
  references?: string[];
  threadId: string;
  folder: FolderKey | string;
  from: EmailAddress;
  to: EmailAddress[];
  cc: EmailAddress[];
  bcc?: EmailAddress[];
  subject: string;
  snippet: string;
  textBody: string;
  htmlBody?: string;
  date: string;
  isRead: boolean;
  isStarred: boolean;
  attachments: AttachmentMeta[];
  sentByUserId?: string;
  sentByUserName?: string;
  syncStatus?: 'synced' | 'pending' | 'failed';
  updatedAt: string;
}

export type SyncMutationType =
  | 'send'
  | 'markRead'
  | 'toggleStar'
  | 'move'
  | 'delete'
  | 'saveDraft';

export interface SyncMutation {
  id: string;
  accountId: string;
  type: SyncMutationType;
  messageId?: string;
  payload: Record<string, unknown>;
  createdAt: string;
  retries: number;
  lastError?: string;
}

export interface FolderCounts {
  inbox: number;
  inboxUnread: number;
  starred: number;
  sent: number;
  drafts: number;
  archive: number;
  trash: number;
}

export interface AccountConnectionTestResult {
  imap: {
    ok: boolean;
    message: string;
    latencyMs?: number;
    mailboxCount?: number;
  };
  smtp: {
    ok: boolean;
    message: string;
    latencyMs?: number;
  };
}

export interface SyncBatchResponse {
  appliedIds: string[];
  failed: Array<{ id: string; error: string }>;
  updatedMessages: MailMessage[];
  syncedAt: string;
}

export interface AuthBootstrapResponse {
  authenticated: boolean;
  hasAnyOrganization: boolean;
  hasLegacyMailboxes: boolean;
  allowOrgRegistration: boolean;
  storageBackend: 'mongodb' | 'local-store';
  user?: UserPublic;
  organization?: Organization;
  sessionId?: string;
}
