import { CloudOff, Database, RefreshCw, Wifi, X } from 'lucide-react';
import type { SyncMutation } from '../../shared/types';
import { formatFullDate } from '../lib/formatters';

interface SettingsModalProps {
  open: boolean;
  cachedMessageCount: number;
  pendingMutations: SyncMutation[];
  lastSyncedAt: string | null;
  simulatedOffline: boolean;
  isOffline: boolean;
  isSyncing: boolean;
  storageBackend: 'mongodb' | 'local-store';
  onClose: () => void;
  onToggleSimulatedOffline: (offline: boolean) => void;
  onSyncNow: () => Promise<void>;
  onClearLocalCache: () => Promise<void>;
}

export function SettingsModal({
  open,
  cachedMessageCount,
  pendingMutations,
  lastSyncedAt,
  simulatedOffline,
  isOffline,
  isSyncing,
  storageBackend,
  onClose,
  onToggleSimulatedOffline,
  onSyncNow,
  onClearLocalCache,
}: SettingsModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sync-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45"
    >
      <div className="w-full max-w-2xl rounded-xl bg-white dark:bg-[#13161C] border border-[#E6E8EC] dark:border-[#262B35] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 h-14 border-b border-[#E6E8EC] dark:border-[#242934] shrink-0">
          <h2
            id="sync-modal-title"
            className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]"
          >
            Offline Sync &amp; Storage
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close offline sync modal"
            className="p-1.5 rounded-md text-[#5A6170] hover:text-[#111318] hover:bg-[#F2F4F7] dark:text-[#9DA4B2] dark:hover:text-[#ECEEF2] dark:hover:bg-[#1E222B] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Connectivity toggle */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-[#ECEEF2] dark:border-[#20242E]">
            <div>
              <h3 className="text-sm font-semibold text-[#111318] dark:text-[#ECEEF2]">
                Connectivity &amp; Offline Mode
              </h3>
              <p className="text-xs text-[#6B7280] dark:text-[#8E96A4] mt-0.5">
                Read cached messages, draft replies, and queue actions locally in IndexedDB. Changes reconcile automatically once back online.
              </p>
            </div>

            <button
              type="button"
              onClick={() => onToggleSimulatedOffline(!simulatedOffline)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                simulatedOffline
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                  : 'bg-white dark:bg-[#181C24] border-[#DCE0E6] dark:border-[#2A2F3A] text-[#111318] dark:text-[#ECEEF2] hover:bg-[#F5F6F8] dark:hover:bg-[#1E222B]'
              }`}
            >
              {simulatedOffline ? (
                <>
                  <Wifi className="w-3.5 h-3.5" />
                  <span>Reconnect Online</span>
                </>
              ) : (
                <>
                  <CloudOff className="w-3.5 h-3.5" />
                  <span>Work Offline</span>
                </>
              )}
            </button>
          </div>

          {/* Tabular Cache Summary */}
          <div className="grid grid-cols-3 gap-4 pb-5 border-b border-[#ECEEF2] dark:border-[#20242E]">
            <div>
              <div className="text-xs text-[#6B7280] dark:text-[#8E96A4]">Cached Messages</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#111318] dark:text-[#ECEEF2]">
                {cachedMessageCount}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6B7280] dark:text-[#8E96A4]">Queued Mutations</div>
              <div className="mt-1 text-lg font-semibold font-mono tabular-nums text-[#111318] dark:text-[#ECEEF2]">
                {pendingMutations.length}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#6B7280] dark:text-[#8E96A4]">Last Reconciled</div>
              <div className="mt-1 text-xs font-mono tabular-nums text-[#111318] dark:text-[#ECEEF2] pt-1">
                {lastSyncedAt ? formatFullDate(lastSyncedAt) : 'Not synced yet'}
              </div>
            </div>
          </div>

          {/* Pending Queue List */}
          <div className="pb-5 border-b border-[#ECEEF2] dark:border-[#20242E]">
            <div className="flex items-center justify-between mb-3">
              <h4 className="text-xs font-semibold text-[#111318] dark:text-[#ECEEF2]">
                IndexedDB Outbox &amp; Mutation Queue
              </h4>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void onSyncNow()}
                  disabled={isOffline || isSyncing}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white disabled:opacity-45 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>Flush &amp; Sync</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onClearLocalCache()}
                  className="px-3 py-1.5 rounded-md text-xs font-medium border border-[#DCE0E6] dark:border-[#2A2F3A] text-[#5A6170] dark:text-[#9DA4B2] hover:text-red-600 cursor-pointer"
                >
                  Reset Cache
                </button>
              </div>
            </div>

            {pendingMutations.length === 0 ? (
              <p className="text-xs text-[#6B7280] dark:text-[#8E96A4] py-4 border-y border-[#ECEEF2] dark:border-[#20242E]">
                Queue is empty. All local changes are synchronized with the server.
              </p>
            ) : (
              <div className="divide-y divide-[#ECEEF2] dark:divide-[#20242E] border-y border-[#ECEEF2] dark:border-[#20242E]">
                {pendingMutations.map((mut) => (
                  <div
                    key={mut.id}
                    className="py-2.5 flex items-center justify-between gap-4 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-mono font-medium text-[#111318] dark:text-[#ECEEF2]">
                        {mut.type}
                      </span>
                      <span className="text-[#8B92A2] mx-2">·</span>
                      <span className="text-[#5A6170] dark:text-[#9DA4B2] truncate">
                        {typeof mut.payload.subject === 'string'
                          ? mut.payload.subject
                          : mut.messageId?.slice(0, 12) || 'Pending operation'}
                      </span>
                      {mut.lastError && (
                        <div className="text-red-600 dark:text-red-400 mt-0.5">{mut.lastError}</div>
                      )}
                    </div>
                    <span className="font-mono text-[11px] tabular-nums text-[#8B92A2] shrink-0">
                      {mut.retries > 0 ? `Retry #${mut.retries}` : 'Waiting'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Runtime / Docker Compose Reference */}
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-[#111318] dark:text-[#ECEEF2]">
              <Database className="w-3.5 h-3.5 text-[#5A6170]" />
              <span>Server Storage &amp; Docker Compose</span>
            </div>
            <p className="mt-1.5 text-xs text-[#6B7280] dark:text-[#8E96A4] leading-relaxed">
              Active storage engine:{' '}
              <span className="font-mono font-medium text-[#111318] dark:text-[#ECEEF2]">
                {storageBackend === 'mongodb'
                  ? 'MongoDB (Mongoose)'
                  : 'Local JSON Store (Fallback — set MONGODB_URI or deploy via Docker Compose)'}
              </span>
            </p>
            <pre className="mt-3 p-3.5 rounded-lg bg-[#F5F6F8] dark:bg-[#0D0F12] border border-[#E6E8EC] dark:border-[#22262F] text-xs font-mono text-[#1F242D] dark:text-[#D1D6E0] overflow-x-auto">
{`# Production stack (ExpressJS + React + MongoDB 7)
ENCRYPTION_KEY=$(openssl rand -hex 32) docker compose up -d --build`}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}
