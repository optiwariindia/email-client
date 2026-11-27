import type {
  AccountConnectionTestResult,
  AuditLogEntry,
  AuthBootstrapResponse,
  FolderCounts,
  MailAccountPublic,
  MailMessage,
  MailboxAssignment,
  MailboxPermission,
  Organization,
  SyncBatchResponse,
  SyncMutation,
  UserPublic,
  UserRole,
  UserSessionPublic,
  UserStatus,
} from '../../shared/types';

export class OfflineError extends Error {
  constructor(message = 'Currently working offline') {
    super(message);
    this.name = 'OfflineError';
  }
}

export class UnauthorizedError extends Error {
  constructor(message = 'Session expired or revoked. Please sign in.') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export class ApiError extends Error {
  status: number;
  data: Record<string, unknown>;

  constructor(message: string, status: number, data: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.data = data;
  }
}

// Keep Bearer session token strictly in memory (never in localStorage/sessionStorage)
let sessionToken: string | null = null;
let simulatedOffline = false;

export function setSessionToken(token: string | null): void {
  sessionToken = token;
}

export function getSessionToken(): string | null {
  return sessionToken;
}

export function setSimulatedOffline(offline: boolean): void {
  simulatedOffline = offline;
}

export function isEffectivelyOffline(): boolean {
  return simulatedOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (isEffectivelyOffline()) {
    throw new OfflineError();
  }

  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && init.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (sessionToken) {
    headers.set('Authorization', `Bearer ${sessionToken}`);
  }

  let res: Response;
  try {
    res = await fetch(path, { ...init, headers });
  } catch {
    throw new OfflineError('Network request failed');
  }

  const contentType = res.headers.get('content-type') || '';
  const isJson = contentType.toLowerCase().includes('application/json');

  if (!isJson) {
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new OfflineError('Server is temporarily unavailable. Please try again in a moment.');
    }
    throw new Error(
      `Unexpected server response (${res.status}). The server may be restarting — please retry.`
    );
  }

  let data: Record<string, unknown>;
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    throw new Error('Server returned an unreadable JSON response. Please try again.');
  }

  if (res.status === 401) {
    const errMsg = typeof data.error === 'string' ? data.error : 'Authentication required';
    if (data.mfaRequired) {
      throw new ApiError(errMsg, 401, data);
    }
    throw new UnauthorizedError(errMsg);
  }

  if (!res.ok) {
    throw new ApiError(
      typeof data.error === 'string' ? data.error : `Request failed (${res.status})`,
      res.status,
      data
    );
  }

  return data as T;
}

export interface AuthSessionResponse {
  token: string;
  user: UserPublic;
  organization: Organization;
  sessionId: string;
}

export interface LoginResponse {
  mfaRequired?: boolean;
  token?: string;
  user?: UserPublic;
  organization?: Organization;
  sessionId?: string;
}

