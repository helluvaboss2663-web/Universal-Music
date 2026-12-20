import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type OAuthProviderId =
  | 'spotify'
  | 'soundcloud'
  | 'youtube'
  | 'deezer'
  | 'tidal'
  | 'google-signin';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
export const SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days so Spotify stays connected across restarts
const MAX_SESSIONS = 5000;
const PAIR_TTL_MS = 5 * 60 * 1000;
const MAX_PENDING_PAIRS = 1000;

export const PUBLISHED_WEB_ORIGIN = 'https://universal-music.ai.studio';
export const PUBLISHED_RUN_ORIGIN = 'https://universal-music-112392693156.europe-west3.run.app';
const ALLOWED_TAURI_ORIGINS = new Set([
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
]);

interface PendingStateEntry {
  provider: OAuthProviderId;
  nonceHash: string;
  codeVerifier?: string;
  pairIdHash?: string;
  isDesktop?: boolean;
  openerOrigin?: string;
  expiresAt: number;
}

interface PendingPairEntry {
  status: 'pending' | 'ready' | 'error';
  claimCode?: string;
  provider?: OAuthProviderId;
  error?: string;
  expiresAt: number;
}

interface PendingGoogleSignInPair {
  status: 'pending' | 'ready' | 'error';
  idToken?: string;
  clientId?: string;
  error?: string;
  expiresAt: number;
}

export interface ProviderTokenRecord {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // ms epoch
  displayName?: string;
  avatarUrl?: string;
  accountId?: string;
  accountProduct?: string;
  profileUrl?: string;
  lastError?: string;
}

interface SessionEntry {
  providers: Partial<Record<OAuthProviderId, ProviderTokenRecord>>;
  expiresAt: number;
}

interface PendingClaimEntry {
  sessionId: string;
  provider: OAuthProviderId;
  expiresAt: number;
}

const CLAIM_TTL_MS = 2 * 60 * 1000;
const MAX_PENDING_CLAIMS = 1000;

const globalStore = globalThis as typeof globalThis & {
  __umOauthPendingStates?: Map<string, PendingStateEntry>;
  __umOauthSessions?: Map<string, SessionEntry>;
  __umOauthPendingClaims?: Map<string, PendingClaimEntry>;
  __umOauthPendingPairs?: Map<string, PendingPairEntry>;
  __umGoogleSignInPairs?: Map<string, PendingGoogleSignInPair>;
  __umOauthSessionsLoaded?: boolean;
  __umOauthPersistFn?: ((sessionId: string, entry: SessionEntry | null) => void) | null;
  __umOauthLoadFn?: ((sessionId: string) => Promise<SessionEntry | null>) | null;
};

const pendingStates = (globalStore.__umOauthPendingStates ??= new Map());
const sessions = (globalStore.__umOauthSessions ??= new Map());
const pendingClaims = (globalStore.__umOauthPendingClaims ??= new Map());
const pendingPairs = (globalStore.__umOauthPendingPairs ??= new Map());
const googleSignInPairs = (globalStore.__umGoogleSignInPairs ??= new Map());

const SESSION_STORE_DIR = path.resolve(process.cwd(), '.um-sessions');
const SESSION_STORE_FILE = path.join(SESSION_STORE_DIR, 'sessions.enc');

function getSessionCipherKey(): Buffer | null {
  const seed =
    process.env['SESSION_ENCRYPTION_KEY'] ||
    process.env['SPOTIFY_CLIENT_SECRET'] ||
    process.env['YOUTUBE_CLIENT_SECRET'] ||
    process.env['SOUNDCLOUD_CLIENT_SECRET'] ||
    process.env['TIDAL_CLIENT_SECRET'] ||
    process.env['DEEZER_APP_SECRET'] ||
    '';
  if (!seed) return null;
  return crypto.createHash('sha256').update(`um-session-v1:${seed}`, 'utf8').digest();
}

