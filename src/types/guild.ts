export type NavPage =
  | 'home'
  | 'player'
  | 'leaderboard'
  | 'chat'
  | 'report'
  | 'my_reports'
  | 'account'
  | 'settings'
  | 'about'
  | 'admin';

export type GuildRole = 'Leader' | 'Acting Leader' | 'Officer' | 'Elder' | 'Member';

export type StaffRole = 'owner' | 'admin' | 'moderator' | 'staff' | 'member';

export type ApplicationStatus =
  | 'pending'
  | 'under_review'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export interface RolePermissionSet {
  accessPanel: boolean;
  reviewApplications: boolean;
  decideApplications: boolean;
  managePlayers: boolean;
  manageLeaderboard: boolean;
  manageGuildInfo: boolean;
  manageWebsite: boolean;
  useOwnerAi: boolean;
  viewHealth: boolean;
  manageUsers: boolean;
  manageRoles: boolean;
  manageReports?: boolean;
  moderateChat?: boolean;
}

export interface RbacRoleDefinition {
  id: string;
  name: string;
  description: string;
  baseRole: 'owner' | 'admin' | 'moderator' | 'staff';
  isSystem: boolean;
  priority: number;
  permissions: RolePermissionSet;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedByUid?: string;
}

export interface ProfileBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AvatarCropMeta {
  x: number;
  y: number;
  width: number;
  height: number;
  zoom?: number;
}

export interface FreeFireProfileOtherDetails {
  guildName?: string | null;
  likes?: number | null;
  rank?: string | null;
  totalGlory?: number | null;
  signature?: string | null;
  extraInfo?: string | null;
}

export interface UserFreeFireProfile {
  uid: string;
  ign: string;
  level: number | null;
  avatarUrl: string | null;
  avatarCropMeta?: AvatarCropMeta | null;
  bannerUrl: string | null;
  screenshotUrl: string | null;
  otherDetails?: FreeFireProfileOtherDetails | null;
  verificationStatus: 'pending_verification' | 'verified';
  onboardingCompleted: boolean;
  modelUsed: string | null;
  extractedAt: string;
}

export interface AppUserProfile {
  uid: string;
  email: string;
  displayName: string | null;
  photoURL: string | null;
  staffRole: StaffRole;
  customRoleId: string | null;
  disabled: boolean;
  accountBannerUrl?: string | null;
  freeFireProfile?: UserFreeFireProfile | null;
  createdAt?: unknown;
  lastLoginAt?: unknown;
  updatedAt?: unknown;
  updatedByUid?: string;
}

export interface ApplicationHistoryEntry {
  status: ApplicationStatus;
  action: string;
  actorEmail: string;
  actorUid: string;
  at: string;
  note?: string;
}

export interface GuildSettings {
  guildId: string;
  guildName: string;
  game: string;
  region: string;
  guildLevel: number | null;
  guildGlory?: number | null;
  memberCount: number | null;
  maxMembers: number | null;
  whatsappUrl: string;
  discordStatus: 'coming_soon' | 'active';
  leaderboardLastUpdated?: string | null;
  updatedAt?: unknown;
  updatedByUid?: string;
}

export interface GuildMember {
  uid: string;
  userUid?: string | null;
  ign: string;
  level: number | null;
  totalGlory: number | null;
  role: GuildRole;
  avatarUrl: string | null;
  avatarCropMeta?: AvatarCropMeta | null;
  bannerUrl?: string | null;
  screenshotUrl?: string | null;
  characterName: string | null;
  status: 'active' | 'departed';
  verified: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedByUid?: string;
}

export interface GuildMemberRequest {
  id: string;
  userUid: string;
  userEmail?: string | null;
  uid: string;
  ign: string;
  level: number | null;
  totalGlory: number | null;
  avatarUrl: string | null;
  avatarCropMeta?: AvatarCropMeta | null;
  bannerUrl?: string | null;
  screenshotUrl?: string | null;
  verificationMethod?: 'manual_screenshot' | 'ai_screenshot' | null;
  reason?: string | null;
  notes?: string | null;
  targetRole?: GuildRole | null;
  status: ApplicationStatus;
  seen?: boolean;
  seenAt?: unknown;
  seenByUid?: string | null;
  decidedAt?: unknown;
  decidedByUid?: string | null;
  history?: ApplicationHistoryEntry[];
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedByUid?: string | null;
}

