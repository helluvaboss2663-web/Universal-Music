import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type Request } from 'express';
import cookieParser from 'cookie-parser';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth, type Auth as AdminAuth } from 'firebase-admin/auth';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { createServer as createViteServer } from 'vite';
import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  STATE_COOKIE_NAME,
  configureExternalSessionStore,
  consumeOAuthState,
  consumeSessionClaimCode,
  createOAuthState,
  createSessionClaimCode,
  decryptSessionPayload,
  deleteProviderToken,
  encryptSessionPayload,
  fulfillGoogleSignInError,
  fulfillGoogleSignInSuccess,
  fulfillOAuthPairError,
  fulfillOAuthPairSuccess,
  generatePkcePair,
  getExpectedOrigin,
  getOrCreateSessionId,
  getProviderToken,
  getRedirectUri,
  hashSessionId,
  hydrateSessionIfMissing,
  isAllowedRequestOrigin,
  mergeOrKeepSession,
  pollGoogleSignInPair,
  pollOAuthPair,
  registerGoogleSignInPair,
  registerOAuthPair,
  renderOAuthCallbackHtml,
  saveProviderToken,
  type OAuthProviderId,
  type ProviderTokenRecord,
} from './server/oauthHelpers.ts';
import {
  fetchAppleMusicDiscovery,
  fetchDeezerDiscovery,
  groupTracksAcrossPlatforms,
  recommendQueueTracks,
  resolveMusicLink,
  resolveSoundCloudStream,
  searchAppleMusic,
  searchDeezer,
  searchSoundCloud,
  searchSpotify,
  searchTidal,
  searchYouTubeMusic,
  type MusicPlatformId,
  type SearchType,
  type TasteSeed,
} from './server/musicServices.ts';
import { fetchTrackLyrics, type LyricLine } from './server/lyricsService.ts';
import { analyzeLyricsSyncWithAI } from './server/aiLyricsSync.ts';
import {
  computeAppBuildId,
  fetchLatestDesktopAssetMeta,
  getRemoteAppConfig,
} from './server/buildMeta.ts';

dotenv.config();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin === 'http://tauri.localhost' ||
    origin === 'https://tauri.localhost' ||
    origin === 'tauri://localhost' ||
    origin === 'https://universal-music.ai.studio' ||
    origin === 'https://universal-music-112392693156.europe-west3.run.app'
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/',
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  path: '/auth/callback',
};

function isValidOAuthProvider(value: string): value is OAuthProviderId {
  return (
    value === 'spotify' ||
    value === 'soundcloud' ||
    value === 'youtube' ||
    value === 'deezer' ||
    value === 'tidal'
  );
}

function getConfiguredStatus() {
  return {
    spotify: Boolean(process.env['SPOTIFY_CLIENT_ID'] && process.env['SPOTIFY_CLIENT_SECRET']),
    soundcloud: Boolean(
      process.env['SOUNDCLOUD_CLIENT_ID'] && process.env['SOUNDCLOUD_CLIENT_SECRET'],
    ),
    youtube: Boolean(
      process.env['YOUTUBE_CLIENT_ID'] && process.env['YOUTUBE_CLIENT_SECRET'],
    ),
    youtubeApiKey: Boolean(process.env['YOUTUBE_API_KEY']),
    appleMusicKit: Boolean(process.env['APPLE_MUSIC_DEVELOPER_TOKEN']),
    deezer: Boolean(process.env['DEEZER_APP_ID'] && process.env['DEEZER_APP_SECRET']),
    tidal: Boolean(process.env['TIDAL_CLIENT_ID'] && process.env['TIDAL_CLIENT_SECRET']),
  };
}

const PRIMARY_ADMIN_EMAIL = 'helluvaboss2663@gmail.com';

function loadFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve('firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return null;
    return raw.projectId;
  } catch {
    return null;
  }
}

function loadFirebaseConfigMeta(): { projectId: string | null; databaseId: string | null } {
  try {
    const configPath = path.resolve('firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return { projectId: null, databaseId: null };
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    const projectId =
      raw.projectId && raw.projectId !== 'remixed-project-id' ? raw.projectId : null;
    return { projectId, databaseId: raw.firestoreDatabaseId || null };
  } catch {
    return { projectId: null, databaseId: null };
  }
}

let cachedAdminAuth: AdminAuth | null | undefined;
function getFirebaseAdminAuth(): AdminAuth | null {
  if (cachedAdminAuth !== undefined) return cachedAdminAuth;
  const projectId = loadFirebaseProjectId();
  if (!projectId) {
    cachedAdminAuth = null;
    return null;
  }
  try {
    const firebaseAdminApp = getApps().length ? getApp() : initializeApp({ projectId });
    cachedAdminAuth = getAdminAuth(firebaseAdminApp);
    return cachedAdminAuth;
  } catch (err) {
    console.warn('Firebase Admin Auth initialization skipped:', err);
    cachedAdminAuth = null;
    return null;
  }
}

// Optional durable encrypted session store via Firebase Admin Firestore (survives Cloud Run restarts)
function initDurableOAuthStore(): void {
  const { projectId, databaseId } = loadFirebaseConfigMeta();
  if (!projectId) return;
  try {
    const firebaseAdminApp = getApps().length ? getApp() : initializeApp({ projectId });
    const adminDb = databaseId
      ? getAdminFirestore(firebaseAdminApp, databaseId)
      : getAdminFirestore(firebaseAdminApp);

    configureExternalSessionStore({
      persist(sessionId, entry) {
        const docId = hashSessionId(sessionId);
        const ref = adminDb.collection('oauthSessions').doc(docId);
        if (!entry) {
          void ref.delete().catch(() => {});
          return;
        }
        const encrypted = encryptSessionPayload(entry);
        void ref
          .set({ payload: encrypted, expiresAt: entry.expiresAt, updatedAt: Date.now() })
          .catch(() => {});
      },
      async load(sessionId) {
        const docId = hashSessionId(sessionId);
        const snap = await adminDb.collection('oauthSessions').doc(docId).get();
        if (!snap.exists) return null;
        const data = snap.data() as { payload?: string } | undefined;
        if (!data?.payload) return null;
        return decryptSessionPayload<{
          providers: Partial<Record<OAuthProviderId, ProviderTokenRecord>>;
          expiresAt: number;
        }>(data.payload);
      },
    });
  } catch {
    // Fall back gracefully to local encrypted disk session store
  }
}
initDurableOAuthStore();

async function refreshSpotifyTokenIfNeeded(
  sid: string | undefined,
): Promise<ProviderTokenRecord | undefined> {
  if (!sid) return undefined;
  const record = getProviderToken(sid, 'spotify');
  if (!record) return undefined;
  if (record.expiresAt > Date.now() + 60_000 || !record.refreshToken) {
    return record;
  }
  const clientId = process.env['SPOTIFY_CLIENT_ID'] || '';
  const clientSecret = process.env['SPOTIFY_CLIENT_SECRET'] || '';
  if (!clientId || !clientSecret) return record;
  try {
    const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');
    const refreshResp = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: record.refreshToken,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (refreshResp.ok) {
      const refreshed = (await refreshResp.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
      };
      if (refreshed.access_token) {
        const updated: ProviderTokenRecord = {
          ...record,
          accessToken: refreshed.access_token,
          refreshToken: refreshed.refresh_token || record.refreshToken,
          expiresAt: Date.now() + (refreshed.expires_in ?? 3600) * 1000,
        };
        saveProviderToken(sid, 'spotify', updated);
        return updated;
      }
    }
  } catch {
    // Keep existing record so transient network hiccups don't force disconnect
  }
  return record;
}

function getAllowedAdminEmails(): Set<string> {
  const allowed = new Set<string>([PRIMARY_ADMIN_EMAIL]);
  const extra = process.env['ADMIN_EMAILS'] || '';
  for (const part of extra.split(',')) {
    const norm = part.trim().toLowerCase();
    if (norm) allowed.add(norm);
  }
  return allowed;
}

interface VerifiedFirebaseUser {
  authenticated: boolean;
  isAdmin: boolean;
  uid: string | null;
  email: string | null;
}

async function getVerifiedFirebaseAdmin(req: Request): Promise<VerifiedFirebaseUser> {
  const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization : '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken) {
    return { authenticated: false, isAdmin: false, uid: null, email: null };
  }

  const adminAuth = getFirebaseAdminAuth();
  if (!adminAuth) {
    return { authenticated: false, isAdmin: false, uid: null, email: null };
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    const email = typeof decoded.email === 'string' ? decoded.email.trim().toLowerCase() : null;
    const isVerified = decoded.email_verified === true;
    const isAdmin = Boolean(isVerified && email && getAllowedAdminEmails().has(email));
    return {
      authenticated: true,
      isAdmin,
      uid: decoded.uid || null,
      email,
    };
  } catch {
    return { authenticated: false, isAdmin: false, uid: null, email: null };
  }
}

