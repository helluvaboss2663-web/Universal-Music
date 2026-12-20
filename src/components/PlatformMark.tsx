import { Disc3 } from 'lucide-react';
import { useState } from 'react';
import type { MusicPlatformId } from '../types';
import { PLATFORM_META } from '../lib/presets';

export function PlatformMark({
  platform,
  size = 16,
}: {
  platform: MusicPlatformId;
  size?: number;
}) {
  const color = PLATFORM_META[platform]?.color ?? '#9ca3af';

  if (platform === 'spotify') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="10.5" fill={color} />
        <path
          d="M7.2 9.4c3.3-.9 6.9-.6 9.9 1.1M7.8 12.6c2.7-.7 5.7-.5 8.1.9M8.5 15.6c2.1-.5 4.4-.3 6.3.7"
          stroke="#090b0f"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
      </svg>
    );
  }

  if (platform === 'apple-music') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill={color} />
        <path
          d="M15.8 7.1v7.3a2.2 2.2 0 1 1-1.6-2.1V9.6l-4.8 1v5.2a2.2 2.2 0 1 1-1.6-2.1V8.6l8-1.5Z"
          fill="#ffffff"
        />
      </svg>
    );
  }

  if (platform === 'soundcloud') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill={color} />
        <path
          d="M6.4 15.2v-2.4M8.4 15.2v-4M10.4 15.2v-3.2M12.4 15.2v-4.8M14.4 15.2h3.1a1.9 1.9 0 0 0 .2-3.8 2.8 2.8 0 0 0-5.1-1"
          stroke="#ffffff"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (platform === 'deezer') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill={color} />
        <path
          d="M7 15.5c1.1-2.6 2.1-3.4 3.1-3.4 1.1 0 1.4 3.4 2.4 3.4 1.1 0 1.6-6.2 2.9-6.2 1 0 1.3 4.1 2.1 6.2"
          stroke="#ffffff"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  if (platform === 'tidal') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" fill="#18181b" stroke="rgba(255,255,255,0.22)" />
        <path
          d="M7.5 10.5 9.5 8.5l2 2-2 2-2-2Zm4.5 0 2-2 2 2-2 2-2-2Zm4.5 0 2-2 2 2-2 2-2-2Zm-4.5 4.2 2-2 2 2-2 2-2-2Z"
          fill="#ffffff"
          transform="translate(-2,-1) scale(0.95)"
        />
      </svg>
    );
  }

  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10.5" fill={color} />
      <circle cx="12" cy="12" r="6" stroke="#ffffff" strokeWidth="1.4" />
      <path d="M10.4 9.5L15 12l-4.6 2.5V9.5Z" fill="#ffffff" />
    </svg>
  );
}

export function CoverArt({
  src,
  alt,
  sizeClass = 'w-12 h-12',
}: {
  src: string | null | undefined;
  alt: string;
  sizeClass?: string;
}) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`${sizeClass} shrink-0 um-radius-sm bg-black/30 dark:bg-white/10 border border-[var(--um-border)] flex items-center justify-center text-[var(--um-text-muted)]`}
        aria-label={alt}
      >
        <Disc3 className="w-5 h-5" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${sizeClass} shrink-0 um-radius-sm object-cover bg-black/20 border border-[var(--um-border)]`}
      loading="lazy"
      decoding="async"
    />
  );
}
