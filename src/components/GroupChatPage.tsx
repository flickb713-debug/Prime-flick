import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  ChevronDown,
  Edit3,
  Flag,
  ImagePlus,
  Loader2,
  Lock,
  LogIn,
  MessageSquareOff,
  Pin,
  PinOff,
  Plus,
  Reply,
  Send,
  Settings,
  ShieldAlert,
  Smile,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import { useGuild } from '../context/GuildContext';
import { resolvePublicAssetUrl } from '../lib/apiConfig';
import {
  DEFAULT_CHAT_GLOBAL_SETTINGS,
  editGroupMessage,
  formatTimestampLabel,
  getTimeMs,
  heartbeatChatPresence,
  markAllChatNotificationsRead,
  markChatNotificationRead,
  removeChatPresence,
  reportChatMessage,
  sendGroupMessage,
  softDeleteGroupMessage,
  subscribeChatPresence,
  subscribeChatSettings,
  subscribeGroupMessages,
  subscribeMyChatUserSetting,
  togglePinGroupMessage,
  updateMyChatPreferences,
  uploadChatMediaFile,
} from '../lib/reportChatService';
import {
  CHAT_MESSAGE_REPORT_REASONS,
  type ChatGlobalSettings,
  type ChatMentionTarget,
  type ChatMessageReportReason,
  type ChatPresenceRecord,
  type ChatUserSettingRecord,
  type GroupChatMessage,
} from '../types/guild';
import { PrimeFlickEmblem } from './PrimeFlickLogo';

const QUICK_EMOJIS = ['🔥', '👑', '🎯', '💥', '⚡', '🏆', '👏', '😂', '🤝', '❤️', '🫡', '🚀'];
const PRESENCE_ACTIVE_WINDOW_MS = 120_000;
const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;