export interface OwnerChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  imageUrl?: string | null;
  createdAt?: unknown;
}

export interface ActivityLogEntry {
  id: string;
  action: string;
  detail: string;
  actorEmail: string;
  actorUid?: string;
  actorRole?: string;
  target?: string;
  result?: 'success' | 'error' | 'blocked';
  createdAt?: unknown;
}

export type DisplayFontOption = 'Outfit' | 'Plus Jakarta Sans' | 'Manrope' | 'Archivo' | 'Oswald';
export type BodyFontOption = 'Plus Jakarta Sans' | 'DM Sans' | 'Manrope' | 'Public Sans';

export interface SiteThemeConfig {
  accentColor: string;
  darkBgColor: string;
  sidebarBgColor: string;
  cardBgColor: string;
  borderColor: string;
  displayFont: DisplayFontOption;
  bodyFont: BodyFontOption;
  sectionSpacing: 'compact' | 'normal' | 'relaxed';
  cardRadius: 'md' | 'lg' | 'xl' | '2xl';
  defaultMode: 'dark' | 'light';
}

export interface SiteBrandingConfig {
  brandTitle: string;
  brandSubtitle: string;
  logoUrl: string | null;
  emblemUrl: string | null;
  heroBannerUrl: string | null;
}

export interface SiteNavItem {
  id: 'home' | 'player' | 'leaderboard' | 'chat' | 'report' | 'about';
  label: string;
  visible: boolean;
}

export interface HeroSectionData {
  kickerText: string;
  gameTag: string;
  title: string;
  description: string;
  regionLabel: string;
  showStatsGrid: boolean;
  primaryButtonLabel: string;
  primaryButtonLink: string;
  secondaryButtonLabel: string;
  secondaryButtonLink: string;
  overlayOpacity: number;
}

export interface CommunitySectionData {
  whatsappTitle: string;
  whatsappStatus: string;
  whatsappDescription: string;
  whatsappButtonLabel: string;
  whatsappUrl: string;
  discordTitle: string;
  discordStatus: string;
  discordDescription: string;
  discordButtonLabel: string;
}

export interface CustomSectionData {
  kicker: string;
  heading: string;
  body: string;
  imageUrl: string | null;
  buttonLabel: string;
  buttonLink: string;
  layout: 'centered' | 'split-left' | 'split-right' | 'banner';
  backgroundColor: string;
}

export type HomeSectionType = 'hero' | 'community' | 'custom';

export interface HomeSection {
  id: string;
  type: HomeSectionType;
  label: string;
  visible: boolean;
  hero?: HeroSectionData;
  community?: CommunitySectionData;
  custom?: CustomSectionData;
}

export interface PlayersPageConfig {
  title: string;
  subtitle: string;
  layout: 'grid-3' | 'grid-2' | 'list';
  showRoleFilter: boolean;
  showGlory: boolean;
  showLevel: boolean;
  cardBgColor: string | null;
}

export interface LeaderboardPageConfig {
  title: string;
  subtitle: string;
  highlightTopRank: boolean;
  showUid: boolean;
  showRole: boolean;
  tableBgColor: string | null;
}

export interface AboutPageConfig {
  title: string;
  subtitle: string;
  policyTitle: string;
  policyBody: string;
}

export interface SiteFooterConfig {
  visible: boolean;
  copyrightText: string;
  secondaryText: string;
  links: Array<{ label: string; url: string }>;
}

export interface SiteSeoConfig {
  metaTitle: string;
  metaDescription: string;
}

export interface SiteConfig {
  id: string;
  version: number;
  theme: SiteThemeConfig;
  branding: SiteBrandingConfig;
  navigation: SiteNavItem[];
  sections: HomeSection[];
  playersPage: PlayersPageConfig;
  leaderboardPage: LeaderboardPageConfig;
  aboutPage: AboutPageConfig;
  footer: SiteFooterConfig;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  seo: SiteSeoConfig;
  updatedAt?: unknown;
  updatedByUid?: string;
}

export interface SiteVersionSnapshot {
  version: number;
  savedAt: string;
  savedBy: string;
  config: SiteConfig;
}

export interface SiteDraftRecord {
  draft: SiteConfig;
  history: SiteVersionSnapshot[];
  updatedAt?: unknown;
  updatedByUid?: string;
}

