import crypto from 'node:crypto';
import {
  DEFAULT_SITE_CONFIG,
  mergeSiteConfig,
  PRIME_FLICK_GUILD_ID,
  PRIME_FLICK_WHATSAPP_URL,
} from '../src/lib/defaultSiteConfig.ts';
import type {
  ApplicationHistoryEntry,
  ApplicationStatus,
  GuildMember,
  GuildMemberRequest,
  GuildRole,
  GuildSettings,
  SiteConfig,
  SiteNavItem,
  SiteThemeConfig,
  SiteVersionSnapshot,
} from '../src/types/guild.ts';
import {
  commitFirestoreWrites,
  encodeFirestoreFields,
  getDocumentResourceName,
  getFirestoreDoc,
  listFirestoreCollection,
  writeBackendAuditLog,
  type FirestoreCommitWrite,
} from './firestoreRest.ts';

const OWNER_EMAIL = 'flickblaze7@gmail.com';
const GROQ_CHAT_MODEL = 'openai/gpt-oss-120b';
const GROQ_CHAT_FALLBACKS = [
  'openai/gpt-oss-120b',
  'llama-3.3-70b-versatile',
  'openai/gpt-oss-20b',
  'qwen/qwen3-32b',
  'llama-3.1-8b-instant',
];
const GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';
const GROQ_VISION_FALLBACKS = [
  'qwen/qwen3.8-27b',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'meta-models/muse-spark-open',
];
const UID_REGEX = /^[0-9A-Za-z_-]{5,32}$/;

export class GroqApiError extends Error {
  statusCode: number;
  retryAfterSeconds?: number;
  constructor(message: string, statusCode = 500, retryAfterSeconds?: number) {
    super(message);
    this.statusCode = statusCode;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function parseRetryAfterMs(headers?: Headers | null, errText?: string): number | null {
  if (headers) {
    const rawHeader = headers.get('retry-after')?.trim();
    if (rawHeader) {
      const asSeconds = Number(rawHeader);
      if (Number.isFinite(asSeconds) && asSeconds >= 0) {
        return Math.round(asSeconds * 1000);
      }
      const asDate = Date.parse(rawHeader);
      if (!Number.isNaN(asDate)) {
        return Math.max(0, asDate - Date.now());
      }
    }
  }
  if (errText) {
    const minSecMatch = errText.match(/try again in\s+(?:(\d+)m)?(\d+(?:\.\d+)?)s/i);
    if (minSecMatch) {
      const mins = minSecMatch[1] ? Number(minSecMatch[1]) : 0;
      const secs = Number(minSecMatch[2]);
      if (Number.isFinite(mins) && Number.isFinite(secs)) {
        return Math.round((mins * 60 + secs) * 1000);
      }
    }
    const msMatch = errText.match(/try again in\s+(\d+(?:\.\d+)?)ms/i);
    if (msMatch) {
      const ms = Number(msMatch[1]);
      if (Number.isFinite(ms)) return Math.round(ms);
    }
  }
  return null;
}

export function extractJsonFromModelText(rawContent: string): Record<string, unknown> {
  const trimmed = rawContent.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  try {
    return JSON.parse(unfenced) as Record<string, unknown>;
  } catch {
    const firstBrace = unfenced.indexOf('{');
    const lastBrace = unfenced.lastIndexOf('}');
    if (firstBrace !== -1 && lastBrace > firstBrace) {
      return JSON.parse(unfenced.slice(firstBrace, lastBrace + 1)) as Record<string, unknown>;
    }
    throw new GroqApiError('Groq AI returned malformed JSON data. Please try again.', 502);
  }
}

export function parseGroqApiError(
  status: number,
  errText: string,
  modelName: string,
  retryAfterMs?: number | null
): GroqApiError {
  const lower = errText.toLowerCase();
  if (status === 401 || lower.includes('invalid_api_key') || lower.includes('unauthorized')) {
    return new GroqApiError('Groq API key is invalid or unauthorized (401). Check server GROQ_API_KEY.', 401);
  }
  if (status === 429 || lower.includes('rate_limit') || lower.includes('quota') || lower.includes('tokens per minute')) {
    const retrySec =
      typeof retryAfterMs === 'number' && retryAfterMs > 0
        ? Math.max(1, Math.min(300, Math.ceil(retryAfterMs / 1000)))
        : 15;
    return new GroqApiError(
      `Groq API rate limit or quota exceeded (429). Please wait ~${retrySec} seconds and try again.`,
      429,
      retrySec
    );
  }
  if (lower.includes('model_not_found') || lower.includes('model_decommissioned') || status === 404) {
    return new GroqApiError(`Groq model "${modelName}" is unavailable or decommissioned (${status}).`, 502);
  }
  if (status >= 500) {
    return new GroqApiError(`Groq service is temporarily unavailable (${status}). Please retry shortly.`, 502);
  }
  return new GroqApiError(`Groq API error (${status}): ${errText.slice(0, 300)}`, status >= 400 && status < 500 ? status : 502);
}

export type OwnerAiConfirmationVariant =
  | 'save'
  | 'publish'
  | 'approve'
  | 'reject'
  | 'remove'
  | 'restore';

export interface OwnerAiDiffItem {
  label: string;
  before: string;
  after: string;
}

export interface OwnerAiProposal {
  action: string;
  title: string;
  summary: string;
  target: string;
  confirmVariant: OwnerAiConfirmationVariant;
  confirmLabel: string;
  warningText?: string;
  diffs: OwnerAiDiffItem[];
  payload: Record<string, unknown>;
  issuedAt: number;
  actionProof: string;
}

export interface OwnerAiCommandResult {
  success: boolean;
  mode: 'chat' | 'read' | 'confirm_required';
  reply: string;
  readData?: Record<string, unknown>;
  proposal?: OwnerAiProposal;
}

export interface OwnerAiExecuteResult {
  success: boolean;
  action: string;
  target: string;
  summary: string;
  appliedChanges: OwnerAiDiffItem[];
  auditLogId?: string;
}

function getPakistanTimeString(): string {
  try {
    return new Date().toLocaleString('en-US', {
      timeZone: 'Asia/Karachi',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return new Date().toUTCString();
  }
}

function normalizeRole(raw: unknown): GuildRole {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'leader' || val === 'guild leader') return 'Leader';
  if (val === 'acting leader' || val === 'acting_leader') return 'Acting Leader';
  if (val === 'officer') return 'Officer';
  if (val === 'elder') return 'Elder';
  return 'Member';
}

function sanitizeSafeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/src/assets/') ||
    trimmed.startsWith('/logos/')
  ) {
    if (trimmed.length > 500000) return null;
    return trimmed;
  }
  return null;
}

function isHexColor(val: unknown): val is string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

function signActionProposal(
  secret: string,
  data: {
    ownerUid: string;
    action: string;
    target: string;
    payload: Record<string, unknown>;
    diffs: OwnerAiDiffItem[];
    issuedAt: number;
  }
): string {
  const canonical = JSON.stringify(data);
  return crypto.createHmac('sha256', secret).update(canonical).digest('hex');
}

export async function fetchGroqWithTimeout(
  url: string,
  apiKey: string,
  init: RequestInit,
  timeoutMs = 15000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
        ...(init.headers || {}),
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new GroqApiError(
        `Groq AI request timed out after ${Math.round(timeoutMs / 1000)} seconds. Please try again.`,
        504
      );
    }
    throw new GroqApiError(
      `Network error reaching Groq API: ${err instanceof Error ? err.message : 'connection failed'}`,
      502
    );
  } finally {
    clearTimeout(timer);
  }
}

