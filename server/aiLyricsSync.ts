import { GoogleGenAI } from '@google/genai';
import {
  buildLyricsResultFromCandidate,
  fetchLyricsCandidates,
  type LyricLine,
  type LyricsResult,
} from './lyricsService.ts';

export interface AiLyricsSyncResult {
  matchesAudio: boolean;
  confidence: number;
  recommendedOffsetMs: number;
  issue: 'none' | 'wrong_song' | 'wrong_version' | 'offset_drift' | 'missing_preview';
  explanation: string;
  usedAudio: boolean;
  bestCandidateId: number | null;
  matchedLineIndex: number | null;
  matchedAtSec: number | null;
  updatedLyrics: LyricsResult | null;
}

const ALLOWED_AUDIO_HOST_SUFFIXES = [
  '.mzstatic.com',
  '.apple.com',
  '.dzcdn.net',
  '.deezer.com',
  '.scdn.co',
];

function isAllowedPreviewAudioUrl(raw?: string | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return ALLOWED_AUDIO_HOST_SUFFIXES.some(
      (suffix) => host === suffix.slice(1) || host.endsWith(suffix),
    );
  } catch {
    return false;
  }
}

function guessAudioMimeType(url: string, contentType: string | null): string {
  const ct = (contentType || '').split(';')[0].trim().toLowerCase();
  if (ct.startsWith('audio/')) {
    return ct === 'audio/x-m4a' ? 'audio/mp4' : ct;
  }
  const lower = url.toLowerCase();
  if (lower.includes('.m4a') || lower.includes('.mp4')) return 'audio/mp4';
  if (lower.includes('.ogg')) return 'audio/ogg';
  if (lower.includes('.wav')) return 'audio/wav';
  return 'audio/mpeg';
}

