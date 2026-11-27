import {
  Archive,
  ArrowLeft,
  Download,
  Edit3,
  Forward,
  Image as ImageIcon,
  Mail,
  MailOpen,
  Paperclip,
  Reply,
  Send,
  Star,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type {
  AttachmentMeta,
  MailAccountPublic,
  MailMessage,
  MailboxPermission,
} from '../../shared/types';
import { getSessionToken } from '../lib/api';
import {
  formatBytes,
  formatFullDate,
  getAvatarTone,
  getInitials,
  getSenderLabel,
} from '../lib/formatters';
import { buildSandboxedEmailHtml } from '../lib/htmlSanitizer';

interface MessageReaderProps {
  message: MailMessage | null;
  account?: MailAccountPublic;
  darkMode: boolean;
  isOffline: boolean;
  onBackMobile: () => void;
  onToggleRead: (msg: MailMessage) => void;
  onToggleStar: (msg: MailMessage) => void;
  onArchive: (msg: MailMessage) => void;
  onDelete: (msg: MailMessage) => void;
  onReply: (msg: MailMessage) => void;
  onForward: (msg: MailMessage) => void;
  onEditDraft: (msg: MailMessage) => void;
  onQuickReplySend: (msg: MailMessage, bodyText: string) => Promise<void>;
}

function hasPerm(account: MailAccountPublic | undefined, perm: MailboxPermission): boolean {
  if (!account) return false;
  if (!account.assignedPermissions) return true;
  return account.assignedPermissions.includes(perm);
}

export function MessageReader({
  message,
  account,
  darkMode,
  isOffline,
  onBackMobile,
  onToggleRead,
  onToggleStar,
  onArchive,
  onDelete,
  onReply,
  onForward,
  onEditDraft,
  onQuickReplySend,
}: MessageReaderProps) {
  const [allowRemoteImages, setAllowRemoteImages] = useState(false);
  const [quickReply, setQuickReply] = useState('');
  const [sendingQuickReply, setSendingQuickReply] = useState(false);
  const [quickReplyError, setQuickReplyError] = useState<string | null>(null);

  useEffect(() => {
    setAllowRemoteImages(false);
    setQuickReply('');
    setQuickReplyError(null);
  }, [message?.id]);

  const sanitizedHtml = useMemo(() => {
    if (!message?.htmlBody) return null;
    return buildSandboxedEmailHtml(message.htmlBody, {
      allowRemoteImages,
      darkMode,
    });
  }, [message?.htmlBody, allowRemoteImages, darkMode]);

  const canReply = hasPerm(account, 'reply');
  const canForward = hasPerm(account, 'forward');
  const canMove = hasPerm(account, 'move');
  const canDelete = hasPerm(account, 'delete');
  const canDraft = hasPerm(account, 'draft');

  async function handleDownloadAttachment(msg: MailMessage, att: AttachmentMeta) {
    if (att.contentBase64) {
      const byteChars = atob(att.contentBase64);
      const bytes = new Uint8Array(byteChars.length);
      for (let i = 0; i < byteChars.length; i += 1) {
        bytes[i] = byteChars.charCodeAt(i);
      }
      const blob = new Blob([bytes], { type: att.contentType || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = att.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return;
    }

    if (isOffline) return;
    const token = getSessionToken();
    const res = await fetch(
      `/api/messages/${encodeURIComponent(msg.id)}/attachments/${encodeURIComponent(att.id)}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      }
    );
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = att.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function submitQuickReply(e: React.FormEvent) {
    e.preventDefault();
    if (!message || !quickReply.trim() || sendingQuickReply || !canReply) return;
    setSendingQuickReply(true);
    setQuickReplyError(null);
    try {
      await onQuickReplySend(message, quickReply.trim());
      setQuickReply('');
    } catch (err) {
      setQuickReplyError(err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setSendingQuickReply(false);
    }
  }

  if (!message) {
    return (
      <main className="hidden md:flex flex-1 flex-col items-center justify-center bg-white dark:bg-[#0D0F12] px-8 text-center">
        <div className="max-w-xs space-y-2">
          <p className="text-sm font-medium text-[#111318] dark:text-[#ECEEF2]">
            Select a conversation to read
          </p>
          <p className="text-xs text-[#6B7280] dark:text-[#8E96A4] leading-relaxed">
            Use <span className="font-mono">j</span> and <span className="font-mono">k</span> to
            step through messages, <span className="font-mono">c</span> to compose, or{' '}
            <span className="font-mono">/</span> to search cached mail offline.
          </p>
        </div>
      </main>
    );
  }

  const avatarTone = getAvatarTone(message.from.address);

  return (
    <main className="flex-1 flex flex-col min-w-0 h-full bg-white dark:bg-[#0D0F12]">
      {/* Contextual Toolbar */}
      <header className="flex items-center justify-between gap-4 px-4 lg:px-6 h-14 border-b border-[#E6E8EC] dark:border-[#22262F] shrink-0">
        <div className="flex items-center gap-1 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            aria-label="Back to list"
            className="md:hidden p-2 -ml-1.5 rounded-md text-[#5A6170] hover:text-[#111318] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2]"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          {message.folder === 'drafts' ? (
            canDraft ? (
              <button
                type="button"
                onClick={() => onEditDraft(message)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#1D4ED8] text-white hover:bg-[#1E40AF] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit Draft</span>
              </button>
            ) : (
              <span className="text-xs text-[#8B92A2]">Read-only draft</span>
            )
          ) : (
            <>
              {canReply && (
                <button
                  type="button"
                  onClick={() => onReply(message)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#373D49] dark:text-[#D1D6E0] hover:bg-[#F2F4F7] dark:hover:bg-[#1B1F27] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Reply className="w-3.5 h-3.5" />
                  <span>Reply</span>
                </button>
              )}
              {canForward && (
                <button
                  type="button"
                  onClick={() => onForward(message)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium text-[#373D49] dark:text-[#D1D6E0] hover:bg-[#F2F4F7] dark:hover:bg-[#1B1F27] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Forward className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Forward</span>
                </button>
              )}
              {!canReply && !canForward && (
                <span className="text-xs text-[#8B92A2] px-1">Read-only access</span>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {message.folder !== 'archive' && canMove && (
            <button
              type="button"
              onClick={() => onArchive(message)}
              title="Archive (e)"
              aria-label="Archive message"
              className="p-2 rounded-md text-[#5A6170] hover:text-[#111318] hover:bg-[#F2F4F7] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] dark:hover:bg-[#1B1F27] transition-colors cursor-pointer"
            >
              <Archive className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => onToggleRead(message)}
            title={message.isRead ? 'Mark as unread' : 'Mark as read'}
            aria-label={message.isRead ? 'Mark as unread' : 'Mark as read'}
            className="p-2 rounded-md text-[#5A6170] hover:text-[#111318] hover:bg-[#F2F4F7] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] dark:hover:bg-[#1B1F27] transition-colors cursor-pointer"
          >
            {message.isRead ? <Mail className="w-4 h-4" /> : <MailOpen className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => onToggleStar(message)}
            title={message.isStarred ? 'Remove star (s)' : 'Star (s)'}
            aria-label={message.isStarred ? 'Remove star' : 'Star message'}
            className={`p-2 rounded-md hover:bg-[#F2F4F7] dark:hover:bg-[#1B1F27] transition-colors cursor-pointer ${
              message.isStarred ? 'text-amber-500' : 'text-[#5A6170] dark:text-[#9DA4B2]'
            }`}
          >
            <Star className="w-4 h-4" fill={message.isStarred ? 'currentColor' : 'none'} />
          </button>
          {canDelete && (
            <button
              type="button"
              onClick={() => onDelete(message)}
              title={message.folder === 'trash' ? 'Delete permanently' : 'Move to trash'}
              aria-label={message.folder === 'trash' ? 'Delete permanently' : 'Move to trash'}
              className="p-2 rounded-md text-[#5A6170] hover:text-red-600 hover:bg-red-50 dark:text-[#9DA4B2] dark:hover:text-red-400 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      </header>

      {/* Scrollable Reading Viewport */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 lg:px-10 py-6">
        <div className="max-w-3xl">
          {/* Subject & Metadata */}
          <h2 className="text-xl sm:text-[22px] font-semibold tracking-tight text-[#111318] dark:text-[#ECEEF2] leading-snug text-balance">
            {message.subject || '(No subject)'}
          </h2>

          <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#6B7280] dark:text-[#8E96A4]">
            <span className="capitalize">{message.folder}</span>
            {account && (
              <>
                <span aria-hidden="true">·</span>
                <span>{account.label}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatFullDate(message.date)}</span>
            {message.sentByUserName && (
              <>
                <span aria-hidden="true">·</span>
                <span>Sent by {message.sentByUserName}</span>
              </>
            )}
            {message.syncStatus === 'pending' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-400 font-medium">
                  Pending offline sync
                </span>
              </>
            )}
          </div>

          {/* Sender Header */}
          <div className="mt-6 pb-5 border-b border-[#ECEEF2] dark:border-[#1E222B] flex items-start gap-3.5">
            <div
              aria-hidden="true"
              className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-semibold shrink-0 ${avatarTone}`}
            >
              {getInitials(message.from)}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]">
                  {getSenderLabel(message.from)}
                </span>
                <span className="text-xs font-mono text-[#6B7280] dark:text-[#8E96A4] truncate">
                  &lt;{message.from.address}&gt;
                </span>
              </div>
              <div className="mt-0.5 text-xs text-[#6B7280] dark:text-[#8E96A4] space-y-0.5">
                {message.to.length > 0 && (
                  <p className="truncate">
                    To:{' '}
                    {message.to
                      .map((r) => (r.name ? `${r.name} <${r.address}>` : r.address))
                      .join(', ')}
                  </p>
                )}
                {message.cc.length > 0 && (
                  <p className="truncate">
                    Cc:{' '}
                    {message.cc
                      .map((r) => (r.name ? `${r.name} <${r.address}>` : r.address))
                      .join(', ')}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Privacy notice when remote images are blocked */}
          {sanitizedHtml && sanitizedHtml.blockedRemoteImages > 0 && !allowRemoteImages && (
            <div className="mt-4 flex items-center justify-between gap-4 px-3.5 py-2.5 rounded-lg bg-[#F5F6F8] dark:bg-[#15181F] border border-[#E6E8EC] dark:border-[#242934] text-xs">
              <span className="flex items-center gap-2 text-[#5A6170] dark:text-[#9DA4B2]">
                <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                <span>
                  Blocked {sanitizedHtml.blockedRemoteImages} remote{' '}
                  {sanitizedHtml.blockedRemoteImages === 1 ? 'image' : 'images'} to protect privacy.
                </span>
              </span>
              <button
                type="button"
                onClick={() => setAllowRemoteImages(true)}
                className="font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Load images
              </button>
            </div>
          )}

          {/* Message Body */}
          <div className="mt-6">
            {sanitizedHtml ? (
              <iframe
                title={`Email content: ${message.subject}`}
                sandbox=""
                srcDoc={sanitizedHtml.srcDoc}
                className="w-full min-h-[280px] border-0 rounded bg-transparent"
              />
            ) : (
              <div className="text-[15px] leading-[1.7] text-[#1F242D] dark:text-[#DDE1EA] whitespace-pre-wrap break-words max-w-[70ch]">
                {message.textBody || 'This message has no body content.'}
              </div>
            )}
          </div>

          {/* Attachments */}
          {message.attachments.length > 0 && (
            <div className="mt-8 pt-5 border-t border-[#ECEEF2] dark:border-[#1E222B]">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-3">
                <Paperclip className="w-3.5 h-3.5" />
                <span>
                  {message.attachments.length}{' '}
                  {message.attachments.length === 1 ? 'attachment' : 'attachments'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {message.attachments.map((att) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => handleDownloadAttachment(message, att)}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-[#E6E8EC] dark:border-[#242934] hover:bg-[#F7F8FA] dark:hover:bg-[#15181F] text-left transition-colors cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#111318] dark:text-[#ECEEF2] truncate">
                        {att.filename}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#8B92A2]">
                        {formatBytes(att.size)} · {att.contentBase64 ? 'Cached offline' : 'Server'}
                      </div>
                    </div>
                    <Download className="w-3.5 h-3.5 text-[#5A6170] dark:text-[#9DA4B2] shrink-0" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Inline Quick Reply (only when employee has reply permission) */}
          {message.folder !== 'drafts' && canReply && (
            <form
              onSubmit={submitQuickReply}
              className="mt-10 pt-6 border-t border-[#ECEEF2] dark:border-[#1E222B]"
            >
              <label
                htmlFor="quick-reply-input"
                className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-2"
              >
                Reply to {getSenderLabel(message.from)}
              </label>
              <textarea
                id="quick-reply-input"
                rows={3}
                value={quickReply}
                onChange={(e) => setQuickReply(e.target.value)}
                placeholder={
                  isOffline
                    ? 'Write a reply (will queue in offline outbox)...'
                    : 'Write a quick reply...'
                }
                className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-[#F8F9FA] dark:bg-[#14171D] text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#8B92A2] border border-[#E6E8EC] dark:border-[#252A35] focus:border-[#1D4ED8] dark:focus:border-[#60A5FA] focus:bg-white dark:focus:bg-[#181C24] focus:outline-none resize-y transition-colors"
              />
              {quickReplyError && (
                <p className="mt-2 text-xs text-red-600 dark:text-red-400">{quickReplyError}</p>
              )}
              <div className="mt-2.5 flex items-center justify-between gap-4">
                <span className="text-xs text-[#8B92A2]">
                  {isOffline
                    ? 'Offline: reply will be sent automatically when reconnected.'
                    : account
                    ? `Sending from ${account.email} via Patralaya server`
                    : 'Sending via Patralaya server'}
                </span>
                <button
                  type="submit"
                  disabled={!quickReply.trim() || sendingQuickReply}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>
                    {isOffline ? 'Queue Reply' : sendingQuickReply ? 'Sending...' : 'Send Reply'}
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </main>
  );
}
