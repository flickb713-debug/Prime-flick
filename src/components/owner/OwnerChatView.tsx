import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ImagePlus,
  Loader2,
  Maximize2,
  MessageSquareText,
  Minimize2,
  Send,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { useGuild } from '../../context/GuildContext';
import { buildApiUrl, parseApiJsonResponse, resolvePublicAssetUrl } from '../../lib/apiConfig';
import {
  appendOwnerChatRecord,
  executeOwnerAiProposal,
  sendOwnerAiCommand,
  type OwnerChatImageAttachment,
} from '../../lib/guildService';
import type { OwnerAiExecuteResponse, OwnerAiProposal } from '../../types/guild';
import { PrimeFlickEmblem } from '../PrimeFlickLogo';

function GroqAssistantAvatar({
  size = 32,
  avatarUrl,
  logoUrl,
  highlight = false,
}: {
  size?: number;
  avatarUrl?: string | null;
  logoUrl?: string | null;
  highlight?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatarUrl]);

  if (avatarUrl && !failed) {
    return (
      <img
        src={avatarUrl}
        alt="PRIME FLICK AI Profile Avatar"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        style={{ width: size, height: size }}
        className={`rounded-xl object-contain object-center shrink-0 bg-[#171717] border ${
          highlight ? 'border-[#DC143C]/60' : 'border-[#3A3A3A]'
        }`}
      />
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className={`rounded-xl bg-[#303030] border flex items-center justify-center shrink-0 p-1 ${
        highlight ? 'border-[#DC143C]/50' : 'border-[#3A3A3A]'
      }`}
    >
      <PrimeFlickEmblem size={Math.max(18, size - 8)} customUrl={logoUrl || null} />
    </div>
  );
}

const QUICK_COMMANDS = [
  'Show me all pending player requests',
  'Show website health status',
  'Check for duplicate UIDs',
  'Show current leaderboard',
  'Switch website theme to black and crimson',
];

const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

interface StagedImage {
  fileName: string;
  fileSizeBytes: number;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  fullDataUrl: string;
  base64Payload: string;
  previewThumbnailDataUrl: string | null;
}

function normalizeMimeType(file: File): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  const rawType = file.type.trim().toLowerCase();
  if (rawType === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_MIME_TYPES.has(rawType)) {
    return rawType as 'image/jpeg' | 'image/png' | 'image/webp';
  }
  const lowerName = file.name.trim().toLowerCase();
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  return null;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Failed to read selected image file.'));
      }
    };
    reader.onerror = () => reject(new Error('Unable to read the selected image file.'));
    reader.readAsDataURL(file);
  });
}