// 0. Verified Admin identity check
app.get('/api/admin/me', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const verified = await getVerifiedFirebaseAdmin(req);
  res.json(verified);
});

// 1. Account & platform status endpoint (never leaks secrets, raw tokens, or admin developer details unless verified)
app.get('/api/accounts/status', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  await hydrateSessionIfMissing(sid);
  const configured = getConfiguredStatus();

  const adminUser = await getVerifiedFirebaseAdmin(req);
  const showAdminDetails = adminUser.isAdmin && req.query['admin'] === '1';

  const spotifyToken = await refreshSpotifyTokenIfNeeded(sid);
  const soundcloudToken = getProviderToken(sid, 'soundcloud');
  const youtubeToken = getProviderToken(sid, 'youtube');
  const deezerToken = getProviderToken(sid, 'deezer');

  res.json({
    redirectUri: showAdminDetails ? getRedirectUri('/auth/callback') : null,
    oauthStartOrigin: getExpectedOrigin(),
    adminUnlocked: showAdminDetails,
    platforms: {
      'apple-music': {
        status: 'connected',
        mode: configured.appleMusicKit ? 'musickit-ready' : 'itunes-catalog-api',
        displayName: 'Apple Music Katalogsuche',
        detail: configured.appleMusicKit
          ? 'Offizieller Katalog & Developer-Token aktiv'
          : 'Offizielle Katalogsuche aktiv (ohne Anmeldung sofort nutzbar, inkl. 30-Sek.-Hörproben)',
        configured: true,
        ...(showAdminDetails
          ? {
              developerInfo: {
                envVars: ['APPLE_MUSIC_DEVELOPER_TOKEN (optional)'],
                developerUrl: 'https://developer.apple.com/musickit/',
              },
            }
          : {}),
      },
      deezer: {
        status: 'connected',
        mode: deezerToken ? 'oauth' : 'public-api',
        displayName: deezerToken?.displayName || 'Deezer Katalogsuche',
        avatarUrl: deezerToken?.avatarUrl || null,
        profileUrl: deezerToken?.profileUrl || null,
        configured: true,
        oauthConfigured: configured.deezer,
        detail: deezerToken
          ? 'Deezer-Konto verbunden – API & direkte Wiedergabe aktiv'
          : 'Die Deezer-Integration wird aktuell überarbeitet und steht bald wieder zur Verfügung.',
        ...(showAdminDetails
          ? {
              developerInfo: {
                envVars: ['DEEZER_APP_ID', 'DEEZER_APP_SECRET'],
                developerUrl: 'https://developers.deezer.com/myapps',
              },
            }
          : {}),
      },
      spotify: {
        status: spotifyToken
          ? 'connected'
          : configured.spotify
            ? 'auth_required'
            : 'disconnected',
        displayName: spotifyToken?.displayName || null,
        avatarUrl: spotifyToken?.avatarUrl || null,
        profileUrl: spotifyToken?.profileUrl || null,
        configured: configured.spotify,
        isPremium: spotifyToken?.accountProduct
          ? spotifyToken.accountProduct === 'premium'
          : null,
        detail: spotifyToken
          ? spotifyToken.accountProduct === 'free'
            ? 'Spotify Free verbunden – Suche & Hörproben aktiv (Vollstream benötigt Premium)'
            : 'OAuth-Konto verbunden – Live-Suche & Spotify Vollstream (mit Premium) aktiv'
          : configured.spotify
            ? 'Anmeldung erforderlich – Klicke auf Verbinden'
            : showAdminDetails
              ? 'SPOTIFY_CLIENT_ID & SPOTIFY_CLIENT_SECRET für Suche & Spotify-Wiedergabe benötigt'
              : 'Aktuell nicht für diese App eingerichtet – Anmeldung erst nach Konfiguration verfügbar',
        ...(showAdminDetails
          ? {
              developerInfo: {
                envVars: ['SPOTIFY_CLIENT_ID', 'SPOTIFY_CLIENT_SECRET'],
                developerUrl: 'https://developer.spotify.com/dashboard',
              },
            }
          : {}),
      },
      soundcloud: {
        status: soundcloudToken
          ? 'connected'
          : configured.soundcloud
            ? 'auth_required'
            : 'disconnected',
        displayName: soundcloudToken?.displayName || null,
        avatarUrl: soundcloudToken?.avatarUrl || null,
        profileUrl: soundcloudToken?.profileUrl || null,
        configured: configured.soundcloud,
        detail: soundcloudToken
          ? 'OAuth-Konto verbunden – Live-Suche über SoundCloud API aktiv'
          : configured.soundcloud
            ? 'Anmeldung erforderlich – Klicke auf Verbinden'
            : showAdminDetails
              ? 'SOUNDCLOUD_CLIENT_ID & SOUNDCLOUD_CLIENT_SECRET für Suche benötigt (Widget-Player & Links funktionieren sofort)'
              : 'Suche erfordert Plattform-Konfiguration (direkte SoundCloud-Links funktionieren bereits)',
        ...(showAdminDetails
          ? {
              developerInfo: {
                envVars: ['SOUNDCLOUD_CLIENT_ID', 'SOUNDCLOUD_CLIENT_SECRET'],
                developerUrl: 'https://soundcloud.com/you/apps',
              },
            }
          : {}),
      },
      'youtube-music': {
        status: youtubeToken
          ? 'connected'
          : configured.youtubeApiKey
            ? 'connected'
            : configured.youtube
              ? 'auth_required'
              : 'disconnected',
        displayName:
          youtubeToken?.displayName ||
          (configured.youtubeApiKey ? 'YouTube Data API v3' : null),
        avatarUrl: youtubeToken?.avatarUrl || null,
        profileUrl: youtubeToken?.profileUrl || null,
        configured: configured.youtube || configured.youtubeApiKey,
        oauthConfigured: configured.youtube,
        detail: youtubeToken
          ? 'Google-Konto verbunden – Suche über YouTube Music aktiv'
          : configured.youtubeApiKey
            ? 'Suche über YouTube Music aktiv'
            : configured.youtube
              ? 'Anmeldung erforderlich – Google-OAuth starten'
              : showAdminDetails
                ? 'YOUTUBE_API_KEY oder Google-OAuth-Secrets für Suche benötigt'
                : 'Aktuell nicht für diese App eingerichtet',
        ...(showAdminDetails
          ? {
              developerInfo: {
                envVars: ['YOUTUBE_API_KEY', 'YOUTUBE_CLIENT_ID', 'YOUTUBE_CLIENT_SECRET'],
                developerUrl: 'https://console.cloud.google.com/apis/credentials',
              },
            }
          : {}),
      },
    },
  });
});

