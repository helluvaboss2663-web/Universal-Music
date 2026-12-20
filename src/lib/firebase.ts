import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  getRedirectResult,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  setPersistence,
  signInWithCredential,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  MusicPlatformId,
  PlayedTrackEntry,
  Playlist,
  SwipeEntry,
  SwipeVerdict,
  TrackBehaviorStat,
  TrackItem,
} from '../types';
import { getApiOrigin, isTauriDesktop } from './tauriBridge';

export const PRIMARY_ADMIN_EMAIL = 'helluvaboss2663@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function subscribeAuthState(cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore persistence fallback errors
});

let redirectResultPromise: Promise<User | null> | null = null;
export function consumeGoogleRedirectResult(): Promise<User | null> {
  if (!redirectResultPromise) {
    redirectResultPromise = getRedirectResult(auth).then((cred) => cred?.user ?? null);
  }
  return redirectResultPromise;
}

interface GoogleSignInCodedError extends Error {
  code: string;
  clientId?: string;
}

function createCodedAuthError(
  code: string,
  message: string,
  clientId?: string,
): GoogleSignInCodedError {
  const err = new Error(message) as GoogleSignInCodedError;
  err.code = code;
  if (clientId) err.clientId = clientId;
  return err;
}

function createDesktopPairId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function signInWithGoogleIdToken(idToken: string): Promise<User> {
  await setPersistence(auth, browserLocalPersistence).catch(() => {
    // Continue with default persistence if browserLocalPersistence unavailable
  });
  const credential = GoogleAuthProvider.credential(idToken);
  const cred = await signInWithCredential(auth, credential);
  return cred.user;
}

export async function signInWithGoogleViaSystemBrowser(): Promise<User> {
  const tauriInternals = (
    window as unknown as {
      __TAURI_INTERNALS__?: {
        invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
    }
  ).__TAURI_INTERNALS__;

  if (!tauriInternals || typeof tauriInternals.invoke !== 'function') {
    throw createCodedAuthError(
      'auth/tauri-open-url-failed',
      'Standard-Browser konnte nicht geöffnet werden.',
    );
  }

  const pairId = createDesktopPairId();
  let oauthOrigin = getApiOrigin();
  try {
    const statusResp = await fetch('/api/accounts/status', {
      credentials: 'include',
      cache: 'no-store',
    });
    if (statusResp.ok) {
      const statusJson = (await statusResp.json()) as { oauthStartOrigin?: string };
      const candidate = (statusJson.oauthStartOrigin || '').trim();
      if (candidate) {
        const parsed = new URL(candidate);
        if (
          parsed.protocol === 'https:' ||
          parsed.hostname === 'localhost' ||
          parsed.hostname === '127.0.0.1'
        ) {
          oauthOrigin = parsed.origin;
        }
      }
    }
  } catch {
    // Fall back to getApiOrigin()
  }

  const startUrl = `${oauthOrigin}/api/auth/google-signin/start?pair=${encodeURIComponent(pairId)}&desktop=1`;
  const claimUrl = `${oauthOrigin}/api/auth/google-signin/claim`;

  try {
    await tauriInternals.invoke('open_external_url', { url: startUrl });
  } catch {
    throw createCodedAuthError(
      'auth/tauri-open-url-failed',
      'Standard-Browser konnte nicht gestartet werden.',
    );
  }

  const deadline = Date.now() + 120_000;
  let consecutiveMissing = 0;

  while (Date.now() < deadline) {
    await new Promise((resolve) => window.setTimeout(resolve, 1500));
    let data: {
      ready?: boolean;
      ok?: boolean;
      missing?: boolean;
      idToken?: string;
      clientId?: string;
      error?: string;
    };
    try {
      const resp = await fetch(claimUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ pairId }),
      });
      if (!resp.ok) {
        if (resp.status === 404) {
          throw createCodedAuthError(
            'auth/google-signin-unconfigured',
            'Desktop-Google-Anmeldung ist auf dem Server noch nicht veröffentlicht.',
          );
        }
        if (resp.status === 403) {
          throw createCodedAuthError(
            'auth/google-signin-server-error',
            'Origin-Prüfung fehlgeschlagen (403).',
          );
        }
        continue;
      }
      data = (await resp.json()) as typeof data;
    } catch (err) {
      if (
        typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (String((err as { code?: unknown }).code) === 'auth/google-signin-unconfigured' ||
          String((err as { code?: unknown }).code) === 'auth/google-signin-server-error')
      ) {
        throw err;
      }
      continue;
    }

    if (data.ready === true && data.ok === true && data.idToken) {
      try {
        return await signInWithGoogleIdToken(data.idToken);
      } catch (err) {
        const fbCode =
          typeof err === 'object' && err !== null && 'code' in err
            ? String((err as { code?: unknown }).code || '')
            : '';
        const fbMsg = err instanceof Error ? err.message : '';
        if (
          fbCode.includes('invalid-credential') ||
          fbCode.includes('invalid-id-token') ||
          fbMsg.toLowerCase().includes('audience')
        ) {
          throw createCodedAuthError(
            'auth/google-audience-mismatch',
            fbMsg || 'OAuth Client ID is not safelisted in Firebase Auth.',
            data.clientId,
          );
        }
        throw err;
      }
    }

    if (data.ready === true && data.ok === false) {
      throw createCodedAuthError(
        'auth/google-signin-server-error',
        data.error || 'Google-Anmeldung fehlgeschlagen.',
      );
    }

    if (data.missing) {
      consecutiveMissing += 1;
      if (consecutiveMissing >= 6) {
        throw createCodedAuthError(
          'auth/google-signin-timeout',
          'Die Anmeldung wurde abgebrochen oder ist abgelaufen.',
        );
      }
    } else {
      consecutiveMissing = 0;
    }
  }

  throw createCodedAuthError(
    'auth/google-signin-timeout',
    'Die Google-Anmeldung hat zu lange gedauert.',
  );
}

