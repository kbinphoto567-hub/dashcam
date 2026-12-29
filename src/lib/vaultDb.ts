import type {StorageSummary, VaultRecord} from '../types/dashcam';

const DB_NAME = 'blackbox_dual_vault';
const DB_VERSION = 1;
const STORE_CLIPS = 'clips';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_CLIPS)) {
        const store = db.createObjectStore(STORE_CLIPS, {keyPath: 'id'});
        store.createIndex('createdAt', 'createdAt', {unique: false});
        store.createIndex('pairId', 'pairId', {unique: false});
        store.createIndex('locked', 'locked', {unique: false});
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Unable to open offline storage vault.'));
    };
  });
  return dbPromise;
}

export async function listRecords(): Promise<VaultRecord[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readonly');
    const store = tx.objectStore(STORE_CLIPS);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as VaultRecord[]) ?? [];
      items.sort((a, b) => b.createdAt - a.createdAt);
      resolve(items);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to read clips.'));
  });
}

export async function putRecord(record: VaultRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    tx.objectStore(STORE_CLIPS).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save clip offline.'));
  });
}

export async function deleteRecord(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    tx.objectStore(STORE_CLIPS).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete clip.'));
  });
}

export async function setPairLocked(pairId: string, locked: boolean): Promise<number> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    const store = tx.objectStore(STORE_CLIPS);
    const index = store.index('pairId');
    const req = index.getAll(IDBKeyRange.only(pairId));
    let updated = 0;
    req.onsuccess = () => {
      const matches = (req.result as VaultRecord[]) ?? [];
      for (const item of matches) {
        item.locked = locked;
        store.put(item);
        updated += 1;
      }
    };
    tx.oncomplete = () => resolve(updated);
    tx.onerror = () => reject(tx.error ?? new Error('Failed to update lock status.'));
  });
}

export async function toggleRecordLock(id: string, locked: boolean): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    const store = tx.objectStore(STORE_CLIPS);
    const getReq = store.get(id);
    getReq.onsuccess = () => {
      const item = getReq.result as VaultRecord | undefined;
      if (item) {
        item.locked = locked;
        store.put(item);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to toggle lock state.'));
  });
}

export async function clearUnlockedRecords(): Promise<number> {
  const all = await listRecords();
  const db = await openDb();
  const toDelete = all.filter((item) => !item.locked);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    const store = tx.objectStore(STORE_CLIPS);
    for (const item of toDelete) {
      store.delete(item.id);
    }
    tx.oncomplete = () => resolve(toDelete.length);
    tx.onerror = () => reject(tx.error ?? new Error('Failed to clear unlocked clips.'));
  });
}

/**
 * Loop recording storage manager: removes the oldest UNLOCKED video clips
 * until the vault total fits under `maxStorageMB`. Locked clips and SOS
 * captures are always protected from automatic overwrite.
 */
export async function enforceLoopQuota(maxStorageMB: number): Promise<number> {
  const maxBytes = maxStorageMB * 1024 * 1024;
  const all = await listRecords();
  let totalBytes = all.reduce((sum, item) => sum + item.sizeBytes, 0);
  if (totalBytes <= maxBytes) return 0;

  // Oldest unlocked video clips first; only delete photos if still over cap.
  const candidates = all
    .filter((item) => !item.locked)
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'video' ? -1 : 1;
      return a.createdAt - b.createdAt;
    });

  const idsToRemove: string[] = [];
  for (const item of candidates) {
    if (totalBytes <= maxBytes) break;
    idsToRemove.push(item.id);
    totalBytes -= item.sizeBytes;
  }

  if (idsToRemove.length === 0) return 0;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CLIPS, 'readwrite');
    const store = tx.objectStore(STORE_CLIPS);
    for (const id of idsToRemove) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve(idsToRemove.length);
    tx.onerror = () => reject(tx.error ?? new Error('Loop cleanup failed.'));
  });
}

export async function getStorageSummary(records?: VaultRecord[]): Promise<StorageSummary> {
  const items = records ?? (await listRecords());
  let usedByVaultBytes = 0;
  let lockedBytes = 0;
  let unlockedBytes = 0;
  let clipCount = 0;
  let photoCount = 0;
  let lockedCount = 0;

  for (const item of items) {
    usedByVaultBytes += item.sizeBytes;
    if (item.locked) {
      lockedBytes += item.sizeBytes;
      lockedCount += 1;
    } else {
      unlockedBytes += item.sizeBytes;
    }
    if (item.kind === 'video') clipCount += 1;
    else photoCount += 1;
  }

  let browserQuotaBytes: number | null = null;
  let browserUsageBytes: number | null = null;
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      browserQuotaBytes = typeof est.quota === 'number' ? est.quota : null;
      browserUsageBytes = typeof est.usage === 'number' ? est.usage : null;
    } catch {
      // Ignore unsupported storage estimate
    }
  }

  return {
    usedByVaultBytes,
    lockedBytes,
    unlockedBytes,
    clipCount,
    photoCount,
    lockedCount,
    browserQuotaBytes,
    browserUsageBytes,
  };
}

export function triggerFileDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
