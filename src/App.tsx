import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AttachmentMeta,
  AuthBootstrapResponse,
  FolderCounts,
  FolderKey,
  MailAccountPublic,
  MailMessage,
  MailboxPermission,
  Organization,
  SyncMutation,
  UserPublic,
} from '../shared/types';
import { AdminConsole, type AdminTabKey } from './components/AdminConsole';
import { AuthScreen } from './components/AuthScreen';
import { ComposeModal, type ComposeInitialState } from './components/ComposeModal';
import { LandingPage } from './components/LandingPage';
import { MessageList } from './components/MessageList';
import { MessageReader } from './components/MessageReader';
import { ProfileSecurityModal } from './components/ProfileSecurityModal';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import {
  ApiError,
  OfflineError,
  UnauthorizedError,
  api,
  isEffectivelyOffline,
  setSessionToken,
  setSimulatedOffline,
} from './lib/api';
import { generateId } from './lib/id';
import { offlineDb } from './lib/offlineDb';

function computeCounts(messages: MailMessage[], activeAccountId: string | 'all'): FolderCounts {
  const counts: FolderCounts = {
    inbox: 0,
    inboxUnread: 0,
    starred: 0,
    sent: 0,
    drafts: 0,
    archive: 0,
    trash: 0,
  };
  for (const m of messages) {
    if (activeAccountId !== 'all' && m.accountId !== activeAccountId) continue;
    if (m.folder === 'inbox') {
      counts.inbox += 1;
      if (!m.isRead) counts.inboxUnread += 1;
    } else if (m.folder === 'sent') {
      counts.sent += 1;
    } else if (m.folder === 'drafts') {
      counts.drafts += 1;
    } else if (m.folder === 'archive') {
      counts.archive += 1;
    } else if (m.folder === 'trash') {
      counts.trash += 1;
    }
    if (m.isStarred && m.folder !== 'trash') {
      counts.starred += 1;
    }
  }
  return counts;
}

