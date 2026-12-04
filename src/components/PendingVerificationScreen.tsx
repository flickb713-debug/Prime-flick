import React, { useState } from 'react';
import {
  AlertCircle,
  Clock,
  Eye,
  Loader2,
  LogOut,
  RotateCcw,
  Shield,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import { cancelGuildMemberRequest } from '../lib/guildService';
import { formatFirestoreErrorMessage } from '../lib/firestoreUtils';
import { CrimsonParticlesCanvas } from './CrimsonParticlesCanvas';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

function formatSubmittedTimestamp(ts: unknown): string {
  if (!ts) return 'Just now';
  try {
    const obj = ts as { toDate?: () => Date; seconds?: number };
    const date =
      typeof obj.toDate === 'function'
        ? obj.toDate()
        : typeof obj.seconds === 'number'
          ? new Date(obj.seconds * 1000)
          : new Date(String(ts));
    if (Number.isNaN(date.getTime())) return 'Recently submitted';
    return date.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recently submitted';
  }
}

export function PendingVerificationScreen() {
  const {
    user,
    activeApplication,
    isOwner,
    hasPanelAccess,
    roleLabel,
    requestSignOut,
    setOwnerBypassedOnboarding,
    setActivePage,
    siteConfig,
  } = useGuild();

  const [cancelling, setCancelling] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [zoomScreenshot, setZoomScreenshot] = useState(false);
  const [screenshotFailed, setScreenshotFailed] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  if (!user || !activeApplication) return null;

  const extractedAvatarUrl = activeApplication.avatarUrl
    ? resolvePublicAssetUrl(activeApplication.avatarUrl)
    : null;

  const isUnderReview = activeApplication.status === 'under_review';
  const submittedAt = formatSubmittedTimestamp(activeApplication.createdAt);
  const showSubmittedName =
    activeApplication.ign &&
    activeApplication.ign !== 'Pending Verification' &&
    activeApplication.ign !== 'Unable to detect';

  const handleCancelAndReupload = async () => {
    if (cancelling) return;
    setErrorMsg(null);
    setCancelling(true);
    try {
      await cancelGuildMemberRequest(
        activeApplication.id,
        'Applicant cancelled to re-upload verification details'
      );
      // Live Firestore subscription returns user directly to PlayerIdSetupScreen
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(
          err,
          'Unable to cancel your verification request right now. Please retry.'
        )
      );
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="relative min-h-screen w-full bg-[#000000] text-white flex flex-col overflow-x-hidden">
      <CrimsonParticlesCanvas density="subtle" />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse 75% 45% at 50% 8%, rgba(220,20,60,0.16) 0%, rgba(0,0,0,0) 68%)',
        }}
        aria-hidden="true"
      />

      {/* Top Bar */}
      <header className="relative z-10 w-full border-b border-zinc-800/90 bg-[#0A0A0D]/90 backdrop-blur-sm px-4 sm:px-6 py-3.5">
        <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="pf-anim-logo">
              <PrimeFlickEmblem size={32} customUrl={siteConfig.branding.logoUrl || null} />
            </div>
            <div>
              <div className="font-display font-bold tracking-[0.14em] text-sm text-white">
                {siteConfig.branding.brandTitle || 'PRIME FLICK'}
              </div>
              <div className="text-[10px] font-mono text-amber-400">VERIFICATION STATUS</div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(isOwner || hasPanelAccess) && (
              <button
                type="button"
                onClick={() => {
                  setOwnerBypassedOnboarding(true);
                  setActivePage('admin');
                }}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/50 hover:bg-[#DC143C]/30 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Shield className="w-3.5 h-3.5 text-[#DC143C]" />
                <span>{isOwner ? 'Owner Panel' : `${roleLabel} Panel`}</span>
              </button>
            )}
            <button
              type="button"
              onClick={requestSignOut}
              className="min-h-[44px] px-3.5 rounded-xl bg-zinc-900 border border-zinc-800 hover:border-[#DC143C]/60 text-xs font-semibold text-zinc-300 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-8">
        <div className="w-full max-w-xl rounded-3xl bg-[#111114]/95 border border-zinc-800 p-5 sm:p-8 shadow-2xl space-y-6">
          {/* Status Hero */}
          <div className="text-center space-y-3">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 border border-amber-500/40 flex items-center justify-center text-amber-400">
              {isUnderReview ? (
                <Eye className="w-7 h-7 animate-pulse" />
              ) : (
                <Clock className="w-7 h-7 animate-pulse" />
              )}
            </div>
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/35 text-[11px] font-bold tracking-wider uppercase text-amber-300">
              <span>{isUnderReview ? 'Under Staff Review' : 'Pending Verification'}</span>
            </div>
            <h1 className="text-2xl font-display font-bold tracking-tight text-white">
              Your Free Fire ID is Waiting Verification
            </h1>
            <p className="text-sm text-zinc-400 leading-relaxed max-w-md mx-auto">
              Uploading a screenshot alone does not unlock the dashboard. Guild Staff will verify your
              Free Fire Player ID against your screenshot, and your dashboard will open automatically
              once approved.
            </p>
          </div>

          {/* Preserved Google Account & Extracted Free Fire Avatar */}
          <div className="rounded-2xl bg-[#18181D] border border-zinc-800 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {extractedAvatarUrl && !avatarFailed ? (
                <img
                  src={extractedAvatarUrl}
                  alt="Extracted Free Fire avatar"
                  referrerPolicy="no-referrer"
                  onError={() => setAvatarFailed(true)}
                  className="w-11 h-11 aspect-square rounded-xl object-cover object-center border border-[#DC143C]/50 bg-black shrink-0"
                />
              ) : user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Google Profile'}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 aspect-square rounded-xl object-cover object-center border border-zinc-700 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 aspect-square rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C] shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {user.displayName || user.email}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">
                  Firebase UID: <span className="font-mono">{user.uid}</span>
                </div>
              </div>
            </div>
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
          </div>

          {/* Submitted Free Fire Details */}
          <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-zinc-500">
                  Submitted Player ID
                </div>
                <div className="mt-1 font-mono-tabular text-base font-bold text-white">
                  {activeApplication.uid}
                </div>
              </div>
              <div>
                <div className="text-[11px] uppercase tracking-wider text-zinc-500">Submitted At</div>
                <div className="mt-1 text-sm font-medium text-zinc-200">{submittedAt}</div>
              </div>
            </div>

            {showSubmittedName && (
              <div className="pt-2 border-t border-zinc-800/80 text-xs">
                <span className="text-zinc-500">Submitted IGN: </span>
                <span className="text-white font-semibold">{activeApplication.ign}</span>
              </div>
            )}

            {activeApplication.notes && (
              <div className="pt-2 border-t border-zinc-800/80 text-xs text-amber-300">
                <span className="font-semibold">Staff Note: </span>
                <span>{activeApplication.notes}</span>
              </div>
            )}
          </div>

          {/* Uploaded Screenshot Preview */}
          {activeApplication.screenshotUrl && !screenshotFailed && (
            <div className="rounded-2xl bg-[#09090B] border border-zinc-800 overflow-hidden">
              <div className="px-4 py-2.5 border-b border-zinc-800 flex items-center justify-between text-xs">
                <span className="font-semibold text-zinc-300">Uploaded Profile Screenshot</span>
                <button
                  type="button"
                  onClick={() => setZoomScreenshot(true)}
                  className="text-xs font-semibold text-[#DC143C] hover:underline cursor-pointer"
                >
                  View Full Image
                </button>
              </div>
              <div className="p-3 bg-black/50 flex items-center justify-center">
                <img
                  src={activeApplication.screenshotUrl}
                  alt="Submitted Free Fire profile screenshot"
                  onError={() => setScreenshotFailed(true)}
                  onClick={() => setZoomScreenshot(true)}
                  className="max-h-60 w-auto rounded-xl object-contain border border-zinc-800 cursor-pointer"
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div
              role="alert"
              className="rounded-2xl bg-[#DC143C]/15 border border-[#DC143C]/50 p-3.5 text-xs text-red-200 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Footer Action */}
          <div className="pt-1 flex flex-col sm:flex-row items-center justify-between gap-3">
            <span className="text-xs text-zinc-500 text-center sm:text-left">
              Need to fix your Player ID or upload a clearer screenshot?
            </span>
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void handleCancelAndReupload()}
              className="w-full sm:w-auto min-h-[46px] px-4 rounded-xl bg-zinc-900 border border-zinc-700 hover:border-[#DC143C] text-xs font-semibold text-zinc-200 hover:text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-55 shrink-0"
            >
              {cancelling ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#DC143C]" />
              ) : (
                <RotateCcw className="w-4 h-4 text-[#DC143C]" />
              )}
              <span>{cancelling ? 'Cancelling...' : 'Cancel & Re-upload'}</span>
            </button>
          </div>
        </div>
      </main>

      {zoomScreenshot && activeApplication.screenshotUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setZoomScreenshot(false)}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setZoomScreenshot(false)}
            aria-label="Close full screenshot"
            className="fixed top-4 right-4 min-w-[44px] min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-700 flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={activeApplication.screenshotUrl}
            alt="Full Free Fire verification screenshot"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-2xl object-contain border border-zinc-700"
          />
        </div>
      )}
    </div>
  );
}
