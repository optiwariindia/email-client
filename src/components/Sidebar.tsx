import {
  Archive,
  ChevronDown,
  CloudOff,
  FileEdit,
  Inbox,
  Mail,
  Moon,
  PenSquare,
  Plus,
  RefreshCw,
  Send,
  Shield,
  Star,
  Sun,
  Trash2,
  UserCircle2,
  X,
} from 'lucide-react';
import { useState } from 'react';
import type {
  FolderCounts,
  FolderKey,
  MailAccountPublic,
  Organization,
  UserPublic,
} from '../../shared/types';

interface SidebarProps {
  user: UserPublic;
  organization: Organization;
  workspaceView: 'mail' | 'admin';
  onChangeWorkspaceView: (view: 'mail' | 'admin') => void;
  accounts: MailAccountPublic[];
  activeAccountId: string | 'all';
  onSelectAccount: (id: string | 'all') => void;
  activeFolder: FolderKey;
  onSelectFolder: (folder: FolderKey) => void;
  counts: FolderCounts;
  canCompose: boolean;
  onCompose: () => void;
  onOpenConnectMailbox: () => void;
  onOpenSyncModal: () => void;
  onOpenProfileModal: () => void;
  isOffline: boolean;
  isSyncing: boolean;
  pendingCount: number;
  darkMode: boolean;
  onToggleTheme: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const FOLDERS: Array<{
  key: FolderKey;
  label: string;
  icon: typeof Inbox;
}> = [
  { key: 'inbox', label: 'Inbox', icon: Inbox },
  { key: 'starred', label: 'Starred', icon: Star },
  { key: 'sent', label: 'Sent', icon: Send },
  { key: 'drafts', label: 'Drafts', icon: FileEdit },
  { key: 'archive', label: 'Archive', icon: Archive },
  { key: 'trash', label: 'Trash', icon: Trash2 },
];

export function Sidebar({
  user,
  organization,
  workspaceView,
  onChangeWorkspaceView,
  accounts,
  activeAccountId,
  onSelectAccount,
  activeFolder,
  onSelectFolder,
  counts,
  canCompose,
  onCompose,
  onOpenConnectMailbox,
  onOpenSyncModal,
  onOpenProfileModal,
  isOffline,
  isSyncing,
  pendingCount,
  darkMode,
  onToggleTheme,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const canAccessAdmin =
    user.role === 'owner' || user.role === 'admin' || user.role === 'supervisor';
  const isAdmin = user.role === 'owner' || user.role === 'admin';

  const selectedAccount =
    activeAccountId === 'all'
      ? null
      : accounts.find((a) => a.id === activeAccountId) || accounts[0] || null;

  function getFolderCount(key: FolderKey): number {
    if (key === 'inbox') return counts.inboxUnread;
    if (key === 'starred') return counts.starred;
    if (key === 'drafts') return counts.drafts;
    if (key === 'trash') return counts.trash;
    return 0;
  }

  function summarizePermissions(acc: MailAccountPublic): string {
    if (isAdmin) return acc.mode === 'imap_smtp' ? 'IMAP / SMTP' : 'Local';
    const perms = acc.assignedPermissions || [];
    if (perms.includes('send') || perms.includes('reply')) return 'Read & Send';
    return 'Read only';
  }

  const sidebarContent = (
    <div className="flex h-full w-[252px] flex-col bg-[#F7F8FA] dark:bg-[#12151A] border-r border-[#E6E8EC] dark:border-[#22262F] select-none">
      {/* Brand + Organization Header */}
      <div className="flex items-center justify-between px-4 h-14 border-b border-[#E6E8EC] dark:border-[#22262F]">
        <div className="min-w-0">
          <div className="text-[14px] font-semibold tracking-tight text-[#111318] dark:text-[#ECEEF2] truncate">
            Patralaya
          </div>
          <div className="text-[11px] text-[#6B7280] dark:text-[#8E96A4] truncate">
            {organization.name}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="p-2 rounded-md text-[#5A6170] hover:text-[#111318] hover:bg-[#ECEEF2] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] dark:hover:bg-[#1E222B] transition-colors cursor-pointer"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="lg:hidden p-2 rounded-md text-[#5A6170] hover:text-[#111318] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Workspace Mode Switcher (Mail vs Admin Console) for Owner/Admin/Supervisor */}
      {canAccessAdmin && (
        <div className="px-3 pt-3">
          <div className="grid grid-cols-2 p-0.5 rounded-lg bg-[#ECEEF2] dark:bg-[#1A1E26]">
            <button
              type="button"
              onClick={() => {
                onChangeWorkspaceView('mail');
                onCloseMobile();
              }}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                workspaceView === 'mail'
                  ? 'bg-white dark:bg-[#252B37] text-[#111318] dark:text-[#ECEEF2] shadow-xs'
                  : 'text-[#5A6170] dark:text-[#9DA4B2] hover:text-[#111318] dark:hover:text-[#ECEEF2]'
              }`}
            >
              <Mail className="w-3.5 h-3.5 shrink-0" />
              <span>Mail</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onChangeWorkspaceView('admin');
                onCloseMobile();
              }}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                workspaceView === 'admin'
                  ? 'bg-white dark:bg-[#252B37] text-[#111318] dark:text-[#ECEEF2] shadow-xs'
                  : 'text-[#5A6170] dark:text-[#9DA4B2] hover:text-[#111318] dark:hover:text-[#ECEEF2]'
              }`}
            >
              <Shield className="w-3.5 h-3.5 shrink-0" />
              <span>Admin</span>
            </button>
          </div>
        </div>
      )}

      {/* Primary Compose Action */}
      <div className="p-3.5 pb-3">
        <button
          type="button"
          disabled={!canCompose}
          title={
            canCompose
              ? 'Compose new message (c)'
              : 'You do not have send permission on any assigned mailbox'
          }
          onClick={() => {
            onChangeWorkspaceView('mail');
            onCompose();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8] text-white text-sm font-medium disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <PenSquare className="w-4 h-4 shrink-0" />
          <span>Compose</span>
        </button>
      </div>

      {/* Authorized Shared Mailbox Switcher */}
      <div className="px-3 pb-3 relative">
        <button
          type="button"
          onClick={() => setAccountMenuOpen((o) => !o)}
          className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-left hover:bg-[#ECEEF2] dark:hover:bg-[#1B1F27] transition-colors cursor-pointer"
        >
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[#111318] dark:text-[#ECEEF2] truncate">
              {accounts.length === 0
                ? 'No Mailboxes Assigned'
                : selectedAccount
                ? selectedAccount.label
                : 'All Assigned Mailboxes'}
            </div>
            <div className="text-[11px] text-[#5A6170] dark:text-[#8E96A4] truncate">
              {accounts.length === 0
                ? 'Ask your administrator'
                : selectedAccount
                ? selectedAccount.email
                : `${accounts.length} ${accounts.length === 1 ? 'mailbox' : 'mailboxes'}`}
            </div>
          </div>
          <ChevronDown
            className={`w-3.5 h-3.5 text-[#8B92A2] shrink-0 transition-transform ${
              accountMenuOpen ? 'rotate-180' : ''
            }`}
          />
        </button>

        {accountMenuOpen && (
          <div className="absolute left-3 right-3 top-[calc(100%-4px)] z-30 rounded-lg bg-white dark:bg-[#191D24] border border-[#E6E8EC] dark:border-[#2A2F3A] shadow-lg py-1">
            {accounts.length > 1 && (
              <button
                type="button"
                onClick={() => {
                  onSelectAccount('all');
                  onChangeWorkspaceView('mail');
                  setAccountMenuOpen(false);
                }}
                className={`w-full px-3 py-2 text-left text-xs transition-colors flex items-center justify-between cursor-pointer ${
                  activeAccountId === 'all'
                    ? 'bg-[#F3F5F8] dark:bg-[#232833] text-[#111318] dark:text-[#ECEEF2] font-medium'
                    : 'text-[#5A6170] dark:text-[#9DA4B2] hover:bg-[#F7F8FA] dark:hover:bg-[#20252F]'
                }`}
              >
                <span className="truncate">All Assigned Mailboxes</span>
                <span className="font-mono text-[11px] tabular-nums text-[#8B92A2]">
                  {accounts.length}
                </span>
              </button>
            )}
            {accounts.map((acc) => (
              <button
                key={acc.id}
                type="button"
                onClick={() => {
                  onSelectAccount(acc.id);
                  onChangeWorkspaceView('mail');
                  setAccountMenuOpen(false);
                }}
                className={`w-full px-3 py-2 text-left transition-colors cursor-pointer ${
                  activeAccountId === acc.id
                    ? 'bg-[#F3F5F8] dark:bg-[#232833]'
                    : 'hover:bg-[#F7F8FA] dark:hover:bg-[#20252F]'
                }`}
              >
                <div className="text-xs font-medium text-[#111318] dark:text-[#ECEEF2] truncate">
                  {acc.label}
                </div>
                <div className="text-[11px] text-[#8B92A2] truncate">
                  {acc.email} · {summarizePermissions(acc)}
                </div>
              </button>
            ))}
            {isAdmin && (
              <>
                <div className="my-1 border-t border-[#E6E8EC] dark:border-[#262B35]" />
                <button
                  type="button"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onOpenConnectMailbox();
                    onCloseMobile();
                  }}
                  className="w-full px-3 py-2 text-left text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:bg-[#F7F8FA] dark:hover:bg-[#20252F] flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Connect Shared Mailbox</span>
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {/* Folder Navigation */}
      <nav aria-label="Mailboxes" className="flex-1 overflow-y-auto px-3 space-y-0.5">
        {FOLDERS.map((folder) => {
          const Icon = folder.icon;
          const active = workspaceView === 'mail' && activeFolder === folder.key;
          const count = getFolderCount(folder.key);

          return (
            <button
              key={folder.key}
              type="button"
              onClick={() => {
                onChangeWorkspaceView('mail');
                onSelectFolder(folder.key);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-[13px] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#E9ECF2] dark:bg-[#1E232D] text-[#111318] dark:text-[#ECEEF2] font-semibold'
                  : 'text-[#5A6170] dark:text-[#9DA4B2] hover:bg-[#EFEFF3] dark:hover:bg-[#191D24] hover:text-[#111318] dark:hover:text-[#ECEEF2] font-medium'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#1D4ED8] dark:text-[#60A5FA]' : 'text-[#8B92A2]'
                  }`}
                />
                <span className="truncate">{folder.label}</span>
              </span>
              {count > 0 && (
                <span
                  className={`font-mono text-xs tabular-nums ${
                    active || folder.key === 'inbox'
                      ? 'text-[#111318] dark:text-[#ECEEF2] font-medium'
                      : 'text-[#8B92A2]'
                  }`}
                >
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Bottom Controls: Offline Sync & User Account */}
      <div className="p-3 border-t border-[#E6E8EC] dark:border-[#22262F] space-y-1">
        <button
          type="button"
          onClick={() => {
            onOpenSyncModal();
            onCloseMobile();
          }}
          className="w-full flex items-center justify-between px-2.5 py-2 rounded-lg text-xs text-[#5A6170] dark:text-[#9DA4B2] hover:bg-[#ECEEF2] dark:hover:bg-[#1B1F27] hover:text-[#111318] dark:hover:text-[#ECEEF2] transition-colors cursor-pointer"
        >
          <span className="flex items-center gap-2 min-w-0">
            {isOffline ? (
              <CloudOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
            ) : (
              <RefreshCw
                className={`w-3.5 h-3.5 shrink-0 ${
                  isSyncing ? 'animate-spin text-[#1D4ED8] dark:text-[#60A5FA]' : 'text-[#8B92A2]'
                }`}
              />
            )}
            <span className="truncate font-medium">
              {isOffline ? 'Offline Mode' : isSyncing ? 'Syncing...' : 'Offline Sync'}
            </span>
          </span>
          {pendingCount > 0 && (
            <span className="font-mono text-[11px] tabular-nums text-amber-700 dark:text-amber-400 font-medium">
              {pendingCount} queued
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            onOpenProfileModal();
            onCloseMobile();
          }}
          className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left hover:bg-[#ECEEF2] dark:hover:bg-[#1B1F27] transition-colors cursor-pointer"
        >
          <UserCircle2 className="w-4 h-4 text-[#8B92A2] shrink-0" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-medium text-[#111318] dark:text-[#ECEEF2] truncate">
              {user.name}
            </div>
            <div className="text-[11px] text-[#6B7280] dark:text-[#8E96A4] truncate capitalize">
              {user.role} · Security &amp; MFA
            </div>
          </div>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block shrink-0 h-full">{sidebarContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-black/35"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 h-full">{sidebarContent}</div>
        </div>
      )}
    </>
  );
}
