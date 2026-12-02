import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Camera,
  CheckCircle2,
  ClipboardList,
  Clock,
  Loader2,
  Lock,
  ShieldCheck,
  Sparkles,
  Upload,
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
import { cancelGuildMemberRequest, registerVerifiedPlayer } from '../lib/guildService';
import type { ProfileAnalysisResult } from '../types/guild';

async function prepareImageForAnalysis(file: File): Promise<{ dataUrl: string; mimeType: string }> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected image file.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported or corrupted image format.'));
    el.src = rawUrl;
  });

  const maxDim = 1600;
  const scale = Math.min(1, maxDim / Math.max(img.width || 1, img.height || 1));
  const targetW = Math.max(1, Math.round(img.width * scale));
  const targetH = Math.max(1, Math.round(img.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: rawUrl, mimeType: file.type || 'image/jpeg' };
  ctx.drawImage(img, 0, 0, targetW, targetH);

  return {
    dataUrl: canvas.toDataURL('image/jpeg', 0.88),
    mimeType: 'image/jpeg',
  };
}

async function cropAvatarFromBox(
  screenshotDataUrl: string,
  box: { x: number; y: number; width: number; height: number } | null
): Promise<string | null> {
  if (!box) return null;
  try {
    const img = await new ImageCropLoader(screenshotDataUrl).load();
    const sx = Math.max(0, Math.round((box.x / 100) * img.width));
    const sy = Math.max(0, Math.round((box.y / 100) * img.height));
    const sw = Math.max(16, Math.round((box.width / 100) * img.width));
    const sh = Math.max(16, Math.round((box.height / 100) * img.height));

    const canvas = document.createElement('canvas');
    canvas.width = 180;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(
      img,
      sx,
      sy,
      Math.min(sw, img.width - sx),
      Math.min(sh, img.height - sy),
      0,
      0,
      180,
      180
    );
    return canvas.toDataURL('image/jpeg', 0.86);
  } catch {
    return null;
  }
}

class ImageCropLoader {
  private src: string;
  constructor(src: string) {
    this.src = src;
  }
  load(): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Could not load image for cropping.'));
      img.src = this.src;
    });
  }
}