export async function signInWithGoogle(): Promise<User | null> {
  // Check desktop environment dynamically so Tauri internals are always detected.
  const isDesktop = isTauriDesktop();
  if (isDesktop) {
    const tauriInternals = (
      window as unknown as {
        __TAURI_INTERNALS__?: {
          invoke?: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
        };
      }
    ).__TAURI_INTERNALS__;
    if (tauriInternals && typeof tauriInternals.invoke === 'function') {
      return signInWithGoogleViaSystemBrowser();
    }
  }

  // Call signInWithPopup synchronously inside the user click handler (no prior await!)
  // because awaiting setPersistence first drops the browser's user-gesture token and triggers auth/popup-blocked.
  try {
    const cred = await signInWithPopup(auth, googleProvider);
    return cred.user;
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    // On regular web browsers, fall back to redirect if popup was blocked.
    if (
      !isDesktop &&
      (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment')
    ) {
      await signInWithRedirect(auth, googleProvider);
      return null;
    }
    throw err;
  }
}

export async function signInWithEmail(email: string, password: string): Promise<User> {
  const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
  return cred.user;
}

async function sendVerificationEmailReliable(user: User, lang: 'de' | 'en' = 'de'): Promise<void> {
  auth.languageCode = lang;
  try {
    await sendEmailVerification(user, { url: 'https://universal-music.ai.studio' });
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    // If action URL domain isn't allowlisted yet or fails, retry with Firebase default handler
    if (
      code.includes('unauthorized-continue-uri') ||
      code.includes('invalid-continue-uri') ||
      code.includes('missing-continue-uri')
    ) {
      await sendEmailVerification(user);
      return;
    }
    throw err;
  }
}

export async function registerWithEmail(
  email: string,
  password: string,
  displayName?: string,
  lang: 'de' | 'en' = 'de',
): Promise<{ user: User; verificationSent: boolean; verificationError?: string }> {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  const cleanName = (displayName || email.split('@')[0] || 'User').trim().slice(0, 120);
  if (cleanName) {
    await updateProfile(cred.user, { displayName: cleanName }).catch(() => {
      // Non-fatal if profile name update fails
    });
  }
  try {
    await sendVerificationEmailReliable(cred.user, lang);
    return { user: cred.user, verificationSent: true };
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : err instanceof Error
          ? err.message
          : 'send-failed';
    return { user: cred.user, verificationSent: false, verificationError: code };
  }
}

export async function sendVerificationEmailToCurrentUser(lang: 'de' | 'en' = 'de'): Promise<void> {
  if (!auth.currentUser) throw new Error('Kein Benutzer angemeldet');
  await sendVerificationEmailReliable(auth.currentUser, lang);
}

export async function sendPasswordReset(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim());
}