export function encryptSessionPayload(data: unknown): string {
  const key = getSessionCipherKey();
  const plaintext = JSON.stringify(data);
  if (!key) {
    return JSON.stringify({ alg: 'plain', data: plaintext });
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return JSON.stringify({
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  });
}

export function decryptSessionPayload<T>(raw: string): T | null {
  try {
    const parsed = JSON.parse(raw) as {
      alg?: string;
      iv?: string;
      tag?: string;
      data?: string;
    };
    if (!parsed || typeof parsed.data !== 'string') return null;
    if (parsed.alg === 'plain') {
      return JSON.parse(parsed.data) as T;
    }
    if (parsed.alg === 'aes-256-gcm' && parsed.iv && parsed.tag) {
      const key = getSessionCipherKey();
      if (!key) return null;
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(parsed.iv, 'base64'),
      );
      decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(parsed.data, 'base64')),
        decipher.final(),
      ]);
      return JSON.parse(decrypted.toString('utf8')) as T;
    }
    return null;
  } catch {
    return null;
  }
}

let persistTimer: NodeJS.Timeout | null = null;

function ensureSessionsLoadedFromDisk(): void {
  if (globalStore.__umOauthSessionsLoaded) return;
  globalStore.__umOauthSessionsLoaded = true;
  try {
    if (!fs.existsSync(SESSION_STORE_FILE)) return;
    const raw = fs.readFileSync(SESSION_STORE_FILE, 'utf8');
    const restored = decryptSessionPayload<Array<[string, SessionEntry]>>(raw);
    if (!Array.isArray(restored)) return;
    const now = Date.now();
    for (const [sid, entry] of restored) {
      if (
        typeof sid === 'string' &&
        entry &&
        typeof entry === 'object' &&
        typeof entry.expiresAt === 'number' &&
        entry.expiresAt > now
      ) {
        sessions.set(sid, entry);
      }
    }
  } catch {
    // Ignore unreadable stale session file
  }
}

function scheduleDiskPersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      fs.mkdirSync(SESSION_STORE_DIR, { recursive: true, mode: 0o700 });
      const now = Date.now();
      const entries: Array<[string, SessionEntry]> = [];
      for (const [sid, entry] of sessions.entries()) {
        if (entry.expiresAt > now) {
          entries.push([sid, entry]);
        }
      }
      const payload = encryptSessionPayload(entries);
      const tmpPath = `${SESSION_STORE_FILE}.tmp`;
      fs.writeFileSync(tmpPath, payload, { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmpPath, SESSION_STORE_FILE);
    } catch {
      // Non-fatal in read-only runtimes
    }
  }, 150);
  persistTimer.unref?.();
}

export function configureExternalSessionStore(hooks: {
  persist: (sessionId: string, entry: SessionEntry | null) => void;
  load: (sessionId: string) => Promise<SessionEntry | null>;
}): void {
  globalStore.__umOauthPersistFn = hooks.persist;
  globalStore.__umOauthLoadFn = hooks.load;
}

export async function hydrateSessionIfMissing(
  sessionId: string | undefined,
): Promise<void> {
  if (!sessionId) return;
  ensureSessionsLoadedFromDisk();
  const existing = sessions.get(sessionId);
  if (existing && existing.expiresAt > Date.now()) return;
  const loader = globalStore.__umOauthLoadFn;
  if (!loader) return;
  try {
    const loaded = await loader(sessionId);
    if (loaded && loaded.expiresAt > Date.now()) {
      sessions.set(sessionId, loaded);
      scheduleDiskPersist();
    }
  } catch {
    // Ignore external store load errors
  }
}

export function hashSessionId(sessionId: string): string {
  return crypto.createHash('sha256').update(`um-sid:${sessionId}`, 'utf8').digest('hex');
}

ensureSessionsLoadedFromDisk();

export const STATE_COOKIE_NAME = 'um_oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'um_oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