function buildOAuthStartUrl(
  rawProvider: OAuthProviderId,
  redirectUri: string,
  meta?: { pairIdHash?: string; isDesktop?: boolean; openerOrigin?: string },
): { url: string; nonce: string } | { error: string } {
  if (rawProvider === 'spotify') {
    const clientId = process.env['SPOTIFY_CLIENT_ID'];
    if (!clientId || !process.env['SPOTIFY_CLIENT_SECRET']) {
      return {
        error: 'SPOTIFY_CLIENT_ID und SPOTIFY_CLIENT_SECRET sind noch nicht in Settings > Secrets hinterlegt.',
      };
    }
    const { state, nonce } = createOAuthState('spotify', undefined, meta);
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      scope:
        'streaming user-read-private user-read-email user-read-playback-state user-modify-playback-state user-library-read playlist-read-private',
      redirect_uri: redirectUri,
      state,
      show_dialog: 'true',
    });
    return { url: `https://accounts.spotify.com/authorize?${params.toString()}`, nonce };
  }

  if (rawProvider === 'soundcloud') {
    const clientId = process.env['SOUNDCLOUD_CLIENT_ID'];
    if (!clientId || !process.env['SOUNDCLOUD_CLIENT_SECRET']) {
      return {
        error: 'SOUNDCLOUD_CLIENT_ID und SOUNDCLOUD_CLIENT_SECRET sind noch nicht in Settings > Secrets hinterlegt.',
      };
    }
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const { state, nonce } = createOAuthState('soundcloud', codeVerifier, meta);
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
    });
    return { url: `https://secure.soundcloud.com/authorize?${params.toString()}`, nonce };
  }

  if (rawProvider === 'youtube') {
    const clientId = process.env['YOUTUBE_CLIENT_ID'];
    if (!clientId || !process.env['YOUTUBE_CLIENT_SECRET']) {
      return {
        error: 'YOUTUBE_CLIENT_ID und YOUTUBE_CLIENT_SECRET sind noch nicht in Settings > Secrets hinterlegt.',
      };
    }
    const { state, nonce } = createOAuthState('youtube', undefined, meta);
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope:
        'openid https://www.googleapis.com/auth/userinfo.profile https://www.googleapis.com/auth/youtube.readonly',
      access_type: 'offline',
      include_granted_scopes: 'true',
      prompt: 'consent',
      state,
    });
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`, nonce };
  }

  if (rawProvider === 'deezer') {
    const appId = process.env['DEEZER_APP_ID'];
    if (!appId || !process.env['DEEZER_APP_SECRET']) {
      return {
        error: 'DEEZER_APP_ID und DEEZER_APP_SECRET sind noch nicht in Settings > Secrets hinterlegt.',
      };
    }
    const { state, nonce } = createOAuthState('deezer', undefined, meta);
    const params = new URLSearchParams({
      app_id: appId,
      redirect_uri: redirectUri,
      perms: 'basic_access,email,manage_library',
      state,
    });
    return { url: `https://connect.deezer.com/oauth/auth.php?${params.toString()}`, nonce };
  }

  const clientId = process.env['TIDAL_CLIENT_ID'];
  if (!clientId || !process.env['TIDAL_CLIENT_SECRET']) {
    return {
      error: 'TIDAL_CLIENT_ID und TIDAL_CLIENT_SECRET sind noch nicht in Settings > Secrets hinterlegt.',
    };
  }
  const { codeVerifier, codeChallenge } = generatePkcePair();
  const { state, nonce } = createOAuthState('tidal', codeVerifier, meta);
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'user.read search.read collection.read',
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    state,
  });
  return { url: `https://login.tidal.com/authorize?${params.toString()}`, nonce };
}