export interface ProfileAnalysisResult {
  ign: string | null;
  uid: string | null;
  level: number | null;
  totalGlory?: number | null;
  avatarBox: ProfileBoundingBox | null;
  bannerBox: ProfileBoundingBox | null;
  avatarCropMeta?: AvatarCropMeta | null;
  croppedAvatarDataUrl?: string | null;
  croppedBannerDataUrl?: string | null;
  avatarWidth?: number | null;
  avatarHeight?: number | null;
  bannerWidth?: number | null;
  bannerHeight?: number | null;
  otherDetails: FreeFireProfileOtherDetails | null;
  isFreeFireProfile: boolean;
  clarityReason: string | null;
  certain: boolean;
  analysisProof: string;
  issuedAt: number;
  modelUsed: string;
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

export interface OwnerAiCommandResponse {
  success: boolean;
  mode: 'chat' | 'read' | 'confirm_required';
  reply: string;
  readData?: Record<string, unknown>;
  proposal?: OwnerAiProposal;
  error?: string;
}

export interface OwnerAiExecuteResponse {
  success: boolean;
  action: string;
  target: string;
  summary: string;
  appliedChanges: OwnerAiDiffItem[];
  auditLogId?: string;
  error?: string;
}

// --- Report Center & Feedback System ---

export const REPORT_CATEGORIES = [
  'Player Report',
  'Cheating / Hacking Report',
  'Abusive Behaviour',
  'Harassment / Bullying',
  'Fake Player / Impersonation',
  'Inappropriate Player Name',
  'Guild Member Report',
  'Guild Staff / Moderator Report',
  'Guild Management Complaint',
  'Leaderboard Error',
  'Player Profile Error',
  'Avatar / Profile Issue',
  'Website Bug',
  'Login / Authentication Problem',
  'Owner Panel Problem',
  'Security Issue',
  'Other Report',
] as const;

export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const PLAYER_REQUIRED_REPORT_CATEGORIES: ReadonlySet<ReportCategory> = new Set([
  'Player Report',
  'Cheating / Hacking Report',
  'Abusive Behaviour',
  'Harassment / Bullying',
  'Fake Player / Impersonation',
  'Inappropriate Player Name',
  'Guild Member Report',
  'Player Profile Error',
]);

export const FEEDBACK_CATEGORIES = [
  'Website Improvement',
  'New Feature Suggestion',
  'UI / Design Feedback',
  'Player Experience',
  'Guild Experience',
  'Chat Feedback',
  'General Feedback',
  'Other Suggestion',
] as const;

export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number];

export type ReportLifecycleStatus =
  | 'pending'
  | 'under_review'
  | 'more_info_requested'
  | 'resolved'
  | 'rejected';

export type ReportPriorityLevel = 'low' | 'medium' | 'high' | 'critical';

export interface MediaAttachmentItem {
  type: 'image' | 'video';
  url: string;
  name: string;
  sizeBytes: number;
  mimeType: string;
}

export interface ReportAiAnalysis {
  aiCategory: string;
  aiSummary: string;
  prioritySuggestion: ReportPriorityLevel;
  moderationWarning: string;
  suggestedAction: string;
  suggestedReply: string;
  duplicateHints: string[];
  analyzedAt: string;
  modelUsed: string;
}

export interface WebsiteReportRecord {
  id: string;
  reporterUid: string;
  reporterEmail: string | null;
  reporterName: string;
  reporterPlayerUid: string | null;
  category: ReportCategory;
  isPlayerRelated: boolean;
  reportedPlayerName: string | null;
  reportedPlayerUid: string | null;
  title: string;
  description: string;
  evidenceDetails: string | null;
  attachments: MediaAttachmentItem[];
  status: ReportLifecycleStatus;
  priority: ReportPriorityLevel;
  assignedToUid: string | null;
  assignedToName: string | null;
  adminNotes: string | null;
  adminReply: string | null;
  repliedAt: string | null;
  repliedByUid: string | null;
  userFollowUp: string | null;
  userFollowUpAt: string | null;
  aiAnalysis: ReportAiAnalysis | null;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedByUid?: string;
}