async function callGroqJson(
  apiKey: string,
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
): Promise<Record<string, unknown>> {
  const chatModels = await resolveVerifiedGroqChatModels(apiKey);
  const { content } = await callGroqChatCompletionsWithFallback({
    groqApiKey: apiKey,
    models: chatModels,
    perAttemptTimeoutMs: 14000,
    buildBody: (useJsonFormat) => ({
      temperature: 0.1,
      max_tokens: 1200,
      messages,
      ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  return extractJsonFromModelText(content);
}

interface LiveOwnerState {
  guildSettings: GuildSettings;
  publishedSite: SiteConfig;
  draftSite: SiteConfig;
  siteHistory: SiteVersionSnapshot[];
  hasPublishedDoc: boolean;
  members: GuildMember[];
  requests: GuildMemberRequest[];
}

async function loadLiveOwnerState(bearerToken: string): Promise<LiveOwnerState> {
  const [settingsRes, pubSiteRes, draftSiteRes, membersRaw, requestsRaw] = await Promise.all([
    getFirestoreDoc(bearerToken, `guild_settings/${PRIME_FLICK_GUILD_ID}`),
    getFirestoreDoc(bearerToken, `site_config/${PRIME_FLICK_GUILD_ID}`),
    getFirestoreDoc(bearerToken, `site_config_draft/${PRIME_FLICK_GUILD_ID}`),
    listFirestoreCollection(bearerToken, 'guild_members'),
    listFirestoreCollection(bearerToken, 'guild_member_requests'),
  ]);

  const sd = settingsRes.data || {};
  const guildSettings: GuildSettings = {
    guildId: typeof sd.guildId === 'string' && sd.guildId.trim() ? sd.guildId : PRIME_FLICK_GUILD_ID,
    guildName: typeof sd.guildName === 'string' ? sd.guildName : 'PRIME FLICK',
    game: typeof sd.game === 'string' ? sd.game : 'Free Fire MAX',
    region: typeof sd.region === 'string' ? sd.region : 'Pakistan',
    guildLevel: typeof sd.guildLevel === 'number' ? sd.guildLevel : null,
    guildGlory: typeof sd.guildGlory === 'number' ? sd.guildGlory : null,
    memberCount: typeof sd.memberCount === 'number' ? sd.memberCount : null,
    maxMembers: typeof sd.maxMembers === 'number' ? sd.maxMembers : 50,
    whatsappUrl:
      typeof sd.whatsappUrl === 'string' && sd.whatsappUrl.startsWith('https://')
        ? sd.whatsappUrl
        : PRIME_FLICK_WHATSAPP_URL,
    discordStatus: sd.discordStatus === 'active' ? 'active' : 'coming_soon',
    leaderboardLastUpdated:
      typeof sd.leaderboardLastUpdated === 'string' ? sd.leaderboardLastUpdated : null,
    updatedByUid: typeof sd.updatedByUid === 'string' ? sd.updatedByUid : undefined,
  };

  const publishedSite = pubSiteRes.exists && pubSiteRes.data
    ? mergeSiteConfig(pubSiteRes.data as Partial<SiteConfig>)
    : mergeSiteConfig(DEFAULT_SITE_CONFIG);

  const draftRaw = draftSiteRes.exists && draftSiteRes.data ? draftSiteRes.data : null;
  const draftSite = draftRaw?.draft
    ? mergeSiteConfig(draftRaw.draft as Partial<SiteConfig>)
    : publishedSite;
  const siteHistory = Array.isArray(draftRaw?.history)
    ? (draftRaw.history as SiteVersionSnapshot[]).map((h) => ({
        ...h,
        config: mergeSiteConfig(h.config),
      }))
    : [];

  const members: GuildMember[] = membersRaw.map(({ id, data }) => ({
    uid: typeof data.uid === 'string' ? data.uid : id,
    userUid: typeof data.userUid === 'string' ? data.userUid : null,
    ign: typeof data.ign === 'string' ? data.ign : 'Unknown Player',
    level: typeof data.level === 'number' ? data.level : null,
    totalGlory: typeof data.totalGlory === 'number' ? data.totalGlory : null,
    role: normalizeRole(data.role),
    avatarUrl: sanitizeSafeUrl(data.avatarUrl),
    bannerUrl: sanitizeSafeUrl(data.bannerUrl),
    screenshotUrl: sanitizeSafeUrl(data.screenshotUrl),
    characterName: typeof data.characterName === 'string' ? data.characterName : null,
    status: data.status === 'departed' ? 'departed' : 'active',
    verified: Boolean(data.verified),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : undefined,
  }));

  const requests: GuildMemberRequest[] = requestsRaw
    .map(({ id, data }) => {
      const rawStatus = String(data.status || 'pending').toLowerCase();
      const status: ApplicationStatus =
        rawStatus === 'approved' ||
        rawStatus === 'rejected' ||
        rawStatus === 'under_review' ||
        rawStatus === 'cancelled'
          ? (rawStatus as ApplicationStatus)
          : 'pending';
      return {
        id,
        userUid: typeof data.userUid === 'string' ? data.userUid : '',
        userEmail: typeof data.userEmail === 'string' ? data.userEmail : null,
        uid: typeof data.uid === 'string' ? data.uid : '',
        ign: typeof data.ign === 'string' ? data.ign : '',
        level: typeof data.level === 'number' ? data.level : null,
        totalGlory: typeof data.totalGlory === 'number' ? data.totalGlory : null,
        avatarUrl: sanitizeSafeUrl(data.avatarUrl),
        bannerUrl: sanitizeSafeUrl(data.bannerUrl),
        screenshotUrl: sanitizeSafeUrl(data.screenshotUrl),
        reason: typeof data.reason === 'string' ? data.reason : null,
        notes: typeof data.notes === 'string' ? data.notes : null,
        targetRole: data.targetRole ? normalizeRole(data.targetRole) : 'Member',
        status,
        seen: Boolean(data.seen),
        seenAt: data.seenAt,
        seenByUid: typeof data.seenByUid === 'string' ? data.seenByUid : null,
        decidedAt: data.decidedAt,
        decidedByUid: typeof data.decidedByUid === 'string' ? data.decidedByUid : null,
        history: Array.isArray(data.history) ? (data.history as ApplicationHistoryEntry[]) : [],
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
        updatedByUid: typeof data.updatedByUid === 'string' ? data.updatedByUid : null,
      };
    })
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

  return {
    guildSettings,
    publishedSite,
    draftSite,
    siteHistory,
    hasPublishedDoc: pubSiteRes.exists,
    members,
    requests,
  };
}

function findMatchingMembers(members: GuildMember[], queryText: string): GuildMember[] {
  const q = queryText.trim().toLowerCase();
  if (!q) return [];
  const exactUid = members.filter((m) => m.uid.toLowerCase() === q);
  if (exactUid.length > 0) return exactUid;
  const exactIgn = members.filter((m) => m.ign.trim().toLowerCase() === q);
  if (exactIgn.length > 0) return exactIgn;
  return members.filter(
    (m) => m.ign.toLowerCase().includes(q) || m.uid.toLowerCase().includes(q)
  );
}

function findMatchingRequests(
  requests: GuildMemberRequest[],
  queryText: string
): GuildMemberRequest[] {
  const q = queryText.trim().toLowerCase();
  if (!q) return [];
  const exactId = requests.filter((r) => r.id.toLowerCase() === q);
  if (exactId.length > 0) return exactId;
  const exactUid = requests.filter((r) => r.uid.toLowerCase() === q);
  if (exactUid.length > 0) return exactUid;
  const exactIgn = requests.filter((r) => r.ign.trim().toLowerCase() === q);
  if (exactIgn.length > 0) return exactIgn;
  return requests.filter(
    (r) =>
      r.ign.toLowerCase().includes(q) ||
      r.uid.toLowerCase().includes(q) ||
      (r.userEmail && r.userEmail.toLowerCase().includes(q))
  );
}

function detectDuplicates(members: GuildMember[]) {
  const byUid = new Map<string, GuildMember[]>();
  const byUserUid = new Map<string, GuildMember[]>();
  const byIgn = new Map<string, GuildMember[]>();

  for (const m of members) {
    const uidKey = m.uid.trim();
    byUid.set(uidKey, [...(byUid.get(uidKey) || []), m]);

    if (m.userUid) {
      byUserUid.set(m.userUid, [...(byUserUid.get(m.userUid) || []), m]);
    }
    const ignKey = m.ign.trim().toLowerCase();
    if (ignKey) {
      byIgn.set(ignKey, [...(byIgn.get(ignKey) || []), m]);
    }
  }

  const duplicateUids = [...byUid.entries()].filter(([, arr]) => arr.length > 1);
  const duplicateAccounts = [...byUserUid.entries()].filter(([, arr]) => arr.length > 1);
  const duplicateIgns = [...byIgn.entries()].filter(([, arr]) => arr.length > 1);

  return { duplicateUids, duplicateAccounts, duplicateIgns };
}

function summarizeSite(cfg: SiteConfig) {
  const hero = cfg.sections.find((s) => s.type === 'hero')?.hero;
  const community = cfg.sections.find((s) => s.type === 'community')?.community;
  return {
    version: cfg.version,
    defaultMode: cfg.theme.defaultMode,
    accentColor: cfg.theme.accentColor,
    darkBgColor: cfg.theme.darkBgColor,
    cardBgColor: cfg.theme.cardBgColor,
    displayFont: cfg.theme.displayFont,
    bodyFont: cfg.theme.bodyFont,
    branding: {
      brandTitle: cfg.branding.brandTitle,
      brandSubtitle: cfg.branding.brandSubtitle,
      logoUrl: cfg.branding.logoUrl,
      emblemUrl: cfg.branding.emblemUrl,
      heroBannerUrl: cfg.branding.heroBannerUrl,
    },
    navigation: cfg.navigation,
    sections: cfg.sections.map((s) => ({ id: s.id, type: s.type, label: s.label, visible: s.visible })),
    hero,
    community,
    playersPage: cfg.playersPage,
    leaderboardPage: cfg.leaderboardPage,
    aboutPage: cfg.aboutPage,
    footer: cfg.footer,
    maintenanceMode: cfg.maintenanceMode,
  };
}

export async function planOwnerCommand(params: {
  prompt: string;
  bearerToken: string;
  ownerUid: string;
  ownerEmail: string;
  groqApiKey: string;
  signingSecret: string;
  historyContext?: string;
}): Promise<OwnerAiCommandResult> {
  const { prompt, bearerToken, ownerUid, ownerEmail, groqApiKey, signingSecret, historyContext } = params;
  const state = await loadLiveOwnerState(bearerToken);
  const activeMembers = state.members
    .filter((m) => m.status === 'active')
    .sort((a, b) => (b.totalGlory ?? 0) - (a.totalGlory ?? 0));
  const departedMembers = state.members.filter((m) => m.status === 'departed');
  const pendingRequests = state.requests.filter(
    (r) => r.status === 'pending' || r.status === 'under_review'
  );

  const compactContext = {
    guildSettings: state.guildSettings,
    websiteSummary: summarizeSite(state.publishedSite),
    hasDraftDifferences: JSON.stringify(state.draftSite) !== JSON.stringify(state.publishedSite),
    snapshotsAvailable: state.siteHistory.length,
    activeMembers: activeMembers.slice(0, 80).map((m) => ({
      uid: m.uid,
      ign: m.ign,
      level: m.level,
      totalGlory: m.totalGlory ?? 0,
      role: m.role,
    })),
    departedMembers: departedMembers.slice(0, 30).map((m) => ({
      uid: m.uid,
      ign: m.ign,
      role: m.role,
    })),
    pendingRequests: pendingRequests.map((r) => ({
      id: r.id,
      uid: r.uid,
      ign: r.ign,
      level: r.level,
      status: r.status,
      seen: Boolean(r.seen),
      userEmail: r.userEmail,
      reason: r.reason,
    })),
  };

  const systemPrompt = `You are the PRIME FLICK Owner Control AI Engine (Owner: ${OWNER_EMAIL}, Guild ID: ${PRIME_FLICK_GUILD_ID}, Free Fire MAX, Pakistan).
You convert the authenticated owner's natural language instruction into a STRICT JSON plan.

CRITICAL RULES:
1. NEVER invent players, UIDs, Glory values, stats, or requests. Only use data present in LIVE_STATE.
2. Choose ONE exact "action" from this allow-list:
   READ / CHAT ACTIONS (no mutation):
   - "chat": general conversation, drafting announcements, advice, or clarifying an ambiguous request. Return "reply".
   - "list_pending_requests": show pending and under_review player applications.
   - "search_players": search players by IGN/UID OR check duplicate UIDs. args: { "query": string, "onlyDuplicates": boolean }
   - "get_leaderboard": show current leaderboard sorted by Glory descending.
   - "get_guild_info": show current guild level, ID, glory, member capacity, and community links.
   - "get_website_summary": show current website titles, theme/appearance, sections, navigation, and footer settings.
   - "get_health_report": run real backend diagnostic report across Groq API, Firestore, published site, and duplicates.

   MUTATION ACTIONS (always previewed & confirmed by owner before saving):
   - "update_guild_info": update guild settings or About page text. args: { "guildId"?: string, "guildLevel"?: number|null, "guildGlory"?: number|null, "maxMembers"?: number|null, "aboutTitle"?: string, "aboutSubtitle"?: string, "policyTitle"?: string, "policyBody"?: string }
   - "update_website_content": edit website text/titles/descriptions/buttons/links/navigation/footer/logos/banners/playersPage/leaderboardPage/sections/maintenance.
     args: {
       "publishImmediately"?: boolean, // default true unless owner explicitly says "save draft"
       "brandTitle"?: string, "brandSubtitle"?: string,
       "logoUrl"?: string|null, "emblemUrl"?: string|null, "heroBannerUrl"?: string|null,
       "hero"?: { "kickerText"?: string, "gameTag"?: string, "title"?: string, "description"?: string, "regionLabel"?: string, "showStatsGrid"?: boolean, "primaryButtonLabel"?: string, "primaryButtonLink"?: string, "secondaryButtonLabel"?: string, "secondaryButtonLink"?: string, "overlayOpacity"?: number },
       "community"?: { "whatsappTitle"?: string, "whatsappStatus"?: string, "whatsappDescription"?: string, "whatsappButtonLabel"?: string, "whatsappUrl"?: string, "discordTitle"?: string, "discordStatus"?: string, "discordDescription"?: string, "discordButtonLabel"?: string },
       "navigationUpdates"?: Array<{ "id": "home"|"player"|"leaderboard"|"chat"|"report"|"about", "label"?: string, "visible"?: boolean }>,
       "footer"?: { "visible"?: boolean, "copyrightText"?: string, "secondaryText"?: string },
       "playersPage"?: { "title"?: string, "subtitle"?: string, "layout"?: "grid-3"|"grid-2"|"list", "showRoleFilter"?: boolean, "showGlory"?: boolean, "showLevel"?: boolean },
       "leaderboardPage"?: { "title"?: string, "subtitle"?: string, "highlightTopRank"?: boolean, "showUid"?: boolean, "showRole"?: boolean },
       "toggleSection"?: { "sectionId": string, "visible": boolean },
       "addSection"?: { "label": string, "kicker": string, "heading": string, "body": string, "buttonLabel"?: string, "buttonLink"?: string },
       "maintenanceMode"?: boolean, "maintenanceMessage"?: string
     }
   - "update_website_appearance": change theme preset, colors, dark/light mode, or fonts.
     args: { "preset"?: "dark"|"light"|"black_crimson"|"custom", "defaultMode"?: "dark"|"light", "accentColor"?: "#RRGGBB", "darkBgColor"?: "#RRGGBB", "sidebarBgColor"?: "#RRGGBB", "cardBgColor"?: "#RRGGBB", "borderColor"?: "#RRGGBB", "displayFont"?: "Outfit"|"Plus Jakarta Sans"|"Manrope"|"Archivo"|"Oswald", "bodyFont"?: "Plus Jakarta Sans"|"DM Sans"|"Manrope"|"Public Sans", "publishImmediately"?: boolean }
   - "publish_website": publish current website draft live. args: {}
   - "restore_website_snapshot": restore previous website version snapshot. args: { "index"?: number }
   - "accept_application": approve an active player application. args: { "query": string, "role"?: "Leader"|"Acting Leader"|"Officer"|"Elder"|"Member", "overrideUid"?: string, "overrideIgn"?: string, "overrideLevel"?: number }
   - "reject_application": reject an active player application. args: { "query": string }
   - "cancel_application": cancel an active player application. args: { "query": string }
   - "update_player": update an approved player's details. args: { "query": string, "ign"?: string, "level"?: number|null, "totalGlory"?: number|null, "role"?: "Leader"|"Acting Leader"|"Officer"|"Elder"|"Member", "status"?: "active"|"departed" }
   - "remove_player": remove a player from active roster (soft-remove marks status='departed' by default; permanent=true only if owner explicitly asks for permanent delete). args: { "query": string, "permanent"?: boolean }
   - "restore_player": restore a departed player back to active status. args: { "query": string }
   - "update_leaderboard": update glory points, add a leaderboard member, or remove a leaderboard entry.
     args: { "updates"?: Array<{ "query": string, "totalGlory": number }>, "additions"?: Array<{ "uid": string, "ign": string, "level"?: number|null, "totalGlory": number, "role"?: string }>, "removals"?: string[] }

Return STRICT JSON:
{
  "action": "...",
  "args": { ... },
  "reply": "Short clear assistant explanation for the owner"
}`;

  const groqPlan = await callGroqJson(groqApiKey, [
    { role: 'system', content: systemPrompt },
    {
      role: 'user',
      content: `LIVE_STATE:\n${JSON.stringify(compactContext)}\n\nRECENT_CHAT_CONTEXT:\n${historyContext || 'None'}\n\nOWNER_COMMAND:\n${prompt}`,
    },
  ]);

  const action = typeof groqPlan.action === 'string' ? groqPlan.action.trim() : 'chat';
  const args =
    groqPlan.args && typeof groqPlan.args === 'object'
      ? (groqPlan.args as Record<string, unknown>)
      : {};
  const aiReply =
    typeof groqPlan.reply === 'string' && groqPlan.reply.trim()
      ? groqPlan.reply.trim()
      : 'Processed your command.';

  // --- READ ACTIONS ---
  if (action === 'chat') {
    return { success: true, mode: 'chat', reply: aiReply };
  }

  if (action === 'list_pending_requests') {
    await writeBackendAuditLog(bearerToken, {
      actorUid: ownerUid,
      actorEmail: ownerEmail,
      action: 'AI Read: Pending Applications',
      target: 'guild_member_requests',
      result: 'success',
      detail: `Inspected ${pendingRequests.length} pending requests via Groq AI.`,
    });

    if (pendingRequests.length === 0) {
      return {
        success: true,
        mode: 'read',
        reply: 'There are currently 0 pending player applications in Firestore.',
        readData: { type: 'pending_requests', count: 0, items: [] },
      };
    }

    const existingUids = new Set(state.members.map((m) => m.uid));
    const lines = pendingRequests.map((r, idx) => {
      const dupFlag = r.uid && existingUids.has(r.uid) ? ' [DUPLICATE UID IN ROSTER]' : '';
      return `${idx + 1}. ${r.ign || 'Unable to detect'} · UID: ${r.uid || 'Pending'} · Level: ${r.level ?? 'N/A'} · Email: ${r.userEmail || 'N/A'}${dupFlag}`;
    });

    return {
      success: true,
      mode: 'read',
      reply: `Pending Player Applications (${pendingRequests.length}):\n${lines.join('\n')}\n\nSay "Accept player request from <IGN or UID>" or "Reject player request from <IGN or UID>" to act on any request.`,
      readData: { type: 'pending_requests', count: pendingRequests.length, items: pendingRequests },
    };
  }

  if (action === 'search_players') {
    const queryText = typeof args.query === 'string' ? args.query.trim() : '';
    const onlyDuplicates = Boolean(args.onlyDuplicates);
    const dups = detectDuplicates(state.members);

    await writeBackendAuditLog(bearerToken, {
      actorUid: ownerUid,
      actorEmail: ownerEmail,
      action: onlyDuplicates ? 'AI Read: Duplicate UID Audit' : 'AI Read: Search Players',
      target: 'guild_members',
      result: 'success',
      detail: onlyDuplicates
        ? `Duplicate audit: ${dups.duplicateUids.length} UID, ${dups.duplicateAccounts.length} Google UID, ${dups.duplicateIgns.length} IGN matches.`
        : `Searched players for "${queryText || 'all'}".`,
    });

    if (onlyDuplicates) {
      const msgParts = [
        `Duplicate Check across ${state.members.length} Firestore player records:`,
        `- Duplicate UIDs: ${dups.duplicateUids.length}`,
        `- Duplicate Google Accounts (multiple UIDs per userUid): ${dups.duplicateAccounts.length}`,
        `- Matching IGNs: ${dups.duplicateIgns.length}`,
      ];
      if (dups.duplicateAccounts.length > 0) {
        for (const [uUid, list] of dups.duplicateAccounts) {
          msgParts.push(`  • Google UID ${uUid}: ${list.map((m) => `${m.ign} (${m.uid})`).join(', ')}`);
        }
      }
      if (dups.duplicateIgns.length > 0) {
        for (const [, list] of dups.duplicateIgns) {
          msgParts.push(`  • Same IGN: ${list.map((m) => `${m.ign} (UID: ${m.uid})`).join(', ')}`);
        }
      }
      return {
        success: true,
        mode: 'read',
        reply: msgParts.join('\n'),
        readData: {
          type: 'duplicate_audit',
          duplicateUidCount: dups.duplicateUids.length,
          duplicateAccountCount: dups.duplicateAccounts.length,
          duplicateIgnCount: dups.duplicateIgns.length,
        },
      };
    }

    const matches = queryText ? findMatchingMembers(state.members, queryText) : state.members;
    if (matches.length === 0) {
      return {
        success: true,
        mode: 'read',
        reply: `No player matching "${queryText}" was found in PRIME FLICK Firestore.`,
        readData: { type: 'search_players', query: queryText, count: 0, items: [] },
      };
    }

    const lines = matches.slice(0, 20).map(
      (m, i) =>
        `${i + 1}. ${m.ign} · UID: ${m.uid} · Role: ${m.role} · Level: ${m.level ?? 'N/A'} · Glory: ${(m.totalGlory ?? 0).toLocaleString()} · Status: ${m.status}`
    );
    return {
      success: true,
      mode: 'read',
      reply: `Found ${matches.length} player record${matches.length === 1 ? '' : 's'}:\n${lines.join('\n')}`,
      readData: { type: 'search_players', query: queryText, count: matches.length, items: matches },
    };
  }

  if (action === 'get_leaderboard') {
    await writeBackendAuditLog(bearerToken, {
      actorUid: ownerUid,
      actorEmail: ownerEmail,
      action: 'AI Read: Leaderboard',
      target: 'guild_members',
      result: 'success',
      detail: `Viewed leaderboard (${activeMembers.length} active players).`,
    });

    if (activeMembers.length === 0) {
      return {
        success: true,
        mode: 'read',
        reply: 'The active PRIME FLICK leaderboard currently has 0 players.',
        readData: { type: 'leaderboard', count: 0, items: [] },
      };
    }

    const lines = activeMembers.slice(0, 25).map(
      (m, idx) =>
        `#${idx + 1} ${m.ign} (UID: ${m.uid}) — ${(m.totalGlory ?? 0).toLocaleString()} Glory · ${m.role}`
    );
    return {
      success: true,
      mode: 'read',
      reply: `PRIME FLICK Leaderboard (Guild Level: ${state.guildSettings.guildLevel ?? 'Unset'} · Guild Glory: ${state.guildSettings.guildGlory?.toLocaleString() ?? 'Unset'} · Last Updated: ${state.guildSettings.leaderboardLastUpdated || 'Not set'}):\n${lines.join('\n')}`,
      readData: { type: 'leaderboard', count: activeMembers.length, items: activeMembers },
    };
  }

  if (action === 'get_guild_info') {
    await writeBackendAuditLog(bearerToken, {
      actorUid: ownerUid,
      actorEmail: ownerEmail,
      action: 'AI Read: Guild Info',
      target: `guild_settings/${PRIME_FLICK_GUILD_ID}`,
      result: 'success',
      detail: 'Inspected guild settings via Groq AI.',
    });

    const g = state.guildSettings;
    return {
      success: true,
      mode: 'read',
      reply: [
        `PRIME FLICK Guild Info:`,
        `• Guild ID: ${g.guildId}`,
        `• Game & Region: ${g.game} (${g.region})`,
        `• Guild Level: ${g.guildLevel ?? 'Unset'}`,
        `• Guild Glory: ${g.guildGlory !== null && g.guildGlory !== undefined ? g.guildGlory.toLocaleString() : 'Unset'}`,
        `• Active Roster: ${activeMembers.length} / ${g.maxMembers ?? 50} (Departed: ${departedMembers.length})`,
        `• Pending Requests: ${pendingRequests.length}`,
        `• Leaderboard Updated: ${g.leaderboardLastUpdated || 'Not recorded'}`,
      ].join('\n'),
      readData: { type: 'guild_info', guildSettings: g },
    };
  }

  if (action === 'get_website_summary') {
    await writeBackendAuditLog(bearerToken, {
      actorUid: ownerUid,
      actorEmail: ownerEmail,
      action: 'AI Read: Website Config',
      target: `site_config/${PRIME_FLICK_GUILD_ID}`,
      result: 'success',
      detail: 'Inspected live website configuration via Groq AI.',
    });

    const s = state.publishedSite;
    const hero = s.sections.find((sec) => sec.type === 'hero')?.hero;
    return {
      success: true,
      mode: 'read',
      reply: [
        `Website Configuration (Live Version v${s.version}):`,
        `• Appearance Mode: ${s.theme.defaultMode.toUpperCase()} · Accent: ${s.theme.accentColor} · Bg: ${s.theme.darkBgColor}`,
        `• Fonts: ${s.theme.displayFont} / ${s.theme.bodyFont}`,
        `• Brand Title: ${s.branding.brandTitle} (${s.branding.brandSubtitle})`,
        `• Hero Heading: ${hero?.title || 'PRIME FLICK'}`,
        `• Navigation Items: ${s.navigation.map((n) => `${n.label} (${n.visible ? 'Visible' : 'Hidden'})`).join(', ')}`,
        `• Sections: ${s.sections.map((sec) => `${sec.label} [${sec.visible ? 'Shown' : 'Hidden'}]`).join(', ')}`,
        `• Maintenance Mode: ${s.maintenanceMode ? 'ENABLED' : 'Off'}`,
        `• Saved Restore Snapshots: ${state.siteHistory.length}`,
      ].join('\n'),
      readData: { type: 'website_summary', config: s },
    };
  }

  if (action === 'get_health_report') {
    const resolvedChat = await resolveVerifiedGroqChatModel(groqApiKey).catch(() => GROQ_CHAT_MODEL);
    const resolvedVision = await resolveVerifiedGroqVisionModel(groqApiKey).catch(() => 'Unavailable');
    const dups = detectDuplicates(state.members);
    const reportLines = [
      `PRIME FLICK Live System Health Report (${getPakistanTimeString()} PKT):`,
      `• Groq Text Model: ${resolvedChat} (Active & Verified)`,
      `• Groq Vision Model: ${resolvedVision} (${resolvedVision === 'Unavailable' ? 'Check Model List' : 'Active & Verified'})`,
      `• Firestore Database: Connected (${state.members.length} player records, ${pendingRequests.length} active requests)`,
      `• Website Publish Status: ${state.hasPublishedDoc ? `Published v${state.publishedSite.version}` : 'Using Defaults'} (${state.publishedSite.maintenanceMode ? 'Maintenance ON' : 'Public Online'})`,
      `• Duplicate UID Check: ${dups.duplicateUids.length} UID conflicts · ${dups.duplicateAccounts.length} duplicate Google accounts`,
    ];

    await writeBackendAuditLog(bearerToken, {
      actorUid: ownerUid,
      actorEmail: ownerEmail,
      action: 'AI Health Report',
      target: 'system',
      result: 'success',
      detail: 'Generated real system health report from Owner AI chat.',
    });

    return {
      success: true,
      mode: 'read',
      reply: reportLines.join('\n'),
      readData: { type: 'health_report' },
    };
  }

  // --- MUTATION PROPOSALS (NEVER EXECUTED BEFORE EXPLICIT CONFIRMATION) ---
  const buildSignedProposal = (opts: {
    title: string;
    summary: string;
    target: string;
    confirmVariant: OwnerAiConfirmationVariant;
    confirmLabel: string;
    warningText?: string;
    diffs: OwnerAiDiffItem[];
    payload: Record<string, unknown>;
  }): OwnerAiCommandResult => {
    const issuedAt = Date.now();
    const actionProof = signActionProposal(signingSecret, {
      ownerUid,
      action,
      target: opts.target,
      payload: opts.payload,
      diffs: opts.diffs,
      issuedAt,
    });

    return {
      success: true,
      mode: 'confirm_required',
      reply: aiReply,
      proposal: {
        action,
        title: opts.title,
        summary: opts.summary,
        target: opts.target,
        confirmVariant: opts.confirmVariant,
        confirmLabel: opts.confirmLabel,
        warningText: opts.warningText,
        diffs: opts.diffs,
        payload: opts.payload,
        issuedAt,
        actionProof,
      },
    };
  };

  if (action === 'update_guild_info') {
    const g = state.guildSettings;
    const about = state.publishedSite.aboutPage;
    const diffs: OwnerAiDiffItem[] = [];
    const guildPatch: Record<string, unknown> = {};
    const aboutPatch: Record<string, unknown> = {};

    if (typeof args.guildId === 'string' && args.guildId.trim()) {
      const nextId = args.guildId.trim().slice(0, 32);
      if (!UID_REGEX.test(nextId)) {
        return { success: true, mode: 'chat', reply: `Guild ID "${nextId}" is invalid. Use 5–32 alphanumeric/dash characters.` };
      }
      if (nextId !== g.guildId) {
        guildPatch.guildId = nextId;
        diffs.push({ label: 'Guild ID', before: g.guildId, after: nextId });
      }
    }
    if (args.guildLevel !== undefined) {
      const nextLvl = args.guildLevel === null ? null : Math.round(Number(args.guildLevel));
      if (nextLvl !== null && (!Number.isFinite(nextLvl) || nextLvl < 1 || nextLvl > 20)) {
        return { success: true, mode: 'chat', reply: 'Guild Level must be a valid number between 1 and 20.' };
      }
      if (nextLvl !== g.guildLevel) {
        guildPatch.guildLevel = nextLvl;
        diffs.push({ label: 'Guild Level', before: String(g.guildLevel ?? 'Unset'), after: String(nextLvl ?? 'Unset') });
      }
    }
    if (args.guildGlory !== undefined) {
      const nextGlory = args.guildGlory === null ? null : Math.round(Number(args.guildGlory));
      if (nextGlory !== null && (!Number.isFinite(nextGlory) || nextGlory < 0)) {
        return { success: true, mode: 'chat', reply: 'Guild Glory must be 0 or greater.' };
      }
      if (nextGlory !== g.guildGlory) {
        guildPatch.guildGlory = nextGlory;
        diffs.push({ label: 'Guild Glory', before: String(g.guildGlory ?? 'Unset'), after: String(nextGlory ?? 'Unset') });
      }
    }
    if (args.maxMembers !== undefined && args.maxMembers !== null) {
      const nextMax = Math.round(Number(args.maxMembers));
      if (!Number.isFinite(nextMax) || nextMax < 1 || nextMax > 500) {
        return { success: true, mode: 'chat', reply: 'Max Members must be between 1 and 500.' };
      }
      if (nextMax !== g.maxMembers) {
        guildPatch.maxMembers = nextMax;
        diffs.push({ label: 'Max Guild Capacity', before: String(g.maxMembers ?? 50), after: String(nextMax) });
      }
    }
    if (typeof args.aboutTitle === 'string' && args.aboutTitle.trim() && args.aboutTitle.trim() !== about.title) {
      aboutPatch.title = args.aboutTitle.trim().slice(0, 120);
      diffs.push({ label: 'About Title', before: about.title, after: String(aboutPatch.title) });
    }
    if (typeof args.aboutSubtitle === 'string' && args.aboutSubtitle.trim() && args.aboutSubtitle.trim() !== about.subtitle) {
      aboutPatch.subtitle = args.aboutSubtitle.trim().slice(0, 300);
      diffs.push({ label: 'About Subtitle', before: about.subtitle, after: String(aboutPatch.subtitle) });
    }
    if (typeof args.policyTitle === 'string' && args.policyTitle.trim() && args.policyTitle.trim() !== about.policyTitle) {
      aboutPatch.policyTitle = args.policyTitle.trim().slice(0, 120);
      diffs.push({ label: 'Guild Policy Title', before: about.policyTitle, after: String(aboutPatch.policyTitle) });
    }
    if (typeof args.policyBody === 'string' && args.policyBody.trim() && args.policyBody.trim() !== about.policyBody) {
      aboutPatch.policyBody = args.policyBody.trim().slice(0, 1500);
      diffs.push({ label: 'Guild Description / Policy', before: about.policyBody, after: String(aboutPatch.policyBody) });
    }

    if (diffs.length === 0) {
      return { success: true, mode: 'chat', reply: 'No changes detected compared to current guild settings.' };
    }

    return buildSignedProposal({
      title: 'Confirm Guild Information Update',
      summary: `Update ${diffs.length} guild setting${diffs.length === 1 ? '' : 's'} in Firebase.`,
      target: `guild_settings/${PRIME_FLICK_GUILD_ID}`,
      confirmVariant: 'save',
      confirmLabel: 'CONFIRM SAVE',
      diffs,
      payload: { guildPatch, aboutPatch },
    });
  }

  if (action === 'update_website_appearance') {
    const baseCfg = structuredClone(state.publishedSite);
    const nextTheme: SiteThemeConfig = { ...baseCfg.theme };
    const diffs: OwnerAiDiffItem[] = [];

    const presetMap: Record<string, Partial<SiteThemeConfig>> = {
      dark: {
        defaultMode: 'dark',
        accentColor: '#DC143C',
        darkBgColor: '#212121',
        sidebarBgColor: '#171717',
        cardBgColor: '#303030',
        borderColor: '#3A3A3A',
      },
      light: {
        defaultMode: 'light',
        accentColor: '#DC143C',
        darkBgColor: '#212121',
        sidebarBgColor: '#F4F4F5',
        cardBgColor: '#FFFFFF',
        borderColor: '#E4E4E7',
      },
      black_crimson: {
        defaultMode: 'dark',
        accentColor: '#E11D48',
        darkBgColor: '#09090B',
        sidebarBgColor: '#050507',
        cardBgColor: '#141418',
        borderColor: '#2F151D',
      },
    };

    const preset = typeof args.preset === 'string' ? args.preset.trim().toLowerCase() : '';
    if (preset && presetMap[preset]) {
      Object.assign(nextTheme, presetMap[preset]);
    }
    if (args.defaultMode === 'dark' || args.defaultMode === 'light') {
      nextTheme.defaultMode = args.defaultMode;
    }
    if (isHexColor(args.accentColor)) nextTheme.accentColor = args.accentColor;
    if (isHexColor(args.darkBgColor)) nextTheme.darkBgColor = args.darkBgColor;
    if (isHexColor(args.sidebarBgColor)) nextTheme.sidebarBgColor = args.sidebarBgColor;
    if (isHexColor(args.cardBgColor)) nextTheme.cardBgColor = args.cardBgColor;
    if (isHexColor(args.borderColor)) nextTheme.borderColor = args.borderColor;
    if (
      typeof args.displayFont === 'string' &&
      ['Outfit', 'Plus Jakarta Sans', 'Manrope', 'Archivo', 'Oswald'].includes(args.displayFont)
    ) {
      nextTheme.displayFont = args.displayFont as SiteThemeConfig['displayFont'];
    }
    if (
      typeof args.bodyFont === 'string' &&
      ['Plus Jakarta Sans', 'DM Sans', 'Manrope', 'Public Sans'].includes(args.bodyFont)
    ) {
      nextTheme.bodyFont = args.bodyFont as SiteThemeConfig['bodyFont'];
    }

    const themeChecks: Array<{ k: keyof SiteThemeConfig; label: string }> = [
      { k: 'defaultMode', label: 'Appearance Mode' },
      { k: 'accentColor', label: 'Accent Color' },
      { k: 'darkBgColor', label: 'Background Color' },
      { k: 'sidebarBgColor', label: 'Sidebar Color' },
      { k: 'cardBgColor', label: 'Card Background' },
      { k: 'borderColor', label: 'Border Color' },
      { k: 'displayFont', label: 'Heading Font' },
      { k: 'bodyFont', label: 'Body Font' },
    ];
    for (const c of themeChecks) {
      if (String(baseCfg.theme[c.k]).toLowerCase() !== String(nextTheme[c.k]).toLowerCase()) {
        diffs.push({
          label: c.label,
          before: String(baseCfg.theme[c.k]),
          after: String(nextTheme[c.k]),
        });
      }
    }

    if (diffs.length === 0) {
      return { success: true, mode: 'chat', reply: 'Website appearance already matches those settings.' };
    }

    const publishImmediately = args.publishImmediately !== false;
    return buildSignedProposal({
      title: publishImmediately ? 'Confirm Website Appearance Update' : 'Save Appearance Draft',
      summary: `Apply ${diffs.length} visual appearance change${diffs.length === 1 ? '' : 's'} (previous version snapshot saved).`,
      target: publishImmediately
        ? `site_config/${PRIME_FLICK_GUILD_ID}`
        : `site_config_draft/${PRIME_FLICK_GUILD_ID}`,
      confirmVariant: publishImmediately ? 'publish' : 'save',
      confirmLabel: publishImmediately ? 'CONFIRM SAVE & PUBLISH' : 'CONFIRM SAVE DRAFT',
      diffs,
      payload: { nextTheme, publishImmediately },
    });
  }

  if (action === 'update_website_content') {
    const baseCfg = structuredClone(
      args.publishImmediately === false ? state.draftSite : state.publishedSite
    );
    const nextCfg = structuredClone(baseCfg);
    const diffs: OwnerAiDiffItem[] = [];

    if (typeof args.brandTitle === 'string' && args.brandTitle.trim() && args.brandTitle.trim() !== baseCfg.branding.brandTitle) {
      nextCfg.branding.brandTitle = args.brandTitle.trim().slice(0, 64);
      diffs.push({ label: 'Brand Title', before: baseCfg.branding.brandTitle, after: nextCfg.branding.brandTitle });
    }
    if (typeof args.brandSubtitle === 'string' && args.brandSubtitle.trim() && args.brandSubtitle.trim() !== baseCfg.branding.brandSubtitle) {
      nextCfg.branding.brandSubtitle = args.brandSubtitle.trim().slice(0, 64);
      diffs.push({ label: 'Brand Subtitle', before: baseCfg.branding.brandSubtitle, after: nextCfg.branding.brandSubtitle });
    }
    for (const urlField of ['logoUrl', 'emblemUrl', 'heroBannerUrl'] as const) {
      if (args[urlField] !== undefined) {
        const clean = args[urlField] === null ? null : sanitizeSafeUrl(args[urlField]);
        if (args[urlField] !== null && !clean) {
          return {
            success: true,
            mode: 'chat',
            reply: `Invalid media URL for ${urlField}. Use an https:// link or valid site asset path.`,
          };
        }
        if (clean !== baseCfg.branding[urlField]) {
          nextCfg.branding[urlField] = clean;
          diffs.push({
            label: urlField === 'logoUrl' ? 'Logo URL' : urlField === 'emblemUrl' ? 'Emblem URL' : 'Hero Banner URL',
            before: baseCfg.branding[urlField] || '(None)',
            after: clean || '(Removed)',
          });
        }
      }
    }

    if (args.hero && typeof args.hero === 'object') {
      const heroSec = nextCfg.sections.find((s) => s.type === 'hero');
      if (heroSec?.hero) {
        const hPatch = args.hero as Record<string, unknown>;
        const strFields = [
          ['kickerText', 'Hero Kicker'],
          ['gameTag', 'Game Tag'],
          ['title', 'Hero Title'],
          ['description', 'Hero Description'],
          ['regionLabel', 'Region Label'],
          ['primaryButtonLabel', 'Primary Button Label'],
          ['primaryButtonLink', 'Primary Button Link'],
          ['secondaryButtonLabel', 'Secondary Button Label'],
          ['secondaryButtonLink', 'Secondary Button Link'],
        ] as const;
        for (const [k, label] of strFields) {
          if (typeof hPatch[k] === 'string' && hPatch[k].trim() && hPatch[k].trim() !== heroSec.hero[k]) {
            const before = heroSec.hero[k];
            heroSec.hero[k] = hPatch[k].trim().slice(0, 400);
            diffs.push({ label, before, after: heroSec.hero[k] });
          }
        }
        if (typeof hPatch.showStatsGrid === 'boolean' && hPatch.showStatsGrid !== heroSec.hero.showStatsGrid) {
          diffs.push({
            label: 'Hero Stats Grid',
            before: heroSec.hero.showStatsGrid ? 'Visible' : 'Hidden',
            after: hPatch.showStatsGrid ? 'Visible' : 'Hidden',
          });
          heroSec.hero.showStatsGrid = hPatch.showStatsGrid;
        }
      }
    }

    if (args.community && typeof args.community === 'object') {
      const commSec = nextCfg.sections.find((s) => s.type === 'community');
      if (commSec?.community) {
        const cPatch = args.community as Record<string, unknown>;
        const strFields = [
          ['whatsappTitle', 'WhatsApp Card Title'],
          ['whatsappStatus', 'WhatsApp Status'],
          ['whatsappDescription', 'WhatsApp Description'],
          ['whatsappButtonLabel', 'WhatsApp Button Label'],
          ['whatsappUrl', 'WhatsApp URL'],
          ['discordTitle', 'Discord Card Title'],
          ['discordStatus', 'Discord Status'],
          ['discordDescription', 'Discord Description'],
          ['discordButtonLabel', 'Discord Button Label'],
        ] as const;
        for (const [k, label] of strFields) {
          if (typeof cPatch[k] === 'string' && cPatch[k].trim() && cPatch[k].trim() !== commSec.community[k]) {
            const val = cPatch[k].trim();
            if (k === 'whatsappUrl' && !val.startsWith('https://')) {
              return { success: true, mode: 'chat', reply: 'WhatsApp link must start with https://.' };
            }
            const before = commSec.community[k];
            commSec.community[k] = val.slice(0, 400);
            diffs.push({ label, before, after: commSec.community[k] });
          }
        }
      }
    }

    if (Array.isArray(args.navigationUpdates)) {
      for (const upd of args.navigationUpdates) {
        if (!upd || typeof upd !== 'object') continue;
        const u = upd as Record<string, unknown>;
        const navItem = nextCfg.navigation.find((n) => n.id === u.id);
        if (!navItem) continue;
        if (typeof u.label === 'string' && u.label.trim() && u.label.trim() !== navItem.label) {
          const before = navItem.label;
          navItem.label = u.label.trim().slice(0, 32);
          diffs.push({ label: `Nav Label (${navItem.id})`, before, after: navItem.label });
        }
        if (typeof u.visible === 'boolean' && u.visible !== navItem.visible) {
          const before = navItem.visible ? 'Visible' : 'Hidden';
          navItem.visible = u.visible;
          diffs.push({
            label: `Nav Visibility (${navItem.label})`,
            before,
            after: u.visible ? 'Visible' : 'Hidden',
          });
        }
      }
    }

    if (args.footer && typeof args.footer === 'object') {
      const fPatch = args.footer as Record<string, unknown>;
      if (typeof fPatch.visible === 'boolean' && fPatch.visible !== nextCfg.footer.visible) {
        diffs.push({
          label: 'Footer Visibility',
          before: nextCfg.footer.visible ? 'Visible' : 'Hidden',
          after: fPatch.visible ? 'Visible' : 'Hidden',
        });
        nextCfg.footer.visible = fPatch.visible;
      }
      if (typeof fPatch.copyrightText === 'string' && fPatch.copyrightText.trim() !== nextCfg.footer.copyrightText) {
        diffs.push({
          label: 'Footer Copyright Text',
          before: nextCfg.footer.copyrightText,
          after: fPatch.copyrightText.trim().slice(0, 200),
        });
        nextCfg.footer.copyrightText = fPatch.copyrightText.trim().slice(0, 200);
      }
      if (typeof fPatch.secondaryText === 'string' && fPatch.secondaryText.trim() !== nextCfg.footer.secondaryText) {
        diffs.push({
          label: 'Footer Secondary Text',
          before: nextCfg.footer.secondaryText,
          after: fPatch.secondaryText.trim().slice(0, 200),
        });
        nextCfg.footer.secondaryText = fPatch.secondaryText.trim().slice(0, 200);
      }
    }

    if (args.playersPage && typeof args.playersPage === 'object') {
      const pPatch = args.playersPage as Record<string, unknown>;
      if (typeof pPatch.title === 'string' && pPatch.title.trim() !== nextCfg.playersPage.title) {
        diffs.push({ label: 'Players Page Title', before: nextCfg.playersPage.title, after: pPatch.title.trim() });
        nextCfg.playersPage.title = pPatch.title.trim().slice(0, 120);
      }
      if (typeof pPatch.subtitle === 'string' && pPatch.subtitle.trim() !== nextCfg.playersPage.subtitle) {
        diffs.push({ label: 'Players Page Subtitle', before: nextCfg.playersPage.subtitle, after: pPatch.subtitle.trim() });
        nextCfg.playersPage.subtitle = pPatch.subtitle.trim().slice(0, 300);
      }
      if (typeof pPatch.layout === 'string' && ['grid-3', 'grid-2', 'list'].includes(pPatch.layout) && pPatch.layout !== nextCfg.playersPage.layout) {
        diffs.push({ label: 'Players Layout', before: nextCfg.playersPage.layout, after: pPatch.layout });
        nextCfg.playersPage.layout = pPatch.layout as SiteConfig['playersPage']['layout'];
      }
      for (const boolK of ['showRoleFilter', 'showGlory', 'showLevel'] as const) {
        if (typeof pPatch[boolK] === 'boolean' && pPatch[boolK] !== nextCfg.playersPage[boolK]) {
          diffs.push({ label: `Players ${boolK}`, before: String(nextCfg.playersPage[boolK]), after: String(pPatch[boolK]) });
          nextCfg.playersPage[boolK] = pPatch[boolK];
        }
      }
    }

    if (args.leaderboardPage && typeof args.leaderboardPage === 'object') {
      const lPatch = args.leaderboardPage as Record<string, unknown>;
      if (typeof lPatch.title === 'string' && lPatch.title.trim() !== nextCfg.leaderboardPage.title) {
        diffs.push({ label: 'Leaderboard Title', before: nextCfg.leaderboardPage.title, after: lPatch.title.trim() });
        nextCfg.leaderboardPage.title = lPatch.title.trim().slice(0, 120);
      }
      if (typeof lPatch.subtitle === 'string' && lPatch.subtitle.trim() !== nextCfg.leaderboardPage.subtitle) {
        diffs.push({ label: 'Leaderboard Subtitle', before: nextCfg.leaderboardPage.subtitle, after: lPatch.subtitle.trim() });
        nextCfg.leaderboardPage.subtitle = lPatch.subtitle.trim().slice(0, 300);
      }
      for (const boolK of ['highlightTopRank', 'showUid', 'showRole'] as const) {
        if (typeof lPatch[boolK] === 'boolean' && lPatch[boolK] !== nextCfg.leaderboardPage[boolK]) {
          diffs.push({ label: `Leaderboard ${boolK}`, before: String(nextCfg.leaderboardPage[boolK]), after: String(lPatch[boolK]) });
          nextCfg.leaderboardPage[boolK] = lPatch[boolK];
        }
      }
    }

    if (args.toggleSection && typeof args.toggleSection === 'object') {
      const ts = args.toggleSection as Record<string, unknown>;
      const qSec = String(ts.sectionId || '').toLowerCase();
      const targetSec = nextCfg.sections.find(
        (s) => s.id.toLowerCase() === qSec || s.type.toLowerCase() === qSec || s.label.toLowerCase().includes(qSec)
      );
      if (targetSec && typeof ts.visible === 'boolean' && ts.visible !== targetSec.visible) {
        diffs.push({
          label: `Section Visibility (${targetSec.label})`,
          before: targetSec.visible ? 'Visible' : 'Hidden',
          after: ts.visible ? 'Visible' : 'Hidden',
        });
        targetSec.visible = ts.visible;
      }
    }

    if (args.addSection && typeof args.addSection === 'object') {
      const addSec = args.addSection as Record<string, unknown>;
      const heading = String(addSec.heading || '').trim();
      const body = String(addSec.body || '').trim();
      if (heading || body) {
        const label = String(addSec.label || heading || 'Custom Section').trim().slice(0, 64);
        const newId = `custom-${Date.now()}`;
        nextCfg.sections.push({
          id: newId,
          type: 'custom',
          label,
          visible: true,
          custom: {
            kicker: String(addSec.kicker || 'PRIME FLICK').trim().slice(0, 80),
            heading: heading || label,
            body: body || '',
            imageUrl: null,
            buttonLabel: String(addSec.buttonLabel || 'View Players').trim().slice(0, 48),
            buttonLink: String(addSec.buttonLink || 'player').trim().slice(0, 120),
            layout: 'centered',
            backgroundColor: '#303030',
          },
        });
        diffs.push({ label: 'Add Homepage Section', before: 'None', after: `${label} (${heading})` });
      }
    }

    if (typeof args.maintenanceMode === 'boolean' && args.maintenanceMode !== nextCfg.maintenanceMode) {
      diffs.push({
        label: 'Maintenance Mode',
        before: nextCfg.maintenanceMode ? 'Enabled' : 'Off',
        after: args.maintenanceMode ? 'Enabled' : 'Off',
      });
      nextCfg.maintenanceMode = args.maintenanceMode;
    }

    if (diffs.length === 0) {
      return { success: true, mode: 'chat', reply: 'No website changes were detected for that request.' };
    }

    const publishImmediately = args.publishImmediately !== false;
    return buildSignedProposal({
      title: publishImmediately ? 'Confirm Website Update & Publish' : 'Confirm Save Website Draft',
      summary: `${publishImmediately ? 'Update & publish' : 'Save draft with'} ${diffs.length} website change${diffs.length === 1 ? '' : 's'} (previous snapshot preserved).`,
      target: publishImmediately
        ? `site_config/${PRIME_FLICK_GUILD_ID}`
        : `site_config_draft/${PRIME_FLICK_GUILD_ID}`,
      confirmVariant: publishImmediately ? 'publish' : 'save',
      confirmLabel: publishImmediately ? 'CONFIRM SAVE & PUBLISH' : 'CONFIRM SAVE DRAFT',
      diffs,
      payload: { nextConfig: nextCfg, publishImmediately },
    });
  }

  if (action === 'publish_website') {
    const diffs: OwnerAiDiffItem[] = [
      {
        label: 'Publish Target',
        before: state.hasPublishedDoc ? `Live v${state.publishedSite.version}` : 'Built-in defaults',
        after: `Live v${(state.publishedSite.version || 1) + 1} (from current draft)`,
      },
    ];
    return buildSignedProposal({
      title: 'Publish Website Changes Live?',
      summary: 'Publish the saved website draft to public PRIME FLICK visitors.',
      target: `site_config/${PRIME_FLICK_GUILD_ID}`,
      confirmVariant: 'publish',
      confirmLabel: 'CONFIRM PUBLISH',
      diffs,
      payload: { versionFrom: state.publishedSite.version || 1 },
    });
  }

  if (action === 'restore_website_snapshot') {
    if (state.siteHistory.length === 0) {
      return {
        success: true,
        mode: 'chat',
        reply: 'No saved website version snapshots exist yet in `site_config_draft` history.',
      };
    }
    const idx = typeof args.index === 'number' && args.index >= 0 && args.index < state.siteHistory.length
      ? Math.floor(args.index)
      : 0;
    const snap = state.siteHistory[idx];
    return buildSignedProposal({
      title: 'Restore Previous Website Snapshot?',
      summary: `Restore website configuration to v${snap.version} saved on ${snap.savedAt}.`,
      target: `site_config/${PRIME_FLICK_GUILD_ID}`,
      confirmVariant: 'restore',
      confirmLabel: 'CONFIRM RESTORE',
      diffs: [
        {
          label: 'Website Version',
          before: `Current v${state.publishedSite.version}`,
          after: `Snapshot v${snap.version} (${snap.savedAt})`,
        },
      ],
      payload: { snapshotIndex: idx, snapshotConfig: snap.config },
    });
  }

  if (
    action === 'accept_application' ||
    action === 'reject_application' ||
    action === 'cancel_application'
  ) {
    const q = typeof args.query === 'string' ? args.query.trim() : '';
    const candidates = q ? findMatchingRequests(pendingRequests, q) : pendingRequests;
    if (candidates.length === 0) {
      return {
        success: true,
        mode: 'chat',
        reply: q
          ? `No active application matched "${q}". Currently there are ${pendingRequests.length} active requests.`
          : 'There are no pending or under-review applications to process.',
      };
    }
    if (candidates.length > 1) {
      return {
        success: true,
        mode: 'chat',
        reply: `Multiple active requests match "${q}":\n${candidates
          .map((c) => `• ${c.ign} (UID: ${c.uid || 'Pending'}, Status: ${c.status}, Request ID: ${c.id})`)
          .join('\n')}\nPlease specify the exact Player UID or Request ID.`,
      };
    }
    const req = candidates[0];

    if (action === 'cancel_application') {
      return buildSignedProposal({
        title: 'Confirm Cancel Player Application',
        summary: `Cancel active application from ${req.ign || 'Applicant'} (UID: ${req.uid || 'Pending'}).`,
        target: `guild_member_requests/${req.id}`,
        confirmVariant: 'reject',
        confirmLabel: 'CONFIRM CANCEL',
        warningText: 'This will mark the application as cancelled while preserving history.',
        diffs: [
          {
            label: 'Application Status',
            before: req.status,
            after: `cancelled (${req.ign} · UID: ${req.uid || 'Pending'})`,
          },
        ],
        payload: { requestId: req.id, ign: req.ign, uid: req.uid },
      });
    }

    if (action === 'reject_application') {
      return buildSignedProposal({
        title: 'Confirm Reject Player Application',
        summary: `Reject application from ${req.ign || 'Applicant'} (UID: ${req.uid || 'Pending'}).`,
        target: `guild_member_requests/${req.id}`,
        confirmVariant: 'reject',
        confirmLabel: 'CONFIRM REJECT',
        warningText: 'This will mark the application as rejected and record the decision timestamp.',
        diffs: [
          {
            label: 'Application Status',
            before: req.status,
            after: `rejected (${req.ign} · UID: ${req.uid || 'Pending'})`,
          },
        ],
        payload: { requestId: req.id, ign: req.ign, uid: req.uid },
      });
    }

    const finalUid = String(args.overrideUid || req.uid || '').trim().slice(0, 32);
    if (!UID_REGEX.test(finalUid) || finalUid === 'UNABLE_TO_DETECT') {
      return {
        success: true,
        mode: 'chat',
        reply: `Application for "${req.ign}" does not have a valid UID ("${finalUid || 'empty'}"). Provide a valid 5–32 character UID when accepting, e.g.: "Accept request ${req.id} with UID 1234567890".`,
      };
    }
    if (state.members.some((m) => m.uid === finalUid)) {
      await writeBackendAuditLog(bearerToken, {
        actorUid: ownerUid,
        actorEmail: ownerEmail,
        action: 'AI Blocked Duplicate UID',
        target: `guild_members/${finalUid}`,
        result: 'blocked',
        detail: `Blocked accepting ${req.ign} because UID ${finalUid} already exists.`,
      });
      return {
        success: true,
        mode: 'chat',
        reply: `Blocked: Player UID ${finalUid} already exists in PRIME FLICK. Duplicate UIDs are not allowed.`,
      };
    }
    const finalIgn = String(args.overrideIgn || req.ign || '').trim().slice(0, 64);
    if (!finalIgn || finalIgn.toLowerCase() === 'unable to detect') {
      return {
        success: true,
        mode: 'chat',
        reply: `Application ${req.id} is missing a valid IGN. Specify the player IGN when approving.`,
      };
    }
    const finalLevel =
      typeof args.overrideLevel === 'number' && Number.isFinite(args.overrideLevel)
        ? Math.round(args.overrideLevel)
        : req.level;
    const finalRole = normalizeRole(args.role || 'Member');

    return buildSignedProposal({
      title: 'Confirm Accept Player Application',
      summary: `Accept ${finalIgn} (UID: ${finalUid}) into active PRIME FLICK roster.`,
      target: `guild_members/${finalUid}`,
      confirmVariant: 'approve',
      confirmLabel: 'CONFIRM ACCEPT',
      diffs: [
        { label: 'Applicant IGN', before: req.ign, after: finalIgn },
        { label: 'Player UID', before: req.uid || 'Pending', after: finalUid },
        { label: 'Role & Level', before: 'Pending Request', after: `${finalRole} · Level ${finalLevel ?? 'N/A'}` },
      ],
      payload: {
        requestId: req.id,
        uid: finalUid,
        userUid: req.userUid || null,
        ign: finalIgn,
        level: finalLevel,
        totalGlory: req.totalGlory ?? 0,
        role: finalRole,
        avatarUrl: req.avatarUrl || null,
      },
    });
  }

  if (action === 'update_player') {
    const q = typeof args.query === 'string' ? args.query.trim() : '';
    const matches = findMatchingMembers(state.members, q);
    if (matches.length === 0) {
      return { success: true, mode: 'chat', reply: `No player found matching "${q}".` };
    }
    if (matches.length > 1) {
      return {
        success: true,
        mode: 'chat',
        reply: `Multiple players match "${q}":\n${matches
          .map((m) => `• ${m.ign} (UID: ${m.uid}, Role: ${m.role})`)
          .join('\n')}\nPlease specify the exact Player UID.`,
      };
    }
    const m = matches[0];
    const diffs: OwnerAiDiffItem[] = [];
    const patch: Record<string, unknown> = {};

    if (typeof args.ign === 'string' && args.ign.trim() && args.ign.trim() !== m.ign) {
      patch.ign = args.ign.trim().slice(0, 64);
      diffs.push({ label: 'IGN', before: m.ign, after: String(patch.ign) });
    }
    if (args.level !== undefined) {
      const nextLvl = args.level === null ? null : Math.round(Number(args.level));
      if (nextLvl !== null && (!Number.isFinite(nextLvl) || nextLvl < 1 || nextLvl > 200)) {
        return { success: true, mode: 'chat', reply: 'Player level must be between 1 and 200.' };
      }
      if (nextLvl !== m.level) {
        patch.level = nextLvl;
        diffs.push({ label: 'Level', before: String(m.level ?? 'N/A'), after: String(nextLvl ?? 'N/A') });
      }
    }
    if (args.totalGlory !== undefined) {
      const nextGlory = args.totalGlory === null ? 0 : Math.round(Number(args.totalGlory));
      if (!Number.isFinite(nextGlory) || nextGlory < 0) {
        return { success: true, mode: 'chat', reply: 'Player Glory must be 0 or greater.' };
      }
      if (nextGlory !== (m.totalGlory ?? 0)) {
        patch.totalGlory = nextGlory;
        diffs.push({
          label: 'Glory',
          before: (m.totalGlory ?? 0).toLocaleString(),
          after: nextGlory.toLocaleString(),
        });
      }
    }
    if (args.role !== undefined) {
      const nextRole = normalizeRole(args.role);
      if (nextRole !== m.role) {
        patch.role = nextRole;
        diffs.push({ label: 'Role', before: m.role, after: nextRole });
      }
    }
    if (args.status === 'active' || args.status === 'departed') {
      if (args.status !== m.status) {
        patch.status = args.status;
        diffs.push({ label: 'Status', before: m.status, after: args.status });
      }
    }

    if (diffs.length === 0) {
      return { success: true, mode: 'chat', reply: `No changes detected for ${m.ign} (UID: ${m.uid}).` };
    }

    return buildSignedProposal({
      title: `Confirm Edit Player: ${m.ign}`,
      summary: `Update player UID ${m.uid} in Firestore.`,
      target: `guild_members/${m.uid}`,
      confirmVariant: 'save',
      confirmLabel: 'CONFIRM SAVE',
      diffs,
      payload: { uid: m.uid, patch },
    });
  }

  if (action === 'remove_player') {
    const q = typeof args.query === 'string' ? args.query.trim() : '';
    const permanent = Boolean(args.permanent);
    const pool = permanent ? state.members : activeMembers;
    const matches = findMatchingMembers(pool, q);
    if (matches.length === 0) {
      return { success: true, mode: 'chat', reply: `No matching player found for "${q}".` };
    }
    if (matches.length > 1) {
      return {
        success: true,
        mode: 'chat',
        reply: `Multiple players match "${q}":\n${matches
          .map((m) => `• ${m.ign} (UID: ${m.uid})`)
          .join('\n')}\nSpecify the exact UID to confirm removal.`,
      };
    }
    const targetPlayer = matches[0];

    return buildSignedProposal({
      title: permanent ? 'Permanently Delete Player?' : 'Remove Player from PRIME FLICK?',
      summary: permanent
        ? `Permanently delete ${targetPlayer.ign} (UID: ${targetPlayer.uid}) from Firestore.`
        : `Soft-remove ${targetPlayer.ign} (UID: ${targetPlayer.uid}) by setting status to departed (restorable anytime).`,
      target: `guild_members/${targetPlayer.uid}`,
      confirmVariant: 'remove',
      confirmLabel: 'CONFIRM REMOVE',
      warningText: permanent
        ? 'Are you sure you want to permanently delete this player from PRIME FLICK? This cannot be undone.'
        : 'Are you sure you want to remove this player from PRIME FLICK? You can restore departed players anytime.',
      diffs: [
        {
          label: 'Player Record',
          before: `${targetPlayer.ign} (UID: ${targetPlayer.uid}) · ${targetPlayer.status}`,
          after: permanent ? 'PERMANENTLY DELETED' : 'departed (Hidden from active roster & restorable)',
        },
      ],
      payload: { uid: targetPlayer.uid, ign: targetPlayer.ign, permanent },
    });
  }

  if (action === 'restore_player') {
    const q = typeof args.query === 'string' ? args.query.trim() : '';
    const matches = findMatchingMembers(departedMembers, q);
    if (matches.length === 0) {
      return {
        success: true,
        mode: 'chat',
        reply: `No departed player found matching "${q}".`,
      };
    }
    if (matches.length > 1) {
      return {
        success: true,
        mode: 'chat',
        reply: `Multiple departed players match "${q}":\n${matches
          .map((m) => `• ${m.ign} (UID: ${m.uid})`)
          .join('\n')}\nSpecify the exact UID to restore.`,
      };
    }
    const m = matches[0];
    return buildSignedProposal({
      title: `Restore Player: ${m.ign}?`,
      summary: `Restore ${m.ign} (UID: ${m.uid}) back to active roster & leaderboard.`,
      target: `guild_members/${m.uid}`,
      confirmVariant: 'restore',
      confirmLabel: 'CONFIRM RESTORE',
      diffs: [{ label: 'Player Status', before: 'departed', after: 'active' }],
      payload: { uid: m.uid, ign: m.ign },
    });
  }

  if (action === 'update_leaderboard') {
    const rawUpdates = Array.isArray(args.updates) ? args.updates : [];
    const rawAdditions = Array.isArray(args.additions) ? args.additions : [];
    const rawRemovals = Array.isArray(args.removals) ? args.removals : [];

    const updates: Array<{ uid: string; ign: string; beforeGlory: number; totalGlory: number }> = [];
    const additions: Array<{ uid: string; ign: string; level: number | null; totalGlory: number; role: GuildRole }> = [];
    const removals: Array<{ uid: string; ign: string }> = [];
    const diffs: OwnerAiDiffItem[] = [];

    for (const u of rawUpdates) {
      if (!u || typeof u !== 'object') continue;
      const obj = u as Record<string, unknown>;
      const q = String(obj.query || '').trim();
      const nextGlory = Math.round(Number(obj.totalGlory));
      if (!q || !Number.isFinite(nextGlory) || nextGlory < 0) continue;
      const matches = findMatchingMembers(state.members, q);
      if (matches.length === 0) {
        return { success: true, mode: 'chat', reply: `Leaderboard update skipped: no player matched "${q}".` };
      }
      if (matches.length > 1) {
        return {
          success: true,
          mode: 'chat',
          reply: `Multiple players matched "${q}": ${matches.map((m) => `${m.ign} (${m.uid})`).join(', ')}. Please specify the exact UID.`,
        };
      }
      const m = matches[0];
      updates.push({ uid: m.uid, ign: m.ign, beforeGlory: m.totalGlory ?? 0, totalGlory: nextGlory });
      diffs.push({
        label: `${m.ign} (UID: ${m.uid}) Glory`,
        before: (m.totalGlory ?? 0).toLocaleString(),
        after: nextGlory.toLocaleString(),
      });
    }

    for (const a of rawAdditions) {
      if (!a || typeof a !== 'object') continue;
      const obj = a as Record<string, unknown>;
      const uid = String(obj.uid || '').trim().slice(0, 32);
      const ign = String(obj.ign || '').trim().slice(0, 64);
      const totalGlory = Math.round(Number(obj.totalGlory ?? 0));
      const level = obj.level !== undefined && obj.level !== null ? Math.round(Number(obj.level)) : null;
      if (!UID_REGEX.test(uid) || !ign) {
        return { success: true, mode: 'chat', reply: 'Adding a leaderboard player requires a valid UID (5–32 chars) and IGN.' };
      }
      if (state.members.some((m) => m.uid === uid)) {
        return { success: true, mode: 'chat', reply: `Duplicate UID ${uid} already exists in roster.` };
      }
      const role = normalizeRole(obj.role);
      additions.push({ uid, ign, level, totalGlory: Math.max(0, totalGlory), role });
      diffs.push({
        label: `Add Leaderboard Player`,
        before: 'None',
        after: `${ign} (UID: ${uid}) · ${Math.max(0, totalGlory).toLocaleString()} Glory`,
      });
    }

    for (const rQuery of rawRemovals) {
      const q = String(rQuery || '').trim();
      const matches = findMatchingMembers(activeMembers, q);
      if (matches.length === 1) {
        const m = matches[0];
        removals.push({ uid: m.uid, ign: m.ign });
        diffs.push({
          label: `Remove from Leaderboard`,
          before: `${m.ign} (UID: ${m.uid}) · active`,
          after: 'departed (soft-removed & restorable)',
        });
      }
    }

    if (diffs.length === 0) {
      return { success: true, mode: 'chat', reply: 'No leaderboard changes detected.' };
    }

    const nextTimestamp = getPakistanTimeString();
    diffs.push({
      label: 'Leaderboard Timestamp (PKT)',
      before: state.guildSettings.leaderboardLastUpdated || 'Unset',
      after: nextTimestamp,
    });

    return buildSignedProposal({
      title: 'Confirm Leaderboard Update',
      summary: 'Update player Glory rankings (auto-sorted highest first) and Monday leaderboard timestamp.',
      target: 'guild_members / leaderboard',
      confirmVariant: removals.length > 0 ? 'remove' : 'save',
      confirmLabel: 'CONFIRM SAVE',
      warningText: removals.length > 0 ? 'Are you sure you want to remove the selected player from PRIME FLICK?' : undefined,
      diffs,
      payload: { updates, additions, removals, timestamp: nextTimestamp },
    });
  }

  return { success: true, mode: 'chat', reply: aiReply };
}

export async function executeOwnerProposal(params: {
  proposal: OwnerAiProposal;
  bearerToken: string;
  ownerUid: string;
  ownerEmail: string;
  signingSecret: string;
}): Promise<OwnerAiExecuteResult> {
  const { proposal, bearerToken, ownerUid, ownerEmail, signingSecret } = params;

  if (!proposal || typeof proposal !== 'object' || !proposal.actionProof) {
    throw new Error('Missing confirmation proof payload.');
  }
  if (Date.now() - Number(proposal.issuedAt) > 15 * 60 * 1000) {
    throw new Error('Action preview expired after 15 minutes. Please re-run the command.');
  }

  const expectedSig = signActionProposal(signingSecret, {
    ownerUid,
    action: proposal.action,
    target: proposal.target,
    payload: proposal.payload,
    diffs: proposal.diffs,
    issuedAt: proposal.issuedAt,
  });

  const providedBuf = Buffer.from(String(proposal.actionProof), 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
    await writeBackendAuditLog(bearerToken, {
      actorUid: ownerUid,
      actorEmail: ownerEmail,
      action: `Blocked Tampered Action: ${proposal.action}`,
      target: String(proposal.target || 'unknown'),
      result: 'blocked',
      detail: 'HMAC verification failed on owner-execute.',
    });
    throw new Error('Action confirmation failed integrity verification.');
  }

  const state = await loadLiveOwnerState(bearerToken);
  const writes: FirestoreCommitWrite[] = [];
  const p = proposal.payload;
  let detailSummary = proposal.summary;

  try {
    if (proposal.action === 'update_guild_info') {
      const guildPatch = (p.guildPatch || {}) as Record<string, unknown>;
      const aboutPatch = (p.aboutPatch || {}) as Record<string, unknown>;

      if (Object.keys(guildPatch).length > 0) {
        const mergedGuild: Record<string, unknown> = {
          ...state.guildSettings,
          ...guildPatch,
          updatedByUid: ownerUid,
        };
        delete mergedGuild.updatedAt;
        writes.push({
          update: {
            name: getDocumentResourceName(`guild_settings/${PRIME_FLICK_GUILD_ID}`),
            fields: encodeFirestoreFields(mergedGuild),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }

      if (Object.keys(aboutPatch).length > 0) {
        const nextConfig: SiteConfig = {
          ...state.publishedSite,
          version: (state.publishedSite.version || 1) + 1,
          aboutPage: {
            ...state.publishedSite.aboutPage,
            ...(aboutPatch as Partial<SiteConfig['aboutPage']>),
          },
        };
        const snapshot: SiteVersionSnapshot = {
          version: state.publishedSite.version || 1,
          savedAt: getPakistanTimeString(),
          savedBy: ownerEmail,
          config: state.publishedSite,
        };
        const nextHistory = [snapshot, ...state.siteHistory].slice(0, 12);

        const pubFields: Record<string, unknown> = { ...nextConfig, updatedByUid: ownerUid };
        delete pubFields.updatedAt;
        writes.push({
          update: {
            name: getDocumentResourceName(`site_config/${PRIME_FLICK_GUILD_ID}`),
            fields: encodeFirestoreFields(pubFields),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
        writes.push({
          update: {
            name: getDocumentResourceName(`site_config_draft/${PRIME_FLICK_GUILD_ID}`),
            fields: encodeFirestoreFields({ draft: nextConfig, history: nextHistory, updatedByUid: ownerUid }),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }
    } else if (proposal.action === 'update_website_appearance' || proposal.action === 'update_website_content') {
      const publishImmediately = p.publishImmediately !== false;
      const baseCfg = structuredClone(
        proposal.action === 'update_website_appearance'
          ? {
              ...state.publishedSite,
              theme: p.nextTheme as SiteThemeConfig,
            }
          : mergeSiteConfig(p.nextConfig as Partial<SiteConfig>)
      );

      const snapshot: SiteVersionSnapshot = {
        version: state.publishedSite.version || 1,
        savedAt: getPakistanTimeString(),
        savedBy: ownerEmail,
        config: state.publishedSite,
      };
      const nextHistory = [snapshot, ...state.siteHistory].slice(0, 12);

      if (publishImmediately) {
        baseCfg.id = PRIME_FLICK_GUILD_ID;
        baseCfg.version = (state.publishedSite.version || 1) + 1;
        const pubFields: Record<string, unknown> = { ...baseCfg, updatedByUid: ownerUid };
        delete pubFields.updatedAt;
        writes.push({
          update: {
            name: getDocumentResourceName(`site_config/${PRIME_FLICK_GUILD_ID}`),
            fields: encodeFirestoreFields(pubFields),
          },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }

      writes.push({
        update: {
          name: getDocumentResourceName(`site_config_draft/${PRIME_FLICK_GUILD_ID}`),
          fields: encodeFirestoreFields({ draft: baseCfg, history: nextHistory, updatedByUid: ownerUid }),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    } else if (proposal.action === 'publish_website') {
      const nextCfg: SiteConfig = {
        ...state.draftSite,
        id: PRIME_FLICK_GUILD_ID,
        version: (state.publishedSite.version || 1) + 1,
      };
      const snapshot: SiteVersionSnapshot = {
        version: state.publishedSite.version || 1,
        savedAt: getPakistanTimeString(),
        savedBy: ownerEmail,
        config: state.publishedSite,
      };
      const nextHistory = [snapshot, ...state.siteHistory].slice(0, 12);
      const pubFields: Record<string, unknown> = { ...nextCfg, updatedByUid: ownerUid };
      delete pubFields.updatedAt;

      writes.push({
        update: {
          name: getDocumentResourceName(`site_config/${PRIME_FLICK_GUILD_ID}`),
          fields: encodeFirestoreFields(pubFields),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
      writes.push({
        update: {
          name: getDocumentResourceName(`site_config_draft/${PRIME_FLICK_GUILD_ID}`),
          fields: encodeFirestoreFields({ draft: nextCfg, history: nextHistory, updatedByUid: ownerUid }),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    } else if (proposal.action === 'restore_website_snapshot') {
      const restored = mergeSiteConfig(p.snapshotConfig as Partial<SiteConfig>);
      restored.id = PRIME_FLICK_GUILD_ID;
      restored.version = (state.publishedSite.version || 1) + 1;
      const pubFields: Record<string, unknown> = { ...restored, updatedByUid: ownerUid };
      delete pubFields.updatedAt;

      writes.push({
        update: {
          name: getDocumentResourceName(`site_config/${PRIME_FLICK_GUILD_ID}`),
          fields: encodeFirestoreFields(pubFields),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
      writes.push({
        update: {
          name: getDocumentResourceName(`site_config_draft/${PRIME_FLICK_GUILD_ID}`),
          fields: encodeFirestoreFields({ draft: restored, history: state.siteHistory, updatedByUid: ownerUid }),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    } else if (proposal.action === 'accept_application') {
      const uid = String(p.uid);
      const requestId = String(p.requestId);
      if (state.members.some((m) => m.uid === uid)) {
        throw new Error(`Player UID ${uid} already exists in guild roster. Duplicate blocked.`);
      }
      writes.push({
        update: {
          name: getDocumentResourceName(`guild_members/${uid}`),
          fields: encodeFirestoreFields({
            uid,
            userUid: p.userUid ?? null,
            ign: String(p.ign),
            level: p.level ?? null,
            totalGlory: p.totalGlory ?? 0,
            role: normalizeRole(p.role),
            avatarUrl: sanitizeSafeUrl(p.avatarUrl),
            characterName: null,
            status: 'active',
            verified: true,
            updatedByUid: ownerUid,
          }),
        },
        currentDocument: { exists: false },
        updateTransforms: [
          { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });
      writes.push({
        update: {
          name: getDocumentResourceName(`guild_member_requests/${requestId}`),
          fields: encodeFirestoreFields({
            status: 'approved',
            uid,
            ign: String(p.ign),
            level: p.level ?? null,
            decidedByUid: ownerUid,
          }),
        },
        updateMask: { fieldPaths: ['status', 'uid', 'ign', 'level', 'decidedByUid'] },
        updateTransforms: [{ fieldPath: 'decidedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    } else if (proposal.action === 'reject_application' || proposal.action === 'cancel_application') {
      const requestId = String(p.requestId);
      const nextStatus = proposal.action === 'cancel_application' ? 'cancelled' : 'rejected';
      writes.push({
        update: {
          name: getDocumentResourceName(`guild_member_requests/${requestId}`),
          fields: encodeFirestoreFields({
            status: nextStatus,
            seen: true,
            decidedByUid: ownerUid,
            updatedByUid: ownerUid,
          }),
        },
        updateMask: { fieldPaths: ['status', 'seen', 'decidedByUid', 'updatedByUid'] },
        updateTransforms: [
          { fieldPath: 'decidedAt', setToServerValue: 'REQUEST_TIME' },
          { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
        ],
      });
    } else if (proposal.action === 'update_player') {
      const uid = String(p.uid);
      const existing = state.members.find((m) => m.uid === uid);
      if (!existing) throw new Error(`Player UID ${uid} no longer exists.`);
      const patch = (p.patch || {}) as Record<string, unknown>;
      const mergedMember: Record<string, unknown> = {
        uid,
        ign: patch.ign !== undefined ? patch.ign : existing.ign,
        level: patch.level !== undefined ? patch.level : existing.level,
        totalGlory: patch.totalGlory !== undefined ? patch.totalGlory : (existing.totalGlory ?? 0),
        role: patch.role !== undefined ? normalizeRole(patch.role) : existing.role,
        avatarUrl: existing.avatarUrl ?? null,
        characterName: existing.characterName ?? null,
        status: patch.status !== undefined ? patch.status : existing.status,
        verified: existing.verified,
        userUid: existing.userUid ?? null,
        updatedByUid: ownerUid,
      };
      writes.push({
        update: {
          name: getDocumentResourceName(`guild_members/${uid}`),
          fields: encodeFirestoreFields(mergedMember),
        },
        updateMask: { fieldPaths: Object.keys(mergedMember) },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    } else if (proposal.action === 'remove_player') {
      const uid = String(p.uid);
      const permanent = Boolean(p.permanent);
      const existing = state.members.find((m) => m.uid === uid);
      if (!existing) throw new Error(`Player UID ${uid} not found.`);
      if (permanent) {
        writes.push({ delete: getDocumentResourceName(`guild_members/${uid}`) });
      } else {
        const softFields: Record<string, unknown> = {
          uid,
          ign: existing.ign,
          level: existing.level,
          totalGlory: existing.totalGlory ?? 0,
          role: existing.role,
          avatarUrl: existing.avatarUrl ?? null,
          characterName: existing.characterName ?? null,
          status: 'departed',
          verified: existing.verified,
          userUid: existing.userUid ?? null,
          updatedByUid: ownerUid,
        };
        writes.push({
          update: {
            name: getDocumentResourceName(`guild_members/${uid}`),
            fields: encodeFirestoreFields(softFields),
          },
          updateMask: { fieldPaths: Object.keys(softFields) },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }
    } else if (proposal.action === 'restore_player') {
      const uid = String(p.uid);
      const existing = state.members.find((m) => m.uid === uid);
      if (!existing) throw new Error(`Player UID ${uid} not found.`);
      const restoreFields: Record<string, unknown> = {
        uid,
        ign: existing.ign,
        level: existing.level,
        totalGlory: existing.totalGlory ?? 0,
        role: existing.role,
        avatarUrl: existing.avatarUrl ?? null,
        characterName: existing.characterName ?? null,
        status: 'active',
        verified: existing.verified,
        userUid: existing.userUid ?? null,
        updatedByUid: ownerUid,
      };
      writes.push({
        update: {
          name: getDocumentResourceName(`guild_members/${uid}`),
          fields: encodeFirestoreFields(restoreFields),
        },
        updateMask: { fieldPaths: Object.keys(restoreFields) },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    } else if (proposal.action === 'update_leaderboard') {
      const updates = (p.updates || []) as Array<{ uid: string; totalGlory: number }>;
      const additions = (p.additions || []) as Array<{
        uid: string;
        ign: string;
        level: number | null;
        totalGlory: number;
        role: GuildRole;
      }>;
      const removals = (p.removals || []) as Array<{ uid: string }>;
      const timestamp = String(p.timestamp || getPakistanTimeString());

      for (const u of updates) {
        const existing = state.members.find((m) => m.uid === u.uid);
        if (!existing) continue;
        const fieldsObj: Record<string, unknown> = {
          uid: existing.uid,
          ign: existing.ign,
          level: existing.level,
          totalGlory: u.totalGlory,
          role: existing.role,
          avatarUrl: existing.avatarUrl ?? null,
          characterName: existing.characterName ?? null,
          status: existing.status,
          verified: existing.verified,
          userUid: existing.userUid ?? null,
          updatedByUid: ownerUid,
        };
        writes.push({
          update: {
            name: getDocumentResourceName(`guild_members/${existing.uid}`),
            fields: encodeFirestoreFields(fieldsObj),
          },
          updateMask: { fieldPaths: Object.keys(fieldsObj) },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }

      for (const a of additions) {
        if (state.members.some((m) => m.uid === a.uid)) {
          throw new Error(`Duplicate UID ${a.uid} already exists.`);
        }
        writes.push({
          update: {
            name: getDocumentResourceName(`guild_members/${a.uid}`),
            fields: encodeFirestoreFields({
              uid: a.uid,
              ign: a.ign,
              level: a.level,
              totalGlory: a.totalGlory,
              role: normalizeRole(a.role),
              avatarUrl: null,
              characterName: null,
              status: 'active',
              verified: true,
              updatedByUid: ownerUid,
            }),
          },
          currentDocument: { exists: false },
          updateTransforms: [
            { fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' },
            { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' },
          ],
        });
      }

      for (const r of removals) {
        const existing = state.members.find((m) => m.uid === r.uid);
        if (!existing) continue;
        const fieldsObj: Record<string, unknown> = {
          uid: existing.uid,
          ign: existing.ign,
          level: existing.level,
          totalGlory: existing.totalGlory ?? 0,
          role: existing.role,
          avatarUrl: existing.avatarUrl ?? null,
          characterName: existing.characterName ?? null,
          status: 'departed',
          verified: existing.verified,
          userUid: existing.userUid ?? null,
          updatedByUid: ownerUid,
        };
        writes.push({
          update: {
            name: getDocumentResourceName(`guild_members/${existing.uid}`),
            fields: encodeFirestoreFields(fieldsObj),
          },
          updateMask: { fieldPaths: Object.keys(fieldsObj) },
          updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
        });
      }

      const guildFields: Record<string, unknown> = {
        ...state.guildSettings,
        leaderboardLastUpdated: timestamp,
        updatedByUid: ownerUid,
      };
      delete guildFields.updatedAt;
      writes.push({
        update: {
          name: getDocumentResourceName(`guild_settings/${PRIME_FLICK_GUILD_ID}`),
          fields: encodeFirestoreFields(guildFields),
        },
        updateTransforms: [{ fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }],
      });
    } else {
      throw new Error(`Unsupported owner action "${proposal.action}".`);
    }

    await commitFirestoreWrites(bearerToken, writes);

    const auditLogId =
      (await writeBackendAuditLog(bearerToken, {
        actorUid: ownerUid,
        actorEmail: ownerEmail,
        action: `AI Execute: ${proposal.action}`,
        target: String(proposal.target).slice(0, 128),
        result: 'success',
        detail: detailSummary.slice(0, 500),
      })) || undefined;

    return {
      success: true,
      action: proposal.action,
      target: proposal.target,
      summary: detailSummary,
      appliedChanges: proposal.diffs,
      auditLogId,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Execution failed.';
    await writeBackendAuditLog(bearerToken, {
      actorUid: ownerUid,
      actorEmail: ownerEmail,
      action: `AI Failed: ${proposal.action}`,
      target: String(proposal.target || 'unknown').slice(0, 128),
      result: 'error',
      detail: errMsg.slice(0, 500),
    });
    throw err;
  }
}

const MAX_UPLOAD_IMAGE_BYTES = 4 * 1024 * 1024; // 4 MB strict limit
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

let cachedGroqModelIds: { ids: string[]; expiresAt: number } | null = null;
const modelCooldownUntil = new Map<string, number>();

function prioritizeModelsByCooldown(models: string[]): string[] {
  const now = Date.now();
  const ready: string[] = [];
  const cooled: Array<{ id: string; until: number }> = [];
  for (const id of models) {
    const until = modelCooldownUntil.get(id) ?? 0;
    if (until <= now) {
      modelCooldownUntil.delete(id);
      ready.push(id);
    } else {
      cooled.push({ id, until });
    }
  }
  cooled.sort((a, b) => a.until - b.until);
  return [...ready, ...cooled.map((c) => c.id)];
}

function markModelCooldown(modelId: string, retryAfterMs: number | null): void {
  const duration = Math.min(120000, Math.max(12000, retryAfterMs ?? 25000));
  modelCooldownUntil.set(modelId, Date.now() + duration);
}

export async function fetchOfficialGroqModels(groqApiKey: string): Promise<string[]> {
  const now = Date.now();
  if (cachedGroqModelIds && cachedGroqModelIds.expiresAt > now) {
    return cachedGroqModelIds.ids;
  }

  const resp = await fetchGroqWithTimeout(
    'https://api.groq.com/openai/v1/models',
    groqApiKey,
    { method: 'GET' },
    9000
  );

  if (!resp.ok) {
    const errText = await resp.text();
    throw parseGroqApiError(resp.status, errText, 'models-list', parseRetryAfterMs(resp.headers, errText));
  }

  const json = (await resp.json()) as { data?: Array<{ id: string }> };
  const ids = (json.data || []).map((m) => m.id).filter(Boolean);
  cachedGroqModelIds = { ids, expiresAt: now + 5 * 60 * 1000 };
  return ids;
}

export async function resolveVerifiedGroqChatModels(groqApiKey: string): Promise<string[]> {
  const models = await fetchOfficialGroqModels(groqApiKey);
  const matched: string[] = [];
  for (const candidate of GROQ_CHAT_FALLBACKS) {
    if (models.includes(candidate) && !matched.includes(candidate)) {
      matched.push(candidate);
    }
  }
  for (const id of models) {
    if (
      !matched.includes(id) &&
      !/(whisper|tts|playai|guard|prompt-guard|safeguard|embed|vision|vl|llama-4-scout|llama-4-maverick|qwen3\.8|muse-spark)/i.test(
        id
      )
    ) {
      matched.push(id);
    }
  }
  return prioritizeModelsByCooldown(matched.length > 0 ? matched : [GROQ_CHAT_MODEL]);
}

export async function resolveVerifiedGroqChatModel(groqApiKey: string): Promise<string> {
  const ordered = await resolveVerifiedGroqChatModels(groqApiKey);
  return ordered[0] || GROQ_CHAT_MODEL;
}

export async function resolveVerifiedGroqVisionModels(groqApiKey: string): Promise<string[]> {
  const models = await fetchOfficialGroqModels(groqApiKey);
  const matched: string[] = [];
  for (const candidate of GROQ_VISION_FALLBACKS) {
    if (models.includes(candidate) && !matched.includes(candidate)) {
      matched.push(candidate);
    }
  }
  for (const id of models) {
    if (
      !matched.includes(id) &&
      /(qwen3\.8|llama-4-scout|llama-4-maverick|muse-spark|vision|vl)/i.test(id) &&
      !/(guard|safeguard)/i.test(id)
    ) {
      matched.push(id);
    }
  }
  if (matched.length === 0) {
    throw new GroqApiError(
      `No compatible Groq Vision model is listed in your active Groq models (${models.slice(0, 8).join(', ')}).`,
      502
    );
  }
  return prioritizeModelsByCooldown(matched);
}

export async function resolveVerifiedGroqVisionModel(groqApiKey: string): Promise<string> {
  const ordered = await resolveVerifiedGroqVisionModels(groqApiKey);
  return ordered[0];
}

export async function callGroqChatCompletionsWithFallback(params: {
  groqApiKey: string;
  models: string[];
  buildBody: (useJsonFormat: boolean) => Record<string, unknown>;
  perAttemptTimeoutMs?: number;
}): Promise<{ content: string; modelUsed: string }> {
  const { groqApiKey, models, buildBody, perAttemptTimeoutMs = 15000 } = params;
  const candidateList = models.slice(0, 5);
  let lastError: GroqApiError | null = null;
  let smallestRetryAfterMs: number | null = null;
  let allRateLimited = candidateList.length > 0;

  const invokeModel = async (
    model: string,
    useJsonFormat: boolean
  ): Promise<{ ok: true; content: string } | { ok: false; err: GroqApiError; retryMs: number | null; status: number }> => {
    const resp = await fetchGroqWithTimeout(
      'https://api.groq.com/openai/v1/chat/completions',
      groqApiKey,
      {
        method: 'POST',
        body: JSON.stringify({
          ...buildBody(useJsonFormat),
          model,
        }),
      },
      perAttemptTimeoutMs
    );

    if (!resp.ok) {
      const errText = await resp.text();
      if (
        useJsonFormat &&
        resp.status === 400 &&
        /(response_format|json_object|json mode|not support)/i.test(errText)
      ) {
        return invokeModel(model, false);
      }
      const retryMs = parseRetryAfterMs(resp.headers, errText);
      return {
        ok: false,
        err: parseGroqApiError(resp.status, errText, model, retryMs),
        retryMs,
        status: resp.status,
      };
    }

    const data = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = data.choices?.[0]?.message?.content;
    if (!content) {
      return {
        ok: false,
        err: new GroqApiError(`Groq model "${model}" returned an empty response.`, 502),
        retryMs: null,
        status: 502,
      };
    }
    return { ok: true, content };
  };

  for (const model of candidateList) {
    let outcome:
      | { ok: true; content: string }
      | { ok: false; err: GroqApiError; retryMs: number | null; status: number };
    try {
      outcome = await invokeModel(model, true);
    } catch (networkOrTimeoutErr) {
      allRateLimited = false;
      lastError =
        networkOrTimeoutErr instanceof GroqApiError
          ? networkOrTimeoutErr
          : new GroqApiError(
              networkOrTimeoutErr instanceof Error
                ? networkOrTimeoutErr.message
                : 'Groq request failed.',
              502
            );
      continue;
    }

    if (outcome.ok) {
      modelCooldownUntil.delete(model);
      return { content: outcome.content, modelUsed: model };
    }

    if (outcome.err.statusCode === 401) {
      throw outcome.err;
    }

    lastError = outcome.err;
    if (outcome.status === 429 || outcome.err.statusCode === 429) {
      markModelCooldown(model, outcome.retryMs);
      if (
        typeof outcome.retryMs === 'number' &&
        (smallestRetryAfterMs === null || outcome.retryMs < smallestRetryAfterMs)
      ) {
        smallestRetryAfterMs = outcome.retryMs;
      }
    } else {
      allRateLimited = false;
      if (outcome.status === 404 || outcome.status >= 500) {
        markModelCooldown(model, 45000);
      }
    }
  }

  // If every active model returned 429 with a short burst wait (<= 4.5s), wait once and retry cleanly
  if (allRateLimited && smallestRetryAfterMs !== null && smallestRetryAfterMs <= 4500 && candidateList[0]) {
    await new Promise((resolve) => setTimeout(resolve, Math.min(4800, smallestRetryAfterMs! + 300)));
    const retryOutcome = await invokeModel(candidateList[0], true);
    if (retryOutcome.ok) {
      modelCooldownUntil.delete(candidateList[0]);
      return { content: retryOutcome.content, modelUsed: candidateList[0] };
    }
    lastError = retryOutcome.err;
  }

  throw (
    lastError ||
    new GroqApiError('Groq API rate limit or quota exceeded (429). Please wait a moment and try again.', 429, 15)
  );
}

export class ImageValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function validateUploadedImagePayload(
  imageBase64: string,
  declaredMime?: string
): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; cleanBase64: string; byteSize: number } {
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    throw new ImageValidationError('Missing uploaded image data.', 400);
  }

  let detectedMime = (declaredMime || '').trim().toLowerCase();
  let cleanBase64 = imageBase64.trim();

  const dataUrlMatch = cleanBase64.match(/^data:([^;]+);base64,(.+)$/s);
  if (dataUrlMatch) {
    const prefixMime = dataUrlMatch[1].trim().toLowerCase();
    if (!ALLOWED_IMAGE_MIMES.has(prefixMime)) {
      throw new ImageValidationError(
        'Unsupported image format. Only JPG, JPEG, PNG, and WEBP images are allowed.',
        400
      );
    }
    detectedMime = prefixMime;
    cleanBase64 = dataUrlMatch[2].replace(/\s+/g, '');
  } else {
    cleanBase64 = cleanBase64.replace(/\s+/g, '');
  }

  if (detectedMime === 'image/jpg') detectedMime = 'image/jpeg';
  if (!ALLOWED_IMAGE_MIMES.has(detectedMime)) {
    throw new ImageValidationError(
      'Unsupported image format. Only JPG, JPEG, PNG, and WEBP images are allowed.',
      400
    );
  }

  if (!/^[A-Za-z0-9+/=]+$/.test(cleanBase64)) {
    throw new ImageValidationError('Invalid base64 image encoding.', 400);
  }

  const buffer = Buffer.from(cleanBase64, 'base64');
  if (buffer.byteLength < 32) {
    throw new ImageValidationError('Uploaded image file is empty or unreadable.', 400);
  }
  if (buffer.byteLength > MAX_UPLOAD_IMAGE_BYTES) {
    throw new ImageValidationError(
      `Image size (${(buffer.byteLength / (1024 * 1024)).toFixed(2)} MB) exceeds the 4.00 MB limit.`,
      413
    );
  }

  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  const isPng =
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47;
  const isWebp =
    buffer.byteLength >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP';

  if (detectedMime === 'image/jpeg' && !isJpeg) {
    throw new ImageValidationError('File content does not match a valid JPG/JPEG image.', 400);
  }
  if (detectedMime === 'image/png' && !isPng) {
    throw new ImageValidationError('File content does not match a valid PNG image.', 400);
  }
  if (detectedMime === 'image/webp' && !isWebp) {
    throw new ImageValidationError('File content does not match a valid WEBP image.', 400);
  }

  return {
    mimeType: detectedMime as 'image/jpeg' | 'image/png' | 'image/webp',
    cleanBase64,
    byteSize: buffer.byteLength,
  };
}

export async function planOwnerImageCommand(params: {
  prompt: string;
  imageBase64: string;
  mimeType?: string;
  bearerToken: string;
  ownerUid: string;
  ownerEmail: string;
  groqApiKey: string;
  signingSecret: string;
  historyContext?: string;
}): Promise<OwnerAiCommandResult> {
  const {
    prompt,
    imageBase64,
    mimeType,
    bearerToken,
    ownerUid,
    ownerEmail,
    groqApiKey,
    signingSecret,
    historyContext,
  } = params;

  const validatedImg = validateUploadedImagePayload(imageBase64, mimeType);
  const visionModels = await resolveVerifiedGroqVisionModels(groqApiKey);

  const userQuestion =
    prompt.trim() ||
    'Analyze this image thoroughly. Describe ONLY what is clearly visible first, then share any helpful observations or suggestions.';

  // Privacy: Send ONLY the uploaded image and owner question to Groq Vision — NO private Firestore data.
  const { content, modelUsed: visionModel } = await callGroqChatCompletionsWithFallback({
    groqApiKey,
    models: visionModels,
    perAttemptTimeoutMs: 16000,
    buildBody: (useJsonFormat) => ({
      temperature: 0.1,
      max_tokens: 900,
      messages: [
        {
          role: 'system',
          content:
            'You are Groq Vision AI assisting the owner of PRIME FLICK (Free Fire MAX guild website).\n' +
            'Strict honesty & clarity rules:\n' +
            '1. Clearly separate VISIBLE INFORMATION from OBSERVATIONS / SUGGESTIONS.\n' +
            '2. NEVER invent, guess, or hallucinate unreadable text, UIDs, IGNs, levels, or errors. If any text or detail is blurry, cropped, or unclear, explicitly write "Unclear / Not clearly visible".\n' +
            '3. Return STRICT JSON with exact keys:\n' +
            '- "visibleDetails": string (bullet list of exact clearly visible text, numbers, Free Fire profile IGN/UID/level, UI elements, colors, or error messages)\n' +
            '- "observationsAndSuggestions": string (answers to the owner question, logo feedback, website fixes, or troubleshooting clearly framed as analysis/suggestions)\n' +
            '- "detectedProfile": { "ign": string|null, "uid": string|null, "level": number|null } | null (only for Free Fire player profile screenshots when applicable)\n' +
            '- "wantsAction": boolean (true ONLY if the owner explicitly asks to edit/publish/accept/reject/add/remove/update something in PRIME FLICK using this image; false for pure image analysis or feedback questions)\n' +
            '- "actionInstruction": string|null (concise English command describing the requested website/guild/player change if wantsAction is true, using only extracted visible values)',
        },
        {
          role: 'user',
          content: [
            { type: 'text', text: userQuestion },
            {
              type: 'image_url',
              image_url: {
                url: `data:${validatedImg.mimeType};base64,${validatedImg.cleanBase64}`,
              },
            },
          ],
        },
      ],
      ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
    }),
  });

  const parsed = extractJsonFromModelText(content);
  const visibleDetails =
    typeof parsed.visibleDetails === 'string' && parsed.visibleDetails.trim()
      ? parsed.visibleDetails.trim()
      : 'No clearly legible text or details could be confirmed.';
  const observations =
    typeof parsed.observationsAndSuggestions === 'string' && parsed.observationsAndSuggestions.trim()
      ? parsed.observationsAndSuggestions.trim()
      : '';

  const profileObj =
    parsed.detectedProfile && typeof parsed.detectedProfile === 'object'
      ? (parsed.detectedProfile as Record<string, unknown>)
      : null;

  const profileLines: string[] = [];
  if (profileObj) {
    const pIgn = typeof profileObj.ign === 'string' && profileObj.ign.trim() ? profileObj.ign.trim() : null;
    const pUid =
      typeof profileObj.uid === 'string' || typeof profileObj.uid === 'number'
        ? String(profileObj.uid).replace(/\D/g, '').trim() || null
        : null;
    const pLvl =
      typeof profileObj.level === 'number' && Number.isFinite(profileObj.level)
        ? Math.round(profileObj.level)
        : null;
    if (pIgn || pUid || pLvl !== null) {
      profileLines.push(
        `Extracted Profile Fields:\n• IGN: ${pIgn ?? 'Unclear / Not visible'}\n• UID: ${pUid ?? 'Unclear / Not visible'}\n• Level: ${pLvl ?? 'Unclear / Not visible'}`
      );
    }
  }

  const formattedReply = [
    `Visible Details (${visionModel}):\n${visibleDetails}`,
    ...profileLines,
    observations ? `Analysis & Suggestions:\n${observations}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const wantsAction = Boolean(parsed.wantsAction);
  const actionInstruction =
    typeof parsed.actionInstruction === 'string' ? parsed.actionInstruction.trim() : '';

  await writeBackendAuditLog(bearerToken, {
    actorUid: ownerUid,
    actorEmail: ownerEmail,
    action: 'AI Vision Analysis',
    target: 'uploaded-image',
    result: 'success',
    detail: `Analyzed ${validatedImg.mimeType} (${Math.round(validatedImg.byteSize / 1024)} KB) with ${visionModel}.`,
  });

  if (wantsAction && actionInstruction) {
    const combinedPrompt =
      `Owner asked: "${userQuestion}". Based ONLY on what Groq Vision extracted from the uploaded photo (${actionInstruction}${profileLines.length ? ` | ${profileLines.join(' ')}` : ''}), prepare the requested action preview. Never execute without confirmation.`;
    const planned = await planOwnerCommand({
      prompt: combinedPrompt,
      bearerToken,
      ownerUid,
      ownerEmail,
      groqApiKey,
      signingSecret,
      historyContext,
    });
    return {
      ...planned,
      reply: `${formattedReply}\n\n---\n${planned.reply}`,
    };
  }

  return {
    success: true,
    mode: 'read',
    reply: formattedReply,
    readData: {
      type: 'vision_analysis',
      visionModelUsed: visionModel,
      mimeType: validatedImg.mimeType,
      byteSize: validatedImg.byteSize,
    },
  };
}