function getTrustedOrigins(extraOrigin?: string): string[] {
  const set = new Set<string>([
    getExpectedOrigin(),
    PUBLISHED_WEB_ORIGIN,
    PUBLISHED_RUN_ORIGIN,
    ...ALLOWED_TAURI_ORIGINS,
  ]);
  if (extraOrigin && isAllowedRequestOrigin(extraOrigin)) {
    set.add(extraOrigin);
  }
  return Array.from(set);
}

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  hostHeader?: string | undefined,
): boolean {
  if (!originHeader) return false;
  try {
    if (originHeader === getExpectedOrigin()) return true;
    if (originHeader === PUBLISHED_WEB_ORIGIN) return true;
    if (originHeader === PUBLISHED_RUN_ORIGIN) return true;
    if (ALLOWED_TAURI_ORIGINS.has(originHeader)) return true;
    const parsed = new URL(originHeader);
    if (
      hostHeader &&
      (parsed.protocol === 'https:' ||
        parsed.hostname === 'localhost' ||
        parsed.hostname === '127.0.0.1') &&
      parsed.host === hostHeader
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

function isValidPairId(pairId: string | undefined): pairId is string {
  return typeof pairId === 'string' && /^[a-f0-9-]{24,96}$/i.test(pairId);
}

function prunePairs(): void {
  const now = Date.now();
  for (const [key, entry] of pendingPairs.entries()) {
    if (entry.expiresAt <= now) pendingPairs.delete(key);
  }
  while (pendingPairs.size >= MAX_PENDING_PAIRS) {
    const oldest = pendingPairs.keys().next().value;
    if (!oldest) break;
    pendingPairs.delete(oldest);
  }
}

export function registerOAuthPair(pairId: string | undefined): string | undefined {
  if (!isValidPairId(pairId)) return undefined;
  prunePairs();
  const hash = sha256Hex(pairId);
  pendingPairs.set(hash, {
    status: 'pending',
    expiresAt: Date.now() + PAIR_TTL_MS,
  });
  return hash;
}

export function fulfillOAuthPairSuccess(
  pairIdHash: string | undefined,
  claimCode: string,
  provider: OAuthProviderId,
): void {
  if (!pairIdHash) return;
  prunePairs();
  pendingPairs.set(pairIdHash, {
    status: 'ready',
    claimCode,
    provider,
    expiresAt: Date.now() + CLAIM_TTL_MS,
  });
}

export function fulfillOAuthPairError(
  pairIdHash: string | undefined,
  errorMessage: string,
): void {
  if (!pairIdHash) return;
  prunePairs();
  pendingPairs.set(pairIdHash, {
    status: 'error',
    error: errorMessage,
    expiresAt: Date.now() + CLAIM_TTL_MS,
  });
}

export function pollOAuthPair(
  pairId: string | undefined,
):
  | { state: 'missing' }
  | { state: 'pending' }
  | { state: 'error'; error: string }
  | { state: 'ready'; claimCode: string; provider: OAuthProviderId } {
  if (!isValidPairId(pairId)) return { state: 'missing' };
  const hash = sha256Hex(pairId);
  const entry = pendingPairs.get(hash);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) pendingPairs.delete(hash);
    return { state: 'missing' };
  }
  if (entry.status === 'pending') {
    return { state: 'pending' };
  }
  pendingPairs.delete(hash); // Single-use once resolved
  if (entry.status === 'ready' && entry.claimCode && entry.provider) {
    return { state: 'ready', claimCode: entry.claimCode, provider: entry.provider };
  }
  return { state: 'error', error: entry.error || 'Anmeldung fehlgeschlagen' };
}

function pruneGoogleSignInPairs(): void {
  const now = Date.now();
  for (const [key, entry] of googleSignInPairs.entries()) {
    if (entry.expiresAt <= now) googleSignInPairs.delete(key);
  }
  while (googleSignInPairs.size >= MAX_PENDING_PAIRS) {
    const oldest = googleSignInPairs.keys().next().value;
    if (!oldest) break;
    googleSignInPairs.delete(oldest);
  }
}

export function registerGoogleSignInPair(pairId: string | undefined): string | undefined {
  if (!isValidPairId(pairId)) return undefined;
  pruneGoogleSignInPairs();
  const hash = sha256Hex(pairId);
  googleSignInPairs.set(hash, {
    status: 'pending',
    expiresAt: Date.now() + PAIR_TTL_MS,
  });
  return hash;
}

export function fulfillGoogleSignInSuccess(
  pairIdHash: string | undefined,
  idToken: string,
  clientId: string,
): void {
  if (!pairIdHash) return;
  pruneGoogleSignInPairs();
  googleSignInPairs.set(pairIdHash, {
    status: 'ready',
    idToken,
    clientId,
    expiresAt: Date.now() + CLAIM_TTL_MS,
  });
}

export function fulfillGoogleSignInError(
  pairIdHash: string | undefined,
  errorMessage: string,
): void {
  if (!pairIdHash) return;
  pruneGoogleSignInPairs();
  googleSignInPairs.set(pairIdHash, {
    status: 'error',
    error: errorMessage,
    expiresAt: Date.now() + CLAIM_TTL_MS,
  });
}

export function pollGoogleSignInPair(
  pairId: string | undefined,
):
  | { state: 'missing' }
  | { state: 'pending' }
  | { state: 'error'; error: string }
  | { state: 'ready'; idToken: string; clientId: string } {
  if (!isValidPairId(pairId)) return { state: 'missing' };
  const hash = sha256Hex(pairId);
  const entry = googleSignInPairs.get(hash);
  if (!entry || entry.expiresAt <= Date.now()) {
    if (entry) googleSignInPairs.delete(hash);
    return { state: 'missing' };
  }
  if (entry.status === 'pending') {
    return { state: 'pending' };
  }
  googleSignInPairs.delete(hash); // Single-use memory-only token delivery
  if (entry.status === 'ready' && entry.idToken && entry.clientId) {
    return { state: 'ready', idToken: entry.idToken, clientId: entry.clientId };
  }
  return { state: 'error', error: entry.error || 'Google-Anmeldung fehlgeschlagen' };
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto
    .createHash('sha256')
    .update(codeVerifier, 'ascii')
    .digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function createOAuthState(
  provider: OAuthProviderId,
  codeVerifier?: string,
  meta?: {
    pairIdHash?: string;
    isDesktop?: boolean;
    openerOrigin?: string;
  },
): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }

  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  const safeOpener =
    meta?.openerOrigin && isAllowedRequestOrigin(meta.openerOrigin)
      ? meta.openerOrigin
      : undefined;
  pendingStates.set(state, {
    provider,
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    pairIdHash: meta?.pairIdHash,
    isDesktop: Boolean(meta?.isDesktop),
    openerOrigin: safeOpener,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): {
  provider: OAuthProviderId;
  codeVerifier?: string;
  pairIdHash?: string;
  isDesktop?: boolean;
  openerOrigin?: string;
} | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = pendingStates.get(incomingState);
  if (!entry) return null;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return null;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return null;
  }
  return {
    provider: entry.provider,
    codeVerifier: entry.codeVerifier,
    pairIdHash: entry.pairIdHash,
    isDesktop: entry.isDesktop,
    openerOrigin: entry.openerOrigin,
  };
}

