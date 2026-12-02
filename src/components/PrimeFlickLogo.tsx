import React, { useState } from 'react';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import type { SiteBrandingConfig } from '../types/guild';

interface EmblemProps {
  className?: string;
  size?: number;
  variant?: 'svg' | 'artwork';
  customUrl?: string | null;
}

/**
 * PRIME FLICK shield emblem.
 * Supports custom uploaded branding artwork, crisp transparent SVG vector mode (default), and generated esports crest.
 */
export function PrimeFlickEmblem({
  className = '',
  size = 44,
  variant = 'svg',
  customUrl = null,
}: EmblemProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const srcUrl = resolvePublicAssetUrl(
    customUrl ||
      (variant === 'artwork' ? '/src/assets/images/prime_flick_emblem_1795790121582.jpg' : null)
  );

  if (srcUrl && !imgFailed) {
    return (
      <div
        className={`relative overflow-hidden rounded-xl border border-[#3A3A3A] bg-[#171717] flex items-center justify-center shrink-0 ${className}`}
        style={{ width: size, height: size }}
      >
        <img
          src={srcUrl}
          alt="PRIME FLICK Shield Emblem"
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return (
    <svg
      width={size}
      height={Math.round(size * 1.125)}
      viewBox="0 0 128 144"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={`shrink-0 ${className}`}
      aria-label="PRIME FLICK Emblem"
    >
      <path
        d="M64 6L118 24V68C118 101.5 94.8 127.6 64 138C33.2 127.6 10 101.5 10 68V24L64 6Z"
        className="fill-[#141414] stroke-zinc-900 dark:stroke-white"
        strokeWidth="4"
        strokeLinejoin="miter"
      />
      <path
        d="M64 16L107 30.5V67C107 95.2 88.2 117.4 64 126.5C39.8 117.4 21 95.2 21 67V30.5L64 16Z"
        fill="#212121"
        stroke="#3A3A3A"
        strokeWidth="2"
      />
      <path d="M64 16V126.5" stroke="#3A3A3A" strokeWidth="1.5" />
      <path d="M40 42L89 42L79 54H54V66H81L71 78H54V104L40 94V42Z" fill="#FFFFFF" />
      <path d="M67 42L92 42L51 106L42 100L67 66L55 66L67 42Z" fill="#DC143C" />
      <path d="M64 6L70 14H58L64 6Z" fill="#DC143C" />
    </svg>
  );
}

export function PrimeFlickWideLogo({
  className = '',
  branding,
  accentColor = '#DC143C',
}: {
  className?: string;
  branding?: SiteBrandingConfig;
  accentColor?: string;
}) {
  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <PrimeFlickEmblem size={34} customUrl={branding?.logoUrl || null} />
      <div className="flex flex-col leading-none text-left">
        <div className="flex items-center gap-2">
          <span className="font-display font-bold tracking-[0.14em] text-base sm:text-lg text-zinc-900 dark:text-white whitespace-nowrap">
            {branding?.brandTitle || 'PRIME FLICK'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 mt-1">
          <span className="inline-block w-5 h-[2px]" style={{ backgroundColor: accentColor }} />
          <span className="font-mono-tabular text-[10px] tracking-[0.18em] text-zinc-500 dark:text-[#A1A1AA] whitespace-nowrap">
            {branding?.brandSubtitle || 'FREE FIRE MAX · PK'}
          </span>
        </div>
      </div>
    </div>
  );
}
