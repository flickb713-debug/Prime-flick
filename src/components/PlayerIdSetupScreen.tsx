import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  Flame,
  Heart,
  Info,
  Loader2,
  LogOut,
  RotateCcw,
  Shield,
  Sparkles,
  Trash2,
  Trophy,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { buildApiUrl, ensureBackendAvailable, parseApiJsonResponse } from '../lib/apiConfig';
import { formatFirestoreErrorMessage } from '../lib/firestoreUtils';
import { confirmExtractedPlayerProfile } from '../lib/guildService';
import {
  buildHorizontalBannerBoxAroundAvatar,
  cropBoxFromScreenshot,
  prepareScreenshotForAnalysis,
  type PreparedScreenshot,
} from '../lib/imageCropUtils';
import type { ProfileAnalysisResult, ProfileBoundingBox } from '../types/guild';
import { CrimsonParticlesCanvas } from './CrimsonParticlesCanvas';
import { ManualAvatarCropModal } from './ManualAvatarCropModal';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

function hasValidAvatarBoxCoords(box: ProfileBoundingBox | null | undefined): box is ProfileBoundingBox {
  return Boolean(
    box &&
      Number.isFinite(box.x) &&
      Number.isFinite(box.y) &&
      Number.isFinite(box.width) &&
      Number.isFinite(box.height) &&
      box.x >= 0 &&
      box.y >= 0 &&
      box.width > 1 &&
      box.height > 1 &&
      box.x + box.width <= 100.5 &&
      box.y + box.height <= 100.5
  );
}

function resolveTotalGlory(analysis: ProfileAnalysisResult | null): number | null {
  if (!analysis) return null;
  if (typeof analysis.totalGlory === 'number' && Number.isFinite(analysis.totalGlory)) {
    return Math.round(analysis.totalGlory);
  }
  const odGlory = analysis.otherDetails?.totalGlory;
  if (typeof odGlory === 'number' && Number.isFinite(odGlory)) {
    return Math.round(odGlory);
  }
  const extra = analysis.otherDetails?.extraInfo || '';
  const match = extra.match(/Total Glory:\s*([\d,]+)/i);
  if (match && match[1]) {
    const parsed = Number(match[1].replace(/,/g, ''));
    if (Number.isFinite(parsed)) return Math.round(parsed);
  }
  return null;
}

