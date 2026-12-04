import {
  REPORT_CATEGORIES,
  type ReportAiAnalysis,
  type ReportPriorityLevel,
} from '../src/types/guild.ts';
import { BUILT_IN_ROLE_DEFAULTS } from '../src/lib/rbac.ts';
import {
  callGroqChatCompletionsWithFallback,
  extractJsonFromModelText,
  resolveVerifiedGroqChatModels,
} from './ownerAiCommands.ts';
import {
  commitFirestoreWrites,
  encodeFirestoreFields,
  getDocumentResourceName,
  getFirestoreDoc,
} from './firestoreRest.ts';

const OWNER_EMAIL = 'flickblaze7@gmail.com';

export const MAX_EVIDENCE_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB
export const MAX_EVIDENCE_VIDEO_BYTES = 15 * 1024 * 1024; // 15 MB

const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);

const IMAGE_EXT_MAP: Record<string, string[]> = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

const VIDEO_EXT_MAP: Record<string, string[]> = {
  'video/mp4': ['.mp4', '.m4v'],
  'video/webm': ['.webm'],
  'video/quicktime': ['.mov', '.qt'],
};

export class AttachmentValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function validateAttachmentMetadata(params: {
  fileName: string;
  mimeType: string;
  byteSize: number;
  headerHex: string;
  allowVideo: boolean;
}): {
  kind: 'image' | 'video';
  normalizedMime: string;
  safeFileName: string;
  byteSize: number;
} {
  const rawName = String(params.fileName || '').trim();
  const rawMime = String(params.mimeType || '').trim().toLowerCase();
  const byteSize = Number(params.byteSize);
  const cleanHex = String(params.headerHex || '')
    .trim()
    .toLowerCase()
    .replace(/[^0-9a-f]/g, '');

  if (!rawName || rawName.length > 180) {
    throw new AttachmentValidationError('Invalid attachment file name.');
  }

  const lowerName = rawName.toLowerCase();
  if (/\.(svg|html|htm|js|mjs|ts|exe|bat|cmd|sh|apk|msi|php|py)$/i.test(lowerName)) {
    throw new AttachmentValidationError('Executable, script, or SVG files are blocked for security.');
  }

  const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const isImage = ALLOWED_IMAGE_MIMES.has(normalizedMime);
  const isVideo = ALLOWED_VIDEO_MIMES.has(normalizedMime);

  if (!isImage && (!params.allowVideo || !isVideo)) {
    throw new AttachmentValidationError(
      params.allowVideo
        ? 'Unsupported file type. Allowed: JPG, PNG, WEBP images or MP4, WEBM, MOV videos.'
        : 'Unsupported image type. Allowed: JPG, PNG, WEBP only.'
    );
  }

  if (!Number.isFinite(byteSize) || byteSize < 16) {
    throw new AttachmentValidationError('Attachment file is empty or unreadable.');
  }

  if (isImage && byteSize > MAX_EVIDENCE_IMAGE_BYTES) {
    throw new AttachmentValidationError(
      `Photo size (${(byteSize / (1024 * 1024)).toFixed(2)} MB) exceeds the 4.00 MB limit.`,
      413
    );
  }
  if (isVideo && byteSize > MAX_EVIDENCE_VIDEO_BYTES) {
    throw new AttachmentValidationError(
      `Video size (${(byteSize / (1024 * 1024)).toFixed(2)} MB) exceeds the 15.00 MB limit.`,
      413
    );
  }

  if (cleanHex.length < 16) {
    throw new AttachmentValidationError('Missing binary file signature header.');
  }
  const bytes = Buffer.from(cleanHex, 'hex');

  if (isImage) {
    const validExts = IMAGE_EXT_MAP[normalizedMime] || [];
    if (!validExts.some((ext) => lowerName.endsWith(ext))) {
      throw new AttachmentValidationError(`File extension does not match image MIME type (${normalizedMime}).`);
    }
    const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isPng =
      bytes.length >= 4 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47;
    const isWebp =
      bytes.length >= 12 &&
      bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
      bytes.subarray(8, 12).toString('ascii') === 'WEBP';

    if (
      (normalizedMime === 'image/jpeg' && !isJpeg) ||
      (normalizedMime === 'image/png' && !isPng) ||
      (normalizedMime === 'image/webp' && !isWebp)
    ) {
      throw new AttachmentValidationError('Uploaded photo bytes do not match its declared image format.');
    }
  } else if (isVideo) {
    const validExts = VIDEO_EXT_MAP[normalizedMime] || [];
    if (!validExts.some((ext) => lowerName.endsWith(ext))) {
      throw new AttachmentValidationError(`File extension does not match video MIME type (${normalizedMime}).`);
    }
    const isFtyp = bytes.length >= 8 && bytes.subarray(4, 8).toString('ascii') === 'ftyp';
    const isWebm =
      bytes.length >= 4 &&
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3;
    if (
      ((normalizedMime === 'video/mp4' || normalizedMime === 'video/quicktime') && !isFtyp) ||
      (normalizedMime === 'video/webm' && !isWebm)
    ) {
      throw new AttachmentValidationError('Uploaded video bytes do not match a valid MP4, MOV, or WEBM container.');
    }
  }

  const safeFileName =
    rawName
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 120) || (isImage ? 'evidence.jpg' : 'evidence.mp4');

  return {
    kind: isImage ? 'image' : 'video',
    normalizedMime,
    safeFileName,
    byteSize,
  };
}