export const api = {
  // --- Auth & Personal Security ---
  bootstrap(): Promise<AuthBootstrapResponse> {
    return request<AuthBootstrapResponse>('/api/auth/bootstrap');
  },

  register(payload: {
    organizationName: string;
    domain?: string;
    name: string;
    email: string;
    password: string;
  }): Promise<AuthSessionResponse> {
    return request<AuthSessionResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  login(payload: { email: string; password: string; mfaCode?: string }): Promise<LoginResponse> {
    return request<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  logout(): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>('/api/auth/logout', {
      method: 'POST',
    });
  },

  changePassword(currentPassword: string, newPassword: string): Promise<{ ok: boolean }> {
    return request<{ ok: boolean }>('/api/auth/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },

  setupMfa(): Promise<{ secret: string; otpauthUri: string }> {
    return request<{ secret: string; otpauthUri: string }>('/api/auth/mfa/setup', {
      method: 'POST',
    });
  },

  verifyMfa(code: string): Promise<{ user: UserPublic }> {
    return request<{ user: UserPublic }>('/api/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
  },

  disableMfa(): Promise<{ user: UserPublic }> {
    return request<{ user: UserPublic }>('/api/auth/mfa/disable', {
      method: 'POST',
    });
  },

  // --- Organization Management ---
  getOrganization(): Promise<{ organization: Organization }> {
    return request('/api/organization');
  },

  updateOrganization(payload: {
    name?: string;
    domain?: string;
    plan?: Organization['plan'];
    sessionExpiryHours?: number;
    requireDeviceApproval?: boolean;
    allowedIpRanges?: string[];
  }): Promise<{ organization: Organization }> {
    return request('/api/organization', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  // --- Team Management & Employee Offboarding ---
  listUsers(): Promise<{ users: UserPublic[] }> {
    return request('/api/users');
  },

  createUser(payload: {
    name: string;
    email: string;
    password: string;
    role: UserRole;
  }): Promise<{ user: UserPublic }> {
    return request('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateUser(
    id: string,
    payload: { name?: string; role?: UserRole; status?: UserStatus; password?: string }
  ): Promise<{ user: UserPublic }> {
    return request(`/api/users/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  offboardUser(id: string): Promise<{ user: UserPublic; revokedSessions: number }> {
    return request(`/api/users/${encodeURIComponent(id)}/offboard`, {
      method: 'POST',
    });
  },

  // --- Mailbox Permissions ---
  listAssignments(): Promise<{ assignments: MailboxAssignment[] }> {
    return request('/api/assignments');
  },

  upsertAssignment(payload: {
    mailboxId: string;
    userId: string;
    permissions: MailboxPermission[];
    active: boolean;
  }): Promise<{ assignment: MailboxAssignment }> {
    return request('/api/assignments', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  // --- Devices & Sessions ---
  listSessions(): Promise<{ sessions: UserSessionPublic[] }> {
    return request('/api/sessions');
  },

  approveSession(id: string): Promise<{ session: UserSessionPublic }> {
    return request(`/api/sessions/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
    });
  },

  revokeSession(id: string): Promise<{ ok: boolean }> {
    return request(`/api/sessions/${encodeURIComponent(id)}/revoke`, {
      method: 'POST',
    });
  },

  // --- Audit Logs ---
  listAuditLogs(filters: {
    action?: string;
    result?: string;
    mailboxId?: string;
    limit?: number;
  } = {}): Promise<{ logs: AuditLogEntry[] }> {
    const qs = new URLSearchParams();
    if (filters.action) qs.set('action', filters.action);
    if (filters.result) qs.set('result', filters.result);
    if (filters.mailboxId) qs.set('mailboxId', filters.mailboxId);
    if (filters.limit) qs.set('limit', String(filters.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/audit-logs${suffix}`);
  },

  // --- Shared Mailboxes ---
  listAccounts(): Promise<{
    accounts: MailAccountPublic[];
    storageBackend: 'mongodb' | 'local-store';
  }> {
    return request('/api/accounts');
  },

  createAccount(payload: Record<string, unknown>): Promise<{ account: MailAccountPublic }> {
    return request('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateAccount(
    id: string,
    payload: Record<string, unknown>
  ): Promise<{ account: MailAccountPublic }> {
    return request(`/api/accounts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  deleteAccount(id: string): Promise<{ ok: boolean }> {
    return request(`/api/accounts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  testAccountDraft(payload: Record<string, unknown>): Promise<AccountConnectionTestResult> {
    return request('/api/accounts/test-draft', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  syncAccount(id: string): Promise<{
    account: MailAccountPublic;
    newCount: number;
    messages: MailMessage[];
    counts: FolderCounts;
    syncedAt: string;
  }> {
    return request(`/api/accounts/${encodeURIComponent(id)}/sync`, {
      method: 'POST',
    });
  },

  // --- Messages & Offline Sync ---
  listMessages(params: {
    accountId?: string;
    folder?: string;
    since?: string;
    limit?: number;
  } = {}): Promise<{
    messages: MailMessage[];
    counts: FolderCounts;
    serverTime: string;
  }> {
    const qs = new URLSearchParams();
    if (params.accountId) qs.set('accountId', params.accountId);
    if (params.folder) qs.set('folder', params.folder);
    if (params.since) qs.set('since', params.since);
    if (params.limit) qs.set('limit', String(params.limit));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/api/messages${suffix}`);
  },

  patchMessage(
    id: string,
    patch: { isRead?: boolean; isStarred?: boolean; folder?: string }
  ): Promise<{ message: MailMessage }> {
    return request(`/api/messages/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteMessage(
    id: string,
    permanent = false
  ): Promise<{ ok: boolean; deleted?: boolean; message?: MailMessage }> {
    return request(`/api/messages/${encodeURIComponent(id)}${permanent ? '?permanent=true' : ''}`, {
      method: 'DELETE',
    });
  },

  saveDraft(payload: Record<string, unknown>): Promise<{ message: MailMessage }> {
    return request('/api/messages/draft', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  sendMessage(payload: Record<string, unknown>): Promise<{ message: MailMessage }> {
    return request('/api/messages/send', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  syncBatch(mutations: SyncMutation[]): Promise<SyncBatchResponse> {
    return request('/api/sync/batch', {
      method: 'POST',
      body: JSON.stringify({ mutations }),
    });
  },
};
