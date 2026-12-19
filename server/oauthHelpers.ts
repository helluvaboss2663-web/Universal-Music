import crypto from 'node:crypto';

export type OAuthProviderId = 'spotify' | 'soundcloud' | 'youtube' | 'deezer' | 'tidal';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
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

export interface ProviderTokenRecord {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number; // ms epoch
  displayName?: string;
  avatarUrl?: string;
  accountId?: string;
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
};

const pendingStates = (globalStore.__umOauthPendingStates ??= new Map());
const sessions = (globalStore.__umOauthSessions ??= new Map());
const pendingClaims = (globalStore.__umOauthPendingClaims ??= new Map());
const pendingPairs = (globalStore.__umOauthPendingPairs ??= new Map());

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
  }
  return existingSessionId;
}

function pruneSessions(): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
}

export function getOrCreateSessionId(existingId: string | undefined): string {
  pruneSessions();
  if (existingId && sessions.has(existingId)) {
    const entry = sessions.get(existingId)!;
    entry.expiresAt = Date.now() + SESSION_TTL_MS;
    return existingId;
  }
  const newId = crypto.randomBytes(32).toString('hex');
  sessions.set(newId, {
    providers: {},
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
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

  const statusText = success
    ? isDesktop
      ? 'Erfolgreich verbunden! Du kannst dieses Browser-Tab jetzt schließen und zur Universal Music Desktop-App zurückkehren.'
      : 'Verbindung erfolgreich. Dieses Fenster schließt sich automatisch.'
    : 'Anmeldung fehlgeschlagen. Du kannst dieses Fenster schließen und es erneut versuchen.';

  return `<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <title>Universal Music – OAuth</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #0d1014; color: #f4f4f5; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      p { max-width: 400px; line-height: 1.6; color: #d4d4d8; font-size: 15px; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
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
        } else if (!isDesktop) {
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