function accountHasPermission(
  acc: MailAccountPublic | undefined,
  perm: MailboxPermission
): boolean {
  if (!acc) return false;
  if (acc.status === 'disconnected') return false;
  if (!acc.assignedPermissions) return true;
  return acc.assignedPermissions.includes(perm);
}

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = window.localStorage.getItem('patralaya-theme');
    if (saved === 'dark') return true;
    if (saved === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  const [browserOffline, setBrowserOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );
  const [simulatedOfflineState, setSimulatedOfflineState] = useState(false);
  const isOffline = browserOffline || simulatedOfflineState;

  // Auth & multi-tenant state
  const [bootstrapping, setBootstrapping] = useState(true);
  const [bootstrapInfo, setBootstrapInfo] = useState<AuthBootstrapResponse | null>(null);
  const [currentUser, setCurrentUser] = useState<UserPublic | null>(null);
  const [currentOrg, setCurrentOrg] = useState<Organization | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [publicPage, setPublicPage] = useState<'signin' | 'landing'>(() => {
    if (typeof window === 'undefined') return 'signin';
    const p = window.location.pathname.toLowerCase();
    return p === '/landing' || p === '/about' || p === '/register' ? 'landing' : 'signin';
  });
  const [scrollToRegister, setScrollToRegister] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.location.pathname.toLowerCase() === '/register' ||
      window.location.hash === '#create-organization'
    );
  });

  // Sync browser back/forward between Sign-In and Landing Page
  useEffect(() => {
    const onPopState = () => {
      const p = window.location.pathname.toLowerCase();
      setPublicPage(p === '/landing' || p === '/about' || p === '/register' ? 'landing' : 'signin');
      setScrollToRegister(p === '/register' || window.location.hash === '#create-organization');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigatePublicPage = useCallback((page: 'signin' | 'landing', focusRegister = false) => {
    setPublicPage(page);
    setScrollToRegister(focusRegister);
    if (typeof window !== 'undefined') {
      const targetUrl =
        page === 'landing'
          ? focusRegister
            ? '/landing#create-organization'
            : '/landing'
          : '/';
      window.history.pushState({}, '', targetUrl);
      if (!focusRegister) window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Workspace view: 'mail' vs 'admin'
  const [workspaceView, setWorkspaceView] = useState<'mail' | 'admin'>('mail');
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTabKey>('overview');

  // Mail state
  const [accounts, setAccounts] = useState<MailAccountPublic[]>([]);
  const [activeAccountId, setActiveAccountId] = useState<string | 'all'>('all');
  const [messages, setMessages] = useState<MailMessage[]>([]);
  const [pendingMutations, setPendingMutations] = useState<SyncMutation[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  const [activeFolder, setActiveFolder] = useState<FolderKey>('inbox');
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'unread'>('all');

  const [loadingMail, setLoadingMail] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Modals
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeInitial, setComposeInitial] = useState<ComposeInitialState | null>(null);
  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);

  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      window.localStorage.setItem('patralaya-theme', 'dark');
    } else {
      root.classList.remove('dark');
      window.localStorage.setItem('patralaya-theme', 'light');
    }
  }, [darkMode]);

  // Register lightweight Service Worker for offline shell caching
  useEffect(() => {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  // Listen to real browser online/offline events
  useEffect(() => {
    const onOnline = () => setBrowserOffline(false);
    const onOffline = () => setBrowserOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Force sign-out & wipe IndexedDB cache (tenant/employee isolation on shared browsers)
  const forceLocalSignOut = useCallback(async (reason?: string) => {
    setSessionToken(null);
    setCurrentUser(null);
    setCurrentOrg(null);
    setAccounts([]);
    setMessages([]);
    setPendingMutations([]);
    setSelectedMessageId(null);
    setWorkspaceView('mail');
    setComposeOpen(false);
    setSyncModalOpen(false);
    setProfileModalOpen(false);
    if (reason) setAuthNotice(reason);
    try {
      await offlineDb.clearAll();
    } catch {
      // ignore cache clear error
    }
    try {
      const info = await api.bootstrap();
      setBootstrapInfo(info);
    } catch {
      // ignore
    }
  }, []);

  const handleSignOut = useCallback(async () => {
    if (!isEffectivelyOffline()) {
      try {
        await api.logout();
      } catch {
        // proceed with local sign-out even if already revoked
      }
    }
    await forceLocalSignOut('You have signed out. Local offline cache was cleared.');
  }, [forceLocalSignOut]);

  // Initial bootstrap check
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const info = await api.bootstrap();
        if (!mounted) return;
        setBootstrapInfo(info);
        if (info.authenticated && info.user && info.organization) {
          setCurrentUser(info.user);
          setCurrentOrg(info.organization);
        }
      } catch {
        // Offline at startup — show auth screen cleanly
      } finally {
        if (mounted) setBootstrapping(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  const syncWithServer = useCallback(
    async (opts: { silent?: boolean; triggerImap?: boolean; userOverride?: UserPublic } = {}) => {
      const activeUser = opts.userOverride || currentUser;
      if (!activeUser) return;
      if (isEffectivelyOffline()) {
        if (!opts.silent) showToast('Offline — changes stay queued in IndexedDB');
        return;
      }

      setIsSyncing(true);
      try {
        // Enforce IndexedDB user isolation: wipe cache if cached user differs
        const cachedOwner = await offlineDb.getMeta<string>('cacheUserId');
        if (cachedOwner && cachedOwner !== activeUser.id) {
          await offlineDb.clearAll();
        }
        await offlineDb.setMeta('cacheUserId', activeUser.id);

        // 1. Flush pending offline mutation queue FIFO
        const queue = await offlineDb.getPendingMutations();
        if (queue.length > 0) {
          const batchRes = await api.syncBatch(queue);
          if (batchRes.appliedIds.length > 0) {
            await offlineDb.removeMutations(batchRes.appliedIds);
          }
          for (const fail of batchRes.failed) {
            await offlineDb.updateMutationError(fail.id, fail.error);
          }
          if (batchRes.updatedMessages.length > 0) {
            await offlineDb.putMessages(batchRes.updatedMessages);
          }
          const remaining = await offlineDb.getPendingMutations();
          setPendingMutations(remaining);
          if (!opts.silent && batchRes.appliedIds.length > 0) {
            showToast(
              `Synced ${batchRes.appliedIds.length} queued ${
                batchRes.appliedIds.length === 1 ? 'change' : 'changes'
              }`
            );
          }
        }

        // 2. Pull authorized mailboxes for this user
        const accRes = await api.listAccounts();
        await offlineDb.replaceAccounts(accRes.accounts);
        setAccounts(accRes.accounts);

        // 3. Optionally trigger remote IMAP pull on connected mailboxes
        if (opts.triggerImap) {
          for (const acc of accRes.accounts) {
            if (acc.mode === 'imap_smtp' && acc.status !== 'disconnected') {
              try {
                await api.syncAccount(acc.id);
              } catch {
                // Keep syncing remaining accounts even if one IMAP host errors
              }
            }
          }
        }

        // 4. Pull authorized messages and mirror to IndexedDB
        const msgRes = await api.listMessages({ folder: 'all', limit: 400 });
        const allowedIds = new Set(accRes.accounts.map((a) => a.id));
        const pendingAfter = await offlineDb.getPendingMutations();
        const pendingMessageIds = new Set(
          pendingAfter.map((m) => m.messageId).filter((id): id is string => Boolean(id))
        );

        const localMessages = await offlineDb.getAllMessages();
        const localById = new Map(localMessages.map((m) => [m.id, m]));
        const mergedMap = new Map<string, MailMessage>();
        for (const srvMsg of msgRes.messages) {
          if (!allowedIds.has(srvMsg.accountId)) continue;
          if (pendingMessageIds.has(srvMsg.id) && localById.has(srvMsg.id)) {
            mergedMap.set(srvMsg.id, localById.get(srvMsg.id)!);
          } else {
            mergedMap.set(srvMsg.id, srvMsg);
          }
        }
        for (const locMsg of localMessages) {
          if (
            locMsg.syncStatus === 'pending' &&
            allowedIds.has(locMsg.accountId) &&
            !mergedMap.has(locMsg.id)
          ) {
            mergedMap.set(locMsg.id, locMsg);
          }
        }

        const mergedList = Array.from(mergedMap.values()).sort((a, b) =>
          b.date.localeCompare(a.date)
        );
        // Replace message cache cleanly so revoked mailboxes disappear immediately
        await offlineDb.clearAll();
        await offlineDb.setMeta('cacheUserId', activeUser.id);
        await offlineDb.replaceAccounts(accRes.accounts);
        await offlineDb.putMessages(mergedList);
        for (const mut of pendingAfter) {
          await offlineDb.enqueueMutation(mut);
        }

        setMessages(mergedList);
        setPendingMutations(pendingAfter);

        const now = msgRes.serverTime || new Date().toISOString();
        await offlineDb.setMeta('lastSyncedAt', now);
        setLastSyncedAt(now);

        if (!opts.silent && queue.length === 0) {
          showToast('Mailbox synchronized');
        }
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          await forceLocalSignOut(err.message);
        } else if (!(err instanceof OfflineError) && !opts.silent) {
          showToast(err instanceof Error ? err.message : 'Sync failed');
        }
      } finally {
        setIsSyncing(false);
        setLoadingMail(false);
      }
    },
    [currentUser, forceLocalSignOut, showToast]
  );

  // Hydrate & sync whenever user signs in
  useEffect(() => {
    if (!currentUser) return;
    setLoadingMail(true);
    void syncWithServer({ silent: true, userOverride: currentUser });
  }, [currentUser?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-reconcile whenever connectivity transitions from offline -> online
  const wasOfflineRef = useRef(isOffline);
  useEffect(() => {
    if (wasOfflineRef.current && !isOffline && currentUser) {
      void syncWithServer({ silent: false });
    }
    wasOfflineRef.current = isOffline;
  }, [isOffline, currentUser, syncWithServer]);

  const handleToggleSimulatedOffline = useCallback(
    (nextOffline: boolean) => {
      setSimulatedOffline(nextOffline);
      setSimulatedOfflineState(nextOffline);
      showToast(
        nextOffline
          ? 'Offline mode active — edits and replies will queue locally'
          : 'Back online — reconciling offline queue'
      );
    },
    [showToast]
  );

  const canComposeAny = useMemo(
    () => accounts.some((a) => accountHasPermission(a, 'send')),
    [accounts]
  );

  const counts = useMemo(
    () => computeCounts(messages, activeAccountId),
    [messages, activeAccountId]
  );

  const filteredMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      if (activeAccountId !== 'all' && m.accountId !== activeAccountId) return false;
      if (activeFolder === 'starred') {
        if (!m.isStarred || m.folder === 'trash') return false;
      } else if (m.folder !== activeFolder) {
        return false;
      }
      if (filterMode === 'unread' && m.isRead) return false;
      if (q) {
        const hay = `${m.subject} ${m.snippet} ${m.textBody} ${m.from.name || ''} ${m.from.address}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [messages, activeAccountId, activeFolder, filterMode, searchQuery]);

  const selectedMessage = useMemo(
    () => messages.find((m) => m.id === selectedMessageId) || null,
    [messages, selectedMessageId]
  );

  // Auto-select first visible message on desktop if current selection isn't visible
  useEffect(() => {
    if (workspaceView !== 'mail') return;
    if (typeof window !== 'undefined' && window.innerWidth < 768) return;
    if (filteredMessages.length > 0 && !filteredMessages.some((m) => m.id === selectedMessageId)) {
      setSelectedMessageId(filteredMessages[0].id);
    }
  }, [filteredMessages, selectedMessageId, workspaceView]);

  const enqueueOfflineMutation = useCallback(async (mutation: SyncMutation) => {
    await offlineDb.enqueueMutation(mutation);
    setPendingMutations(await offlineDb.getPendingMutations());
  }, []);

  const mutateMessage = useCallback(
    async (
      msg: MailMessage,
      patch: { isRead?: boolean; isStarred?: boolean; folder?: string },
      mutationType: 'markRead' | 'toggleStar' | 'move'
    ) => {
      const optimistic: MailMessage = {
        ...msg,
        ...patch,
        updatedAt: new Date().toISOString(),
        syncStatus: isOffline ? 'pending' : 'synced',
      };
      setMessages((prev) => prev.map((item) => (item.id === msg.id ? optimistic : item)));
      await offlineDb.putMessage(optimistic);

      if (isOffline) {
        await enqueueOfflineMutation({
          id: generateId(),
          accountId: msg.accountId,
          type: mutationType,
          messageId: msg.id,
          payload: patch,
          createdAt: new Date().toISOString(),
          retries: 0,
        });
        return;
      }

      try {
        const res = await api.patchMessage(msg.id, patch);
        if (res?.message?.id) {
          setMessages((prev) => prev.map((item) => (item.id === msg.id ? res.message : item)));
          await offlineDb.putMessage(res.message);
        }
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          await forceLocalSignOut(err.message);
          return;
        }
        if (err instanceof ApiError && err.status === 403) {
          // Revert optimistic change on permission denial
          setMessages((prev) => prev.map((item) => (item.id === msg.id ? msg : item)));
          await offlineDb.putMessage(msg);
          showToast(err.message);
          return;
        }
        const queuedMsg: MailMessage = { ...optimistic, syncStatus: 'pending' };
        setMessages((prev) => prev.map((item) => (item.id === msg.id ? queuedMsg : item)));
        await offlineDb.putMessage(queuedMsg);
        await enqueueOfflineMutation({
          id: generateId(),
          accountId: msg.accountId,
          type: mutationType,
          messageId: msg.id,
          payload: patch,
          createdAt: new Date().toISOString(),
          retries: 0,
        });
      }
    },
    [enqueueOfflineMutation, forceLocalSignOut, isOffline, showToast]
  );

  const handleSelectMessage = useCallback(
    (msg: MailMessage) => {
      setSelectedMessageId(msg.id);
      if (!msg.isRead) {
        void mutateMessage(msg, { isRead: true }, 'markRead');
      }
    },
    [mutateMessage]
  );

  const handleToggleRead = useCallback(
    (msg: MailMessage) => {
      void mutateMessage(msg, { isRead: !msg.isRead }, 'markRead');
    },
    [mutateMessage]
  );

  const handleToggleStar = useCallback(
    (msg: MailMessage) => {
      void mutateMessage(msg, { isStarred: !msg.isStarred }, 'toggleStar');
    },
    [mutateMessage]
  );

  const handleArchive = useCallback(
    (msg: MailMessage) => {
      const acc = accounts.find((a) => a.id === msg.accountId);
      if (!accountHasPermission(acc, 'move')) {
        showToast('You do not have permission to archive or move messages in this mailbox.');
        return;
      }
      void mutateMessage(msg, { folder: 'archive' }, 'move');
      if (selectedMessageId === msg.id) setSelectedMessageId(null);
      showToast(isOffline ? 'Archived offline (queued)' : 'Moved to Archive');
    },
    [accounts, isOffline, mutateMessage, selectedMessageId, showToast]
  );

  const handleDelete = useCallback(
    async (msg: MailMessage) => {
      const acc = accounts.find((a) => a.id === msg.accountId);
      if (!accountHasPermission(acc, 'delete')) {
        showToast('You do not have delete permission on this mailbox.');
        return;
      }
      const permanent = msg.folder === 'trash';
      if (permanent) {
        setMessages((prev) => prev.filter((item) => item.id !== msg.id));
        await offlineDb.deleteMessage(msg.id);
      } else {
        const trashed: MailMessage = {
          ...msg,
          folder: 'trash',
          updatedAt: new Date().toISOString(),
          syncStatus: isOffline ? 'pending' : 'synced',
        };
        setMessages((prev) => prev.map((item) => (item.id === msg.id ? trashed : item)));
        await offlineDb.putMessage(trashed);
      }

      if (selectedMessageId === msg.id) setSelectedMessageId(null);

      if (isOffline) {
        await enqueueOfflineMutation({
          id: generateId(),
          accountId: msg.accountId,
          type: 'delete',
          messageId: msg.id,
          payload: { permanent },
          createdAt: new Date().toISOString(),
          retries: 0,
        });
        showToast(permanent ? 'Delete queued offline' : 'Moved to Trash (queued)');
        return;
      }

      try {
        await api.deleteMessage(msg.id, permanent);
        showToast(permanent ? 'Message permanently deleted' : 'Moved to Trash');
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          await forceLocalSignOut(err.message);
          return;
        }
        if (err instanceof ApiError && err.status === 403) {
          setMessages((prev) => [msg, ...prev.filter((item) => item.id !== msg.id)]);
          await offlineDb.putMessage(msg);
          showToast(err.message);
          return;
        }
        await enqueueOfflineMutation({
          id: generateId(),
          accountId: msg.accountId,
          type: 'delete',
          messageId: msg.id,
          payload: { permanent },
          createdAt: new Date().toISOString(),
          retries: 0,
        });
      }
    },
    [accounts, enqueueOfflineMutation, forceLocalSignOut, isOffline, selectedMessageId, showToast]
  );

  const handleSendMail = useCallback(
    async (payload: {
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
    }) => {
      const senderAccount = accounts.find((a) => a.id === payload.accountId) || accounts[0];
      if (!senderAccount) throw new Error('No shared mailbox available.');

      const clientMessageId = generateId();
      const now = new Date().toISOString();
      const parsedTo = payload.to
        .split(/[,;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((address) => ({ address }));

      if (parsedTo.length === 0) {
        throw new Error('Please enter at least one valid recipient.');
      }

      const optimisticSent: MailMessage = {
        id: clientMessageId,
        organizationId: currentOrg?.id,
        accountId: senderAccount.id,
        threadId: payload.threadId || generateId().slice(0, 16),
        inReplyTo: payload.inReplyTo,
        folder: 'sent',
        from: { name: senderAccount.displayName, address: senderAccount.email },
        to: parsedTo,
        cc: payload.cc
          ? payload.cc
              .split(/[,;]+/)
              .map((s) => s.trim())
              .filter(Boolean)
              .map((address) => ({ address }))
          : [],
        subject: payload.subject || '(No subject)',
        snippet: payload.textBody.replace(/\s+/g, ' ').trim().slice(0, 180),
        textBody: payload.textBody,
        date: now,
        isRead: true,
        isStarred: false,
        attachments: payload.attachments,
        sentByUserId: currentUser?.id,
        sentByUserName: currentUser?.name,
        syncStatus: isOffline ? 'pending' : 'synced',
        updatedAt: now,
      };

      if (isOffline) {
        await offlineDb.putMessage(optimisticSent);
        if (payload.draftId) await offlineDb.deleteMessage(payload.draftId);
        setMessages((prev) => [
          optimisticSent,
          ...prev.filter((m) => m.id !== payload.draftId),
        ]);
        await enqueueOfflineMutation({
          id: generateId(),
          accountId: senderAccount.id,
          type: 'send',
          messageId: clientMessageId,
          payload: {
            to: payload.to,
            cc: payload.cc,
            subject: payload.subject,
            textBody: payload.textBody,
            inReplyTo: payload.inReplyTo,
            threadId: optimisticSent.threadId,
            isForward: payload.isForward,
          },
          createdAt: now,
          retries: 0,
        });
        showToast('Message queued in offline outbox');
        return;
      }

      try {
        const res = await api.sendMessage({
          ...payload,
          accountId: senderAccount.id,
          clientMessageId,
        });
        const savedMessage = res?.message?.id
          ? res.message
          : { ...optimisticSent, syncStatus: 'synced' as const };
        await offlineDb.putMessage(savedMessage);
        if (payload.draftId) await offlineDb.deleteMessage(payload.draftId);
        setMessages((prev) => [
          savedMessage,
          ...prev.filter((m) => m.id !== payload.draftId && m.id !== savedMessage.id),
        ]);
        showToast('Message sent');
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          await forceLocalSignOut(err.message);
        }
        throw err;
      }
    },
    [accounts, currentOrg?.id, currentUser?.id, currentUser?.name, enqueueOfflineMutation, forceLocalSignOut, isOffline, showToast]
  );

  const handleSaveDraft = useCallback(
    async (payload: {
      id?: string;
      accountId: string;
      to: string;
      cc: string;
      subject: string;
      textBody: string;
      inReplyTo?: string;
      threadId?: string;
    }) => {
      const senderAccount = accounts.find((a) => a.id === payload.accountId) || accounts[0];
      if (!senderAccount) return;

      const draftId = payload.id || generateId();
      const now = new Date().toISOString();
      const localDraft: MailMessage = {
        id: draftId,
        organizationId: currentOrg?.id,
        accountId: senderAccount.id,
        threadId: payload.threadId || generateId().slice(0, 16),
        inReplyTo: payload.inReplyTo,
        folder: 'drafts',
        from: { name: senderAccount.displayName, address: senderAccount.email },
        to: payload.to
          ? payload.to
              .split(/[,;]+/)
              .map((s) => s.trim())
              .filter(Boolean)
              .map((address) => ({ address }))
          : [],
        cc: [],
        subject: payload.subject || '(No subject)',
        snippet: payload.textBody.replace(/\s+/g, ' ').trim().slice(0, 180),
        textBody: payload.textBody,
        date: now,
        isRead: true,
        isStarred: false,
        attachments: [],
        syncStatus: isOffline ? 'pending' : 'synced',
        updatedAt: now,
      };

      if (isOffline) {
        await offlineDb.putMessage(localDraft);
        setMessages((prev) => [localDraft, ...prev.filter((m) => m.id !== draftId)]);
        await enqueueOfflineMutation({
          id: generateId(),
          accountId: senderAccount.id,
          type: 'saveDraft',
          messageId: draftId,
          payload,
          createdAt: now,
          retries: 0,
        });
        showToast('Draft saved locally (queued)');
        return;
      }

      try {
        const res = await api.saveDraft({ ...payload, id: draftId, accountId: senderAccount.id });
        const savedDraft = res?.message?.id
          ? res.message
          : { ...localDraft, syncStatus: 'synced' as const };
        await offlineDb.putMessage(savedDraft);
        setMessages((prev) => [savedDraft, ...prev.filter((m) => m.id !== savedDraft.id)]);
        showToast('Draft saved');
      } catch (err) {
        if (err instanceof UnauthorizedError) {
          await forceLocalSignOut(err.message);
        }
        throw err;
      }
    },
    [accounts, currentOrg?.id, enqueueOfflineMutation, forceLocalSignOut, isOffline, showToast]
  );

  const openComposeNew = useCallback(() => {
    const sendable = accounts.filter((a) => accountHasPermission(a, 'send'));
    if (sendable.length === 0) {
      showToast('You do not have send permission on any assigned mailbox.');
      return;
    }
    const preferred =
      activeAccountId !== 'all' && sendable.some((a) => a.id === activeAccountId)
        ? activeAccountId
        : sendable.find((a) => a.mode === 'imap_smtp')?.id || sendable[0].id;
    setComposeInitial({
      accountId: preferred,
      to: '',
      cc: '',
      subject: '',
      textBody: '',
    });
    setComposeOpen(true);
  }, [accounts, activeAccountId, showToast]);

  const openReply = useCallback(
    (msg: MailMessage) => {
      const acc = accounts.find((a) => a.id === msg.accountId);
      if (!accountHasPermission(acc, 'reply')) {
        showToast('You do not have reply permission on this mailbox.');
        return;
      }
      const subj = /^re:/i.test(msg.subject) ? msg.subject : `Re: ${msg.subject}`;
      setComposeInitial({
        accountId: msg.accountId,
        to: msg.from.address,
        cc: '',
        subject: subj,
        textBody: `\n\n--- On ${new Date(msg.date).toLocaleString()}, ${msg.from.address} wrote: ---\n${msg.textBody}`,
        inReplyTo: msg.messageIdHeader || msg.id,
        threadId: msg.threadId,
      });
      setComposeOpen(true);
    },
    [accounts, showToast]
  );

  const openForward = useCallback(
    (msg: MailMessage) => {
      const acc = accounts.find((a) => a.id === msg.accountId);
      if (!accountHasPermission(acc, 'forward')) {
        showToast('You do not have forward permission on this mailbox.');
        return;
      }
      const subj = /^fwd:/i.test(msg.subject) ? msg.subject : `Fwd: ${msg.subject}`;
      setComposeInitial({
        accountId: msg.accountId,
        to: '',
        cc: '',
        subject: subj,
        textBody: `\n\n--- Forwarded message from ${msg.from.address} ---\nSubject: ${msg.subject}\n\n${msg.textBody}`,
        isForward: true,
      });
      setComposeOpen(true);
    },
    [accounts, showToast]
  );

  const openEditDraft = useCallback((msg: MailMessage) => {
    setComposeInitial({
      draftId: msg.id,
      accountId: msg.accountId,
      to: msg.to.map((r) => r.address).join(', '),
      cc: msg.cc.map((r) => r.address).join(', '),
      subject: msg.subject === '(No subject)' ? '' : msg.subject,
      textBody: msg.textBody,
      inReplyTo: msg.inReplyTo,
      threadId: msg.threadId,
    });
    setComposeOpen(true);
  }, []);

  const handleQuickReplySend = useCallback(
    async (msg: MailMessage, bodyText: string) => {
      const subj = /^re:/i.test(msg.subject) ? msg.subject : `Re: ${msg.subject}`;
      await handleSendMail({
        accountId: msg.accountId,
        to: msg.from.address,
        cc: '',
        subject: subj,
        textBody: bodyText,
        inReplyTo: msg.messageIdHeader || msg.id,
        threadId: msg.threadId,
        attachments: [],
      });
    },
    [handleSendMail]
  );

  // Keyboard shortcuts when viewing mail
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        !currentUser ||
        workspaceView !== 'mail' ||
        composeOpen ||
        syncModalOpen ||
        profileModalOpen
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === 'c' && canComposeAny) {
        e.preventDefault();
        openComposeNew();
      } else if (e.key === 'j' || e.key === 'k') {
        if (filteredMessages.length === 0) return;
        e.preventDefault();
        const curIdx = filteredMessages.findIndex((m) => m.id === selectedMessageId);
        const nextIdx =
          e.key === 'j'
            ? Math.min(filteredMessages.length - 1, curIdx + 1)
            : Math.max(0, curIdx <= 0 ? 0 : curIdx - 1);
        handleSelectMessage(filteredMessages[nextIdx]);
      } else if (e.key === 'e' && selectedMessage) {
        e.preventDefault();
        handleArchive(selectedMessage);
      } else if (e.key === 's' && selectedMessage) {
        e.preventDefault();
        handleToggleStar(selectedMessage);
      } else if (e.key === 'r' && selectedMessage && selectedMessage.folder !== 'drafts') {
        e.preventDefault();
        openReply(selectedMessage);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    canComposeAny,
    composeOpen,
    currentUser,
    filteredMessages,
    handleArchive,
    handleSelectMessage,
    handleToggleStar,
    openComposeNew,
    openReply,
    profileModalOpen,
    selectedMessage,
    selectedMessageId,
    syncModalOpen,
    workspaceView,
  ]);

  if (bootstrapping) {
    return (
      <div className="h-screen w-screen flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0D0F12] text-xs text-[#6B7280] dark:text-[#8E96A4]">
        Loading Patralaya workspace...
      </div>
    );
  }

  if (!currentUser || !currentOrg) {
    const allowOrgRegistration = bootstrapInfo?.allowOrgRegistration ?? true;

    if (publicPage === 'landing') {
      return (
        <LandingPage
          hasAnyOrganization={Boolean(bootstrapInfo?.hasAnyOrganization)}
          hasLegacyMailboxes={Boolean(bootstrapInfo?.hasLegacyMailboxes)}
          allowOrgRegistration={allowOrgRegistration}
          scrollToRegister={scrollToRegister}
          onNavigateSignIn={() => navigatePublicPage('signin', false)}
          onAuthenticated={({ user, organization }) => {
            setAuthNotice(null);
            setCurrentUser(user);
            setCurrentOrg(organization);
            setWorkspaceView('mail');
            if (typeof window !== 'undefined') {
              window.history.replaceState({}, '', '/');
            }
          }}
        />
      );
    }

    return (
      <AuthScreen
        hasAnyOrganization={Boolean(bootstrapInfo?.hasAnyOrganization)}
        allowOrgRegistration={allowOrgRegistration}
        notice={authNotice}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        onOpenLanding={(focusReg = false) => navigatePublicPage('landing', focusReg)}
        onAuthenticated={({ user, organization }) => {
          setAuthNotice(null);
          setCurrentUser(user);
          setCurrentOrg(organization);
          setWorkspaceView('mail');
        }}
      />
    );
  }

  const showMobileReader = Boolean(selectedMessage);

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-white dark:bg-[#0D0F12] text-[#111318] dark:text-[#ECEEF2]">
      <Sidebar
        user={currentUser}
        organization={currentOrg}
        workspaceView={workspaceView}
        onChangeWorkspaceView={(view) => {
          setWorkspaceView(view);
          if (view === 'admin') setAdminInitialTab('overview');
        }}
        accounts={accounts}
        activeAccountId={activeAccountId}
        onSelectAccount={(id) => {
          setActiveAccountId(id);
          setSelectedMessageId(null);
        }}
        activeFolder={activeFolder}
        onSelectFolder={(f) => {
          setActiveFolder(f);
          setSelectedMessageId(null);
        }}
        counts={counts}
        canCompose={canComposeAny}
        onCompose={openComposeNew}
        onOpenConnectMailbox={() => {
          setAdminInitialTab('mailboxes');
          setWorkspaceView('admin');
        }}
        onOpenSyncModal={() => setSyncModalOpen(true)}
        onOpenProfileModal={() => setProfileModalOpen(true)}
        isOffline={isOffline}
        isSyncing={isSyncing}
        pendingCount={pendingMutations.length}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {workspaceView === 'admin' ? (
        <AdminConsole
          user={currentUser}
          organization={currentOrg}
          accounts={accounts}
          isOffline={isOffline}
          isSyncing={isSyncing}
          initialTab={adminInitialTab}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onOrganizationUpdated={(org) => setCurrentOrg(org)}
          onAccountSaved={async (acc) => {
            await offlineDb.putAccount(acc);
            setAccounts((prev) => {
              const exists = prev.some((a) => a.id === acc.id);
              return exists ? prev.map((a) => (a.id === acc.id ? acc : a)) : [...prev, acc];
            });
            showToast(`Mailbox "${acc.label}" saved`);
          }}
          onAccountDeleted={async (id) => {
            await offlineDb.deleteAccountAndMessages(id);
            setAccounts((prev) => prev.filter((a) => a.id !== id));
            setMessages((prev) => prev.filter((m) => m.accountId !== id));
            if (activeAccountId === id) setActiveAccountId('all');
            showToast('Shared mailbox removed');
          }}
          onSyncSingleAccount={async (id) => {
            setIsSyncing(true);
            try {
              const res = await api.syncAccount(id);
              if (res?.account?.id) {
                await offlineDb.putAccount(res.account);
                setAccounts((prev) => prev.map((a) => (a.id === id ? res.account : a)));
              }
              const syncedMessages = Array.isArray(res?.messages) ? res.messages : [];
              if (syncedMessages.length > 0) {
                await offlineDb.putMessages(syncedMessages);
              }
              setMessages((prev) => {
                const other = prev.filter((m) => m.accountId !== id);
                return [...syncedMessages, ...other].sort((a, b) => b.date.localeCompare(a.date));
              });
              if (res?.syncedAt) setLastSyncedAt(res.syncedAt);
              showToast(`Synced ${res?.newCount ?? 0} new messages`);
            } catch (err) {
              if (err instanceof UnauthorizedError) {
                await forceLocalSignOut(err.message);
              } else {
                showToast(err instanceof Error ? err.message : 'IMAP sync failed');
              }
            } finally {
              setIsSyncing(false);
            }
          }}
          onShowToast={showToast}
        />
      ) : (
        /* Responsive 3-Pane Email Client */
        <div className="flex-1 flex min-w-0 h-full overflow-hidden">
          <div
            className={`${
              showMobileReader ? 'hidden md:flex' : 'flex'
            } w-full md:w-auto h-full shrink-0`}
          >
            <MessageList
              folder={activeFolder}
              messages={filteredMessages}
              selectedMessageId={selectedMessageId}
              onSelectMessage={handleSelectMessage}
              onToggleStar={handleToggleStar}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              searchInputRef={searchInputRef}
              filterMode={filterMode}
              onFilterModeChange={setFilterMode}
              loading={loadingMail}
              isSyncing={isSyncing}
              isOffline={isOffline}
              onSyncNow={() => void syncWithServer({ silent: false, triggerImap: true })}
              onOpenMobileMenu={() => setMobileMenuOpen(true)}
              onCompose={openComposeNew}
              canCompose={canComposeAny}
              hasAnyMailbox={accounts.length > 0}
            />
          </div>

          <div className={`${showMobileReader ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 h-full`}>
            <MessageReader
              message={selectedMessage}
              account={accounts.find((a) => a.id === selectedMessage?.accountId)}
              darkMode={darkMode}
              isOffline={isOffline}
              onBackMobile={() => setSelectedMessageId(null)}
              onToggleRead={handleToggleRead}
              onToggleStar={handleToggleStar}
              onArchive={handleArchive}
              onDelete={handleDelete}
              onReply={openReply}
              onForward={openForward}
              onEditDraft={openEditDraft}
              onQuickReplySend={handleQuickReplySend}
            />
          </div>
        </div>
      )}

      {/* Compose Modal */}
      <ComposeModal
        open={composeOpen}
        accounts={accounts}
        initial={composeInitial}
        isOffline={isOffline}
        onClose={() => setComposeOpen(false)}
        onSend={handleSendMail}
        onSaveDraft={handleSaveDraft}
      />

      {/* Offline Sync & Storage Modal */}
      <SettingsModal
        open={syncModalOpen}
        cachedMessageCount={messages.length}
        pendingMutations={pendingMutations}
        lastSyncedAt={lastSyncedAt}
        simulatedOffline={simulatedOfflineState}
        isOffline={isOffline}
        isSyncing={isSyncing}
        storageBackend={bootstrapInfo?.storageBackend || 'local-store'}
        onClose={() => setSyncModalOpen(false)}
        onToggleSimulatedOffline={handleToggleSimulatedOffline}
        onSyncNow={() => syncWithServer({ silent: false, triggerImap: true })}
        onClearLocalCache={async () => {
          await offlineDb.clearAll();
          setPendingMutations([]);
          showToast('Local IndexedDB cache cleared');
          if (!isOffline) {
            await syncWithServer({ silent: true });
          }
        }}
      />

      {/* Personal Profile, MFA & Active Devices Modal */}
      <ProfileSecurityModal
        open={profileModalOpen}
        user={currentUser}
        organization={currentOrg}
        isOffline={isOffline}
        onClose={() => setProfileModalOpen(false)}
        onUserUpdated={(updated) => {
          setCurrentUser(updated);
          showToast(updated.mfaEnabled ? 'Two-factor authentication enabled' : 'MFA disabled');
        }}
        onSignOut={handleSignOut}
      />

      {/* Quiet bottom-right feedback toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-lg bg-[#111318] dark:bg-[#ECEEF2] text-white dark:text-[#111318] text-xs font-medium shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
