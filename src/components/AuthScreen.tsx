import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';
import type { Organization, UserPublic } from '../../shared/types';
import { ApiError, api, setSessionToken } from '../lib/api';

interface AuthScreenProps {
  hasAnyOrganization: boolean;
  allowOrgRegistration: boolean;
  notice?: string | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onOpenLanding: (scrollToRegister?: boolean) => void;
  onAuthenticated: (payload: {
    user: UserPublic;
    organization: Organization;
    sessionId: string;
  }) => void;
}

export function AuthScreen({
  hasAnyOrganization,
  allowOrgRegistration,
  notice,
  darkMode,
  onToggleTheme,
  onOpenLanding,
  onAuthenticated,
}: AuthScreenProps) {
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaPrompted, setMfaPrompted] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingApprovalMsg, setPendingApprovalMsg] = useState<string | null>(null);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPendingApprovalMsg(null);
    setSubmitting(true);
    try {
      const res = await api.login({
        email: loginEmail.trim(),
        password: loginPassword,
        mfaCode: mfaPrompted ? mfaCode.trim() : undefined,
      });

      if (res.mfaRequired && !res.token) {
        setMfaPrompted(true);
        setSubmitting(false);
        return;
      }

      if (!res.token || !res.user || !res.organization || !res.sessionId) {
        throw new Error('Unexpected authentication response.');
      }

      setSessionToken(res.token);
      onAuthenticated({
        user: res.user,
        organization: res.organization,
        sessionId: res.sessionId,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.data?.pendingApproval) {
          setPendingApprovalMsg(err.message);
        } else {
          if (err.data?.mfaRequired) setMfaPrompted(true);
          setError(err.message);
        }
      } else {
        setError(err instanceof Error ? err.message : 'Sign-in failed.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen w-screen flex flex-col bg-[#F7F8FA] dark:bg-[#0D0F12] text-[#111318] dark:text-[#ECEEF2]">
      {/* Minimal Workspace Header */}
      <header className="h-14 px-6 flex items-center justify-between border-b border-[#E6E8EC] dark:border-[#1E222B] bg-white dark:bg-[#101318]">
        <span className="text-[15px] font-semibold tracking-tight text-[#111318] dark:text-[#ECEEF2] whitespace-nowrap shrink-0">
          Patralaya
        </span>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="p-2 rounded-md text-[#5A6170] hover:text-[#111318] hover:bg-[#F2F4F7] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] dark:hover:bg-[#1B1F27] transition-colors cursor-pointer"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      {/* Focused Employee & Admin Sign-In Viewport */}
      <main className="flex-1 flex flex-col items-center justify-center p-6">
        <div className="w-full max-w-[400px] space-y-5">
          <div className="space-y-1.5 text-center">
            <h1 className="text-xl font-semibold tracking-tight text-[#111318] dark:text-[#ECEEF2]">
              Sign in to your mailbox
            </h1>
            <p className="text-xs text-[#6B7280] dark:text-[#8E96A4]">
              Enter your work email and password to continue.
            </p>
          </div>

          <div className="rounded-xl bg-white dark:bg-[#13161C] border border-[#E6E8EC] dark:border-[#242934] p-6 space-y-4">
            {notice && (
              <div className="px-3.5 py-2.5 rounded-lg bg-[#F5F6F8] dark:bg-[#1A1E27] border border-[#DCE0E6] dark:border-[#2B3140] text-xs text-[#373D49] dark:text-[#D1D6E0]">
                {notice}
              </div>
            )}

            {!hasAnyOrganization && allowOrgRegistration && (
              <div className="px-3.5 py-2.5 rounded-lg bg-[#EEF2FB] dark:bg-[#172033] border border-[#C7D7F9] dark:border-[#263659] text-xs text-[#1E3A8A] dark:text-[#93C5FD]">
                No organization workspace has been set up yet.{' '}
                <button
                  type="button"
                  onClick={() => onOpenLanding(true)}
                  className="font-semibold underline underline-offset-2 cursor-pointer"
                >
                  Create your organization
                </button>
              </div>
            )}

            {pendingApprovalMsg && (
              <div className="px-3.5 py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
                {pendingApprovalMsg}
              </div>
            )}

            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1.5"
                >
                  Work Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1.5"
                >
                  Password
                </label>
                <input
                  id="login-password"
                  type="password"
                  required
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8] dark:focus:border-[#60A5FA]"
                />
              </div>

              {mfaPrompted && (
                <div>
                  <label
                    htmlFor="login-mfa"
                    className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1.5"
                  >
                    6-Digit Authenticator Code
                  </label>
                  <input
                    id="login-mfa"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9\s]{6,8}"
                    required
                    autoFocus
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    placeholder="000 000"
                    className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono tracking-widest bg-white dark:bg-[#0D0F12] border border-[#1D4ED8] dark:border-[#60A5FA] text-[#111318] dark:text-[#ECEEF2] focus:outline-none"
                  />
                </div>
              )}

              {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-lg text-sm font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-50 transition-colors cursor-pointer"
              >
                {submitting
                  ? 'Signing in...'
                  : mfaPrompted
                  ? 'Verify & Sign In'
                  : 'Sign In'}
              </button>
            </form>
          </div>

          {/* Subtle footer links — Create Organization link only shown when ALLOW_ORG_REGISTRATION is enabled */}
          <div className="text-center space-y-2 text-xs text-[#6B7280] dark:text-[#8E96A4]">
            {allowOrgRegistration && (
              <p>
                Setting up a new company workspace?{' '}
                <button
                  type="button"
                  onClick={() => onOpenLanding(true)}
                  className="font-medium text-[#1D4ED8] dark:text-[#60A5FA] hover:underline cursor-pointer"
                >
                  Create an organization
                </button>
              </p>
            )}
            <p>
              <button
                type="button"
                onClick={() => onOpenLanding(false)}
                className="hover:text-[#111318] dark:hover:text-[#ECEEF2] underline underline-offset-4 transition-colors cursor-pointer"
              >
                About Patralaya
              </button>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
