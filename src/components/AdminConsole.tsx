import {
  Building2,
  CheckCircle2,
  Download,
  KeyRound,
  Laptop,
  Mail,
  Menu,
  Plus,
  RefreshCw,
  ScrollText,
  Server,
  Shield,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ALL_MAILBOX_PERMISSIONS,
  PERMISSION_TEMPLATES,
  type AccountConnectionTestResult,
  type AuditLogEntry,
  type MailAccountPublic,
  type MailboxAssignment,
  type MailboxPermission,
  type Organization,
  type UserPublic,
  type UserRole,
  type UserSessionPublic,
  type UserStatus,
} from '../../shared/types';
import { api } from '../lib/api';
import { formatFullDate } from '../lib/formatters';

export type AdminTabKey =
  | 'overview'
  | 'mailboxes'
  | 'team'
  | 'permissions'
  | 'sessions'
  | 'audit';

interface AdminConsoleProps {
  user: UserPublic;
  organization: Organization;
  accounts: MailAccountPublic[];
  isOffline: boolean;
  isSyncing: boolean;
  initialTab?: AdminTabKey;
  onOpenMobileMenu: () => void;
  onOrganizationUpdated: (org: Organization) => void;
  onAccountSaved: (account: MailAccountPublic) => Promise<void>;
  onAccountDeleted: (id: string) => Promise<void>;
  onSyncSingleAccount: (id: string) => Promise<void>;
  onShowToast: (msg: string) => void;
}

const PROVIDER_PRESETS = [
  {
    name: 'Fastmail',
    imapHost: 'imap.fastmail.com',
    imapPort: 993,
    imapSecure: true,
    smtpHost: 'smtp.fastmail.com',
    smtpPort: 465,
    smtpSecure: true,
  },
  {
    name: 'Google Workspace',
    imapHost: 'imap.gmail.com',
    imapPort: 993,
    imapSecure: true,
    smtpHost: 'smtp.gmail.com',
    smtpPort: 465,
    smtpSecure: true,
  },
  {
    name: 'Microsoft 365',
    imapHost: 'outlook.office365.com',
    imapPort: 993,
    imapSecure: true,
    smtpHost: 'smtp.office365.com',
    smtpPort: 587,
    smtpSecure: false,
  },
  {
    name: 'Zoho Mail',
    imapHost: 'imap.zoho.com',
    imapPort: 993,
    imapSecure: true,
    smtpHost: 'smtp.zoho.com',
    smtpPort: 465,
    smtpSecure: true,
  },
  {
    name: 'Docker Mailpit (SMTP)',
    imapHost: '',
    imapPort: 993,
    imapSecure: true,
    smtpHost: 'mailpit',
    smtpPort: 1025,
    smtpSecure: false,
  },
];

const PERMISSION_LABELS: Record<MailboxPermission, string> = {
  read: 'Read',
  send: 'Send',
  reply: 'Reply',
  forward: 'Forward',
  draft: 'Draft',
  delete: 'Delete',
  move: 'Move / Archive',
  manage_folders: 'Folders',
  manage_rules: 'Rules',
  manage_access: 'Manage Access',
};

interface AccountFormState {
  id?: string;
  label: string;
  displayName: string;
  email: string;
  mode: 'imap_smtp' | 'local';
  status: 'active' | 'disconnected';
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  imapUser: string;
  imapPassword: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassword: string;
  allowSelfSignedTls: boolean;
}

const EMPTY_ACCOUNT_FORM: AccountFormState = {
  label: '',
  displayName: '',
  email: '',
  mode: 'imap_smtp',
  status: 'active',
  imapHost: '',
  imapPort: 993,
  imapSecure: true,
  imapUser: '',
  imapPassword: '',
  smtpHost: '',
  smtpPort: 465,
  smtpSecure: true,
  smtpUser: '',
  smtpPassword: '',
  allowSelfSignedTls: false,
};

