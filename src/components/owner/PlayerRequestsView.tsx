import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Clock, UserCheck, XCircle } from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import { approveGuildMemberRequest, rejectGuildMemberRequest } from '../../lib/guildService';
import type { GuildMemberRequest, GuildRole } from '../../types/guild';
import { ChangeReviewConfirmModal, type DiffFieldItem } from './ChangeReviewConfirmModal';

const ROLES: GuildRole[] = ['Leader', 'Acting Leader', 'Officer', 'Elder', 'Member'];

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

interface PlayerRequestsViewProps {
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

export function PlayerRequestsView({ onFeedback }: PlayerRequestsViewProps) {
  const { guildMemberRequests } = useGuild();
  const [tab, setTab] = useState<'pending' | 'all'>('pending');
  const [busy, setBusy] = useState(false);

  const [edits, setEdits] = useState<
    Record<string, { uid: string; ign: string; level: string; role: GuildRole }>
  >({});

  const [pendingAction, setPendingAction] = useState<{
    type: 'accept' | 'reject';
    req: GuildMemberRequest;
  } | null>(null);

  const pendingList = useMemo(
    () => guildMemberRequests.filter((r) => r.status === 'pending'),
    [guildMemberRequests]
  );

  const shownList = tab === 'pending' ? pendingList : guildMemberRequests;

  const getForm = (req: GuildMemberRequest) =>
    edits[req.id] || {
      uid: req.uid === 'UNABLE_TO_DETECT' ? '' : req.uid,
      ign: req.ign === 'Unable to detect' ? '' : req.ign,
      level: req.level !== null ? String(req.level) : '',
      role: 'Member' as GuildRole,
    };

  const updateField = (
    req: GuildMemberRequest,
    field: 'uid' | 'ign' | 'level' | 'role',
    value: string
  ) => {
    const base = getForm(req);
    setEdits((prev) => ({
      ...prev,
      [req.id]: {
        ...base,
        [field]: value,
      } as { uid: string; ign: string; level: string; role: GuildRole },
    }));
  };

  const confirmAction = async () => {
    if (!pendingAction) return;
    setBusy(true);
    onFeedback(null);
    try {
      if (pendingAction.type === 'accept') {
        const form = getForm(pendingAction.req);
        await approveGuildMemberRequest(pendingAction.req.id, {
          uid: form.uid.trim(),
          ign: form.ign.trim(),
          level: form.level.trim() ? Number(form.level.trim()) : null,
          role: form.role,
        });
        onFeedback({
          type: 'ok',
          text: `Accepted ${form.ign.trim()} (UID: ${form.uid.trim()}) into the Players roster.`,
        });
      } else {
        await rejectGuildMemberRequest(pendingAction.req.id);
        onFeedback({
          type: 'ok',
          text: `Rejected membership request for ${pendingAction.req.ign}.`,
        });
      }
      setPendingAction(null);
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to process player request.',
      });
    } finally {
      setBusy(false);
    }
  };

  const confirmChanges: DiffFieldItem[] = useMemo(() => {
    if (!pendingAction) return [];
    const form = getForm(pendingAction.req);
    if (pendingAction.type === 'accept') {
      return [
        {
          label: 'Applicant Player Name (IGN)',
          before: pendingAction.req.ign,
          after: form.ign.trim() || pendingAction.req.ign,
        },
        {
          label: 'Applicant UID',
          before: pendingAction.req.uid,
          after: form.uid.trim() || pendingAction.req.uid,
        },
        {
          label: 'Assigned Role & Level',
          before: 'Pending Request',
          after: `${form.role} · Level ${form.level || 'N/A'} (Added to Players)`,
        },
      ];
    }
    return [
      {
        label: 'Request Status',
        before: 'Pending',
        after: `Rejected (${pendingAction.req.ign} · UID ${pendingAction.req.uid})`,
      },
    ];
  }, [pendingAction, edits]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">Player Accept Requests</h3>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Review verified Free Fire MAX submissions. Accepting adds the player to public roster
            and prevents duplicate UIDs.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#171717] border border-[#3A3A3A]">
          <button
            type="button"
            onClick={() => setTab('pending')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'pending' ? 'bg-[#DC143C] text-white' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            Pending ({pendingList.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('all')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
              tab === 'all' ? 'bg-[#DC143C] text-white' : 'text-[#A1A1AA] hover:text-white'
            }`}
          >
            All Records ({guildMemberRequests.length})
          </button>
        </div>
      </div>

      {shownList.length === 0 ? (
        <div className="rounded-2xl bg-[#303030] border border-[#3A3A3A] p-10 text-center space-y-2">
          <div className="w-11 h-11 mx-auto rounded-xl bg-[#212121] border border-[#3A3A3A] flex items-center justify-center text-[#DC143C]">
            <UserCheck className="w-5 h-5" />
          </div>
          <p className="text-sm font-semibold text-white">
            {tab === 'pending' ? 'No Pending Player Requests' : 'No Player Request History'}
          </p>
          <p className="text-xs text-[#A1A1AA]">
            Submissions requiring manual verification will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {shownList.map((req) => {
            const form = getForm(req);
            const isPending = req.status === 'pending';
            const submittedAt = formatRequestDate(req.createdAt);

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
                        className="w-14 h-14 rounded-xl object-cover border border-[#3A3A3A] bg-[#171717] shrink-0"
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
                          className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                            req.status === 'approved'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : req.status === 'rejected'
                                ? 'bg-red-500/20 text-red-300'
                                : 'bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {req.status}
                        </span>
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
                            <span>Reviewed: {formatRequestDate(req.decidedAt)}</span>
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
                    </div>
                  </div>
                </div>

                {isPending && (
                  <div className="pt-3 border-t border-[#3A3A3A] space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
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
                          onChange={(e) => updateField(req, 'role', e.target.value)}
                          className="mt-1 w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white focus:outline-none focus:border-[#DC143C]"
                        >
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPendingAction({ type: 'reject', req })}
                        className="min-h-[40px] px-5 rounded-xl bg-[#212121] border border-[#DC143C]/50 hover:bg-[#DC143C]/20 text-xs font-bold tracking-wider uppercase text-red-300 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <XCircle className="w-4 h-4 text-[#DC143C]" />
                        <span>REJECT</span>
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setPendingAction({ type: 'accept', req })}
                        className="min-h-[40px] px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-xs font-bold tracking-wider uppercase text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>ACCEPT</span>
                      </button>
                    </div>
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
            ? 'Accept Player Request?'
            : 'Reject Player Request?'
        }
        subtitle={
          pendingAction?.type === 'accept'
            ? 'Verify details below. Accepting adds this player to the public roster and prevents duplicate UIDs.'
            : 'This submission will be marked rejected while preserving its review record.'
        }
        changes={confirmChanges}
        variant={pendingAction?.type === 'accept' ? 'approve' : 'danger'}
        confirmLabel={pendingAction?.type === 'accept' ? 'ACCEPT PLAYER' : 'REJECT REQUEST'}
        cancelLabel="CANCEL"
        loading={busy}
        onCancel={() => setPendingAction(null)}
        onConfirm={confirmAction}
      />
    </div>
  );
}
