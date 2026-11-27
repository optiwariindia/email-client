import { Building2, KeyRound, Moon, ShieldCheck, Sun } from 'lucide-react';
import { useState } from 'react';
import type { Organization, UserPublic } from '../../shared/types';
import { ApiError, api, setSessionToken } from '../lib/api';

interface AuthScreenProps {
  hasAnyOrganization: boolean;
  hasLegacyMailboxes: boolean;
  notice?: string | null;
  darkMode: boolean;
  onToggleTheme: () => void;
  onAuthenticated: (payload: {
    user: UserPublic;
    organization: Organization;
    sessionId: string;
  }) => void;
}

export function AuthScreen({
  hasAnyOrganization,
  hasLegacyMailboxes,
  notice,
  darkMode,
  onToggleTheme,
  onAuthenticated,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>(hasAnyOrganization ? 'login' : 'register');

  // Sign-in form
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaPrompted, setMfaPrompted] = useState(false);

  // Register organization form
  const [orgName, setOrgName] = useState('');
  const [orgDomain, setOrgDomain] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');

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

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setPendingApprovalMsg(null);
    setSubmitting(true);
    try {
      const res = await api.register({
        organizationName: orgName.trim(),
        domain: orgDomain.trim() || undefined,
        name: ownerName.trim(),
        email: ownerEmail.trim(),
        password: ownerPassword,
      });
      setSessionToken(res.token);
      onAuthenticated({
        user: res.user,
        organization: res.organization,
        sessionId: res.sessionId,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Organization registration failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen w-screen flex flex-col bg-[#F7F8FA] dark:bg-[#0D0F12] text-[#111318] dark:text-[#ECEEF2]">
      {/* Top minimal utility header */}
      <header className="h-14 px-6 flex items-center justify-between border-b border-[#E6E8EC] dark:border-[#1E222B] bg-white dark:bg-[#101318]">
        <div className="flex items-baseline gap-2">
          <span className="text-[15px] font-semibold tracking-tight text-[#111318] dark:text-[#ECEEF2]">
            Patralaya
          </span>
          <span className="text-xs text-[#6B7280] dark:text-[#8E96A4]">पत्रालय</span>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
          className="p-2 rounded-md text-[#5A6170] hover:text-[#111318] hover:bg-[#F2F4F7] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] dark:hover:bg-[#1B1F27] transition-colors cursor-pointer"
        >
          {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </header>

      {/* Main split workspace entry */}
      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-[920px] grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* Left editorial value proposition */}
          <div className="lg:col-span-6 space-y-5">
            <div className="space-y-2.5">
              <p className="text-xs font-medium tracking-wide uppercase text-[#1D4ED8] dark:text-[#60A5FA]">
                Shared Email Access &amp; Governance
              </p>
              <h1 className="text-2xl sm:text-[28px] font-semibold tracking-tight text-[#111318] dark:text-[#ECEEF2] leading-tight text-balance">
                Share email access, never email passwords.
              </h1>
              <p className="text-sm text-[#5A6170] dark:text-[#9DA4B2] leading-relaxed">
                Connect shared mailboxes like <span className="font-mono text-xs">sales@</span> or{' '}
                <span className="font-mono text-xs">support@</span> once. Assign granular permissions
                to individual employees and revoke access in seconds without changing mailbox passwords.
              </p>
            </div>

            <div className="pt-2 space-y-3 border-t border-[#E6E8EC] dark:border-[#1E222B]">
              <div className="flex items-start gap-3">
                <KeyRound className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-[#5A6170] dark:text-[#9DA4B2]">
                  <span className="font-semibold text-[#111318] dark:text-[#ECEEF2]">
                    Zero credential exposure.
                  </span>{' '}
                  IMAP and SMTP credentials remain encrypted on the server and are never sent to employee browsers.
                </div>
              </div>
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-[#5A6170] dark:text-[#9DA4B2]">
                  <span className="font-semibold text-[#111318] dark:text-[#ECEEF2]">
                    Granular permissions &amp; instant offboarding.
                  </span>{' '}
                  Control read, send, reply, forward, move, and delete per employee with full audit visibility.
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Building2 className="w-4 h-4 text-[#1D4ED8] dark:text-[#60A5FA] shrink-0 mt-0.5" />
                <div className="text-xs leading-relaxed text-[#5A6170] dark:text-[#9DA4B2]">
                  <span className="font-semibold text-[#111318] dark:text-[#ECEEF2]">
                    Works with any IMAP/SMTP provider.
                  </span>{' '}
                  Supports Google Workspace, Microsoft 365, Zoho, Fastmail, and self-hosted servers with offline sync.
                </div>
              </div>
            </div>
          </div>

          {/* Right auth card */}
          <div className="lg:col-span-6">
            <div className="rounded-xl bg-white dark:bg-[#13161C] border border-[#E6E8EC] dark:border-[#242934] shadow-sm overflow-hidden">
              {/* Mode switcher */}
              <div className="grid grid-cols-2 border-b border-[#E6E8EC] dark:border-[#242934] bg-[#F8F9FA] dark:bg-[#101318]">
                <button
                  type="button"
                  onClick={() => {
                    setMode('login');
                    setError(null);
                    setPendingApprovalMsg(null);
                  }}
                  className={`py-3 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'login'
                      ? 'bg-white dark:bg-[#13161C] text-[#111318] dark:text-[#ECEEF2] border-b-2 border-[#1D4ED8] dark:border-[#60A5FA]'
                      : 'text-[#6B7280] dark:text-[#8E96A4] hover:text-[#111318] dark:hover:text-[#ECEEF2]'
                  }`}
                >
                  Employee / Admin Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('register');
                    setError(null);
                    setPendingApprovalMsg(null);
                    setMfaPrompted(false);
                  }}
                  className={`py-3 text-xs font-semibold transition-colors cursor-pointer ${
                    mode === 'register'
                      ? 'bg-white dark:bg-[#13161C] text-[#111318] dark:text-[#ECEEF2] border-b-2 border-[#1D4ED8] dark:border-[#60A5FA]'
                      : 'text-[#6B7280] dark:text-[#8E96A4] hover:text-[#111318] dark:hover:text-[#ECEEF2]'
                  }`}
                >
                  Create Organization
                </button>
              </div>

              <div className="p-6">
                {notice && (
                  <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#F5F6F8] dark:bg-[#1A1E27] border border-[#DCE0E6] dark:border-[#2B3140] text-xs text-[#373D49] dark:text-[#D1D6E0]">
                    {notice}
                  </div>
                )}

                {hasLegacyMailboxes && !hasAnyOrganization && mode === 'register' && (
                  <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#EEF2FB] dark:bg-[#172033] border border-[#C7D7F9] dark:border-[#263659] text-xs text-[#1E3A8A] dark:text-[#93C5FD]">
                    Existing configured mailboxes detected on this server. Registering your Organization Owner account will automatically adopt them into your workspace.
                  </div>
                )}

                {pendingApprovalMsg && (
                  <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300">
                    {pendingApprovalMsg}
                  </div>
                )}

                {mode === 'login' ? (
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

                    {error && (
                      <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 px-4 rounded-lg text-sm font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {submitting
                        ? 'Signing in...'
                        : mfaPrompted
                        ? 'Verify & Sign In'
                        : 'Sign In to Patralaya'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="reg-org"
                          className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1"
                        >
                          Organization Name
                        </label>
                        <input
                          id="reg-org"
                          type="text"
                          required
                          minLength={2}
                          value={orgName}
                          onChange={(e) => setOrgName(e.target.value)}
                          placeholder="Acme Technologies"
                          className="w-full px-3 py-2 rounded-lg text-sm bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="reg-domain"
                          className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1"
                        >
                          Company Domain
                        </label>
                        <input
                          id="reg-domain"
                          type="text"
                          value={orgDomain}
                          onChange={(e) => setOrgDomain(e.target.value)}
                          placeholder="company.com"
                          className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="reg-owner-name"
                        className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1"
                      >
                        Administrator Full Name
                      </label>
                      <input
                        id="reg-owner-name"
                        type="text"
                        required
                        minLength={2}
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        placeholder="Priya Sharma"
                        className="w-full px-3 py-2 rounded-lg text-sm bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="reg-owner-email"
                        className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1"
                      >
                        Administrator Email
                      </label>
                      <input
                        id="reg-owner-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={ownerEmail}
                        onChange={(e) => setOwnerEmail(e.target.value)}
                        placeholder="priya@company.com"
                        className="w-full px-3 py-2 rounded-lg text-sm font-mono bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor="reg-owner-password"
                        className="block text-xs font-medium text-[#5A6170] dark:text-[#9DA4B2] mb-1"
                      >
                        Password (min 8 characters)
                      </label>
                      <input
                        id="reg-owner-password"
                        type="password"
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={ownerPassword}
                        onChange={(e) => setOwnerPassword(e.target.value)}
                        placeholder="Create a strong password"
                        className="w-full px-3 py-2 rounded-lg text-sm bg-white dark:bg-[#0D0F12] border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] focus:outline-none focus:border-[#1D4ED8]"
                      />
                    </div>

                    {error && (
                      <p className="text-xs text-red-600 dark:text-red-400">{error}</p>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-2.5 px-4 rounded-lg text-sm font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      {submitting ? 'Creating workspace...' : 'Create Organization Workspace'}
                    </button>
                  </form>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