export async function reloadCurrentUser(): Promise<User | null> {
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

export async function signOutAccount(): Promise<void> {
  knownDocPaths.clear();
  await signOut(auth);
}

export function isPrimaryAdminEmail(user: User | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.trim().toLowerCase() === PRIMARY_ADMIN_EMAIL;
}

export async function syncAndCheckAdminProfile(
  user: User,
): Promise<{ isAdmin: boolean; adminModeEnabled: boolean }> {
  if (!user.emailVerified) {
    return { isAdmin: false, adminModeEnabled: false };
  }

  let hasAdminGrant = isPrimaryAdminEmail(user);
  if (!hasAdminGrant) {
    const adminPath = `admins/${user.uid}`;
    try {
      const adminSnap = await getDoc(doc(db, 'admins', user.uid));
      hasAdminGrant = adminSnap.exists();
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, adminPath);
    }
  }

  const userPath = `users/${user.uid}`;
  let adminModeEnabled = false;
  const safeEmail = (user.email || '').slice(0, 254);
  const safeDisplayName = (
    user.displayName ||
    safeEmail.split('@')[0] ||
    'User'
  ).slice(0, 120);
  const safePhoto = (user.photoURL || '').slice(0, 512);

  try {
    const userRef = doc(db, 'users', user.uid);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      await setDoc(userRef, {
        uid: user.uid,
        email: safeEmail,
        displayName: safeDisplayName,
        photoURL: safePhoto,
        adminModeEnabled: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      adminModeEnabled = false;
    } else {
      const data = snap.data() as {
        adminModeEnabled?: boolean;
        displayName?: string;
        email?: string;
        photoURL?: string;
      };
      adminModeEnabled = hasAdminGrant && Boolean(data.adminModeEnabled);
      if (
        data.displayName !== safeDisplayName ||
        data.email !== safeEmail ||
        (data.photoURL || '') !== safePhoto
      ) {
        await updateDoc(userRef, {
          displayName: safeDisplayName,
          email: safeEmail,
          photoURL: safePhoto,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }

  return { isAdmin: hasAdminGrant, adminModeEnabled };
}

export async function saveAdminModePreference(
  uid: string,
  enabled: boolean,
): Promise<void> {
  const userPath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      adminModeEnabled: enabled,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, userPath);
  }
}

// ============================================================
// Per-User Cloud Library, Behavior Stats & Hate/Love Sync
// ============================================================

const knownDocPaths = new Set<string>();

function canSyncCloud(uid: string | undefined): uid is string {
  return Boolean(
    uid &&
      auth.currentUser &&
      auth.currentUser.uid === uid &&
      auth.currentUser.emailVerified,
  );
}

const VALID_PLATFORMS = new Set<MusicPlatformId>([
  'apple-music',
  'spotify',
  'soundcloud',
  'youtube-music',
  'deezer',
  'tidal',
]);

export function toSafeDocKey(raw: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i << 1);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hash = `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return slug ? `t_${slug}_${hash}` : `t_${hash}`;
}

function sanitizeTrackPayload(track: TrackItem) {
  const safePlatform: MusicPlatformId = VALID_PLATFORMS.has(track.platform)
    ? track.platform
    : 'apple-music';
  const safeType: 'song' | 'album' | 'artist' =
    track.type === 'album' || track.type === 'artist' ? track.type : 'song';
  const duration =
    typeof track.durationMs === 'number' &&
    Number.isFinite(track.durationMs) &&
    track.durationMs >= 0
      ? Math.min(86_400_000, Math.round(track.durationMs))
      : null;
  return {
    trackId: String(track.id || 'unknown').slice(0, 240),
    platform: safePlatform,
    title: String(track.title || '').slice(0, 260),
    artist: String(track.artist || '').slice(0, 260),
    album: String(track.album || '').slice(0, 260),
    coverUrl: track.coverUrl ? String(track.coverUrl).slice(0, 1000) : null,
    externalUrl: String(track.externalUrl || '').slice(0, 1000),
    previewUrl: track.previewUrl ? String(track.previewUrl).slice(0, 1000) : null,
    releaseDate: track.releaseDate ? String(track.releaseDate).slice(0, 40) : null,
    durationMs: duration,
    trackType: safeType,
  };
}

function docToTrack(data: DocumentData): TrackItem | null {
  if (
    typeof data.trackId !== 'string' ||
    typeof data.title !== 'string' ||
    typeof data.artist !== 'string'
  ) {
    return null;
  }
  const platform = VALID_PLATFORMS.has(data.platform as MusicPlatformId)
    ? (data.platform as MusicPlatformId)
    : 'apple-music';
  const trackType =
    data.trackType === 'album' || data.trackType === 'artist'
      ? data.trackType
      : 'song';
  return {
    id: data.trackId,
    platform,
    title: data.title,
    artist: data.artist,
    album: typeof data.album === 'string' ? data.album : '',
    coverUrl: typeof data.coverUrl === 'string' ? data.coverUrl : null,
    externalUrl: typeof data.externalUrl === 'string' ? data.externalUrl : '',
    previewUrl: typeof data.previewUrl === 'string' ? data.previewUrl : null,
    releaseDate: typeof data.releaseDate === 'string' ? data.releaseDate : null,
    durationMs: typeof data.durationMs === 'number' ? data.durationMs : null,
    type: trackType,
  };
}

export interface UserCloudData {
  favorites: TrackItem[];
  recentlyPlayed: PlayedTrackEntry[];
  playlists: Playlist[];
  behaviorStats: Record<string, TrackBehaviorStat>;
  swipes: Record<string, SwipeEntry>;
}

export async function loadUserCloudData(uid: string): Promise<UserCloudData | null> {
  if (!canSyncCloud(uid)) return null;
  knownDocPaths.clear();

  const favPath = `users/${uid}/favorites`;
  const recPath = `users/${uid}/recent`;
  const plPath = `users/${uid}/playlists`;
  const behPath = `users/${uid}/behavior`;
  const swpPath = `users/${uid}/swipes`;

  try {
    const [favSnap, recSnap, plSnap, behSnap, swpSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, favPath),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(100),
        ),
      ),
      getDocs(
        query(
          collection(db, recPath),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(50),
        ),
      ),
      getDocs(
        query(
          collection(db, plPath),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(40),
        ),
      ),
      getDocs(
        query(
          collection(db, behPath),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(150),
        ),
      ),
      getDocs(
        query(
          collection(db, swpPath),
          where('ownerId', '==', uid),
          orderBy('updatedAt', 'desc'),
          limit(200),
        ),
      ),
    ]);

    const favorites: TrackItem[] = [];
    for (const d of favSnap.docs) {
      knownDocPaths.add(`${favPath}/${d.id}`);
      const tr = docToTrack(d.data());
      if (tr) favorites.push(tr);
    }

    const recentlyPlayed: PlayedTrackEntry[] = [];
    for (const d of recSnap.docs) {
      knownDocPaths.add(`${recPath}/${d.id}`);
      const data = d.data();
      const tr = docToTrack(data);
      if (tr) {
        recentlyPlayed.push({
          track: tr,
          playedAt:
            typeof data.playedAtIso === 'string'
              ? data.playedAtIso
              : new Date().toISOString(),
        });
      }
    }

    const playlists: Playlist[] = [];
    await Promise.all(
      plSnap.docs.map(async (plDoc) => {
        knownDocPaths.add(`${plPath}/${plDoc.id}`);
        const plData = plDoc.data();
        const tracksPath = `${plPath}/${plDoc.id}/tracks`;
        const trSnap = await getDocs(
          query(
            collection(db, tracksPath),
            where('ownerId', '==', uid),
            limit(100),
          ),
        );
        const tracks: TrackItem[] = [];
        for (const trDoc of trSnap.docs) {
          knownDocPaths.add(`${tracksPath}/${trDoc.id}`);
          const tr = docToTrack(trDoc.data());
          if (tr) tracks.push(tr);
        }
        playlists.push({
          id: typeof plData.playlistId === 'string' ? plData.playlistId : plDoc.id,
          name: typeof plData.name === 'string' ? plData.name : 'Playlist',
          coverUrl: typeof plData.coverUrl === 'string' ? plData.coverUrl : null,
          createdAt:
            typeof plData.createdAtIso === 'string'
              ? plData.createdAtIso
              : new Date().toISOString(),
          tracks,
        });
      }),
    );

    const behaviorStats: Record<string, TrackBehaviorStat> = {};
    for (const d of behSnap.docs) {
      knownDocPaths.add(`${behPath}/${d.id}`);
      const data = d.data();
      const tr = docToTrack(data);
      if (tr) {
        behaviorStats[tr.id] = {
          track: tr,
          playCount: typeof data.playCount === 'number' ? data.playCount : 0,
          totalListenMs:
            typeof data.totalListenMs === 'number' ? data.totalListenMs : 0,
          skipCount: typeof data.skipCount === 'number' ? data.skipCount : 0,
          repeatCount: typeof data.repeatCount === 'number' ? data.repeatCount : 0,
          lastPlayedAt:
            typeof data.lastPlayedAtIso === 'string'
              ? data.lastPlayedAtIso
              : new Date().toISOString(),
          lastSkippedAt:
            typeof data.lastSkippedAtIso === 'string' ? data.lastSkippedAtIso : null,
        };
      }
    }

    const swipes: Record<string, SwipeEntry> = {};
    for (const d of swpSnap.docs) {
      knownDocPaths.add(`${swpPath}/${d.id}`);
      const data = d.data();
      const tr = docToTrack(data);
      const verdict: SwipeVerdict | null =
        data.verdict === 'love' || data.verdict === 'hate' ? data.verdict : null;
      if (tr && verdict) {
        swipes[tr.id] = {
          track: tr,
          verdict,
          swipedAt:
            typeof data.swipedAtIso === 'string'
              ? data.swipedAtIso
              : new Date().toISOString(),
        };
      }
    }

    return { favorites, recentlyPlayed, playlists, behaviorStats, swipes };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, `users/${uid}`);
  }
}

async function upsertScopedDoc(
  path: string,
  createFields: Record<string, unknown>,
  updateFields: Record<string, unknown>,
): Promise<void> {
  const ref = doc(db, path);
  try {
    if (knownDocPaths.has(path)) {
      await updateDoc(ref, { ...updateFields, updatedAt: serverTimestamp() });
      return;
    }
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      knownDocPaths.add(path);
      await updateDoc(ref, { ...updateFields, updatedAt: serverTimestamp() });
    } else {
      await setDoc(ref, {
        ...createFields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      knownDocPaths.add(path);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncFavoriteUpsert(uid: string, track: TrackItem): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const key = toSafeDocKey(track.id);
  const path = `users/${uid}/favorites/${key}`;
  const base = sanitizeTrackPayload(track);
  await upsertScopedDoc(
    path,
    { ownerId: uid, ...base },
    {
      title: base.title,
      artist: base.artist,
      album: base.album,
      coverUrl: base.coverUrl,
      externalUrl: base.externalUrl,
      previewUrl: base.previewUrl,
      releaseDate: base.releaseDate,
      durationMs: base.durationMs,
      trackType: base.trackType,
    },
  );
}

export async function syncFavoriteDelete(uid: string, trackId: string): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const path = `users/${uid}/favorites/${toSafeDocKey(trackId)}`;
  try {
    await deleteDoc(doc(db, path));
    knownDocPaths.delete(path);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncRecentUpsert(
  uid: string,
  entry: PlayedTrackEntry,
): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const path = `users/${uid}/recent/${toSafeDocKey(entry.track.id)}`;
  const base = sanitizeTrackPayload(entry.track);
  const playedAtIso = entry.playedAt.slice(0, 40);
  await upsertScopedDoc(
    path,
    { ownerId: uid, ...base, playedAtIso },
    {
      title: base.title,
      artist: base.artist,
      album: base.album,
      coverUrl: base.coverUrl,
      externalUrl: base.externalUrl,
      previewUrl: base.previewUrl,
      releaseDate: base.releaseDate,
      durationMs: base.durationMs,
      trackType: base.trackType,
      playedAtIso,
    },
  );
}

function sanitizePlaylistCoverUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 120_000) return null;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^data:image\/(jpeg|jpg|png|webp);base64,/i.test(trimmed)) return trimmed;
  return null;
}

export async function syncPlaylistUpsert(uid: string, playlist: Playlist): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const safePlId = toSafeDocKey(playlist.id);
  const path = `users/${uid}/playlists/${safePlId}`;
  const name = playlist.name.trim().slice(0, 120) || 'Playlist';
  const coverUrl = sanitizePlaylistCoverUrl(playlist.coverUrl);
  await upsertScopedDoc(
    path,
    {
      ownerId: uid,
      playlistId: safePlId,
      name,
      coverUrl,
      createdAtIso: playlist.createdAt.slice(0, 40),
    },
    { name, coverUrl },
  );
}

export async function syncPlaylistDelete(uid: string, playlistId: string): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const safePlId = toSafeDocKey(playlistId);
  const path = `users/${uid}/playlists/${safePlId}`;
  try {
    await deleteDoc(doc(db, path));
    knownDocPaths.delete(path);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncPlaylistTrackUpsert(
  uid: string,
  playlist: Playlist,
  track: TrackItem,
): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const safePlId = toSafeDocKey(playlist.id);
  await syncPlaylistUpsert(uid, playlist);
  const path = `users/${uid}/playlists/${safePlId}/tracks/${toSafeDocKey(track.id)}`;
  const base = sanitizeTrackPayload(track);
  await upsertScopedDoc(
    path,
    { ownerId: uid, ...base },
    {
      title: base.title,
      artist: base.artist,
      album: base.album,
      coverUrl: base.coverUrl,
      externalUrl: base.externalUrl,
      previewUrl: base.previewUrl,
      releaseDate: base.releaseDate,
      durationMs: base.durationMs,
      trackType: base.trackType,
    },
  );
}

export async function syncPlaylistTrackDelete(
  uid: string,
  playlistId: string,
  trackId: string,
): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const safePlId = toSafeDocKey(playlistId);
  const path = `users/${uid}/playlists/${safePlId}/tracks/${toSafeDocKey(trackId)}`;
  try {
    await deleteDoc(doc(db, path));
    knownDocPaths.delete(path);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function syncBehaviorUpsert(
  uid: string,
  stat: TrackBehaviorStat,
): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const path = `users/${uid}/behavior/${toSafeDocKey(stat.track.id)}`;
  const base = sanitizeTrackPayload(stat.track);
  const fields = {
    title: base.title,
    artist: base.artist,
    album: base.album,
    coverUrl: base.coverUrl,
    externalUrl: base.externalUrl,
    previewUrl: base.previewUrl,
    releaseDate: base.releaseDate,
    durationMs: base.durationMs,
    trackType: base.trackType,
    playCount: Math.max(0, Math.min(1_000_000, Math.round(stat.playCount))),
    totalListenMs: Math.max(0, Math.min(100_000_000_000, Math.round(stat.totalListenMs))),
    skipCount: Math.max(0, Math.min(1_000_000, Math.round(stat.skipCount))),
    repeatCount: Math.max(0, Math.min(1_000_000, Math.round(stat.repeatCount))),
    lastPlayedAtIso: stat.lastPlayedAt.slice(0, 40),
    lastSkippedAtIso: stat.lastSkippedAt ? stat.lastSkippedAt.slice(0, 40) : null,
  };
  await upsertScopedDoc(
    path,
    { ownerId: uid, ...base, ...fields },
    fields,
  );
}

export async function syncSwipeUpsert(uid: string, entry: SwipeEntry): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const path = `users/${uid}/swipes/${toSafeDocKey(entry.track.id)}`;
  const base = sanitizeTrackPayload(entry.track);
  const fields = {
    title: base.title,
    artist: base.artist,
    album: base.album,
    coverUrl: base.coverUrl,
    externalUrl: base.externalUrl,
    previewUrl: base.previewUrl,
    releaseDate: base.releaseDate,
    durationMs: base.durationMs,
    trackType: base.trackType,
    verdict: entry.verdict,
    swipedAtIso: entry.swipedAt.slice(0, 40),
  };
  await upsertScopedDoc(
    path,
    { ownerId: uid, ...base, ...fields },
    fields,
  );
}

export async function syncSwipeDelete(uid: string, trackId: string): Promise<void> {
  if (!canSyncCloud(uid)) return;
  const path = `users/${uid}/swipes/${toSafeDocKey(trackId)}`;
  try {
    await deleteDoc(doc(db, path));
    knownDocPaths.delete(path);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