export function PlayerIdSetupScreen() {
  const {
    user,
    isOwner,
    hasPanelAccess,
    roleLabel,
    latestClosedApplication,
    requestSignOut,
    setOwnerBypassedOnboarding,
    setActivePage,
    siteConfig,
  } = useGuild();

  const [preparedScreenshot, setPreparedScreenshot] = useState<PreparedScreenshot | null>(null);
  const [analysis, setAnalysis] = useState<ProfileAnalysisResult | null>(null);
  const [croppedAvatar, setCroppedAvatar] = useState<string | null>(null);
  const [croppedBanner, setCroppedBanner] = useState<string | null>(null);

  const [readingImage, setReadingImage] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [storageWarningMsg, setStorageWarningMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [manualCropModalOpen, setManualCropModalOpen] = useState(false);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const id = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [cooldownSec]);

  if (!user) return null;

  const resetExtraction = () => {
    setAnalysis(null);
    setCroppedAvatar(null);
    setCroppedBanner(null);
    setErrorMsg(null);
    setStorageWarningMsg(null);
  };

  const handleClearScreenshot = () => {
    setPreparedScreenshot(null);
    resetExtraction();
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    resetExtraction();
    setReadingImage(true);
    try {
      const processed = await prepareScreenshotForAnalysis(file);
      setPreparedScreenshot(processed);
    } catch (err) {
      setPreparedScreenshot(null);
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to preview the selected screenshot.'
      );
    } finally {
      setReadingImage(false);
    }
  };

  const handleAnalyzeProfile = async () => {
    if (!preparedScreenshot || analyzing || saving || cooldownSec > 0) return;

    setErrorMsg(null);
    setAnalysis(null);
    setCroppedAvatar(null);
    setCroppedBanner(null);
    setAnalyzing(true);

    try {
      ensureBackendAvailable('Groq Vision profile analysis');
      const token = await user.getIdToken();

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 45000);
      let resp: Response;
      try {
        resp = await fetch(buildApiUrl('/api/ai/analyze-profile'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            imageBase64: preparedScreenshot.dataUrl,
            mimeType: preparedScreenshot.mimeType,
          }),
          signal: controller.signal,
        });
      } catch (fetchErr) {
        if (fetchErr instanceof Error && fetchErr.name === 'AbortError') {
          throw new Error('Groq Vision analysis timed out. Please try again.');
        }
        throw new Error('Network error contacting profile analyzer. Please check your connection.');
      } finally {
        clearTimeout(timer);
      }

      const data = await parseApiJsonResponse<{
        success?: boolean;
        extracted?: ProfileAnalysisResult;
        error?: string;
        retryAfterSeconds?: number;
      }>(resp);

      if (!resp.ok || !data.success || !data.extracted) {
        if (resp.status === 429) {
          const waitSec =
            typeof data.retryAfterSeconds === 'number' && data.retryAfterSeconds > 0
              ? data.retryAfterSeconds
              : Number(resp.headers.get('Retry-After')) || 12;
          setCooldownSec(Math.min(120, Math.max(3, Math.ceil(waitSec))));
        }
        throw new Error(
          data.error ||
            'Could not analyze this screenshot. Please upload a clearer Free Fire profile screenshot.'
        );
      }

      const extracted = data.extracted;
      const serverAvatarCrop =
        typeof extracted.croppedAvatarDataUrl === 'string' &&
        extracted.croppedAvatarDataUrl.startsWith('data:image/')
          ? extracted.croppedAvatarDataUrl
          : null;
      const serverBannerCrop =
        typeof extracted.croppedBannerDataUrl === 'string' &&
        extracted.croppedBannerDataUrl.startsWith('data:image/')
          ? extracted.croppedBannerDataUrl
          : null;

      const [avatarCrop, bannerCrop] = await Promise.all([
        serverAvatarCrop
          ? Promise.resolve(serverAvatarCrop)
          : cropBoxFromScreenshot(preparedScreenshot.dataUrl, extracted.avatarBox, {
              maxW: 220,
              maxH: 220,
              square: true,
              maxChars: 200000,
              format: 'png',
            }),
        serverBannerCrop
          ? Promise.resolve(serverBannerCrop)
          : cropBoxFromScreenshot(preparedScreenshot.dataUrl, extracted.bannerBox, {
              maxW: 900,
              maxH: 300,
              square: false,
              maxChars: 145000,
            }),
      ]);

      // Strictly block unless BOTH AVATAR (small square icon) AND PROFILE BANNER (wide strip) pass validation
      if (!extracted.certain || !avatarCrop || !bannerCrop || !extracted.avatarBox || !extracted.bannerBox) {
        setCroppedAvatar(null);
        setCroppedBanner(null);
        setAnalysis({
          ...extracted,
          avatarBox: avatarCrop ? extracted.avatarBox : null,
          bannerBox: bannerCrop ? extracted.bannerBox : null,
          certain: false,
          clarityReason:
            extracted.clarityReason ||
            (!avatarCrop
              ? 'Could not isolate the small square profile avatar icon beside your nickname. Please upload a clearer Free Fire profile screenshot.'
              : 'Could not isolate the wide horizontal profile banner separately from your avatar. Please upload a clearer Free Fire profile screenshot.'),
        });
        return;
      }

      setCroppedAvatar(avatarCrop);
      setCroppedBanner(bannerCrop);
      setAnalysis(extracted);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Profile screenshot analysis failed. Please upload a clear Free Fire profile screenshot.'
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const extractionReady = Boolean(
    analysis &&
      analysis.certain &&
      analysis.isFreeFireProfile &&
      analysis.ign &&
      analysis.uid &&
      hasValidAvatarBoxCoords(analysis.avatarBox) &&
      analysis.bannerBox &&
      croppedAvatar &&
      croppedBanner
  );

  const canConfirm = Boolean(extractionReady && !analyzing && !saving);

  const handleConfirmContinue = async () => {
    if (!canConfirm || !analysis || !preparedScreenshot || !croppedAvatar) return;
    if (!hasValidAvatarBoxCoords(analysis.avatarBox)) {
      setErrorMsg('Avatar coordinates were missing or invalid. Please adjust the avatar crop.');
      return;
    }
    setErrorMsg(null);
    setSaving(true);
    try {
      const saved = await confirmExtractedPlayerProfile({
        analysis,
        croppedAvatarDataUrl: croppedAvatar,
        croppedBannerDataUrl: croppedBanner,
        screenshotDataUrl: preparedScreenshot.dataUrl,
        onboardingCompleted: true,
      });
      if (saved.storageWarning) {
        setStorageWarningMsg(saved.storageWarning);
      }
      // Live Firestore subscription updates userProfile.freeFireProfile.onboardingCompleted -> enters PRIME FLICK dashboard
    } catch (err) {
      setErrorMsg(
        formatFirestoreErrorMessage(err, 'Unable to save your extracted profile. Please retry.')
      );
    } finally {
      setSaving(false);
    }
  };

  const other = analysis?.otherDetails;
  const totalGlory = resolveTotalGlory(analysis);
  const otherSummaryParts = [
    other?.signature ? `Bio: "${other.signature}"` : null,
    other?.extraInfo || null,
  ].filter(Boolean);

  return (
    <div className="min-h-screen w-full bg-[#000000] text-white relative overflow-x-hidden flex flex-col">
      <CrimsonParticlesCanvas density="subtle" />

      {/* Top Bar */}
      <header className="relative z-10 w-full border-b border-zinc-800/90 bg-[#0A0A0D]/90 backdrop-blur-md px-4 sm:px-6 py-3">
        <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 pf-anim-logo">
            <PrimeFlickEmblem size={32} customUrl={siteConfig.branding.logoUrl || null} />
            <div>
              <div className="font-display font-bold tracking-[0.14em] text-sm text-white">
                {siteConfig.branding.brandTitle || 'PRIME FLICK'}
              </div>
              <div className="text-[10px] font-mono text-zinc-400">
                FREE FIRE PROFILE SETUP
              </div>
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

      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 py-6 sm:py-8">
        <div className="w-full max-w-2xl rounded-3xl bg-[#111114]/95 border border-zinc-800 p-5 sm:p-8 shadow-2xl space-y-6">
          {/* Preserved Google Account Identity */}
          <div className="rounded-2xl bg-[#18181D] border border-zinc-800 p-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Google Profile'}
                  referrerPolicy="no-referrer"
                  className="w-11 h-11 rounded-xl object-cover border border-zinc-700 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C] shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {user.displayName || user.email}
                </div>
                <div className="text-[11px] text-zinc-400 truncate">{user.email}</div>
              </div>
            </div>
            <span className="text-[11px] font-semibold text-emerald-400 shrink-0">
              Google Verified
            </span>
          </div>

          {/* Previous Rejection Notice */}
          {latestClosedApplication?.status === 'rejected' && (
            <div className="rounded-2xl bg-[#DC143C]/12 border border-[#DC143C]/45 p-4 text-xs space-y-1">
              <div className="font-bold text-red-200">
                Previous verification ({latestClosedApplication.uid}) was rejected
              </div>
              {latestClosedApplication.notes && (
                <p className="text-zinc-300 leading-relaxed">
                  Staff note: {latestClosedApplication.notes}
                </p>
              )}
            </div>
          )}

          {/* Header */}
          <div>
            <h1 className="text-2xl font-display font-bold tracking-tight text-white">
              Upload Free Fire Profile Screenshot
            </h1>
            <p className="mt-1.5 text-sm text-zinc-400 leading-relaxed">
              Upload a clear screenshot of your in-game Free Fire profile. Groq Vision AI extracts
              your small square avatar beside your nickname, wide profile banner, UID, level,
              likes, and rank automatically.
            </p>
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-2xl bg-[#DC143C]/15 border border-[#DC143C]/50 p-3.5 text-xs text-red-200 flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMsg}</span>
            </div>
          )}

          {/* Hidden File Input */}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
            disabled={readingImage || analyzing || saving}
            onChange={(e) => void handleFileChange(e)}
            className="hidden"
          />

          {/* Step A: Upload Zone or Screenshot Preview + Analyze Button */}
          {!preparedScreenshot ? (
            <button
              type="button"
              disabled={readingImage || analyzing || saving}
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[168px] px-5 py-7 rounded-2xl border-2 border-dashed border-zinc-700 hover:border-[#DC143C] bg-[#09090B] flex flex-col items-center justify-center gap-3 text-center transition-colors cursor-pointer disabled:opacity-60"
            >
              {readingImage ? (
                <>
                  <Loader2 className="w-8 h-8 animate-spin text-[#DC143C]" />
                  <span className="text-sm font-semibold text-white">
                    Preparing screenshot preview...
                  </span>
                </>
              ) : (
                <>
                  <div className="w-12 h-12 rounded-2xl bg-[#DC143C]/15 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C]">
                    <Camera className="w-6 h-6" />
                  </div>
                  <div>
                    <div className="text-base font-semibold text-white">
                      Select Free Fire Profile Screenshot
                    </div>
                    <div className="text-xs text-zinc-500 mt-1">
                      Show your upper-right profile panel clearly (square avatar, nickname, UID,
                      and banner)
                    </div>
                  </div>
                </>
              )}
            </button>
          ) : (
            <div className="space-y-4">
              {/* Screenshot Preview Box */}
              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-zinc-200 truncate">
                    {preparedScreenshot.fileName} ({preparedScreenshot.width} ×{' '}
                    {preparedScreenshot.height})
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={analyzing || saving}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[36px] px-2 font-semibold text-zinc-300 hover:text-white cursor-pointer disabled:opacity-50"
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      disabled={analyzing || saving}
                      onClick={handleClearScreenshot}
                      className="min-h-[36px] px-2 font-semibold text-[#DC143C] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Remove</span>
                    </button>
                  </div>
                </div>

                <div className="p-3 bg-black/60 flex items-center justify-center">
                  <img
                    src={preparedScreenshot.dataUrl}
                    alt="Uploaded Free Fire profile screenshot preview"
                    className="max-h-72 w-auto rounded-xl object-contain border border-zinc-800"
                  />
                </div>
              </div>

              {/* Analyze Profile CTA + Direct Manual Avatar Selection Fallback */}
              {!analysis && (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={analyzing || saving || cooldownSec > 0}
                    onClick={() => void handleAnalyzeProfile()}
                    className="w-full min-h-[50px] px-6 py-3 rounded-2xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-60 text-white font-bold text-sm tracking-wide uppercase inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(220,20,60,0.3)] transition-colors cursor-pointer disabled:cursor-not-allowed"
                  >
                    {analyzing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Analyzing Free Fire Profile...</span>
                      </>
                    ) : cooldownSec > 0 ? (
                      <>
                        <Clock className="w-4 h-4" />
                        <span>Rate Limited · Retry in {cooldownSec}s</span>
                      </>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Analyze Profile</span>
                      </>
                    )}
                  </button>

                  {errorMsg && (
                    <button
                      type="button"
                      disabled={analyzing || saving}
                      onClick={() => setManualCropModalOpen(true)}
                      className="w-full min-h-[44px] px-4 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold uppercase tracking-wider text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <Camera className="w-4 h-4 text-[#DC143C]" />
                      <span>Select Avatar Manually</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Step B: Strict Clearer Screenshot Error if Text OR Square Avatar Detection Failed */}
          {analysis && !extractionReady && (
            <div
              role="alert"
              className="rounded-2xl bg-[#180C10] border border-[#DC143C]/65 p-5 space-y-4"
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#DC143C]/20 border border-[#DC143C]/40 flex items-center justify-center text-[#DC143C] shrink-0">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-white">
                    Avatar or Profile Details Could Not Be Extracted
                  </h2>
                  <p className="text-xs text-red-200/90 leading-relaxed">
                    {analysis.clarityReason ||
                      'Please upload a clearer Free Fire profile screenshot showing your small square profile avatar near your nickname and UID.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-bold uppercase tracking-wider text-white inline-flex items-center gap-2 cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Re-upload Screenshot</span>
                </button>

                <button
                  type="button"
                  disabled={analyzing || cooldownSec > 0}
                  onClick={() => void handleAnalyzeProfile()}
                  className="min-h-[44px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold uppercase tracking-wider text-white inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4 text-[#DC143C]" />
                  <span>Analyze Again</span>
                </button>

                <button
                  type="button"
                  onClick={() => setManualCropModalOpen(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-bold uppercase tracking-wider text-white inline-flex items-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Select Avatar Manually</span>
                </button>
              </div>
            </div>
          )}

          {/* Mobile-Optimized Manual Avatar Crop Modal */}
          <ManualAvatarCropModal
            screenshotDataUrl={preparedScreenshot?.dataUrl || ''}
            isOpen={manualCropModalOpen && Boolean(preparedScreenshot)}
            analysis={analysis}
            deferCompletion={true}
            onClose={() => setManualCropModalOpen(false)}
            onCropConfirmed={async (croppedAvatarUrl, box, savedMeta) => {
              if (!preparedScreenshot) return;
              const nextBannerBox = buildHorizontalBannerBoxAroundAvatar(
                box,
                preparedScreenshot.width,
                preparedScreenshot.height,
                analysis?.bannerBox
              );
              let nextBanner = croppedBanner;
              if (!nextBanner) {
                const croppedBan = await cropBoxFromScreenshot(
                  preparedScreenshot.dataUrl,
                  nextBannerBox,
                  { maxW: 900, maxH: 300, square: false, maxChars: 145000, minPx: 4 }
                );
                nextBanner = croppedBan || croppedAvatarUrl;
              }
              setCroppedAvatar(croppedAvatarUrl);
              setCroppedBanner(nextBanner);
              setErrorMsg(null);
              if (savedMeta?.storageWarning) {
                setStorageWarningMsg(savedMeta.storageWarning);
              }
              setAnalysis({
                ign: savedMeta?.ign || analysis?.ign || null,
                uid: savedMeta?.uid || analysis?.uid || null,
                level: analysis?.level ?? null,
                totalGlory: resolveTotalGlory(analysis),
                avatarBox: box,
                bannerBox: nextBannerBox,
                otherDetails: analysis?.otherDetails ?? null,
                isFreeFireProfile: true,
                clarityReason: null,
                certain: true,
                analysisProof: 'manual_override',
                issuedAt: Date.now(),
                modelUsed: analysis?.modelUsed ? `${analysis.modelUsed}+manual` : 'manual-crop',
              });
              setManualCropModalOpen(false);
            }}
          />

          {/* Step C: Confirmation Screen — PLAYER PROFILE ANALYSIS */}
          {extractionReady && analysis && croppedAvatar && croppedBanner && (
            <div className="space-y-4">
              {storageWarningMsg && (
                <div className="rounded-2xl bg-amber-500/10 border border-amber-500/35 p-3 text-[11px] text-amber-200 flex items-start gap-2">
                  <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">
                    Avatar saved in compact mode ({storageWarningMsg})
                  </span>
                </div>
              )}

              <div className="rounded-2xl bg-[#09090B] border border-zinc-800 p-4 sm:p-5 space-y-4 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-800">
                  <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.14em] text-white">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                    <span>PLAYER PROFILE ANALYSIS</span>
                  </div>
                  <div className="px-2.5 py-1 rounded-lg bg-black/75 border border-amber-500/45 text-[10px] font-bold uppercase tracking-wider text-amber-300 inline-flex items-center gap-1.5">
                    <Clock className="w-3 h-3" />
                    <span>Pending Verification</span>
                  </div>
                </div>

                {/* Extracted Square Avatar + Core Player Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-[140px_1fr] gap-4 items-center">
                  <div className="rounded-xl bg-[#121216] border border-zinc-800 p-3 flex flex-col items-center gap-2">
                    <div className="w-28 h-28 aspect-square rounded-2xl overflow-hidden border-2 border-[#DC143C]/85 bg-black p-1 shadow-lg flex items-center justify-center">
                      <img
                        src={croppedAvatar}
                        alt="Actual Free Fire Square Avatar"
                        className="w-full h-full object-contain object-center"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={saving || analyzing}
                      onClick={() => setManualCropModalOpen(true)}
                      className="text-[10px] font-semibold text-[#DC143C] hover:underline cursor-pointer disabled:opacity-50"
                    >
                      Adjust Avatar Manually
                    </button>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div className="rounded-xl bg-[#141418] border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                        Player Name:
                      </span>
                      <span className="font-bold text-sm text-white truncate">
                        {analysis.ign || 'Not detected'}
                      </span>
                    </div>

                    <div className="rounded-xl bg-[#141418] border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                        Free Fire UID:
                      </span>
                      <span className="font-mono-tabular font-bold text-sm text-white truncate">
                        {analysis.uid || 'Not detected'}
                      </span>
                    </div>

                    <div className="rounded-xl bg-[#141418] border border-zinc-800 px-3.5 py-2.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                        Player Level:
                      </span>
                      <span className="font-mono-tabular font-bold text-sm text-white">
                        {analysis.level !== null ? `Lv.${analysis.level}` : 'Not detected'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Profile Nameplate Banner Preview */}
                <div className="rounded-xl bg-[#121216] border border-zinc-800 p-3 flex flex-col gap-2">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-zinc-300">
                    <span className="font-bold text-white">PROFILE BANNER</span>
                    <span className="text-emerald-400">OK</span>
                  </div>
                  <div className="w-full min-h-[72px] max-h-28 rounded-xl overflow-hidden border border-zinc-700 bg-black flex items-center justify-center">
                    <img
                      src={croppedBanner}
                      alt="PROFILE BANNER: Wide horizontal Free Fire profile banner"
                      className="w-full h-full max-h-28 object-contain"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  {/* Guild Metadata Row */}
                  <div className={`grid grid-cols-1 ${totalGlory !== null ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-2.5 text-xs`}>
                    {totalGlory !== null && (
                      <div className="rounded-xl bg-[#141418] border border-zinc-800 px-3.5 py-2.5">
                        <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 inline-flex items-center gap-1">
                          <Flame className="w-3 h-3 text-amber-400" />
                          <span>Total Glory</span>
                        </div>
                        <div className="mt-0.5 font-mono-tabular font-semibold text-white">
                          {totalGlory.toLocaleString()}
                        </div>
                      </div>
                    )}

                    <div className="rounded-xl bg-[#141418] border border-zinc-800 px-3.5 py-2.5">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 inline-flex items-center gap-1">
                        <Heart className="w-3 h-3 text-[#DC143C]" />
                        <span>Likes</span>
                      </div>
                      <div className="mt-0.5 font-mono-tabular font-semibold text-white">
                        {other?.likes !== null && other?.likes !== undefined
                          ? other.likes.toLocaleString()
                          : 'Not detected'}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#141418] border border-zinc-800 px-3.5 py-2.5">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 inline-flex items-center gap-1">
                        <Trophy className="w-3 h-3 text-amber-400" />
                        <span>Rank</span>
                      </div>
                      <div className="mt-0.5 font-semibold text-white truncate">
                        {other?.rank || 'Not detected'}
                      </div>
                    </div>

                    <div className="rounded-xl bg-[#141418] border border-zinc-800 px-3.5 py-2.5">
                      <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500 inline-flex items-center gap-1">
                        <Users className="w-3 h-3 text-[#DC143C]" />
                        <span>Guild</span>
                      </div>
                      <div className="mt-0.5 font-semibold text-white truncate">
                        {other?.guildName || 'Not detected'}
                      </div>
                    </div>
                  </div>

                  {/* Additional Visible Info */}
                  <div className="rounded-xl bg-[#141418] border border-zinc-800 px-3.5 py-2.5 text-xs space-y-1">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                      Other Visible Information
                    </div>
                    <div className="text-zinc-300 leading-relaxed">
                      {otherSummaryParts.length > 0
                        ? otherSummaryParts.join(' · ')
                        : 'Not detected'}
                    </div>
                  </div>

                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3.5 py-2.5 text-[11px] text-amber-200/90 leading-relaxed">
                    Confirm the extracted square avatar and details match your Free Fire profile card before continuing.
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  disabled={saving || analyzing}
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[48px] px-4 rounded-2xl bg-zinc-900 border border-zinc-700 hover:border-zinc-500 text-xs font-semibold text-zinc-200 hover:text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Re-upload Screenshot</span>
                </button>

                <button
                  type="button"
                  disabled={saving || analyzing || cooldownSec > 0}
                  onClick={() => void handleAnalyzeProfile()}
                  className="min-h-[48px] px-4 rounded-2xl bg-zinc-900 border border-zinc-700 hover:border-[#DC143C]/70 text-xs font-semibold text-zinc-200 hover:text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4 text-[#DC143C]" />
                  <span>Analyze Again</span>
                </button>

                <button
                  type="button"
                  disabled={!canConfirm}
                  onClick={() => void handleConfirmContinue()}
                  className="flex-1 min-h-[50px] px-6 py-3 rounded-2xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-55 text-white font-bold text-sm tracking-wide uppercase inline-flex items-center justify-center gap-2 shadow-[0_10px_28px_rgba(220,20,60,0.3)] transition-colors cursor-pointer"
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving Profile...</span>
                    </>
                  ) : (
                    <>
                      <span>Continue</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