export function createSessionClaimCode(
  sessionId: string,
  provider: OAuthProviderId,
): string {
  const now = Date.now();
  for (const [key, entry] of pendingClaims.entries()) {
    if (entry.expiresAt <= now) pendingClaims.delete(key);
  }
  while (pendingClaims.size >= MAX_PENDING_CLAIMS) {
    const oldestKey = pendingClaims.keys().next().value;
    if (!oldestKey) break;
    pendingClaims.delete(oldestKey);
  }
  const code = crypto.randomBytes(32).toString('hex');
  pendingClaims.set(code, {
    sessionId,
    provider,
    expiresAt: now + CLAIM_TTL_MS,
  });
  return code;
}

export function consumeSessionClaimCode(
  claimCode: string | undefined,
): { sessionId: string; provider: OAuthProviderId } | null {
  if (!claimCode || typeof claimCode !== 'string') return null;
  const entry = pendingClaims.get(claimCode);
  if (!entry) return null;
  pendingClaims.delete(claimCode); // Single-use
  if (entry.expiresAt <= Date.now()) return null;
  return { sessionId: entry.sessionId, provider: entry.provider };
}

export function mergeOrKeepSession(
  existingSessionId: string | undefined,
  claimedSessionId: string,
): string {
  pruneSessions();
  const claimed = sessions.get(claimedSessionId);
  if (!existingSessionId || existingSessionId === claimedSessionId) {
    return claimedSessionId;
  }
  const existing = sessions.get(existingSessionId);
  if (!existing) {
    return claimedSessionId;
  }
  if (claimed) {
    existing.providers = {
      ...existing.providers,
      ...claimed.providers,
    };
    existing.expiresAt = Date.now() + SESSION_TTL_MS;
    scheduleDiskPersist();
    globalStore.__umOauthPersistFn?.(existingSessionId, existing);
  }
  return existingSessionId;
}

