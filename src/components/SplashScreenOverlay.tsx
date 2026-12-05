import React, { useEffect, useState } from 'react';
import { hideNativeSplash } from '../lib/nativePlatform';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

interface SplashScreenOverlayProps {
  ready?: boolean;
}

export function SplashScreenOverlay({ ready = true }: SplashScreenOverlayProps) {
  const [phase, setPhase] = useState<'visible' | 'fading' | 'done'>('visible');

  useEffect(() => {
    void hideNativeSplash();
  }, []);

  useEffect(() => {
    if (!ready) return;
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const holdMs = reducedMotion ? 120 : 850;
    const fadeMs = reducedMotion ? 120 : 320;

    const fadeTimer = window.setTimeout(() => {
      setPhase('fading');
    }, holdMs);

    const doneTimer = window.setTimeout(() => {
      setPhase('done');
    }, holdMs + fadeMs);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [ready]);

  if (phase === 'done') {
    return null;
  }

  return (
    <div
      aria-hidden={phase === 'fading'}
      className={`fixed inset-0 z-[100] bg-[#000000] text-white flex flex-col items-center justify-center px-6 transition-opacity duration-300 ${
        phase === 'fading' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(220,20,60,0.28) 0%, rgba(220,20,60,0.06) 38%, rgba(0,0,0,0) 70%)',
        }}
      />

      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="pf-anim-logo relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute -inset-6 rounded-full pf-crimson-glow pointer-events-none"
            style={{
              background:
                'radial-gradient(circle, rgba(220,20,60,0.45) 0%, rgba(220,20,60,0.12) 48%, rgba(0,0,0,0) 75%)',
            }}
          />
          <div className="relative p-4 rounded-3xl bg-[#0B0B0E] border border-[#DC143C]/50 shadow-[0_0_52px_rgba(220,20,60,0.34)]">
            <PrimeFlickEmblem variant="artwork" size={88} className="rounded-2xl" />
          </div>
        </div>

        <div className="pf-anim-title mt-6 space-y-1.5">
          <p className="font-display text-3xl sm:text-4xl font-extrabold tracking-[0.18em] text-white">
            PRIME FLICK
          </p>
          <p className="font-mono-tabular text-[11px] tracking-[0.24em] text-zinc-400 uppercase">
            Free Fire MAX · Pakistan
          </p>
        </div>

        <div className="mt-7 w-40 h-1 rounded-full bg-zinc-900 overflow-hidden border border-zinc-800">
          <div className="h-full bg-[#DC143C] animate-[pfSplashProgress_900ms_ease-out_forwards]" />
        </div>
      </div>
    </div>
  );
}
