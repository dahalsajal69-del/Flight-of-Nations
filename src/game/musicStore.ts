/**
 * Persists a user-selected background music file (MP3/WAV/OGG/M4A) in IndexedDB
 * so it stays available across app restarts inside both the browser and Electron .exe.
 */

const DB_NAME = 'flight-of-nations-audio';
const STORE_NAME = 'bgm';
const KEY_CUSTOM_SONG = 'custom-song';

export interface StoredCustomSong {
  name: string;
  type: string;
  data: ArrayBuffer;
  savedAt: number;
}

function openAudioDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open audio DB'));
  });
}

export async function saveCustomSong(file: File): Promise<StoredCustomSong> {
  const data = await file.arrayBuffer();
  const record: StoredCustomSong = {
    name: file.name,
    type: file.type || 'audio/mpeg',
    data,
    savedAt: Date.now(),
  };
  const db = await openAudioDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record, KEY_CUSTOM_SONG);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to save song'));
    });
  } finally {
    db.close();
  }
  return record;
}

export async function loadCustomSong(): Promise<StoredCustomSong | null> {
  try {
    const db = await openAudioDb();
    try {
      return await new Promise<StoredCustomSong | null>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(KEY_CUSTOM_SONG);
        req.onsuccess = () => {
          const val = req.result as StoredCustomSong | undefined;
          resolve(val && val.data instanceof ArrayBuffer ? val : null);
        };
        req.onerror = () => reject(req.error ?? new Error('Failed to read song'));
      });
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearCustomSong(): Promise<void> {
  try {
    const db = await openAudioDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(KEY_CUSTOM_SONG);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('Failed to remove song'));
      });
    } finally {
      db.close();
    }
  } catch {
    // Ignore storage cleanup errors
  }
}
