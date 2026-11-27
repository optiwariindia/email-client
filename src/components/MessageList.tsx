import {
  Menu,
  Paperclip,
  PenSquare,
  RefreshCw,
  Search,
  Star,
  X,
} from 'lucide-react';
import type { RefObject } from 'react';
import type { FolderKey, MailMessage } from '../../shared/types';
import { formatListDate, getSenderLabel } from '../lib/formatters';

interface MessageListProps {
  folder: FolderKey;
  messages: MailMessage[];
  selectedMessageId: string | null;
  onSelectMessage: (msg: MailMessage) => void;
  onToggleStar: (msg: MailMessage) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  searchInputRef: RefObject<HTMLInputElement | null>;
  filterMode: 'all' | 'unread';
  onFilterModeChange: (mode: 'all' | 'unread') => void;
  loading: boolean;
  isSyncing: boolean;
  isOffline: boolean;
  onSyncNow: () => void;
  onOpenMobileMenu: () => void;
  onCompose: () => void;
  canCompose?: boolean;
  hasAnyMailbox?: boolean;
}

const FOLDER_TITLES: Record<FolderKey, string> = {
  inbox: 'Inbox',
  starred: 'Starred',
  sent: 'Sent',
  drafts: 'Drafts',
  archive: 'Archive',
  trash: 'Trash',
};