function pruneSessions(): void {
  const now = Date.now();
  let removed = false;
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) {
      sessions.delete(key);
      removed = true;
    }
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
    removed = true;
  }
  if (removed) {
    scheduleDiskPersist();
  }
}

export function getOrCreateSessionId(existingId: string | undefined): string {
  pruneSessions();
  if (existingId && sessions.has(existingId)) {
    const entry = sessions.get(existingId)!;
    entry.expiresAt = Date.now() + SESSION_TTL_MS;
    scheduleDiskPersist();
    return existingId;
  }
  const newId = crypto.randomBytes(32).toString('hex');
  const entry: SessionEntry = {
    providers: {},
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  sessions.set(newId, entry);
  scheduleDiskPersist();
  return newId;
}

export function saveProviderToken(
  sessionId: string,
  provider: OAuthProviderId,
  token: ProviderTokenRecord,
): void {
  pruneSessions();
  const entry = sessions.get(sessionId) ?? {
    providers: {},
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  entry.providers[provider] = token;
  entry.expiresAt = Date.now() + SESSION_TTL_MS;
  sessions.set(sessionId, entry);
  scheduleDiskPersist();
  globalStore.__umOauthPersistFn?.(sessionId, entry);
}

export function getProviderToken(
  sessionId: string | undefined,
  provider: OAuthProviderId,
): ProviderTokenRecord | undefined {
  if (!sessionId) return undefined;
  const entry = sessions.get(sessionId);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    scheduleDiskPersist();
    globalStore.__umOauthPersistFn?.(sessionId, null);
    return undefined;
  }
  return entry.providers[provider];
}

export function deleteProviderToken(
  sessionId: string | undefined,
  provider: OAuthProviderId,
): void {
  if (!sessionId) return;
  const entry = sessions.get(sessionId);
  if (!entry) return;
  delete entry.providers[provider];
  scheduleDiskPersist();
  globalStore.__umOauthPersistFn?.(sessionId, entry);
}

function escapeHtmlText(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderOAuthCallbackHtml(
  success: boolean,
  provider?: OAuthProviderId,
  errorMessage?: string,
  claimCode?: string,
  options?: { isDesktop?: boolean; openerOrigin?: string },
): string {
  const payload = success
    ? {
        type: 'OAUTH_AUTH_SUCCESS',
        provider: provider || null,
        claimCode: claimCode || null,
      }
    : {
        type: 'OAUTH_AUTH_ERROR',
        provider: provider || null,
        error: errorMessage || 'Authentication failed',
      };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const targets = getTrustedOrigins(options?.openerOrigin);
  const safeTargetsJson = JSON.stringify(targets).replace(/</g, '\\u003c');
  const isDesktop = Boolean(options?.isDesktop);

  const safeErrorDetail = errorMessage ? ` (${escapeHtmlText(errorMessage)})` : '';
  const statusText = success
    ? isDesktop
      ? provider === 'google-signin'
        ? 'Erfolgreich mit Google angemeldet! Du kannst dieses Browser-Tab jetzt schließen und zur Universal Music Desktop-App zurückkehren.'
        : 'Erfolgreich verbunden! Du kannst dieses Browser-Tab jetzt schließen und zur Universal Music Desktop-App zurückkehren.'
      : 'Verbindung erfolgreich. Dieses Fenster schließt sich automatisch.'
    : `Anmeldung fehlgeschlagen${safeErrorDetail}. Bitte schließe dieses Fenster und versuche es erneut.`;

  return `<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <title>Universal Music – OAuth</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #0d1014; color: #f4f4f5; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      p { max-width: 440px; line-height: 1.6; color: #d4d4d8; font-size: 15px; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        var success = ${success ? 'true' : 'false'};
        var isDesktop = ${isDesktop ? 'true' : 'false'};
        var targets = ${safeTargetsJson};
        if (window.opener && !isDesktop) {
          targets.push(window.location.origin);
          for (var i = 0; i < targets.length; i++) {
            try {
              window.opener.postMessage(msg, targets[i]);
            } catch (_e) {}
          }
          setTimeout(function () {
            try { window.close(); } catch (_e) {}
          }, 250);
        } else if (success && !isDesktop) {
          setTimeout(function () {
            window.location.href = '${PUBLISHED_WEB_ORIGIN}';
          }, 1200);
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
