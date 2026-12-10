import type { SaveSlotMeta, SaveSlotRecord } from '../types';

const DB_NAME = 'linkboy_saves_v1';
const STORE_NAME = 'slots';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('romHash', 'romHash', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export function makeSlotId(romHash: string, slotIndex: number): string {
  return `${romHash}:slot-${slotIndex}`;
}

export async function saveSlotRecord(record: SaveSlotRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({
      ...record,
      data: new Uint8Array(record.data),
    });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save slot'));
  });
}

export async function loadSlotRecord(romHash: string, slotIndex: number): Promise<SaveSlotRecord | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(makeSlotId(romHash, slotIndex));
    req.onsuccess = () => {
      const res = req.result as SaveSlotRecord | undefined;
      if (!res) {
        resolve(null);
        return;
      }
      resolve({
        ...res,
        data: res.data instanceof Uint8Array ? res.data : new Uint8Array(res.data),
      });
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to load slot'));
  });
}

export async function listSlotsForRom(romHash: string): Promise<SaveSlotMeta[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const idx = tx.objectStore(STORE_NAME).index('romHash');
      const req = idx.getAll(IDBKeyRange.only(romHash));
      req.onsuccess = () => {
        const items = (req.result as SaveSlotRecord[]) || [];
        const metas: SaveSlotMeta[] = items
          .map(({ data: _d, ...meta }) => meta)
          .sort((a, b) => a.slotIndex - b.slotIndex);
        resolve(metas);
      };
      req.onerror = () => reject(req.error ?? new Error('Failed to list slots'));
    });
  } catch {
    return [];
  }
}

export async function deleteSlotRecord(romHash: string, slotIndex: number): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(makeSlotId(romHash, slotIndex));
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete slot'));
  });
}

export function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