export async function verifyCallerPermission(params: {
  bearerToken: string;
  uid: string;
  email?: string;
  requiredPerm: 'manageReports' | 'moderateChat';
}): Promise<boolean> {
  const { bearerToken, uid, email, requiredPerm } = params;
  if (email && email.trim().toLowerCase() === OWNER_EMAIL) {
    return true;
  }

  const userDoc = await getFirestoreDoc(bearerToken, `users/${uid}`);
  if (!userDoc.exists || !userDoc.data) {
    return false;
  }
  if (userDoc.data.disabled === true) {
    return false;
  }
  const staffRole = String(userDoc.data.staffRole || 'member');
  if (staffRole === 'owner') return true;
  if (!['admin', 'moderator', 'staff'].includes(staffRole)) {
    return false;
  }

  const customRoleId =
    typeof userDoc.data.customRoleId === 'string' && userDoc.data.customRoleId.trim()
      ? userDoc.data.customRoleId.trim()
      : null;

  const roleId = customRoleId || staffRole;
  const roleDoc = await getFirestoreDoc(bearerToken, `rbac_roles/${roleId}`);
  if (roleDoc.exists && roleDoc.data && typeof roleDoc.data.permissions === 'object' && roleDoc.data.permissions) {
    const perms = roleDoc.data.permissions as Record<string, unknown>;
    if (typeof perms[requiredPerm] === 'boolean') {
      return perms[requiredPerm] === true;
    }
  }

  if (staffRole === 'admin' || staffRole === 'moderator') {
    const roleDef = BUILT_IN_ROLE_DEFAULTS[staffRole as 'admin' | 'moderator'];
    return roleDef?.permissions?.[requiredPerm] === true;
  }
  return false;
}

