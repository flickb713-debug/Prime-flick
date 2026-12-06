import React, { useEffect, useRef, useState } from 'react';
import { hideNativeSplash } from '../lib/nativePlatform';
import { CrimsonParticlesCanvas } from './CrimsonParticlesCanvas';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

interface SplashScreenOverlayProps {
  ready?: boolean;
  logoUrl?: string | null;
}

const INTRO_MIN_SHOW_MS = 1050;
const INTRO_MAX_SHOW_MS = 1650;
const INTRO_FADE_MS = 320;

export function SplashScreenOverlay({ ready = true, logoUrl = null }: SplashScreenOverlayProps) {
  const [phase, setPhase] = useState<'visible' | 'fading' | 'done'>('visible');
  const mountTimeRef = useRef<number>(Date.now());
  const fadeScheduledRef = useRef(false);

  useEffect(() => {
    void hideNativeSplash();
  }, []);

  // Hard cap guarantee: intro overlay ALWAYS completes within <= 2.0 seconds
  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const hardFadeAt = reducedMotion ? 160 : INTRO_MAX_SHOW_MS;
    const fadeDuration = reducedMotion ? 120 : INTRO_FADE_MS;

    const maxFadeTimer = window.setTimeout(() => {
      if (!fadeScheduledRef.current) {
        fadeScheduledRef.current = true;
        setPhase('fading');
      }
    }, hardFadeAt);

    const maxDoneTimer = window.setTimeout(() => {
      setPhase('done');
    }, hardFadeAt + fadeDuration);

    return () => {
      window.clearTimeout(maxFadeTimer);
      window.clearTimeout(maxDoneTimer);
    };
  }, []);

  // Once auth & profile data are ready, finish intro cleanly after minimum showcase duration
  useEffect(() => {
    if (!ready || fadeScheduledRef.current) return;

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const minDuration = reducedMotion ? 120 : INTRO_MIN_SHOW_MS;
    const fadeDuration = reducedMotion ? 120 : INTRO_FADE_MS;
    const elapsed = Date.now() - mountTimeRef.current;
    const waitMs = Math.max(0, minDuration - elapsed);

    const fadeTimer = window.setTimeout(() => {
      fadeScheduledRef.current = true;
      setPhase('fading');
    }, waitMs);

    const doneTimer = window.setTimeout(() => {
      setPhase('done');
    }, waitMs + fadeDuration);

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
      className={`fixed inset-0 z-[100] bg-[#000000] text-white flex flex-col items-center justify-center px-6 overflow-hidden transition-opacity duration-300 ease-out ${
        phase === 'fading' ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <CrimsonParticlesCanvas density="subtle" />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(circle at 50% 45%, rgba(220,20,60,0.26) 0%, rgba(220,20,60,0.06) 38%, rgba(0,0,0,0) 72%)',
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
            <PrimeFlickEmblem
              variant="artwork"
              size={88}
              customUrl={logoUrl}
              className="rounded-2xl"
            />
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
          <div className="h-full bg-[#DC143C] animate-[pfSplashProgress_1250ms_ease-out_forwards]" />
        </div>
      </div>
    </div>
  );
}