function renderMessageTextWithMentions(text: string, mentions: ChatMentionTarget[]) {
  if (!text) return null;
  if (!mentions || mentions.length === 0) {
    return <span>{text}</span>;
  }

  const names = mentions
    .map((m) => `@${m.displayName}`)
    .sort((a, b) => b.length - a.length);
  const escaped = names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const regex = new RegExp(`(${escaped.join('|')})`, 'gi');
  const parts = text.split(regex);

  return (
    <>
      {parts.map((part, idx) => {
        const isMention = names.some((n) => n.toLowerCase() === part.toLowerCase());
        if (isMention) {
          return (
            <span
              key={idx}
              className="px-1 py-0.5 rounded bg-[#DC143C]/20 text-[#ff5a79] font-semibold"
            >
              {part}
            </span>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </>
  );
}

export function GroupChatPage() {
  const {
    user,
    authReady,
    signingIn,
    signInGoogle,
    isOwner,
    roleLabel,
    permissions,
    verifiedMember,
    userProfile,
    activeMembers,
    siteConfig,
    myNotifications,
    unreadNotificationsCount,
    setActivePage,
  } = useGuild();

  const accent = siteConfig.theme.accentColor || '#DC143C';
  const [messageLimit, setMessageLimit] = useState(50);
  const [messages, setMessages] = useState<GroupChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(true);
  const [chatError, setChatError] = useState<string | null>(null);

  const [chatSettings, setChatSettings] = useState<ChatGlobalSettings>(DEFAULT_CHAT_GLOBAL_SETTINGS);
  const [myChatSetting, setMyChatSetting] = useState<ChatUserSettingRecord | null>(null);
  const [presenceList, setPresenceList] = useState<ChatPresenceRecord[]>([]);

  const [draftText, setDraftText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [pendingMedia, setPendingMedia] = useState<{
    file: File;
    kind: 'image' | 'video';
    previewUrl: string;
  } | null>(null);

  const [replyTo, setReplyTo] = useState<{
    messageId: string;
    senderName: string;
    snippet: string;
  } | null>(null);

  const [editingMessageId, setEditingMessageId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');

  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showOnlineDrawer, setShowOnlineDrawer] = useState(false);
  const [showSettingsDrawer, setShowSettingsDrawer] = useState(false);
  const [showNotifDrawer, setShowNotifDrawer] = useState(false);
  const [lightboxImageUrl, setLightboxImageUrl] = useState<string | null>(null);

  // Report Message Modal
  const [reportingMessage, setReportingMessage] = useState<GroupChatMessage | null>(null);
  const [reportReason, setReportReason] = useState<ChatMessageReportReason>('Spam');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // @Mention autocomplete
  const [mentionQuery, setMentionQuery] = useState<string | null>(null);
  const [selectedMentions, setSelectedMentions] = useState<ChatMentionTarget[]>([]);

  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const videoInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const prevCountRef = useRef(0);

  const myDisplayName =
    verifiedMember?.ign ||
    userProfile?.freeFireProfile?.ign ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Member';

  const myAvatarUrl =
    verifiedMember?.avatarUrl ||
    userProfile?.freeFireProfile?.avatarUrl ||
    user?.photoURL ||
    null;

  const myChatRole = isOwner ? 'Owner' : verifiedMember?.role || roleLabel || 'Member';
  const canModerate = isOwner || permissions.moderateChat;
  const canPin = isOwner || (permissions.moderateChat && chatSettings.allowModeratorsPin);
  const canDeleteAny = isOwner || (permissions.moderateChat && chatSettings.allowModeratorsDelete);

  // Subscribe to messages, settings, self restrictions, and live presence
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      setLoadingMessages(false);
      return;
    }

    setLoadingMessages(true);
    setChatError(null);

    const unsubMsgs = subscribeGroupMessages(
      messageLimit,
      (list) => {
        setMessages(list);
        setLoadingMessages(false);
      },
      (err) => {
        setChatError(err.message);
        setLoadingMessages(false);
      }
    );

    const unsubSettings = subscribeChatSettings(
      (cfg) => setChatSettings(cfg),
      (err) => console.warn('Chat settings notice:', err.message)
    );

    const unsubSelfSetting = subscribeMyChatUserSetting(
      user.uid,
      (setting) => setMyChatSetting(setting),
      (err) => console.warn('Chat user setting notice:', err.message)
    );

    const unsubPresence = subscribeChatPresence(
      (list) => setPresenceList(list),
      (err) => console.warn('Chat presence notice:', err.message)
    );

    return () => {
      unsubMsgs();
      unsubSettings();
      unsubSelfSetting();
      unsubPresence();
    };
  }, [authReady, user, messageLimit]);

  // Real presence heartbeat every 30s while in PRIME FLICK CHAT
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;
    void heartbeatChatPresence({ displayName: myDisplayName, avatarUrl: myAvatarUrl });

    const interval = setInterval(() => {
      void heartbeatChatPresence({ displayName: myDisplayName, avatarUrl: myAvatarUrl });
    }, 30_000);

    return () => {
      clearInterval(interval);
      void removeChatPresence(user.uid);
    };
  }, [authReady, user, myDisplayName, myAvatarUrl]);

  // Scroll to bottom smoothly when new messages arrive
  useEffect(() => {
    if (messages.length > prevCountRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: prevCountRef.current === 0 ? 'auto' : 'smooth' });
    }
    prevCountRef.current = messages.length;
  }, [messages.length]);

  const nowMs = Date.now();
  const onlineMembers = useMemo(
    () =>
      presenceList.filter((p) => nowMs - (p.lastSeenAtMs || 0) <= PRESENCE_ACTIVE_WINDOW_MS),
    [presenceList, nowMs]
  );

  const pinnedMessages = useMemo(
    () => messages.filter((m) => m.pinned && !m.deleted),
    [messages]
  );

  const isMutedNow = useMemo(() => {
    if (!myChatSetting || isOwner) return false;
    if (!myChatSetting.muted) return false;
    if (typeof myChatSetting.mutedUntilMs === 'number' && myChatSetting.mutedUntilMs <= Date.now()) {
      return false;
    }
    return true;
  }, [myChatSetting, isOwner]);

  const isBannedNow = Boolean(myChatSetting?.chatBanned && !isOwner);
  const isDisabledGlobally = !chatSettings.chatEnabled && !isOwner;
  const cannotSend = isMutedNow || isBannedNow || isDisabledGlobally;

  // Mention candidates built from active roster + online presence + recent chat senders with valid UIDs
  const mentionCandidates = useMemo(() => {
    const byUid = new Map<string, ChatMentionTarget>();
    for (const p of onlineMembers) {
      if (p.uid && p.uid !== user?.uid) {
        byUid.set(p.uid, { uid: p.uid, displayName: p.displayName });
      }
    }
    for (const m of activeMembers) {
      if (m.userUid && m.userUid !== user?.uid && !byUid.has(m.userUid)) {
        byUid.set(m.userUid, { uid: m.userUid, displayName: m.ign });
      }
    }
    for (const msg of messages) {
      if (msg.senderUid && msg.senderUid !== user?.uid && !byUid.has(msg.senderUid)) {
        byUid.set(msg.senderUid, { uid: msg.senderUid, displayName: msg.senderName });
      }
    }
    return Array.from(byUid.values());
  }, [onlineMembers, activeMembers, messages, user?.uid]);

  const filteredMentionSuggestions = useMemo(() => {
    if (mentionQuery === null) return [];
    const q = mentionQuery.toLowerCase();
    return mentionCandidates
      .filter((c) => c.displayName.toLowerCase().includes(q))
      .slice(0, 6);
  }, [mentionQuery, mentionCandidates]);

  const handleDraftChange = (val: string) => {
    setDraftText(val);
    const match = val.match(/(?:^|\s)@([a-zA-Z0-9_.\-]{0,24})$/);
    if (match) {
      setMentionQuery(match[1]);
    } else {
      setMentionQuery(null);
    }
  };

  const insertMention = (candidate: ChatMentionTarget) => {
    const replaced = draftText.replace(/(?:^|\s)@[a-zA-Z0-9_.\-]{0,24}$/, (full) => {
      const leadingSpace = full.startsWith(' ') ? ' ' : '';
      return `${leadingSpace}@${candidate.displayName} `;
    });
    setDraftText(replaced);
    setSelectedMentions((prev) =>
      prev.some((m) => m.uid === candidate.uid) ? prev : [...prev, candidate]
    );
    setMentionQuery(null);
  };

  const handlePickMedia = (files: FileList | null, kind: 'image' | 'video') => {
    const file = files?.[0];
    setShowAttachMenu(false);
    if (!file) return;
    setChatError(null);

    if (kind === 'image') {
      if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type.toLowerCase())) {
        setChatError('Only JPG, PNG, or WEBP photos are allowed.');
        return;
      }
      if (file.size > 4 * 1024 * 1024) {
        setChatError('Photo size must be 4 MB or smaller.');
        return;
      }
    } else {
      if (!['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type.toLowerCase())) {
        setChatError('Only MP4, WEBM, or MOV videos are allowed.');
        return;
      }
      if (file.size > 15 * 1024 * 1024) {
        setChatError('Video size must be 15 MB or smaller.');
        return;
      }
    }

    if (pendingMedia) URL.revokeObjectURL(pendingMedia.previewUrl);
    setPendingMedia({
      file,
      kind,
      previewUrl: URL.createObjectURL(file),
    });
  };

  const clearPendingMedia = () => {
    if (pendingMedia) URL.revokeObjectURL(pendingMedia.previewUrl);
    setPendingMedia(null);
  };

  const handleSend = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!user || !user.emailVerified || sending || cannotSend) return;

    const clean = draftText.trim();
    if (!clean && !pendingMedia) return;

    if (pendingMedia && !chatSettings.attachmentsEnabled && !isOwner) {
      setChatError('Chat attachments are currently disabled by leadership.');
      return;
    }

    // Check blocked words clearly before sending if configured
    if (!isOwner && chatSettings.blockedWords.length > 0 && clean) {
      const lower = clean.toLowerCase();
      const hit = chatSettings.blockedWords.find((w) => w.trim() && lower.includes(w.trim().toLowerCase()));
      if (hit) {
        setChatError(`Message contains a blocked term ("${hit}"). Please edit your message.`);
        return;
      }
    }

    setSending(true);
    setChatError(null);
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    try {
      let attachmentUrl: string | null = null;
      let attachmentType: 'image' | 'video' | null = null;
      let attachmentName: string | null = null;

      if (pendingMedia) {
        setUploadProgress(0);
        const uploaded = await uploadChatMediaFile({
          file: pendingMedia.file,
          messageId,
          onProgress: (pct) => setUploadProgress(pct),
        });
        attachmentUrl = uploaded.url;
        attachmentType = uploaded.type;
        attachmentName = uploaded.name;
      }

      const activeMentions = selectedMentions.filter((m) =>
        clean.toLowerCase().includes(`@${m.displayName.toLowerCase()}`)
      );

      const recentMyTexts = messages
        .filter((m) => m.senderUid === user.uid && !m.deleted)
        .slice(-5)
        .map((m) => m.text);

      await sendGroupMessage({
        messageId,
        senderName: myDisplayName,
        senderPlayerUid: verifiedMember?.uid || userProfile?.freeFireProfile?.uid || null,
        senderAvatarUrl: myAvatarUrl,
        senderRole: myChatRole,
        text: clean,
        attachmentUrl,
        attachmentType,
        attachmentName,
        replyTo,
        mentions: activeMentions,
        recentTexts: recentMyTexts,
        chatSettings,
      });

      setDraftText('');
      setSelectedMentions([]);
      setReplyTo(null);
      clearPendingMedia();
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not send message.');
    } finally {
      setSending(false);
      setUploadProgress(null);
    }
  };

  const handleSaveEdit = async (msgId: string) => {
    const clean = editDraft.trim();
    if (!clean) return;
    try {
      await editGroupMessage({ messageId: msgId, nextText: clean, mentions: [] });
      setEditingMessageId(null);
      setEditDraft('');
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to edit message.');
    }
  };

  const handleDeleteMsg = async (msgId: string) => {
    try {
      await softDeleteGroupMessage(msgId);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to delete message.');
    }
  };

  const handleTogglePin = async (msg: GroupChatMessage) => {
    try {
      await togglePinGroupMessage(msg.id, !msg.pinned);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to update pin.');
    }
  };

  const handleReportMessageSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingMessage || submittingReport) return;
    setSubmittingReport(true);
    try {
      await reportChatMessage({
        message: reportingMessage,
        reason: reportReason,
        details: reportDetails,
        reporterName: myDisplayName,
      });
      setReportingMessage(null);
      setReportDetails('');
      setToastMsg('Message reported privately to Owner & Moderators.');
      setTimeout(() => setToastMsg(null), 4000);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to report message.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleTogglePref = async (key: 'mentionsMuted' | 'compactMode') => {
    if (!user) return;
    try {
      await updateMyChatPreferences({
        displayName: myDisplayName,
        mentionsMuted:
          key === 'mentionsMuted' ? !(myChatSetting?.mentionsMuted ?? false) : Boolean(myChatSetting?.mentionsMuted),
        compactMode:
          key === 'compactMode' ? !(myChatSetting?.compactMode ?? false) : Boolean(myChatSetting?.compactMode),
        existing: myChatSetting,
      });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Failed to update preferences.');
    }
  };

  if (!user) {
    return (
      <div className="rounded-2xl bg-zinc-50 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] p-8 text-center space-y-4">
        <PrimeFlickEmblem size={48} customUrl={siteConfig.branding.logoUrl || null} className="mx-auto" />
        <h1 className="text-2xl font-bold text-zinc-900 dark:text-white">PRIME FLICK CHAT</h1>
        <p className="text-sm text-zinc-600 dark:text-[#A1A1AA] max-w-md mx-auto">
          Join the real-time guild squad chat, share clips and screenshots, mention teammates, and stay updated.
        </p>
        <button
          type="button"
          disabled={signingIn}
          onClick={signInGoogle}
          style={{ backgroundColor: accent }}
          className="min-h-[44px] px-5 py-2.5 rounded-xl text-white text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          {signingIn ? <Loader2 className="w-4 h-4 animate-spin" /> : <LogIn className="w-4 h-4" />}
          <span>{signingIn ? 'Signing in...' : 'Google Sign-In to Chat'}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-[calc(100vh-8.5rem)] min-h-[540px] rounded-2xl bg-zinc-50 dark:bg-[#171717] border border-zinc-200 dark:border-[#3A3A3A] overflow-hidden relative">
      {/* Header */}
      <div className="px-4 py-3 bg-white dark:bg-[#212121] border-b border-zinc-200 dark:border-[#3A3A3A] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <PrimeFlickEmblem size={32} customUrl={siteConfig.branding.logoUrl || null} />
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-zinc-900 dark:text-white truncate">
              PRIME FLICK CHAT
            </h1>
            <p className="text-[11px] text-zinc-500 dark:text-[#A1A1AA] truncate">
              Real-time guild & squad room
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowOnlineDrawer((v) => !v);
              setShowNotifDrawer(false);
              setShowSettingsDrawer(false);
            }}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] text-xs font-semibold text-zinc-800 dark:text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400" />
            <Users className="w-3.5 h-3.5" />
            <span className="font-mono-tabular">{onlineMembers.length}</span>
            <span className="hidden sm:inline">Online Members</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setShowNotifDrawer((v) => !v);
              setShowOnlineDrawer(false);
              setShowSettingsDrawer(false);
            }}
            aria-label="Notifications"
            className="relative min-w-[40px] min-h-[40px] rounded-xl bg-zinc-100 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-center text-zinc-700 dark:text-zinc-200 cursor-pointer"
          >
            <Bell className="w-4 h-4" />
            {unreadNotificationsCount > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#DC143C] text-white text-[10px] font-bold flex items-center justify-center font-mono-tabular">
                {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowSettingsDrawer((v) => !v);
              setShowOnlineDrawer(false);
              setShowNotifDrawer(false);
            }}
            aria-label="Chat Settings"
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] text-xs font-semibold text-zinc-700 dark:text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Settings className="w-4 h-4" />
            <span className="hidden sm:inline">Chat Settings</span>
          </button>
        </div>
      </div>

      {/* Drawers: Online Members / Notifications / Chat Settings */}
      {showOnlineDrawer && (
        <div className="px-4 py-3 bg-zinc-100 dark:bg-[#212121] border-b border-zinc-200 dark:border-[#3A3A3A] max-h-48 overflow-y-auto">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-[#A1A1AA]">
              Active in Chat ({onlineMembers.length})
            </span>
            <button type="button" onClick={() => setShowOnlineDrawer(false)} className="text-xs text-zinc-400 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          {onlineMembers.length === 0 ? (
            <p className="text-xs text-zinc-500">Connecting presence...</p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {onlineMembers.map((p) => (
                <div
                  key={p.uid}
                  className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] flex items-center gap-2 text-xs text-zinc-900 dark:text-white"
                >
                  <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  <span>{p.displayName}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showNotifDrawer && (
        <div className="px-4 py-3 bg-zinc-100 dark:bg-[#212121] border-b border-zinc-200 dark:border-[#3A3A3A] max-h-64 overflow-y-auto space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-[#A1A1AA]">
              Notifications ({myNotifications.length})
            </span>
            <div className="flex items-center gap-3">
              {unreadNotificationsCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllChatNotificationsRead(myNotifications)}
                  className="text-[11px] font-semibold text-[#DC143C] hover:underline cursor-pointer"
                >
                  Mark all read
                </button>
              )}
              <button type="button" onClick={() => setShowNotifDrawer(false)} className="text-zinc-400 hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
          {myNotifications.length === 0 ? (
            <p className="text-xs text-zinc-500">No @mentions or report reply notifications yet.</p>
          ) : (
            myNotifications.slice(0, 15).map((n) => (
              <div
                key={n.id}
                onClick={() => {
                  if (!n.read) void markChatNotificationRead(n.id);
                  if (n.type === 'report_reply') setActivePage('my_reports');
                }}
                className={`p-2.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                  n.read
                    ? 'bg-white/60 dark:bg-[#303030]/60 border-zinc-200 dark:border-[#3A3A3A] text-zinc-500'
                    : 'bg-white dark:bg-[#303030] border-[#DC143C]/50 text-zinc-900 dark:text-white'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span>{n.title}</span>
                  <span className="text-[10px] text-zinc-400">{formatTimestampLabel(n.createdAt)}</span>
                </div>
                <p className="mt-0.5 text-zinc-600 dark:text-zinc-300 line-clamp-2">{n.body}</p>
              </div>
            ))
          )}
        </div>
      )}

      {showSettingsDrawer && (
        <div className="px-4 py-3 bg-zinc-100 dark:bg-[#212121] border-b border-zinc-200 dark:border-[#3A3A3A] space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-500 dark:text-[#A1A1AA]">
              Chat Preferences
            </span>
            <button type="button" onClick={() => setShowSettingsDrawer(false)} className="text-zinc-400 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(myChatSetting?.mentionsMuted)}
                onChange={() => void handleTogglePref('mentionsMuted')}
                className="accent-[#DC143C]"
              />
              <span>Mute @mention alerts</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-zinc-800 dark:text-zinc-200 cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(myChatSetting?.compactMode)}
                onChange={() => void handleTogglePref('compactMode')}
                className="accent-[#DC143C]"
              />
              <span>Compact message spacing</span>
            </label>
            {canModerate && (
              <button
                type="button"
                onClick={() => setActivePage('admin')}
                className="ml-auto text-xs font-semibold text-[#DC143C] hover:underline cursor-pointer"
              >
                Open Control Center Chat Moderation
              </button>
            )}
          </div>
        </div>
      )}

      {/* Pinned Messages Banner */}
      {pinnedMessages.length > 0 && (
        <div className="px-4 py-2 bg-[#DC143C]/10 border-b border-[#DC143C]/25 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <Pin className="w-3.5 h-3.5 shrink-0 text-[#DC143C]" />
            <span className="font-semibold text-[#DC143C] shrink-0">Pinned:</span>
            <span className="truncate text-zinc-900 dark:text-white">
              <strong>{pinnedMessages[pinnedMessages.length - 1].senderName}:</strong>{' '}
              {pinnedMessages[pinnedMessages.length - 1].text || '[Media]'}
            </span>
          </div>
          {canPin && (
            <button
              type="button"
              onClick={() => void handleTogglePin(pinnedMessages[pinnedMessages.length - 1])}
              className="text-[11px] font-semibold text-[#DC143C] hover:underline shrink-0 cursor-pointer"
            >
              Unpin
            </button>
          )}
        </div>
      )}

      {/* Welcome Banner / Toast */}
      {chatSettings.welcomeBanner && (
        <div className="px-4 py-1.5 bg-zinc-200/50 dark:bg-[#212121]/70 border-b border-zinc-200 dark:border-[#3A3A3A] text-[11px] text-zinc-600 dark:text-[#A1A1AA] truncate">
          {chatSettings.welcomeBanner}
        </div>
      )}
      {toastMsg && (
        <div className="px-4 py-2 bg-emerald-500/15 border-b border-emerald-500/30 text-xs text-emerald-400 flex items-center gap-2">
          <Check className="w-3.5 h-3.5" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Message Feed */}
      <div className="flex-1 overflow-y-auto px-3 sm:px-5 py-4 space-y-3">
        {messages.length >= messageLimit && (
          <div className="text-center pb-2">
            <button
              type="button"
              onClick={() => setMessageLimit((n) => n + 40)}
              className="px-3.5 py-1.5 rounded-xl bg-zinc-200 dark:bg-[#303030] text-xs font-semibold text-zinc-700 dark:text-zinc-200 hover:border-[#DC143C] border border-transparent inline-flex items-center gap-1 cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5" />
              <span>Load older messages</span>
            </button>
          </div>
        )}

        {loadingMessages ? (
          <div className="py-16 flex items-center justify-center gap-2 text-sm text-zinc-500 dark:text-[#A1A1AA]">
            <Loader2 className="w-4 h-4 animate-spin" style={{ color: accent }} />
            <span>Loading chat messages...</span>
          </div>
        ) : messages.length === 0 ? (
          <div className="py-16 text-center space-y-1.5">
            <p className="text-sm font-semibold text-zinc-900 dark:text-white">No messages yet</p>
            <p className="text-xs text-zinc-500 dark:text-[#A1A1AA]">
              Start the conversation with your PRIME FLICK squad!
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const isOwn = msg.senderUid === user.uid;
            const createdMs = msg.createdAtMs || getTimeMs(msg.createdAt);
            const withinEditWindow =
              createdMs > 0 && Date.now() - createdMs <= MESSAGE_EDIT_WINDOW_MS;
            const canEditThis = isOwn && !msg.deleted && withinEditWindow;
            const canDeleteThis = !msg.deleted && (isOwn || canDeleteAny);
            const avatarSrc = msg.senderAvatarUrl ? resolvePublicAssetUrl(msg.senderAvatarUrl) : null;

            return (
              <div
                key={msg.id}
                className={`flex gap-2.5 ${isOwn ? 'flex-row-reverse' : 'flex-row'} ${
                  myChatSetting?.compactMode ? 'py-0.5' : 'py-1'
                }`}
              >
                {avatarSrc ? (
                  <img
                    src={avatarSrc}
                    alt={msg.senderName}
                    referrerPolicy="no-referrer"
                    className="w-8 h-8 aspect-square rounded-xl object-contain object-center shrink-0 border border-zinc-300 dark:border-[#3A3A3A] bg-black"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-xl bg-zinc-200 dark:bg-[#303030] border border-zinc-300 dark:border-[#3A3A3A] flex items-center justify-center shrink-0">
                    <PrimeFlickEmblem size={18} customUrl={siteConfig.branding.logoUrl || null} />
                  </div>
                )}

                <div className={`max-w-[82%] sm:max-w-[70%] space-y-1 ${isOwn ? 'items-end' : 'items-start'} flex flex-col`}>
                  <div className={`flex flex-wrap items-center gap-1.5 text-[11px] ${isOwn ? 'flex-row-reverse' : ''}`}>
                    <span className="font-bold text-zinc-900 dark:text-white">{msg.senderName}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${
                        msg.senderRole === 'Owner'
                          ? 'bg-[#DC143C] text-white'
                          : 'bg-zinc-200 dark:bg-[#303030] text-zinc-700 dark:text-zinc-300'
                      }`}
                    >
                      {msg.senderRole}
                    </span>
                    <span className="text-zinc-400 font-mono-tabular">
                      {formatTimestampLabel(msg.createdAt || msg.createdAtMs)}
                    </span>
                    {msg.edited && !msg.deleted && (
                      <span className="text-[10px] italic text-zinc-400">(edited)</span>
                    )}
                    {msg.pinned && !msg.deleted && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#DC143C]">
                        <Pin className="w-2.5 h-2.5" /> Pinned
                      </span>
                    )}
                  </div>

                  <div
                    className={`rounded-2xl px-3.5 py-2.5 text-sm border ${
                      msg.deleted
                        ? 'bg-zinc-200/50 dark:bg-[#212121] border-zinc-300 dark:border-[#3A3A3A] italic text-zinc-500'
                        : isOwn
                          ? 'bg-[#DC143C]/15 dark:bg-[#DC143C]/20 border-[#DC143C]/40 text-zinc-900 dark:text-white'
                          : 'bg-white dark:bg-[#303030] border-zinc-200 dark:border-[#3A3A3A] text-zinc-900 dark:text-white'
                    }`}
                  >
                    {msg.replyToSnippet && !msg.deleted && (
                      <div className="mb-2 pl-2.5 border-l-2 border-[#DC143C] text-xs text-zinc-500 dark:text-zinc-300">
                        <div className="font-semibold">{msg.replyToSenderName}</div>
                        <div className="truncate max-w-[240px]">{msg.replyToSnippet}</div>
                      </div>
                    )}

                    {editingMessageId === msg.id ? (
                      <div className="space-y-2 min-w-[210px]">
                        <input
                          type="text"
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#212121] border border-zinc-300 dark:border-[#3A3A3A] text-sm"
                        />
                        <div className="flex justify-end gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() => setEditingMessageId(null)}
                            className="px-2.5 py-1 rounded bg-zinc-700 text-white cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleSaveEdit(msg.id)}
                            className="px-2.5 py-1 rounded bg-[#DC143C] text-white cursor-pointer"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        {msg.text && (
                          <div className="whitespace-pre-wrap break-words leading-relaxed">
                            {renderMessageTextWithMentions(msg.text, msg.mentions)}
                          </div>
                        )}
                        {!msg.deleted && msg.attachmentUrl && msg.attachmentType === 'image' && (
                          <img
                            src={msg.attachmentUrl}
                            alt={msg.attachmentName || 'Chat attachment'}
                            onClick={() => setLightboxImageUrl(msg.attachmentUrl)}
                            className="mt-2 max-h-64 rounded-xl object-cover border border-black/30 cursor-pointer"
                          />
                        )}
                        {!msg.deleted && msg.attachmentUrl && msg.attachmentType === 'video' && (
                          <video
                            src={msg.attachmentUrl}
                            controls
                            className="mt-2 max-h-64 w-full rounded-xl bg-black border border-black/30"
                          />
                        )}
                      </>
                    )}
                  </div>

                  {/* Message Quick Actions */}
                  {!msg.deleted && (
                    <div className="flex flex-wrap items-center gap-1 text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                      <button
                        type="button"
                        onClick={() =>
                          setReplyTo({
                            messageId: msg.id,
                            senderName: msg.senderName,
                            snippet: msg.text || '[Media attachment]',
                          })
                        }
                        className="px-2 py-1 rounded-lg hover:bg-zinc-200 dark:hover:bg-[#303030] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Reply className="w-3 h-3" />
                        <span>Reply</span>
                      </button>

                      {canEditThis && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMessageId(msg.id);
                            setEditDraft(msg.text);
                          }}
                          className="px-2 py-1 rounded-lg hover:bg-zinc-200 dark:hover:bg-[#303030] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                      )}

                      {canPin && (
                        <button
                          type="button"
                          onClick={() => void handleTogglePin(msg)}
                          className="px-2 py-1 rounded-lg hover:bg-zinc-200 dark:hover:bg-[#303030] inline-flex items-center gap-1 cursor-pointer"
                        >
                          {msg.pinned ? <PinOff className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
                          <span>{msg.pinned ? 'Unpin' : 'Pin'}</span>
                        </button>
                      )}

                      {canDeleteThis && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteMsg(msg.id)}
                          className="px-2 py-1 rounded-lg hover:bg-red-500/15 hover:text-red-400 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>Delete</span>
                        </button>
                      )}

                      {!isOwn && (
                        <button
                          type="button"
                          onClick={() => {
                            setReportingMessage(msg);
                            setReportReason('Spam');
                            setReportDetails('');
                          }}
                          className="px-2 py-1 rounded-lg hover:bg-amber-500/15 hover:text-amber-400 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Flag className="w-3 h-3" />
                          <span>Report</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
        <div ref={messagesEndRef} />
      </div>

      {/* Restrictions / Errors */}
      {cannotSend && (
        <div className="px-4 py-2.5 bg-red-500/15 border-t border-red-500/30 text-xs text-red-300 flex items-center gap-2">
          {isBannedNow ? (
            <Lock className="w-4 h-4 shrink-0" />
          ) : (
            <MessageSquareOff className="w-4 h-4 shrink-0" />
          )}
          <span>
            {isDisabledGlobally
              ? 'Group chat is temporarily paused by Guild Leadership.'
              : isBannedNow
                ? `You are banned from PRIME FLICK Chat.${myChatSetting?.moderationReason ? ` Reason: ${myChatSetting.moderationReason}` : ''}`
                : `You are currently muted in chat.${myChatSetting?.moderationReason ? ` Reason: ${myChatSetting.moderationReason}` : ''}`}
          </span>
        </div>
      )}

      {chatError && (
        <div className="px-4 py-2 bg-red-500/10 border-t border-red-500/30 text-xs text-red-400 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{chatError}</span>
          </span>
          <button type="button" onClick={() => setChatError(null)} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Composer */}
      <div className="p-3 bg-white dark:bg-[#212121] border-t border-zinc-200 dark:border-[#3A3A3A] space-y-2 relative">
        {/* @Mention Autocomplete */}
        {mentionQuery !== null && filteredMentionSuggestions.length > 0 && (
          <div className="rounded-xl bg-zinc-900 border border-[#3A3A3A] shadow-xl p-1.5 space-y-1 max-h-44 overflow-y-auto">
            {filteredMentionSuggestions.map((cand) => (
              <button
                key={cand.uid}
                type="button"
                onClick={() => insertMention(cand)}
                className="w-full px-3 py-2 rounded-lg text-left text-xs text-white hover:bg-[#DC143C]/20 flex items-center justify-between cursor-pointer"
              >
                <span className="font-semibold">@{cand.displayName}</span>
                <span className="text-[10px] text-zinc-400">Mention</span>
              </button>
            ))}
          </div>
        )}

        {/* Reply Strip */}
        {replyTo && (
          <div className="px-3 py-2 rounded-xl bg-zinc-100 dark:bg-[#303030] border-l-2 border-[#DC143C] flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <span className="font-semibold text-zinc-900 dark:text-white">
                Replying to {replyTo.senderName}:
              </span>{' '}
              <span className="text-zinc-500 dark:text-[#A1A1AA] truncate">{replyTo.snippet}</span>
            </div>
            <button type="button" onClick={() => setReplyTo(null)} className="text-zinc-400 hover:text-white cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Pending Media Preview */}
        {pendingMedia && (
          <div className="px-3 py-2.5 rounded-xl bg-zinc-100 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                {pendingMedia.kind === 'image' ? (
                  <img
                    src={pendingMedia.previewUrl}
                    alt="Attachment preview"
                    className="w-14 h-14 rounded-lg object-cover border border-black/30 shrink-0"
                  />
                ) : (
                  <video
                    src={pendingMedia.previewUrl}
                    controls
                    className="w-24 h-14 rounded-lg object-cover bg-black border border-black/30 shrink-0"
                  />
                )}
                <div className="min-w-0 text-xs space-y-0.5">
                  <div className="font-semibold text-zinc-900 dark:text-white truncate">
                    {pendingMedia.file.name}
                  </div>
                  <div className="font-mono-tabular text-[11px] text-zinc-500 dark:text-[#A1A1AA]">
                    {uploadProgress !== null
                      ? `Uploading ${uploadProgress}%...`
                      : `${pendingMedia.kind === 'image' ? 'Image' : 'Video'} · ${(pendingMedia.file.size / (1024 * 1024)).toFixed(2)} MB · Ready to send`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={sending}
                onClick={clearPendingMedia}
                aria-label="Remove attachment"
                className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-red-400 cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {uploadProgress !== null && (
              <div className="w-full h-1.5 rounded-full bg-zinc-300 dark:bg-zinc-800 overflow-hidden">
                <div
                  className="h-full bg-[#DC143C] transition-all duration-150"
                  style={{ width: `${Math.min(100, Math.max(4, uploadProgress))}%` }}
                />
              </div>
            )}
          </div>
        )}

        {showEmojiPicker && (
          <div className="p-2 rounded-xl bg-zinc-100 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] flex flex-wrap gap-1.5">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => {
                  setDraftText((prev) => prev + emoji);
                  setShowEmojiPicker(false);
                }}
                className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-zinc-200 dark:hover:bg-[#212121] text-lg cursor-pointer"
              >
                {emoji}
              </button>
            ))}
          </div>
        )}

        <form onSubmit={handleSend} className="flex items-center gap-2">
          <input
            ref={photoInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              handlePickMedia(e.target.files, 'image');
              e.target.value = '';
            }}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            className="hidden"
            onChange={(e) => {
              handlePickMedia(e.target.files, 'video');
              e.target.value = '';
            }}
          />

          <div className="relative">
            <button
              type="button"
              disabled={cannotSend || (!chatSettings.attachmentsEnabled && !isOwner)}
              onClick={() => {
                setShowAttachMenu((v) => !v);
                setShowEmojiPicker(false);
              }}
              aria-label="Attach photo or video"
              className="min-w-[44px] min-h-[44px] rounded-xl bg-zinc-100 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:border-[#DC143C] disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-5 h-5" />
            </button>

            {showAttachMenu && (
              <div className="absolute bottom-14 left-0 z-20 w-44 rounded-xl bg-zinc-900 border border-[#3A3A3A] shadow-xl p-1.5 space-y-1">
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  className="w-full px-3 py-2.5 rounded-lg text-left text-xs text-white hover:bg-[#DC143C]/20 flex items-center gap-2 cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 text-[#DC143C]" />
                  <span>Photo (max 4MB)</span>
                </button>
                <button
                  type="button"
                  onClick={() => videoInputRef.current?.click()}
                  className="w-full px-3 py-2.5 rounded-lg text-left text-xs text-white hover:bg-[#DC143C]/20 flex items-center gap-2 cursor-pointer"
                >
                  <Video className="w-4 h-4 text-[#DC143C]" />
                  <span>Video (max 15MB)</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={cannotSend}
            onClick={() => {
              setShowEmojiPicker((v) => !v);
              setShowAttachMenu(false);
            }}
            aria-label="Emoji picker"
            className="min-w-[44px] min-h-[44px] rounded-xl bg-zinc-100 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] flex items-center justify-center text-zinc-700 dark:text-zinc-200 hover:border-[#DC143C] disabled:opacity-40 cursor-pointer"
          >
            <Smile className="w-5 h-5" />
          </button>

          <input
            type="text"
            maxLength={2000}
            disabled={cannotSend || sending}
            value={draftText}
            onChange={(e) => handleDraftChange(e.target.value)}
            placeholder={cannotSend ? 'Messaging disabled' : 'Message PRIME FLICK Chat (type @ to mention)...'}
            className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-zinc-100 dark:bg-[#303030] border border-zinc-200 dark:border-[#3A3A3A] text-sm text-zinc-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#DC143C] disabled:opacity-50"
          />

          <button
            type="submit"
            disabled={cannotSend || sending || (!draftText.trim() && !pendingMedia)}
            style={{ backgroundColor: accent }}
            aria-label="Send message"
            className="min-w-[44px] min-h-[44px] px-4 rounded-xl text-white flex items-center justify-center gap-1.5 font-semibold text-xs disabled:opacity-40 cursor-pointer shrink-0"
          >
            {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>

      {/* Report Message Modal */}
      {reportingMessage && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <form
            onSubmit={handleReportMessageSubmit}
            className="w-full max-w-md rounded-2xl bg-zinc-900 border border-[#3A3A3A] p-6 space-y-4 text-white"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 font-bold text-base">
                <ShieldAlert className="w-5 h-5 text-[#DC143C]" />
                <span>Report Chat Message</span>
              </div>
              <button
                type="button"
                onClick={() => setReportingMessage(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="rounded-xl bg-[#212121] border border-[#3A3A3A] p-3 text-xs text-zinc-300">
              <div className="font-semibold text-white mb-1">{reportingMessage.senderName}</div>
              <div className="line-clamp-3">{reportingMessage.text || '[Media message]'}</div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">Reason *</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value as ChatMessageReportReason)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-sm text-white"
              >
                {CHAT_MESSAGE_REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                Additional Details (Optional)
              </label>
              <textarea
                rows={3}
                maxLength={600}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value)}
                placeholder="Context for Owner / Moderator..."
                className="w-full px-3 py-2 rounded-xl bg-[#212121] border border-[#3A3A3A] text-sm text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setReportingMessage(null)}
                className="min-h-[42px] px-4 rounded-xl bg-[#303030] text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReport}
                style={{ backgroundColor: accent }}
                className="min-h-[42px] px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {submittingReport && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Submit Report</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Image Lightbox */}
      {lightboxImageUrl && (
        <div
          onClick={() => setLightboxImageUrl(null)}
          className="fixed inset-0 z-50 bg-black/85 flex items-center justify-center p-4 cursor-pointer"
        >
          <img
            src={lightboxImageUrl}
            alt="Full preview"
            className="max-w-full max-h-[85vh] rounded-2xl object-contain"
          />
        </div>
      )}
    </div>
  );
}