export function GuildMemberOnboardingModal() {
  const { onboardingModalOpen, setOnboardingModalOpen, user, setActivePage, myMemberRequests } =
    useGuild();

  const [step, setStep] = useState<'ask' | 'not_member' | 'verify' | 'done'>('ask');
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [croppedAvatar, setCroppedAvatar] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<ProfileAnalysisResult | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [doneOutcome, setDoneOutcome] = useState<{
    outcome: 'registered' | 'queued';
    uid: string;
    reason?: string;
  } | null>(null);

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
    setScreenshotPreview(null);
    setCroppedAvatar(null);
    setAnalysis(null);
    setErrorMsg(null);
  };

  const closeModal = () => {
    setOnboardingModalOpen(false);
    setStep('ask');
    setDoneOutcome(null);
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel your application.');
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
    setAnalyzing(true);

    try {
      ensureBackendAvailable('Groq Vision screenshot analysis');

      const prepared = await prepareImageForAnalysis(file);
      setScreenshotPreview(prepared.dataUrl);

      const token = await user.getIdToken();
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 18000);
      let resp: Response;
      try {
        resp = await fetch(buildApiUrl('/api/ai/analyze-profile'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            imageBase64: prepared.dataUrl,
            mimeType: prepared.mimeType,
          }),
          signal: controller.signal,
        });
      } catch (fetchErr) {
        if (fetchErr instanceof Error && fetchErr.name === 'AbortError') {
          throw new Error('Groq Vision analysis timed out after 18 seconds. Please try again.');
        }
        throw new Error('Network error contacting verification server. Please check your connection.');
      } finally {
        clearTimeout(timer);
      }

      const data = await parseApiJsonResponse<{
        success?: boolean;
        extracted?: ProfileAnalysisResult;
        error?: string;
      }>(resp);

      if (!resp.ok || !data.success || !data.extracted) {
        throw new Error(
          data.error || 'Groq Vision AI could not analyze this screenshot. Please try again.'
        );
      }

      const extracted = data.extracted;
      const cropped = await cropAvatarFromBox(prepared.dataUrl, extracted.avatarBox);

      setCroppedAvatar(cropped);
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

  const handleContinueRegistration = async () => {
    if (!analysis || submitting || activeApplication) return;
    setSubmitting(true);
    setErrorMsg(null);
    const minWait = new Promise<void>((resolve) => setTimeout(resolve, 1200));
    try {
      const [result] = await Promise.all([
        registerVerifiedPlayer({
          analysis,
          croppedAvatarDataUrl: croppedAvatar,
        }),
        minWait,
      ]);
      setDoneOutcome(result);
      setStep('done');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save player registration.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      onClick={closeModal}
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
    >
      <div
        className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-2xl bg-[#1C1C1F] border border-[#3A3A3A] p-6 shadow-2xl text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-[#3A3A3A]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#DC143C]/20 flex items-center justify-center text-[#DC143C]">
              <Sparkles className="w-4 h-4" />
            </div>
            <h2 id="onboarding-title" className="text-base font-bold">
              PRIME FLICK Verification
            </h2>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close modal"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#A1A1AA] hover:text-white hover:bg-[#303030] cursor-pointer"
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

          {/* Active Application Tracker & Duplicate Submission Prevention */}
          {activeApplication && (
            <div className="rounded-xl bg-[#141417] border border-amber-500/40 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-300 uppercase tracking-wider">
                  <Clock className="w-4 h-4" />
                  <span>Active Application ({activeApplication.status.replace('_', ' ')})</span>
                </div>
                <span className="text-[11px] font-mono text-[#A1A1AA]">
                  UID: {activeApplication.uid}
                </span>
              </div>

              <div className="text-xs text-[#D4D4D8] space-y-1">
                <div>
                  IGN: <strong className="text-white">{activeApplication.ign}</strong> · Level:{' '}
                  {activeApplication.level ?? 'N/A'}
                </div>
                {activeApplication.notes && (
                  <div className="text-[11px] text-[#A1A1AA]">
                    Staff Note: {activeApplication.notes}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] text-[#A1A1AA]">
                  Only one active application is allowed at a time.
                </span>
                <button
                  type="button"
                  disabled={cancellingId === activeApplication.id}
                  onClick={() => void handleCancelActiveApplication(activeApplication.id)}
                  className="min-h-[34px] px-3 rounded-xl bg-[#27272A] border border-[#DC143C]/45 hover:bg-[#DC143C]/20 text-xs font-semibold text-red-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {cancellingId === activeApplication.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Ban className="w-3.5 h-3.5 text-[#DC143C]" />
                  )}
                  <span>Cancel Application</span>
                </button>
              </div>
            </div>
          )}

          {!activeApplication && latestClosedApplication && step === 'ask' && (
            <div className="rounded-xl bg-[#141417] border border-[#3A3A3A] p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white inline-flex items-center gap-1.5">
                  <ClipboardList className="w-3.5 h-3.5 text-[#DC143C]" />
                  Last Application: {latestClosedApplication.ign}
                </span>
                <span className="px-2 py-0.5 rounded bg-[#27272A] text-[10px] font-bold uppercase text-zinc-200">
                  {latestClosedApplication.status}
                </span>
              </div>
              {latestClosedApplication.notes && (
                <div className="text-[11px] text-[#A1A1AA]">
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
                  Are you a member of PRIME FLICK?
                </h3>
                <p className="text-sm text-[#A1A1AA] leading-relaxed">
                  Signed in as <strong className="text-white">{user.displayName || user.email}</strong>.
                  Confirm your status for Free Fire MAX Guild{' '}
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
                  YES, I AM A MEMBER
                </button>
                <button
                  type="button"
                  onClick={() => setStep('not_member')}
                  className="min-h-[48px] px-4 rounded-xl bg-[#27272A] border border-[#3A3A3A] hover:bg-[#323236] text-xs font-bold tracking-wider uppercase text-white transition-colors cursor-pointer"
                >
                  NO, I AM NOT A MEMBER
                </button>
              </div>
              {activeApplication && (
                <p className="text-[11px] text-amber-300/90">
                  Submission disabled while your active application above is pending or under review.
                </p>
              )}
            </div>
          )}

          {/* STEP 2A: Non-Member Welcome Screen */}
          {step === 'not_member' && (
            <div className="space-y-5 text-center py-3">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center text-emerald-400">
                <UserCheck className="w-6 h-6" />
              </div>
              <div className="space-y-2">
                <h3 className="text-xl font-bold text-white">Welcome to PRIME FLICK!</h3>
                <p className="text-sm text-[#A1A1AA] leading-relaxed">
                  You can browse all public guild pages including the Home Showcase, Approved Players
                  Roster, Monday Glory Leaderboard, and Guild Details anytime.
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStep('ask')}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#27272A] border border-[#3A3A3A] hover:bg-[#323236] text-xs font-semibold text-[#D4D4D8] cursor-pointer"
                >
                  Go Back
                </button>
                <button
                  type="button"
                  onClick={closeModal}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold text-white cursor-pointer"
                >
                  Browse Public Website
                </button>
              </div>
            </div>
          )}

          {/* STEP 2B: Player Registration Screen + Groq AI Automatic Image Analysis */}
          {step === 'verify' && (
            <div className="space-y-5">
              <div>
                <h3 className="text-lg font-bold text-white">Verify Your Guild Membership</h3>
                <p className="text-xs text-[#A1A1AA] mt-1">
                  Upload Your Free Fire MAX Profile Screenshot. Groq Vision AI will extract your
                  profile automatically. All detected fields are read-only and cannot be edited.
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

              {/* Upload Trigger */}
              <div className="space-y-2.5">
                <label className="w-full min-h-[56px] px-4 py-3 rounded-xl border border-dashed border-[#4A4A52] bg-[#141417] hover:border-[#DC143C] flex items-center justify-center gap-2.5 cursor-pointer text-xs font-semibold text-white transition-colors">
                  {analyzing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin text-[#DC143C]" />
                      <span>Analyzing Free Fire MAX screenshot with Groq AI...</span>
                    </>
                  ) : (
                    <>
                      <Camera className="w-4 h-4 text-[#DC143C]" />
                      <span>
                        {screenshotPreview
                          ? 'Upload Another Screenshot'
                          : 'Upload Your Free Fire MAX Profile Screenshot'}
                      </span>
                    </>
                  )}
                  <input
                    type="file"
                    accept="image/*"
                    disabled={analyzing || submitting || Boolean(activeApplication)}
                    onChange={handleScreenshotSelected}
                    className="hidden"
                  />
                </label>

                {screenshotPreview && !analyzing && (
                  <div className="flex items-center justify-between text-[11px] text-[#A1A1AA] px-1">
                    <span>Screenshot uploaded for AI verification</span>
                    <button
                      type="button"
                      onClick={resetExtraction}
                      className="text-[#DC143C] hover:underline cursor-pointer"
                    >
                      Clear Screenshot
                    </button>
                  </div>
                )}
              </div>

              {/* 4 READ-ONLY AI-Extracted Boxes */}
              {analysis && (
                <div className="space-y-3 rounded-xl bg-[#141417] border border-[#3A3A3A] p-4">
                  <div className="flex items-center justify-between text-[11px] text-[#A1A1AA] pb-2 border-b border-[#2A2A2E]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                      <Lock className="w-3.5 h-3.5 text-[#DC143C]" />
                      <span>AI-Extracted Profile Details (Read-Only)</span>
                    </span>
                    <span
                      className={
                        analysis.certain ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'
                      }
                    >
                      {analysis.certain ? 'High Confidence' : 'Needs Staff Review'}
                    </span>
                  </div>

                  {/* Box 1: Player Avatar */}
                  <div className="rounded-xl bg-[#1C1C1F] border border-[#2F2F35] p-3 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                        Player Avatar
                      </div>
                      <div className="text-xs text-zinc-400 mt-0.5">
                        {croppedAvatar ? 'Cropped automatically from screenshot' : 'Unable to detect'}
                      </div>
                    </div>
                    {croppedAvatar ? (
                      <img
                        src={croppedAvatar}
                        alt="Detected player avatar"
                        className="w-14 h-14 rounded-xl object-cover border border-[#3A3A3A] bg-black shrink-0"
                      />
                    ) : (
                      <div className="px-3 py-2 rounded-lg bg-[#27272A] text-xs font-mono text-zinc-400">
                        Unable to detect
                      </div>
                    )}
                  </div>

                  {/* Box 2: Player Name */}
                  <div className="rounded-xl bg-[#1C1C1F] border border-[#2F2F35] px-3.5 py-2.5 select-none">
                    <div className="text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                      Player Name
                    </div>
                    <div
                      aria-readonly="true"
                      className="mt-1 text-sm font-semibold text-white"
                    >
                      {analysis.ign ?? 'Unable to detect'}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Box 3: Player Level */}
                    <div className="rounded-xl bg-[#1C1C1F] border border-[#2F2F35] px-3.5 py-2.5 select-none">
                      <div className="text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                        Player Level
                      </div>
                      <div
                        aria-readonly="true"
                        className="mt-1 font-mono-tabular text-sm font-semibold text-white"
                      >
                        {analysis.level !== null ? analysis.level : 'Unable to detect'}
                      </div>
                    </div>

                    {/* Box 4: Player UID */}
                    <div className="rounded-xl bg-[#1C1C1F] border border-[#2F2F35] px-3.5 py-2.5 select-none">
                      <div className="text-[11px] uppercase tracking-wider text-[#A1A1AA]">
                        Player UID
                      </div>
                      <div
                        aria-readonly="true"
                        className="mt-1 font-mono-tabular text-sm font-semibold text-white"
                      >
                        {analysis.uid ?? 'Unable to detect'}
                      </div>
                    </div>
                  </div>

                  {!analysis.certain && (
                    <p className="text-[11px] text-amber-300/90 leading-relaxed pt-1">
                      Some details were unclear in the screenshot. If you continue, your submission
                      will be sent to the Guild Review Queue for manual approval, or you can upload a
                      clearer screenshot above.
                    </p>
                  )}
                </div>
              )}

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:justify-between gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep('ask')}
                  disabled={analyzing || submitting}
                  className="min-h-[44px] px-4 rounded-xl bg-[#27272A] border border-[#3A3A3A] text-xs font-semibold text-[#A1A1AA] hover:text-white cursor-pointer"
                >
                  Back
                </button>

                <button
                  type="button"
                  disabled={!analysis || analyzing || submitting || Boolean(activeApplication)}
                  onClick={() => void handleContinueRegistration()}
                  className="min-h-[44px] px-6 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-60 text-xs font-bold tracking-wider uppercase text-white cursor-pointer inline-flex items-center justify-center gap-2 transition-colors"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Processing...</span>
                    </>
                  ) : (
                    <>
                      <Upload className="w-4 h-4" />
                      <span>CONTINUE</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* STEP 3: Registration Complete */}
          {step === 'done' && doneOutcome && (
            <div className="space-y-4 text-center py-4">
              <div
                className={`w-12 h-12 mx-auto rounded-full flex items-center justify-center ${
                  doneOutcome.outcome === 'registered'
                    ? 'bg-emerald-500/20 text-emerald-400'
                    : 'bg-amber-500/20 text-amber-400'
                }`}
              >
                {doneOutcome.outcome === 'registered' ? (
                  <ShieldCheck className="w-6 h-6" />
                ) : (
                  <CheckCircle2 className="w-6 h-6" />
                )}
              </div>

              <h3 className="text-lg font-bold text-white">
                {doneOutcome.outcome === 'registered'
                  ? 'Membership Verified & Added!'
                  : 'Submitted for Guild Review'}
              </h3>

              <p className="text-sm text-[#A1A1AA] leading-relaxed">
                {doneOutcome.outcome === 'registered'
                  ? `Your verified Free Fire MAX profile (UID: ${doneOutcome.uid}) has been saved automatically to the PRIME FLICK Players roster.`
                  : doneOutcome.reason ||
                    'Your submission has been placed in the Pending Review queue.'}
              </p>

              <div className="flex flex-col sm:flex-row gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    closeModal();
                    setActivePage('player');
                  }}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-xs font-semibold text-white cursor-pointer"
                >
                  View Players Roster
                </button>
                <button
                  type="button"
                  onClick={closeModal}
                  className="flex-1 min-h-[44px] rounded-xl bg-[#27272A] border border-[#3A3A3A] hover:bg-[#323236] text-xs font-semibold text-white cursor-pointer"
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
