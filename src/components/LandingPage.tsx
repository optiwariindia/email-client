import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { Organization, UserPublic } from '../../shared/types';
import heroOfficeImg from '../assets/images/patralaya_hero_office_1795851785999.jpg';
import securityVaultImg from '../assets/images/patralaya_security_vault_1795851787256.jpg';
import { api, setSessionToken } from '../lib/api';

interface LandingPageProps {
  hasAnyOrganization: boolean;
  hasLegacyMailboxes: boolean;
  allowOrgRegistration: boolean;
  scrollToRegister?: boolean;
  onNavigateSignIn: () => void;
  onAuthenticated: (payload: {
    user: UserPublic;
    organization: Organization;
    sessionId: string;
  }) => void;
}

type PreviewPersonaId = 'sales' | 'support' | 'owner';

interface PreviewPersona {
  id: PreviewPersonaId;
  tabLabel: string;
  personName: string;
  roleTitle: string;
  credentialVisibility: string;
  serverConfigVisibility: string;
  mailboxes: {
    address: string;
    accessible: boolean;
    permissions: string;
    note: string;
  }[];
}

const PREVIEW_PERSONAS: PreviewPersona[] = [
  {
    id: 'sales',
    tabLabel: 'Rohan · Sales',
    personName: 'Rohan Mehta',
    roleTitle: 'Employee · Sales Team',
    credentialVisibility: 'Hidden in AES-256-GCM server vault',
    serverConfigVisibility: 'IMAP / SMTP hosts stripped from browser',
    mailboxes: [
      {
        address: 'sales@company.com',
        accessible: true,
        permissions: 'Read · Send · Reply · Forward · Draft',
        note: 'Full Representative preset',
      },
      {
        address: 'support@company.com',
        accessible: false,
        permissions: 'Not assigned',
        note: 'Invisible in sidebar and API',
      },
      {
        address: 'accounts@company.com',
        accessible: false,
        permissions: 'Not assigned',
        note: 'Invisible in sidebar and API',
      },
    ],
  },
  {
    id: 'support',
    tabLabel: 'Ananya · Support',
    personName: 'Ananya Verma',
    roleTitle: 'Employee · Customer Support',
    credentialVisibility: 'Hidden in AES-256-GCM server vault',
    serverConfigVisibility: 'IMAP / SMTP hosts stripped from browser',
    mailboxes: [
      {
        address: 'support@company.com',
        accessible: true,
        permissions: 'Read · Reply · Archive · Move · Attachments',
        note: 'Support Agent preset (delete disabled)',
      },
      {
        address: 'sales@company.com',
        accessible: false,
        permissions: 'Not assigned',
        note: 'Invisible in sidebar and API',
      },
      {
        address: 'accounts@company.com',
        accessible: false,
        permissions: 'Not assigned',
        note: 'Invisible in sidebar and API',
      },
    ],
  },
  {
    id: 'owner',
    tabLabel: 'Priya · Owner',
    personName: 'Priya Sharma',
    roleTitle: 'Organization Owner · Administrator',
    credentialVisibility: 'Encrypted at rest; never echoed back',
    serverConfigVisibility: 'Can configure IMAP/SMTP & test sockets',
    mailboxes: [
      {
        address: 'sales@company.com',
        accessible: true,
        permissions: 'All 10 permissions · Admin Console',
        note: 'Connected & audited',
      },
      {
        address: 'support@company.com',
        accessible: true,
        permissions: 'All 10 permissions · Admin Console',
        note: 'Connected & audited',
      },
      {
        address: 'accounts@company.com',
        accessible: true,
        permissions: 'All 10 permissions · Admin Console',
        note: 'Connected & audited',
      },
    ],
  },
];