let cachedClient: GoogleGenAI | null = null;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env['GEMINI_API_KEY']?.trim();
  if (!apiKey) return null;
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export async function analyzeLyricsSyncWithAI(params: {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  previewUrl?: string | null;
  currentCandidateId?: number;
  currentLines: LyricLine[];
  currentTimeSec?: number;
  currentOffsetMs?: number;
}): Promise<AiLyricsSyncResult> {
  const ai = getGeminiClient();
  if (!ai) {
    throw new Error('GEMINI_API_KEY ist auf dem Server nicht konfiguriert.');
  }

  const [{ candidates, geniusUrl }, audioBlock] = await Promise.all([
    fetchLyricsCandidates({
      title: params.title,
      artist: params.artist,
      album: params.album,
      durationMs: params.durationMs,
    }),
    (async (): Promise<{ mimeType: string; data: string } | null> => {
      if (!isAllowedPreviewAudioUrl(params.previewUrl)) return null;
      try {
        const resp = await fetch(params.previewUrl!, {
          signal: AbortSignal.timeout(7000),
        });
        if (!resp.ok) return null;
        const arrBuf = await resp.arrayBuffer();
        if (arrBuf.byteLength < 8_000 || arrBuf.byteLength > 4_000_000) {
          return null;
        }
        return {
          mimeType: guessAudioMimeType(
            params.previewUrl!,
            resp.headers.get('content-type'),
          ),
          data: Buffer.from(arrBuf).toString('base64'),
        };
      } catch {
        return null;
      }
    })(),
  ]);

  const compactCandidates = candidates.map((c) => ({
    id: c.id ?? null,
    trackName: c.trackName || c.name || '',
    artistName: c.artistName || '',
    albumName: c.albumName || '',
    durationSec: c.duration ? Math.round(c.duration) : null,
    hasWordSync: Boolean(c.lyricsfile && c.hasWordSync),
    hasLineSync: Boolean(c.syncedLyrics),
    snippet: (c.plainLyrics || c.syncedLyrics || '').slice(0, 180),
  }));

  const compactLines = params.currentLines.slice(0, 65).map((line, index) => ({
    index,
    startMs: typeof line.startMs === 'number' ? Math.round(line.startMs) : null,
    text: line.text.slice(0, 110),
  }));

  const promptText = [
    'Du bist ein präziser KI-Musik-Sync-Prüfer.',
    `Aktueller Song: "${params.title}" von "${params.artist}"${params.album ? ` (Album: "${params.album}")` : ''}${params.durationMs ? ` (Dauer: ${Math.round(params.durationMs / 1000)}s)` : ''}.`,
    `Aktueller Sync-Offset: ${Math.round(params.currentOffsetMs ?? 0)} ms.`,
    `Aktuelle Lyrics-Kandidaten-ID: ${params.currentCandidateId ?? 'unbekannt'}.`,
    '',
    'Aktuelle Lyrics-Zeilen (mit Zeitstempeln in ms):',
    JSON.stringify(compactLines),
    '',
    'Alternative LRCLIB-Datenbank-Treffer:',
    JSON.stringify(compactCandidates),
    '',
    audioBlock
      ? 'Dir liegt der echte Audio-Ausschnitt (ca. 30 Sekunden Vorschau) bei. Höre auf den Gesang und vergleiche, welche Zeile aus "Aktuelle Lyrics-Zeilen" wirklich gesungen wird und bei welcher Sekunde im Clip sie beginnt. Beachte: Bei 30s-Hörproben entspricht der Clip meist dem Refrain oder einem Teil mitten im Lied – wenn du eine Zeile exakt im Audio hörst, setze matchedLineIndex und matchedAtSec.'
      : 'Es liegt kein direkter Audio-Stream vor. Prüfe anhand der Metadaten (Titel, Künstler, Album, Dauer, Version wie Remix/Live/Sped-Up/Cover), ob die aktuellen Lyrics korrekt sind oder ein anderer LRCLIB-Kandidat deutlich besser passt.',
    '',
    'Aufgaben:',
    '1. Setze matchesAudio=false, falls die aktuellen Lyrics offensichtlich zu einem anderen Song oder einer falschen Version gehören.',
    '2. Wenn ein anderer Kandidat aus "Alternative LRCLIB-Datenbank-Treffer" eindeutig besser zum Song/Dauer/Album passt, gib dessen id in bestCandidateId zurück; sonst null.',
    '3. Falls du durch das Audio einen Zeitversatz erkennst, gib recommendedOffsetMs (zwischen -15000 und 15000) an, sonst 0.',
    '   Hinweis: positives recommendedOffsetMs bedeutet Lyrics laufen SCHNELLER voraus; negatives verzögert sie.',
    '4. Gib confidence als ganze Prozentzahl zwischen 0 und 100 an (z. B. 95 für sehr sicher).',
    '5. Gib in explanation genau 1 kurzen, verständlichen deutschen Satz zurück.',
  ].join('\n');

  const inputBlocks: Array<
    | { type: 'text'; text: string }
    | { type: 'audio'; mime_type: string; data: string }
  > = [];

  if (audioBlock) {
    inputBlocks.push({
      type: 'audio',
      mime_type: audioBlock.mimeType,
      data: audioBlock.data,
    });
  }
  inputBlocks.push({
    type: 'text',
    text: promptText,
  });

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    input: inputBlocks,
    store: false,
    generation_config: {
      thinking_level: 'low',
    },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          matchesAudio: { type: 'boolean' },
          confidence: { type: 'number' },
          recommendedOffsetMs: { type: 'number' },
          issue: {
            type: 'string',
            enum: ['none', 'wrong_song', 'wrong_version', 'offset_drift', 'missing_preview'],
          },
          explanation: { type: 'string' },
          bestCandidateId: { type: ['integer', 'null'] },
          matchedLineIndex: { type: ['integer', 'null'] },
          matchedAtSec: { type: ['number', 'null'] },
        },
        required: [
          'matchesAudio',
          'confidence',
          'recommendedOffsetMs',
          'issue',
          'explanation',
        ],
      },
    },
  });

  const rawJson = interaction.output_text?.trim() || '{}';
  const parsed = JSON.parse(rawJson) as {
    matchesAudio?: boolean;
    confidence?: number;
    recommendedOffsetMs?: number;
    issue?: AiLyricsSyncResult['issue'];
    explanation?: string;
    bestCandidateId?: number | null;
    matchedLineIndex?: number | null;
    matchedAtSec?: number | null;
  };

  const bestCandidateId =
    typeof parsed.bestCandidateId === 'number' && Number.isFinite(parsed.bestCandidateId)
      ? Math.round(parsed.bestCandidateId)
      : null;

  let updatedLyrics: LyricsResult | null = null;
  if (bestCandidateId && bestCandidateId !== params.currentCandidateId) {
    const matched = candidates.find((c) => c.id === bestCandidateId);
    if (matched) {
      updatedLyrics = buildLyricsResultFromCandidate(
        matched,
        params.title,
        params.artist,
        geniusUrl,
      );
    }
  }

  const clampedOffset = Math.max(
    -15_000,
    Math.min(15_000, Math.round(Number(parsed.recommendedOffsetMs ?? 0) || 0)),
  );
  const rawConfidence = Number(parsed.confidence ?? 0) || 0;
  const scaledConfidence =
    rawConfidence > 0 && rawConfidence <= 1 ? rawConfidence * 100 : rawConfidence;
  const clampedConfidence = Math.max(0, Math.min(100, Math.round(scaledConfidence)));

  return {
    matchesAudio: Boolean(parsed.matchesAudio),
    confidence: clampedConfidence,
    recommendedOffsetMs: clampedOffset,
    issue: parsed.issue ?? (audioBlock ? 'none' : 'missing_preview'),
    explanation:
      typeof parsed.explanation === 'string' && parsed.explanation.trim()
        ? parsed.explanation.trim().slice(0, 260)
        : 'KI-Prüfung abgeschlossen.',
    usedAudio: Boolean(audioBlock),
    bestCandidateId,
    matchedLineIndex:
      typeof parsed.matchedLineIndex === 'number' && Number.isFinite(parsed.matchedLineIndex)
        ? Math.round(parsed.matchedLineIndex)
        : null,
    matchedAtSec:
      typeof parsed.matchedAtSec === 'number' && Number.isFinite(parsed.matchedAtSec)
        ? Number(parsed.matchedAtSec.toFixed(2))
        : null,
    updatedLyrics,
  };
}
