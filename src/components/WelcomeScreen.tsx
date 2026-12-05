import React from 'react';
import { AlertCircle, Loader2, ShieldCheck } from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { CrimsonParticlesCanvas } from './CrimsonParticlesCanvas';
import { PrimeFlickEmblem } from './PrimeFlickLogo';
import { PWAInstallButton } from './PWAInstallButton';

export function WelcomeScreen() {
  const { signingIn, authError, signInGoogle, siteConfig } = useGuild();

  const brandTitle = siteConfig.branding.brandTitle || 'PRIME FLICK';
  const brandSubtitle = siteConfig.branding.brandSubtitle || 'FREE FIRE MAX · PAKISTAN';

  return (
    <div className="min-h-screen w-full bg-[#000000] text-white relative overflow-hidden flex flex-col items-center justify-center px-5 py-10">
      {/* Subtle Moving Crimson Light Effects */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-20 w-[340px] h-[340px] sm:w-[480px] sm:h-[480px] rounded-full pf-light-drift-a"
        style={{
          background:
            'radial-gradient(circle, rgba(220,20,60,0.28) 0%, rgba(220,20,60,0.06) 48%, rgba(0,0,0,0) 74%)',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-28 -right-24 w-[360px] h-[360px] sm:w-[520px] sm:h-[520px] rounded-full pf-light-drift-b"
        style={{
          background:
            'radial-gradient(circle, rgba(220,20,60,0.24) 0%, rgba(160,12,42,0.07) 45%, rgba(0,0,0,0) 72%)',
        }}
      />

      {/* Crimson Particle Canvas */}
      <CrimsonParticlesCanvas />

      {/* Main Welcome Stack */}
      <main className="relative z-10 w-full max-w-md flex flex-col items-center text-center">
        {/* Cinematic Animated Logo */}
        <div className="pf-anim-logo relative flex items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute -inset-6 rounded-full pf-crimson-glow pointer-events-none"
            style={{
              background:
                'radial-gradient(circle, rgba(220,20,60,0.42) 0%, rgba(220,20,60,0.12) 48%, rgba(0,0,0,0) 75%)',
            }}
          />
          <div className="relative p-3.5 rounded-3xl bg-[#0A0A0C]/90 border border-[#DC143C]/45 shadow-[0_0_48px_rgba(220,20,60,0.28)]">
            <PrimeFlickEmblem
              variant="artwork"
              size={104}
              customUrl={siteConfig.branding.emblemUrl || siteConfig.branding.logoUrl || null}
              className="rounded-2xl"
            />
          </div>
        </div>

        {/* PRIME FLICK Name Below Logo */}
        <div className="pf-anim-title mt-7 space-y-2.5">
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-[0.14em] text-white drop-shadow-[0_4px_24px_rgba(220,20,60,0.3)]">
            {brandTitle}
          </h1>
          <div className="flex items-center justify-center gap-2.5">
            <span className="h-[2px] w-7 bg-[#DC143C]" />
            <span className="font-mono-tabular text-[11px] sm:text-xs tracking-[0.22em] text-zinc-400 uppercase">
              {brandSubtitle}
            </span>
            <span className="h-[2px] w-7 bg-[#DC143C]" />
          </div>
          <p className="pt-2 text-sm text-zinc-400 max-w-sm mx-auto leading-relaxed">
            Sign in with Google and verify your Free Fire Player ID to enter the official guild hub.
          </p>
        </div>

        {/* Error Banner */}
        {authError && (
          <div
            role="alert"
            className="mt-6 w-full rounded-2xl bg-[#DC143C]/15 border border-[#DC143C]/50 px-4 py-3 text-left text-xs text-red-200 flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0 mt-0.5" />
            <span className="leading-relaxed">{authError}</span>
          </div>
        )}

        {/* Prominent Continue with Google CTA */}
        <div className="pf-anim-cta mt-8 w-full space-y-4">
          <button
            type="button"
            disabled={signingIn}
            onClick={() => void signInGoogle()}
            className="w-full min-h-[54px] px-6 py-3.5 rounded-2xl bg-white hover:bg-zinc-100 active:scale-[0.99] disabled:opacity-70 text-[#111113] font-semibold text-sm sm:text-base shadow-[0_12px_36px_rgba(220,20,60,0.28)] border border-white/80 inline-flex items-center justify-center gap-3 transition-all cursor-pointer disabled:cursor-wait"
          >
            {signingIn ? (
              <Loader2 className="w-5 h-5 animate-spin text-[#DC143C] shrink-0" />
            ) : (
              <svg
                className="w-5 h-5 shrink-0"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
            )}
            <span>{signingIn ? 'Connecting with Google...' : 'Continue with Google'}</span>
          </button>

          <PWAInstallButton variant="welcome" />

          <div className="flex items-center justify-center gap-2 text-[11px] text-zinc-500">
            <ShieldCheck className="w-3.5 h-3.5 text-[#DC143C] shrink-0" />
            <span>Guild ID 3107533949 · Firebase Google Authentication</span>
          </div>
        </div>
      </main>
    </div>
  );
}