export function LandingPage({
  hasAnyOrganization,
  hasLegacyMailboxes,
  allowOrgRegistration,
  scrollToRegister,
  onNavigateSignIn,
  onAuthenticated,
}: LandingPageProps) {
  const [selectedPersonaId, setSelectedPersonaId] = useState<PreviewPersonaId>('sales');
  const [officeImgError, setOfficeImgError] = useState(false);
  const [vaultImgError, setVaultImgError] = useState(false);

  const [orgName, setOrgName] = useState('');
  const [orgDomain, setOrgDomain] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activePersona =
    PREVIEW_PERSONAS.find((p) => p.id === selectedPersonaId) ?? PREVIEW_PERSONAS[0];

  useEffect(() => {
    if (scrollToRegister && allowOrgRegistration) {
      const el = document.getElementById('create-organization');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [scrollToRegister, allowOrgRegistration]);

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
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
    <div className="min-h-screen w-full bg-white text-[#0F172A] flex flex-col">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white/92 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="/landing"
            onClick={(e) => {
              e.preventDefault();
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            className="font-display text-xl font-semibold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0"
          >
            Patralaya
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
          >
            <a
              href="#capabilities"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#comparison"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              Why Patralaya
            </a>
            <a
              href="#workflow"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              How It Works
            </a>
            <a
              href="#security"
              className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
            >
              Security
            </a>
            {allowOrgRegistration && (
              <a
                href="#create-organization"
                className="hover:text-[#0F172A] transition-colors whitespace-nowrap shrink-0"
              >
                Create Workspace
              </a>
            )}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={onNavigateSignIn}
              className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#0F172A] hover:bg-slate-800 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero Section — Airy Daylight Wash + Interactive Access Isolation Preview */}
        <section className="relative border-b border-slate-200/80 bg-[radial-gradient(ellipse_at_top,#EAF2FF_0%,#F8FBFF_45%,#FFFFFF_82%)]">
          <div className="max-w-6xl mx-auto px-6 pt-16 pb-16 lg:pt-24 lg:pb-24">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-stretch">
              {/* Left Narrative Column */}
              <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                <div className="text-xs font-medium tracking-wide text-[#1D4ED8]">
                  Patralaya (पत्रालय) · Shared Email Access &amp; Governance
                </div>

                <h1 className="font-display text-[clamp(2.35rem,4.1vw,3.55rem)] font-semibold tracking-tight leading-[1.06] text-[#0F172A] text-balance">
                  Share company email access, never the password.
                </h1>

                <p className="text-[16px] leading-[1.7] text-slate-600 max-w-[56ch]">
                  Connect shared accounts such as{' '}
                  <span className="font-mono text-[13.5px] text-slate-800">sales@</span>,{' '}
                  <span className="font-mono text-[13.5px] text-slate-800">support@</span>, and{' '}
                  <span className="font-mono text-[13.5px] text-slate-800">accounts@</span> once
                  over standard IMAP and SMTP. Give every employee their own login with exact
                  mailbox permissions—and revoke access in a single click when someone moves on.
                </p>

                <div className="pt-2 flex flex-wrap items-center gap-5">
                  {allowOrgRegistration ? (
                    <a
                      href="#create-organization"
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white shadow-[0_8px_24px_-10px_rgba(29,78,216,0.55)] transition-colors whitespace-nowrap shrink-0"
                    >
                      <span>Create Organization</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={onNavigateSignIn}
                      className="inline-flex items-center gap-2 px-5 py-3 rounded-lg text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white shadow-[0_8px_24px_-10px_rgba(29,78,216,0.55)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <span>Sign In to Workspace</span>
                      <ArrowRight className="w-4 h-4 shrink-0" />
                    </button>
                  )}

                  {allowOrgRegistration && (
                    <button
                      type="button"
                      onClick={onNavigateSignIn}
                      className="text-sm font-medium text-slate-700 hover:text-[#0F172A] underline underline-offset-4 decoration-slate-300 hover:decoration-slate-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      Employee sign in
                    </button>
                  )}
                </div>

                {/* Grounded Architecture Facts Strip */}
                <div className="pt-6 border-t border-slate-200/90 grid grid-cols-3 gap-6">
                  <div>
                    <div className="font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
                      0
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Passwords shared with staff
                    </div>
                  </div>
                  <div>
                    <div className="font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
                      10
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Per-mailbox permissions
                    </div>
                  </div>
                  <div>
                    <div className="font-mono text-lg font-semibold tabular-nums text-[#0F172A]">
                      &lt; 1s
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      Employee offboarding
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Interactive Role & Mailbox Isolation Preview */}
              <div className="lg:col-span-6 flex">
                <div className="w-full rounded-2xl bg-white border border-slate-200/90 shadow-[0_20px_50px_-24px_rgba(15,23,42,0.14)] p-6 sm:p-7 flex flex-col justify-between">
                  <div>
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-4 border-b border-slate-100">
                      <div>
                        <div className="text-sm font-semibold text-[#0F172A]">
                          Interactive Access Scope Preview
                        </div>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Select a team member to inspect what their browser receives.
                        </p>
                      </div>
                    </div>

                    {/* Interactive Segmented Selector */}
                    <div
                      role="tablist"
                      aria-label="Preview employee role"
                      className="mt-4 grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#F3F6FB] border border-slate-200/70"
                    >
                      {PREVIEW_PERSONAS.map((persona) => {
                        const isSelected = persona.id === activePersona.id;
                        return (
                          <button
                            key={persona.id}
                            type="button"
                            role="tab"
                            aria-selected={isSelected}
                            onClick={() => setSelectedPersonaId(persona.id)}
                            className={`px-2.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap truncate cursor-pointer ${
                              isSelected
                                ? 'bg-white text-[#0F172A] shadow-xs border border-slate-200/80'
                                : 'text-slate-600 hover:text-[#0F172A]'
                            }`}
                          >
                            {persona.tabLabel}
                          </button>
                        );
                      })}
                    </div>

                    {/* Active Persona Header */}
                    <div className="mt-5 flex items-baseline justify-between gap-4">
                      <div className="text-sm font-semibold text-[#0F172A]">
                        {activePersona.personName}
                      </div>
                      <div className="text-xs text-slate-500">{activePersona.roleTitle}</div>
                    </div>

                    {/* Mailbox Visibility Rows */}
                    <div className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
                      {activePersona.mailboxes.map((mb) => (
                        <div key={mb.address} className="py-3.5 flex flex-col gap-1">
                          <div className="flex items-center justify-between gap-3">
                            <span
                              className={`font-mono text-xs font-medium ${
                                mb.accessible ? 'text-[#0F172A]' : 'text-slate-400 line-through'
                              }`}
                            >
                              {mb.address}
                            </span>
                            <span
                              className={`text-[11px] font-medium whitespace-nowrap ${
                                mb.accessible ? 'text-[#047857]' : 'text-slate-400'
                              }`}
                            >
                              {mb.accessible ? 'Authorized' : 'Hidden'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span
                              className={
                                mb.accessible
                                  ? 'text-[#1D4ED8] font-medium'
                                  : 'text-slate-400'
                              }
                            >
                              {mb.permissions}
                            </span>
                            <span className="text-[11px] text-slate-500">{mb.note}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Server Vault Readout Footer */}
                  <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-[#F8FAFD] -mx-6 -mb-6 sm:-mx-7 sm:-mb-7 px-6 sm:px-7 py-4 rounded-b-2xl">
                    <div>
                      <div className="text-[11px] font-medium text-slate-500">
                        Mailbox Password
                      </div>
                      <div className="text-slate-800 font-medium mt-0.5">
                        {activePersona.credentialVisibility}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] font-medium text-slate-500">
                        Protocol Settings
                      </div>
                      <div className="text-slate-800 font-medium mt-0.5">
                        {activePersona.serverConfigVisibility}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Editorial Team Showcase + Before vs. After Comparison */}
        <section id="comparison" className="bg-[#F6F9FD] border-b border-slate-200/80">
          <div className="max-w-6xl mx-auto px-6 py-20 lg:py-24 space-y-12">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
              {/* Sunlit Editorial Photography */}
              <div className="lg:col-span-6">
                <div className="h-full min-h-[280px] rounded-2xl overflow-hidden border border-slate-200/90 bg-white">
                  {!officeImgError ? (
                    <img
                      src={heroOfficeImg}
                      alt="Modern business team collaborating in a bright daylight office using Patralaya"
                      referrerPolicy="no-referrer"
                      onError={() => setOfficeImgError(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full min-h-[280px] bg-gradient-to-br from-[#EEF5FF] via-white to-[#F1F5F9] flex flex-col items-center justify-center p-8 text-center">
                      <ShieldCheck className="w-8 h-8 text-[#1D4ED8] mb-3" />
                      <div className="text-sm font-semibold text-[#0F172A]">
                        Centralized Team Correspondence
                      </div>
                      <p className="text-xs text-slate-500 mt-1 max-w-xs">
                        One secure workspace for sales, support, billing, and operations teams.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Plain-Language Before vs With Patralaya */}
              <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
                <div className="space-y-2.5">
                  <div className="text-xs font-medium text-[#1D4ED8]">
                    Why teams move off shared Outlook &amp; Thunderbird logins
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0F172A] text-balance">
                    Keep your existing email provider. Upgrade how your team accesses it.
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-600">
                    Patralaya works directly with Google Workspace, Microsoft 365, Zoho Mail,
                    Fastmail, and self-hosted IMAP/SMTP servers—without migrating domains or
                    changing MX records.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 pt-2">
                  <div className="bg-white rounded-xl border border-slate-200/90 p-5 space-y-3">
                    <div className="text-xs font-semibold text-slate-500">
                      Traditional shared clients
                    </div>
                    <ul className="space-y-2.5 text-xs leading-relaxed text-slate-600">
                      <li>Mailbox passwords typed on every employee laptop and phone.</li>
                      <li>Departure forces password resets across the entire team.</li>
                      <li>No visibility into which staff member sent or deleted an email.</li>
                    </ul>
                  </div>

                  <div className="bg-white rounded-xl border border-[#BFDBFE] p-5 space-y-3">
                    <div className="text-xs font-semibold text-[#1D4ED8]">
                      With Patralaya
                    </div>
                    <ul className="space-y-2.5 text-xs leading-relaxed text-slate-700">
                      <li>Credentials stay encrypted on the server; staff use individual logins.</li>
                      <li>One-click offboarding revokes sessions instantly with zero disruption.</li>
                      <li>Every send, reply, archive, and denied attempt is logged per employee.</li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Core Capabilities — Asymmetric Light Bento Grid */}
        <section id="capabilities" className="bg-white border-b border-slate-200/80">
          <div className="max-w-6xl mx-auto px-6 py-20 lg:py-24 space-y-10">
            <div className="max-w-2xl space-y-2.5">
              <div className="text-xs font-medium text-[#1D4ED8]">Core Capabilities</div>
              <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0F172A] text-balance">
                Purpose-built governance for shared business mailboxes
              </h2>
              <p className="text-sm leading-relaxed text-slate-600">
                Every control is enforced server-side before an IMAP or SMTP socket is ever opened.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <article className="lg:col-span-7 p-7 rounded-2xl bg-[#F5F9FF] border border-[#DBEAFE] space-y-3">
                <h3 className="text-base font-semibold text-[#0F172A]">
                  01. Zero Credential Exposure
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Administrators enter IMAP and SMTP settings once inside the Admin Console.
                  Passwords are encrypted at rest with AES-256-GCM and never leave the server.
                  Non-admin users never receive server hostnames, ports, usernames, or secrets in
                  network responses.
                </p>
                <div className="pt-2 text-xs text-slate-500">
                  Google Workspace · Microsoft 365 · Zoho Mail · Fastmail · Self-Hosted IMAP/SMTP
                </div>
              </article>

              <article className="lg:col-span-5 p-7 rounded-2xl bg-white border border-slate-200/90 space-y-3">
                <h3 className="text-base font-semibold text-[#0F172A]">
                  02. Scoped Mailbox Access
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Employees start deny-by-default with zero mailbox visibility. Assign sales staff
                  strictly to <span className="font-mono text-xs text-slate-800">sales@</span> and
                  support staff strictly to{' '}
                  <span className="font-mono text-xs text-slate-800">support@</span>, while owners
                  and administrators oversee all accounts centrally.
                </p>
              </article>

              <article className="lg:col-span-5 p-7 rounded-2xl bg-white border border-slate-200/90 space-y-3">
                <h3 className="text-base font-semibold text-[#0F172A]">
                  03. Granular Permissions
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Apply presets—Read Only, Support Agent, Full Representative, or Mailbox Manager—or
                  toggle 10 individual permissions per employee and mailbox. Changes take effect on
                  the very next request with no re-login required.
                </p>
              </article>

              <article className="lg:col-span-7 p-7 rounded-2xl bg-[#F5F9FF] border border-[#DBEAFE] space-y-3">
                <h3 className="text-base font-semibold text-[#0F172A]">
                  04. One-Click Offboarding &amp; Individual Audit Trails
                </h3>
                <p className="text-sm leading-relaxed text-slate-600">
                  Offboard departing team members in one click: all active sessions are revoked and
                  mailbox assignments are disabled immediately, without touching the shared mailbox
                  password. Export CSV audit logs attributing every outgoing message, reply, delete,
                  and unauthorized attempt to the exact employee.
                </p>
              </article>
            </div>
          </div>
        </section>

        {/* How It Works & Security Architecture */}
        <section id="workflow" className="bg-[#FAFCFF] border-b border-slate-200/80">
          <div className="max-w-6xl mx-auto px-6 py-20 lg:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
            {/* Left: 4-step workflow */}
            <div className="lg:col-span-6 space-y-6">
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#1D4ED8]">How It Works</div>
                <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0F172A] text-balance">
                  From setup to daily team operations in minutes
                </h2>
                <p className="text-sm text-slate-600">
                  No desktop mail client installation or password distribution on employee devices.
                </p>
              </div>

              <ol className="divide-y divide-slate-200/80 border-y border-slate-200/80">
                <li className="py-5 flex gap-4">
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#1D4ED8] pt-0.5 shrink-0">
                    01
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">
                      Connect shared mailboxes once
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Add IMAP and SMTP settings in Admin Console, validate live TLS connections,
                      and lock credentials in the encrypted vault.
                    </p>
                  </div>
                </li>
                <li className="py-5 flex gap-4">
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#1D4ED8] pt-0.5 shrink-0">
                    02
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">
                      Create individual employee accounts
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Provision each employee with their own Patralaya credentials and optional
                      authenticator-app TOTP two-factor authentication.
                    </p>
                  </div>
                </li>
                <li className="py-5 flex gap-4">
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#1D4ED8] pt-0.5 shrink-0">
                    03
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">
                      Assign per-mailbox permissions
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Choose exactly which mailboxes each employee sees and whether they can read,
                      send, reply, forward, archive, or delete.
                    </p>
                  </div>
                </li>
                <li className="py-5 flex gap-4">
                  <span className="font-mono text-xs font-semibold tabular-nums text-[#1D4ED8] pt-0.5 shrink-0">
                    04
                  </span>
                  <div>
                    <div className="text-sm font-semibold text-[#0F172A]">
                      Monitor devices, export audits, offboard cleanly
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-600">
                      Require admin approval for new devices, enforce office IP allowlists, export
                      CSV audit trails, and revoke access anytime.
                    </p>
                  </div>
                </li>
              </ol>
            </div>

            {/* Right: Security Visual & Technical Specifications */}
            <div id="security" className="lg:col-span-6 space-y-6">
              <div className="rounded-2xl overflow-hidden border border-slate-200/90 bg-white aspect-[4/3] max-h-[260px] w-full">
                {!vaultImgError ? (
                  <img
                    src={securityVaultImg}
                    alt="Minimalist frosted glass and brushed aluminum architectural security vault illustration"
                    referrerPolicy="no-referrer"
                    onError={() => setVaultImgError(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-[#F0F6FF] via-white to-slate-100 flex flex-col items-center justify-center p-6 text-center">
                    <Lock className="w-7 h-7 text-[#1D4ED8] mb-2" />
                    <div className="text-sm font-semibold text-[#0F172A]">
                      Server-Side AES-256-GCM Vault
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#1D4ED8]">Security &amp; Deployment</div>
                <h2 className="font-display text-2xl font-semibold tracking-tight text-[#0F172A]">
                  Hardened from browser sandbox to container runtime
                </h2>
              </div>

              <dl className="divide-y divide-slate-200/80 border-y border-slate-200/80 text-xs">
                <div className="py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <dt className="font-semibold text-[#0F172A]">Credential Vault</dt>
                  <dd className="sm:col-span-2 text-slate-600">
                    AES-256-GCM encryption at rest, scrypt password hashing, and in-memory Bearer
                    session tokens never written to browser storage.
                  </dd>
                </div>
                <div className="py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <dt className="font-semibold text-[#0F172A]">Safe Email Rendering</dt>
                  <dd className="sm:col-span-2 text-slate-600">
                    HTML messages are sanitized with DOMPurify and isolated in sandboxed iframes
                    with remote tracking images blocked by default.
                  </dd>
                </div>
                <div className="py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <dt className="font-semibold text-[#0F172A]">Offline Resilience</dt>
                  <dd className="sm:col-span-2 text-slate-600">
                    IndexedDB caching and an offline outbox reconcile automatically on reconnect,
                    and wipe cleanly on sign-out or employee switch.
                  </dd>
                </div>
                <div className="py-3.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <dt className="font-semibold text-[#0F172A]">Distroless Container</dt>
                  <dd className="sm:col-span-2 text-slate-600">
                    Production Docker Compose runs compiled JavaScript on a shell-free, read-only,
                    non-root Distroless Node.js image backed by MongoDB 7.
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        </section>

        {/* Create Organization Section — strictly hidden when ALLOW_ORG_REGISTRATION=false */}
        {allowOrgRegistration && (
          <section
            id="create-organization"
            className="bg-[linear-gradient(180deg,#F2F7FF_0%,#FFFFFF_100%)] border-b border-slate-200/80"
          >
            <div className="max-w-6xl mx-auto px-6 py-20 lg:py-24">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
                <div className="lg:col-span-5 space-y-4">
                  <div className="text-xs font-medium text-[#1D4ED8]">Get Started</div>
                  <h2 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-[#0F172A] text-balance">
                    Create your organization workspace
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-600">
                    Register the initial Organization Owner account to connect your shared mailboxes,
                    add team members, and configure access policies.
                  </p>
                  {hasLegacyMailboxes && !hasAnyOrganization && (
                    <div className="p-4 rounded-xl bg-white border border-[#BFDBFE] text-xs leading-relaxed text-[#1E3A8A]">
                      Existing configured mailboxes were detected on this server. Completing
                      registration will automatically adopt them into your new organization.
                    </div>
                  )}
                  <p className="text-xs text-slate-500 pt-1">
                    Already have an employee account?{' '}
                    <button
                      type="button"
                      onClick={onNavigateSignIn}
                      className="font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                    >
                      Sign in to your mailbox
                    </button>
                  </p>
                </div>

                <div className="lg:col-span-7">
                  <form
                    onSubmit={handleRegisterSubmit}
                    className="p-6 sm:p-8 rounded-2xl bg-white border border-slate-200/90 shadow-[0_16px_44px_-24px_rgba(15,23,42,0.12)] space-y-4"
                  >
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="landing-org-name"
                          className="block text-xs font-medium text-slate-600 mb-1.5"
                        >
                          Organization Name
                        </label>
                        <input
                          id="landing-org-name"
                          type="text"
                          required
                          minLength={2}
                          value={orgName}
                          onChange={(e) => setOrgName(e.target.value)}
                          placeholder="Acme Technologies"
                          className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-white border border-slate-300 text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="landing-org-domain"
                          className="block text-xs font-medium text-slate-600 mb-1.5"
                        >
                          Company Domain
                        </label>
                        <input
                          id="landing-org-domain"
                          type="text"
                          value={orgDomain}
                          onChange={(e) => setOrgDomain(e.target.value)}
                          placeholder="company.com"
                          className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono bg-white border border-slate-300 text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label
                          htmlFor="landing-owner-name"
                          className="block text-xs font-medium text-slate-600 mb-1.5"
                        >
                          Administrator Full Name
                        </label>
                        <input
                          id="landing-owner-name"
                          type="text"
                          required
                          minLength={2}
                          value={ownerName}
                          onChange={(e) => setOwnerName(e.target.value)}
                          placeholder="Priya Sharma"
                          className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-white border border-slate-300 text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="landing-owner-email"
                          className="block text-xs font-medium text-slate-600 mb-1.5"
                        >
                          Administrator Email
                        </label>
                        <input
                          id="landing-owner-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={ownerEmail}
                          onChange={(e) => setOwnerEmail(e.target.value)}
                          placeholder="priya@company.com"
                          className="w-full px-3.5 py-2.5 rounded-lg text-sm font-mono bg-white border border-slate-300 text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                        />
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="landing-owner-password"
                        className="block text-xs font-medium text-slate-600 mb-1.5"
                      >
                        Password (minimum 8 characters)
                      </label>
                      <input
                        id="landing-owner-password"
                        type="password"
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={ownerPassword}
                        onChange={(e) => setOwnerPassword(e.target.value)}
                        placeholder="Create a strong password"
                        className="w-full px-3.5 py-2.5 rounded-lg text-sm bg-white border border-slate-300 text-[#0F172A] placeholder:text-slate-400 focus:outline-none focus:border-[#1D4ED8] focus:ring-2 focus:ring-[#1D4ED8]/15"
                      />
                    </div>

                    {error && <p className="text-xs font-medium text-red-600">{error}</p>}

                    <div className="pt-1">
                      <button
                        type="submit"
                        disabled={submitting}
                        className="w-full sm:w-auto px-6 py-2.5 rounded-lg text-sm font-semibold bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                      >
                        {submitting ? 'Creating workspace...' : 'Create Organization Workspace'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            </div>
          </section>
        )}
      </main>

      {/* Quiet Light Footer */}
      <footer className="bg-white">
        <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex items-center gap-2">
            <span className="font-display font-semibold text-sm text-[#0F172A]">Patralaya</span>
            <span aria-hidden="true">·</span>
            <span>Secure Shared Email Access &amp; Management</span>
          </div>
          <div className="flex flex-wrap items-center gap-5">
            <a href="#capabilities" className="hover:text-[#0F172A] transition-colors">
              Capabilities
            </a>
            <a href="#workflow" className="hover:text-[#0F172A] transition-colors">
              How It Works
            </a>
            <a href="#security" className="hover:text-[#0F172A] transition-colors">
              Security
            </a>
            <button
              type="button"
              onClick={onNavigateSignIn}
              className="font-medium text-[#0F172A] hover:text-[#1D4ED8] transition-colors cursor-pointer"
            >
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
