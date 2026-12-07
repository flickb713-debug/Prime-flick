import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Info,
  Loader2,
  ShieldCheck,
  Sparkles,
  Upload,
  RotateCcw,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import {
  buildApiUrl,
  ensureBackendAvailable,
  parseApiJsonResponse,
} from '../lib/apiConfig';
import { formatFirestoreErrorMessage } from '../lib/firestoreUtils';
import { cancelGuildMemberRequest, confirmExtractedPlayerProfile } from '../lib/guildService';
import {
  buildHorizontalBannerBoxAroundAvatar,
  cropBoxFromScreenshot,
  prepareScreenshotForAnalysis,
  type PreparedScreenshot,
} from '../lib/imageCropUtils';
import type { ProfileAnalysisResult, ProfileBoundingBox } from '../types/guild';
import { ManualAvatarCropModal } from './ManualAvatarCropModal';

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

export function GuildMemberOnboardingModal() {
  const {
    onboardingModalOpen,
    setOnboardingModalOpen,
    user,
    setActivePage,
    myMemberRequests,
  } = useGuild();

  const [step, setStep] = useState<'ask' | 'not_member' | 'verify' | 'done'>('ask');
  const [preparedScreenshot, setPreparedScreenshot] = useState<PreparedScreenshot | null>(null);
  const [croppedAvatar, setCroppedAvatar] = useState<string | null>(null);
  const [croppedBanner, setCroppedBanner] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ProfileAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [storageWarningMsg, setStorageWarningMsg] = useState<string | null>(null);
  const [doneResult, setDoneResult] = useState<{ uid: string; ign: string; queued: boolean } | null>(
    null
  );
  const [manualCropModalOpen, setManualCropModalOpen] = useState(false);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const id = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [cooldownSec]);

  const activeApplication = useMemo(
    () =>
      myMemberRequests.find((r) => r.status === 'pending' || r.status === 'under_review') || null,
    [myMemberRequests]
  );

  const latestClosedApplication = useMemo(
    () =>
      myMemberRequests.find(
        (r) => r.status === 'approved' || r.status === 'rejected' || r.status === 'cancelled'
      ) || null,
    [myMemberRequests]
  );

  if (!onboardingModalOpen || !user) return null;

  const resetExtraction = () => {
    setPreparedScreenshot(null);
    setCroppedAvatar(null);
    setCroppedBanner(null);
    setAnalysis(null);
    setErrorMsg(null);
    setStorageWarningMsg(null);
  };

  const closeModal = () => {
    setOnboardingModalOpen(false);
    setStep('ask');
    setDoneResult(null);
    setStatusNotice(null);
    resetExtraction();
  };

  const handleCancelActiveApplication = async (requestId: string) => {
    setCancellingId(requestId);
    setErrorMsg(null);
    setStatusNotice(null);
    try {
      await cancelGuildMemberRequest(requestId, 'Cancelled by applicant');
      setStatusNotice('Your active application was cancelled. You can submit a fresh one anytime.');
    } catch (err) {
      setErrorMsg(formatFirestoreErrorMessage(err, 'Unable to cancel your application.'));
    } finally {
      setCancellingId(null);
    }
  };

  const handleScreenshotSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);
    setAnalysis(null);
    setCroppedAvatar(null);
    setCroppedBanner(null);

    try {
      const prepared = await prepareScreenshotForAnalysis(file);
      setPreparedScreenshot(prepared);
    } catch (err) {
      setPreparedScreenshot(null);
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Unable to load the selected screenshot image.'
      );
    }
  };

  const handleAnalyzeScreenshot = async () => {
    if (!preparedScreenshot || analyzing || submitting || cooldownSec > 0) return;

    setErrorMsg(null);
    setAnalysis(null);
    setCroppedAvatar(null);
    setCroppedBanner(null);
    setAnalyzing(true);

    try {
      ensureBackendAvailable('Groq Vision screenshot analysis');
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
        throw new Error('Network error contacting verification server. Please check your connection.');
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
          data.error || 'Groq Vision AI could not analyze this screenshot. Please try again.'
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

      const [croppedAv, croppedBan] = await Promise.all([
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

      if (!extracted.certain || !croppedAv || !croppedBan || !extracted.avatarBox || !extracted.bannerBox) {
        setCroppedAvatar(null);
        setCroppedBanner(null);
        setAnalysis({
          ...extracted,
          avatarBox: croppedAv ? extracted.avatarBox : null,
          bannerBox: croppedBan ? extracted.bannerBox : null,
          certain: false,
          clarityReason:
            extracted.clarityReason ||
            (!croppedAv
              ? 'Could not isolate the small square profile avatar icon beside your nickname. Please upload a clearer Free Fire profile screenshot.'
              : 'Could not isolate the wide horizontal profile banner separately from your avatar. Please upload a clearer Free Fire profile screenshot.'),
        });
        return;
      }

      setCroppedAvatar(croppedAv);
      setCroppedBanner(croppedBan);
      setAnalysis(extracted);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Profile screenshot analysis failed. Please upload a clear Free Fire MAX profile screenshot.'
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

  const canConfirm = Boolean(
    extractionReady && !analyzing && !submitting && !activeApplication
  );

  const handleContinueRegistration = async () => {
    if (!canConfirm || !analysis || !preparedScreenshot || !croppedAvatar) return;
    if (!hasValidAvatarBoxCoords(analysis.avatarBox)) {
      setErrorMsg('Avatar coordinates were missing or invalid. Please select avatar manually.');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const result = await confirmExtractedPlayerProfile({
        analysis,
        croppedAvatarDataUrl: croppedAvatar,
        croppedBannerDataUrl: croppedBanner,
        screenshotDataUrl: preparedScreenshot.dataUrl,
        onboardingCompleted: true,
      });
      if (result.storageWarning) {
        setStorageWarningMsg(result.storageWarning);
      }
      setDoneResult(result);
      setStep('done');
    } catch (err) {
      setErrorMsg(formatFirestoreErrorMessage(err, 'Unable to save extracted profile.'));
    } finally {
      setSubmitting(false);
    }
  };

  const other = analysis?.otherDetails;
  const totalGlory = resolveTotalGlory(analysis);

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm pf-fade-enter"
      onClick={closeModal}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-[#121218] border border-white/[0.1] p-5 sm:p-6 shadow-2xl text-white pf-modal-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#DC143C]/15 border border-[#DC143C]/30 flex items-center justify-center text-[#DC143C]">
              <Sparkles className="w-4 h-4" />
            </div>
            <h2 id="onboarding-title" className="text-base font-display font-bold tracking-tight">
              PRIME FLICK Profile Verification
            </h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close modal"
            className="min-w-[40px] min-h-[40px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          {statusNotice && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/35 text-xs text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{statusNotice}</span>
            </div>
          )}

          {errorMsg && step !== 'verify' && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-[#DC143C]/15 border border-[#DC143C]/40 text-xs text-red-200 flex items-start gap-2"
            >
              <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Active Application Tracker */}
          {activeApplication && (
            <div className="rounded-xl bg-[#18181D] border border-amber-500/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-300 uppercase tracking-wider">
                  <Clock className="w-4 h-4" />
                  <span>Pending Verification ({activeApplication.status.replace('_', ' ')})</span>
                </div>
                <span className="text-[11px] font-mono text-zinc-400">
                  UID: {activeApplication.uid}
                </span>
              </div>

              <div className="text-xs text-zinc-300 space-y-1">
                <div>
                  IGN: <strong className="text-white">{activeApplication.ign}</strong> · Level:{' '}
                  {activeApplication.level ?? 'Not detected'}
                </div>
                {activeApplication.notes && (
                  <div className="text-[11px] text-zinc-400">
                    Staff Note: {activeApplication.notes}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-zinc-400">
                  Cancel below if you want to upload a clearer screenshot.
                </span>
                <button
                  type="button"
                  disabled={cancellingId === activeApplication.id}
                  onClick={() => void handleCancelActiveApplication(activeApplication.id)}
                  className="min-h-[40px] px-3 rounded-xl bg-zinc-900 border border-[#DC143C]/45 hover:bg-[#DC143C]/20 text-xs font-semibold text-red-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {cancellingId === activeApplication.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Ban className="w-3.5 h-3.5 text-[#DC143C]" />
                  )}
                  <span>Cancel &amp; Resubmit</span>
                </button>
              </div>
            </div>
          )}

          {!activeApplication && latestClosedApplication && step === 'ask' && (
            <div className="rounded-xl bg-[#18181D] border border-zinc-800 p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white inline-flex items-center gap-1.5">
                  <ClipboardList className="w-3.5 h-3.5 text-[#DC143C]" />
                  Last Application: {latestClosedApplication.ign}
                </span>
                <span className="text-[10px] font-bold uppercase text-zinc-300">
                  {latestClosedApplication.status}
                </span>
              </div>
              {latestClosedApplication.notes && (
                <div className="text-[11px] text-zinc-400">
                  Note: {latestClosedApplication.notes}
                </div>
              )}
            </div>
          )}

          {/* STEP 1: Ask Membership Question */}
          {step === 'ask' && (
            <div className="space-y-5 text-center py-2">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-[#DC143C]/15 border border-[#DC143C]/35 flex items-center justify-center text-[#DC143C]">
                <Users className="w-6 h-6" />
              </div>

              <div className="space-y-2">
                <h3 className="text-xl font-bold tracking-tight text-white">
                  Update Your Free Fire Profile Screenshot
                </h3>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  Signed in as <strong className="text-white">{user.displayName || user.email}</strong>.
                  Upload a clear Free Fire MAX profile screenshot for Guild{' '}
                  <span className="font-mono-tabular text-white font-semibold">3107533949</span>.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                <button
                  type="button"
                  disabled={Boolean(activeApplication)}
                  onClick={() => setStep('verify')}
                  className="min-h-[48px] px-4 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-45 text-xs font-bold tracking-wider uppercase text-white transition-colors cursor-pointer disabled:cursor-not-allowed"
                >
                  UPLOAD SCREENSHOT
                </button>
                <button
                  type="button"
                  onClick={() => setStep('not_member')}
                  className="min-h-[48px] px-4 rounded-xl bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 text-xs font-bold tracking-wider uppercase text-white transition-colors cursor-pointer"
                >
                  BROWSE WEBSITE
                </button>
              </div>
            </div>
          )}

          {/* STEP 2A: Non-Member Info */}
          {step === 'not_member' && (
            <div className="space-y-5 text-center py-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
                <UserCheck className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-white">Welcome to PRIME FLICK!</h3>
                <p className="text-sm text-zinc-400 leading-relaxed">
                  You can browse all guild pages including the Home Showcase, Approved Players
                  Roster, Monday Glory Leaderboard, and Guild Details anytime.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep('ask')}
                  className="flex-1 min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 text-xs font-semibold text-zinc-200 cursor-pointer"
                >
                  Go Back
                </button>
                <button
                  type="button"
                  onClick={closeModal}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold text-white cursor-pointer"
                >
                  Browse Website
                </button>
              </div>
            </div>
          )}

          {/* STEP 2B: Screenshot Upload + Analyze + Preview */}
          {step === 'verify' && (
            <div className="space-y-4">
              <div>
                <h3 className="text-lg font-bold text-white">Analyze Free Fire Profile Screenshot</h3>
                <p className="text-xs text-zinc-400 mt-1">
                  Upload only your Free Fire profile screenshot. Groq Vision detects your small
                  square avatar beside your nickname, banner, UID, level, likes, and rank.
                </p>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-[#DC143C]/15 border border-[#DC143C]/40 text-xs text-red-200 flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <label className="w-full min-h-[54px] px-4 py-3 rounded-xl border border-dashed border-zinc-700 bg-[#09090B] hover:border-[#DC143C] flex items-center justify-center gap-2.5 cursor-pointer text-xs font-semibold text-white transition-colors">
                <Camera className="w-4 h-4 text-[#DC143C]" />
                <span>
                  {preparedScreenshot
                    ? 'Choose Different Screenshot'
                    : 'Upload Free Fire Profile Screenshot'}
                </span>
                <input
                  type="file"
                  accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  disabled={analyzing || submitting || Boolean(activeApplication)}
                  onChange={(e) => void handleScreenshotSelected(e)}
                  className="hidden"
                />
              </label>

              {preparedScreenshot && (
                <div className="rounded-xl bg-[#09090B] border border-zinc-800 p-2.5 space-y-2.5">
                  <img
                    src={preparedScreenshot.dataUrl}
                    alt="Screenshot preview"
                    className="max-h-52 mx-auto rounded-lg object-contain border border-zinc-800"
                  />
                  {!analysis && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={analyzing || submitting || cooldownSec > 0}
                        onClick={() => void handleAnalyzeScreenshot()}
                        className="w-full min-h-[44px] rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-60 text-xs font-bold uppercase tracking-wider text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:cursor-not-allowed"
                      >
                        {analyzing ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            <span>Analyzing Profile...</span>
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
                          disabled={analyzing || submitting}
                          onClick={() => setManualCropModalOpen(true)}
                          className="w-full min-h-[42px] rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold uppercase tracking-wider text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                          <Camera className="w-4 h-4 text-[#DC143C]" />
                          <span>Select Avatar Manually</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {analysis && !extractionReady && (
                <div className="space-y-3">
                  <div
                    role="alert"
                    className="p-3.5 rounded-xl bg-[#1D0D12] border border-[#DC143C]/60 text-xs text-red-200 flex items-start gap-2.5"
                  >
                    <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0 mt-0.5" />
                    <span>
                      {analysis.clarityReason ||
                        'Profile text or small square avatar could not be detected clearly. Please upload a clearer Free Fire profile screenshot above.'}
                    </span>
                  </div>

                  {preparedScreenshot && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={analyzing || cooldownSec > 0}
                        onClick={() => void handleAnalyzeScreenshot()}
                        className="flex-1 min-h-[42px] px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-xs font-bold uppercase tracking-wider text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-4 h-4 text-[#DC143C]" />
                        <span>Analyze Again</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setManualCropModalOpen(true)}
                        className="flex-1 min-h-[42px] px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-bold uppercase tracking-wider text-white inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Camera className="w-4 h-4 text-[#DC143C]" />
                        <span>Select Avatar Manually</span>
                      </button>
                    </div>
                  )}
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

              {extractionReady && analysis && croppedAvatar && croppedBanner && (
                <div className="space-y-3 rounded-xl bg-[#09090B] border border-zinc-800 p-4">
                  {storageWarningMsg && (
                    <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200 flex items-start gap-2">
                      <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>Avatar saved in compact mode ({storageWarningMsg})</span>
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-zinc-400 pb-2 border-b border-zinc-800">
                    <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider text-white">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      <span>PLAYER PROFILE ANALYSIS</span>
                    </span>
                    <span className="text-amber-300 font-semibold">Pending Verification</span>
                  </div>

                  {/* Preview 1: AVATAR + Core Player Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr] gap-3 items-center">
                    <div className="rounded-xl bg-[#141418] border border-zinc-800 p-2.5 flex flex-col items-center gap-1.5">
                      <div className="w-20 h-20 aspect-square rounded-xl overflow-hidden border-2 border-[#DC143C]/80 bg-black p-1 flex items-center justify-center">
                        <img
                          src={croppedAvatar}
                          alt="Actual Free Fire square avatar"
                          className="w-full h-full object-contain object-center"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={analyzing || submitting}
                        onClick={() => setManualCropModalOpen(true)}
                        className="text-[10px] font-semibold text-[#DC143C] hover:underline cursor-pointer disabled:opacity-50"
                      >
                        Adjust Avatar Manually
                      </button>
                    </div>

                    <div className="space-y-1.5 text-xs">
                      <div className="rounded-lg bg-[#141418] border border-zinc-800 px-3 py-2 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase text-zinc-400">
                          Player Name:
                        </span>
                        <span className="font-bold text-white truncate">{analysis.ign}</span>
                      </div>
                      <div className="rounded-lg bg-[#141418] border border-zinc-800 px-3 py-2 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase text-zinc-400">
                          Free Fire UID:
                        </span>
                        <span className="font-mono-tabular font-bold text-white truncate">
                          {analysis.uid}
                        </span>
                      </div>
                      <div className="rounded-lg bg-[#141418] border border-zinc-800 px-3 py-2 flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase text-zinc-400">
                          Player Level:
                        </span>
                        <span className="font-mono-tabular font-bold text-white">
                          {analysis.level !== null ? `Lv.${analysis.level}` : 'Not detected'}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="rounded-xl bg-[#141418] border border-zinc-800 p-2.5 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[10px] font-mono uppercase">
                      <span className="font-bold text-white">PROFILE BANNER</span>
                      <span className="text-emerald-400">OK</span>
                    </div>
                    <div className="w-full min-h-[64px] max-h-24 rounded-lg overflow-hidden border border-zinc-700 bg-black flex items-center justify-center">
                      <img
                        src={croppedBanner}
                        alt="PROFILE BANNER: Wide horizontal Free Fire banner"
                        className="w-full h-full max-h-24 object-contain"
                      />
                    </div>
                  </div>

                  <div className="text-[11px] text-zinc-400 truncate">
                    {totalGlory !== null ? `Total Glory: ${totalGlory.toLocaleString()} · ` : ''}
                    Likes:{' '}
                    {other?.likes !== null && other?.likes !== undefined
                      ? other.likes.toLocaleString()
                      : 'Not detected'}{' '}
                    · Rank: {other?.rank || 'Not detected'}
                  </div>
                </div>
              )}

              <div className="pt-2 flex flex-col sm:flex-row sm:justify-between gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resetExtraction();
                    setStep('verify');
                  }}
                  disabled={analyzing || submitting}
                  className="min-h-[44px] px-3.5 rounded-xl bg-zinc-900 border border-zinc-700 text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Re-upload Screenshot</span>
                </button>

                {preparedScreenshot && (
                  <button
                    type="button"
                    disabled={analyzing || submitting || cooldownSec > 0}
                    onClick={() => void handleAnalyzeScreenshot()}
                    className="min-h-[44px] px-3.5 rounded-xl bg-zinc-900 border border-zinc-700 hover:border-[#DC143C]/70 text-xs font-semibold text-zinc-300 hover:text-white cursor-pointer inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#DC143C]" />
                    <span>Analyze Again</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!canConfirm}
                  onClick={() => void handleContinueRegistration()}
                  className="min-h-[44px] px-6 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-50 text-xs font-bold tracking-wider uppercase text-white cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Saving...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      <span>Continue</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Done */}
          {step === 'done' && doneResult && (
            <div className="space-y-4 text-center py-4">
              <div className="w-12 h-12 mx-auto rounded-full flex items-center justify-center bg-amber-500/20 text-amber-400">
                <ShieldCheck className="w-6 h-6" />
              </div>

              <h3 className="text-lg font-bold text-white">Profile Saved (Pending Verification)</h3>

              <p className="text-sm text-zinc-400 leading-relaxed">
                Saved <strong className="text-white">{doneResult.ign}</strong> (UID:{' '}
                <span className="font-mono text-white">{doneResult.uid}</span>). Your extracted
                avatar &amp; profile are active on PRIME FLICK while your UID awaits independent
                verification.
              </p>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    closeModal();
                    setActivePage('home');
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold text-white cursor-pointer"
                >
                  Go to Home
                </button>
                <button
                  type="button"
                  onClick={closeModal}
                  className="flex-1 min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-700 hover:bg-zinc-800 text-xs font-semibold text-white cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
