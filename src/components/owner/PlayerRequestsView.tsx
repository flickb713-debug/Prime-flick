import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  FileSearch,
  History,
  ImagePlus,
  Loader2,
  Save,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import {
  approveGuildMemberRequest,
  cancelGuildMemberRequest,
  markApplicationSeen,
  rejectGuildMemberRequest,
  saveApplicationChanges,
  uploadImageAsset,
} from '../../lib/guildService';
import { formatFirestoreErrorMessage } from '../../lib/firestoreUtils';
import type { ApplicationStatus, GuildMemberRequest, GuildRole } from '../../types/guild';
import { ChangeReviewConfirmModal, type DiffFieldItem } from './ChangeReviewConfirmModal';

const ROLES: GuildRole[] = ['Leader', 'Acting Leader', 'Officer', 'Elder', 'Member'];

async function compressStaffImage(file: File, maxSide: number): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read selected image.'));
    reader.readAsDataURL(file);
  });
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Unsupported image format.'));
    el.src = rawUrl;
  });
  const w0 = img.naturalWidth || img.width || 1;
  const h0 = img.naturalHeight || img.height || 1;
  const scale = Math.min(1, maxSide / Math.max(w0, h0));
  const w = Math.max(1, Math.round(w0 * scale));
  const h = Math.max(1, Math.round(h0 * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return rawUrl;
  ctx.drawImage(img, 0, 0, w, h);
  for (const q of [0.84, 0.72, 0.55]) {
    const out = canvas.toDataURL('image/jpeg', q);
    if (out.length <= 320000) return out;
  }
  return canvas.toDataURL('image/jpeg', 0.42);
}

type QueueTab = 'active' | 'pending' | 'under_review' | 'approved' | 'rejected' | 'cancelled' | 'all';

function formatRequestDate(ts: unknown): string {
  if (!ts) return 'Just now';
  try {
    const maybeObj = ts as { toDate?: () => Date; seconds?: number };
    const date =
      typeof maybeObj.toDate === 'function'
        ? maybeObj.toDate()
        : typeof maybeObj.seconds === 'number'
          ? new Date(maybeObj.seconds * 1000)
          : new Date(String(ts));
    if (Number.isNaN(date.getTime())) return 'Recent';
    return date.toLocaleString('en-US', {
      timeZone: 'Asia/Karachi',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Recent';
  }
}

function statusBadgeStyle(status: ApplicationStatus): string {
  if (status === 'approved') return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/35';
  if (status === 'rejected') return 'bg-red-500/20 text-red-300 border-red-500/35';
  if (status === 'cancelled') return 'bg-zinc-600/30 text-zinc-300 border-zinc-500/40';
  if (status === 'under_review') return 'bg-sky-500/20 text-sky-300 border-sky-500/35';
  return 'bg-amber-500/20 text-amber-300 border-amber-500/35';
}

function statusDisplayLabel(status: ApplicationStatus): string {
  if (status === 'under_review') return 'Under Review';
  if (status === 'approved') return 'Accepted';
  if (status === 'rejected') return 'Rejected';
  if (status === 'cancelled') return 'Cancelled';
  return 'Pending';
}

interface RequestFormState {
  uid: string;
  ign: string;
  level: string;
  role: GuildRole;
  notes: string;
  avatarUrl: string;
  bannerUrl: string;
  queueStatus: 'pending' | 'under_review';
}

interface PlayerRequestsViewProps {
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

export function PlayerRequestsView({ onFeedback }: PlayerRequestsViewProps) {
  const { guildMemberRequests, members, isOwner, permissions } = useGuild();
  const [tab, setTab] = useState<QueueTab>('active');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [uploadingKey, setUploadingKey] = useState<string | null>(null);
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});
  const [previewScreenshotUrl, setPreviewScreenshotUrl] = useState<string | null>(null);

  const [edits, setEdits] = useState<Record<string, RequestFormState>>({});

  const [pendingAction, setPendingAction] = useState<{
    type: 'accept' | 'reject' | 'cancel';
    req: GuildMemberRequest;
  } | null>(null);

  const canDecide = isOwner || permissions.decideApplications;
  const canReview = isOwner || permissions.reviewApplications;

  const existingMemberUids = useMemo(() => new Set(members.map((m) => m.uid.trim())), [members]);

  const counts = useMemo(() => {
    let pending = 0;
    let underReview = 0;
    let approved = 0;
    let rejected = 0;
    let cancelled = 0;
    for (const r of guildMemberRequests) {
      if (r.status === 'pending') pending += 1;
      else if (r.status === 'under_review') underReview += 1;
      else if (r.status === 'approved') approved += 1;
      else if (r.status === 'rejected') rejected += 1;
      else if (r.status === 'cancelled') cancelled += 1;
    }
    return {
      active: pending + underReview,
      pending,
      underReview,
      approved,
      rejected,
      cancelled,
      all: guildMemberRequests.length,
    };
  }, [guildMemberRequests]);

  const shownList = useMemo(() => {
    return guildMemberRequests.filter((r) => {
      if (tab === 'active') return r.status === 'pending' || r.status === 'under_review';
      if (tab === 'all') return true;
      return r.status === tab;
    });
  }, [guildMemberRequests, tab]);

  const getForm = (req: GuildMemberRequest): RequestFormState =>
    edits[req.id] || {
      uid: req.uid === 'UNABLE_TO_DETECT' ? '' : req.uid,
      ign:
        req.ign === 'Unable to detect' || req.ign === 'Pending Verification' ? '' : req.ign,
      level: req.level !== null ? String(req.level) : '',
      role: req.targetRole || 'Member',
      notes: req.notes || '',
      avatarUrl: req.avatarUrl || '',
      bannerUrl: req.bannerUrl || '',
      queueStatus: req.status === 'under_review' ? 'under_review' : 'pending',
    };

  const updateField = <K extends keyof RequestFormState>(
    req: GuildMemberRequest,
    field: K,
    value: RequestFormState[K]
  ) => {
    const base = getForm(req);
    setEdits((prev) => ({
      ...prev,
      [req.id]: {
        ...base,
        [field]: value,
      },
    }));
  };

  const clearEdit = (reqId: string) => {
    setEdits((prev) => {
      const next = { ...prev };
      delete next[reqId];
      return next;
    });
  };

  const handleMarkSeen = async (req: GuildMemberRequest) => {
    setBusyId(req.id);
    onFeedback(null);
    try {
      await markApplicationSeen(req.id);
      onFeedback({
        type: 'ok',
        text: `Marked application for ${req.ign || req.id} as Seen.`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: formatFirestoreErrorMessage(err, 'Unable to mark application as seen.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleUploadReqMedia = async (
    req: GuildMemberRequest,
    field: 'avatarUrl' | 'bannerUrl',
    file: File
  ) => {
    const key = `${req.id}:${field}`;
    setUploadingKey(key);
    onFeedback(null);
    try {
      const dataUrl = await compressStaffImage(file, field === 'avatarUrl' ? 420 : 1200);
      const url = await uploadImageAsset(
        dataUrl,
        field === 'avatarUrl' ? 'avatars' : 'banners',
        req.uid || req.id,
        { requireStorage: true }
      );
      if (!url) throw new Error('Unable to prepare uploaded image.');
      updateField(req, field, url);
    } catch (err) {
      onFeedback({
        type: 'err',
        text: formatFirestoreErrorMessage(err, 'Failed to attach image.'),
      });
    } finally {
      setUploadingKey(null);
    }
  };

  const parseValidatedLevel = (rawLevel: string): number | null => {
    const trimmed = rawLevel.trim();
    if (!trimmed) return null;
    if (!/^\d+$/.test(trimmed)) {
      throw new Error('Level must be a valid whole number between 1 and 200.');
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 200) {
      throw new Error('Level must be between 1 and 200.');
    }
    return parsed;
  };

  const handleSaveChanges = async (
    req: GuildMemberRequest,
    forcedStatus?: 'pending' | 'under_review'
  ) => {
    const form = getForm(req);
    setBusyId(req.id);
    onFeedback(null);
    try {
      const parsedLevel = parseValidatedLevel(form.level);
      const targetStatus = forcedStatus || form.queueStatus;
      await saveApplicationChanges({
        requestId: req.id,
        uid: form.uid.trim(),
        ign: form.ign.trim(),
        level: parsedLevel,
        targetRole: form.role,
        notes: form.notes.trim() || null,
        avatarUrl: form.avatarUrl.trim() || null,
        bannerUrl: form.bannerUrl.trim() || null,
        status: targetStatus,
      });
      clearEdit(req.id);
      onFeedback({
        type: 'ok',
        text:
          forcedStatus === 'under_review'
            ? `Moved ${form.ign.trim() || req.ign} to Under Review and saved.`
            : `Saved changes for ${form.ign.trim() || req.ign} (${statusDisplayLabel(targetStatus)}).`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: formatFirestoreErrorMessage(err, 'Failed to save application changes.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const confirmAction = async () => {
    if (!pendingAction) return;
    const req = pendingAction.req;
    const form = getForm(req);
    setBusyId(req.id);
    onFeedback(null);
    try {
      if (pendingAction.type === 'accept') {
        const parsedLevel = parseValidatedLevel(form.level);
        await approveGuildMemberRequest(req.id, {
          uid: form.uid.trim(),
          ign: form.ign.trim(),
          level: parsedLevel,
          role: form.role,
          notes: form.notes.trim() || null,
          avatarUrl: form.avatarUrl.trim() || null,
          bannerUrl: form.bannerUrl.trim() || null,
        });
        clearEdit(req.id);
        onFeedback({
          type: 'ok',
          text: `Accepted ${form.ign.trim()} (UID: ${form.uid.trim()}) into the Players roster.`,
        });
      } else if (pendingAction.type === 'reject') {
        await rejectGuildMemberRequest(req.id, form.notes.trim() || null);
        clearEdit(req.id);
        onFeedback({
          type: 'ok',
          text: `Rejected application for ${req.ign}.`,
        });
      } else {
        await cancelGuildMemberRequest(req.id, form.notes.trim() || null);
        clearEdit(req.id);
        onFeedback({
          type: 'ok',
          text: `Cancelled application for ${req.ign}.`,
        });
      }
      setPendingAction(null);
    } catch (err) {
      onFeedback({
        type: 'err',
        text: formatFirestoreErrorMessage(err, 'Unable to process application action.'),
      });
    } finally {
      setBusyId(null);
    }
  };

  const confirmChanges: DiffFieldItem[] = useMemo(() => {
    if (!pendingAction) return [];
    const req = pendingAction.req;
    const form = getForm(req);
    if (pendingAction.type === 'accept') {
      return [
        {
          label: 'Applicant Player Name (IGN)',
          before: req.ign,
          after: form.ign.trim() || req.ign,
        },
        {
          label: 'Applicant UID',
          before: req.uid,
          after: form.uid.trim() || req.uid,
        },
        {
          label: 'Assigned Role & Level',
          before: statusDisplayLabel(req.status),
          after: `${form.role} · Level ${form.level || 'N/A'} (Accepted & Added to Players)`,
        },
      ];
    }
    if (pendingAction.type === 'cancel') {
      return [
        {
          label: 'Application Status',
          before: statusDisplayLabel(req.status),
          after: `Cancelled (${req.ign} · UID ${req.uid})`,
        },
      ];
    }
    return [
      {
        label: 'Application Status',
        before: statusDisplayLabel(req.status),
        after: `Rejected (${req.ign} · UID ${req.uid})`,
      },
    ];
  }, [pendingAction, edits]);

  const tabItems: Array<{ id: QueueTab; label: string; count: number }> = [
    { id: 'active', label: 'Active Queue', count: counts.active },
    { id: 'pending', label: 'Pending', count: counts.pending },
    { id: 'under_review', label: 'Under Review', count: counts.underReview },
    { id: 'approved', label: 'Accepted', count: counts.approved },
    { id: 'rejected', label: 'Rejected', count: counts.rejected },
    { id: 'cancelled', label: 'Cancelled', count: counts.cancelled },
    { id: 'all', label: 'All', count: counts.all },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">Applications Queue &amp; Status Review</h3>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Active Queue includes both Pending and Under Review applications. Save edits, mark seen,
            or Accept / Reject / Cancel with persistent audit history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#171717] border border-[#3A3A3A]">
          {tabItems.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                tab === t.id ? 'bg-[#DC143C] text-white' : 'text-[#A1A1AA] hover:text-white'
              }`}
            >
              {t.label} ({t.count})
            </button>
          ))}
        </div>
      </div>

      {shownList.length === 0 ? (
        <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-10 text-center space-y-2">
          <div className="w-11 h-11 mx-auto rounded-xl bg-[#212121] border border-[#3A3A3A] flex items-center justify-center text-[#DC143C]">
            <UserCheck className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-white">
            No Applications in {tabItems.find((t) => t.id === tab)?.label}
          </p>
          <p className="text-xs text-[#A1A1AA]">
            Pending and Under Review applications appear here automatically when submitted.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {shownList.map((req) => {
            const form = getForm(req);
            const isQueueActive = req.status === 'pending' || req.status === 'under_review';
            const canEditForm = canReview && (isQueueActive || isOwner);
            const submittedAt = formatRequestDate(req.createdAt);
            const isBusy = busyId === req.id;
            const dirty = Boolean(edits[req.id]);
            const duplicateUid =
              Boolean(form.uid.trim()) && existingMemberUids.has(form.uid.trim()) && req.status !== 'approved';
            const showHist = Boolean(expandedHistory[req.id]);

            return (
              <div
                key={req.id}
                className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-5 space-y-4 shadow-lg"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    {req.avatarUrl ? (
                      <img
                        src={req.avatarUrl}
                        alt={req.ign}
                        className="w-14 h-14 aspect-square rounded-xl object-contain object-center border border-[#3A3A3A] bg-[#171717] shrink-0"
                      />
                    ) : (
                      <div className="w-14 h-14 rounded-xl bg-[#212121] border border-[#3A3A3A] flex items-center justify-center text-sm font-bold text-white shrink-0">
                        {(req.ign || 'PF').slice(0, 2).toUpperCase()}
                      </div>
                    )}

                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-base font-bold text-white truncate">
                          {req.ign || 'Unable to detect'}
                        </h4>

                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-bold uppercase ${statusBadgeStyle(
                            req.status
                          )}`}
                        >
                          {statusDisplayLabel(req.status)}
                        </span>

                        {req.seen ? (
                          <span className="px-2 py-0.5 rounded bg-[#212121] border border-[#3A3A3A] text-[10px] font-semibold text-zinc-300 inline-flex items-center gap-1">
                            <Eye className="w-3 h-3 text-emerald-400" />
                            Seen
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded bg-[#DC143C]/20 border border-[#DC143C]/40 text-[10px] font-bold uppercase text-red-200">
                            Unseen
                          </span>
                        )}

                        {dirty && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                            Unsaved Edits
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#A1A1AA]">
                        <span className="font-mono-tabular">UID: {req.uid || 'Pending'}</span>
                        <span className="font-mono-tabular">
                          Level: {req.level !== null ? req.level : 'Unavailable'}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Calendar className="w-3.5 h-3.5 text-[#DC143C]" />
                          <span>Submitted: {submittedAt}</span>
                        </span>
                        {req.decidedAt !== undefined && req.decidedAt !== null && (
                          <span className="inline-flex items-center gap-1 text-emerald-300">
                            <Clock className="w-3.5 h-3.5" />
                            <span>Decided: {formatRequestDate(req.decidedAt)}</span>
                          </span>
                        )}
                      </div>

                      {req.userEmail && (
                        <div className="text-[11px] text-[#A1A1AA]">
                          Google Account: {req.userEmail}
                        </div>
                      )}
                      {req.reason && (
                        <div className="text-[11px] text-amber-300 flex items-center gap-1">
                          <Clock className="w-3 h-3 shrink-0" />
                          <span>{req.reason}</span>
                        </div>
                      )}
                      {duplicateUid && (
                        <div className="text-[11px] text-red-300 flex items-center gap-1 font-semibold">
                          <AlertTriangle className="w-3.5 h-3.5 text-[#DC143C] shrink-0" />
                          <span>
                            UID {form.uid.trim()} already exists in guild roster. Accepting will be
                            blocked unless UID is updated.
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {!req.seen && canReview && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleMarkSeen(req)}
                      className="min-h-[34px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-[11px] font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-[#DC143C]" />
                      )}
                      <span>Mark as Seen</span>
                    </button>
                  )}
                </div>

                {req.screenshotUrl && (
                  <div className="rounded-xl bg-[#212121] border border-[#3A3A3A] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src={req.screenshotUrl}
                        alt={`Screenshot for ${req.uid}`}
                        onClick={() => setPreviewScreenshotUrl(req.screenshotUrl || null)}
                        className="w-24 h-16 rounded-lg object-cover border border-[#3A3A3A] bg-black cursor-pointer shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white">
                          Submitted Profile Screenshot
                        </div>
                        <div className="text-[11px] text-[#A1A1AA]">
                          Click image to inspect Free Fire Player ID and nickname before approving.
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewScreenshotUrl(req.screenshotUrl || null)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#171717] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white cursor-pointer shrink-0"
                    >
                      Inspect Screenshot
                    </button>
                  </div>
                )}

                {canEditForm && (
                  <div className="pt-3 border-t border-[#3A3A3A] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
                      <label className="block text-[11px] text-[#A1A1AA]">
                        IGN
                        <input
                          type="text"
                          value={form.ign}
                          onChange={(e) => updateField(req, 'ign', e.target.value)}
                          placeholder="Player IGN"
                          className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                        />
                      </label>
                      <label className="block text-[11px] text-[#A1A1AA]">
                        UID
                        <input
                          type="text"
                          value={form.uid}
                          onChange={(e) => updateField(req, 'uid', e.target.value)}
                          placeholder="Player UID"
                          className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs font-mono text-white focus:outline-none focus:border-[#DC143C]"
                        />
                      </label>
                      <label className="block text-[11px] text-[#A1A1AA]">
                        Level
                        <input
                          type="number"
                          value={form.level}
                          onChange={(e) => updateField(req, 'level', e.target.value)}
                          placeholder="Level"
                          className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                        />
                      </label>
                      <label className="block text-[11px] text-[#A1A1AA]">
                        Guild Role
                        <select
                          value={form.role}
                          onChange={(e) => updateField(req, 'role', e.target.value as GuildRole)}
                          className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block text-[11px] text-[#A1A1AA]">
                        Queue Status
                        <select
                          value={form.queueStatus}
                          onChange={(e) =>
                            updateField(
                              req,
                              'queueStatus',
                              e.target.value as 'pending' | 'under_review'
                            )
                          }
                          className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                        >
                          <option value="pending">Pending</option>
                          <option value="under_review">Under Review</option>
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div className="text-[11px] text-[#A1A1AA] space-y-1">
                        <span>Free Fire Avatar URL / Upload</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={form.avatarUrl}
                            onChange={(e) => updateField(req, 'avatarUrl', e.target.value)}
                            placeholder="https://... or upload avatar"
                            className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                          />
                          <label className="min-h-[34px] px-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer shrink-0">
                            {uploadingKey === `${req.id}:avatarUrl` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC143C]" />
                            ) : (
                              <ImagePlus className="w-3.5 h-3.5 text-[#DC143C]" />
                            )}
                            <span>Upload</span>
                            <input
                              type="file"
                              accept="image/*"
                              disabled={Boolean(uploadingKey)}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) void handleUploadReqMedia(req, 'avatarUrl', f);
                              }}
                              className="hidden"
                            />
                          </label>
                        </div>
                      </div>

                      <div className="text-[11px] text-[#A1A1AA] space-y-1">
                        <span>Free Fire Banner URL / Upload</span>
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={form.bannerUrl}
                            onChange={(e) => updateField(req, 'bannerUrl', e.target.value)}
                            placeholder="https://... or upload profile banner"
                            className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                          />
                          <label className="min-h-[34px] px-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1 cursor-pointer shrink-0">
                            {uploadingKey === `${req.id}:bannerUrl` ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC143C]" />
                            ) : (
                              <ImagePlus className="w-3.5 h-3.5 text-[#DC143C]" />
                            )}
                            <span>Upload</span>
                            <input
                              type="file"
                              accept="image/*"
                              disabled={Boolean(uploadingKey)}
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = '';
                                if (f) void handleUploadReqMedia(req, 'bannerUrl', f);
                              }}
                              className="hidden"
                            />
                          </label>
                        </div>
                      </div>
                    </div>

                    <label className="block text-[11px] text-[#A1A1AA]">
                      Reviewer Notes
                      <input
                        type="text"
                        value={form.notes}
                        onChange={(e) => updateField(req, 'notes', e.target.value)}
                        placeholder="Add verification notes or reason for decision..."
                        className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                      />
                    </label>

                    <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {req.status === 'pending' && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveChanges(req, 'under_review')}
                            className="min-h-[38px] px-3.5 rounded-xl bg-sky-600/20 border border-sky-500/40 hover:bg-sky-600/30 text-xs font-semibold text-sky-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <FileSearch className="w-3.5 h-3.5" />
                            <span>Under Review</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleSaveChanges(req)}
                          className={`min-h-[38px] px-4 rounded-xl text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
                            dirty
                              ? 'bg-[#DC143C] hover:bg-[#b91032]'
                              : 'bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C]'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Save className="w-3.5 h-3.5" />
                          )}
                          <span>Save Changes</span>
                        </button>
                      </div>

                      {canDecide && isQueueActive && (
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setPendingAction({ type: 'cancel', req })}
                            className="min-h-[38px] px-3.5 rounded-xl bg-[#212121] border border-zinc-500/40 hover:bg-zinc-700/40 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <Ban className="w-3.5 h-3.5 text-zinc-400" />
                            <span>Cancel App</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setPendingAction({ type: 'reject', req })}
                            className="min-h-[38px] px-4 rounded-xl bg-[#212121] border border-[#DC143C]/50 hover:bg-[#DC143C]/20 text-xs font-bold tracking-wider uppercase text-red-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-4 h-4 text-[#DC143C]" />
                            <span>Reject</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setPendingAction({ type: 'accept', req })}
                            className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold tracking-wider uppercase text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                            <span>Accept</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {req.history && req.history.length > 0 && (
                  <div className="pt-2 border-t border-[#3A3A3A]/70">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedHistory((prev) => ({ ...prev, [req.id]: !prev[req.id] }))
                      }
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#A1A1AA] hover:text-white cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5 text-[#DC143C]" />
                      <span>Application History ({req.history.length})</span>
                      {showHist ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>

                    {showHist && (
                      <div className="mt-2.5 space-y-1.5 pl-2 border-l-2 border-[#3A3A3A]">
                        {[...req.history].reverse().map((h, idx) => (
                          <div key={`${h.at}-${idx}`} className="text-[11px] text-[#D4D4D8] pl-2">
                            <span className="font-semibold text-white">{h.action}</span>{' '}
                            <span className="text-[#A1A1AA]">
                              by {h.actorEmail || 'System'} · {h.at}
                            </span>
                            {h.note && <div className="text-[#A1A1AA]">Note: {h.note}</div>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ChangeReviewConfirmModal
        open={Boolean(pendingAction)}
        title={
          pendingAction?.type === 'accept'
            ? 'Accept Player Application?'
            : pendingAction?.type === 'cancel'
              ? 'Cancel Player Application?'
              : 'Reject Player Application?'
        }
        subtitle={
          pendingAction?.type === 'accept'
            ? 'Verify details below. Accepting adds this player to the public roster and prevents duplicate UIDs.'
            : pendingAction?.type === 'cancel'
              ? 'This application will be moved to Cancelled while preserving its audit history.'
              : 'This application will be marked Rejected while preserving its review record.'
        }
        changes={confirmChanges}
        variant={pendingAction?.type === 'accept' ? 'approve' : 'danger'}
        confirmLabel={
          pendingAction?.type === 'accept'
            ? 'ACCEPT PLAYER'
            : pendingAction?.type === 'cancel'
              ? 'CANCEL APPLICATION'
              : 'REJECT APPLICATION'
        }
        cancelLabel="BACK"
        loading={Boolean(busyId)}
        onCancel={() => setPendingAction(null)}
        onConfirm={confirmAction}
      />

      {previewScreenshotUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 flex items-center justify-center p-4"
          onClick={() => setPreviewScreenshotUrl(null)}
          role="dialog"
          aria-modal="true"
        >
          <button
            type="button"
            onClick={() => setPreviewScreenshotUrl(null)}
            aria-label="Close screenshot preview"
            className="fixed top-4 right-4 min-w-[44px] min-h-[44px] rounded-xl bg-zinc-900 border border-zinc-700 flex items-center justify-center text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
          <img
            src={previewScreenshotUrl}
            alt="Applicant Free Fire screenshot"
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-[88vh] rounded-2xl object-contain border border-zinc-700"
          />
        </div>
      )}
    </div>
  );
}
