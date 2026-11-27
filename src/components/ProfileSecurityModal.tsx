import { Copy, KeyRound, Laptop, LogOut, ShieldCheck, ShieldOff, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Organization, UserPublic, UserSessionPublic } from '../../shared/types';
import { api } from '../lib/api';
import { formatFullDate } from '../lib/formatters';

interface ProfileSecurityModalProps {
  open: boolean;
  user: UserPublic;
  organization: Organization;
  isOffline: boolean;
  onClose: () => void;
  onUserUpdated: (user: UserPublic) => void;
  onSignOut: () => Promise<void>;
}

export function ProfileSecurityModal({
  open,
  user,
  organization,
  isOffline,
  onClose,
  onUserUpdated,
  onSignOut,
}: ProfileSecurityModalProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMessage, setPwMessage] = useState<string | null>(null);
  const [pwError, setPwError] = useState<string | null>(null);

  const [mfaSetup, setMfaSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const [sessions, setSessions] = useState<UserSessionPublic[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword('');
    setNewPassword('');
    setPwMessage(null);
    setPwError(null);
    setMfaSetup(null);
    setMfaCode('');
    setMfaError(null);

    if (!isOffline) {
      setLoadingSessions(true);
      api
        .listSessions()
        .then((res) => {
          setSessions(res.sessions.filter((s) => s.userId === user.id && !s.revokedAt));
        })
        .catch(() => {})
        .finally(() => setLoadingSessions(false));
    }
  }, [open, isOffline, user.id]);

  if (!open) return null;

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwMessage(null);
    setPwSaving(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPwMessage('Password updated.');
    } catch (err) {
      setPwError(err instanceof Error ? err.message : 'Could not update password.');
    } finally {
      setPwSaving(false);
    }
  }

  async function handleStartMfa() {
    setMfaError(null);
    setMfaBusy(true);
    try {
      const res = await api.setupMfa();
      setMfaSetup(res);
    } catch (err) {
      setMfaError(err instanceof Error ? err.message : 'Failed to initialize MFA.');
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleVerifyMfa(e: React.FormEvent) {
    e.preventDefault();
    setMfaError(null);
    setMfaBusy(true);
    try {
      const res = await api.verifyMfa(mfaCode.trim());
      onUserUpdated(res.user);
      setMfaSetup(null);
      setMfaCode('');
    } catch (err) {
      setMfaError(err instanceof Error ? err.message : 'Invalid authenticator code.');
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleDisableMfa() {
    setMfaError(null);
    setMfaBusy(true);
    try {
      const res = await api.disableMfa();
      onUserUpdated(res.user);
      setMfaSetup(null);
    } catch (err) {
      setMfaError(err instanceof Error ? err.message : 'Failed to disable MFA.');
    } finally {
      setMfaBusy(false);
    }
  }

  async function handleRevokeSession(id: string, isCurrent?: boolean) {
    try {
      await api.revokeSession(id);
      if (isCurrent) {
        await onSignOut();
      } else {
        setSessions((prev) => prev.filter((s) => s.id !== id));
      }
    } catch {
      // ignore
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-security-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45"
    >
      <div className="w-full max-w-xl rounded-xl bg-white dark:bg-[#13161C] border border-[#E6E8EC] dark:border-[#262B35] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-6 h-14 border-b border-[#E6E8EC] dark:border-[#242934] shrink-0">
          <div>
            <h2
              id="profile-security-title"
              className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]"
            >
              Account &amp; Security
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account modal"
            className="p-1.5 rounded-md text-[#5A6170] hover:text-[#111318] hover:bg-[#F2F4F7] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] dark:hover:bg-[#1E222B] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Identity Summary */}
          <div className="flex items-center justify-between gap-4 pb-5 border-b border-[#ECEEF2] dark:border-[#20242E]">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2] truncate">
                {user.name}
              </div>
              <div className="text-xs text-[#6B7280] dark:text-[#8E96A4] mt-0.5 flex flex-wrap items-center gap-x-2">
                <span className="font-mono">{user.email}</span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{user.role}</span>
                <span aria-hidden="true">·</span>
                <span>{organization.name}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#373D49] dark:text-[#D1D6E0] hover:text-red-600 hover:border-red-300 dark:hover:text-red-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>

          {/* Two-Factor Authentication (TOTP) */}
          <div className="pb-5 border-b border-[#ECEEF2] dark:border-[#20242E] space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                {user.mfaEnabled ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <ShieldOff className="w-4 h-4 text-[#6B7280] shrink-0" />
                )}
                <div>
                  <h3 className="text-xs font-semibold text-[#111318] dark:text-[#ECEEF2]">
                    Two-Factor Authentication (TOTP)
                  </h3>
                  <p className="text-xs text-[#6B7280] dark:text-[#8E96A4]">
                    {user.mfaEnabled
                      ? 'Active — required on every sign-in from an authenticator app.'
                      : 'Add a 6-digit authenticator code (Google Authenticator, 1Password, Authy).'}
                  </p>
                </div>
              </div>

              {user.mfaEnabled ? (
                <button
                  type="button"
                  disabled={mfaBusy || isOffline}
                  onClick={() => void handleDisableMfa()}
                  className="px-3 py-1.5 rounded-md text-xs font-medium border border-[#DCE0E6] dark:border-[#2A2F3A] text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Disable MFA
                </button>
              ) : !mfaSetup ? (
                <button
                  type="button"
                  disabled={mfaBusy || isOffline}
                  onClick={() => void handleStartMfa()}
                  className="px-3 py-1.5 rounded-md text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Enable MFA
                </button>
              ) : null}
            </div>

            {mfaSetup && (
              <form
                onSubmit={handleVerifyMfa}
                className="p-4 rounded-lg bg-[#F7F8FA] dark:bg-[#0F1217] border border-[#E6E8EC] dark:border-[#242934] space-y-3"
              >
                <p className="text-xs text-[#5A6170] dark:text-[#9DA4B2]">
                  Add this setup key manually in your authenticator app, then enter the generated 6-digit code below to activate.
                </p>
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-md bg-white dark:bg-[#15181F] border border-[#DCE0E6] dark:border-[#2A2F3A]">
                  <code className="text-xs font-mono tracking-wider text-[#111318] dark:text-[#ECEEF2] break-all">
                    {mfaSetup.secret}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(mfaSetup.secret).catch(() => {});
                      setCopiedSecret(true);
                      setTimeout(() => setCopiedSecret(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#1D4ED8] dark:text-[#60A5FA] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedSecret ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="Enter 6-digit code"
                    className="flex-1 px-3 py-2 rounded-md text-xs font-mono tracking-widest bg-white dark:bg-[#15181F] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                  />
                  <button
                    type="submit"
                    disabled={mfaBusy}
                    className="px-3.5 py-2 rounded-md text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Verify &amp; Activate
                  </button>
                </div>
              </form>
            )}

            {mfaError && <p className="text-xs text-red-600 dark:text-red-400">{mfaError}</p>}
          </div>

          {/* Change Password */}
          <form
            onSubmit={handleChangePassword}
            className="pb-5 border-b border-[#ECEEF2] dark:border-[#20242E] space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-semibold text-[#111318] dark:text-[#ECEEF2]">
              <KeyRound className="w-3.5 h-3.5 text-[#5A6170]" />
              <span>Change Personal Password</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Current password"
                className="px-3 py-2 rounded-md text-xs bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
              />
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (min 8 chars)"
                className="px-3 py-2 rounded-md text-xs bg-white dark:bg-[#0F1217] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div>
                {pwError && <p className="text-xs text-red-600 dark:text-red-400">{pwError}</p>}
                {pwMessage && (
                  <p className="text-xs text-emerald-700 dark:text-emerald-400">{pwMessage}</p>
                )}
              </div>
              <button
                type="submit"
                disabled={pwSaving || isOffline}
                className="px-3.5 py-1.5 rounded-md text-xs font-medium border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] hover:bg-[#F5F6F8] dark:hover:bg-[#1B1F27] disabled:opacity-45 cursor-pointer"
              >
                {pwSaving ? 'Updating...' : 'Update Password'}
              </button>
            </div>
          </form>

          {/* Active Sessions */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#111318] dark:text-[#ECEEF2]">
              <Laptop className="w-3.5 h-3.5 text-[#5A6170]" />
              <span>Your Active Devices</span>
            </div>
            {loadingSessions ? (
              <p className="text-xs text-[#6B7280] dark:text-[#8E96A4]">Loading sessions...</p>
            ) : sessions.length === 0 ? (
              <p className="text-xs text-[#6B7280] dark:text-[#8E96A4]">
                No active device records available offline.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEEF2] dark:divide-[#20242E] border-y border-[#ECEEF2] dark:border-[#20242E]">
                {sessions.map((sess) => (
                  <div
                    key={sess.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#111318] dark:text-[#ECEEF2]">
                        {sess.deviceName}
                        {sess.isCurrent && (
                          <span className="ml-2 text-[11px] font-medium text-[#1D4ED8] dark:text-[#60A5FA]">
                            Current session
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#8B92A2]">
                        {sess.ipAddress} · Last active {formatFullDate(sess.lastActiveAt)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isOffline}
                      onClick={() => void handleRevokeSession(sess.id, sess.isCurrent)}
                      className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
