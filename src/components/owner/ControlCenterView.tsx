import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  CheckCircle2,
  Eye,
  FileWarning,
  Loader2,
  Lock,
  MessageSquare,
  MessageSquareOff,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserX,
  VolumeX,
} from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import {
  analyzeReportViaBackend,
  DEFAULT_CHAT_GLOBAL_SETTINGS,
  deleteWebsiteFeedbackOwner,
  deleteWebsiteReportOwner,
  formatTimestampLabel,
  queryReportsAiViaBackend,
  saveChatGlobalSettings,
  softDeleteGroupMessage,
  subscribeAllChatUserSettings,
  subscribeAllFeedback,
  subscribeAllReports,
  subscribeChatMessageReports,
  subscribeChatModerationLogs,
  subscribeChatSettings,
  summarizeReportedChatsViaBackend,
  updateChatMessageReport,
  updateChatModerationLogStatus,
  updateFeedbackModeration,
  updateReportModeration,
  updateUserChatModeration,
} from '../../lib/reportChatService';
import type {
  ChatGlobalSettings,
  ChatMessageReportRecord,
  ChatModerationLogRecord,
  ChatUserSettingRecord,
  ReportLifecycleStatus,
  ReportPriorityLevel,
  WebsiteFeedbackRecord,
  WebsiteReportRecord,
} from '../../types/guild';

interface ControlCenterViewProps {
  onFeedback: (msg: { type: 'ok' | 'err'; text: string } | null) => void;
  initialSection?: 'reports' | 'chat';
}

