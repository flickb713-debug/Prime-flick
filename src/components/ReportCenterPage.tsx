import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FileWarning,
  ImagePlus,
  Loader2,
  LogIn,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { uploadPrivateEvidenceFile } from '../lib/reportChatService';
import {
  FEEDBACK_CATEGORIES,
  PLAYER_REQUIRED_REPORT_CATEGORIES,
  REPORT_CATEGORIES,
  type FeedbackCategory,
  type MediaAttachmentItem,
  type ReportCategory,
} from '../types/guild';

interface PendingLocalMedia {
  id: string;
  file: File;
  kind: 'image' | 'video';
  previewUrl: string;
}

export function ReportCenterPage() {
  const {
    user,
    signingIn,
    signInGoogle,
    verifiedMember,
    userProfile,
    setActivePage,
    siteConfig,
  } = useGuild();

  const accent = siteConfig.theme.accentColor || '#DC143C';
  const [mode, setMode] = useState<'report' | 'feedback'>('report');

  // Report state
  const [reportCategory, setReportCategory] = useState<ReportCategory>('Player Report');
  const [reportedPlayerName, setReportedPlayerName] = useState('');
  const [reportedPlayerUid, setReportedPlayerUid] = useState('');
  const [reportTitle, setReportTitle] = useState('');
  const [reportDescription, setReportDescription] = useState('');
  const [evidenceDetails, setEvidenceDetails] = useState('');
  const [reportAttachments, setReportAttachments] = useState<PendingLocalMedia[]>([]);

  // Feedback state
  const [feedbackCategory, setFeedbackCategory] = useState<FeedbackCategory>('Website Improvement');
  const [feedbackTitle, setFeedbackTitle] = useState('');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [feedbackMedia, setFeedbackMedia] = useState<PendingLocalMedia | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [uploadStatusText, setUploadStatusText] = useState<string | null>(null);
  const [uploadProgressPct, setUploadProgressPct] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedConfirmation, setSubmittedConfirmation] = useState<{
    kind: 'report' | 'feedback';
    id: string;
    title: string;
  } | null>(null);

  const reportPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const reportVideoInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackVideoInputRef = useRef<HTMLInputElement | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  const handleCancelUpload = () => {
    if (uploadAbortRef.current) {
      uploadAbortRef.current.abort();
      uploadAbortRef.current = null;
    }
  };

  const isPlayerRequired = useMemo(
    () => PLAYER_REQUIRED_REPORT_CATEGORIES.has(reportCategory),
    [reportCategory]
  );

  const currentDisplayName =
    verifiedMember?.ign ||
    userProfile?.freeFireProfile?.ign ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Member';

  const handleSelectReportFiles = (files: FileList | null, kind: 'image' | 'video') => {
    if (!files || files.length === 0) return;
    setErrorMsg(null);

    const nextItems: PendingLocalMedia[] = [];
    for (const file of Array.from(files)) {
      if (kind === 'image') {
        if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type.toLowerCase())) {
          setErrorMsg('Photos must be JPG, PNG, or WEBP.');
          continue;
        }
        if (file.size > 4 * 1024 * 1024) {
          setErrorMsg(`Photo "${file.name}" exceeds the 4 MB limit.`);
          continue;
        }
        const currentImages =
          reportAttachments.filter((a) => a.kind === 'image').length + nextItems.length;
        if (currentImages >= 3) {
          setErrorMsg('You can attach up to 3 photos per report.');
          break;
        }
      } else {
        if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type.toLowerCase())) {
          setErrorMsg('Videos must be MP4, WEBM, or MOV.');
          continue;
        }
        if (file.size > 15 * 1024 * 1024) {
          setErrorMsg(`Video "${file.name}" exceeds the 15 MB limit.`);
          continue;
        }
        const currentVideos =
          reportAttachments.filter((a) => a.kind === 'video').length +
          nextItems.filter((n) => n.kind === 'video').length;
        if (currentVideos >= 1) {
          setErrorMsg('You can attach up to 1 video clip per report.');
          break;
        }
      }

      nextItems.push({
        id: `att_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file,
        kind,
        previewUrl: URL.createObjectURL(file),
      });
    }

    if (nextItems.length > 0) {
      setReportAttachments((prev) => [...prev, ...nextItems].slice(0, 4));
    }
  };

  const removeReportAttachment = (id: string) => {
    setReportAttachments((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.id !== id);
    });
  };

  const handleSelectFeedbackMedia = (files: FileList | null, kind: 'image' | 'video') => {
    const file = files?.[0];
    if (!file) return;
    setErrorMsg(null);
    if (kind === 'image') {
      if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type.toLowerCase())) {
        setErrorMsg('Feedback photo must be JPG, PNG, or WEBP.');
        return;
      }
      if (file.size > 4 * 1024 * 1024) {
        setErrorMsg('Feedback photo must be under 4 MB.');
        return;
      }
    } else {
      if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type.toLowerCase())) {
        setErrorMsg('Feedback video must be MP4, WEBM, or MOV.');
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        setErrorMsg('Feedback video must be under 15 MB.');
        return;
      }
    }
    if (feedbackMedia) URL.revokeObjectURL(feedbackMedia.previewUrl);
    setFeedbackMedia({
      id: `fb_media_${Date.now()}`,
      file,
      kind,
      previewUrl: URL.createObjectURL(file),
    });
  };

  const clearFeedbackMedia = () => {
    if (feedbackMedia) URL.revokeObjectURL(feedbackMedia.previewUrl);
    setFeedbackMedia(null);
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      setErrorMsg('Sign in with your verified Google account to submit a report.');
      return;
    }
    setErrorMsg(null);
    setSubmittedConfirmation(null);

    if (isPlayerRequired) {
      if (!reportedPlayerName.trim() || !reportedPlayerUid.trim()) {
        setErrorMsg('Reported Player Name and Reported Player UID are required for this category.');
        return;
      }
    }
    if (reportTitle.trim().length < 3) {
      setErrorMsg('Please enter a clear report title (at least 3 characters).');
      return;
    }
    if (reportDescription.trim().length < 10) {
      setErrorMsg('Please provide a detailed description (at least 10 characters).');
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setSubmitting(true);
    setUploadProgressPct(reportAttachments.length > 0 ? 0 : null);
    const reportId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    try {
      const uploadedAttachments: MediaAttachmentItem[] = [];
      for (let i = 0; i < reportAttachments.length; i += 1) {
        const item = reportAttachments[i];
        setUploadStatusText(
          `Validating & uploading ${item.kind} ${i + 1} of ${reportAttachments.length}...`
        );
        const uploaded = await uploadPrivateEvidenceFile({
          file: item.file,
          folderId: reportId,
          folder: 'report-evidence',
          allowVideo: true,
          signal: controller.signal,
          onProgress: (pct) => {
            setUploadProgressPct(pct);
            setUploadStatusText(
              `Uploading ${item.kind} ${i + 1}/${reportAttachments.length} (${pct}%)...`
            );
          },
        });
        uploadedAttachments.push(uploaded);
      }

      setUploadProgressPct(null);
      setUploadStatusText('Saving private report record...');
      const { submitWebsiteReport } = await import('../lib/reportChatService');
      await submitWebsiteReport({
        reportId,
        category: reportCategory,
        isPlayerRelated: isPlayerRequired || Boolean(reportedPlayerUid.trim()),
        reportedPlayerName: reportedPlayerName.trim() || null,
        reportedPlayerUid: reportedPlayerUid.trim() || null,
        title: reportTitle.trim(),
        description: reportDescription.trim(),
        evidenceDetails: evidenceDetails.trim() || null,
        attachments: uploadedAttachments,
        reporterName: currentDisplayName,
        reporterPlayerUid: verifiedMember?.uid || userProfile?.freeFireProfile?.uid || null,
      });

      reportAttachments.forEach((a) => URL.revokeObjectURL(a.previewUrl));
      setReportAttachments([]);
      setReportedPlayerName('');
      setReportedPlayerUid('');
      setReportTitle('');
      setReportDescription('');
      setEvidenceDetails('');
      setSubmittedConfirmation({
        kind: 'report',
        id: reportId,
        title: reportTitle.trim(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit report.');
    } finally {
      uploadAbortRef.current = null;
      setSubmitting(false);
      setUploadStatusText(null);
      setUploadProgressPct(null);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      setErrorMsg('Sign in with your verified Google account to submit feedback.');
      return;
    }
    setErrorMsg(null);
    setSubmittedConfirmation(null);

    if (feedbackTitle.trim().length < 3) {
      setErrorMsg('Please enter a feedback title (at least 3 characters).');
      return;
    }
    if (feedbackMessage.trim().length < 5) {
      setErrorMsg('Please enter your suggestion or message (at least 5 characters).');
      return;
    }

    const controller = new AbortController();
    uploadAbortRef.current = controller;
    setSubmitting(true);
    setUploadProgressPct(feedbackMedia ? 0 : null);
    const feedbackId = `fdb_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    try {
      let attachmentUrl: string | null = null;
      let attachmentType: 'image' | 'video' | null = null;
      let attachmentName: string | null = null;

      if (feedbackMedia) {
        setUploadStatusText(`Validating & uploading ${feedbackMedia.kind}...`);
        const uploaded = await uploadPrivateEvidenceFile({
          file: feedbackMedia.file,
          folderId: feedbackId,
          folder: 'feedback-media',
          allowVideo: true,
          signal: controller.signal,
          onProgress: (pct) => {
            setUploadProgressPct(pct);
            setUploadStatusText(`Uploading ${feedbackMedia.kind} (${pct}%)...`);
          },
        });
        attachmentUrl = uploaded.url;
        attachmentType = uploaded.type;
        attachmentName = uploaded.name;
      }

      setUploadProgressPct(null);
      setUploadStatusText('Saving feedback...');
      const { submitWebsiteFeedback } = await import('../lib/reportChatService');
      await submitWebsiteFeedback({
        feedbackId,
        category: feedbackCategory,
        title: feedbackTitle.trim(),
        message: feedbackMessage.trim(),
        attachmentUrl,
        attachmentType,
        attachmentName,
        userName: currentDisplayName,
      });

      clearFeedbackMedia();
      setFeedbackTitle('');
      setFeedbackMessage('');
      setSubmittedConfirmation({
        kind: 'feedback',
        id: feedbackId,
        title: feedbackTitle.trim(),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit feedback.');
    } finally {
      uploadAbortRef.current = null;
      setSubmitting(false);
      setUploadStatusText(null);
      setUploadProgressPct(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-950 dark:text-white">
            Report &amp; Feedback Center
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
            Report cheating, misconduct, or bugs with private evidence, or send ideas directly to guild leadership.
          </p>
        </div>
        {user && (
          <button
            type="button"
            onClick={() => setActivePage('my_reports')}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-900 dark:text-white hover:border-[#DC143C] inline-flex items-center justify-center gap-2 shrink-0 transition-colors cursor-pointer whitespace-nowrap shadow-sm"
          >
            <ClipboardList className="w-4 h-4" style={{ color: accent }} />
            <span>My Reports &amp; History</span>
          </button>
        )}
      </div>

      {/* Mode Selection Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => {
            setMode('report');
            setErrorMsg(null);
            setSubmittedConfirmation(null);
          }}
          className={`text-left rounded-2xl p-5 sm:p-6 border-2 transition-all cursor-pointer ${
            mode === 'report'
              ? 'bg-white dark:bg-[#14141C] border-[#DC143C] shadow-lg shadow-[#DC143C]/10'
              : 'bg-white/70 dark:bg-[#121218] border-zinc-200 dark:border-white/[0.08] hover:border-zinc-300 dark:hover:border-white/[0.16]'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular font-bold uppercase tracking-wider"
                style={{ color: accent }}
              >
                <ShieldAlert className="w-4 h-4" />
                <span>Private Evidence Report</span>
              </span>
              <h2 className="font-display text-xl font-bold text-zinc-950 dark:text-white tracking-tight">
                REPORT ISSUE OR PLAYER
              </h2>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Report cheating, hacking, abusive behaviour, guild staff complaints, website bugs, or security issues.
              </p>
            </div>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                mode === 'report'
                  ? 'bg-[#DC143C] text-white'
                  : 'bg-slate-100 dark:bg-white/[0.06] text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <FileWarning className="w-5 h-5" />
            </div>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setMode('feedback');
            setErrorMsg(null);
            setSubmittedConfirmation(null);
          }}
          className={`text-left rounded-2xl p-5 sm:p-6 border-2 transition-all cursor-pointer ${
            mode === 'feedback'
              ? 'bg-white dark:bg-[#14141C] border-[#DC143C] shadow-lg shadow-[#DC143C]/10'
              : 'bg-white/70 dark:bg-[#121218] border-zinc-200 dark:border-white/[0.08] hover:border-zinc-300 dark:hover:border-white/[0.16]'
          }`}
        >
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1.5">
              <span
                className="inline-flex items-center gap-1.5 text-[11px] font-mono-tabular font-bold uppercase tracking-wider"
                style={{ color: accent }}
              >
                <MessageSquarePlus className="w-4 h-4" />
                <span>Direct Guild Suggestion</span>
              </span>
              <h2 className="font-display text-xl font-bold text-zinc-950 dark:text-white tracking-tight">
                SHARE FEEDBACK
              </h2>
              <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                Propose feature ideas, UI/design improvements, tournament formats, or chat enhancements directly to the Owner.
              </p>
            </div>
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                mode === 'feedback'
                  ? 'bg-[#DC143C] text-white'
                  : 'bg-slate-100 dark:bg-white/[0.06] text-zinc-500 dark:text-zinc-400'
              }`}
            >
              <MessageSquarePlus className="w-5 h-5" />
            </div>
          </div>
        </button>
      </div>

      {/* Confirmation Banner */}
      {submittedConfirmation && (
        <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/35 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-500 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <div className="text-sm font-bold text-zinc-950 dark:text-white">
                {submittedConfirmation.kind === 'report'
                  ? 'Report submitted securely!'
                  : 'Thank you — Feedback submitted!'}
              </div>
              <p className="text-xs text-zinc-600 dark:text-zinc-300">
                Reference ID:{' '}
                <span className="font-mono-tabular font-semibold">{submittedConfirmation.id}</span>.
                Evidence is stored privately and visible only to you and authorized guild leadership.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setActivePage('my_reports')}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer whitespace-nowrap"
          >
            <span>Open My Reports</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Auth Gate Notice or Active Form */}
      {!user ? (
        <div className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200 dark:border-white/[0.08] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
          <div className="space-y-1.5">
            <h3 className="font-display text-base font-bold text-zinc-950 dark:text-white">
              Sign in with Google to submit privately
            </h3>
            <p className="text-sm text-zinc-600 dark:text-zinc-400">
              Google authentication protects evidence privacy, prevents spam, and lets you track replies in My Reports.
            </p>
          </div>
          <button
            type="button"
            disabled={signingIn}
            onClick={signInGoogle}
            style={{ backgroundColor: accent }}
            className="min-h-[44px] px-5 py-2.5 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          >
            {signingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
            <span>{signingIn ? 'Signing in...' : 'Google Sign-In'}</span>
          </button>
        </div>
      ) : mode === 'report' ? (
        <form
          onSubmit={handleSubmitReport}
          className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 sm:p-7 space-y-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-zinc-200/80 dark:border-white/[0.08]">
            <div>
              <h3 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                Submit Official Report
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                All evidence files are verified by the backend and kept private to moderation staff.
              </p>
            </div>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Submitting as <strong className="text-zinc-900 dark:text-white">{currentDisplayName}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="md:col-span-2">
              <label
                htmlFor="report-category"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5"
              >
                Select Report Category *
              </label>
              <select
                id="report-category"
                value={reportCategory}
                onChange={(e) => setReportCategory(e.target.value as ReportCategory)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#DC143C]"
              >
                {REPORT_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="reported-player-name"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5"
              >
                Reported Player Name {isPlayerRequired ? '*' : '(Optional)'}
              </label>
              <input
                id="reported-player-name"
                type="text"
                maxLength={64}
                required={isPlayerRequired}
                value={reportedPlayerName}
                onChange={(e) => setReportedPlayerName(e.target.value)}
                placeholder={isPlayerRequired ? 'Enter in-game nickname' : 'Optional if applicable'}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#DC143C]"
              />
            </div>

            <div>
              <label
                htmlFor="reported-player-uid"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5"
              >
                Reported Player UID {isPlayerRequired ? '*' : '(Optional)'}
              </label>
              <input
                id="reported-player-uid"
                type="text"
                maxLength={32}
                required={isPlayerRequired}
                value={reportedPlayerUid}
                onChange={(e) => setReportedPlayerUid(e.target.value)}
                placeholder={isPlayerRequired ? 'Enter Free Fire UID' : 'Optional UID'}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1] text-sm font-mono-tabular text-zinc-950 dark:text-white focus:outline-none focus:border-[#DC143C]"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="report-title"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5"
              >
                Report Title *
              </label>
              <input
                id="report-title"
                type="text"
                maxLength={150}
                required
                value={reportTitle}
                onChange={(e) => setReportTitle(e.target.value)}
                placeholder="Brief summary of the issue"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#DC143C]"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="report-description"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5"
              >
                Detailed Description *
              </label>
              <textarea
                id="report-description"
                rows={4}
                maxLength={3000}
                required
                value={reportDescription}
                onChange={(e) => setReportDescription(e.target.value)}
                placeholder="Describe what happened, when it happened, and any relevant context..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#DC143C]"
              />
            </div>

            <div className="md:col-span-2">
              <label
                htmlFor="report-evidence-notes"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5"
              >
                Optional Evidence Details
              </label>
              <input
                id="report-evidence-notes"
                type="text"
                maxLength={1000}
                value={evidenceDetails}
                onChange={(e) => setEvidenceDetails(e.target.value)}
                placeholder="Timestamps, match mode, or extra notes about your evidence"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#DC143C]"
              />
            </div>
          </div>

          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center gap-3">
              <input
                ref={reportPhotoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="hidden"
                onChange={(e) => {
                  handleSelectReportFiles(e.target.files, 'image');
                  e.target.value = '';
                }}
              />
              <input
                ref={reportVideoInputRef}
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                className="hidden"
                onChange={(e) => {
                  handleSelectReportFiles(e.target.files, 'video');
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={submitting}
                onClick={() => reportPhotoInputRef.current?.click()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C] text-xs font-semibold text-zinc-800 dark:text-zinc-100 inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <ImagePlus className="w-4 h-4" style={{ color: accent }} />
                <span>Attach Photo (max 4MB)</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => reportVideoInputRef.current?.click()}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C] text-xs font-semibold text-zinc-800 dark:text-zinc-100 inline-flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Video className="w-4 h-4" style={{ color: accent }} />
                <span>Attach Video (max 15MB)</span>
              </button>
            </div>

            {reportAttachments.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {reportAttachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative rounded-xl overflow-hidden bg-black border border-zinc-200 dark:border-white/[0.1]"
                  >
                    {att.kind === 'image' ? (
                      <img
                        src={att.previewUrl}
                        alt={att.file.name}
                        className="w-full h-36 object-cover"
                      />
                    ) : (
                      <video
                        src={att.previewUrl}
                        controls
                        className="w-full h-36 object-cover bg-black"
                      />
                    )}
                    <div className="px-2.5 py-2 flex items-center justify-between gap-2 bg-zinc-900/95 text-white">
                      <span className="text-[11px] truncate">{att.file.name}</span>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => removeReportAttachment(att.id)}
                        aria-label={`Remove ${att.file.name}`}
                        className="min-w-[32px] min-h-[32px] rounded-lg bg-red-600/20 hover:bg-red-600/40 text-red-300 flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-4 py-3 text-xs text-red-600 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {uploadProgressPct !== null && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400">
                <span>{uploadStatusText || 'Uploading evidence...'}</span>
                <div className="flex items-center gap-3">
                  <span>{uploadProgressPct}%</span>
                  {submitting && (
                    <button
                      type="button"
                      onClick={handleCancelUpload}
                      className="text-red-500 dark:text-red-400 hover:underline font-semibold cursor-pointer"
                    >
                      Cancel Upload
                    </button>
                  )}
                </div>
              </div>
              <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-white/[0.1] overflow-hidden">
                <div
                  className="h-full bg-[#DC143C] transition-all duration-150"
                  style={{ width: `${Math.min(100, Math.max(4, uploadProgressPct))}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-200/80 dark:border-white/[0.07]">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {uploadStatusText || 'Private evidence URLs are never listed publicly.'}
            </span>
            <div className="flex items-center gap-2">
              {submitting && uploadProgressPct !== null && (
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.08] border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                style={{ backgroundColor: accent }}
                className="min-h-[44px] px-6 py-2.5 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 hover:opacity-95 whitespace-nowrap"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{submitting ? 'Submitting Report...' : 'Send Report'}</span>
              </button>
            </div>
          </div>
        </form>
      ) : (
        <form
          onSubmit={handleSubmitFeedback}
          className="rounded-2xl bg-white dark:bg-[#121218] border border-zinc-200/90 dark:border-white/[0.08] p-5 sm:p-7 space-y-5 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-zinc-200/80 dark:border-white/[0.08]">
            <div>
              <h3 className="font-display text-base font-bold text-zinc-950 dark:text-white">
                Share Guild &amp; Website Feedback
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Help shape future PRIME FLICK updates, tournaments, and UI polish.
              </p>
            </div>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              Submitting as <strong className="text-zinc-900 dark:text-white">{currentDisplayName}</strong>
            </span>
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="feedback-category"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5"
              >
                Feedback Category *
              </label>
              <select
                id="feedback-category"
                value={feedbackCategory}
                onChange={(e) => setFeedbackCategory(e.target.value as FeedbackCategory)}
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#DC143C]"
              >
                {FEEDBACK_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="feedback-title"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5"
              >
                Feedback Title *
              </label>
              <input
                id="feedback-title"
                type="text"
                maxLength={150}
                required
                value={feedbackTitle}
                onChange={(e) => setFeedbackTitle(e.target.value)}
                placeholder="Short title for your suggestion"
                className="w-full min-h-[44px] px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#DC143C]"
              />
            </div>

            <div>
              <label
                htmlFor="feedback-message"
                className="block text-xs font-semibold text-zinc-700 dark:text-zinc-200 mb-1.5"
              >
                Your Message / Suggestion *
              </label>
              <textarea
                id="feedback-message"
                rows={4}
                maxLength={3000}
                required
                value={feedbackMessage}
                onChange={(e) => setFeedbackMessage(e.target.value)}
                placeholder="Share your idea, UI suggestion, or experience feedback..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-[#0B0B10] border border-zinc-200 dark:border-white/[0.1] text-sm text-zinc-950 dark:text-white focus:outline-none focus:border-[#DC143C]"
              />
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <input
                  ref={feedbackPhotoInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    handleSelectFeedbackMedia(e.target.files, 'image');
                    e.target.value = '';
                  }}
                />
                <input
                  ref={feedbackVideoInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime"
                  className="hidden"
                  onChange={(e) => {
                    handleSelectFeedbackMedia(e.target.files, 'video');
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => feedbackPhotoInputRef.current?.click()}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C] text-xs font-semibold text-zinc-800 dark:text-zinc-100 inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <ImagePlus className="w-4 h-4" style={{ color: accent }} />
                  <span>Attach Photo (max 4MB)</span>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => feedbackVideoInputRef.current?.click()}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-white/[0.05] border border-zinc-200 dark:border-white/[0.1] hover:border-[#DC143C] text-xs font-semibold text-zinc-800 dark:text-zinc-100 inline-flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Video className="w-4 h-4" style={{ color: accent }} />
                  <span>Attach Video (max 15MB)</span>
                </button>
              </div>

              {feedbackMedia && (
                <div className="max-w-xs relative rounded-xl overflow-hidden border border-zinc-200 dark:border-white/[0.1] bg-black">
                  {feedbackMedia.kind === 'image' ? (
                    <img
                      src={feedbackMedia.previewUrl}
                      alt={feedbackMedia.file.name}
                      className="w-full h-36 object-cover"
                    />
                  ) : (
                    <video
                      src={feedbackMedia.previewUrl}
                      controls
                      className="w-full h-36 object-cover bg-black"
                    />
                  )}
                  <div className="px-2.5 py-1.5 bg-zinc-900/95 text-[11px] text-white truncate">
                    {feedbackMedia.file.name}
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={clearFeedbackMedia}
                    aria-label="Remove feedback attachment"
                    className="absolute top-2 right-2 min-w-[32px] min-h-[32px] rounded-lg bg-black/75 text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {errorMsg && (
            <div className="rounded-xl bg-red-500/10 border border-red-500/35 px-4 py-3 text-xs text-red-600 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {uploadProgressPct !== null && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-zinc-500 dark:text-zinc-400">
                <span>{uploadStatusText || 'Uploading attachment...'}</span>
                <div className="flex items-center gap-3">
                  <span>{uploadProgressPct}%</span>
                  {submitting && (
                    <button
                      type="button"
                      onClick={handleCancelUpload}
                      className="text-red-500 dark:text-red-400 hover:underline font-semibold cursor-pointer"
                    >
                      Cancel Upload
                    </button>
                  )}
                </div>
              </div>
              <div className="w-full h-1.5 rounded-full bg-zinc-200 dark:bg-white/[0.1] overflow-hidden">
                <div
                  className="h-full bg-[#DC143C] transition-all duration-150"
                  style={{ width: `${Math.min(100, Math.max(4, uploadProgressPct))}%` }}
                />
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-200/80 dark:border-white/[0.07]">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {uploadStatusText || 'Feedback is reviewed directly by PRIME FLICK leadership.'}
            </span>
            <div className="flex items-center gap-2">
              {submitting && uploadProgressPct !== null && (
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-white/[0.08] border border-zinc-200 dark:border-white/[0.1] text-xs font-semibold text-zinc-800 dark:text-zinc-200 cursor-pointer"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                disabled={submitting}
                style={{ backgroundColor: accent }}
                className="min-h-[44px] px-6 py-2.5 rounded-xl text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 hover:opacity-95 whitespace-nowrap"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>{submitting ? 'Submitting...' : 'Submit Feedback'}</span>
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