export interface WebsiteFeedbackRecord {
  id: string;
  userUid: string;
  userEmail: string | null;
  userName: string;
  category: FeedbackCategory;
  title: string;
  message: string;
  attachmentUrl: string | null;
  attachmentType?: 'image' | 'video' | null;
  attachmentName: string | null;
  status: ReportLifecycleStatus;
  assignedToUid: string | null;
  assignedToName: string | null;
  adminNotes: string | null;
  adminReply: string | null;
  repliedAt: string | null;
  repliedByUid: string | null;
  aiSummary: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
  updatedByUid?: string;
}

// --- Real-Time Group Chat, Mentions, Notifications & Moderation ---

export interface ChatMentionTarget {
  uid: string;
  displayName: string;
}

export interface GroupChatMessage {
  id: string;
  senderUid: string;
  senderName: string;
  senderPlayerUid: string | null;
  senderAvatarUrl: string | null;
  senderRole: string;
  text: string;
  attachmentUrl: string | null;
  attachmentType: 'image' | 'video' | null;
  attachmentName: string | null;
  replyToMessageId: string | null;
  replyToSenderName: string | null;
  replyToSnippet: string | null;
  mentions: ChatMentionTarget[];
  pinned: boolean;
  pinnedByUid: string | null;
  edited: boolean;
  editedAt?: unknown;
  deleted: boolean;
  deletedByUid: string | null;
  createdAt?: unknown;
  createdAtMs: number;
  updatedAt?: unknown;
}

export interface ChatMentionRecord {
  id: string;
  messageId: string;
  mentionedUid: string;
  mentionedName: string;
  senderUid: string;
  senderName: string;
  snippet: string;
  createdAt?: unknown;
}

export interface ChatNotificationRecord {
  id: string;
  recipientUid: string;
  type: 'mention' | 'report_reply' | 'chat_moderation';
  title: string;
  body: string;
  messageId: string | null;
  reportId: string | null;
  senderUid: string;
  senderName: string;
  read: boolean;
  createdAt?: unknown;
}

export type ChatMessageReportReason =
  | 'Spam'
  | 'Harassment'
  | 'Abusive language'
  | 'Impersonation'
  | 'Inappropriate content'
  | 'Other';

export const CHAT_MESSAGE_REPORT_REASONS: readonly ChatMessageReportReason[] = [
  'Spam',
  'Harassment',
  'Abusive language',
  'Impersonation',
  'Inappropriate content',
  'Other',
];

export interface ChatMessageReportRecord {
  id: string;
  messageId: string;
  messageSenderUid: string;
  messageSenderName: string;
  messageText: string;
  messageAttachmentUrl: string | null;
  reporterUid: string;
  reporterName: string;
  reason: ChatMessageReportReason;
  details: string | null;
  status: 'pending' | 'reviewed' | 'dismissed' | 'actioned';
  adminNotes: string | null;
  reviewedByUid: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatModerationLogRecord {
  id: string;
  source: 'groq_ai' | 'manual_moderator' | 'word_filter';
  messageId: string | null;
  targetUid: string | null;
  targetName: string | null;
  messageSnippet: string | null;
  flagCategories: string[];
  severity: 'low' | 'medium' | 'high';
  aiReason: string;
  actionTaken: string;
  status: 'flagged' | 'reviewed' | 'dismissed' | 'actioned';
  actorUid: string;
  actorEmail: string | null;
  reviewedByUid: string | null;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatUserSettingRecord {
  uid: string;
  displayName: string | null;
  muted: boolean;
  mutedUntilMs: number | null;
  chatBanned: boolean;
  moderationReason: string | null;
  mentionsMuted: boolean;
  compactMode: boolean;
  updatedAt?: unknown;
  updatedByUid?: string;
}

export interface ChatGlobalSettings {
  id: 'global';
  chatEnabled: boolean;
  attachmentsEnabled: boolean;
  blockedWords: string[];
  editWindowMinutes: number;
  allowModeratorsPin: boolean;
  allowModeratorsDelete: boolean;
  allowModeratorsMute: boolean;
  aiModerationEnabled: boolean;
  welcomeBanner: string | null;
  updatedAt?: unknown;
  updatedByUid?: string;
}

export interface ChatPresenceRecord {
  uid: string;
  displayName: string;
  avatarUrl: string | null;
  lastSeenAtMs: number;
  updatedAt?: unknown;
}