export async function analyzeReportWithGroq(params: {
  groqApiKey: string;
  report: {
    category: string;
    title: string;
    description: string;
    reportedPlayerName?: string | null;
    reportedPlayerUid?: string | null;
    evidenceDetails?: string | null;
    attachmentCount?: number;
  };
  recentReportsSummary?: Array<{
    id: string;
    category: string;
    title: string;
    reportedPlayerUid?: string | null;
    reportedPlayerName?: string | null;
    status: string;
  }>;
}): Promise<ReportAiAnalysis> {
  const { groqApiKey, report, recentReportsSummary = [] } = params;
  const models = await resolveVerifiedGroqChatModels(groqApiKey);

  const { content, modelUsed } = await callGroqChatCompletionsWithFallback({
    groqApiKey,
    models,
    perAttemptTimeoutMs: 14000,
    buildBody: (useJsonFormat) => ({
      temperature: 0.15,
      max_tokens: 700,
      messages: [
        {
          role: 'system',
          content:
            'You are Groq AI Triage Assistant for PRIME FLICK Report Center (Free Fire MAX guild).\n' +
            'Your role is STRICTLY ADVISORY for the Owner/Moderators. Never claim you banned or modified anything.\n' +
            `Valid report categories: ${REPORT_CATEGORIES.join(', ')}.\n` +
            'Analyze the submitted report and compare against recent reports for possible duplicates.\n' +
            'Return STRICT JSON with exact keys:\n' +
            '- "aiCategory": string (best matching category from the list above)\n' +
            '- "aiSummary": string (1-3 crisp sentences summarizing the issue)\n' +
            '- "prioritySuggestion": "low" | "medium" | "high" | "critical"\n' +
            '- "moderationWarning": string (empty string if clean, otherwise note spam/abuse/fake/trolling/security-risk flags)\n' +
            '- "suggestedAction": string (concise next step for Owner/Moderator)\n' +
            '- "suggestedReply": string (polite, professional draft response to send to the reporter)\n' +
            '- "duplicateHints": string[] (array of matching recent report IDs/titles/UIDs if similar, else [])',
        },
        {
          role: 'user',
          content: JSON.stringify({
            report,
            recentReports: recentReportsSummary.slice(0, 25),
          }),
        },
      ],
      ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  const parsed = extractJsonFromModelText(content);
  const rawPrio = String(parsed.prioritySuggestion || 'medium').toLowerCase();
  const prioritySuggestion: ReportPriorityLevel =
    rawPrio === 'low' || rawPrio === 'high' || rawPrio === 'critical' ? rawPrio : 'medium';

  const suggestedCategory = String(parsed.aiCategory || report.category).trim();
  const validCat = (REPORT_CATEGORIES as readonly string[]).includes(suggestedCategory)
    ? suggestedCategory
    : report.category;

  const rawDupes = parsed.duplicateHints;
  const duplicateHints: string[] = Array.isArray(rawDupes)
    ? rawDupes.map((d) => String(d).trim()).filter(Boolean).slice(0, 8)
    : typeof rawDupes === 'string' && rawDupes.trim()
      ? [rawDupes.trim().slice(0, 200)]
      : [];

  return {
    aiCategory: validCat,
    aiSummary:
      typeof parsed.aiSummary === 'string' && parsed.aiSummary.trim()
        ? parsed.aiSummary.trim().slice(0, 800)
        : report.description.slice(0, 220),
    prioritySuggestion,
    moderationWarning:
      typeof parsed.moderationWarning === 'string' ? parsed.moderationWarning.trim().slice(0, 400) : '',
    suggestedAction:
      typeof parsed.suggestedAction === 'string' && parsed.suggestedAction.trim()
        ? parsed.suggestedAction.trim().slice(0, 400)
        : 'Review attached evidence and verify details.',
    suggestedReply:
      typeof parsed.suggestedReply === 'string' && parsed.suggestedReply.trim()
        ? parsed.suggestedReply.trim().slice(0, 800)
        : 'Thank you for submitting your report. Our moderation team is reviewing the details.',
    duplicateHints,
    modelUsed,
    analyzedAt: new Date().toISOString(),
  };
}

export async function queryReportsAssistantWithGroq(params: {
  groqApiKey: string;
  question: string;
  reports: Array<{
    id: string;
    category: string;
    title: string;
    reportedPlayerName?: string | null;
    reportedPlayerUid?: string | null;
    status: string;
    priority: string;
    description: string;
  }>;
  feedback: Array<{
    id: string;
    category: string;
    title: string;
    status: string;
    message: string;
  }>;
}): Promise<{ reply: string; matchingReportIds: string[]; matchingFeedbackIds: string[]; modelUsed: string }> {
  const { groqApiKey, question, reports, feedback } = params;
  const models = await resolveVerifiedGroqChatModels(groqApiKey);

  const { content, modelUsed } = await callGroqChatCompletionsWithFallback({
    groqApiKey,
    models,
    perAttemptTimeoutMs: 14000,
    buildBody: (useJsonFormat) => ({
      temperature: 0.15,
      max_tokens: 900,
      messages: [
        {
          role: 'system',
          content:
            'You assist the PRIME FLICK Owner/Moderator in searching, summarizing, and prioritizing reports and user feedback.\n' +
            'Use ONLY the provided reports & feedback lists. Never invent records.\n' +
            'Return STRICT JSON:\n' +
            '{\n' +
            '  "reply": "Clear concise answer or summary",\n' +
            '  "matchingReportIds": ["id1", ...],\n' +
            '  "matchingFeedbackIds": ["id1", ...]\n' +
            '}',
        },
        {
          role: 'user',
          content: JSON.stringify({
            question,
            reports: reports.slice(0, 60).map((r) => ({
              ...r,
              description: r.description.slice(0, 260),
            })),
            feedback: feedback.slice(0, 40).map((f) => ({
              ...f,
              message: f.message.slice(0, 220),
            })),
          }),
        },
      ],
      ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  const parsed = extractJsonFromModelText(content);
  const matchingReportIds = Array.isArray(parsed.matchingReportIds)
    ? parsed.matchingReportIds.map((x) => String(x)).filter(Boolean)
    : [];
  const matchingFeedbackIds = Array.isArray(parsed.matchingFeedbackIds)
    ? parsed.matchingFeedbackIds.map((x) => String(x)).filter(Boolean)
    : [];

  return {
    reply:
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : 'Completed report analysis.',
    matchingReportIds,
    matchingFeedbackIds,
    modelUsed,
  };
}

export async function moderateChatMessageAdvisory(params: {
  groqApiKey?: string;
  bearerToken: string;
  messageId: string;
  senderUid: string;
  senderEmail?: string;
  senderName: string;
  text: string;
  recentTexts?: string[];
  blockedWords?: string[];
  aiModerationEnabled?: boolean;
}): Promise<{
  flagged: boolean;
  flagCategories: string[];
  severity: 'low' | 'medium' | 'high';
  aiReason: string;
  source: 'groq_ai' | 'word_filter';
  loggedId?: string;
}> {
  const {
    groqApiKey,
    bearerToken,
    messageId,
    senderUid,
    senderEmail,
    senderName,
    text,
    recentTexts = [],
    blockedWords = [],
    aiModerationEnabled = true,
  } = params;

  const lower = text.toLowerCase();
  const matchedWords = blockedWords
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 2 && lower.includes(w));

  const suspiciousUrlMatch =
    /(https?:\/\/[^\s]+)/i.test(text) &&
    !/(https:\/\/(flickb713-debug\.github\.io|prime-flick\.ethiodeploy\.app|chat\.whatsapp\.com|firebasestorage\.googleapis\.com))/i.test(
      text
    );

  const normalizedCurrent = lower.replace(/\s+/g, ' ').trim();
  const repeatedCount =
    normalizedCurrent.length >= 4
      ? recentTexts.filter((t) => t.toLowerCase().replace(/\s+/g, ' ').trim() === normalizedCurrent).length
      : 0;

  let flagged = false;
  let flagCategories: string[] = [];
  let severity: 'low' | 'medium' | 'high' = 'low';
  let aiReason = '';
  let source: 'groq_ai' | 'word_filter' = 'word_filter';

  if (matchedWords.length > 0) {
    flagged = true;
    flagCategories.push('blocked_keyword');
    severity = 'high';
    aiReason = `Matched blocked terms: ${matchedWords.slice(0, 4).join(', ')}`;
  }
  if (suspiciousUrlMatch) {
    flagged = true;
    flagCategories.push('suspicious_link');
    if (severity === 'low') severity = 'medium';
    aiReason = aiReason ? `${aiReason}; contains external link` : 'Contains external unverified link';
  }
  if (repeatedCount >= 2) {
    flagged = true;
    flagCategories.push('repeated_spam');
    if (severity === 'low') severity = 'medium';
    aiReason = aiReason ? `${aiReason}; repeated identical message` : 'Repeated identical message pattern';
  }

  if (aiModerationEnabled && groqApiKey && text.trim().length >= 3) {
    try {
      const models = await resolveVerifiedGroqChatModels(groqApiKey);
      const { content } = await callGroqChatCompletionsWithFallback({
        groqApiKey,
        models: models.slice(0, 2),
        perAttemptTimeoutMs: 8000,
        buildBody: (useJsonFormat) => ({
          temperature: 0.1,
          max_tokens: 260,
          messages: [
            {
              role: 'system',
              content:
                'You are a strict community safety classifier for a Free Fire gaming guild group chat.\n' +
                'Detect ONLY clear violations: spam, severe abusive language, harassment/threats, phishing/scam links, impersonation.\n' +
                'Friendly gaming banter ("gg", "rush B", "nice clutch") MUST NOT be flagged.\n' +
                'Return STRICT JSON:\n' +
                '{ "flagged": boolean, "categories": string[], "severity": "low"|"medium"|"high", "reason": string }',
            },
            {
              role: 'user',
              content: JSON.stringify({
                message: text.slice(0, 800),
                recentMessagesFromUser: recentTexts.slice(0, 5),
              }),
            },
          ],
          ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
        }),
      });
      const parsed = extractJsonFromModelText(content);
      if (parsed.flagged === true) {
        flagged = true;
        source = 'groq_ai';
        const aiCats = Array.isArray(parsed.categories)
          ? parsed.categories.map((c) => String(c).trim()).filter(Boolean)
          : ['safety_flag'];
        flagCategories = Array.from(new Set([...flagCategories, ...aiCats])).slice(0, 10);
        const aiSev = String(parsed.severity || 'medium').toLowerCase();
        if (aiSev === 'high') severity = 'high';
        else if (aiSev === 'medium' && severity === 'low') severity = 'medium';
        if (typeof parsed.reason === 'string' && parsed.reason.trim()) {
          aiReason = aiReason ? `${aiReason} | AI: ${parsed.reason.trim()}` : parsed.reason.trim();
        }
      }
    } catch {
      // Advisory AI failures must never block chat delivery
    }
  }

  let loggedId: string | undefined;
  if (flagged && messageId && /^[a-zA-Z0-9_-]{1,128}$/.test(messageId)) {
    const logId = `cmod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    try {
      await commitFirestoreWrites(bearerToken, [
        {
          update: {
            name: getDocumentResourceName(`chat_moderation_logs/${logId}`),
            fields: encodeFirestoreFields({
              id: logId,
              source,
              messageId,
              targetUid: senderUid,
              targetName: senderName.slice(0, 64) || 'Player',
              messageSnippet: text.slice(0, 480),
              flagCategories: flagCategories.length > 0 ? flagCategories.slice(0, 10) : ['flagged'],
              severity,
              aiReason: (aiReason || 'Flagged for review').slice(0, 580),
              actionTaken: 'Flagged for Owner/Moderator Review',
              status: 'flagged',
              actorUid: senderUid,
              actorEmail: senderEmail ? senderEmail.slice(0, 128) : null,
            }),
          },
          currentDocument: { exists: false },
          updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
        },
      ]);
      loggedId = logId;
    } catch {
      // Ignore logging error so message experience isn't disrupted
    }
  }

  return {
    flagged,
    flagCategories,
    severity,
    aiReason,
    source,
    loggedId,
  };
}

export async function summarizeReportedChatsWithGroq(params: {
  groqApiKey: string;
  reportedMessages: Array<{
    id: string;
    messageSenderName: string;
    reason: string;
    messageText: string;
    reporterName: string;
    status: string;
    details?: string | null;
  }>;
  moderationLogs: Array<{
    targetName?: string | null;
    flagCategories: string[];
    severity: string;
    aiReason: string;
    status: string;
    messageSnippet?: string | null;
  }>;
}): Promise<{ summary: string; recommendedActions: string[]; modelUsed: string }> {
  const { groqApiKey, reportedMessages, moderationLogs } = params;
  const models = await resolveVerifiedGroqChatModels(groqApiKey);

  const { content, modelUsed } = await callGroqChatCompletionsWithFallback({
    groqApiKey,
    models,
    perAttemptTimeoutMs: 14000,
    buildBody: (useJsonFormat) => ({
      temperature: 0.15,
      max_tokens: 750,
      messages: [
        {
          role: 'system',
          content:
            'You are Groq AI assisting the PRIME FLICK Owner/Moderator in reviewing reported group chat incidents.\n' +
            'Be strictly advisory. Never auto-ban.\n' +
            'Return STRICT JSON:\n' +
            '{\n' +
            '  "summary": "Clear summary of current chat incidents, repeat offenders, and severity",\n' +
            '  "recommendedActions": ["action 1", "action 2", ...]\n' +
            '}',
        },
        {
          role: 'user',
          content: JSON.stringify({
            reportedMessages: reportedMessages.slice(0, 35),
            moderationLogs: moderationLogs.slice(0, 35),
          }),
        },
      ],
      ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  const parsed = extractJsonFromModelText(content);
  return {
    summary:
      typeof parsed.summary === 'string' && parsed.summary.trim()
        ? parsed.summary.trim()
        : 'No urgent chat moderation patterns detected.',
    recommendedActions: Array.isArray(parsed.recommendedActions)
      ? parsed.recommendedActions.map((x) => String(x)).filter(Boolean).slice(0, 8)
      : [],
    modelUsed,
  };
}
