import type { MailAccountPublic, MailMessage, SyncMutation } from '../../shared/types';

const DB_NAME = 'patralaya-offline-v1';
const DB_VERSION = 1;

const STORE_ACCOUNTS = 'accounts';
const STORE_MESSAGES = 'messages';
const STORE_QUEUE = 'syncQueue';
const STORE_META = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

function hasValidId<T extends { id?: unknown }>(item: T | null | undefined): item is T & { id: string } {
  return Boolean(item && typeof item === 'object' && typeof item.id === 'string' && item.id.trim().length > 0);
}

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_ACCOUNTS)) {
        db.createObjectStore(STORE_ACCOUNTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
        const msgStore = db.createObjectStore(STORE_MESSAGES, { keyPath: 'id' });
        msgStore.createIndex('accountId', 'accountId', { unique: false });
        msgStore.createIndex('folder', 'folder', { unique: false });
        msgStore.createIndex('date', 'date', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_QUEUE)) {
        const qStore = db.createObjectStore(STORE_QUEUE, { keyPath: 'id' });
        qStore.createIndex('createdAt', 'createdAt', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error);
    };
  });

  return dbPromise;
}

function runTx<T>(
  storeName: string,
  mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T> | void
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        let reqResult: T;
        try {
          const req = action(store);
          if (req) {
            req.onsuccess = () => {
              reqResult = req.result;
            };
          }
        } catch (err) {
          try {
            tx.abort();
          } catch {
            // ignore abort error
          }
          reject(err);
          return;
        }
        tx.oncomplete = () => resolve(reqResult);
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
      })
  );
}

export const offlineDb = {
  async getAccounts(): Promise<MailAccountPublic[]> {
    const list = await runTx<MailAccountPublic[]>(STORE_ACCOUNTS, 'readonly', (s) => s.getAll());
    return (list || []).filter(hasValidId).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  },

  async replaceAccounts(accounts: MailAccountPublic[]): Promise<void> {
    if (!Array.isArray(accounts)) return;
    const valid = accounts.filter(hasValidId);
    await runTx<void>(STORE_ACCOUNTS, 'readwrite', (store) => {
      store.clear();
      for (const acc of valid) {
        store.put(acc);
      }
    });
  },

  async putAccount(account: MailAccountPublic | null | undefined): Promise<void> {
    if (!hasValidId(account)) return;
    await runTx(STORE_ACCOUNTS, 'readwrite', (s) => s.put(account));
  },

  async deleteAccountAndMessages(accountId: string): Promise<void> {
    if (!accountId || typeof accountId !== 'string') return;
    await runTx(STORE_ACCOUNTS, 'readwrite', (s) => s.delete(accountId));
    const all = await this.getAllMessages();
    const toRemove = all.filter((m) => m.accountId === accountId && hasValidId(m)).map((m) => m.id);
    if (toRemove.length > 0) {
      await runTx<void>(STORE_MESSAGES, 'readwrite', (s) => {
        for (const id of toRemove) s.delete(id);
      });
    }
  },

  async getAllMessages(): Promise<MailMessage[]> {
    const list = await runTx<MailMessage[]>(STORE_MESSAGES, 'readonly', (s) => s.getAll());
    return (list || []).filter(hasValidId).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  },

  async putMessages(messages: MailMessage[]): Promise<void> {
    if (!Array.isArray(messages)) return;
    const valid = messages.filter(hasValidId);
    if (valid.length === 0) return;
    await runTx<void>(STORE_MESSAGES, 'readwrite', (s) => {
      for (const msg of valid) {
        s.put(msg);
      }
    });
  },

  async putMessage(message: MailMessage | null | undefined): Promise<void> {
    if (!hasValidId(message)) return;
    await runTx(STORE_MESSAGES, 'readwrite', (s) => s.put(message));
  },

  async deleteMessage(id: string): Promise<void> {
    if (!id || typeof id !== 'string') return;
    await runTx(STORE_MESSAGES, 'readwrite', (s) => s.delete(id));
  },

  async getPendingMutations(): Promise<SyncMutation[]> {
    const list = await runTx<SyncMutation[]>(STORE_QUEUE, 'readonly', (s) => s.getAll());
    return (list || []).filter(hasValidId).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
  },

  async enqueueMutation(mutation: SyncMutation | null | undefined): Promise<void> {
    if (!hasValidId(mutation)) return;
    await runTx(STORE_QUEUE, 'readwrite', (s) => s.put(mutation));
  },

  async removeMutations(ids: string[]): Promise<void> {
    if (!Array.isArray(ids)) return;
    const validIds = ids.filter((id) => typeof id === 'string' && id.trim().length > 0);
    if (validIds.length === 0) return;
    await runTx<void>(STORE_QUEUE, 'readwrite', (s) => {
      for (const id of validIds) {
        s.delete(id);
      }
    });
  },

  async updateMutationError(id: string, error: string): Promise<void> {
    if (!id || typeof id !== 'string') return;
    const existing = await runTx<SyncMutation | undefined>(STORE_QUEUE, 'readonly', (s) => s.get(id));
    if (!hasValidId(existing)) return;
    await runTx(STORE_QUEUE, 'readwrite', (s) =>
      s.put({
        ...existing,
        retries: (existing.retries || 0) + 1,
        lastError: error,
      })
    );
  },

  async getMeta<T = string>(key: string): Promise<T | null> {
    if (!key || typeof key !== 'string') return null;
    const entry = await runTx<{ key: string; value: T } | undefined>(STORE_META, 'readonly', (s) =>
      s.get(key)
    );
    return entry ? entry.value : null;
  },

  async setMeta<T = string>(key: string, value: T): Promise<void> {
    if (!key || typeof key !== 'string') return;
    await runTx(STORE_META, 'readwrite', (s) => s.put({ key, value }));
  },

  async clearAll(): Promise<void> {
    await Promise.all([
      runTx<void>(STORE_ACCOUNTS, 'readwrite', (s) => {
        s.clear();
      }),
      runTx<void>(STORE_MESSAGES, 'readwrite', (s) => {
        s.clear();
      }),
      runTx<void>(STORE_QUEUE, 'readwrite', (s) => {
        s.clear();
      }),
      runTx<void>(STORE_META, 'readwrite', (s) => {
        s.clear();
      }),
    ]);
  },
};
