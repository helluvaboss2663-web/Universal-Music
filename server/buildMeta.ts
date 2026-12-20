import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface RemoteAppConfig {
  githubRepo: string;
  apiBaseUrl: string;
  autoBackgroundUpdate: boolean;
  desktopSystemBrowserAuth: boolean;
  stopHateOrLoveOnLeave: boolean;
}

export interface DesktopAssetMeta {
  tagName: string;
  assetId: number;
  updatedAt: string;
  size: number;
  releaseKey: string;
  downloadUrl: string;
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.css', '.html']);

function collectSourceFiles(dirPath: string, rootDir: string, out: string[]): void {
  if (!fs.existsSync(dirPath)) return;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, rootDir, out);
    } else if (entry.isFile() && SOURCE_EXTENSIONS.has(path.extname(entry.name))) {
      out.push(path.relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
}

/**
 * Computes a deterministic 12-hex-char fingerprint across package.json version
 * and normalized frontend sources (CRLF -> LF) so Linux servers and Windows CI
 * builds produce identical build IDs for the same code revision.
 */
export function computeAppBuildId(rootDir: string = process.cwd()): string {
  const hash = crypto.createHash('sha256');
  try {
    const pkgPath = path.join(rootDir, 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8')) as { version?: string };
      hash.update(`version:${pkg.version || '1.0.0'}\n`, 'utf8');
    }
  } catch {
    // Ignore missing package.json
  }

  const files: string[] = [];
  collectSourceFiles(path.join(rootDir, 'src'), rootDir, files);
  files.sort((a, b) => a.localeCompare(b));

  for (const rel of files) {
    try {
      const content = fs.readFileSync(path.join(rootDir, rel), 'utf8').replace(/\r\n/g, '\n');
      hash.update(`file:${rel}\n`, 'utf8');
      hash.update(content, 'utf8');
      hash.update('\n---\n', 'utf8');
    } catch {
      // Skip unreadable file
    }
  }

  return hash.digest('hex').slice(0, 12);
}

export function getRemoteAppConfig(): {
  appConfig: RemoteAppConfig;
  configVersion: string;
} {
  const githubRepo = (
    process.env['GITHUB_REPOSITORY'] || 'helluvaboss2663-web/Universal-Music'
  ).trim();

  const appConfig: RemoteAppConfig = {
    githubRepo,
    apiBaseUrl: 'https://universal-music.ai.studio',
    autoBackgroundUpdate: process.env['DISABLE_AUTO_UPDATE'] !== 'true',
    desktopSystemBrowserAuth: true,
    stopHateOrLoveOnLeave: true,
  };

  const configVersion = crypto
    .createHash('sha256')
    .update(JSON.stringify(appConfig), 'utf8')
    .digest('hex')
    .slice(0, 12);

  return { appConfig, configVersion };
}

let cachedAsset: {
  repo: string;
  fetchedAt: number;
  data: DesktopAssetMeta | null;
} | null = null;

const ASSET_CACHE_TTL_MS = 60_000;

export async function fetchLatestDesktopAssetMeta(
  githubRepo: string,
): Promise<DesktopAssetMeta | null> {
  const repo = githubRepo.trim();
  if (!/^[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(repo)) {
    return null;
  }

  const now = Date.now();
  if (cachedAsset && cachedAsset.repo === repo && now - cachedAsset.fetchedAt < ASSET_CACHE_TTL_MS) {
    return cachedAsset.data;
  }

  try {
    const resp = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'UniversalMusic-Server/1.0',
      },
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) {
      cachedAsset = { repo, fetchedAt: now, data: null };
      return null;
    }
    const release = (await resp.json()) as {
      tag_name?: string;
      assets?: Array<{
        id?: number;
        name?: string;
        size?: number;
        updated_at?: string;
        browser_download_url?: string;
      }>;
    };
    const assets = Array.isArray(release.assets) ? release.assets : [];
    const exeAsset =
      assets.find((a) => (a.name || '').toLowerCase() === 'universal-music-setup.exe') ||
      assets.find((a) => (a.name || '').toLowerCase().endsWith('.exe'));

    if (!exeAsset || !exeAsset.browser_download_url) {
      cachedAsset = { repo, fetchedAt: now, data: null };
      return null;
    }

    const tagName = (release.tag_name || '').trim();
    const assetId = typeof exeAsset.id === 'number' ? exeAsset.id : 0;
    const updatedAt = (exeAsset.updated_at || '').trim();
    const size = typeof exeAsset.size === 'number' ? exeAsset.size : 0;
    const releaseKey = `${tagName}:${assetId}:${updatedAt}:${size}`;

    const meta: DesktopAssetMeta = {
      tagName,
      assetId,
      updatedAt,
      size,
      releaseKey,
      downloadUrl: exeAsset.browser_download_url,
    };
    cachedAsset = { repo, fetchedAt: now, data: meta };
    return meta;
  } catch {
    cachedAsset = { repo, fetchedAt: now, data: null };
    return null;
  }
}
