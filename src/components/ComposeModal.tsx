import { Paperclip, Save, Send, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { AttachmentMeta, MailAccountPublic, MailboxPermission } from '../../shared/types';
import { formatBytes } from '../lib/formatters';
import { generateId } from '../lib/id';

export interface ComposeInitialState {
  draftId?: string;
  accountId: string;
  to: string;
  cc: string;
  subject: string;
  textBody: string;
  inReplyTo?: string;
  threadId?: string;
  isForward?: boolean;
}

interface ComposeModalProps {
  open: boolean;
  accounts: MailAccountPublic[];
  initial: ComposeInitialState | null;
  isOffline: boolean;
  onClose: () => void;
  onSend: (payload: {
    draftId?: string;
    accountId: string;
    to: string;
    cc: string;
    subject: string;
    textBody: string;
    inReplyTo?: string;
    threadId?: string;
    isForward?: boolean;
    attachments: AttachmentMeta[];
  }) => Promise<void>;
  onSaveDraft: (payload: {
    id?: string;
    accountId: string;
    to: string;
    cc: string;
    subject: string;
    textBody: string;
    inReplyTo?: string;
    threadId?: string;
  }) => Promise<void>;
}

function accountAllows(acc: MailAccountPublic, perm: MailboxPermission): boolean {
  if (!acc.assignedPermissions) return true;
  return acc.assignedPermissions.includes(perm);
}

export function ComposeModal({
  open,
  accounts,
  initial,
  isOffline,
  onClose,
  onSend,
  onSaveDraft,
}: ComposeModalProps) {
  const requiredSendPerm: MailboxPermission = initial?.isForward
    ? 'forward'
    : initial?.inReplyTo
    ? 'reply'
    : 'send';

  const eligibleAccounts = useMemo(() => {
    const filtered = accounts.filter(
      (a) => a.status !== 'disconnected' && accountAllows(a, requiredSendPerm)
    );
    return filtered.length > 0 ? filtered : accounts;
  }, [accounts, requiredSendPerm]);

  const [accountId, setAccountId] = useState('');
  const [to, setTo] = useState('');
  const [cc, setCc] = useState('');
  const [showCc, setShowCc] = useState(false);
  const [subject, setSubject] = useState('');
  const [textBody, setTextBody] = useState('');
  const [attachments, setAttachments] = useState<AttachmentMeta[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const preferred =
      initial?.accountId && eligibleAccounts.some((a) => a.id === initial.accountId)
        ? initial.accountId
        : eligibleAccounts[0]?.id || '';
    setAccountId(preferred);
    setTo(initial?.to || '');
    setCc(initial?.cc || '');
    setShowCc(Boolean(initial?.cc));
    setSubject(initial?.subject || '');
    setTextBody(initial?.textBody || '');
    setAttachments([]);
    setError(null);
  }, [open, initial, eligibleAccounts]);

  if (!open) return null;

  const activeAccount = eligibleAccounts.find((a) => a.id === accountId) || eligibleAccounts[0];
  const canSendOnSelected = Boolean(activeAccount && accountAllows(activeAccount, requiredSendPerm));
  const canSaveDraftOnSelected = Boolean(activeAccount && accountAllows(activeAccount, 'draft'));

  async function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []).slice(0, 4);
    for (const file of files) {
      if (file.size > 1_500_000) {
        setError(`"${file.name}" exceeds the 1.5 MB inline attachment limit.`);
        continue;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      setAttachments((prev) => [
        ...prev,
        {
          id: generateId(),
          filename: file.name,
          contentType: file.type || 'application/octet-stream',
          size: file.size,
          contentBase64: base64,
        },
      ]);
    }
    e.target.value = '';
  }

  async function handleSendSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!canSendOnSelected) {
      setError(`You do not have "${requiredSendPerm}" permission on this mailbox.`);
      return;
    }
    if (!to.trim()) {
      setError('Enter at least one recipient email address.');
      return;
    }
    setSubmitting(true);
    try {
      await onSend({
        draftId: initial?.draftId,
        accountId: accountId || eligibleAccounts[0]?.id || '',
        to: to.trim(),
        cc: cc.trim(),
        subject: subject.trim(),
        textBody,
        inReplyTo: initial?.inReplyTo,
        threadId: initial?.threadId,
        isForward: initial?.isForward,
        attachments,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send message.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDraftClick() {
    if (!canSaveDraftOnSelected) return;
    setError(null);
    setSavingDraft(true);
    try {
      await onSaveDraft({
        id: initial?.draftId,
        accountId: accountId || eligibleAccounts[0]?.id || '',
        to: to.trim(),
        cc: cc.trim(),
        subject: subject.trim(),
        textBody,
        inReplyTo: initial?.inReplyTo,
        threadId: initial?.threadId,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save draft.');
    } finally {
      setSavingDraft(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="compose-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40"
    >
      <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-[#13161C] border border-[#E6E8EC] dark:border-[#262B35] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 h-13 border-b border-[#E6E8EC] dark:border-[#242934]">
          <h2
            id="compose-modal-title"
            className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]"
          >
            {initial?.draftId
              ? 'Edit Draft'
              : initial?.isForward
              ? 'Forward Message'
              : initial?.inReplyTo
              ? 'Reply'
              : 'New Message'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close composer"
            className="p-1.5 rounded-md text-[#5A6170] hover:text-[#111318] hover:bg-[#F2F4F7] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] dark:hover:bg-[#1E222B] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSendSubmit} className="flex-1 flex flex-col overflow-hidden">
          {/* Header fields */}
          <div className="divide-y divide-[#ECEEF2] dark:divide-[#20242E] px-5 text-sm">
            <div className="flex items-center gap-3 py-2.5">
              <label
                htmlFor="compose-from"
                className="w-14 text-xs font-medium text-[#6B7280] dark:text-[#8E96A4] shrink-0"
              >
                From
              </label>
              <select
                id="compose-from"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="flex-1 bg-transparent text-xs font-medium text-[#111318] dark:text-[#ECEEF2] focus:outline-none"
              >
                {eligibleAccounts.map((acc) => (
                  <option
                    key={acc.id}
                    value={acc.id}
                    className="bg-white dark:bg-[#13161C] text-[#111318] dark:text-[#ECEEF2]"
                  >
                    {acc.displayName} &lt;{acc.email}&gt;
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-center gap-3 py-2.5">
              <label
                htmlFor="compose-to"
                className="w-14 text-xs font-medium text-[#6B7280] dark:text-[#8E96A4] shrink-0"
              >
                To
              </label>
              <input
                id="compose-to"
                type="text"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                placeholder="recipient@example.com"
                className="flex-1 bg-transparent text-sm text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#9DA4B2] focus:outline-none"
              />
              {!showCc && (
                <button
                  type="button"
                  onClick={() => setShowCc(true)}
                  className="text-xs font-medium text-[#6B7280] hover:text-[#111318] dark:text-[#8E96A4] dark:hover:text-[#ECEEF2] cursor-pointer"
                >
                  Cc
                </button>
              )}
            </div>

            {showCc && (
              <div className="flex items-center gap-3 py-2.5">
                <label
                  htmlFor="compose-cc"
                  className="w-14 text-xs font-medium text-[#6B7280] dark:text-[#8E96A4] shrink-0"
                >
                  Cc
                </label>
                <input
                  id="compose-cc"
                  type="text"
                  value={cc}
                  onChange={(e) => setCc(e.target.value)}
                  placeholder="team@example.com"
                  className="flex-1 bg-transparent text-sm text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#9DA4B2] focus:outline-none"
                />
              </div>
            )}

            <div className="flex items-center gap-3 py-2.5">
              <label
                htmlFor="compose-subject"
                className="w-14 text-xs font-medium text-[#6B7280] dark:text-[#8E96A4] shrink-0"
              >
                Subject
              </label>
              <input
                id="compose-subject"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Subject line"
                className="flex-1 bg-transparent text-sm font-medium text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#9DA4B2] focus:outline-none"
              />
            </div>
          </div>

          {/* Body */}
          <div className="flex-1 px-5 py-4 overflow-y-auto border-t border-[#ECEEF2] dark:border-[#20242E]">
            <textarea
              value={textBody}
              onChange={(e) => setTextBody(e.target.value)}
              placeholder="Write your message..."
              rows={10}
              className="w-full h-full min-h-[200px] bg-transparent text-[15px] leading-relaxed text-[#111318] dark:text-[#ECEEF2] placeholder:text-[#9DA4B2] focus:outline-none resize-none"
            />

            {attachments.length > 0 && (
              <div className="mt-3 pt-3 border-t border-[#ECEEF2] dark:border-[#20242E] space-y-1.5">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center justify-between text-xs text-[#5A6170] dark:text-[#9DA4B2]"
                  >
                    <span className="truncate">
                      {att.filename} ·{' '}
                      <span className="font-mono tabular-nums">{formatBytes(att.size)}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((item) => item.id !== att.id))
                      }
                      aria-label={`Remove ${att.filename}`}
                      className="p-1 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {error && (
            <div className="px-5 py-2 text-xs text-red-600 dark:text-red-400 bg-red-50/70 dark:bg-red-950/30 border-t border-red-200 dark:border-red-900/40">
              {error}
            </div>
          )}

          {/* Footer */}
          <div className="flex items-center justify-between gap-3 px-5 py-3 border-t border-[#E6E8EC] dark:border-[#242934] bg-[#F8F9FA] dark:bg-[#101318]">
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] hover:bg-[#ECEEF2] dark:hover:bg-[#1E222B] transition-colors cursor-pointer">
                <Paperclip className="w-3.5 h-3.5" />
                <span>Attach</span>
                <input type="file" multiple className="hidden" onChange={handleFileSelect} />
              </label>

              {canSaveDraftOnSelected && (
                <button
                  type="button"
                  onClick={handleDraftClick}
                  disabled={savingDraft}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] hover:bg-[#ECEEF2] dark:hover:bg-[#1E222B] transition-colors cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingDraft ? 'Saving...' : 'Save Draft'}</span>
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting || !canSendOnSelected}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>
                {isOffline ? 'Queue Send' : submitting ? 'Sending...' : 'Send Message'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