export function AdminConsole({
  user,
  organization,
  accounts,
  isOffline,
  isSyncing,
  initialTab = 'overview',
  onOpenMobileMenu,
  onOrganizationUpdated,
  onAccountSaved,
  onAccountDeleted,
  onSyncSingleAccount,
  onShowToast,
}: AdminConsoleProps) {
  const isAdmin = user.role === 'owner' || user.role === 'admin';
  const [activeTab, setActiveTab] = useState<AdminTabKey>(
    isAdmin ? initialTab : initialTab === 'audit' ? 'audit' : 'overview'
  );

  // Governance datasets
  const [users, setUsers] = useState<UserPublic[]>([]);
  const [assignments, setAssignments] = useState<MailboxAssignment[]>([]);
  const [sessions, setSessions] = useState<UserSessionPublic[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // Organization form
  const [orgName, setOrgName] = useState(organization.name);
  const [orgDomain, setOrgDomain] = useState(organization.domain);
  const [orgPlan, setOrgPlan] = useState<Organization['plan']>(organization.plan);
  const [sessionExpiryHours, setSessionExpiryHours] = useState(organization.sessionExpiryHours);
  const [requireDeviceApproval, setRequireDeviceApproval] = useState(
    organization.requireDeviceApproval
  );
  const [ipRangesText, setIpRangesText] = useState(organization.allowedIpRanges.join(', '));
  const [savingOrg, setSavingOrg] = useState(false);

  // Shared Mailbox editor
  const [editingMailbox, setEditingMailbox] = useState<AccountFormState | null>(null);
  const [testingConn, setTestingConn] = useState(false);
  const [testResult, setTestResult] = useState<AccountConnectionTestResult | null>(null);
  const [savingMailbox, setSavingMailbox] = useState(false);
  const [mailboxError, setMailboxError] = useState<string | null>(null);

  // Add Employee form
  const [addingUser, setAddingUser] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('employee');
  const [savingUser, setSavingUser] = useState(false);
  const [userError, setUserError] = useState<string | null>(null);
  const [confirmOffboardId, setConfirmOffboardId] = useState<string | null>(null);

  // Permissions editor
  const [selectedMailboxId, setSelectedMailboxId] = useState<string>(accounts[0]?.id || '');
  const [savingAssignmentKey, setSavingAssignmentKey] = useState<string | null>(null);

  // Audit filters
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditResultFilter, setAuditResultFilter] = useState('');
  const [auditMailboxFilter, setAuditMailboxFilter] = useState('');

  useEffect(() => {
    setOrgName(organization.name);
    setOrgDomain(organization.domain);
    setOrgPlan(organization.plan);
    setSessionExpiryHours(organization.sessionExpiryHours);
    setRequireDeviceApproval(organization.requireDeviceApproval);
    setIpRangesText(organization.allowedIpRanges.join(', '));
  }, [organization]);

  useEffect(() => {
    if (!selectedMailboxId && accounts[0]?.id) {
      setSelectedMailboxId(accounts[0].id);
    }
  }, [accounts, selectedMailboxId]);

  const loadGovernanceData = useCallback(async () => {
    if (isOffline) return;
    setLoadingData(true);
    try {
      const promises: Promise<void>[] = [
        api
          .listUsers()
          .then((r) => setUsers(r.users))
          .catch(() => {}),
        api
          .listAssignments()
          .then((r) => setAssignments(r.assignments))
          .catch(() => {}),
        api
          .listAuditLogs({
            action: auditActionFilter || undefined,
            result: auditResultFilter || undefined,
            mailboxId: auditMailboxFilter || undefined,
            limit: 200,
          })
          .then((r) => setAuditLogs(r.logs))
          .catch(() => {}),
      ];
      if (isAdmin) {
        promises.push(
          api
            .listSessions()
            .then((r) => setSessions(r.sessions))
            .catch(() => {})
        );
      }
      await Promise.all(promises);
    } finally {
      setLoadingData(false);
    }
  }, [auditActionFilter, auditMailboxFilter, auditResultFilter, isAdmin, isOffline]);

  useEffect(() => {
    void loadGovernanceData();
  }, [loadGovernanceData]);

  const tabs: Array<{ key: AdminTabKey; label: string; icon: typeof Building2; adminOnly?: boolean }> =
    [
      { key: 'overview', label: 'Overview & Policy', icon: Building2 },
      { key: 'mailboxes', label: 'Shared Mailboxes', icon: Mail, adminOnly: true },
      { key: 'team', label: 'Team & Offboarding', icon: Users, adminOnly: true },
      { key: 'permissions', label: 'Access & Permissions', icon: KeyRound, adminOnly: true },
      { key: 'sessions', label: 'Devices & Sessions', icon: Laptop, adminOnly: true },
      { key: 'audit', label: 'Activity Audit Logs', icon: ScrollText },
    ];

  const visibleTabs = tabs.filter((t) => !t.adminOnly || isAdmin);

  // --- Handlers: Organization ---
  async function handleSaveOrganization(e: React.FormEvent) {
    e.preventDefault();
    setSavingOrg(true);
    try {
      const allowedIpRanges = ipRangesText
        .split(/[\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.updateOrganization({
        name: orgName.trim(),
        domain: orgDomain.trim(),
        plan: orgPlan,
        sessionExpiryHours: Number(sessionExpiryHours) || 24,
        requireDeviceApproval,
        allowedIpRanges,
      });
      onOrganizationUpdated(res.organization);
      onShowToast('Organization policy saved');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to update organization');
    } finally {
      setSavingOrg(false);
    }
  }

  // --- Handlers: Shared Mailboxes ---
  function startEditMailbox(acc: MailAccountPublic) {
    setEditingMailbox({
      id: acc.id,
      label: acc.label,
      displayName: acc.displayName,
      email: acc.email,
      mode: acc.mode,
      status: acc.status || 'active',
      imapHost: acc.imapHost,
      imapPort: acc.imapPort,
      imapSecure: acc.imapSecure,
      imapUser: acc.imapUser,
      imapPassword: '',
      smtpHost: acc.smtpHost,
      smtpPort: acc.smtpPort,
      smtpSecure: acc.smtpSecure,
      smtpUser: acc.smtpUser,
      smtpPassword: '',
      allowSelfSignedTls: Boolean(acc.allowSelfSignedTls),
    });
    setTestResult(null);
    setMailboxError(null);
  }

  async function handleTestMailboxConnection() {
    if (!editingMailbox) return;
    setTestingConn(true);
    setTestResult(null);
    setMailboxError(null);
    try {
      const res = await api.testAccountDraft({
        accountId: editingMailbox.id,
        email: editingMailbox.email,
        imapHost: editingMailbox.imapHost,
        imapPort: editingMailbox.imapPort,
        imapSecure: editingMailbox.imapSecure,
        imapUser: editingMailbox.imapUser || editingMailbox.email,
        imapPassword: editingMailbox.imapPassword,
        smtpHost: editingMailbox.smtpHost,
        smtpPort: editingMailbox.smtpPort,
        smtpSecure: editingMailbox.smtpSecure,
        smtpUser: editingMailbox.smtpUser || editingMailbox.imapUser || editingMailbox.email,
        smtpPassword: editingMailbox.smtpPassword || editingMailbox.imapPassword,
        allowSelfSignedTls: editingMailbox.allowSelfSignedTls,
      });
      setTestResult(res);
    } catch (err) {
      setMailboxError(err instanceof Error ? err.message : 'Connection test failed.');
    } finally {
      setTestingConn(false);
    }
  }

  async function handleSaveMailbox(e: React.FormEvent) {
    e.preventDefault();
    if (!editingMailbox) return;
    setSavingMailbox(true);
    setMailboxError(null);
    try {
      const resolvedMode =
        editingMailbox.imapHost.trim() || editingMailbox.smtpHost.trim()
          ? 'imap_smtp'
          : editingMailbox.mode;
      const payload = {
        label: editingMailbox.label || editingMailbox.email,
        displayName: editingMailbox.displayName || editingMailbox.label || editingMailbox.email,
        email: editingMailbox.email,
        mode: resolvedMode,
        status: editingMailbox.status,
        imapHost: editingMailbox.imapHost.trim(),
        imapPort: Number(editingMailbox.imapPort) || 993,
        imapSecure: editingMailbox.imapSecure,
        imapUser: editingMailbox.imapUser.trim() || editingMailbox.email.trim(),
        imapPassword: editingMailbox.imapPassword || undefined,
        smtpHost: editingMailbox.smtpHost.trim(),
        smtpPort: Number(editingMailbox.smtpPort) || 465,
        smtpSecure: editingMailbox.smtpSecure,
        smtpUser:
          editingMailbox.smtpUser.trim() ||
          editingMailbox.imapUser.trim() ||
          editingMailbox.email.trim(),
        smtpPassword: editingMailbox.smtpPassword || editingMailbox.imapPassword || undefined,
        allowSelfSignedTls: editingMailbox.allowSelfSignedTls,
      };
      const res = editingMailbox.id
        ? await api.updateAccount(editingMailbox.id, payload)
        : await api.createAccount(payload);
      if (!res?.account?.id) {
        throw new Error('Server did not return a valid mailbox record.');
      }
      await onAccountSaved(res.account);
      setEditingMailbox(null);
      void loadGovernanceData();
    } catch (err) {
      setMailboxError(err instanceof Error ? err.message : 'Could not save mailbox.');
    } finally {
      setSavingMailbox(false);
    }
  }

  async function handleToggleMailboxStatus(acc: MailAccountPublic) {
    try {
      const nextStatus = acc.status === 'disconnected' ? 'active' : 'disconnected';
      const res = await api.updateAccount(acc.id, { status: nextStatus });
      await onAccountSaved(res.account);
      onShowToast(
        nextStatus === 'disconnected'
          ? `Disconnected ${acc.email} for employees`
          : `Reactivated ${acc.email}`
      );
      void loadGovernanceData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to update mailbox status');
    }
  }

  async function handleDeleteMailbox(acc: MailAccountPublic) {
    try {
      await api.deleteAccount(acc.id);
      await onAccountDeleted(acc.id);
      void loadGovernanceData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to remove mailbox');
    }
  }

  // --- Handlers: Team & Offboarding ---
  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setUserError(null);
    setSavingUser(true);
    try {
      const res = await api.createUser({
        name: newUserName.trim(),
        email: newUserEmail.trim(),
        password: newUserPassword,
        role: newUserRole,
      });
      setUsers((prev) => [...prev, res.user]);
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserRole('employee');
      setAddingUser(false);
      onShowToast(`Added ${res.user.name} (${res.user.role})`);
      void loadGovernanceData();
    } catch (err) {
      setUserError(err instanceof Error ? err.message : 'Failed to add employee.');
    } finally {
      setSavingUser(false);
    }
  }

  async function handleUpdateUserRoleOrStatus(
    target: UserPublic,
    patch: { role?: UserRole; status?: UserStatus }
  ) {
    try {
      const res = await api.updateUser(target.id, patch);
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
      onShowToast(`Updated ${target.name}`);
      void loadGovernanceData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to update employee');
    }
  }

  async function handleOffboardUser(target: UserPublic) {
    try {
      const res = await api.offboardUser(target.id);
      setUsers((prev) => prev.map((u) => (u.id === target.id ? res.user : u)));
      setConfirmOffboardId(null);
      onShowToast(
        `Offboarded ${target.name}: revoked ${res.revokedSessions} session(s) and disabled mailbox access`
      );
      void loadGovernanceData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Offboarding failed');
    }
  }

  // --- Handlers: Granular Mailbox Permissions ---
  const assignmentByUserForSelectedMailbox = useMemo(() => {
    const map = new Map<string, MailboxAssignment>();
    for (const a of assignments) {
      if (a.mailboxId === selectedMailboxId) {
        map.set(a.userId, a);
      }
    }
    return map;
  }, [assignments, selectedMailboxId]);

  async function handleUpsertAssignment(
    mailboxId: string,
    targetUserId: string,
    permissions: MailboxPermission[],
    active: boolean
  ) {
    const key = `${mailboxId}:${targetUserId}`;
    setSavingAssignmentKey(key);
    try {
      const res = await api.upsertAssignment({
        mailboxId,
        userId: targetUserId,
        permissions,
        active,
      });
      setAssignments((prev) => {
        const exists = prev.some(
          (a) => a.mailboxId === mailboxId && a.userId === targetUserId
        );
        return exists
          ? prev.map((a) =>
              a.mailboxId === mailboxId && a.userId === targetUserId ? res.assignment : a
            )
          : [...prev, res.assignment];
      });
      onShowToast(active ? 'Mailbox permissions updated' : 'Mailbox access revoked');
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to update permissions');
    } finally {
      setSavingAssignmentKey(null);
    }
  }

  // --- Handlers: Sessions ---
  async function handleApproveSession(id: string) {
    try {
      await api.approveSession(id);
      onShowToast('Device session approved');
      void loadGovernanceData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to approve session');
    }
  }

  async function handleRevokeSession(id: string) {
    try {
      await api.revokeSession(id);
      onShowToast('Session revoked immediately');
      void loadGovernanceData();
    } catch (err) {
      onShowToast(err instanceof Error ? err.message : 'Failed to revoke session');
    }
  }

  // --- Handlers: CSV Export for Audit Logs ---
  function handleExportAuditCsv() {
    const header = [
      'Timestamp',
      'Actor Name',
      'Actor Email',
      'Action',
      'Mailbox',
      'Source',
      'Result',
      'IP Address',
      'Details',
    ];
    const escapeCsv = (val: string) => `"${String(val || '').replace(/"/g, '""')}"`;
    const rows = auditLogs.map((l) => [
      l.timestamp,
      l.actorName,
      l.actorEmail,
      l.action,
      l.mailboxEmail || '',
      l.source,
      l.result,
      l.ipAddress,
      l.details || '',
    ]);
    const csv = [header, ...rows].map((row) => row.map(escapeCsv).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `patralaya-audit-${organization.slug}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const activeUsersCount = users.filter((u) => u.status === 'active').length;
  const activeSessionsCount = sessions.filter(
    (s) => !s.revokedAt && new Date(s.expiresAt).getTime() > Date.now()
  ).length;
  const deniedAuditCount = auditLogs.filter((l) => l.result === 'denied').length;

  return (
    <main className="flex-1 flex flex-col min-w-0 h-full bg-white dark:bg-[#0D0F12] overflow-hidden">
      {/* Header Bar */}
      <header className="h-14 px-4 lg:px-6 border-b border-[#E6E8EC] dark:border-[#22262F] flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden p-1.5 -ml-1.5 rounded-md text-[#5A6170] hover:text-[#111318] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2]"
          >
            <Menu className="w-5 h-5" />
          </button>
          <Shield className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0" />
          <h1 className="text-[15px] font-semibold text-[#111318] dark:text-[#ECEEF2] truncate">
            Admin Console
          </h1>
          <span className="hidden sm:inline text-xs text-[#8B92A2]">·</span>
          <span className="hidden sm:inline text-xs text-[#6B7280] dark:text-[#8E96A4] truncate">
            {organization.name}
          </span>
        </div>

        <button
          type="button"
          onClick={() => void loadGovernanceData()}
          disabled={loadingData || isOffline}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[#E6E8EC] dark:border-[#2A2F3A] text-[#373D49] dark:text-[#D1D6E0] hover:bg-[#F5F6F8] dark:hover:bg-[#1B1F27] disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingData ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </header>

      {/* Secondary Tab Strip */}
      <div className="px-4 lg:px-6 border-b border-[#E6E8EC] dark:border-[#22262F] flex items-center gap-1 overflow-x-auto shrink-0 bg-[#FAFBFD] dark:bg-[#101318]">
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.key;
          return (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setActiveTab(t.key);
                setEditingMailbox(null);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-3 text-xs font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'border-[#1D4ED8] dark:border-[#60A5FA] text-[#111318] dark:text-[#ECEEF2]'
                  : 'border-transparent text-[#5A6170] dark:text-[#8E96A4] hover:text-[#111318] dark:hover:text-[#ECEEF2]'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 overflow-y-auto px-5 lg:px-8 py-6">
        <div className="max-w-5xl space-y-8">
          {/* 1. OVERVIEW & ORGANIZATION POLICY */}
          {activeTab === 'overview' && (
            <div className="space-y-8">
              {/* Key Counts Strip */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pb-6 border-b border-[#ECEEF2] dark:border-[#20242E]">
                <div>
                  <div className="text-xs text-[#6B7280] dark:text-[#8E96A4]">Shared Mailboxes</div>
                  <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#111318] dark:text-[#ECEEF2]">
                    {accounts.length}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#6B7280] dark:text-[#8E96A4]">Active Employees</div>
                  <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#111318] dark:text-[#ECEEF2]">
                    {activeUsersCount}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#6B7280] dark:text-[#8E96A4]">Active Sessions</div>
                  <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#111318] dark:text-[#ECEEF2]">
                    {isAdmin ? activeSessionsCount : '—'}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#6B7280] dark:text-[#8E96A4]">Denied Attempts</div>
                  <div className="mt-1 text-2xl font-semibold font-mono tabular-nums text-[#111318] dark:text-[#ECEEF2]">
                    {deniedAuditCount}
                  </div>
                </div>
              </div>

              {/* Organization Profile & Security Policy */}
              <form onSubmit={handleSaveOrganization} className="space-y-5 max-w-2xl">
                <div>
                  <h2 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]">
                    Organization Profile &amp; Access Policy
                  </h2>
                  <p className="text-xs text-[#6B7280] dark:text-[#8E96A4] mt-0.5">
                    Enforced across every employee session and mailbox API request in this tenant.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                      Organization Name
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] disabled:opacity-60 focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                      Company Domain
                    </label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={orgDomain}
                      onChange={(e) => setOrgDomain(e.target.value)}
                      placeholder="company.com"
                      className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] disabled:opacity-60 focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                      Plan Tier
                    </label>
                    <select
                      disabled={user.role !== 'owner'}
                      value={orgPlan}
                      onChange={(e) => setOrgPlan(e.target.value as Organization['plan'])}
                      className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] disabled:opacity-60 focus:outline-none focus:border-[#1D4ED8]"
                    >
                      <option value="starter">Starter (up to 5 users · 3 mailboxes)</option>
                      <option value="growth">Growth (up to 25 users · 15 mailboxes)</option>
                      <option value="business">Business (unlimited users · 50 mailboxes)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                      Session Expiry (Hours)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      disabled={!isAdmin}
                      value={sessionExpiryHours}
                      onChange={(e) => setSessionExpiryHours(Number(e.target.value) || 24)}
                      className="w-full px-3 py-2 rounded-md text-xs font-mono tabular-nums bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] disabled:opacity-60 focus:outline-none focus:border-[#1D4ED8]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                    IP Access Allowlist (Optional, comma-separated IPs or prefixes like 203.0.113.*)
                  </label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={ipRangesText}
                    onChange={(e) => setIpRangesText(e.target.value)}
                    placeholder="Leave blank to allow any IP address"
                    className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] disabled:opacity-60 focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>

                <label className="inline-flex items-start gap-2.5 text-xs text-[#5A6170] dark:text-[#9DA4B2] cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isAdmin}
                    className="mt-0.5"
                    checked={requireDeviceApproval}
                    onChange={(e) => setRequireDeviceApproval(e.target.checked)}
                  />
                  <span>
                    <span className="font-medium text-[#111318] dark:text-[#ECEEF2]">
                      Require administrator approval for new employee devices
                    </span>{' '}
                    — Non-admin logins from new browsers stay pending until approved in Devices &amp; Sessions.
                  </span>
                </label>

                {isAdmin && (
                  <div className="pt-2">
                    <button
                      type="submit"
                      disabled={savingOrg || isOffline}
                      className="px-4 py-2 rounded-lg text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 cursor-pointer"
                    >
                      {savingOrg ? 'Saving Policy...' : 'Save Organization Policy'}
                    </button>
                  </div>
                )}
              </form>
            </div>
          )}

          {/* 2. SHARED MAILBOXES & CREDENTIAL VAULT */}
          {activeTab === 'mailboxes' && isAdmin && (
            <div>
              {!editingMailbox ? (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <h2 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]">
                        Shared Organizational Mailboxes
                      </h2>
                      <p className="text-xs text-[#6B7280] dark:text-[#8E96A4] mt-0.5">
                        Credentials are encrypted with AES-256-GCM on the server and never sent to employees.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => {
                        setEditingMailbox({ ...EMPTY_ACCOUNT_FORM });
                        setTestResult(null);
                        setMailboxError(null);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Connect Mailbox</span>
                    </button>
                  </div>

                  <div className="divide-y divide-[#ECEEF2] dark:divide-[#20242E] border-y border-[#ECEEF2] dark:border-[#20242E]">
                    {accounts.map((acc) => {
                      const assignedCount = assignments.filter(
                        (a) => a.mailboxId === acc.id && a.active
                      ).length;
                      return (
                        <div
                          key={acc.id}
                          className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-[#111318] dark:text-[#ECEEF2]">
                                {acc.label}
                              </span>
                              <span className="text-xs text-[#8B92A2]">·</span>
                              <span
                                className={`text-xs font-medium ${
                                  acc.status === 'disconnected'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-emerald-700 dark:text-emerald-400'
                                }`}
                              >
                                {acc.status === 'disconnected' ? 'Disconnected' : 'Connected'}
                              </span>
                            </div>
                            <div className="text-xs text-[#6B7280] dark:text-[#8E96A4] flex flex-wrap items-center gap-x-2 mt-0.5">
                              <span className="font-mono">{acc.email}</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {acc.mode === 'imap_smtp'
                                  ? `IMAP ${acc.imapHost || '—'}:${acc.imapPort} / SMTP ${acc.smtpHost || '—'}:${acc.smtpPort}`
                                  : 'Local sandbox mailbox'}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {assignedCount} assigned {assignedCount === 1 ? 'employee' : 'employees'}
                              </span>
                            </div>
                            {acc.lastSyncedAt && (
                              <div className="text-[11px] font-mono tabular-nums text-[#8B92A2] mt-1">
                                Last synced {formatFullDate(acc.lastSyncedAt)}
                              </div>
                            )}
                            {acc.lastSyncError && (
                              <div className="text-xs text-red-600 dark:text-red-400 mt-1">
                                Sync error: {acc.lastSyncError}
                              </div>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            {acc.mode === 'imap_smtp' && acc.status !== 'disconnected' && (
                              <button
                                type="button"
                                disabled={isOffline || isSyncing}
                                onClick={() => void onSyncSingleAccount(acc.id)}
                                className="px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#E6E8EC] dark:border-[#2A2F3A] text-[#373D49] dark:text-[#D1D6E0] hover:bg-[#F5F6F8] dark:hover:bg-[#1B1F27] disabled:opacity-45 cursor-pointer"
                              >
                                Sync
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isOffline}
                              onClick={() => {
                                setSelectedMailboxId(acc.id);
                                setActiveTab('permissions');
                              }}
                              className="px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#E6E8EC] dark:border-[#2A2F3A] text-[#373D49] dark:text-[#D1D6E0] hover:bg-[#F5F6F8] dark:hover:bg-[#1B1F27] disabled:opacity-45 cursor-pointer"
                            >
                              Permissions
                            </button>
                            <button
                              type="button"
                              disabled={isOffline}
                              onClick={() => startEditMailbox(acc)}
                              className="px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#E6E8EC] dark:border-[#2A2F3A] text-[#373D49] dark:text-[#D1D6E0] hover:bg-[#F5F6F8] dark:hover:bg-[#1B1F27] disabled:opacity-45 cursor-pointer"
                            >
                              Configure
                            </button>
                            <button
                              type="button"
                              disabled={isOffline}
                              onClick={() => void handleToggleMailboxStatus(acc)}
                              className="px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#E6E8EC] dark:border-[#2A2F3A] text-[#5A6170] dark:text-[#9DA4B2] hover:text-[#111318] dark:hover:text-[#ECEEF2] disabled:opacity-45 cursor-pointer"
                            >
                              {acc.status === 'disconnected' ? 'Reconnect' : 'Disconnect'}
                            </button>
                            <button
                              type="button"
                              disabled={isOffline}
                              onClick={() => void handleDeleteMailbox(acc)}
                              aria-label={`Remove ${acc.label}`}
                              className="p-1.5 rounded-md text-[#6B7280] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-45 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSaveMailbox} className="space-y-5 max-w-3xl">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]">
                      {editingMailbox.id ? 'Configure Shared Mailbox' : 'Connect Shared Mailbox (IMAP / SMTP)'}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setEditingMailbox(null)}
                      className="text-xs font-medium text-[#5A6170] hover:text-[#111318] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] cursor-pointer"
                    >
                      Back to list
                    </button>
                  </div>

                  {/* Provider Quick Presets */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-[#6B7280] dark:text-[#8E96A4]">
                      Provider presets
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {PROVIDER_PRESETS.map((preset) => (
                        <button
                          key={preset.name}
                          type="button"
                          onClick={() =>
                            setEditingMailbox((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    mode: 'imap_smtp',
                                    imapHost: preset.imapHost,
                                    imapPort: preset.imapPort,
                                    imapSecure: preset.imapSecure,
                                    smtpHost: preset.smtpHost,
                                    smtpPort: preset.smtpPort,
                                    smtpSecure: preset.smtpSecure,
                                  }
                                : prev
                            )
                          }
                          className="px-2.5 py-1.5 rounded-md text-xs font-medium border border-[#E6E8EC] dark:border-[#2A2F3A] text-[#373D49] dark:text-[#D1D6E0] hover:bg-[#F5F6F8] dark:hover:bg-[#1B1F27] transition-colors cursor-pointer"
                        >
                          {preset.name}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Identity */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                        Mailbox Label
                      </label>
                      <input
                        type="text"
                        required
                        value={editingMailbox.label}
                        onChange={(e) =>
                          setEditingMailbox({ ...editingMailbox, label: e.target.value })
                        }
                        placeholder="Sales Team"
                        className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                        Sender Display Name
                      </label>
                      <input
                        type="text"
                        value={editingMailbox.displayName}
                        onChange={(e) =>
                          setEditingMailbox({ ...editingMailbox, displayName: e.target.value })
                        }
                        placeholder="Acme Sales"
                        className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                        Shared Email Address
                      </label>
                      <input
                        type="email"
                        required
                        value={editingMailbox.email}
                        onChange={(e) =>
                          setEditingMailbox({ ...editingMailbox, email: e.target.value })
                        }
                        placeholder="sales@company.com"
                        className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                  </div>

                  {/* IMAP + SMTP side-by-side */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-3 border-t border-[#ECEEF2] dark:border-[#20242E]">
                    <div className="space-y-3">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111318] dark:text-[#ECEEF2]">
                        <Server className="w-3.5 h-3.5 text-[#5A6170]" />
                        <span>Incoming Mail (IMAP)</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-2">
                          <label className="block text-[11px] text-[#6B7280] dark:text-[#8E96A4] mb-1">
                            IMAP Host
                          </label>
                          <input
                            type="text"
                            value={editingMailbox.imapHost}
                            onChange={(e) =>
                              setEditingMailbox({ ...editingMailbox, imapHost: e.target.value })
                            }
                            placeholder="imap.company.com"
                            className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#6B7280] dark:text-[#8E96A4] mb-1">
                            Port
                          </label>
                          <input
                            type="number"
                            value={editingMailbox.imapPort}
                            onChange={(e) => {
                              const port = Number(e.target.value) || 993;
                              setEditingMailbox({
                                ...editingMailbox,
                                imapPort: port,
                                imapSecure:
                                  port === 993 ? true : port === 143 ? false : editingMailbox.imapSecure,
                              });
                            }}
                            className="w-full px-3 py-2 rounded-md text-xs font-mono tabular-nums bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#6B7280] dark:text-[#8E96A4] mb-1">
                          Username (defaults to email)
                        </label>
                        <input
                          type="text"
                          value={editingMailbox.imapUser}
                          onChange={(e) =>
                            setEditingMailbox({ ...editingMailbox, imapUser: e.target.value })
                          }
                          placeholder={editingMailbox.email || 'sales@company.com'}
                          className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#6B7280] dark:text-[#8E96A4] mb-1">
                          Mailbox Password / App Password
                        </label>
                        <input
                          type="password"
                          value={editingMailbox.imapPassword}
                          onChange={(e) =>
                            setEditingMailbox({ ...editingMailbox, imapPassword: e.target.value })
                          }
                          placeholder={
                            editingMailbox.id ? 'Leave blank to keep vaulted password' : '••••••••••••'
                          }
                          className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs text-[#5A6170] dark:text-[#9DA4B2] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editingMailbox.imapSecure}
                          onChange={(e) =>
                            setEditingMailbox({ ...editingMailbox, imapSecure: e.target.checked })
                          }
                        />
                        <span>Use implicit TLS (uncheck for STARTTLS)</span>
                      </label>
                    </div>

                    <div className="space-y-3">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#111318] dark:text-[#ECEEF2]">
                        <Server className="w-3.5 h-3.5 text-[#5A6170]" />
                        <span>Outgoing Mail (SMTP)</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-2">
                          <label className="block text-[11px] text-[#6B7280] dark:text-[#8E96A4] mb-1">
                            SMTP Host
                          </label>
                          <input
                            type="text"
                            value={editingMailbox.smtpHost}
                            onChange={(e) =>
                              setEditingMailbox({ ...editingMailbox, smtpHost: e.target.value })
                            }
                            placeholder="smtp.company.com"
                            className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#6B7280] dark:text-[#8E96A4] mb-1">
                            Port
                          </label>
                          <input
                            type="number"
                            value={editingMailbox.smtpPort}
                            onChange={(e) => {
                              const port = Number(e.target.value) || 465;
                              setEditingMailbox({
                                ...editingMailbox,
                                smtpPort: port,
                                smtpSecure:
                                  port === 465
                                    ? true
                                    : port === 587 || port === 25 || port === 1025 || port === 2525
                                    ? false
                                    : editingMailbox.smtpSecure,
                              });
                            }}
                            className="w-full px-3 py-2 rounded-md text-xs font-mono tabular-nums bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#6B7280] dark:text-[#8E96A4] mb-1">
                          SMTP Username (optional)
                        </label>
                        <input
                          type="text"
                          value={editingMailbox.smtpUser}
                          onChange={(e) =>
                            setEditingMailbox({ ...editingMailbox, smtpUser: e.target.value })
                          }
                          placeholder="Defaults to IMAP username"
                          className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#6B7280] dark:text-[#8E96A4] mb-1">
                          SMTP Password (optional)
                        </label>
                        <input
                          type="password"
                          value={editingMailbox.smtpPassword}
                          onChange={(e) =>
                            setEditingMailbox({ ...editingMailbox, smtpPassword: e.target.value })
                          }
                          placeholder="Defaults to IMAP password"
                          className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs text-[#5A6170] dark:text-[#9DA4B2] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={editingMailbox.smtpSecure}
                          onChange={(e) =>
                            setEditingMailbox({ ...editingMailbox, smtpSecure: e.target.checked })
                          }
                        />
                        <span>Use implicit TLS (port 465; uncheck for STARTTLS 587)</span>
                      </label>
                    </div>
                  </div>

                  {/* Self-signed TLS trust */}
                  <div className="pt-3 border-t border-[#ECEEF2] dark:border-[#20242E]">
                    <label className="inline-flex items-start gap-2.5 text-xs text-[#5A6170] dark:text-[#9DA4B2] cursor-pointer">
                      <input
                        type="checkbox"
                        className="mt-0.5"
                        checked={editingMailbox.allowSelfSignedTls}
                        onChange={(e) =>
                          setEditingMailbox({
                            ...editingMailbox,
                            allowSelfSignedTls: e.target.checked,
                          })
                        }
                      />
                      <span>
                        <span className="font-medium text-[#111318] dark:text-[#ECEEF2]">
                          Allow self-signed / custom TLS certificate
                        </span>{' '}
                        — Enable only for self-hosted servers (Stalwart, Postfix, Dovecot) using self-signed certificates.
                      </span>
                    </label>
                  </div>

                  {testResult && (
                    <div className="p-3.5 rounded-lg bg-[#F7F8FA] dark:bg-[#15181F] border border-[#E6E8EC] dark:border-[#262B35] space-y-2 text-xs">
                      <div className="flex items-start gap-2">
                        {testResult.imap.ok ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <span className="font-semibold text-[#111318] dark:text-[#ECEEF2]">
                            IMAP:{' '}
                          </span>
                          <span className="text-[#5A6170] dark:text-[#9DA4B2]">
                            {testResult.imap.message}
                            {testResult.imap.latencyMs ? ` (${testResult.imap.latencyMs}ms)` : ''}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-start gap-2">
                        {testResult.smtp.ok ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                        )}
                        <div>
                          <span className="font-semibold text-[#111318] dark:text-[#ECEEF2]">
                            SMTP:{' '}
                          </span>
                          <span className="text-[#5A6170] dark:text-[#9DA4B2]">
                            {testResult.smtp.message}
                            {testResult.smtp.latencyMs ? ` (${testResult.smtp.latencyMs}ms)` : ''}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}

                  {mailboxError && (
                    <p className="text-xs text-red-600 dark:text-red-400">{mailboxError}</p>
                  )}

                  <div className="flex items-center justify-between pt-2">
                    <button
                      type="button"
                      onClick={() => void handleTestMailboxConnection()}
                      disabled={testingConn || isOffline}
                      className="px-3.5 py-2 rounded-lg text-xs font-medium border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] hover:bg-[#F5F6F8] dark:hover:bg-[#1B1F27] disabled:opacity-45 cursor-pointer"
                    >
                      {testingConn ? 'Testing sockets...' : 'Test Connection'}
                    </button>
                    <button
                      type="submit"
                      disabled={savingMailbox || isOffline}
                      className="px-4 py-2 rounded-lg text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 cursor-pointer"
                    >
                      {savingMailbox ? 'Saving...' : 'Save Shared Mailbox'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* 3. TEAM MANAGEMENT & INSTANT EMPLOYEE OFFBOARDING */}
          {activeTab === 'team' && isAdmin && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]">
                    Employees &amp; One-Click Offboarding
                  </h2>
                  <p className="text-xs text-[#6B7280] dark:text-[#8E96A4] mt-0.5">
                    Every employee signs in with their own credentials. Offboarding revokes all active sessions and mailbox access immediately without changing shared mailbox passwords.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isOffline}
                  onClick={() => {
                    setAddingUser((v) => !v);
                    setUserError(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{addingUser ? 'Cancel' : 'Add Employee'}</span>
                </button>
              </div>

              {addingUser && (
                <form
                  onSubmit={handleCreateUser}
                  className="p-4 rounded-lg bg-[#F8F9FA] dark:bg-[#13161C] border border-[#E6E8EC] dark:border-[#242934] space-y-3"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        required
                        minLength={2}
                        value={newUserName}
                        onChange={(e) => setNewUserName(e.target.value)}
                        placeholder="Rohan Verma"
                        className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                        Employee Email
                      </label>
                      <input
                        type="email"
                        required
                        value={newUserEmail}
                        onChange={(e) => setNewUserEmail(e.target.value)}
                        placeholder="rohan@company.com"
                        className="w-full px-3 py-2 rounded-md text-xs font-mono bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                        Initial Password
                      </label>
                      <input
                        type="password"
                        required
                        minLength={8}
                        value={newUserPassword}
                        onChange={(e) => setNewUserPassword(e.target.value)}
                        placeholder="Min 8 characters"
                        className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1">
                        Role
                      </label>
                      <select
                        value={newUserRole}
                        onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                        className="w-full px-3 py-2 rounded-md text-xs bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      >
                        <option value="employee">Employee</option>
                        <option value="supervisor">Supervisor (Audit Read-Only)</option>
                        <option value="admin">Administrator</option>
                        {user.role === 'owner' && <option value="owner">Owner</option>}
                      </select>
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    {userError ? (
                      <p className="text-xs text-red-600 dark:text-red-400">{userError}</p>
                    ) : (
                      <span className="text-[11px] text-[#6B7280] dark:text-[#8E96A4]">
                        After creating the employee, assign shared mailboxes in Access &amp; Permissions.
                      </span>
                    )}
                    <button
                      type="submit"
                      disabled={savingUser || isOffline}
                      className="px-3.5 py-1.5 rounded-md text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 cursor-pointer"
                    >
                      {savingUser ? 'Creating...' : 'Create Employee Account'}
                    </button>
                  </div>
                </form>
              )}

              {/* Team Directory Table */}
              <div className="overflow-x-auto border-y border-[#ECEEF2] dark:border-[#20242E]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#ECEEF2] dark:border-[#20242E] text-[11px] uppercase tracking-wider text-[#6B7280] dark:text-[#8E96A4]">
                      <th className="py-2.5 pr-4 font-medium">Employee</th>
                      <th className="py-2.5 px-3 font-medium">Role</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">MFA</th>
                      <th className="py-2.5 px-3 font-medium">Last Login</th>
                      <th className="py-2.5 pl-3 text-right font-medium">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF2] dark:divide-[#1D212A]">
                    {users.map((u) => {
                      const isSelf = u.id === user.id;
                      const lockedByOwner = u.role === 'owner' && user.role !== 'owner';
                      return (
                        <tr key={u.id} className="hover:bg-[#FAFBFD] dark:hover:bg-[#12151B]">
                          <td className="py-3 pr-4">
                            <div className="font-medium text-[#111318] dark:text-[#ECEEF2]">
                              {u.name}
                              {isSelf && (
                                <span className="ml-1.5 text-[11px] text-[#1D4ED8] dark:text-[#60A5FA]">
                                  (You)
                                </span>
                              )}
                            </div>
                            <div className="font-mono text-[11px] text-[#6B7280] dark:text-[#8E96A4]">
                              {u.email}
                            </div>
                          </td>
                          <td className="py-3 px-3">
                            <select
                              disabled={isSelf || lockedByOwner || isOffline}
                              value={u.role}
                              onChange={(e) =>
                                void handleUpdateUserRoleOrStatus(u, {
                                  role: e.target.value as UserRole,
                                })
                              }
                              className="px-2 py-1 rounded border border-[#E6E8EC] dark:border-[#2A2F3A] bg-white dark:bg-[#0F1217] text-xs capitalize disabled:opacity-60"
                            >
                              <option value="employee">Employee</option>
                              <option value="supervisor">Supervisor</option>
                              <option value="admin">Admin</option>
                              {user.role === 'owner' && <option value="owner">Owner</option>}
                            </select>
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`font-medium capitalize ${
                                u.status === 'active'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : u.status === 'suspended'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              {u.status}
                            </span>
                          </td>
                          <td className="py-3 px-3 text-[#5A6170] dark:text-[#9DA4B2]">
                            {u.mfaEnabled ? 'Enabled' : 'Off'}
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] tabular-nums text-[#6B7280] dark:text-[#8E96A4] whitespace-nowrap">
                            {u.lastLoginAt ? formatFullDate(u.lastLoginAt) : 'Never'}
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap">
                            {!isSelf && !lockedByOwner && (
                              <div className="inline-flex items-center gap-2">
                                {u.status !== 'active' ? (
                                  <button
                                    type="button"
                                    disabled={isOffline}
                                    onClick={() =>
                                      void handleUpdateUserRoleOrStatus(u, { status: 'active' })
                                    }
                                    className="text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline cursor-pointer"
                                  >
                                    Reactivate
                                  </button>
                                ) : confirmOffboardId === u.id ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() => void handleOffboardUser(u)}
                                      className="px-2 py-1 rounded text-[11px] font-medium bg-red-600 text-white hover:bg-red-700 cursor-pointer"
                                    >
                                      Confirm Offboard
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmOffboardId(null)}
                                      className="px-2 py-1 rounded text-[11px] text-[#5A6170] hover:text-[#111318] dark:text-[#9DA4B2] cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      disabled={isOffline}
                                      onClick={() =>
                                        void handleUpdateUserRoleOrStatus(u, {
                                          status: 'suspended',
                                        })
                                      }
                                      className="text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] hover:text-[#111318] dark:hover:text-[#ECEEF2] cursor-pointer"
                                    >
                                      Suspend
                                    </button>
                                    <button
                                      type="button"
                                      disabled={isOffline}
                                      onClick={() => setConfirmOffboardId(u.id)}
                                      className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                                    >
                                      <UserMinus className="w-3.5 h-3.5" />
                                      <span>Offboard</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 4. GRANULAR MAILBOX ACCESS & PERMISSIONS */}
          {activeTab === 'permissions' && isAdmin && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h2 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]">
                    Mailbox Access &amp; Granular Permissions
                  </h2>
                  <p className="text-xs text-[#6B7280] dark:text-[#8E96A4] mt-0.5">
                    Permission updates take effect immediately on the employee’s next action without requiring re-login.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label
                    htmlFor="perm-mailbox-select"
                    className="text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] whitespace-nowrap"
                  >
                    Mailbox:
                  </label>
                  <select
                    id="perm-mailbox-select"
                    value={selectedMailboxId}
                    onChange={(e) => setSelectedMailboxId(e.target.value)}
                    className="px-3 py-1.5 rounded-md text-xs font-medium bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.label} ({acc.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {!selectedMailboxId ? (
                <p className="text-xs text-[#6B7280] dark:text-[#8E96A4]">
                  Connect a shared mailbox first to manage employee permissions.
                </p>
              ) : (
                <div className="divide-y divide-[#ECEEF2] dark:divide-[#20242E] border-y border-[#ECEEF2] dark:border-[#20242E]">
                  {users
                    .filter((u) => u.status !== 'deactivated')
                    .map((emp) => {
                      const empIsAdmin = emp.role === 'owner' || emp.role === 'admin';
                      const assignment = assignmentByUserForSelectedMailbox.get(emp.id);
                      const isAssigned = Boolean(assignment && assignment.active);
                      const currentPerms = isAssigned ? assignment!.permissions : [];
                      const busy = savingAssignmentKey === `${selectedMailboxId}:${emp.id}`;

                      return (
                        <div key={emp.id} className="py-4 space-y-3">
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                            <div>
                              <div className="text-sm font-medium text-[#111318] dark:text-[#ECEEF2]">
                                {emp.name}{' '}
                                <span className="text-xs font-normal text-[#6B7280] dark:text-[#8E96A4] capitalize">
                                  · {emp.role}
                                </span>
                              </div>
                              <div className="text-xs font-mono text-[#6B7280] dark:text-[#8E96A4]">
                                {emp.email}
                              </div>
                            </div>

                            {empIsAdmin ? (
                              <span className="text-xs text-[#6B7280] dark:text-[#8E96A4]">
                                Full administrative access (Owner / Admin)
                              </span>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                {Object.entries(PERMISSION_TEMPLATES).map(([tplKey, tpl]) => (
                                  <button
                                    key={tplKey}
                                    type="button"
                                    disabled={busy || isOffline}
                                    onClick={() =>
                                      void handleUpsertAssignment(
                                        selectedMailboxId,
                                        emp.id,
                                        tpl.permissions,
                                        true
                                      )
                                    }
                                    className="px-2.5 py-1 rounded text-[11px] font-medium border border-[#E6E8EC] dark:border-[#2A2F3A] text-[#373D49] dark:text-[#D1D6E0] hover:bg-[#F5F6F8] dark:hover:bg-[#1B1F27] disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    {tpl.label}
                                  </button>
                                ))}
                                {isAssigned && (
                                  <button
                                    type="button"
                                    disabled={busy || isOffline}
                                    onClick={() =>
                                      void handleUpsertAssignment(
                                        selectedMailboxId,
                                        emp.id,
                                        [],
                                        false
                                      )
                                    }
                                    className="px-2.5 py-1 rounded text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    Revoke Access
                                  </button>
                                )}
                              </div>
                            )}
                          </div>

                          {!empIsAdmin && (
                            <div className="flex flex-wrap gap-x-4 gap-y-2 pt-1">
                              {ALL_MAILBOX_PERMISSIONS.map((perm) => {
                                const checked = currentPerms.includes(perm);
                                return (
                                  <label
                                    key={perm}
                                    className="inline-flex items-center gap-1.5 text-xs text-[#373D49] dark:text-[#C5CBD6] cursor-pointer select-none"
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={busy || isOffline}
                                      checked={checked}
                                      onChange={(e) => {
                                        let next: MailboxPermission[];
                                        if (e.target.checked) {
                                          next = Array.from(new Set([...currentPerms, perm, 'read']));
                                        } else {
                                          if (perm === 'read') {
                                            void handleUpsertAssignment(
                                              selectedMailboxId,
                                              emp.id,
                                              [],
                                              false
                                            );
                                            return;
                                          }
                                          next = currentPerms.filter((p) => p !== perm);
                                        }
                                        void handleUpsertAssignment(
                                          selectedMailboxId,
                                          emp.id,
                                          next,
                                          next.length > 0
                                        );
                                      }}
                                    />
                                    <span>{PERMISSION_LABELS[perm]}</span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}

          {/* 5. DEVICES & SESSIONS */}
          {activeTab === 'sessions' && isAdmin && (
            <div className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]">
                  Active Devices &amp; Sessions
                </h2>
                <p className="text-xs text-[#6B7280] dark:text-[#8E96A4] mt-0.5">
                  Review signed-in employee browsers, approve pending devices, or terminate any session immediately.
                </p>
              </div>

              <div className="overflow-x-auto border-y border-[#ECEEF2] dark:border-[#20242E]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#ECEEF2] dark:border-[#20242E] text-[11px] uppercase tracking-wider text-[#6B7280] dark:text-[#8E96A4]">
                      <th className="py-2.5 pr-4 font-medium">Employee</th>
                      <th className="py-2.5 px-3 font-medium">Device</th>
                      <th className="py-2.5 px-3 font-medium">IP Address</th>
                      <th className="py-2.5 px-3 font-medium">State</th>
                      <th className="py-2.5 px-3 font-medium">Last Active</th>
                      <th className="py-2.5 pl-3 text-right font-medium">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF2] dark:divide-[#1D212A]">
                    {sessions.map((s) => {
                      const expired = new Date(s.expiresAt).getTime() <= Date.now();
                      const revoked = Boolean(s.revokedAt);
                      const stateLabel = revoked
                        ? 'Revoked'
                        : expired
                        ? 'Expired'
                        : !s.approved
                        ? 'Pending approval'
                        : s.isCurrent
                        ? 'Active (This browser)'
                        : 'Active';

                      return (
                        <tr key={s.id} className="hover:bg-[#FAFBFD] dark:hover:bg-[#12151B]">
                          <td className="py-3 pr-4">
                            <div className="font-medium text-[#111318] dark:text-[#ECEEF2]">
                              {s.userName || 'Unknown'}
                            </div>
                            <div className="font-mono text-[11px] text-[#6B7280] dark:text-[#8E96A4]">
                              {s.userEmail}
                            </div>
                          </td>
                          <td className="py-3 px-3 text-[#373D49] dark:text-[#D1D6E0]">
                            {s.deviceName}
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] text-[#6B7280] dark:text-[#8E96A4]">
                            {s.ipAddress}
                          </td>
                          <td className="py-3 px-3">
                            <span
                              className={`font-medium ${
                                revoked || expired
                                  ? 'text-[#8B92A2]'
                                  : !s.approved
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              {stateLabel}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono text-[11px] tabular-nums text-[#6B7280] dark:text-[#8E96A4] whitespace-nowrap">
                            {formatFullDate(s.lastActiveAt)}
                          </td>
                          <td className="py-3 pl-3 text-right whitespace-nowrap space-x-2">
                            {!revoked && !expired && !s.approved && (
                              <button
                                type="button"
                                disabled={isOffline}
                                onClick={() => void handleApproveSession(s.id)}
                                className="text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline cursor-pointer"
                              >
                                Approve
                              </button>
                            )}
                            {!revoked && !expired && (
                              <button
                                type="button"
                                disabled={isOffline}
                                onClick={() => void handleRevokeSession(s.id)}
                                className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                              >
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 6. ACTIVITY AUDIT LOGS */}
          {activeTab === 'audit' && (
            <div className="space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]">
                    Activity Audit Ledger
                  </h2>
                  <p className="text-xs text-[#6B7280] dark:text-[#8E96A4] mt-0.5">
                    Chronological record of logins, email actions, permission changes, offboarding, and unauthorized access attempts.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={auditMailboxFilter}
                    onChange={(e) => setAuditMailboxFilter(e.target.value)}
                    aria-label="Filter audit logs by mailbox"
                    className="px-2.5 py-1.5 rounded-md text-xs bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2]"
                  >
                    <option value="">All Mailboxes</option>
                    {accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.email}
                      </option>
                    ))}
                  </select>

                  <select
                    value={auditResultFilter}
                    onChange={(e) => setAuditResultFilter(e.target.value)}
                    aria-label="Filter audit logs by result"
                    className="px-2.5 py-1.5 rounded-md text-xs bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2]"
                  >
                    <option value="">All Results</option>
                    <option value="success">Success</option>
                    <option value="denied">Denied</option>
                    <option value="error">Error</option>
                  </select>

                  <input
                    type="text"
                    value={auditActionFilter}
                    onChange={(e) => setAuditActionFilter(e.target.value)}
                    placeholder="Filter action (e.g. email.sent)"
                    className="px-2.5 py-1.5 rounded-md text-xs font-mono bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] w-44"
                  />

                  <button
                    type="button"
                    onClick={handleExportAuditCsv}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#373D49] dark:text-[#D1D6E0] hover:bg-[#F5F6F8] dark:hover:bg-[#1B1F27] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export CSV</span>
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border-y border-[#ECEEF2] dark:border-[#20242E]">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#ECEEF2] dark:border-[#20242E] text-[11px] uppercase tracking-wider text-[#6B7280] dark:text-[#8E96A4]">
                      <th className="py-2.5 pr-3 font-medium">Time</th>
                      <th className="py-2.5 px-3 font-medium">Actor</th>
                      <th className="py-2.5 px-3 font-medium">Action</th>
                      <th className="py-2.5 px-3 font-medium">Source</th>
                      <th className="py-2.5 px-3 font-medium">Result</th>
                      <th className="py-2.5 pl-3 font-medium">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#ECEEF2] dark:divide-[#1D212A]">
                    {auditLogs.length === 0 ? (
                      <tr>
                        <td
                          colSpan={6}
                          className="py-8 text-center text-xs text-[#6B7280] dark:text-[#8E96A4]"
                        >
                          No audit records match the active filter.
                        </td>
                      </tr>
                    ) : (
                      auditLogs.map((entry) => (
                        <tr
                          key={entry.id}
                          className="hover:bg-[#FAFBFD] dark:hover:bg-[#12151B] align-top"
                        >
                          <td className="py-2.5 pr-3 font-mono text-[11px] tabular-nums text-[#6B7280] dark:text-[#8E96A4] whitespace-nowrap">
                            {formatFullDate(entry.timestamp)}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <div className="font-medium text-[#111318] dark:text-[#ECEEF2]">
                              {entry.actorName}
                            </div>
                            <div className="font-mono text-[11px] text-[#8B92A2]">
                              {entry.ipAddress}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-[#111318] dark:text-[#ECEEF2] whitespace-nowrap">
                            {entry.action}
                            {entry.mailboxEmail && (
                              <div className="text-[#6B7280] dark:text-[#8E96A4]">
                                {entry.mailboxEmail}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-3 capitalize text-[#5A6170] dark:text-[#9DA4B2] whitespace-nowrap">
                            {entry.source}
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className={`font-medium capitalize ${
                                entry.result === 'success'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : entry.result === 'denied'
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {entry.result}
                            </span>
                          </td>
                          <td className="py-2.5 pl-3 text-[#5A6170] dark:text-[#9DA4B2] max-w-sm">
                            {entry.details || '—'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