export function MessageList({
  folder,
  messages,
  selectedMessageId,
  onSelectMessage,
  onToggleStar,
  searchQuery,
  onSearchChange,
  searchInputRef,
  filterMode,
  onFilterModeChange,
  loading,
  isSyncing,
  isOffline,
  onSyncNow,
  onOpenMobileMenu,
  onCompose,
  canCompose = true,
  hasAnyMailbox = true,
}: MessageListProps) {
  return (
    <section
      aria-label="Message list"
      className="flex flex-col h-full w-full md:w-[360px] xl:w-[388px] shrink-0 bg-white dark:bg-[#0D0F12] border-r border-[#E6E8EC] dark:border-[#22262F]"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 px-4 h-14 border-b border-[#E6E8EC] dark:border-[#22262F] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="Open navigation menu"
            className="lg:hidden p-1.5 -ml-1.5 rounded-md text-[#5A6170] hover:text-[#111318] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2]"
          >
            <Menu className="w-5 h-5" />
          </button>
          <h1 className="text-[15px] font-semibold text-[#111318] dark:text-[#ECEEF2] truncate">
            {FOLDER_TITLES[folder]}
          </h1>
          <span className="font-mono text-xs tabular-nums text-[#8B92A2] shrink-0">
            {messages.length}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center p-0.5 rounded-md bg-[#F2F4F7] dark:bg-[#171A21]">
            <button
              type="button"
              onClick={() => onFilterModeChange('all')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === 'all'
                  ? 'bg-white dark:bg-[#232833] text-[#111318] dark:text-[#ECEEF2] shadow-xs'
                  : 'text-[#5A6170] dark:text-[#9DA4B2] hover:text-[#111318] dark:hover:text-[#ECEEF2]'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => onFilterModeChange('unread')}
              className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === 'unread'
                  ? 'bg-white dark:bg-[#232833] text-[#111318] dark:text-[#ECEEF2] shadow-xs'
                  : 'text-[#5A6170] dark:text-[#9DA4B2] hover:text-[#111318] dark:hover:text-[#ECEEF2]'
              }`}
            >
              Unread
            </button>
          </div>

          <button
            type="button"
            onClick={onSyncNow}
            disabled={isSyncing || isOffline}
            title={isOffline ? 'Offline — changes queued locally' : 'Sync mailbox now'}
            aria-label="Sync mailbox"
            className="p-2 rounded-md text-[#5A6170] hover:text-[#111318] hover:bg-[#F2F4F7] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] dark:hover:bg-[#1B1F27] disabled:opacity-40 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Inline Search */}
      <div className="px-3 py-2.5 border-b border-[#E6E8EC] dark:border-[#22262F] shrink-0">
        <div className="relative flex items-center">
          <Search className="w-3.5 h-3.5 text-[#8B92A2] absolute left-3 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search mail ( / )"
            aria-label="Search messages"
            className="w-full pl-8 pr-8 py-1.5 text-xs rounded-md bg-[#F5F6F8] dark:bg-[#15181F] text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#8B92A2] border border-transparent focus:border-[#1D4ED8]/40 dark:focus:border-[#60A5FA]/40 focus:bg-white dark:focus:bg-[#191D24] focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Clear search"
              className="absolute right-2 p-1 text-[#8B92A2] hover:text-[#111318] dark:hover:text-[#ECEEF2] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Message Rows */}
      <div className="flex-1 overflow-y-auto divide-y divide-[#ECEEF2] dark:divide-[#1C2028]">
        {loading ? (
          <div className="p-4 space-y-4">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="space-y-2 animate-pulse">
                <div className="flex justify-between">
                  <div className="h-3.5 w-32 bg-[#ECEEF2] dark:bg-[#1D212A] rounded" />
                  <div className="h-3 w-12 bg-[#ECEEF2] dark:bg-[#1D212A] rounded" />
                </div>
                <div className="h-3.5 w-48 bg-[#ECEEF2] dark:bg-[#1D212A] rounded" />
                <div className="h-3 w-full bg-[#F2F4F7] dark:bg-[#171A21] rounded" />
              </div>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center px-6 py-16">
            <p className="text-sm font-medium text-[#111318] dark:text-[#ECEEF2]">
              {!hasAnyMailbox
                ? 'No shared mailboxes assigned'
                : searchQuery
                ? 'No matching messages'
                : filterMode === 'unread'
                ? 'All caught up'
                : `No messages in ${FOLDER_TITLES[folder].toLowerCase()}`}
            </p>
            <p className="mt-1.5 text-xs text-[#5A6170] dark:text-[#8E96A4] max-w-[240px]">
              {!hasAnyMailbox
                ? 'Ask your organization administrator to assign you access to a shared mailbox.'
                : searchQuery
                ? 'Try a different sender name, subject keyword, or clear your filter.'
                : folder === 'inbox'
                ? 'New messages will appear here when received or synced from IMAP.'
                : 'Messages moved or sent here are cached locally for offline reading.'}
            </p>
            {searchQuery || filterMode === 'unread' ? (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  onFilterModeChange('all');
                }}
                className="mt-4 px-3.5 py-1.5 text-xs font-medium rounded-md border border-[#E6E8EC] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] hover:bg-[#F5F6F8] dark:hover:bg-[#191D24] transition-colors cursor-pointer"
              >
                Clear filters
              </button>
            ) : hasAnyMailbox && canCompose ? (
              <button
                type="button"
                onClick={onCompose}
                className="mt-4 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors cursor-pointer"
              >
                <PenSquare className="w-3.5 h-3.5" />
                <span>Write message</span>
              </button>
            ) : null}
          </div>
        ) : (
          messages.map((msg) => {
            const selected = msg.id === selectedMessageId;
            const counterpart =
              folder === 'sent' || folder === 'drafts'
                ? msg.to[0]
                  ? `To: ${getSenderLabel(msg.to[0])}`
                  : 'No recipient'
                : getSenderLabel(msg.from);

            return (
              <div
                key={msg.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectMessage(msg)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectMessage(msg);
                  }
                }}
                className={`group relative px-4 py-3.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#1D4ED8]/40 ${
                  selected
                    ? 'bg-[#EEF2FB] dark:bg-[#171E2E]'
                    : 'hover:bg-[#F7F8FA] dark:hover:bg-[#13161C]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-2 min-w-0">
                    {!msg.isRead && (
                      <span
                        aria-label="Unread"
                        className="w-1.5 h-1.5 rounded-full bg-[#1D4ED8] dark:bg-[#60A5FA] shrink-0"
                      />
                    )}
                    <span
                      className={`text-[13px] truncate ${
                        !msg.isRead
                          ? 'font-semibold text-[#111318] dark:text-[#ECEEF2]'
                          : 'font-medium text-[#373D49] dark:text-[#C5CBD6]'
                      }`}
                    >
                      {counterpart}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {msg.attachments.length > 0 && (
                      <Paperclip
                        aria-label="Has attachments"
                        className="w-3 h-3 text-[#8B92A2]"
                      />
                    )}
                    <span className="font-mono text-[11px] tabular-nums text-[#8B92A2]">
                      {formatListDate(msg.date)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <p
                    className={`text-[13px] truncate ${
                      !msg.isRead
                        ? 'font-semibold text-[#111318] dark:text-[#ECEEF2]'
                        : 'font-normal text-[#2D333E] dark:text-[#D1D6E0]'
                    }`}
                  >
                    {msg.subject || '(No subject)'}
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleStar(msg);
                    }}
                    aria-label={msg.isStarred ? 'Remove star' : 'Star message'}
                    className={`p-0.5 rounded transition-colors cursor-pointer shrink-0 ${
                      msg.isStarred
                        ? 'text-amber-500'
                        : 'text-transparent group-hover:text-[#9DA4B2] hover:text-amber-500'
                    }`}
                  >
                    <Star
                      className="w-3.5 h-3.5"
                      fill={msg.isStarred ? 'currentColor' : 'none'}
                    />
                  </button>
                </div>

                <div className="mt-1 flex items-center justify-between gap-2">
                  <p className="text-xs text-[#6B7280] dark:text-[#848C9B] truncate">
                    {msg.snippet || msg.textBody.slice(0, 120) || 'No preview available'}
                  </p>
                  {msg.syncStatus === 'pending' && (
                    <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap shrink-0">
                      Queued
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
