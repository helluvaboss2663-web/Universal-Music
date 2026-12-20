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

function historyKey(id: string): string {
  return `history:${id}`;
}

function historyThumbKey(id: string): string {
  return `history-thumb:${id}`;
}

async function createWallpaperThumbnail(blob: Blob): Promise<Blob | null> {
  if (typeof document === 'undefined') return null;
  const maxW = 280;
  const maxH = 180;
  try {
    let drawSource: CanvasImageSource;
    let srcW = 1;
    let srcH = 1;
    let cleanup: () => void = () => {};

    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      drawSource = bitmap;
      srcW = bitmap.width || 1;
      srcH = bitmap.height || 1;
      cleanup = () => bitmap.close();
    } else {
      const objUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = objUrl;
      });
      drawSource = img;
      srcW = img.naturalWidth || 1;
      srcH = img.naturalHeight || 1;
      cleanup = () => URL.revokeObjectURL(objUrl);
    }

    try {
      const scale = Math.min(1, maxW / srcW, maxH / srcH);
      const targetW = Math.max(1, Math.round(srcW * scale));
      const targetH = Math.max(1, Math.round(srcH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(drawSource, 0, 0, targetW, targetH);
      return await new Promise<Blob | null>((resolve) => {
        canvas.toBlob((res) => resolve(res), 'image/jpeg', 0.72);
      });
    } finally {
      cleanup();
    }
  } catch {
    return null;
  }
}

export async function saveWallpaperHistoryBlob(id: string, blob: Blob): Promise<Blob | null> {
  const thumb = await createWallpaperThumbnail(blob);
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(blob, historyKey(id));
    if (thumb) {
      store.put(thumb, historyThumbKey(id));
    }
    tx.oncomplete = () => {
      db.close();
      resolve(thumb);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Hintergrund-Verlauf konnte nicht gespeichert werden.'));
    };
  });
}

export async function loadWallpaperHistoryThumb(id: string): Promise<Blob | null> {
  const db = await openDb();
  const thumb = await new Promise<Blob | null>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(historyThumbKey(id));
    req.onsuccess = () => {
      db.close();
      resolve((req.result as Blob) || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Hintergrund-Vorschau konnte nicht geladen werden.'));
    };
  });
  if (thumb) return thumb;

  // Older history entry created before thumbnails: generate & cache compact thumbnail once
  const full = await loadWallpaperHistoryBlob(id);
  if (!full) return null;
  const generated = await createWallpaperThumbnail(full);
  if (generated) {
    try {
      const writeDb = await openDb();
      await new Promise<void>((resolve) => {
        const tx = writeDb.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(generated, historyThumbKey(id));
        tx.oncomplete = () => {
          writeDb.close();
          resolve();
        };
        tx.onerror = () => {
          writeDb.close();
          resolve();
        };
      });
    } catch {
      // Non-fatal
    }
    return generated;
  }
  return full;
}

export async function loadWallpaperHistoryBlob(id: string): Promise<Blob | null> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(historyKey(id));
    req.onsuccess = () => {
      db.close();
      resolve((req.result as Blob) || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Hintergrund-Verlauf konnte nicht geladen werden.'));
    };
  });
}

export async function deleteWallpaperHistoryBlob(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(historyKey(id));
    store.delete(historyThumbKey(id));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Hintergrund-Verlauf konnte nicht gelöscht werden.'));
    };
  });
}
