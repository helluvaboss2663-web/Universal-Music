import crypto from 'node:crypto';

export type OAuthProviderId = 'spotify' | 'soundcloud' | 'youtube' | 'deezer' | 'tidal';

const STATE_TTL_MS = 10 * 60 * 1000;
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_SESSIONS = 5000;

interface PendingStateEntry {
  provider: OAuthProviderId;
  nonceHash: string;
  codeVerifier?: string;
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

const CLAIM_TTL_MS = 60 * 1000;
const MAX_PENDING_CLAIMS = 1000;

const globalStore = globalThis as typeof globalThis & {
  __umOauthPendingStates?: Map<string, PendingStateEntry>;
  __umOauthSessions?: Map<string, SessionEntry>;
  __umOauthPendingClaims?: Map<string, PendingClaimEntry>;
};

const pendingStates = (globalStore.__umOauthPendingStates ??= new Map());
const sessions = (globalStore.__umOauthSessions ??= new Map());
const pendingClaims = (globalStore.__umOauthPendingClaims ??= new Map());

export const STATE_COOKIE_NAME = 'um_oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'um_oauth_session';

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

const ALLOWED_TAURI_ORIGINS = new Set([
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
]);

export function isAllowedRequestOrigin(
  originHeader: string | undefined,
  hostHeader?: string | undefined,
): boolean {
  if (!originHeader) return false;
  try {
    if (originHeader === getExpectedOrigin()) return true;
    if (ALLOWED_TAURI_ORIGINS.has(originHeader)) return true;
    const parsed = new URL(originHeader);
    if (
      hostHeader &&
      (parsed.protocol === 'https:' || parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') &&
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

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = crypto.randomBytes(48).toString('base64url');
  const codeChallenge = crypto.createHash('sha256').update(codeVerifier, 'ascii').digest('base64url');
  return { codeVerifier, codeChallenge };
}

export function createOAuthState(
  provider: OAuthProviderId,
  codeVerifier?: string,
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
  pendingStates.set(state, {
    provider,
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined,
): { provider: OAuthProviderId; codeVerifier?: string } | null {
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
  return { provider: entry.provider, codeVerifier: entry.codeVerifier };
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
    return existingId;
  }
  const id = crypto.randomBytes(32).toString('hex');
  sessions.set(id, {
    providers: {},
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return id;
}

export function saveProviderToken(
  sessionId: string,
  provider: OAuthProviderId,
  record: ProviderTokenRecord,
): void {
  pruneSessions();
  const existing = sessions.get(sessionId);
  if (existing) {
    existing.providers[provider] = record;
    existing.expiresAt = Date.now() + SESSION_TTL_MS;
  } else {
    sessions.set(sessionId, {
      providers: { [provider]: record },
      expiresAt: Date.now() + SESSION_TTL_MS,
    });
  }
}

export function getProviderToken(
  sessionId: string | undefined,
  provider: OAuthProviderId,
): ProviderTokenRecord | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry.providers[provider] ?? null;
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
  const statusText = success
    ? 'Verbindung erfolgreich. Dieses Fenster schließt sich automatisch.'
    : 'Anmeldung fehlgeschlagen. Du kannst dieses Fenster schließen und es erneut versuchen.';

  return `<!doctype html>
<html lang="de">
  <head>
    <meta charset="utf-8" />
    <title>Universal Music – OAuth</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #0d1014; color: #f4f4f5; display: grid; place-items: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      p { max-width: 360px; line-height: 1.5; color: #d4d4d8; }
    </style>
  </head>
  <body>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          var targets = [
            window.location.origin,
            'http://tauri.localhost',
            'https://tauri.localhost',
            'tauri://localhost',
          ];
          for (var i = 0; i < targets.length; i++) {
            try {
              window.opener.postMessage(msg, targets[i]);
            } catch (_e) {}
          }
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
    <p>${statusText}</p>
  </body>
</html>`;
}
