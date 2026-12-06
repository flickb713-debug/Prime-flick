import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileWarning,
  Loader2,
  LogIn,
  MessageSquare,
  Plus,
  Send,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import {
  formatTimestampLabel,
  submitReportFollowUp,
  subscribeMyFeedback,
  subscribeMyReports,
} from '../lib/reportChatService';
import type {
  ReportLifecycleStatus,
  WebsiteFeedbackRecord,
  WebsiteReportRecord,
} from '../types/guild';

const STATUS_BADGES: Record<ReportLifecycleStatus, { label: string; classes: string }> = {
  pending: {
    label: 'Pending',
    classes: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
  },
  under_review: {
    label: 'Under Review',
    classes: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
  },
  more_info_requested: {
    label: 'More Info Requested',
    classes: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  },
  resolved: {
    label: 'Resolved',
    classes: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  },
  rejected: {
    label: 'Rejected',
    classes: 'bg-red-500/15 text-red-400 border-red-500/30',
  },
};

export function MyReportsPage() {
  const { user, authReady, signingIn, signInGoogle, setActivePage, siteConfig } = useGuild();
  const accent = siteConfig.theme.accentColor || '#DC143C';

  const [tab, setTab] = useState<'reports' | 'feedback'>('reports');
  const [reports, setReports] = useState<WebsiteReportRecord[]>([]);
  const [feedback, setFeedback] = useState<WebsiteFeedbackRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [followUpDrafts, setFollowUpDrafts] = useState<Record<string, string>>({});
  const [sendingFollowUpId, setSendingFollowUpId] = useState<string | null>(null);
  const [followUpFeedbackMsg, setFollowUpFeedbackMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setReports([]);
      setFeedback([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setLoadError(null);
    let repReady = false;
    let fbReady = false;
    const doneCheck = () => {
      if (repReady && fbReady) setLoading(false);
    };

    const unsubRep = subscribeMyReports(
      user.uid,
      (list) => {
        setReports(list);
        repReady = true;
        doneCheck();
      },
      (err) => {
        setLoadError(err.message);
        repReady = true;
        doneCheck();
      }
    );

    const unsubFb = subscribeMyFeedback(
      user.uid,
      (list) => {
        setFeedback(list);
        fbReady = true;
        doneCheck();
      },
      (err) => {
        setLoadError(err.message);
        fbReady = true;
        doneCheck();
      }
    );

    return () => {
      unsubRep();
      unsubFb();
    };
  }, [authReady, user]);

  const handleSendFollowUp = async (reportId: string) => {
    const text = (followUpDrafts[reportId] || '').trim();
    if (text.length < 3) return;
    setSendingFollowUpId(reportId);
    setFollowUpFeedbackMsg(null);
    try {
      await submitReportFollowUp(reportId, text);
      setFollowUpDrafts((prev) => ({ ...prev, [reportId]: '' }));
      setFollowUpFeedbackMsg('Follow-up sent. Your report status moved back to Under Review.');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Failed to send follow-up.');
    } finally {
      setSendingFollowUpId(null);
    }
  };

  if (!user) {
    return (
      <div className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-8 text-center space-y-4">
        <ClipboardList className="w-10 h-10 mx-auto" style={{ color: accent }} />
        <h1 className="text-xl font-bold text-zinc-900 dark:text-white">My Reports & Feedback</h1>
        <p className="text-sm text-zinc-600 dark:text-[#A1A1AA] max-w-md mx-auto">
          Sign in with Google to privately view your submitted reports, statuses, and Owner/Moderator replies.
        </p>
        <button
          type="button"
          disabled={signingIn}
          onClick={signInGoogle}
          style={{ backgroundColor: accent }}
          className="min-h-[44px] px-5 py-2.5 rounded-xl text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          {signingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
          <span>{signingIn ? 'Signing in...' : 'Google Sign-In'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-white">
            My Reports & Feedback
          </h1>
          <p className="mt-1 text-sm text-zinc-600 dark:text-[#A1A1AA]">
            Private history of your submissions and direct responses from PRIME FLICK leadership.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setActivePage('report')}
          style={{ backgroundColor: accent }}
          className="min-h-[44px] px-4 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New Report / Feedback</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setTab('reports')}
          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-2 ${
            tab === 'reports'
              ? 'bg-zinc-900 dark:bg-[#171717] text-white border-[#DC143C]'
              : 'bg-zinc-100 dark:bg-[#303030] text-zinc-600 dark:text-[#A1A1AA] border-zinc-200 dark:border-[#3A3A3A]'
          }`}
        >
          <FileWarning className="w-4 h-4" />
          <span>Reports ({reports.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('feedback')}
          className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer inline-flex items-center gap-2 ${
            tab === 'feedback'
              ? 'bg-zinc-900 dark:bg-[#171717] text-white border-[#DC143C]'
              : 'bg-zinc-100 dark:bg-[#303030] text-zinc-600 dark:text-[#A1A1AA] border-zinc-200 dark:border-[#3A3A3A]'
          }`}
        >
          <MessageSquare className="w-4 h-4" />
          <span>Feedback ({feedback.length})</span>
        </button>
      </div>

      {followUpFeedbackMsg && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-400 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{followUpFeedbackMsg}</span>
        </div>
      )}

      {loadError && (
        <div className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-400 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {loading ? (
        <div className="py-12 flex items-center justify-center gap-2 text-sm text-zinc-500 dark:text-[#A1A1AA]">
          <Loader2 className="w-4 h-4 animate-spin" style={{ color: accent }} />
          <span>Loading your submissions...</span>
        </div>
      ) : tab === 'reports' ? (
        reports.length === 0 ? (
          <div className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-8 text-center space-y-2">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">No reports submitted yet</p>
            <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
              Use Report Center whenever you need to report a player, bug, or security concern.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {reports.map((rep) => {
              const badge = STATUS_BADGES[rep.status] || STATUS_BADGES.pending;
              return (
                <div
                  key={rep.id}
                  className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] font-mono-tabular px-2 py-0.5 rounded bg-zinc-200 dark:bg-[#212121] text-zinc-700 dark:text-zinc-300">
                          {rep.category}
                        </span>
                        <span
                          className={`text-[11px] font-semibold px-2.5 py-0.5 rounded border ${badge.classes}`}
                        >
                          {badge.label}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-zinc-900 dark:text-white">{rep.title}</h3>
                    </div>
                    <div className="text-right text-[11px] text-zinc-500 dark:text-[#A1A1AA] space-y-0.5">
                      <div className="inline-flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>{formatTimestampLabel(rep.createdAt)}</span>
                      </div>
                      <div className="font-mono-tabular">ID: {rep.id}</div>
                    </div>
                  </div>

                  {(rep.reportedPlayerName || rep.reportedPlayerUid) && (
                    <div className="text-xs rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] px-3.5 py-2.5 flex flex-wrap gap-4">
                      {rep.reportedPlayerName && (
                        <span>
                          <span className="text-zinc-500 dark:text-[#A1A1AA]">Player:</span>{' '}
                          <strong className="text-zinc-900 dark:text-white">{rep.reportedPlayerName}</strong>
                        </span>
                      )}
                      {rep.reportedPlayerUid && (
                        <span>
                          <span className="text-zinc-500 dark:text-[#A1A1AA]">UID:</span>{' '}
                          <strong className="font-mono-tabular text-zinc-900 dark:text-white">
                            {rep.reportedPlayerUid}
                          </strong>
                        </span>
                      )}
                    </div>
                  )}

                  <p className="text-sm text-zinc-700 dark:text-zinc-200 whitespace-pre-wrap">
                    {rep.description}
                  </p>

                  {rep.attachments && rep.attachments.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {rep.attachments.map((att, idx) => (
                        <div
                          key={`${rep.id}_att_${idx}`}
                          className="rounded-xl overflow-hidden border border-zinc-200 dark:border-[#3A3A3A] bg-black"
                        >
                          {att.type === 'image' ? (
                            <img src={att.url} alt={att.name} className="w-full h-32 object-cover" />
                          ) : (
                            <video src={att.url} controls className="w-full h-32 object-cover" />
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {rep.adminReply && (
                    <div className="rounded-xl bg-[#DC143C]/10 border border-[#DC143C]/30 p-4 space-y-1">
                      <div className="text-xs font-bold uppercase tracking-wider text-[#DC143C]">
                        Official Response
                      </div>
                      <p className="text-sm text-zinc-900 dark:text-white whitespace-pre-wrap">
                        {rep.adminReply}
                      </p>
                    </div>
                  )}

                  {rep.userFollowUp && (
                    <div className="rounded-xl bg-white dark:bg-[#212121] border border-zinc-200 dark:border-[#3A3A3A] p-3.5 text-xs space-y-1">
                      <div className="font-semibold text-zinc-500 dark:text-[#A1A1AA]">Your Follow-Up</div>
                      <p className="text-zinc-900 dark:text-white whitespace-pre-wrap">{rep.userFollowUp}</p>
                    </div>
                  )}

                  {rep.status === 'more_info_requested' && (
                    <div className="rounded-xl bg-purple-500/10 border border-purple-500/30 p-4 space-y-2.5">
                      <div className="text-xs font-bold text-purple-300">
                        Moderation requested additional details — send your follow-up:
                      </div>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          maxLength={1500}
                          value={followUpDrafts[rep.id] || ''}
                          onChange={(e) =>
                            setFollowUpDrafts((prev) => ({ ...prev, [rep.id]: e.target.value }))
                          }
                          placeholder="Provide requested details, timestamps, or clarifications..."
                          className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-[#212121] border border-zinc-300 dark:border-[#3A3A3A] text-sm text-zinc-900 dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={
                            sendingFollowUpId === rep.id ||
                            (followUpDrafts[rep.id] || '').trim().length < 3
                          }
                          onClick={() => handleSendFollowUp(rep.id)}
                          style={{ backgroundColor: accent }}
                          className="min-h-[42px] px-4 py-2 rounded-xl text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
                        >
                          {sendingFollowUpId === rep.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Send className="w-3.5 h-3.5" />
                          )}
                          <span>Send Follow-Up</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : feedback.length === 0 ? (
        <div className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-8 text-center space-y-2">
          <p className="text-sm font-semibold text-zinc-900 dark:text-white">No feedback submitted yet</p>
          <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
            Share website or guild improvement suggestions anytime from Report Center.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {feedback.map((item) => {
            const badge = STATUS_BADGES[item.status] || STATUS_BADGES.pending;
            return (
              <div
                key={item.id}
                className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-mono-tabular px-2 py-0.5 rounded bg-zinc-200 dark:bg-[#212121] text-zinc-700 dark:text-zinc-300">
                        {item.category}
                      </span>
                      <span className={`text-[11px] font-semibold px-2.5 py-0.5 rounded border ${badge.classes}`}>
                        {badge.label}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-zinc-900 dark:text-white">{item.title}</h3>
                  </div>
                  <div className="text-right text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                    <div>{formatTimestampLabel(item.createdAt)}</div>
                    <div className="font-mono-tabular">ID: {item.id}</div>
                  </div>
                </div>
                <p className="text-sm text-zinc-700 dark:text-zinc-200 whitespace-pre-wrap">{item.message}</p>
                {item.attachmentUrl &&
                  (item.attachmentType === 'video' || /\.(mp4|webm|mov)(\?|$)/i.test(item.attachmentUrl) ? (
                    <video
                      src={item.attachmentUrl}
                      controls
                      className="max-w-xs h-36 rounded-xl border border-zinc-200 dark:border-[#3A3A3A] bg-black"
                    />
                  ) : (
                    <img
                      src={item.attachmentUrl}
                      alt={item.attachmentName || 'Feedback attachment'}
                      className="max-w-xs h-32 object-cover rounded-xl border border-zinc-200 dark:border-[#3A3A3A]"
                    />
                  ))}
                {item.adminReply && (
                  <div className="rounded-xl bg-[#DC143C]/10 border border-[#DC143C]/30 p-4 space-y-1">
                    <div className="text-xs font-bold uppercase tracking-wider text-[#DC143C]">
                      Leadership Response
                    </div>
                    <p className="text-sm text-zinc-900 dark:text-white whitespace-pre-wrap">
                      {item.adminReply}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
