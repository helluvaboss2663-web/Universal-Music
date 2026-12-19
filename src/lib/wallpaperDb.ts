const DB_NAME = 'universal-music-local-db';
const DB_VERSION = 1;
const STORE_NAME = 'wallpapers';
const CUSTOM_KEY = 'custom-background';

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/jpg', 'image/webp'];
const MAX_FILE_BYTES = 20 * 1024 * 1024; // 20 MB

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB konnte nicht geöffnet werden.'));
  });
}

export function validateWallpaperFile(file: File): string | null {
  const mime = (file.type || '').toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  const validExt = ['png', 'jpg', 'jpeg', 'webp'].includes(ext);

  if (!ALLOWED_TYPES.includes(mime) && !validExt) {
    return 'Nur PNG, JPG, JPEG oder WEBP Bilder werden unterstützt.';
  }
  if (file.size > MAX_FILE_BYTES) {
    return 'Das Bild ist größer als 20 MB. Bitte wähle eine kleinere Datei.';
  }
  return null;
}

export async function saveCustomWallpaperBlob(blob: Blob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(blob, CUSTOM_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Hintergrundbild konnte nicht gespeichert werden.'));
    };
  });
}

export async function loadCustomWallpaperBlob(): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(CUSTOM_KEY);
    req.onsuccess = () => {
      db.close();
      resolve((req.result as Blob) || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Hintergrundbild konnte nicht geladen werden.'));
    };
  });
}

export async function deleteCustomWallpaperBlob(): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(CUSTOM_KEY);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Hintergrundbild konnte nicht entfernt werden.'));
    };
  });
}
