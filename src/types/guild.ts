export type NavPage = 'home' | 'player' | 'leaderboard' | 'about' | 'admin';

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

export interface FreeFireProfileOtherDetails {
  guildName?: string | null;
  likes?: number | null;
  rank?: string | null;
  signature?: string | null;
  extraInfo?: string | null;
}

export interface UserFreeFireProfile {
  uid: string;
  ign: string;
  level: number | null;
  avatarUrl: string | null;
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
  id: 'home' | 'player' | 'leaderboard' | 'about';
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
  avatarBox: ProfileBoundingBox | null;
  bannerBox: ProfileBoundingBox | null;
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