function getGoogleSignInOAuthConfig(): { clientId: string; clientSecret: string } | null {
  const clientId = (process.env['GOOGLE_CLIENT_ID'] || process.env['YOUTUBE_CLIENT_ID'] || '').trim();
  const clientSecret = (
    process.env['GOOGLE_CLIENT_SECRET'] ||
    process.env['YOUTUBE_CLIENT_SECRET'] ||
    ''
  ).trim();
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

function maybeRedirectToCanonicalOAuthOrigin(
  req: Request,
  res: express.Response,
): boolean {
  const expectedOrigin = getExpectedOrigin();
  if (!expectedOrigin.startsWith('https://')) return false;
  const expectedHost = new URL(expectedOrigin).host.toLowerCase();
  const forwarded = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (!forwarded) return false;
  if (forwarded.startsWith('localhost') || forwarded.startsWith('127.0.0.1')) return false;
  if (forwarded === expectedHost) return false;
  res.redirect(302, `${expectedOrigin}${req.originalUrl}`);
  return true;
}

// 2. Desktop system-browser Google Sign-In pairing endpoints (must precede /api/auth/:provider/start)
app.get('/api/auth/google-signin/start', (req, res) => {
  if (maybeRedirectToCanonicalOAuthOrigin(req, res)) return;
  const isDesktop = req.query['desktop'] === '1';
  const openerOrigin =
    typeof req.query['opener'] === 'string' ? req.query['opener'] : undefined;
  const pairId = typeof req.query['pair'] === 'string' ? req.query['pair'] : undefined;
  const pairIdHash = registerGoogleSignInPair(pairId);

  const cfg = getGoogleSignInOAuthConfig();
  if (!cfg) {
    const errorMsg =
      'Google-OAuth ist auf dem Server noch nicht konfiguriert (YOUTUBE_CLIENT_ID / GOOGLE_CLIENT_ID fehlt).';
    fulfillGoogleSignInError(pairIdHash, errorMsg);
    res
      .status(400)
      .type('html')
      .send(
        renderOAuthCallbackHtml(false, 'google-signin', errorMsg, undefined, {
          isDesktop,
          openerOrigin,
        }),
      );
    return;
  }

  const redirectUri = getRedirectUri('/auth/callback');
  const { state, nonce } = createOAuthState('google-signin', undefined, {
    pairIdHash,
    isDesktop,
    openerOrigin,
  });

  const params = new URLSearchParams({
    response_type: 'code',
    client_id: cfg.clientId,
    redirect_uri: redirectUri,
    scope: 'openid email profile',
    prompt: 'select_account',
    state,
  });

  res.cookie(STATE_COOKIE_NAME, nonce, {
    ...STATE_COOKIE_OPTIONS,
    maxAge: 10 * 60 * 1000,
  });
  res.redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

app.post('/api/auth/google-signin/claim', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Ungültiger Origin-Header' });
    return;
  }
  const pairId = typeof req.body?.pairId === 'string' ? req.body.pairId : undefined;
  const status = pollGoogleSignInPair(pairId);
  if (status.state === 'pending') {
    res.json({ ready: false });
    return;
  }
  if (status.state === 'missing') {
    res.json({ ready: false, missing: true });
    return;
  }
  if (status.state === 'error') {
    res.json({ ready: true, ok: false, error: status.error });
    return;
  }
  res.json({
    ready: true,
    ok: true,
    idToken: status.idToken,
    clientId: status.clientId,
  });
});

// 2a. Top-level popup redirect endpoint (sets CSRF cookie in the exact same first-party popup jar as /auth/callback)
app.get('/api/auth/:provider/start', (req, res) => {
  if (maybeRedirectToCanonicalOAuthOrigin(req, res)) return;
  const rawProvider = String(req.params.provider || '').toLowerCase();
  if (!isValidOAuthProvider(rawProvider)) {
    res
      .status(400)
      .type('html')
      .send(renderOAuthCallbackHtml(false, undefined, 'Unbekannter Anbieter'));
    return;
  }

  const redirectUri = getRedirectUri('/auth/callback');
  const pairId = typeof req.query['pair'] === 'string' ? req.query['pair'] : undefined;
  const pairIdHash = registerOAuthPair(pairId);
  const isDesktop = req.query['desktop'] === '1';
  const openerOrigin =
    typeof req.query['opener'] === 'string' ? req.query['opener'] : undefined;

  const result = buildOAuthStartUrl(rawProvider, redirectUri, {
    pairIdHash,
    isDesktop,
    openerOrigin,
  });
  if ('error' in result) {
    fulfillOAuthPairError(pairIdHash, result.error);
    res
      .status(400)
      .type('html')
      .send(
        renderOAuthCallbackHtml(false, rawProvider, result.error, undefined, {
          isDesktop,
          openerOrigin,
        }),
      );
    return;
  }

  res.cookie(STATE_COOKIE_NAME, result.nonce, {
    ...STATE_COOKIE_OPTIONS,
    maxAge: 10 * 60 * 1000,
  });
  res.redirect(302, result.url);
});

// 2b. Start OAuth flow for a provider (returns provider URL directly)
app.get('/api/auth/:provider/url', (req, res) => {
  const rawProvider = String(req.params.provider || '').toLowerCase();
  if (!isValidOAuthProvider(rawProvider)) {
    res.status(400).json({ error: 'Unbekannter Anbieter' });
    return;
  }

  const redirectUri = getRedirectUri('/auth/callback');
  const result = buildOAuthStartUrl(rawProvider, redirectUri);
  if ('error' in result) {
    res.status(400).json({ error: result.error });
    return;
  }

  res.cookie(STATE_COOKIE_NAME, result.nonce, {
    ...STATE_COOKIE_OPTIONS,
    maxAge: 10 * 60 * 1000,
  });
  res.json({ url: result.url });
});

// 3. Shared OAuth callback route (registered with and without trailing slash)
app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
  const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
  const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
  const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
  const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

  res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

  const consumed = consumeOAuthState(state, stateNonce);
  if (error || !code || !consumed) {
    if (consumed?.provider === 'google-signin') {
      fulfillGoogleSignInError(consumed.pairIdHash, error || 'Ungültiger OAuth-Status');
    } else {
      fulfillOAuthPairError(consumed?.pairIdHash, error || 'Ungültiger OAuth-Status');
    }
    res
      .status(400)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          consumed?.provider,
          error || 'Ungültiger OAuth-Status',
          undefined,
          { isDesktop: consumed?.isDesktop, openerOrigin: consumed?.openerOrigin },
        ),
      );
    return;
  }

  const { provider, codeVerifier, pairIdHash, isDesktop, openerOrigin } = consumed;
  const redirectUri = getRedirectUri('/auth/callback');

  if (provider === 'google-signin') {
    try {
      const cfg = getGoogleSignInOAuthConfig();
      if (!cfg) {
        throw new Error('Google-OAuth ist auf dem Server nicht konfiguriert');
      }
      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
        signal: AbortSignal.timeout(10000),
      });
      const tokenData = (await tokenResp.json()) as {
        id_token?: string;
        error?: string;
      };
      if (!tokenResp.ok || !tokenData.id_token) {
        throw new Error(tokenData.error || 'Google ID-Token konnte nicht abgerufen werden');
      }
      fulfillGoogleSignInSuccess(pairIdHash, tokenData.id_token, cfg.clientId);
      res.type('html').send(
        renderOAuthCallbackHtml(true, 'google-signin', undefined, undefined, {
          isDesktop,
          openerOrigin,
        }),
      );
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Google-Anmeldung fehlgeschlagen';
      console.error('OAuth callback error (google-signin):', errMsg);
      fulfillGoogleSignInError(pairIdHash, 'Google Token-Austausch fehlgeschlagen');
      res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'google-signin',
            'Google Token-Austausch fehlgeschlagen',
            undefined,
            { isDesktop, openerOrigin },
          ),
        );
    }
    return;
  }

  try {
    const existingSid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const sessionId = getOrCreateSessionId(existingSid);

    if (provider === 'spotify') {
      const clientId = process.env['SPOTIFY_CLIENT_ID'] || '';
      const clientSecret = process.env['SPOTIFY_CLIENT_SECRET'] || '';
      const basicAuth = Buffer.from(`${clientId}:${clientSecret}`, 'utf8').toString('base64');

      const tokenResp = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basicAuth}`,
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error || 'Spotify Token-Austausch fehlgeschlagen');
      }

      let displayName = 'Spotify Konto';
      let avatarUrl: string | undefined;
      let profileUrl: string | undefined;
      let accountProduct: string | undefined;
      try {
        const meResp = await fetch('https://api.spotify.com/v1/me', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
          signal: AbortSignal.timeout(6000),
        });
        if (meResp.ok) {
          const me = (await meResp.json()) as {
            display_name?: string;
            id?: string;
            product?: string;
            images?: Array<{ url?: string }>;
            external_urls?: { spotify?: string };
          };
          displayName = me.display_name || me.id || displayName;
          avatarUrl = me.images?.[0]?.url;
          profileUrl = me.external_urls?.spotify;
          accountProduct = typeof me.product === 'string' ? me.product.toLowerCase() : undefined;
        }
      } catch {
        // Optional profile lookup failure shouldn't invalidate login
      }

      saveProviderToken(sessionId, 'spotify', {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
        displayName,
        avatarUrl,
        accountProduct,
        profileUrl,
      });
    } else if (provider === 'soundcloud') {
      const clientId = process.env['SOUNDCLOUD_CLIENT_ID'] || '';
      const clientSecret = process.env['SOUNDCLOUD_CLIENT_SECRET'] || '';

      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        code,
      });
      if (codeVerifier) {
        body.set('code_verifier', codeVerifier);
      }

      const tokenResp = await fetch('https://secure.soundcloud.com/oauth/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body,
        signal: AbortSignal.timeout(10000),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error || 'SoundCloud Token-Austausch fehlgeschlagen');
      }

      let displayName = 'SoundCloud Konto';
      let avatarUrl: string | undefined;
      let profileUrl: string | undefined;
      try {
        const meResp = await fetch('https://api.soundcloud.com/me', {
          headers: { Authorization: `OAuth ${tokenData.access_token}` },
          signal: AbortSignal.timeout(6000),
        });
        if (meResp.ok) {
          const me = (await meResp.json()) as {
            username?: string;
            avatar_url?: string;
            permalink_url?: string;
          };
          displayName = me.username || displayName;
          avatarUrl = me.avatar_url;
          profileUrl = me.permalink_url;
        }
      } catch {
        // Optional profile lookup failure shouldn't invalidate login
      }

      saveProviderToken(sessionId, 'soundcloud', {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
        displayName,
        avatarUrl,
        profileUrl,
      });
    } else if (provider === 'youtube') {
      const clientId = process.env['YOUTUBE_CLIENT_ID'] || '';
      const clientSecret = process.env['YOUTUBE_CLIENT_SECRET'] || '';

      const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
        signal: AbortSignal.timeout(10000),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error || 'Google/YouTube Token-Austausch fehlgeschlagen');
      }

      let displayName = 'YouTube Music Konto';
      let avatarUrl: string | undefined;
      try {
        const meResp = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
          signal: AbortSignal.timeout(6000),
        });
        if (meResp.ok) {
          const me = (await meResp.json()) as { name?: string; picture?: string };
          displayName = me.name || displayName;
          avatarUrl = me.picture;
        }
      } catch {
        // Optional profile lookup failure shouldn't invalidate login
      }

      saveProviderToken(sessionId, 'youtube', {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
        displayName,
        avatarUrl,
        profileUrl: 'https://music.youtube.com',
      });
    } else if (provider === 'deezer') {
      const appId = process.env['DEEZER_APP_ID'] || '';
      const appSecret = process.env['DEEZER_APP_SECRET'] || '';
      const tokenUrl = new URL('https://connect.deezer.com/oauth/access_token.php');
      tokenUrl.searchParams.set('app_id', appId);
      tokenUrl.searchParams.set('secret', appSecret);
      tokenUrl.searchParams.set('code', code);
      tokenUrl.searchParams.set('output', 'json');

      const tokenResp = await fetch(tokenUrl.toString(), {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      });
      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        expires?: number;
        error?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error || 'Deezer Token-Austausch fehlgeschlagen');
      }

      let displayName = 'Deezer Konto';
      let avatarUrl: string | undefined;
      try {
        const meUrl = new URL('https://api.deezer.com/user/me');
        meUrl.searchParams.set('access_token', tokenData.access_token);
        const meResp = await fetch(meUrl.toString(), {
          signal: AbortSignal.timeout(6000),
        });
        if (meResp.ok) {
          const me = (await meResp.json()) as { name?: string; picture_small?: string };
          displayName = me.name || displayName;
          avatarUrl = me.picture_small;
        }
      } catch {
        // Optional profile lookup failure shouldn't invalidate login
      }

      saveProviderToken(sessionId, 'deezer', {
        accessToken: tokenData.access_token,
        expiresAt: Date.now() + (tokenData.expires || 3600) * 1000,
        displayName,
        avatarUrl,
        profileUrl: 'https://www.deezer.com',
      });
    } else if (provider === 'tidal') {
      const clientId = process.env['TIDAL_CLIENT_ID'] || '';
      const clientSecret = process.env['TIDAL_CLIENT_SECRET'] || '';
      const body = new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
      });
      if (codeVerifier) {
        body.set('code_verifier', codeVerifier);
      }

      const tokenResp = await fetch('https://auth.tidal.com/v1/oauth2/token', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
        body,
        signal: AbortSignal.timeout(10000),
      });
      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error || 'Tidal Token-Austausch fehlgeschlagen');
      }

      saveProviderToken(sessionId, 'tidal', {
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token,
        expiresAt: Date.now() + (tokenData.expires_in ?? 3600) * 1000,
        displayName: 'Tidal Konto',
        profileUrl: 'https://listen.tidal.com',
      });
    }

    res.cookie(SESSION_COOKIE_NAME, sessionId, {
      ...SESSION_COOKIE_OPTIONS,
      maxAge: SESSION_TTL_MS,
    });
    const claimCode = createSessionClaimCode(sessionId, provider);
    fulfillOAuthPairSuccess(pairIdHash, claimCode, provider);
    res.type('html').send(
      renderOAuthCallbackHtml(true, provider, undefined, claimCode, {
        isDesktop,
        openerOrigin,
      }),
    );
  } catch (err) {
    console.error(`OAuth callback error (${provider}):`, err);
    fulfillOAuthPairError(pairIdHash, 'Token-Austausch fehlgeschlagen');
    // Avoid 502/503/504 (intercepted by AI Studio Nginx warmup page)
    res
      .status(500)
      .type('html')
      .send(
        renderOAuthCallbackHtml(false, provider, 'Token-Austausch fehlgeschlagen', undefined, {
          isDesktop,
          openerOrigin,
        }),
      );
  }
});

// 3b. Claim server-side session into the iframe cookie jar via single-use 60s handoff code
app.post('/api/auth/claim-session', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Ungültiger Origin-Header' });
    return;
  }
  const claimCode = typeof req.body?.claimCode === 'string' ? req.body.claimCode : undefined;
  const claimed = consumeSessionClaimCode(claimCode);
  if (!claimed) {
    res.status(400).json({ error: 'Sitzungs-Code ungültig oder abgelaufen' });
    return;
  }
  const existingSid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const finalSid = mergeOrKeepSession(existingSid, claimed.sessionId);
  res.cookie(SESSION_COOKIE_NAME, finalSid, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: SESSION_TTL_MS,
  });
  res.json({ ok: true, provider: claimed.provider });
});

// 3c. Poll & claim a paired OAuth flow (works seamlessly for Desktop system-browser login and cross-origin web popups)
app.post('/api/auth/claim-pair', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Ungültiger Origin-Header' });
    return;
  }
  const pairId = typeof req.body?.pairId === 'string' ? req.body.pairId : undefined;
  const status = pollOAuthPair(pairId);
  if (status.state === 'pending') {
    res.json({ ready: false });
    return;
  }
  if (status.state === 'missing') {
    res.json({ ready: false, missing: true });
    return;
  }
  if (status.state === 'error') {
    res.json({ ready: true, ok: false, error: status.error });
    return;
  }
  const claimed = consumeSessionClaimCode(status.claimCode);
  if (!claimed) {
    res.json({ ready: true, ok: false, error: 'Sitzungs-Code abgelaufen' });
    return;
  }
  const existingSid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const finalSid = mergeOrKeepSession(existingSid, claimed.sessionId);
  res.cookie(SESSION_COOKIE_NAME, finalSid, {
    ...SESSION_COOKIE_OPTIONS,
    maxAge: SESSION_TTL_MS,
  });
  res.json({ ready: true, ok: true, provider: claimed.provider });
});

// 4. Logout / Disconnect provider (CSRF Origin checked)
app.post('/api/auth/:provider/logout', (req, res) => {
  if (!isAllowedRequestOrigin(req.headers.origin, req.headers.host)) {
    res.status(403).json({ error: 'Ungültiger Origin-Header' });
    return;
  }
  const rawProvider = String(req.params.provider || '').toLowerCase();
  if (!isValidOAuthProvider(rawProvider)) {
    res.status(400).json({ error: 'Unbekannter Anbieter' });
    return;
  }
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  deleteProviderToken(sid, rawProvider);
  res.json({ ok: true });
});

// 4b. Provide short-lived Spotify access token ONLY to the authenticated owner's browser session for the official Spotify Web Playback SDK
app.get('/api/auth/spotify/sdk-token', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  await hydrateSessionIfMissing(sid);
  const record = await refreshSpotifyTokenIfNeeded(sid);
  if (!record || !sid) {
    res.status(401).json({ error: 'Nicht mit Spotify verbunden.' });
    return;
  }

  let product = record.accountProduct;
  if (!product) {
    try {
      const meResp = await fetch('https://api.spotify.com/v1/me', {
        headers: { Authorization: `Bearer ${record.accessToken}` },
        signal: AbortSignal.timeout(5000),
      });
      if (meResp.ok) {
        const me = (await meResp.json()) as { product?: string };
        if (typeof me.product === 'string' && me.product.trim()) {
          product = me.product.trim().toLowerCase();
          saveProviderToken(sid, 'spotify', { ...record, accountProduct: product });
        }
      } else if (meResp.status === 403) {
        product = 'restricted';
        saveProviderToken(sid, 'spotify', { ...record, accountProduct: product });
      }
    } catch {
      // Fall through silently
    }
  }

  if (product && product !== 'premium') {
    res.status(403).json({
      error: 'Spotify Web Playback SDK erfordert Spotify Premium.',
      code: 'premium_required',
    });
    return;
  }

  res.json({ accessToken: record.accessToken, expiresAt: record.expiresAt });
});

const previewResolveCache = new Map<
  string,
  { expiresAt: number; payload: { previewUrl: string | null; source: string | null; durationMs: number | null } }
>();

function normMatchText(value: string): string {
  return value
    .toLowerCase()
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/[^a-z0-9äöüß]+/g, ' ')
    .trim();
}

// 4c. Resolve an official catalog audio preview (Apple Music / Deezer) when a track has no direct preview_url
app.get('/api/resolve-preview', async (req, res) => {
  const rawTitle = typeof req.query['title'] === 'string' ? req.query['title'].trim() : '';
  const rawArtist = typeof req.query['artist'] === 'string' ? req.query['artist'].trim() : '';
  if (!rawTitle || rawTitle.length > 160) {
    res.status(400).json({ previewUrl: null, source: null, durationMs: null });
    return;
  }

  // Handle "Artist - Song Title" format common on SoundCloud & YouTube
  let title = rawTitle;
  let artist = rawArtist;
  const dashSplit = rawTitle.match(/^(.{2,50}?)\s+[-–]\s+(.{2,100})$/);
  if (dashSplit) {
    artist = dashSplit[1].trim();
    title = dashSplit[2].trim();
  }

  const key = `${title.toLowerCase()}|${artist.toLowerCase()}`;
  const cached = previewResolveCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    res.json(cached.payload);
    return;
  }

  const primaryArtist = artist.split(/[,&]/)[0]?.trim() || artist;
  const searchQuery = `${title} ${primaryArtist}`.trim();
  const [appleRes, deezerRes] = await Promise.all([
    searchAppleMusic(searchQuery, 'song', 6, 'DE'),
    searchDeezer(searchQuery, 'song', 6),
  ]);

  const targetTitle = normMatchText(title);
  const targetArtist = normMatchText(primaryArtist);
  const candidates = [...deezerRes.items, ...appleRes.items].filter((item) =>
    Boolean(item.previewUrl),
  );

  const scored = candidates
    .map((item) => {
      const itTitle = normMatchText(item.title);
      const itArtist = normMatchText(item.artist);
      let score = 0;
      if (itTitle === targetTitle) score += 10;
      else if (itTitle.includes(targetTitle) || targetTitle.includes(itTitle)) score += 5;
      if (
        targetArtist &&
        (itArtist === targetArtist ||
          itArtist.includes(targetArtist) ||
          targetArtist.includes(itArtist))
      ) {
        score += 8;
      }
      return { item, score };
    })
    .sort((a, b) => b.score - a.score);

  const best = scored[0]?.score >= 5 ? scored[0].item : null;
  const payload = best
    ? {
        previewUrl: best.previewUrl,
        source: best.platform,
        durationMs: best.durationMs,
      }
    : { previewUrl: null, source: null, durationMs: null };

  if (previewResolveCache.size >= 300) {
    const oldest = previewResolveCache.keys().next().value;
    if (oldest) previewResolveCache.delete(oldest);
  }
  previewResolveCache.set(key, { expiresAt: Date.now() + 5 * 60_000, payload });
  res.json(payload);
});

// 4d. Resolve direct SoundCloud audio / HLS stream URL for in-app playback
app.get('/api/soundcloud/stream', async (req, res) => {
  const url = typeof req.query['url'] === 'string' ? req.query['url'].trim() : '';
  if (!url || url.length > 500) {
    res.status(400).json({ streamUrl: null, streamType: null });
    return;
  }
  try {
    const stream = await resolveSoundCloudStream(url);
    if (!stream) {
      res.json({ streamUrl: null, streamType: null, durationMs: null });
      return;
    }
    res.json(stream);
  } catch {
    res.json({ streamUrl: null, streamType: null, durationMs: null });
  }
});

const searchResponseCache = new Map<string, { expiresAt: number; payload: unknown }>();

async function refreshYouTubeTokenIfNeeded(
  sid: string | undefined,
  record: ReturnType<typeof getProviderToken>,
) {
  if (!sid || !record || record.expiresAt > Date.now() + 60_000 || !record.refreshToken) {
    return record;
  }
  const clientId = process.env['YOUTUBE_CLIENT_ID'] || '';
  const clientSecret = process.env['YOUTUBE_CLIENT_SECRET'] || '';
  if (!clientId || !clientSecret) return record;
  try {
    const refreshResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: record.refreshToken,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (refreshResp.ok) {
      const refreshed = (await refreshResp.json()) as {
        access_token?: string;
        expires_in?: number;
      };
      if (refreshed.access_token) {
        const updated = {
          ...record,
          accessToken: refreshed.access_token,
          expiresAt: Date.now() + (refreshed.expires_in ?? 3600) * 1000,
        };
        saveProviderToken(sid, 'youtube', updated);
        return updated;
      }
    }
  } catch {
    // Fall back cleanly to existing token
  }
  return record;
}

// 5. Unified cross-platform music search
app.get('/api/search', async (req, res) => {
  const rawQuery = typeof req.query['q'] === 'string' ? req.query['q'].trim() : '';
  if (!rawQuery || rawQuery.length > 160) {
    res.status(400).json({ error: 'Bitte gib einen gültigen Suchbegriff ein (1–160 Zeichen).' });
    return;
  }

  const rawType = typeof req.query['type'] === 'string' ? req.query['type'] : 'song';
  const searchType: SearchType =
    rawType === 'album' || rawType === 'artist' || rawType === 'all' ? rawType : 'song';

  const ALL_KNOWN_PLATFORMS: MusicPlatformId[] = [
    'apple-music',
    'deezer',
    'spotify',
    'soundcloud',
    'youtube-music',
    'tidal',
  ];

  const rawPlatforms =
    typeof req.query['platforms'] === 'string' ? req.query['platforms'] : '';
  const requestedSet = new Set<MusicPlatformId>(
    rawPlatforms
      ? (rawPlatforms
          .split(',')
          .filter((p) => ALL_KNOWN_PLATFORMS.includes(p as MusicPlatformId)) as MusicPlatformId[])
      : ALL_KNOWN_PLATFORMS,
  );

  const countryRaw = typeof req.query['country'] === 'string' ? req.query['country'] : 'DE';
  const country = /^[A-Z]{2}$/.test(countryRaw.toUpperCase()) ? countryRaw.toUpperCase() : 'DE';

  const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
  const spotifyToken = await refreshSpotifyTokenIfNeeded(sid);
  const soundcloudToken = getProviderToken(sid, 'soundcloud');
  const youtubeToken = await refreshYouTubeTokenIfNeeded(
    sid,
    getProviderToken(sid, 'youtube'),
  );
  const tidalToken = getProviderToken(sid, 'tidal');

  const rawLimit = Number(req.query['limit']);
  const perLimit =
    Number.isFinite(rawLimit) && rawLimit >= 1
      ? Math.min(25, Math.floor(rawLimit))
      : 16;

  const hasUserTokenKey = `${Boolean(spotifyToken)}:${Boolean(soundcloudToken)}:${Boolean(youtubeToken)}:${Boolean(tidalToken)}`;
  const cacheKey = `${rawQuery.toLowerCase()}|${searchType}|${country}|${perLimit}|${Array.from(requestedSet).sort().join(',')}|${hasUserTokenKey}`;
  const cached = searchResponseCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json(cached.payload);
    return;
  }

  const tasks = [];
  if (requestedSet.has('apple-music')) {
    tasks.push(searchAppleMusic(rawQuery, searchType, perLimit, country));
  }
  if (requestedSet.has('deezer')) {
    tasks.push(searchDeezer(rawQuery, searchType, perLimit));
  }
  if (requestedSet.has('spotify')) {
    tasks.push(searchSpotify(rawQuery, searchType, spotifyToken ?? null, Math.min(perLimit, 10)));
  }
  if (requestedSet.has('soundcloud')) {
    tasks.push(searchSoundCloud(rawQuery, soundcloudToken ?? null, Math.min(perLimit, 14)));
  }
  if (requestedSet.has('youtube-music')) {
    tasks.push(searchYouTubeMusic(rawQuery, youtubeToken ?? null, Math.min(perLimit, 12), country));
  }
  if (requestedSet.has('tidal')) {
    tasks.push(searchTidal(rawQuery, tidalToken ?? null, country, Math.min(perLimit, 12)));
  }

  const outcomes = await Promise.all(tasks);
  const allItems = outcomes.flatMap((o) => o.items);
  const grouped = groupTracksAcrossPlatforms(allItems);

  const payload = {
    query: rawQuery,
    type: searchType,
    outcomes: outcomes.map((o) => ({
      platform: o.platform,
      status: o.status,
      message: o.message,
      count: o.items.length,
      fallbackSearchUrl: o.fallbackSearchUrl,
    })),
    items: allItems,
    grouped,
  };

  if (outcomes.some((o) => o.status === 'ok')) {
    const now = Date.now();
    for (const [k, v] of searchResponseCache.entries()) {
      if (v.expiresAt <= now) searchResponseCache.delete(k);
    }
    if (searchResponseCache.size >= 200) {
      const oldest = searchResponseCache.keys().next().value;
      if (oldest) searchResponseCache.delete(oldest);
    }
    searchResponseCache.set(cacheKey, { expiresAt: now + 45_000, payload });
  }

  res.json(payload);
});

// 6. Real Home discovery feed strictly filtered by enabled platforms
app.get('/api/discover', async (req, res) => {
  const countryRaw = typeof req.query['country'] === 'string' ? req.query['country'] : 'DE';
  const country = /^[A-Z]{2}$/.test(countryRaw.toUpperCase()) ? countryRaw.toUpperCase() : 'DE';
  const rawPlatforms =
    typeof req.query['platforms'] === 'string' ? req.query['platforms'] : 'apple-music,deezer';
  const enabledSet = new Set(rawPlatforms.split(',').filter(Boolean));

  const useApple = enabledSet.has('apple-music');
  const useDeezer = enabledSet.has('deezer');

  if (!useApple && !useDeezer) {
    res.json({ popular: [], newReleases: [] });
    return;
  }

  try {
    const [appleFeed, deezerFeed] = await Promise.all([
      useApple ? fetchAppleMusicDiscovery(country) : Promise.resolve({ popular: [], newReleases: [] }),
      useDeezer ? fetchDeezerDiscovery() : Promise.resolve({ popular: [], newReleases: [] }),
    ]);

    const popular = [...appleFeed.popular.slice(0, 6), ...deezerFeed.popular.slice(0, 6)].slice(0, 10);
    const newReleases = [...appleFeed.newReleases.slice(0, 6), ...deezerFeed.newReleases.slice(0, 6)].slice(0, 10);

    res.json({ popular, newReleases });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Discovery-Feed konnte nicht geladen werden.',
      popular: [],
      newReleases: [],
    });
  }
});

// 7. Resolve Spotify / SoundCloud / Apple Music / YouTube Music URL via official oEmbed/lookup
app.post('/api/resolve-link', async (req, res) => {
  const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!rawUrl || rawUrl.length > 500) {
    res.status(400).json({ error: 'Bitte gib eine gültige Song-URL ein.' });
    return;
  }
  const result = await resolveMusicLink(rawUrl);
  if (!result.ok) {
    res.status(400).json({ error: result.error });
    return;
  }
  res.json({ track: result.track });
});

// 8. Fetch animated / synced lyrics for the active track
app.get('/api/lyrics', async (req, res) => {
  const title = typeof req.query['title'] === 'string' ? req.query['title'].trim() : '';
  const artist = typeof req.query['artist'] === 'string' ? req.query['artist'].trim() : '';
  const album = typeof req.query['album'] === 'string' ? req.query['album'].trim() : undefined;
  const durationRaw =
    typeof req.query['durationMs'] === 'string' ? Number(req.query['durationMs']) : undefined;
  const durationMs =
    typeof durationRaw === 'number' && Number.isFinite(durationRaw) && durationRaw > 0
      ? durationRaw
      : undefined;

  if (!title || !artist) {
    res.status(400).json({ error: 'Titel und Künstler erforderlich.' });
    return;
  }

  try {
    const result = await fetchTrackLyrics({ title, artist, album, durationMs });
    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Lyrics konnten nicht geladen werden.',
    });
  }
});

// 8b. AI-assisted live lyrics verification & sync calibration (server-side Gemini)
app.post('/api/lyrics/ai-sync', async (req, res) => {
  const body = (req.body ?? {}) as {
    title?: unknown;
    artist?: unknown;
    album?: unknown;
    durationMs?: unknown;
    previewUrl?: unknown;
    currentCandidateId?: unknown;
    currentLines?: unknown;
    currentTimeSec?: unknown;
    currentOffsetMs?: unknown;
  };

  const title = typeof body.title === 'string' ? body.title.trim().slice(0, 180) : '';
  const artist = typeof body.artist === 'string' ? body.artist.trim().slice(0, 180) : '';
  const album =
    typeof body.album === 'string' && body.album.trim()
      ? body.album.trim().slice(0, 180)
      : undefined;
  const durationMs =
    typeof body.durationMs === 'number' && Number.isFinite(body.durationMs) && body.durationMs > 0
      ? body.durationMs
      : undefined;
  const previewUrl =
    typeof body.previewUrl === 'string' && body.previewUrl.startsWith('https://')
      ? body.previewUrl.trim()
      : null;
  const currentCandidateId =
    typeof body.currentCandidateId === 'number' && Number.isFinite(body.currentCandidateId)
      ? Math.round(body.currentCandidateId)
      : undefined;
  const currentTimeSec =
    typeof body.currentTimeSec === 'number' && Number.isFinite(body.currentTimeSec)
      ? body.currentTimeSec
      : undefined;
  const currentOffsetMs =
    typeof body.currentOffsetMs === 'number' && Number.isFinite(body.currentOffsetMs)
      ? body.currentOffsetMs
      : 0;

  if (!title || !artist) {
    res.status(400).json({ error: 'Titel und Künstler erforderlich.' });
    return;
  }

  const currentLines: LyricLine[] = Array.isArray(body.currentLines)
    ? body.currentLines
        .filter((l): l is LyricLine => Boolean(l && typeof l === 'object' && typeof (l as LyricLine).text === 'string'))
        .slice(0, 120)
        .map((l) => ({
          text: l.text.slice(0, 220),
          startMs: typeof l.startMs === 'number' && Number.isFinite(l.startMs) ? l.startMs : null,
          endMs: typeof l.endMs === 'number' && Number.isFinite(l.endMs) ? l.endMs : null,
        }))
    : [];

  try {
    const result = await analyzeLyricsSyncWithAI({
      title,
      artist,
      album,
      durationMs,
      previewUrl,
      currentCandidateId,
      currentLines,
      currentTimeSec,
      currentOffsetMs,
    });
    res.json(result);
  } catch (err) {
    const msg =
      err instanceof Error ? err.message : 'KI-Sync konnte nicht ausgeführt werden.';
    const isMissingKey = msg.includes('GEMINI_API_KEY');
    res.status(isMissingKey ? 503 : 500).json({ error: msg });
  }
});

// 9. Personalized queue recommendations based on the user's listening profile
app.post('/api/queue/recommendations', async (req, res) => {
  try {
    const body = (req.body ?? {}) as {
      seeds?: unknown;
      recentSearches?: unknown;
      excludeKeys?: unknown;
      negativeArtists?: unknown;
      platforms?: unknown;
      country?: unknown;
      count?: unknown;
    };

    const seeds: TasteSeed[] = Array.isArray(body.seeds)
      ? body.seeds
          .filter(
            (s): s is TasteSeed =>
              Boolean(s && typeof s === 'object' && typeof (s as TasteSeed).title === 'string' && typeof (s as TasteSeed).artist === 'string'),
          )
          .slice(0, 60)
      : [];

    const recentSearches = Array.isArray(body.recentSearches)
      ? body.recentSearches.filter((s): s is string => typeof s === 'string').slice(0, 12)
      : [];

    const excludeKeys = Array.isArray(body.excludeKeys)
      ? body.excludeKeys.filter((s): s is string => typeof s === 'string').slice(0, 240)
      : [];

    const negativeArtists = Array.isArray(body.negativeArtists)
      ? body.negativeArtists
          .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.trim().slice(0, 100))
          .slice(0, 40)
      : [];

    const knownPlatforms: MusicPlatformId[] = [
      'apple-music',
      'spotify',
      'soundcloud',
      'youtube-music',
      'deezer',
      'tidal',
    ];
    const enabledPlatforms: MusicPlatformId[] = Array.isArray(body.platforms)
      ? body.platforms.filter(
          (p): p is MusicPlatformId =>
            typeof p === 'string' && knownPlatforms.includes(p as MusicPlatformId),
        )
      : ['apple-music', 'spotify', 'soundcloud', 'youtube-music'];

    const country = typeof body.country === 'string' ? body.country : 'DE';
    const count =
      typeof body.count === 'number' && Number.isFinite(body.count) ? body.count : 8;

    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const spotifyToken = await refreshSpotifyTokenIfNeeded(sid);
    const soundcloudToken = getProviderToken(sid, 'soundcloud');
    const youtubeToken = await refreshYouTubeTokenIfNeeded(
      sid,
      getProviderToken(sid, 'youtube'),
    );

    const result = await recommendQueueTracks({
      seeds,
      recentSearches,
      excludeKeys,
      negativeArtists,
      enabledPlatforms,
      country,
      count,
      tokens: {
        spotify: spotifyToken ?? null,
        soundcloud: soundcloudToken ?? null,
        youtube: youtubeToken ?? null,
      },
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Empfehlungen konnten nicht geladen werden.',
      tracks: [],
      topArtists: [],
      relatedArtists: [],
      mode: 'discovery',
    });
  }
});

const serverBuildId = computeAppBuildId(process.cwd());

app.get('/api/app/version', async (_req, res) => {
  let version = '1.0.0';
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.resolve('package.json'), 'utf8'),
    ) as { version?: string };
    if (pkg.version) {
      version = pkg.version;
    }
  } catch {
    // Fallback to default version
  }

  const { appConfig, configVersion } = getRemoteAppConfig();
  const githubRepo = appConfig.githubRepo;
  const explicitSetupUrl = (process.env['DESKTOP_SETUP_URL'] || '').trim();
  const desktopAsset = githubRepo ? await fetchLatestDesktopAssetMeta(githubRepo) : null;
  const downloadUrl = explicitSetupUrl
    ? explicitSetupUrl
    : desktopAsset?.downloadUrl
      ? desktopAsset.downloadUrl
      : githubRepo
        ? `https://github.com/${githubRepo}/releases/latest/download/Universal-Music-Setup.exe`
        : null;

  res.setHeader('Cache-Control', 'no-store');
  res.json({
    version,
    buildId: serverBuildId,
    configVersion,
    appConfig,
    downloadUrl,
    desktopReleaseKey: desktopAsset?.releaseKey || null,
    desktopAsset,
    githubRepo: githubRepo || null,
    releaseNotes: (process.env['APP_RELEASE_NOTES'] || '').trim() || null,
    checkedAt: new Date().toISOString(),
  });
});

async function startServer() {
  const port = Number(process.env['PORT'] || 3000);
  if (process.env['NODE_ENV'] !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    // HMR is intentionally disabled in this cloud preview environment; serve a
    // clean WebSocket-free /@vite/client implementing style injection and no-op
    // HMR hooks so browsers do not log doomed WebSocket connection errors.
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const styleSheets = new Map();
export function updateStyle(id, content) {
  let style = styleSheets.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    styleSheets.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = styleSheets.get(id);
  if (style) {
    style.remove();
    styleSheets.delete(id);
  }
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const parts = url.split('?');
  const search = parts[1] ? '?' + parts[1] : '';
  const pathPart = parts[0];
  return pathPart + (search ? search + '&' : '?') + queryToInject;
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve('dist');
    app.use(express.static(distPath));
    app.get(/.*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }
  app.listen(port, '0.0.0.0', () => {
    console.log(`Universal Music server listening on http://0.0.0.0:${port}`);
  });
}

startServer();