function createCompactThumbnail(dataUrl: string): Promise<string | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 720;
        let w = img.naturalWidth || img.width;
        let h = img.naturalHeight || img.height;
        if (!w || !h) {
          resolve(null);
          return;
        }
        if (w > maxSide || h > maxSide) {
          const ratio = Math.min(maxSide / w, maxSide / h);
          w = Math.max(1, Math.round(w * ratio));
          h = Math.max(1, Math.round(h * ratio));
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        for (const quality of [0.8, 0.65, 0.48]) {
          const candidate = canvas.toDataURL('image/jpeg', quality);
          if (candidate.length <= 220000) {
            resolve(candidate);
            return;
          }
        }
        resolve(null);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function OwnerChatView() {
  const { ownerChatMessages, verifiedMember, userProfile, siteConfig } = useGuild();
  const rawAvatar = verifiedMember?.avatarUrl || userProfile?.freeFireProfile?.avatarUrl || null;
  const groqAvatarUrl = rawAvatar ? resolvePublicAssetUrl(rawAvatar) : null;
  const fallbackLogoUrl = siteConfig.branding.logoUrl || null;
  const [prompt, setPrompt] = useState('');
  const [stagedImage, setStagedImage] = useState<StagedImage | null>(null);
  const [sending, setSending] = useState(false);
  const [sendingMode, setSendingMode] = useState<'text' | 'vision'>('text');
  const [executing, setExecuting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [fullscreen, setFullscreen] = useState(false);

  const [pendingProposal, setPendingProposal] = useState<{
    aiMessage: string;
    proposal: OwnerAiProposal;
  } | null>(null);

  const [lastReceipt, setLastReceipt] = useState<OwnerAiExecuteResponse | null>(null);
  const [groqConfigured, setGroqConfigured] = useState<boolean | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    const checkGroqHealth = async () => {
      try {
        const resp = await fetch(buildApiUrl('/api/health'));
        if (!resp.ok) return;
        const data = await parseApiJsonResponse<{ ok?: boolean; hasGroqKey?: boolean }>(resp);
        if (active && typeof data.hasGroqKey === 'boolean') {
          setGroqConfigured(data.hasGroqKey);
        }
      } catch {
        // Ignore network errors during background health probe
      }
    };
    void checkGroqHealth();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [
    ownerChatMessages.length,
    sending,
    executing,
    pendingProposal,
    lastReceipt,
    fullscreen,
    stagedImage,
  ]);

  const recentHistoryContext = useMemo(() => {
    return ownerChatMessages
      .slice(-6)
      .map((m) => `${m.role === 'user' ? 'Owner' : 'AI'}: ${m.content.slice(0, 280)}`)
      .join('\n');
  }, [ownerChatMessages]);

  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setErrorMsg(null);

    const mime = normalizeMimeType(file);
    if (!mime) {
      setErrorMsg(
        `Unsupported file format (${file.type || file.name}). Please upload a JPG, JPEG, PNG, or WEBP photo.`
      );
      return;
    }

    if (file.size <= 0) {
      setErrorMsg('Selected image file is empty.');
      return;
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg(
        `Photo size (${formatBytes(file.size)}) exceeds the 4.00 MB limit. Please select a smaller image.`
      );
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const commaIdx = dataUrl.indexOf(',');
      const base64Payload = commaIdx !== -1 ? dataUrl.slice(commaIdx + 1).trim() : '';
      if (!base64Payload) {
        throw new Error('Could not decode selected image data.');
      }
      const thumb = await createCompactThumbnail(dataUrl);
      setStagedImage({
        fileName: file.name || 'photo',
        fileSizeBytes: file.size,
        mimeType: mime,
        fullDataUrl: dataUrl,
        base64Payload,
        previewThumbnailDataUrl: thumb,
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to attach selected photo.');
    }
  };

  const submitPrompt = async (customText?: string) => {
    const text = (customText ?? prompt).trim();
    const activeAttachment: OwnerChatImageAttachment | null = stagedImage
      ? {
          imageBase64: stagedImage.base64Payload,
          mimeType: stagedImage.mimeType,
          previewThumbnailDataUrl: stagedImage.previewThumbnailDataUrl,
        }
      : null;

    if ((!text && !activeAttachment) || sending || executing) return;

    if (!customText) setPrompt('');
    const previousStaged = stagedImage;
    setStagedImage(null);
    setErrorMsg(null);
    setLastReceipt(null);
    setPendingProposal(null);
    setSendingMode(activeAttachment ? 'vision' : 'text');
    setSending(true);

    try {
      const res = await sendOwnerAiCommand(text, recentHistoryContext, activeAttachment);
      if (res.mode === 'confirm_required' && res.proposal) {
        setPendingProposal({
          aiMessage: res.reply,
          proposal: res.proposal,
        });
      }
    } catch (err) {
      if (previousStaged && !customText) {
        setStagedImage(previousStaged);
      }
      if (text && !customText) {
        setPrompt(text);
      }
      setErrorMsg(
        err instanceof Error ? err.message : 'Groq AI command failed to process.'
      );
    } finally {
      setSending(false);
    }
  };

  const handleConfirmProposal = async () => {
    if (!pendingProposal || executing) return;
    setExecuting(true);
    setErrorMsg(null);
    try {
      const result = await executeOwnerAiProposal(pendingProposal.proposal);
      setPendingProposal(null);
      setLastReceipt(result);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to execute confirmed action.'
      );
    } finally {
      setExecuting(false);
    }
  };

  const handleCancelProposal = async () => {
    if (!pendingProposal || executing) return;
    const targetTitle = pendingProposal.proposal.title;
    setPendingProposal(null);
    await appendOwnerChatRecord(
      'assistant',
      `Cancelled "${targetTitle}". No changes were saved to Firebase.`
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitPrompt();
    }
  };

  const confirmBtnStyle = (variant: OwnerAiProposal['confirmVariant']) => {
    if (variant === 'approve' || variant === 'restore') {
      return 'bg-emerald-600 hover:bg-emerald-700';
    }
    if (variant === 'remove' || variant === 'reject') {
      return 'bg-[#DC143C] hover:bg-[#b91032]';
    }
    return 'bg-[#DC143C] hover:bg-[#b91032]';
  };

  const canSend = Boolean((prompt.trim() || stagedImage) && !sending && !executing);

  const chatBox = (
    <div
      className={
        fullscreen
          ? 'fixed inset-0 z-[80] bg-[#212121] flex flex-col'
          : 'mx-auto w-full max-w-3xl rounded-2xl bg-[#171717] border border-[#3A3A3A] shadow-2xl flex flex-col h-[600px] sm:h-[660px] overflow-hidden'
      }
    >
      {/* Top Bar */}
      <div className="px-4 sm:px-5 py-3.5 bg-[#171717] border-b border-[#3A3A3A] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {fullscreen && (
            <button
              type="button"
              onClick={() => setFullscreen(false)}
              className="min-h-[36px] px-3 rounded-xl bg-[#303030] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>
          )}
          <GroqAssistantAvatar
            size={32}
            avatarUrl={groqAvatarUrl}
            logoUrl={fallbackLogoUrl}
            highlight
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-bold text-white truncate">Chat with AI</h3>
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10px] font-semibold text-emerald-300">
                <ShieldCheck className="w-3 h-3" />
                Owner Control
              </span>
            </div>
            <p className="text-[11px] font-mono text-[#A1A1AA] truncate">
              Groq AI · Text: openai/gpt-oss-120b · Vision: Verified Groq Vision Model
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setFullscreen((f) => !f)}
          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#303030] border border-[#3A3A3A] hover:border-[#DC143C] text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          {fullscreen ? (
            <>
              <Minimize2 className="w-3.5 h-3.5 text-[#DC143C]" />
              <span className="hidden sm:inline">Exit Full Screen</span>
              <span className="sm:hidden">Exit</span>
            </>
          ) : (
            <>
              <Maximize2 className="w-3.5 h-3.5 text-[#DC143C]" />
              <span className="hidden sm:inline">Open in Full Screen</span>
              <span className="sm:hidden">Expand</span>
            </>
          )}
        </button>
      </div>

      {groqConfigured === false && (
        <div
          role="status"
          className="mx-4 sm:mx-6 mt-3 p-3 rounded-xl bg-amber-500/15 border border-amber-500/45 text-xs text-amber-200 flex items-start gap-2 shrink-0"
        >
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span className="flex-1 leading-relaxed">
            <strong>Action Required:</strong> <code>GROQ_API_KEY</code> is not configured in
            server secrets on the backend. Add <code>GROQ_API_KEY</code> in your EthioDeploy
            environment secrets and restart the service to enable Owner AI Assistant &amp; Vision.
          </span>
        </div>
      )}

      {/* Error Banner */}
      {errorMsg && (
        <div
          role="alert"
          className="mx-4 sm:mx-6 mt-3 p-3 rounded-xl bg-[#DC143C]/15 border border-[#DC143C]/40 text-xs text-red-200 flex items-start gap-2 shrink-0"
        >
          <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0 mt-0.5" />
          <span className="flex-1">{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-[11px] underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Conversation Feed */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 bg-[#212121]">
        <div className={fullscreen ? 'max-w-3xl mx-auto space-y-4' : 'space-y-4'}>
          {ownerChatMessages.length === 0 && !sending && !pendingProposal && (
            <div className="py-8 text-center space-y-5">
              <div className="flex justify-center">
                <GroqAssistantAvatar
                  size={48}
                  avatarUrl={groqAvatarUrl}
                  logoUrl={fallbackLogoUrl}
                  highlight
                />
              </div>
              <div className="space-y-1.5 max-w-md mx-auto">
                <h4 className="text-base font-bold text-white">PRIME FLICK AI Command & Vision Center</h4>
                <p className="text-xs text-[#A1A1AA] leading-relaxed">
                  Command Groq AI to inspect requests, search players, edit website sections,
                  or upload JPG/PNG/WEBP screenshots &amp; logos for Groq Vision analysis. Every
                  Firebase change previews a diff for your confirmation first.
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2 pt-1">
                {QUICK_COMMANDS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void submitPrompt(q)}
                    className="px-3 py-2 rounded-xl bg-[#303030] border border-[#3A3A3A] hover:border-[#DC143C] text-[11px] text-[#D4D4D8] hover:text-white text-left cursor-pointer transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          )}

          {ownerChatMessages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex items-start gap-3 ${isUser ? 'flex-row-reverse' : 'flex-row'}`}
              >
                {isUser ? (
                  <div className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 border bg-[#DC143C] border-[#DC143C] text-white">
                    <User className="w-4 h-4" />
                  </div>
                ) : (
                  <GroqAssistantAvatar
                    size={32}
                    avatarUrl={groqAvatarUrl}
                    logoUrl={fallbackLogoUrl}
                  />
                )}
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-3 text-xs sm:text-sm leading-relaxed whitespace-pre-wrap space-y-2.5 ${
                    isUser
                      ? 'bg-[#DC143C]/18 border border-[#DC143C]/40 text-white'
                      : 'bg-[#303030] border border-[#3A3A3A] text-[#F4F4F5]'
                  }`}
                >
                  {msg.imageUrl && (
                    <img
                      src={msg.imageUrl}
                      alt="Owner uploaded attachment"
                      className="max-h-56 w-auto rounded-xl border border-[#3A3A3A] object-contain bg-[#171717]"
                    />
                  )}
                  <div>{msg.content}</div>
                </div>
              </div>
            );
          })}

          {/* Pending Action Preview & Confirmation Card */}
          {pendingProposal && (
            <div className="flex items-start gap-3">
              <GroqAssistantAvatar
                size={32}
                avatarUrl={groqAvatarUrl}
                logoUrl={fallbackLogoUrl}
                highlight
              />
              <div className="flex-1 rounded-2xl bg-[#171717] border border-[#DC143C]/60 p-4 sm:p-5 space-y-4 shadow-xl">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#DC143C]">
                      Action Preview · Confirmation Required
                    </span>
                    <span className="px-2 py-0.5 rounded bg-[#303030] border border-[#3A3A3A] text-[10px] font-mono text-[#A1A1AA]">
                      {pendingProposal.proposal.target}
                    </span>
                  </div>
                  <h4 className="text-sm sm:text-base font-bold text-white">
                    {pendingProposal.proposal.title}
                  </h4>
                  <p className="text-xs text-[#D4D4D8] leading-relaxed whitespace-pre-wrap">
                    {pendingProposal.aiMessage || pendingProposal.proposal.summary}
                  </p>
                </div>

                {pendingProposal.proposal.warningText && (
                  <div className="p-3 rounded-xl bg-[#DC143C]/15 border border-[#DC143C]/40 text-xs text-red-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 text-[#DC143C] shrink-0 mt-0.5" />
                    <span>{pendingProposal.proposal.warningText}</span>
                  </div>
                )}

                {pendingProposal.proposal.diffs.length > 0 && (
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {pendingProposal.proposal.diffs.map((diff, i) => (
                      <div
                        key={`${diff.label}-${i}`}
                        className="p-2.5 rounded-xl bg-[#212121] border border-[#3A3A3A] text-xs space-y-1"
                      >
                        <div className="font-semibold text-white">{diff.label}</div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span className="px-2 py-0.5 rounded bg-[#171717] text-[#A1A1AA] line-through break-all">
                            {diff.before || '(Empty)'}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 text-[#DC143C] shrink-0" />
                          <span className="px-2 py-0.5 rounded bg-[#DC143C]/15 border border-[#DC143C]/35 text-white font-medium break-all">
                            {diff.after || '(Empty)'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#3A3A3A]">
                  <button
                    type="button"
                    disabled={executing}
                    onClick={() => void handleCancelProposal()}
                    className="min-h-[38px] px-4 rounded-xl bg-[#303030] border border-[#3A3A3A] hover:bg-[#3A3A3A] text-xs font-bold uppercase tracking-wider text-white cursor-pointer disabled:opacity-50"
                  >
                    CANCEL
                  </button>
                  <button
                    type="button"
                    disabled={executing}
                    onClick={() => void handleConfirmProposal()}
                    className={`min-h-[38px] px-4 rounded-xl text-xs font-bold uppercase tracking-wider text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${confirmBtnStyle(
                      pendingProposal.proposal.confirmVariant
                    )}`}
                  >
                    {executing && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>
                      {executing ? 'Saving...' : pendingProposal.proposal.confirmLabel}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Confirmed Firebase Execution Receipt */}
          {lastReceipt && !pendingProposal && (
            <div className="rounded-2xl bg-emerald-500/10 border border-emerald-500/35 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-300 uppercase tracking-wider">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>Confirmed &amp; Saved to Firebase</span>
                </div>
                {lastReceipt.auditLogId && (
                  <span className="text-[10px] font-mono text-emerald-300/80">
                    Audit: {lastReceipt.auditLogId}
                  </span>
                )}
              </div>
              <p className="text-xs text-white">{lastReceipt.summary}</p>
            </div>
          )}

          {sending && (
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-xl bg-[#303030] border border-[#3A3A3A] flex items-center justify-center text-[#DC143C] shrink-0">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
              <div className="rounded-2xl px-4 py-3 bg-[#303030] border border-[#3A3A3A] text-xs text-[#A1A1AA] inline-flex items-center gap-2">
                <span>
                  {sendingMode === 'vision'
                    ? 'Analyzing attached photo with Groq Vision AI...'
                    : 'Analyzing command with Groq AI (`openai/gpt-oss-120b`)...'}
                </span>
              </div>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Quick Command Bar when messages exist */}
      {ownerChatMessages.length > 0 && !pendingProposal && (
        <div className="px-3 sm:px-4 pt-2 bg-[#171717] border-t border-[#3A3A3A]/60 flex items-center gap-1.5 overflow-x-auto shrink-0">
          {QUICK_COMMANDS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={sending || executing}
              onClick={() => void submitPrompt(q)}
              className="px-2.5 py-1 rounded-lg bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] text-[10px] text-[#D4D4D8] hover:text-white whitespace-nowrap cursor-pointer disabled:opacity-40"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {/* Bottom Message Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitPrompt();
        }}
        className="p-3 sm:p-4 bg-[#171717] border-t border-[#3A3A3A] shrink-0 space-y-2.5"
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/jpg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
          onChange={(e) => void handleImageFileSelected(e)}
          className="hidden"
          aria-label="Attach photo for Groq Vision analysis"
        />

        {/* Staged Photo Preview */}
        {stagedImage && (
          <div
            className={`${fullscreen ? 'max-w-3xl mx-auto' : ''} flex items-center justify-between gap-3 p-2.5 rounded-xl bg-[#212121] border border-[#DC143C]/45`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={stagedImage.previewThumbnailDataUrl || stagedImage.fullDataUrl}
                alt={stagedImage.fileName}
                className="w-14 h-14 rounded-lg object-cover border border-[#3A3A3A] bg-[#171717] shrink-0"
              />
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white truncate">
                  {stagedImage.fileName}
                </div>
                <div className="text-[11px] text-[#A1A1AA]">
                  {stagedImage.mimeType.replace('image/', '').toUpperCase()} ·{' '}
                  {formatBytes(stagedImage.fileSizeBytes)} · Ready for Groq Vision
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={sending || executing}
              onClick={() => setStagedImage(null)}
              aria-label="Remove attached photo"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-[#303030] border border-[#3A3A3A] hover:border-[#DC143C] flex items-center justify-center text-[#A1A1AA] hover:text-white cursor-pointer shrink-0 disabled:opacity-40"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        <div
          className={`${fullscreen ? 'max-w-3xl mx-auto' : ''} flex items-end gap-2 rounded-2xl bg-[#303030] border border-[#3A3A3A] focus-within:border-[#DC143C] px-2.5 sm:px-3 py-2 transition-colors`}
        >
          <button
            type="button"
            disabled={sending || executing}
            onClick={() => fileInputRef.current?.click()}
            aria-label="Upload photo for Groq Vision"
            title="Upload photo (JPG, PNG, WEBP up to 4 MB)"
            className="min-w-[38px] min-h-[38px] rounded-xl bg-[#212121] border border-[#3A3A3A] hover:border-[#DC143C] flex items-center justify-center text-[#D4D4D8] hover:text-white cursor-pointer shrink-0 disabled:opacity-40 transition-colors"
          >
            <ImagePlus className="w-4 h-4 text-[#DC143C]" />
          </button>

          <div className="hidden sm:flex w-7 h-9 items-center justify-center text-[#A1A1AA] shrink-0">
            <MessageSquareText className="w-4 h-4 text-[#DC143C]" />
          </div>

          <textarea
            rows={1}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={sending || executing}
            placeholder={
              stagedImage
                ? 'Ask Groq Vision about this photo (e.g. "Read the UID", "Suggest logo improvements")...'
                : 'Command Groq AI or attach a photo (JPG/PNG/WEBP, max 4 MB)...'
            }
            className="flex-1 bg-transparent py-2 text-xs sm:text-sm text-white placeholder-[#A1A1AA] focus:outline-none resize-none max-h-32"
          />

          <button
            type="submit"
            disabled={!canSend}
            aria-label="Send message"
            className="min-h-[38px] px-3.5 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-40 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors"
          >
            {sending ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>Send</span>
          </button>
        </div>
      </form>
    </div>
  );

  return (
    <div className="space-y-4">
      {!fullscreen && (
        <div className="max-w-3xl mx-auto">
          <h3 className="text-lg font-bold text-white">Groq Owner Command Center</h3>
          <p className="text-xs text-[#A1A1AA] mt-0.5">
            Server-authorized AI control powered strictly by Groq API (`openai/gpt-oss-120b` for
            commands, verified Vision model for photo analysis). Every Firebase edit previews a diff
            for your confirmation first.
          </p>
        </div>
      )}
      {chatBox}
    </div>
  );
}