export function ControlCenterView({ onFeedback, initialSection = 'reports' }: ControlCenterViewProps) {
  const { user, isOwner, permissions, allUsers, verifiedMember, userProfile } = useGuild();

  const canManageReports = isOwner || permissions.manageReports;
  const canModerateChat = isOwner || permissions.moderateChat;

  const [activeTab, setActiveTab] = useState<'reports' | 'chat'>(
    initialSection === 'chat' && canModerateChat
      ? 'chat'
      : canManageReports
        ? 'reports'
        : 'chat'
  );

  // Reports & Feedback data
  const [reports, setReports] = useState<WebsiteReportRecord[]>([]);
  const [feedbackList, setFeedbackList] = useState<WebsiteFeedbackRecord[]>([]);
  const [reportSubTab, setReportSubTab] = useState<'reports' | 'feedback'>('reports');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ReportLifecycleStatus>('all');
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [selectedFeedbackId, setSelectedFeedbackId] = useState<string | null>(null);

  // Triage editors
  const [draftStatus, setDraftStatus] = useState<ReportLifecycleStatus>('pending');
  const [draftPriority, setDraftPriority] = useState<ReportPriorityLevel>('medium');
  const [draftAssignedUid, setDraftAssignedUid] = useState<string>('');
  const [draftNotes, setDraftNotes] = useState('');
  const [draftReply, setDraftReply] = useState('');
  const [savingTriage, setSavingTriage] = useState(false);

  // Groq AI report assistant
  const [analyzingReportId, setAnalyzingReportId] = useState<string | null>(null);
  const [aiQueryText, setAiQueryText] = useState('');
  const [aiQueryLoading, setAiQueryLoading] = useState(false);
  const [aiQueryResult, setAiQueryResult] = useState<{
    reply: string;
    matchingReportIds: string[];
    modelUsed: string;
  } | null>(null);

  // Chat Moderation data
  const [chatSettings, setChatSettings] = useState<ChatGlobalSettings>(DEFAULT_CHAT_GLOBAL_SETTINGS);
  const [blockedWordInput, setBlockedWordInput] = useState('');
  const [savingChatSettings, setSavingChatSettings] = useState(false);
  const [msgReports, setMsgReports] = useState<ChatMessageReportRecord[]>([]);
  const [modLogs, setModLogs] = useState<ChatModerationLogRecord[]>([]);
  const [chatUserSettings, setChatUserSettings] = useState<ChatUserSettingRecord[]>([]);
  const [chatAiSummary, setChatAiSummary] = useState<{
    summary: string;
    recommendedActions: string[];
    modelUsed: string;
  } | null>(null);
  const [summarizingChat, setSummarizingChat] = useState(false);
  const [banReasonInput, setBanReasonInput] = useState('');
  const [manualUserSearch, setManualUserSearch] = useState('');

  const actorName =
    verifiedMember?.ign ||
    userProfile?.freeFireProfile?.ign ||
    user?.displayName ||
    user?.email ||
    'PRIME FLICK Staff';

  useEffect(() => {
    const unsubs: Array<() => void> = [];

    if (canManageReports) {
      unsubs.push(
        subscribeAllReports(
          (list) => setReports(list),
          (err) => onFeedback({ type: 'err', text: `Reports load error: ${err.message}` })
        )
      );
      unsubs.push(
        subscribeAllFeedback(
          (list) => setFeedbackList(list),
          (err) => onFeedback({ type: 'err', text: `Feedback load error: ${err.message}` })
        )
      );
    }

    if (canModerateChat) {
      unsubs.push(subscribeChatSettings((cfg) => setChatSettings(cfg)));
      unsubs.push(
        subscribeChatMessageReports(
          (list) => setMsgReports(list),
          (err) => onFeedback({ type: 'err', text: `Chat reports error: ${err.message}` })
        )
      );
      unsubs.push(
        subscribeChatModerationLogs(
          (list) => setModLogs(list),
          (err) => onFeedback({ type: 'err', text: `Moderation logs error: ${err.message}` })
        )
      );
      unsubs.push(
        subscribeAllChatUserSettings(
          (list) => setChatUserSettings(list),
          (err) => onFeedback({ type: 'err', text: `User chat settings error: ${err.message}` })
        )
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [canManageReports, canModerateChat, onFeedback]);

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) || null,
    [reports, selectedReportId]
  );

  const selectedFeedback = useMemo(
    () => feedbackList.find((f) => f.id === selectedFeedbackId) || null,
    [feedbackList, selectedFeedbackId]
  );

  useEffect(() => {
    if (selectedReport) {
      setDraftStatus(selectedReport.status);
      setDraftPriority(selectedReport.priority);
      setDraftAssignedUid(selectedReport.assignedToUid || '');
      setDraftNotes(selectedReport.adminNotes || '');
      setDraftReply(selectedReport.adminReply || '');
    }
  }, [selectedReport]);

  useEffect(() => {
    if (selectedFeedback) {
      setDraftStatus(selectedFeedback.status);
      setDraftAssignedUid(selectedFeedback.assignedToUid || '');
      setDraftNotes(selectedFeedback.adminNotes || '');
      setDraftReply(selectedFeedback.adminReply || '');
    }
  }, [selectedFeedback]);

  const filteredReports = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return reports.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.id.toLowerCase().includes(q) ||
        r.title.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q) ||
        (r.reportedPlayerName || '').toLowerCase().includes(q) ||
        (r.reportedPlayerUid || '').toLowerCase().includes(q) ||
        r.reporterName.toLowerCase().includes(q)
      );
    });
  }, [reports, searchQuery, statusFilter]);

  const filteredFeedback = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return feedbackList.filter((f) => {
      if (statusFilter !== 'all' && f.status !== statusFilter) return false;
      if (!q) return true;
      return (
        f.id.toLowerCase().includes(q) ||
        f.title.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.userName.toLowerCase().includes(q)
      );
    });
  }, [feedbackList, searchQuery, statusFilter]);

  const staffOptions = useMemo(() => {
    return allUsers
      .filter((u) => !u.disabled && ['owner', 'admin', 'moderator', 'staff'].includes(u.staffRole))
      .map((u) => ({
        uid: u.uid,
        name: u.displayName || u.freeFireProfile?.ign || u.email,
        role: u.staffRole,
      }));
  }, [allUsers]);

  const handleSaveReportTriage = async () => {
    if (!selectedReport) return;
    setSavingTriage(true);
    try {
      const assignedStaff = staffOptions.find((s) => s.uid === draftAssignedUid);
      await updateReportModeration({
        report: selectedReport,
        status: draftStatus,
        priority: draftPriority,
        assignedToUid: draftAssignedUid || null,
        assignedToName: assignedStaff?.name || (draftAssignedUid ? 'Assigned Moderator' : null),
        adminNotes: draftNotes.trim() || null,
        adminReply: draftReply.trim() || null,
        senderName: actorName,
      });
      onFeedback({ type: 'ok', text: `Updated report ${selectedReport.id}.` });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save report review.',
      });
    } finally {
      setSavingTriage(false);
    }
  };

  const handleSaveFeedbackTriage = async () => {
    if (!selectedFeedback) return;
    setSavingTriage(true);
    try {
      const assignedStaff = staffOptions.find((s) => s.uid === draftAssignedUid);
      await updateFeedbackModeration({
        feedback: selectedFeedback,
        status: draftStatus,
        assignedToUid: draftAssignedUid || null,
        assignedToName: assignedStaff?.name || (draftAssignedUid ? 'Assigned Moderator' : null),
        adminNotes: draftNotes.trim() || null,
        adminReply: draftReply.trim() || null,
        senderName: actorName,
      });
      onFeedback({ type: 'ok', text: `Updated feedback ${selectedFeedback.id}.` });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save feedback review.',
      });
    } finally {
      setSavingTriage(false);
    }
  };

  const handleRunAiAnalyze = async (report: WebsiteReportRecord) => {
    setAnalyzingReportId(report.id);
    try {
      const analysis = await analyzeReportViaBackend({ report, recentReports: reports });
      await updateReportModeration({
        report,
        aiAnalysis: analysis,
        senderName: actorName,
      });
      onFeedback({
        type: 'ok',
        text: `Groq AI analyzed report ${report.id} (${analysis.modelUsed}). Advisory suggestions ready.`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Groq AI analysis failed.',
      });
    } finally {
      setAnalyzingReportId(null);
    }
  };

  const handleRunReportsAiAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!aiQueryText.trim()) return;
    setAiQueryLoading(true);
    try {
      const res = await queryReportsAiViaBackend({
        question: aiQueryText.trim(),
        reports,
        feedback: feedbackList,
      });
      setAiQueryResult({
        reply: res.reply,
        matchingReportIds: res.matchingReportIds,
        modelUsed: res.modelUsed,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'AI assistant query failed.',
      });
    } finally {
      setAiQueryLoading(false);
    }
  };

  const handleSaveGlobalChatSettings = async (next: ChatGlobalSettings) => {
    setSavingChatSettings(true);
    try {
      await saveChatGlobalSettings({
        id: 'global',
        chatEnabled: next.chatEnabled,
        attachmentsEnabled: next.attachmentsEnabled,
        blockedWords: next.blockedWords,
        editWindowMinutes: next.editWindowMinutes,
        allowModeratorsPin: next.allowModeratorsPin,
        allowModeratorsDelete: next.allowModeratorsDelete,
        allowModeratorsMute: next.allowModeratorsMute,
        aiModerationEnabled: next.aiModerationEnabled,
        welcomeBanner: next.welcomeBanner,
      });
      onFeedback({ type: 'ok', text: 'Saved PRIME FLICK Chat settings.' });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save chat settings.',
      });
    } finally {
      setSavingChatSettings(false);
    }
  };

  const handleAddBlockedWord = () => {
    const word = blockedWordInput.trim().toLowerCase();
    if (word.length < 2) return;
    if (chatSettings.blockedWords.includes(word)) {
      setBlockedWordInput('');
      return;
    }
    const next = { ...chatSettings, blockedWords: [...chatSettings.blockedWords, word] };
    setBlockedWordInput('');
    void handleSaveGlobalChatSettings(next);
  };

  const handleRemoveBlockedWord = (word: string) => {
    const next = {
      ...chatSettings,
      blockedWords: chatSettings.blockedWords.filter((w) => w !== word),
    };
    void handleSaveGlobalChatSettings(next);
  };

  const handleSummarizeChatIncidents = async () => {
    setSummarizingChat(true);
    try {
      const res = await summarizeReportedChatsViaBackend({
        reportedMessages: msgReports,
        moderationLogs: modLogs,
      });
      setChatAiSummary(res);
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not summarize chat reports.',
      });
    } finally {
      setSummarizingChat(false);
    }
  };

  const handleMuteOrBanUser = async (params: {
    targetUid: string;
    displayName: string | null;
    action: 'mute_1h' | 'mute_24h' | 'unmute' | 'ban' | 'unban';
  }) => {
    const existing = chatUserSettings.find((c) => c.uid === params.targetUid) || null;
    const reason = banReasonInput.trim() || existing?.moderationReason || 'Moderation action';
    try {
      if (params.action === 'mute_1h' || params.action === 'mute_24h') {
        const hours = params.action === 'mute_1h' ? 1 : 24;
        await updateUserChatModeration({
          targetUid: params.targetUid,
          displayName: params.displayName || existing?.displayName || 'Player',
          muted: true,
          mutedUntilMs: Date.now() + hours * 3600 * 1000,
          chatBanned: Boolean(existing?.chatBanned),
          moderationReason: reason,
          existing,
        });
      } else if (params.action === 'unmute') {
        await updateUserChatModeration({
          targetUid: params.targetUid,
          displayName: params.displayName || existing?.displayName || 'Player',
          muted: false,
          mutedUntilMs: null,
          chatBanned: Boolean(existing?.chatBanned),
          moderationReason: null,
          existing,
        });
      } else if (params.action === 'ban') {
        await updateUserChatModeration({
          targetUid: params.targetUid,
          displayName: params.displayName || existing?.displayName || 'Player',
          muted: Boolean(existing?.muted),
          mutedUntilMs: existing?.mutedUntilMs ?? null,
          chatBanned: true,
          moderationReason: reason,
          existing,
        });
      } else if (params.action === 'unban') {
        await updateUserChatModeration({
          targetUid: params.targetUid,
          displayName: params.displayName || existing?.displayName || 'Player',
          muted: false,
          mutedUntilMs: null,
          chatBanned: false,
          moderationReason: null,
          existing,
        });
      }
      onFeedback({ type: 'ok', text: `Applied ${params.action.replace('_', ' ')} for ${params.displayName || params.targetUid}.` });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update chat restriction.',
      });
    }
  };

  const pendingReportsCount = reports.filter((r) => r.status === 'pending' || r.status === 'under_review').length;
  const pendingMsgReportsCount = msgReports.filter((m) => m.status === 'pending').length;

  return (
    <div className="space-y-6">
      {/* Control Center Header */}
      <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="text-[11px] font-mono uppercase tracking-widest text-[#DC143C] font-bold">
            Owner + Groq AI Authority
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
            PRIME FLICK CONTROL CENTER
          </h2>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Triage reports &amp; feedback with advisory Groq AI, manage replies, moderate group chat, and protect privacy.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canManageReports && (
            <button
              type="button"
              onClick={() => setActiveTab('reports')}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer inline-flex items-center gap-2 ${
                activeTab === 'reports'
                  ? 'bg-[#DC143C] border-[#DC143C] text-white'
                  : 'bg-[#212121] border-[#3A3A3A] text-zinc-300'
              }`}
            >
              <FileWarning className="w-4 h-4" />
              <span>Reports &amp; Feedback</span>
              {pendingReportsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-black/30 font-mono-tabular text-[10px]">
                  {pendingReportsCount}
                </span>
              )}
            </button>
          )}
          {canModerateChat && (
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold border cursor-pointer inline-flex items-center gap-2 ${
                activeTab === 'chat'
                  ? 'bg-[#DC143C] border-[#DC143C] text-white'
                  : 'bg-[#212121] border-[#3A3A3A] text-zinc-300'
              }`}
            >
              <MessageSquare className="w-4 h-4" />
              <span>Chat &amp; Moderation</span>
              {pendingMsgReportsCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-black/30 font-mono-tabular text-[10px]">
                  {pendingMsgReportsCount}
                </span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* REPORTS & FEEDBACK TAB */}
      {activeTab === 'reports' && canManageReports && (
        <div className="space-y-5">
          {/* Groq AI Smart Search & Summary Bar */}
          <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-4 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Sparkles className="w-4 h-4 text-[#DC143C]" />
              <span>Groq AI Report Triage &amp; Search Assistant (Advisory Only)</span>
            </div>
            <form onSubmit={handleRunReportsAiAssistant} className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={aiQueryText}
                onChange={(e) => setAiQueryText(e.target.value)}
                placeholder='Ask AI: e.g. "Summarize pending cheating reports" or "Find duplicate player complaints"'
                className="flex-1 min-h-[42px] px-3.5 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-sm text-white"
              />
              <button
                type="submit"
                disabled={aiQueryLoading || !aiQueryText.trim()}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
              >
                {aiQueryLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Bot className="w-4 h-4" />}
                <span>Ask Groq AI</span>
              </button>
            </form>
            {aiQueryResult && (
              <div className="rounded-xl bg-[#212121] border border-[#DC143C]/35 p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between text-[#DC143C] font-semibold">
                  <span>AI Summary ({aiQueryResult.modelUsed})</span>
                  <button
                    type="button"
                    onClick={() => setAiQueryResult(null)}
                    className="text-zinc-400 hover:text-white underline cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                <p className="text-zinc-200 whitespace-pre-wrap">{aiQueryResult.reply}</p>
                {aiQueryResult.matchingReportIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {aiQueryResult.matchingReportIds.map((rid) => (
                      <button
                        key={rid}
                        type="button"
                        onClick={() => {
                          setReportSubTab('reports');
                          setSelectedReportId(rid);
                        }}
                        className="px-2 py-1 rounded bg-[#DC143C]/20 border border-[#DC143C]/40 text-white font-mono-tabular cursor-pointer"
                      >
                        Open {rid}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Filters & Sub-tabs */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setReportSubTab('reports')}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold border cursor-pointer ${
                  reportSubTab === 'reports'
                    ? 'bg-[#303030] border-[#DC143C] text-white'
                    : 'bg-[#171717] border-[#3A3A3A] text-zinc-400'
                }`}
              >
                Reports ({reports.length})
              </button>
              <button
                type="button"
                onClick={() => setReportSubTab('feedback')}
                className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold border cursor-pointer ${
                  reportSubTab === 'feedback'
                    ? 'bg-[#303030] border-[#DC143C] text-white'
                    : 'bg-[#171717] border-[#3A3A3A] text-zinc-400'
                }`}
              >
                Feedback ({feedbackList.length})
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 sm:w-64">
                <Search className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search player, UID, ID, category..."
                  className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl bg-[#171717] border border-[#3A3A3A] text-xs text-white"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | ReportLifecycleStatus)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#171717] border border-[#3A3A3A] text-xs text-white"
              >
                <option value="all">All Statuses</option>
                <option value="pending">Pending</option>
                <option value="under_review">Under Review</option>
                <option value="more_info_requested">More Info Requested</option>
                <option value="resolved">Resolved</option>
                <option value="rejected">Rejected</option>
              </select>
            </div>
          </div>

          {reportSubTab === 'reports' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Reports List */}
              <div className="lg:col-span-5 space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
                {filteredReports.length === 0 ? (
                  <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-6 text-center text-xs text-zinc-400">
                    No matching reports found.
                  </div>
                ) : (
                  filteredReports.map((rep) => (
                    <button
                      key={rep.id}
                      type="button"
                      onClick={() => setSelectedReportId(rep.id)}
                      className={`w-full text-left rounded-2xl p-4 border transition-all cursor-pointer space-y-1.5 ${
                        selectedReportId === rep.id
                          ? 'bg-[#303030] border-[#DC143C]'
                          : 'bg-[#171717] border-[#3A3A3A] hover:border-zinc-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
                        <span className="px-2 py-0.5 rounded bg-[#212121] text-zinc-300">
                          {rep.category}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded font-bold uppercase ${
                            rep.priority === 'critical' || rep.priority === 'high'
                              ? 'bg-[#DC143C]/25 text-[#ff6d87]'
                              : 'bg-zinc-800 text-zinc-300'
                          }`}
                        >
                          {rep.status.replace(/_/g, ' ')} · {rep.priority}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-white line-clamp-1">{rep.title}</div>
                      <div className="text-[11px] text-zinc-400 flex flex-wrap gap-x-3">
                        <span>By: {rep.reporterName}</span>
                        {rep.reportedPlayerUid && <span>Target UID: {rep.reportedPlayerUid}</span>}
                        <span>{formatTimestampLabel(rep.createdAt)}</span>
                      </div>
                    </button>
                  ))
                )}
              </div>

              {/* Selected Report Detail & AI Triage */}
              <div className="lg:col-span-7">
                {!selectedReport ? (
                  <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-8 text-center text-xs text-zinc-400">
                    Select a report from the list to inspect evidence, run Groq AI triage, assign a moderator, and reply.
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-5 space-y-5">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#3A3A3A] pb-4">
                      <div className="space-y-1">
                        <div className="text-[11px] font-mono-tabular text-[#DC143C]">
                          {selectedReport.id} · {selectedReport.category}
                        </div>
                        <h3 className="text-lg font-bold text-white">{selectedReport.title}</h3>
                        <p className="text-xs text-zinc-400">
                          Submitted by <strong className="text-white">{selectedReport.reporterName}</strong>{' '}
                          {selectedReport.reporterEmail ? `(${selectedReport.reporterEmail})` : ''} on{' '}
                          {formatTimestampLabel(selectedReport.createdAt)}
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={analyzingReportId === selectedReport.id}
                          onClick={() => void handleRunAiAnalyze(selectedReport)}
                          className="min-h-[38px] px-3.5 rounded-xl bg-[#212121] border border-[#DC143C]/60 hover:bg-[#DC143C]/15 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {analyzingReportId === selectedReport.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#DC143C]" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5 text-[#DC143C]" />
                          )}
                          <span>Groq AI Triage</span>
                        </button>
                        {isOwner && (
                          <button
                            type="button"
                            onClick={async () => {
                              await deleteWebsiteReportOwner(selectedReport.id);
                              setSelectedReportId(null);
                              onFeedback({ type: 'ok', text: 'Deleted report permanently (Owner).' });
                            }}
                            className="min-h-[38px] px-3 rounded-xl bg-red-600/20 border border-red-500/40 text-red-300 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {(selectedReport.reportedPlayerName || selectedReport.reportedPlayerUid) && (
                      <div className="rounded-xl bg-[#212121] border border-[#3A3A3A] p-3 text-xs flex flex-wrap gap-4">
                        <span>
                          Reported Player: <strong className="text-white">{selectedReport.reportedPlayerName || 'N/A'}</strong>
                        </span>
                        <span>
                          Player UID:{' '}
                          <strong className="font-mono-tabular text-white">
                            {selectedReport.reportedPlayerUid || 'N/A'}
                          </strong>
                        </span>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <div className="text-xs font-semibold text-zinc-400">Description</div>
                      <p className="text-sm text-zinc-200 whitespace-pre-wrap">{selectedReport.description}</p>
                      {selectedReport.evidenceDetails && (
                        <p className="text-xs text-zinc-400 pt-1">
                          Evidence notes: {selectedReport.evidenceDetails}
                        </p>
                      )}
                    </div>

                    {selectedReport.userFollowUp && (
                      <div className="rounded-xl bg-purple-500/10 border border-purple-500/30 p-3 text-xs">
                        <div className="font-bold text-purple-300 mb-1">Reporter Follow-Up:</div>
                        <p className="text-zinc-200 whitespace-pre-wrap">{selectedReport.userFollowUp}</p>
                      </div>
                    )}

                    {/* Private Evidence Previews */}
                    {selectedReport.attachments && selectedReport.attachments.length > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs font-semibold text-zinc-400 flex items-center gap-1.5">
                          <Eye className="w-3.5 h-3.5 text-[#DC143C]" />
                          <span>Private Evidence Attachments ({selectedReport.attachments.length})</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {selectedReport.attachments.map((att, idx) => (
                            <div
                              key={idx}
                              className="rounded-xl overflow-hidden bg-black border border-[#3A3A3A]"
                            >
                              {att.type === 'image' ? (
                                <img src={att.url} alt={att.name} className="w-full h-44 object-contain" />
                              ) : (
                                <video src={att.url} controls className="w-full h-44 bg-black" />
                              )}
                              <div className="px-2.5 py-1.5 text-[11px] text-zinc-400 truncate bg-[#212121]">
                                {att.name}
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Advisory Groq AI Card */}
                    {selectedReport.aiAnalysis && (
                      <div className="rounded-xl bg-[#212121] border border-[#DC143C]/40 p-4 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-[#DC143C] inline-flex items-center gap-1.5">
                            <Bot className="w-4 h-4" />
                            <span>Groq AI Advisory Triage ({selectedReport.aiAnalysis.modelUsed})</span>
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setDraftPriority(selectedReport.aiAnalysis!.prioritySuggestion);
                              setDraftReply(selectedReport.aiAnalysis!.suggestedReply);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-[#DC143C] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Apply Suggested Reply &amp; Priority
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-zinc-300">
                          <div>
                            <span className="text-zinc-500">AI Category:</span>{' '}
                            <strong>{selectedReport.aiAnalysis.aiCategory}</strong>
                          </div>
                          <div>
                            <span className="text-zinc-500">Priority Suggestion:</span>{' '}
                            <strong className="uppercase">{selectedReport.aiAnalysis.prioritySuggestion}</strong>
                          </div>
                        </div>
                        <p className="text-zinc-200">
                          <span className="text-zinc-500">AI Summary:</span> {selectedReport.aiAnalysis.aiSummary}
                        </p>
                        <p className="text-zinc-200">
                          <span className="text-zinc-500">Suggested Action:</span>{' '}
                          {selectedReport.aiAnalysis.suggestedAction}
                        </p>
                        {selectedReport.aiAnalysis.moderationWarning && (
                          <div className="text-amber-300 font-semibold">
                            Moderation Warning: {selectedReport.aiAnalysis.moderationWarning}
                          </div>
                        )}
                        {selectedReport.aiAnalysis.duplicateHints?.length > 0 && (
                          <div className="text-zinc-400">
                            Possible Duplicates: {selectedReport.aiAnalysis.duplicateHints.join(', ')}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Owner/Moderator Action Controls */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#3A3A3A]">
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">Status</label>
                        <select
                          value={draftStatus}
                          onChange={(e) => setDraftStatus(e.target.value as ReportLifecycleStatus)}
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                        >
                          <option value="pending">Pending</option>
                          <option value="under_review">Under Review</option>
                          <option value="more_info_requested">Request More Info</option>
                          <option value="resolved">Resolved</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">Priority</label>
                        <select
                          value={draftPriority}
                          onChange={(e) => setDraftPriority(e.target.value as ReportPriorityLevel)}
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                        >
                          <option value="low">Low</option>
                          <option value="medium">Medium</option>
                          <option value="high">High</option>
                          <option value="critical">Critical</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">Assign Moderator</label>
                        <select
                          value={draftAssignedUid}
                          onChange={(e) => setDraftAssignedUid(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                        >
                          <option value="">Unassigned</option>
                          {staffOptions.map((s) => (
                            <option key={s.uid} value={s.uid}>
                              {s.name} ({s.role})
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">
                          Internal Staff Notes (Never shown to reporter)
                        </label>
                        <textarea
                          rows={2}
                          value={draftNotes}
                          onChange={(e) => setDraftNotes(e.target.value)}
                          placeholder="Private notes for Owner & Moderators..."
                          className="w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">
                          Official Reply to Reporter (Visible in My Reports &amp; notifies user)
                        </label>
                        <textarea
                          rows={3}
                          value={draftReply}
                          onChange={(e) => setDraftReply(e.target.value)}
                          placeholder="Write response or request more details..."
                          className="w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                        />
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          disabled={savingTriage}
                          onClick={() => void handleSaveReportTriage()}
                          className="min-h-[42px] px-5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                        >
                          {savingTriage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                          <span>Save Review &amp; Send Reply</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* FEEDBACK TRIAGE */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className="lg:col-span-5 space-y-2.5 max-h-[640px] overflow-y-auto pr-1">
                {filteredFeedback.length === 0 ? (
                  <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-6 text-center text-xs text-zinc-400">
                    No matching feedback found.
                  </div>
                ) : (
                  filteredFeedback.map((fb) => (
                    <button
                      key={fb.id}
                      type="button"
                      onClick={() => setSelectedFeedbackId(fb.id)}
                      className={`w-full text-left rounded-2xl p-4 border cursor-pointer space-y-1.5 ${
                        selectedFeedbackId === fb.id
                          ? 'bg-[#303030] border-[#DC143C]'
                          : 'bg-[#171717] border-[#3A3A3A] hover:border-zinc-500'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono-tabular">
                        <span className="px-2 py-0.5 rounded bg-[#212121] text-zinc-300">{fb.category}</span>
                        <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 uppercase">
                          {fb.status.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-white line-clamp-1">{fb.title}</div>
                      <div className="text-[11px] text-zinc-400">
                        By {fb.userName} · {formatTimestampLabel(fb.createdAt)}
                      </div>
                    </button>
                  ))
                )}
              </div>

              <div className="lg:col-span-7">
                {!selectedFeedback ? (
                  <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-8 text-center text-xs text-zinc-400">
                    Select a feedback item to review and reply.
                  </div>
                ) : (
                  <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-5 space-y-4">
                    <div className="flex items-start justify-between gap-3 border-b border-[#3A3A3A] pb-3">
                      <div>
                        <div className="text-[11px] font-mono-tabular text-[#DC143C]">
                          {selectedFeedback.id} · {selectedFeedback.category}
                        </div>
                        <h3 className="text-lg font-bold text-white">{selectedFeedback.title}</h3>
                        <p className="text-xs text-zinc-400">
                          From {selectedFeedback.userName} ({selectedFeedback.userEmail || 'Verified User'})
                        </p>
                      </div>
                      {isOwner && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteWebsiteFeedbackOwner(selectedFeedback.id);
                            setSelectedFeedbackId(null);
                            onFeedback({ type: 'ok', text: 'Deleted feedback item.' });
                          }}
                          className="px-3 py-1.5 rounded-xl bg-red-600/20 border border-red-500/40 text-red-300 text-xs font-semibold cursor-pointer"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                    <p className="text-sm text-zinc-200 whitespace-pre-wrap">{selectedFeedback.message}</p>
                    {selectedFeedback.attachmentUrl &&
                      (selectedFeedback.attachmentType === 'video' ||
                      /\.(mp4|webm|mov)(\?|$)/i.test(selectedFeedback.attachmentUrl) ? (
                        <video
                          src={selectedFeedback.attachmentUrl}
                          controls
                          className="max-h-56 w-full max-w-md rounded-xl border border-[#3A3A3A] bg-black"
                        />
                      ) : (
                        <img
                          src={selectedFeedback.attachmentUrl}
                          alt={selectedFeedback.attachmentName || 'Attachment'}
                          className="max-h-56 rounded-xl border border-[#3A3A3A] object-contain bg-black"
                        />
                      ))}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#3A3A3A]">
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">Status</label>
                        <select
                          value={draftStatus}
                          onChange={(e) => setDraftStatus(e.target.value as ReportLifecycleStatus)}
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                        >
                          <option value="pending">Pending</option>
                          <option value="under_review">Under Review</option>
                          <option value="resolved">Resolved</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-zinc-400 mb-1">Internal Notes</label>
                        <input
                          type="text"
                          value={draftNotes}
                          onChange={(e) => setDraftNotes(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Reply to User</label>
                      <textarea
                        rows={3}
                        value={draftReply}
                        onChange={(e) => setDraftReply(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                      />
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="button"
                        disabled={savingTriage}
                        onClick={() => void handleSaveFeedbackTriage()}
                        className="min-h-[42px] px-5 rounded-xl bg-[#DC143C] text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                      >
                        <Send className="w-4 h-4" />
                        <span>Save Feedback Reply</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* CHAT & MODERATION TAB */}
      {activeTab === 'chat' && canModerateChat && (
        <div className="space-y-6">
          {/* Global Chat Controls */}
          <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-bold text-white">Global Chat &amp; Safety Controls</h3>
              {savingChatSettings && (
                <span className="text-xs text-zinc-400 inline-flex items-center gap-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving...
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {(
                [
                  ['chatEnabled', 'Enable Group Chat'],
                  ['attachmentsEnabled', 'Allow Photo & Video Uploads'],
                  ['aiModerationEnabled', 'Enable Groq AI Flagging (Advisory)'],
                  ['allowModeratorsPin', 'Allow Moderators to Pin'],
                  ['allowModeratorsDelete', 'Allow Moderators to Delete'],
                  ['allowModeratorsMute', 'Allow Moderators to Mute/Ban'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="p-3 rounded-xl bg-[#212121] border border-[#3A3A3A] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="text-zinc-200 font-medium">{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(chatSettings[key])}
                    onChange={(e) =>
                      void handleSaveGlobalChatSettings({
                        ...chatSettings,
                        [key]: e.target.checked,
                      })
                    }
                    className="accent-[#DC143C] w-4 h-4"
                  />
                </label>
              ))}
            </div>

            {/* Blocked Words */}
            <div className="space-y-2 pt-2 border-t border-[#3A3A3A]">
              <label className="block text-xs font-semibold text-zinc-300">
                Blocked Words &amp; Filter Terms ({chatSettings.blockedWords.length})
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={blockedWordInput}
                  onChange={(e) => setBlockedWordInput(e.target.value)}
                  placeholder="Add blocked word or scam domain..."
                  className="flex-1 min-h-[40px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
                />
                <button
                  type="button"
                  onClick={handleAddBlockedWord}
                  className="min-h-[40px] px-4 rounded-xl bg-[#DC143C] text-white text-xs font-semibold cursor-pointer"
                >
                  Add Word
                </button>
              </div>
              {chatSettings.blockedWords.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {chatSettings.blockedWords.map((w) => (
                    <button
                      key={w}
                      type="button"
                      onClick={() => handleRemoveBlockedWord(w)}
                      className="px-2.5 py-1 rounded-lg bg-[#212121] border border-[#3A3A3A] text-[11px] text-zinc-200 hover:border-red-500 cursor-pointer"
                    >
                      {w} ×
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Reported Chat Messages + Groq AI Summarizer */}
          <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-white">
                  Reported Chat Messages ({msgReports.length})
                </h3>
                <p className="text-xs text-zinc-400">
                  Review member reports, delete offending messages, or mute/ban repeat offenders.
                </p>
              </div>
              <button
                type="button"
                disabled={summarizingChat}
                onClick={() => void handleSummarizeChatIncidents()}
                className="min-h-[40px] px-4 rounded-xl bg-[#212121] border border-[#DC143C]/60 hover:bg-[#DC143C]/15 text-xs font-semibold text-white inline-flex items-center gap-2 cursor-pointer"
              >
                {summarizingChat ? (
                  <Loader2 className="w-4 h-4 animate-spin text-[#DC143C]" />
                ) : (
                  <Sparkles className="w-4 h-4 text-[#DC143C]" />
                )}
                <span>Summarize Incidents with Groq AI</span>
              </button>
            </div>

            {chatAiSummary && (
              <div className="rounded-xl bg-[#212121] border border-[#DC143C]/40 p-4 text-xs space-y-2">
                <div className="font-bold text-[#DC143C]">
                  Groq AI Chat Safety Summary ({chatAiSummary.modelUsed})
                </div>
                <p className="text-zinc-200">{chatAiSummary.summary}</p>
                {chatAiSummary.recommendedActions.length > 0 && (
                  <ul className="list-disc pl-4 text-zinc-300 space-y-0.5">
                    {chatAiSummary.recommendedActions.map((a, idx) => (
                      <li key={idx}>{a}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {msgReports.length === 0 ? (
              <p className="text-xs text-zinc-500">No chat message reports at the moment.</p>
            ) : (
              <div className="space-y-3">
                {msgReports.map((mr) => (
                  <div
                    key={mr.id}
                    className="rounded-xl bg-[#212121] border border-[#3A3A3A] p-4 space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <ShieldAlert className="w-4 h-4 text-[#DC143C]" />
                        <strong className="text-white">{mr.reason}</strong>
                        <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 uppercase text-[10px]">
                          {mr.status}
                        </span>
                      </div>
                      <span className="text-zinc-400">
                        Reported by {mr.reporterName} · {formatTimestampLabel(mr.createdAt)}
                      </span>
                    </div>

                    <div className="p-2.5 rounded-lg bg-black/40 border border-[#3A3A3A] text-zinc-200">
                      <div className="text-[11px] text-zinc-400 mb-0.5">
                        Sender: <strong className="text-white">{mr.messageSenderName}</strong>
                      </div>
                      <p>{mr.messageText || '[Media message]'}</p>
                      {mr.details && <p className="text-zinc-400 mt-1">Reporter note: {mr.details}</p>}
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          await softDeleteGroupMessage(mr.messageId);
                          await updateChatMessageReport({
                            id: mr.id,
                            status: 'actioned',
                            adminNotes: 'Deleted reported message',
                          });
                          onFeedback({ type: 'ok', text: 'Deleted reported message & marked actioned.' });
                        }}
                        className="px-3 py-1.5 rounded-lg bg-red-600/20 border border-red-500/40 text-red-300 font-semibold cursor-pointer"
                      >
                        Delete Message
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleMuteOrBanUser({
                            targetUid: mr.messageSenderUid,
                            displayName: mr.messageSenderName,
                            action: 'mute_1h',
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 font-semibold cursor-pointer"
                      >
                        Mute Sender 1h
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleMuteOrBanUser({
                            targetUid: mr.messageSenderUid,
                            displayName: mr.messageSenderName,
                            action: 'ban',
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-red-700/30 border border-red-500/40 text-red-200 font-semibold cursor-pointer"
                      >
                        Ban from Chat
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void updateChatMessageReport({
                            id: mr.id,
                            status: 'dismissed',
                            adminNotes: 'Dismissed by moderator',
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-zinc-800 text-zinc-300 font-semibold cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Groq AI & Word Filter Moderation Logs */}
          <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-5 space-y-3">
            <h3 className="text-base font-bold text-white">
              AI &amp; Safety Moderation Logs ({modLogs.length})
            </h3>
            {modLogs.length === 0 ? (
              <p className="text-xs text-zinc-500">No flagged chat events logged yet.</p>
            ) : (
              <div className="space-y-2.5 max-h-80 overflow-y-auto">
                {modLogs.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl bg-[#212121] border border-[#3A3A3A] p-3.5 text-xs space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        {log.targetName || log.targetUid || 'User'} ·{' '}
                        <span className="text-[#DC143C] uppercase">{log.severity}</span> ({log.source})
                      </span>
                      <span className="text-zinc-400">{log.status}</span>
                    </div>
                    {log.messageSnippet && (
                      <div className="text-zinc-300 bg-black/30 p-2 rounded">{log.messageSnippet}</div>
                    )}
                    <div className="text-zinc-400">Reason: {log.aiReason}</div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      {log.messageId && (
                        <button
                          type="button"
                          onClick={async () => {
                            await softDeleteGroupMessage(log.messageId!);
                            await updateChatModerationLogStatus({
                              id: log.id,
                              status: 'actioned',
                              actionTaken: 'Message deleted by moderator',
                            });
                          }}
                          className="px-2.5 py-1 rounded bg-red-600/20 text-red-300 font-semibold cursor-pointer"
                        >
                          Delete Message
                        </button>
                      )}
                      {log.targetUid && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleMuteOrBanUser({
                              targetUid: log.targetUid!,
                              displayName: log.targetName,
                              action: 'mute_24h',
                            })
                          }
                          className="px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 font-semibold cursor-pointer"
                        >
                          Mute 24h
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          void updateChatModerationLogStatus({
                            id: log.id,
                            status: 'dismissed',
                            actionTaken: 'Dismissed after review',
                          })
                        }
                        className="px-2.5 py-1 rounded bg-zinc-800 text-zinc-300 cursor-pointer"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Active User Chat Restrictions & Manual Mute/Ban */}
          <div className="rounded-2xl bg-[#171717] border border-[#3A3A3A] p-5 space-y-4">
            <h3 className="text-base font-bold text-white">User Chat Restrictions</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                value={manualUserSearch}
                onChange={(e) => setManualUserSearch(e.target.value)}
                placeholder="Search user by name, email, or UID..."
                className="min-h-[40px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
              />
              <input
                type="text"
                value={banReasonInput}
                onChange={(e) => setBanReasonInput(e.target.value)}
                placeholder="Reason for mute / ban (optional)..."
                className="min-h-[40px] px-3 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs text-white"
              />
            </div>

            {manualUserSearch.trim().length >= 2 && (
              <div className="space-y-2">
                {allUsers
                  .filter(
                    (u) =>
                      u.staffRole !== 'owner' &&
                      ((u.displayName || '').toLowerCase().includes(manualUserSearch.toLowerCase()) ||
                        u.email.toLowerCase().includes(manualUserSearch.toLowerCase()) ||
                        u.uid.toLowerCase().includes(manualUserSearch.toLowerCase()))
                  )
                  .slice(0, 6)
                  .map((u) => (
                    <div
                      key={u.uid}
                      className="p-3 rounded-xl bg-[#212121] border border-[#3A3A3A] flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <strong className="text-white">{u.displayName || u.email}</strong>
                        <span className="ml-2 text-zinc-400 font-mono-tabular">{u.uid}</span>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            void handleMuteOrBanUser({
                              targetUid: u.uid,
                              displayName: u.displayName || u.email,
                              action: 'mute_1h',
                            })
                          }
                          className="px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 cursor-pointer inline-flex items-center gap-1"
                        >
                          <VolumeX className="w-3 h-3" /> Mute 1h
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleMuteOrBanUser({
                              targetUid: u.uid,
                              displayName: u.displayName || u.email,
                              action: 'ban',
                            })
                          }
                          className="px-2.5 py-1 rounded bg-red-600/20 text-red-300 cursor-pointer inline-flex items-center gap-1"
                        >
                          <UserX className="w-3 h-3" /> Ban
                        </button>
                      </div>
                    </div>
                  ))}
              </div>
            )}

            <div className="space-y-2">
              {chatUserSettings.filter((s) => s.muted || s.chatBanned).length === 0 ? (
                <p className="text-xs text-zinc-500">No currently muted or banned chat users.</p>
              ) : (
                chatUserSettings
                  .filter((s) => s.muted || s.chatBanned)
                  .map((s) => (
                    <div
                      key={s.uid}
                      className="p-3 rounded-xl bg-[#212121] border border-[#3A3A3A] flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <div className="font-semibold text-white">
                          {s.displayName || s.uid}{' '}
                          <span className="text-[#DC143C]">
                            ({s.chatBanned ? 'Banned' : 'Muted'})
                          </span>
                        </div>
                        {s.moderationReason && (
                          <div className="text-zinc-400">Reason: {s.moderationReason}</div>
                        )}
                      </div>
                      <div className="flex gap-2">
                        {s.muted && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleMuteOrBanUser({
                                targetUid: s.uid,
                                displayName: s.displayName,
                                action: 'unmute',
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-emerald-600/20 text-emerald-300 font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <Check className="w-3.5 h-3.5" /> Unmute
                          </button>
                        )}
                        {s.chatBanned && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleMuteOrBanUser({
                                targetUid: s.uid,
                                displayName: s.displayName,
                                action: 'unban',
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-emerald-600/20 text-emerald-300 font-semibold cursor-pointer inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" /> Restore Access
                          </button>
                        )}
                      </div>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
