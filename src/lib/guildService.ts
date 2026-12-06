import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import { getDownloadURL, ref as storageRef, uploadBytesResumable } from 'firebase/storage';
import {
  app,
  auth,
  db,
  firebaseConfig,
  handleFirestoreError,
  OperationType,
  storage,
  testFirestoreConnection,
} from './firebase';
import {
  cleanBatchSet,
  cleanBatchUpdate,
  cleanUndefined,
  safeSetDoc,
  safeUpdateDoc,
} from './firestoreUtils';
import {
  DEFAULT_SITE_CONFIG,
  mergeSiteConfig,
  PRIME_FLICK_GUILD_ID,
  PRIME_FLICK_WHATSAPP_URL,
} from './defaultSiteConfig';
import {
  buildApiUrl,
  ensureBackendAvailable,
  parseApiJsonResponse,
} from './apiConfig';
import { BUILT_IN_ROLE_DEFAULTS, EMPTY_PERMISSIONS } from './rbac';
import {
  checkStorageBucketAvailability,
  diagnoseFirebaseStorageError,
} from './storageUtils';
import type {
  ActivityLogEntry,
  ApplicationHistoryEntry,
  ApplicationStatus,
  AppUserProfile,
  AvatarCropMeta,
  FreeFireProfileOtherDetails,
  GuildMember,
  GuildMemberRequest,
  GuildRole,
  GuildSettings,
  OwnerAiCommandResponse,
  OwnerAiExecuteResponse,
  OwnerAiProposal,
  OwnerChatMessage,
  ProfileAnalysisResult,
  RbacRoleDefinition,
  RolePermissionSet,
  SiteConfig,
  SiteDraftRecord,
  SiteVersionSnapshot,
  StaffRole,
  UserFreeFireProfile,
} from '../types/guild';

export { PRIME_FLICK_GUILD_ID, PRIME_FLICK_WHATSAPP_URL };
export const OWNER_EMAIL = 'flickblaze7@gmail.com';

export const DEFAULT_GUILD_SETTINGS: GuildSettings = {
  guildId: PRIME_FLICK_GUILD_ID,
  guildName: 'PRIME FLICK',
  game: 'Free Fire MAX',
  region: 'Pakistan',
  guildLevel: null,
  guildGlory: null,
  memberCount: null,
  maxMembers: 50,
  whatsappUrl: PRIME_FLICK_WHATSAPP_URL,
  discordStatus: 'coming_soon',
  leaderboardLastUpdated: null,
};

const UID_REGEX = /^[0-9A-Za-z_-]{5,32}$/;
const FREE_FIRE_UID_REGEX = /^[0-9]{5,15}$/;

export function sanitizeUid(raw: string): string {
  return raw.trim().slice(0, 32);
}

export function isValidPlayerUid(uid: string): boolean {
  return UID_REGEX.test(uid);
}

export function isValidFreeFirePlayerId(uid: string): boolean {
  return FREE_FIRE_UID_REGEX.test(uid.trim());
}

export function sanitizeSafeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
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

export function normalizeRole(raw: string | undefined | null): GuildRole {
  const val = (raw ?? '').trim().toLowerCase();
  if (val === 'leader' || val === 'guild leader') return 'Leader';
  if (val === 'acting leader' || val === 'acting_leader') return 'Acting Leader';
  if (val === 'officer') return 'Officer';
  if (val === 'elder') return 'Elder';
  return 'Member';
}

export function normalizeApplicationStatus(raw: unknown): ApplicationStatus {
  const s = String(raw ?? '').trim().toLowerCase();
  if (s === 'under_review' || s === 'under review') return 'under_review';
  if (s === 'approved' || s === 'accepted') return 'approved';
  if (s === 'rejected') return 'rejected';
  if (s === 'cancelled' || s === 'canceled') return 'cancelled';
  return 'pending';
}

export function getPakistanTimeString(): string {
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

export function isUserOwner(user: { email?: string | null; emailVerified?: boolean } | null): boolean {
  if (!user || !user.emailVerified || !user.email) return false;
  return user.email.trim().toLowerCase() === OWNER_EMAIL;
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  timeoutMessage: string
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error(timeoutMessage);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// --- User Profile Sync & Owner Bootstrap ---

export async function syncUserProfileOnSignIn(user: User): Promise<void> {
  if (!user.uid || !user.emailVerified) return;
  const userRef = doc(db, 'users', user.uid);
  const ownerFlag = isUserOwner(user);

  try {
    const snap = await getDoc(userRef);
    const safePhoto = sanitizeSafeUrl(user.photoURL);
    const cleanName = user.displayName ? user.displayName.trim().slice(0, 128) : null;
    const cleanEmail = (user.email || '').trim().slice(0, 128);

    if (!snap.exists()) {
      await safeSetDoc(userRef, {
        uid: user.uid,
        email: cleanEmail,
        displayName: cleanName,
        photoURL: safePhoto,
        staffRole: ownerFlag ? 'owner' : 'member',
        customRoleId: null,
        disabled: false,
        createdAt: serverTimestamp(),
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      });
    } else {
      const d = snap.data();
      const updatePayload: Record<string, unknown> = {
        email: cleanEmail || d.email || 'user@primeflick.local',
        displayName: cleanName ?? d.displayName ?? null,
        photoURL: safePhoto ?? d.photoURL ?? null,
        lastLoginAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      };
      if (ownerFlag && (d.staffRole !== 'owner' || d.disabled === true)) {
        updatePayload.staffRole = 'owner';
        updatePayload.disabled = false;
      }
      await safeUpdateDoc(userRef, updatePayload);
    }
  } catch (err) {
    console.warn('User profile sync notice:', err instanceof Error ? err.message : err);
  }
}

export async function ensureOwnerBootstrapData(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !isUserOwner(user)) return;

  try {
    // 1. Ensure admins/{uid} exists
    const adminRef = doc(db, 'admins', user.uid);
    const adminSnap = await getDoc(adminRef);
    if (!adminSnap.exists()) {
      await safeSetDoc(adminRef, {
        uid: user.uid,
        email: user.email || OWNER_EMAIL,
        createdAt: serverTimestamp(),
      });
    }

    // 2. Ensure built-in RBAC roles exist without overwriting customized permissions
    for (const key of ['owner', 'admin', 'moderator', 'staff'] as const) {
      const roleDef = BUILT_IN_ROLE_DEFAULTS[key];
      const roleRef = doc(db, 'rbac_roles', roleDef.id);
      const roleSnap = await getDoc(roleRef);
      if (!roleSnap.exists()) {
        await safeSetDoc(roleRef, {
          ...roleDef,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedByUid: user.uid,
        });
      }
    }

    // 3. Ensure guild_settings/3107533949 exists without overwriting existing data
    const gsRef = doc(db, 'guild_settings', PRIME_FLICK_GUILD_ID);
    const gsSnap = await getDoc(gsRef);
    if (!gsSnap.exists()) {
      await safeSetDoc(gsRef, {
        ...DEFAULT_GUILD_SETTINGS,
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      });
    }

    // 4. Ensure site_config/3107533949 exists without overwriting existing data
    const scRef = doc(db, 'site_config', PRIME_FLICK_GUILD_ID);
    const scSnap = await getDoc(scRef);
    if (!scSnap.exists()) {
      await safeSetDoc(scRef, {
        ...DEFAULT_SITE_CONFIG,
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      });
    }
  } catch (err) {
    console.warn('Owner bootstrap check notice:', err instanceof Error ? err.message : err);
  }
}

// --- Real-time Subscriptions ---

export function subscribeGuildSettings(
  onData: (settings: GuildSettings) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `guild_settings/${PRIME_FLICK_GUILD_ID}`;
  return onSnapshot(
    doc(db, 'guild_settings', PRIME_FLICK_GUILD_ID),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(DEFAULT_GUILD_SETTINGS);
        return;
      }
      const d = snapshot.data();
      onData({
        guildId: typeof d.guildId === 'string' && d.guildId.trim() ? d.guildId : PRIME_FLICK_GUILD_ID,
        guildName: typeof d.guildName === 'string' ? d.guildName : 'PRIME FLICK',
        game: typeof d.game === 'string' ? d.game : 'Free Fire MAX',
        region: typeof d.region === 'string' ? d.region : 'Pakistan',
        guildLevel: typeof d.guildLevel === 'number' ? d.guildLevel : null,
        guildGlory: typeof d.guildGlory === 'number' ? d.guildGlory : null,
        memberCount: typeof d.memberCount === 'number' ? d.memberCount : null,
        maxMembers: typeof d.maxMembers === 'number' ? d.maxMembers : 50,
        whatsappUrl:
          typeof d.whatsappUrl === 'string' && d.whatsappUrl.startsWith('https://')
            ? d.whatsappUrl
            : PRIME_FLICK_WHATSAPP_URL,
        discordStatus: d.discordStatus === 'active' ? 'active' : 'coming_soon',
        leaderboardLastUpdated:
          typeof d.leaderboardLastUpdated === 'string' ? d.leaderboardLastUpdated : null,
        updatedAt: d.updatedAt,
        updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : undefined,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeSiteConfig(
  onData: (config: SiteConfig) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `site_config/${PRIME_FLICK_GUILD_ID}`;
  return onSnapshot(
    doc(db, 'site_config', PRIME_FLICK_GUILD_ID),
    (snapshot) => {
      if (!snapshot.exists()) {
        onData(DEFAULT_SITE_CONFIG);
        return;
      }
      onData(mergeSiteConfig(snapshot.data() as Partial<SiteConfig>));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeGuildMembers(
  onData: (members: GuildMember[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'guild_members';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: GuildMember[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
          userUid: typeof d.userUid === 'string' ? d.userUid : null,
          ign: typeof d.ign === 'string' ? d.ign : 'Unknown Player',
          level: typeof d.level === 'number' ? d.level : null,
          totalGlory: typeof d.totalGlory === 'number' ? d.totalGlory : null,
          role: normalizeRole(typeof d.role === 'string' ? d.role : 'Member'),
          avatarUrl: sanitizeSafeUrl(typeof d.avatarUrl === 'string' ? d.avatarUrl : null),
          bannerUrl: sanitizeSafeUrl(typeof d.bannerUrl === 'string' ? d.bannerUrl : null),
          screenshotUrl: sanitizeSafeUrl(typeof d.screenshotUrl === 'string' ? d.screenshotUrl : null),
          characterName: typeof d.characterName === 'string' ? d.characterName : null,
          status: d.status === 'departed' ? 'departed' : 'active',
          verified: Boolean(d.verified),
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
          updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : undefined,
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

function mapAvatarCropMeta(raw: unknown): AvatarCropMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const x = Number(m.x);
  const y = Number(m.y);
  const width = Number(m.width);
  const height = Number(m.height);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  const zoomNum = Number(m.zoom);
  const out: AvatarCropMeta = {
    x: Number(Math.max(0, Math.min(100, x)).toFixed(2)),
    y: Number(Math.max(0, Math.min(100, y)).toFixed(2)),
    width: Number(Math.max(1, Math.min(100, width)).toFixed(2)),
    height: Number(Math.max(1, Math.min(100, height)).toFixed(2)),
  };
  if (Number.isFinite(zoomNum) && zoomNum >= 0.5 && zoomNum <= 6) {
    out.zoom = Number(zoomNum.toFixed(2));
  }
  return out;
}

function mapUserFreeFireProfile(raw: unknown): UserFreeFireProfile | null {
  if (!raw || typeof raw !== 'object') return null;
  const ff = raw as Record<string, unknown>;
  const uid = typeof ff.uid === 'string' ? ff.uid.trim() : '';
  const ign = typeof ff.ign === 'string' ? ff.ign.trim() : '';
  if (!uid || !ign) return null;

  let otherDetails: FreeFireProfileOtherDetails | null = null;
  if (ff.otherDetails && typeof ff.otherDetails === 'object') {
    const od = ff.otherDetails as Record<string, unknown>;
    const guildName = typeof od.guildName === 'string' && od.guildName.trim() ? od.guildName.trim() : null;
    const likes = typeof od.likes === 'number' && Number.isFinite(od.likes) ? od.likes : null;
    const rank = typeof od.rank === 'string' && od.rank.trim() ? od.rank.trim() : null;
    const signature = typeof od.signature === 'string' && od.signature.trim() ? od.signature.trim() : null;
    const extraInfo = typeof od.extraInfo === 'string' && od.extraInfo.trim() ? od.extraInfo.trim() : null;
    if (guildName || likes !== null || rank || signature || extraInfo) {
      otherDetails = { guildName, likes, rank, signature, extraInfo };
    }
  }

  return {
    uid,
    ign,
    level: typeof ff.level === 'number' && Number.isFinite(ff.level) ? ff.level : null,
    avatarUrl: sanitizeSafeUrl(typeof ff.avatarUrl === 'string' ? ff.avatarUrl : null),
    avatarCropMeta: mapAvatarCropMeta(ff.avatarCropMeta),
    bannerUrl: sanitizeSafeUrl(typeof ff.bannerUrl === 'string' ? ff.bannerUrl : null),
    screenshotUrl: sanitizeSafeUrl(typeof ff.screenshotUrl === 'string' ? ff.screenshotUrl : null),
    otherDetails,
    verificationStatus: ff.verificationStatus === 'verified' ? 'verified' : 'pending_verification',
    onboardingCompleted: Boolean(ff.onboardingCompleted),
    modelUsed: typeof ff.modelUsed === 'string' ? ff.modelUsed : null,
    extractedAt: typeof ff.extractedAt === 'string' ? ff.extractedAt : '',
  };
}

export function subscribeMyUserProfile(
  userUid: string,
  onData: (profile: AppUserProfile | null) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = `users/${userUid}`;
  return onSnapshot(
    doc(db, 'users', userUid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        uid: typeof d.uid === 'string' ? d.uid : snap.id,
        email: typeof d.email === 'string' ? d.email : '',
        displayName: typeof d.displayName === 'string' ? d.displayName : null,
        photoURL: sanitizeSafeUrl(typeof d.photoURL === 'string' ? d.photoURL : null),
        staffRole: (d.staffRole as StaffRole) || 'member',
        customRoleId: typeof d.customRoleId === 'string' ? d.customRoleId : null,
        disabled: Boolean(d.disabled),
        accountBannerUrl: sanitizeSafeUrl(
          typeof d.accountBannerUrl === 'string' ? d.accountBannerUrl : null
        ),
        freeFireProfile: mapUserFreeFireProfile(d.freeFireProfile),
        createdAt: d.createdAt,
        lastLoginAt: d.lastLoginAt,
        updatedAt: d.updatedAt,
        updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : undefined,
      });
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeRbacRoles(
  onData: (roles: RbacRoleDefinition[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'rbac_roles';
  return onSnapshot(
    collection(db, path),
    (snapshot) => {
      const list: RbacRoleDefinition[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const base: 'owner' | 'admin' | 'moderator' | 'staff' =
          d.baseRole === 'owner' ||
          d.baseRole === 'admin' ||
          d.baseRole === 'moderator' ||
          d.baseRole === 'staff'
            ? d.baseRole
            : 'staff';
        const fallbackPerms = BUILT_IN_ROLE_DEFAULTS[base].permissions;
        const p = (d.permissions || {}) as Partial<RolePermissionSet>;
        return {
          id: typeof d.id === 'string' ? d.id : docSnap.id,
          name: typeof d.name === 'string' ? d.name : docSnap.id,
          description: typeof d.description === 'string' ? d.description : '',
          baseRole: base,
          isSystem: Boolean(d.isSystem),
          priority: typeof d.priority === 'number' ? d.priority : 20,
          permissions: {
            ...EMPTY_PERMISSIONS,
            ...fallbackPerms,
            ...p,
          },
          createdAt: d.createdAt,
          updatedAt: d.updatedAt,
          updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : undefined,
        };
      });
      list.sort((a, b) => b.priority - a.priority);
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeAllUsers(
  onData: (users: AppUserProfile[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'users';
  const q = query(collection(db, path), limit(200));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: AppUserProfile[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          uid: typeof d.uid === 'string' ? d.uid : docSnap.id,
          email: typeof d.email === 'string' ? d.email : '',
          displayName: typeof d.displayName === 'string' ? d.displayName : null,
          photoURL: sanitizeSafeUrl(typeof d.photoURL === 'string' ? d.photoURL : null),
          staffRole: (d.staffRole as StaffRole) || 'member',
          customRoleId: typeof d.customRoleId === 'string' ? d.customRoleId : null,
          disabled: Boolean(d.disabled),
          accountBannerUrl: sanitizeSafeUrl(
            typeof d.accountBannerUrl === 'string' ? d.accountBannerUrl : null
          ),
          freeFireProfile: mapUserFreeFireProfile(d.freeFireProfile),
          createdAt: d.createdAt,
          lastLoginAt: d.lastLoginAt,
          updatedAt: d.updatedAt,
          updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : undefined,
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

function mapRequestDoc(docSnap: { id: string; data: () => Record<string, unknown> }): GuildMemberRequest {
  const d = docSnap.data();
  return {
    id: docSnap.id,
    userUid: typeof d.userUid === 'string' ? d.userUid : '',
    userEmail: typeof d.userEmail === 'string' ? d.userEmail : null,
    uid: typeof d.uid === 'string' ? d.uid : '',
    ign: typeof d.ign === 'string' ? d.ign : '',
    level: typeof d.level === 'number' && Number.isFinite(d.level) ? d.level : null,
    totalGlory: typeof d.totalGlory === 'number' && Number.isFinite(d.totalGlory) ? d.totalGlory : null,
    avatarUrl: sanitizeSafeUrl(typeof d.avatarUrl === 'string' ? d.avatarUrl : null),
    avatarCropMeta: mapAvatarCropMeta(d.avatarCropMeta),
    bannerUrl: sanitizeSafeUrl(typeof d.bannerUrl === 'string' ? d.bannerUrl : null),
    screenshotUrl: sanitizeSafeUrl(typeof d.screenshotUrl === 'string' ? d.screenshotUrl : null),
    verificationMethod:
      d.verificationMethod === 'ai_screenshot'
        ? 'ai_screenshot'
        : d.verificationMethod === 'manual_screenshot'
          ? 'manual_screenshot'
          : null,
    reason: typeof d.reason === 'string' ? d.reason : null,
    notes: typeof d.notes === 'string' ? d.notes : null,
    targetRole: d.targetRole ? normalizeRole(String(d.targetRole)) : 'Member',
    status: normalizeApplicationStatus(d.status),
    seen: Boolean(d.seen),
    seenAt: d.seenAt ?? null,
    seenByUid: typeof d.seenByUid === 'string' ? d.seenByUid : null,
    decidedAt: d.decidedAt ?? null,
    decidedByUid: typeof d.decidedByUid === 'string' ? d.decidedByUid : null,
    history: Array.isArray(d.history) ? (d.history as ApplicationHistoryEntry[]) : [],
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    updatedByUid: typeof d.updatedByUid === 'string' ? d.updatedByUid : null,
  };
}

export function subscribeGuildMemberRequests(
  onData: (requests: GuildMemberRequest[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'guild_member_requests';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snapshot) => {
      onData(snapshot.docs.map(mapRequestDoc));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeMyMemberRequests(
  userUid: string,
  onData: (requests: GuildMemberRequest[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'guild_member_requests';
  const q = query(collection(db, path), where('userUid', '==', userUid), limit(20));
  return onSnapshot(
    q,
    (snapshot) => {
      const list = snapshot.docs.map(mapRequestDoc);
      list.sort((a, b) => {
        const ta = (a.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        const tb = (b.createdAt as { seconds?: number } | undefined)?.seconds ?? 0;
        return tb - ta;
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeOwnerChat(
  onData: (messages: OwnerChatMessage[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    onError(new Error('Owner authentication required before reading owner AI chat.'));
    return () => {};
  }
  const path = 'owner_chat';
  const q = query(collection(db, path), orderBy('createdAt', 'asc'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: OwnerChatMessage[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          role: d.role === 'assistant' ? 'assistant' : 'user',
          content: typeof d.content === 'string' ? d.content : '',
          imageUrl: sanitizeSafeUrl(typeof d.imageUrl === 'string' ? d.imageUrl : null),
          createdAt: d.createdAt,
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export function subscribeActivityLogs(
  onData: (logs: ActivityLogEntry[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'activity_logs';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(50));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: ActivityLogEntry[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          action: typeof d.action === 'string' ? d.action : 'Event',
          detail: typeof d.detail === 'string' ? d.detail : '',
          actorEmail: typeof d.actorEmail === 'string' ? d.actorEmail : OWNER_EMAIL,
          actorUid: typeof d.actorUid === 'string' ? d.actorUid : undefined,
          actorRole: typeof d.actorRole === 'string' ? d.actorRole : undefined,
          target: typeof d.target === 'string' ? d.target : undefined,
          result:
            d.result === 'success' || d.result === 'error' || d.result === 'blocked'
              ? d.result
              : undefined,
          createdAt: d.createdAt,
        };
      });
      onData(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (e) {
        onError(e instanceof Error ? e : new Error(String(e)));
      }
    }
  );
}

export async function logStaffActivity(
  action: string,
  detail: string,
  target = 'panel',
  result: 'success' | 'error' | 'blocked' = 'success',
  actorRole?: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  let resolvedRole = actorRole;
  if (!resolvedRole) {
    if (isUserOwner(user)) {
      resolvedRole = 'owner';
    } else {
      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (userSnap.exists()) {
          const ud = userSnap.data();
          const base = typeof ud.staffRole === 'string' && ud.staffRole.trim() ? ud.staffRole.trim() : 'staff';
          resolvedRole =
            typeof ud.customRoleId === 'string' && ud.customRoleId.trim()
              ? `${base}:${ud.customRoleId.trim()}`
              : base;
        } else {
          resolvedRole = 'staff';
        }
      } catch {
        resolvedRole = 'staff';
      }
    }
  }
  const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  try {
    await safeSetDoc(doc(db, 'activity_logs', id), {
      id,
      action: action.slice(0, 128),
      detail: detail.slice(0, 500),
      actorEmail: (user.email || OWNER_EMAIL).slice(0, 128),
      actorUid: user.uid,
      actorRole: resolvedRole.slice(0, 64),
      target: target.slice(0, 128),
      result,
      createdAt: serverTimestamp(),
    });
  } catch {
    // non-fatal audit log write
  }
}

export const logOwnerActivity = logStaffActivity;

// --- Firebase Storage Upload Helper (Detailed Diagnostics + Safe Firestore Compact Fallback) ---

export interface UploadImageAssetOutcome {
  url: string | null;
  storageSynced: boolean;
  storageWarning: string | null;
}

const MAX_COMPACT_FIRESTORE_IMAGE_CHARS = 245000;
const ALLOWED_PROFILE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);
const MAX_PROFILE_IMAGE_BYTES = 5 * 1024 * 1024;

function dataUrlToUploadBlob(dataUrl: string): { blob: Blob; ext: string; contentType: string } {
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Invalid image data format. Please choose a valid JPG, PNG, or WEBP file.');
  }
  const rawMime = match[1].toLowerCase();
  const contentType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  const ext = contentType === 'image/png' ? 'png' : contentType === 'image/webp' ? 'webp' : 'jpg';
  const binaryStr = atob(match[2]);
  const len = binaryStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return {
    blob: new Blob([bytes], { type: contentType }),
    ext,
    contentType,
  };
}

function inferProfileImageMime(file: File): string {
  const rawMime = (file.type || '').trim().toLowerCase();
  if (rawMime === 'image/jpg') return 'image/jpeg';
  if (rawMime) return rawMime;
  const lower = (file.name || '').toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

function uploadBlobResumableWithTimeout(params: {
  objectPath: string;
  blob: Blob;
  contentType: string;
  timeoutMs: number;
  bucketName: string;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<string> {
  if (params.signal?.aborted) {
    return Promise.reject(new Error('Upload cancelled before starting.'));
  }

  const fileRef = storageRef(storage, params.objectPath);

  return new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, params.blob, {
      contentType: params.contentType,
    });
    let settled = false;

    const cleanup = () => {
      clearTimeout(timer);
      if (params.signal) {
        params.signal.removeEventListener('abort', handleAbort);
      }
    };

    const handleAbort = () => {
      if (settled) return;
      settled = true;
      try {
        task.cancel();
      } catch {
        // ignore cancel error
      }
      cleanup();
      reject(new Error('Upload cancelled by user.'));
    };

    if (params.signal) {
      params.signal.addEventListener('abort', handleAbort, { once: true });
    }

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        task.cancel();
      } catch {
        // ignore cancel failure
      }
      cleanup();
      reject(
        new Error(
          `Firebase Storage upload timed out after ${Math.round(params.timeoutMs / 1000)}s on bucket "${params.bucketName}".`
        )
      );
    }, params.timeoutMs);

    task.on(
      'state_changed',
      (snap) => {
        if (params.onProgress && snap.totalBytes > 0) {
          params.onProgress(Math.round((snap.bytesTransferred / snap.totalBytes) * 100));
        }
      },
      (err) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(err);
      },
      async () => {
        try {
          const downloadUrl = await getDownloadURL(task.snapshot.ref);
          if (settled) return;
          settled = true;
          cleanup();
          resolve(downloadUrl);
        } catch (err) {
          if (settled) return;
          settled = true;
          cleanup();
          reject(err);
        }
      }
    );
  });
}

export async function uploadImageAssetDetailed(
  dataUrl: string,
  folder: 'avatars' | 'site-assets' | 'verification-screenshots' | 'banners',
  fileKey: string,
  options?: { requireStorage?: boolean; timeoutMs?: number; onProgress?: (pct: number) => void }
): Promise<UploadImageAssetOutcome> {
  const user = auth.currentUser;
  const safeFallback = sanitizeSafeUrl(dataUrl);
  const requireStorage = Boolean(options?.requireStorage);
  const timeoutMs = options?.timeoutMs ?? 20000;
  const bucketName = firebaseConfig.storageBucket;

  // Already a permanent remote HTTPS URL — no re-upload required
  if (safeFallback && safeFallback.startsWith('https://')) {
    options?.onProgress?.(100);
    return { url: safeFallback, storageSynced: true, storageWarning: null };
  }

  const returnCompactFallbackOrThrow = (reason: string): UploadImageAssetOutcome => {
    if (
      !requireStorage &&
      safeFallback &&
      safeFallback.startsWith('data:image/') &&
      safeFallback.length <= MAX_COMPACT_FIRESTORE_IMAGE_CHARS
    ) {
      return {
        url: safeFallback,
        storageSynced: false,
        storageWarning: reason,
      };
    }
    throw new Error(reason);
  };

  if (!user || !user.emailVerified) {
    return returnCompactFallbackOrThrow(
      'Verified Google Sign-In is required to upload images to Firebase Storage.'
    );
  }
  if (!storage) {
    return returnCompactFallbackOrThrow(
      'Firebase Storage is not initialized in this browser session.'
    );
  }

  let bucketHealth: Awaited<ReturnType<typeof checkStorageBucketAvailability>> | null = null;
  try {
    bucketHealth = await checkStorageBucketAvailability(bucketName);
    if (!bucketHealth.available && bucketHealth.status === 'not_activated') {
      return returnCompactFallbackOrThrow(
        bucketHealth.reason ||
          `Firebase Storage bucket "${bucketName}" is not provisioned in Firebase Console (HTTP 404).`
      );
    }

    const cleanName = fileKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const { blob, ext, contentType } = dataUrlToUploadBlob(dataUrl);
    const objectPath = `${folder}/${user.uid}/${cleanName}_${Date.now()}.${ext}`;

    const url = await uploadBlobResumableWithTimeout({
      objectPath,
      blob,
      contentType,
      timeoutMs,
      bucketName,
      onProgress: options?.onProgress,
    });
    const safeRemoteUrl = sanitizeSafeUrl(url);
    if (!safeRemoteUrl || !safeRemoteUrl.startsWith('https://')) {
      throw new Error('Firebase Storage returned an invalid download URL.');
    }
    return { url: safeRemoteUrl, storageSynced: true, storageWarning: null };
  } catch (err) {
    const diagnosed = diagnoseFirebaseStorageError(err, bucketName, bucketHealth);
    return returnCompactFallbackOrThrow(diagnosed);
  }
}

export async function uploadImageAsset(
  dataUrl: string,
  folder: 'avatars' | 'site-assets' | 'verification-screenshots' | 'banners',
  fileKey: string,
  options?: { requireStorage?: boolean; timeoutMs?: number; onProgress?: (pct: number) => void }
): Promise<string | null> {
  const outcome = await uploadImageAssetDetailed(dataUrl, folder, fileKey, options);
  return outcome.url;
}

export async function uploadProfileMediaFile(params: {
  file: File;
  folder: 'avatars' | 'banners';
  fileKey: string;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with your verified Google account to upload profile media.');
  }
  if (!storage) {
    throw new Error('Firebase Storage is not initialized in this browser session.');
  }
  if (params.signal?.aborted) {
    throw new Error('Upload cancelled by user.');
  }

  const normalizedMime = inferProfileImageMime(params.file);
  if (!ALLOWED_PROFILE_IMAGE_MIMES.has(normalizedMime)) {
    throw new Error('Only JPG, PNG, or WEBP images are supported for Profile Logo and Banner.');
  }
  if (params.file.size <= 0 || params.file.size > MAX_PROFILE_IMAGE_BYTES) {
    throw new Error(
      `Image file size must be between 1 byte and ${Math.round(MAX_PROFILE_IMAGE_BYTES / (1024 * 1024))} MB.`
    );
  }

  const bucketName = firebaseConfig.storageBucket;
  const bucketHealth = await checkStorageBucketAvailability(bucketName, true);
  if (!bucketHealth.available && bucketHealth.status === 'not_activated') {
    throw new Error(
      bucketHealth.reason ||
        `Firebase Storage bucket "${bucketName}" is not activated in Firebase Console (HTTP 404).`
    );
  }
  if (bucketHealth.status === 'permission_error') {
    throw new Error(
      bucketHealth.reason ||
        `Firebase Storage permission denied on "${bucketName}". Verify Google Sign-In and storage.rules.`
    );
  }

  const ext =
    normalizedMime === 'image/png' ? 'png' : normalizedMime === 'image/webp' ? 'webp' : 'jpg';
  const cleanKey = params.fileKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  const objectPath = `${params.folder}/${user.uid}/${cleanKey}_${Date.now()}.${ext}`;

  try {
    const url = await uploadBlobResumableWithTimeout({
      objectPath,
      blob: params.file,
      contentType: normalizedMime,
      timeoutMs: 30000,
      bucketName,
      onProgress: params.onProgress,
      signal: params.signal,
    });
    const safeRemoteUrl = sanitizeSafeUrl(url);
    if (!safeRemoteUrl || !safeRemoteUrl.startsWith('https://')) {
      throw new Error('Firebase Storage did not return a valid HTTPS URL.');
    }
    return safeRemoteUrl;
  } catch (err) {
    throw new Error(diagnoseFirebaseStorageError(err, bucketName, bucketHealth));
  }
}

export async function updateAccountProfileMedia(params: {
  logoFile?: File | null;
  bannerFile?: File | null;
  onLogoProgress?: (pct: number) => void;
  onBannerProgress?: (pct: number) => void;
  onStatus?: (message: string) => void;
  signal?: AbortSignal;
}): Promise<{ avatarUrl: string | null; bannerUrl: string | null }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Please sign in with your verified Google account to update your profile.');
  }
  if (!params.logoFile && !params.bannerFile) {
    throw new Error('Select a new Profile Logo or Profile Banner image first.');
  }

  const userRef = doc(db, 'users', user.uid);
  const userSnap = await getDoc(userRef);
  const userData = userSnap.exists() ? userSnap.data() : null;
  const existingFf = mapUserFreeFireProfile(userData?.freeFireProfile);

  let nextAvatarUrl: string | null = existingFf?.avatarUrl ?? sanitizeSafeUrl(userData?.photoURL ?? null);
  let nextBannerUrl: string | null =
    existingFf?.bannerUrl ?? sanitizeSafeUrl(userData?.accountBannerUrl ?? null);

  if (params.logoFile) {
    params.onStatus?.('Uploading Profile Logo to Firebase Storage...');
    nextAvatarUrl = await uploadProfileMediaFile({
      file: params.logoFile,
      folder: 'avatars',
      fileKey: existingFf?.uid ? `logo_${existingFf.uid}` : 'account_logo',
      onProgress: params.onLogoProgress,
      signal: params.signal,
    });
  }

  if (params.bannerFile) {
    params.onStatus?.('Uploading Profile Banner to Firebase Storage...');
    nextBannerUrl = await uploadProfileMediaFile({
      file: params.bannerFile,
      folder: 'banners',
      fileKey: existingFf?.uid ? `banner_${existingFf.uid}` : 'account_banner',
      onProgress: params.onBannerProgress,
      signal: params.signal,
    });
  }

  params.onStatus?.('Saving Profile URLs to Firebase Firestore...');

  const userPatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
    updatedByUid: user.uid,
  };
  if (params.logoFile && nextAvatarUrl) {
    userPatch.photoURL = nextAvatarUrl;
  }
  if (params.bannerFile && nextBannerUrl) {
    userPatch.accountBannerUrl = nextBannerUrl;
  }

  if (existingFf) {
    userPatch.freeFireProfile = {
      ...existingFf,
      avatarUrl: params.logoFile ? nextAvatarUrl : existingFf.avatarUrl,
      bannerUrl: params.bannerFile ? nextBannerUrl : existingFf.bannerUrl,
    };
  }

  if (userSnap.exists()) {
    await safeUpdateDoc(userRef, userPatch);
  } else {
    const ownerFlag = isUserOwner(user);
    await safeSetDoc(userRef, {
      uid: user.uid,
      email: (user.email || 'user@primeflick.local').trim().slice(0, 128),
      displayName: user.displayName ? user.displayName.trim().slice(0, 128) : null,
      photoURL: nextAvatarUrl,
      accountBannerUrl: nextBannerUrl,
      staffRole: ownerFlag ? 'owner' : 'member',
      customRoleId: null,
      disabled: false,
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
  }

  // Sync updated Logo/Banner onto any verified guild_members doc owned by this Firebase user
  const myMembersSnap = await getDocs(
    query(collection(db, 'guild_members'), where('userUid', '==', user.uid), limit(5))
  );
  for (const memberDoc of myMembersSnap.docs) {
    const memberPatch: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    };
    if (params.logoFile) memberPatch.avatarUrl = nextAvatarUrl;
    if (params.bannerFile) memberPatch.bannerUrl = nextBannerUrl;
    await safeUpdateDoc(doc(db, 'guild_members', memberDoc.id), memberPatch);
  }

  // Sync onto any active pending/under_review verification request owned by this Firebase user
  const myReqSnap = await getDocs(
    query(collection(db, 'guild_member_requests'), where('userUid', '==', user.uid), limit(10))
  );
  for (const reqDoc of myReqSnap.docs) {
    const st = normalizeApplicationStatus(reqDoc.data().status);
    if (st === 'pending' || st === 'under_review') {
      const reqPatch: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      };
      if (params.logoFile) reqPatch.avatarUrl = nextAvatarUrl;
      if (params.bannerFile) reqPatch.bannerUrl = nextBannerUrl;
      await safeUpdateDoc(doc(db, 'guild_member_requests', reqDoc.id), reqPatch);
    }
  }

  return {
    avatarUrl: nextAvatarUrl,
    bannerUrl: nextBannerUrl,
  };
}

// --- Player Verification Request (Firebase Storage + Firestore Pending Queue) ---

export async function submitPlayerVerificationRequest(params: {
  playerId: string;
  playerName?: string | null;
  screenshotDataUrl: string;
}): Promise<{ requestId: string; uid: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Google Sign-In is required before submitting your Free Fire Player ID.');
  }

  const cleanUid = sanitizeUid(params.playerId);
  if (!isValidFreeFirePlayerId(cleanUid)) {
    throw new Error(
      'Enter a valid Free Fire Player ID (5 to 15 numeric digits only, no spaces or letters).'
    );
  }

  const cleanScreenshot = sanitizeSafeUrl(params.screenshotDataUrl);
  if (!cleanScreenshot || !cleanScreenshot.startsWith('data:image/')) {
    throw new Error('Please upload a valid Free Fire profile screenshot image (JPG, PNG, or WEBP).');
  }

  const executeSubmission = async (): Promise<{ requestId: string; uid: string }> => {
    // 1. Reject if Player ID already exists on verified guild_members
    const existingMember = await getDoc(doc(db, 'guild_members', cleanUid));
    if (existingMember.exists()) {
      const mData = existingMember.data();
      if (mData?.userUid && mData.userUid === user.uid && mData.verified) {
        throw new Error(`Player ID ${cleanUid} is already verified and linked to your account.`);
      }
      throw new Error(
        `Player ID ${cleanUid} is already registered in PRIME FLICK. Contact Guild Staff if you believe this is an error.`
      );
    }

    // 2. Reject if Google account already has a verified player record
    const existingAccountSnap = await getDocs(
      query(collection(db, 'guild_members'), where('userUid', '==', user.uid), limit(1))
    );
    if (!existingAccountSnap.empty) {
      const docData = existingAccountSnap.docs[0].data();
      throw new Error(
        `Your Google account is already linked to Player ID ${docData.uid || existingAccountSnap.docs[0].id}.`
      );
    }

    // 3. Reject duplicate active pending/under_review submission
    const myRequestsSnap = await getDocs(
      query(collection(db, 'guild_member_requests'), where('userUid', '==', user.uid), limit(15))
    );
    const activeReq = myRequestsSnap.docs
      .map((d) => d.data())
      .find((r) => {
        const st = normalizeApplicationStatus(r.status);
        return st === 'pending' || st === 'under_review';
      });
    if (activeReq) {
      throw new Error(
        `You already have a verification request (${activeReq.uid || 'Pending'}) awaiting staff review. Cancel it first to submit a new one.`
      );
    }

    // 4. Upload screenshot to Firebase Storage (with compressed safe fallback)
    const storedScreenshotUrl = await uploadImageAsset(
      cleanScreenshot,
      'verification-screenshots',
      cleanUid
    );
    if (!storedScreenshotUrl) {
      throw new Error(
        'Screenshot is too large or unsupported. Please choose a clearer compressed JPG/PNG screenshot.'
      );
    }

    const submittedIgn = (params.playerName || '').trim().slice(0, 64) || 'Pending Verification';
    const requestId = `req_${cleanUid}_${Date.now()}`;
    const reason = 'Submitted Free Fire Player ID and profile screenshot for staff verification.';
    const nowEntry: ApplicationHistoryEntry = {
      status: 'pending',
      action: 'Submitted Verification',
      actorEmail: user.email || 'member@primeflick.local',
      actorUid: user.uid,
      at: getPakistanTimeString(),
      note: `Player ID: ${cleanUid}`,
    };

    const reqPath = `guild_member_requests/${requestId}`;
    try {
      await safeSetDoc(doc(db, 'guild_member_requests', requestId), {
        id: requestId,
        userUid: user.uid,
        userEmail: user.email || null,
        uid: cleanUid,
        ign: submittedIgn,
        level: null,
        totalGlory: 0,
        avatarUrl: null,
        avatarCropMeta: null,
        bannerUrl: null,
        screenshotUrl: storedScreenshotUrl,
        verificationMethod: 'manual_screenshot',
        reason,
        notes: null,
        targetRole: 'Member',
        status: 'pending',
        seen: false,
        history: [nowEntry],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      });
      return { requestId, uid: cleanUid };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, reqPath);
    }
  };

  return await withTimeout(
    executeSubmission(),
    15000,
    'Submission timed out while saving to Firebase. Please check your connection and retry.'
  );
}

// --- Confirm AI-Extracted or Manually Cropped Profile -> Save to Firebase Storage + Firestore ---

export async function confirmExtractedPlayerProfile(params: {
  analysis: ProfileAnalysisResult;
  croppedAvatarDataUrl: string | null;
  croppedBannerDataUrl: string | null;
  screenshotDataUrl: string | null;
  avatarCropMeta?: AvatarCropMeta | null;
  requireStorageAvatar?: boolean;
  onboardingCompleted?: boolean;
}): Promise<{
  uid: string;
  ign: string;
  queued: boolean;
  avatarUrl: string;
  bannerUrl: string;
  storageSynced: boolean;
  storageWarning: string | null;
}> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Google Sign-In is required to save your Free Fire profile.');
  }

  const shouldCompleteOnboarding = params.onboardingCompleted !== false;

  const executeConfirmation = async (): Promise<{
    uid: string;
    ign: string;
    queued: boolean;
    avatarUrl: string;
    bannerUrl: string;
    storageSynced: boolean;
    storageWarning: string | null;
  }> => {
    const {
      analysis,
      croppedAvatarDataUrl,
      croppedBannerDataUrl,
      screenshotDataUrl,
      requireStorageAvatar,
    } = params;

    if (!analysis.certain || !analysis.ign || !analysis.uid || !isValidFreeFirePlayerId(analysis.uid)) {
      throw new Error(
        analysis.clarityReason ||
          'Please enter a valid Free Fire nickname (IGN) and numeric UID (5-15 digits).'
      );
    }

    const validAvatarDataUrl = sanitizeSafeUrl(croppedAvatarDataUrl);
    const rawBox = analysis.avatarBox;
    const hasValidBoxCoords = Boolean(
      rawBox &&
        Number.isFinite(rawBox.x) &&
        Number.isFinite(rawBox.y) &&
        Number.isFinite(rawBox.width) &&
        Number.isFinite(rawBox.height) &&
        rawBox.x >= 0 &&
        rawBox.y >= 0 &&
        rawBox.width > 1 &&
        rawBox.height > 1 &&
        rawBox.x + rawBox.width <= 100.5 &&
        rawBox.y + rawBox.height <= 100.5
    );
    if (!hasValidBoxCoords || !rawBox || !validAvatarDataUrl) {
      throw new Error(
        'Avatar coordinates or cropped image were missing or invalid. Please adjust the square crop selection and try again.'
      );
    }

    const validBannerDataUrl = sanitizeSafeUrl(croppedBannerDataUrl) || validAvatarDataUrl;
    const cleanCropMeta: AvatarCropMeta = mapAvatarCropMeta(
      params.avatarCropMeta || analysis.avatarCropMeta || rawBox
    ) || {
      x: Number(rawBox.x.toFixed(2)),
      y: Number(rawBox.y.toFixed(2)),
      width: Number(rawBox.width.toFixed(2)),
      height: Number(rawBox.height.toFixed(2)),
    };

    const token = await user.getIdToken();
    ensureBackendAvailable('Profile verification');

    const valResp = await fetchWithTimeout(
      buildApiUrl('/api/player/validate-registration'),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ign: analysis.ign,
          uid: analysis.uid,
          level: analysis.level,
          hasAvatarBox: Boolean(analysis.avatarBox),
          hasAvatarCrop: Boolean(validAvatarDataUrl),
          hasBannerBox: Boolean(analysis.bannerBox),
          hasBannerCrop: Boolean(validBannerDataUrl),
          certain: analysis.certain,
          analysisProof: analysis.analysisProof,
          issuedAt: analysis.issuedAt,
        }),
      },
      9000,
      'Verification server timed out. Please check your connection and try again.'
    );

    const valData = await parseApiJsonResponse<{ valid?: boolean; error?: string }>(valResp);
    if (!valResp.ok || !valData.valid) {
      throw new Error(valData.error || 'Server verification of player profile failed.');
    }

    const cleanUid = sanitizeUid(analysis.uid);
    const cleanIgn = analysis.ign.trim().slice(0, 64);
    const cleanLevel =
      typeof analysis.level === 'number' && Number.isFinite(analysis.level)
        ? Math.round(analysis.level)
        : null;

    const [avatarUpload, bannerUpload, screenshotUpload] = await Promise.all([
      uploadImageAssetDetailed(validAvatarDataUrl, 'avatars', cleanUid, {
        requireStorage: Boolean(requireStorageAvatar),
        timeoutMs: 12000,
      }),
      uploadImageAssetDetailed(validBannerDataUrl, 'banners', cleanUid, {
        requireStorage: false,
        timeoutMs: 10000,
      }),
      screenshotDataUrl
        ? uploadImageAssetDetailed(screenshotDataUrl, 'verification-screenshots', cleanUid, {
            requireStorage: false,
            timeoutMs: 10000,
          })
        : Promise.resolve({ url: null, storageSynced: false, storageWarning: null }),
    ]);

    const storedAvatarUrl = avatarUpload.url;
    const storedBannerUrl = bannerUpload.url;
    const storedScreenshotUrl = screenshotUpload.url;

    if (!storedAvatarUrl || !storedBannerUrl) {
      throw new Error(
        avatarUpload.storageWarning ||
          bannerUpload.storageWarning ||
          'Failed to store the extracted Free Fire avatar and banner images in Firebase.'
      );
    }

    const rawOther = analysis.otherDetails;
    const resolvedTotalGlory =
      typeof analysis.totalGlory === 'number' && Number.isFinite(analysis.totalGlory) && analysis.totalGlory >= 0
        ? Math.round(analysis.totalGlory)
        : typeof rawOther?.totalGlory === 'number' &&
            Number.isFinite(rawOther.totalGlory) &&
            rawOther.totalGlory >= 0
          ? Math.round(rawOther.totalGlory)
          : null;

    let cleanOtherDetails: FreeFireProfileOtherDetails | null = null;
    if (rawOther || resolvedTotalGlory !== null) {
      const guildName =
        typeof rawOther?.guildName === 'string' && rawOther.guildName.trim()
          ? rawOther.guildName.trim().slice(0, 64)
          : null;
      const likes =
        typeof rawOther?.likes === 'number' && Number.isFinite(rawOther.likes) && rawOther.likes >= 0
          ? Math.round(rawOther.likes)
          : null;
      const rank =
        typeof rawOther?.rank === 'string' && rawOther.rank.trim()
          ? rawOther.rank.trim().slice(0, 64)
          : null;
      const signature =
        typeof rawOther?.signature === 'string' && rawOther.signature.trim()
          ? rawOther.signature.trim().slice(0, 160)
          : null;
      let extraInfo =
        typeof rawOther?.extraInfo === 'string' && rawOther.extraInfo.trim()
          ? rawOther.extraInfo.trim().slice(0, 180)
          : null;
      if (resolvedTotalGlory !== null && (!extraInfo || !/glory/i.test(extraInfo))) {
        const gloryTag = `Total Glory: ${resolvedTotalGlory.toLocaleString()}`;
        extraInfo = extraInfo ? `${gloryTag} · ${extraInfo}`.slice(0, 180) : gloryTag;
      }

      if (guildName || likes !== null || rank || signature || extraInfo) {
        // Keep exact keys whitelisted by deployed firestore.rules
        cleanOtherDetails = { guildName, likes, rank, signature, extraInfo };
      }
    }

    const userRef = doc(db, 'users', user.uid);
    const userPath = `users/${user.uid}`;
    let freeFireProfile: UserFreeFireProfile;
    const ownerFlag = isUserOwner(user);
    try {
      const userSnap = await getDoc(userRef);
      const existingData = userSnap.exists() ? userSnap.data() : null;
      const existingFf = mapUserFreeFireProfile(existingData?.freeFireProfile);
      const safePhoto = sanitizeSafeUrl(user.photoURL);
      const cleanName = user.displayName ? user.displayName.trim().slice(0, 128) : null;
      const cleanEmail = (user.email || 'user@primeflick.local').trim().slice(0, 128);

      const nextVerificationStatus: 'pending_verification' | 'verified' =
        ownerFlag && existingFf?.verificationStatus === 'verified'
          ? 'verified'
          : 'pending_verification';

      freeFireProfile = {
        uid: cleanUid,
        ign: cleanIgn,
        level: cleanLevel,
        avatarUrl: storedAvatarUrl,
        avatarCropMeta: cleanCropMeta,
        bannerUrl: storedBannerUrl,
        screenshotUrl: storedScreenshotUrl ?? existingFf?.screenshotUrl ?? null,
        otherDetails: cleanOtherDetails,
        verificationStatus: nextVerificationStatus,
        onboardingCompleted: shouldCompleteOnboarding || Boolean(existingFf?.onboardingCompleted),
        modelUsed: analysis.modelUsed ? analysis.modelUsed.slice(0, 128) : 'manual-crop',
        extractedAt: getPakistanTimeString().slice(0, 64),
      };

      if (!userSnap.exists()) {
        await safeSetDoc(userRef, {
          uid: user.uid,
          email: cleanEmail,
          displayName: cleanName,
          photoURL: safePhoto,
          staffRole: ownerFlag ? 'owner' : 'member',
          customRoleId: null,
          disabled: false,
          freeFireProfile,
          createdAt: serverTimestamp(),
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedByUid: user.uid,
        });
      } else {
        await safeUpdateDoc(userRef, {
          email: cleanEmail,
          displayName: cleanName,
          photoURL: safePhoto,
          freeFireProfile,
          lastLoginAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
          updatedByUid: user.uid,
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, userPath);
    }

    // Queue Pending Verification review item when confirming onboarding (not during pre-Continue draft save)
    let queued = false;
    if (shouldCompleteOnboarding) {
      try {
        const [existingByUid, existingByAccount, myRequestsSnap] = await Promise.all([
          getDoc(doc(db, 'guild_members', cleanUid)),
          getDocs(query(collection(db, 'guild_members'), where('userUid', '==', user.uid), limit(1))),
          getDocs(query(collection(db, 'guild_member_requests'), where('userUid', '==', user.uid), limit(15))),
        ]);

        const alreadyMember = existingByUid.exists() || !existingByAccount.empty;
        const activeReqDoc = myRequestsSnap.docs.find((d) => {
          const st = normalizeApplicationStatus(d.data().status);
          return st === 'pending' || st === 'under_review';
        });

        if (alreadyMember && ownerFlag) {
          const memberId = existingByUid.exists() ? existingByUid.id : existingByAccount.docs[0].id;
          await safeUpdateDoc(doc(db, 'guild_members', memberId), {
            avatarUrl: storedAvatarUrl,
            avatarCropMeta: cleanCropMeta,
            bannerUrl: storedBannerUrl,
            updatedAt: serverTimestamp(),
            updatedByUid: user.uid,
          });
        }

        if (activeReqDoc) {
          await safeUpdateDoc(doc(db, 'guild_member_requests', activeReqDoc.id), {
            avatarUrl: storedAvatarUrl,
            avatarCropMeta: cleanCropMeta,
            bannerUrl: storedBannerUrl,
            updatedAt: serverTimestamp(),
            updatedByUid: user.uid,
          });
        } else if (!alreadyMember) {
          const requestId = `req_${cleanUid}_${Date.now()}`;
          const reason =
            analysis.analysisProof === 'manual_override'
              ? 'Submitted Free Fire profile with manual avatar crop (Pending independent UID verification).'
              : 'Extracted from Free Fire profile screenshot via Groq Vision AI (Pending independent UID verification).';
          const nowEntry: ApplicationHistoryEntry = {
            status: 'pending',
            action:
              analysis.analysisProof === 'manual_override'
                ? 'Submitted Manual Avatar Crop Profile'
                : 'Submitted AI Screenshot Profile',
            actorEmail: user.email || 'member@primeflick.local',
            actorUid: user.uid,
            at: getPakistanTimeString(),
            note: `IGN: ${cleanIgn} · UID: ${cleanUid}${cleanLevel !== null ? ` · Lvl ${cleanLevel}` : ''}`,
          };

          await safeSetDoc(doc(db, 'guild_member_requests', requestId), {
            id: requestId,
            userUid: user.uid,
            userEmail: user.email || null,
            uid: cleanUid,
            ign: cleanIgn,
            level: cleanLevel,
            totalGlory: 0,
            avatarUrl: storedAvatarUrl,
            avatarCropMeta: cleanCropMeta,
            bannerUrl: storedBannerUrl,
            screenshotUrl: storedScreenshotUrl,
            verificationMethod: 'ai_screenshot',
            reason,
            notes: null,
            targetRole: 'Member',
            status: 'pending',
            seen: false,
            history: [nowEntry],
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            updatedByUid: user.uid,
          });
          queued = true;
        }
      } catch (queueErr) {
        console.warn(
          'Verification review queue notice:',
          queueErr instanceof Error ? queueErr.message : queueErr
        );
      }
    }

    return {
      uid: cleanUid,
      ign: cleanIgn,
      queued,
      avatarUrl: storedAvatarUrl,
      bannerUrl: storedBannerUrl,
      storageSynced: avatarUpload.storageSynced,
      storageWarning: avatarUpload.storageWarning || bannerUpload.storageWarning || null,
    };
  };

  return await withTimeout(
    executeConfirmation(),
    25000,
    'Saving profile timed out while waiting on Firebase. Please check your connection and try again.'
  );
}

// --- Reprocess Already-Uploaded Saved Screenshot & Replace Incorrect Avatar/Banner in Firebase ---

export async function reprocessMySavedProfile(): Promise<{
  uid: string;
  ign: string;
  avatarUrl: string;
  bannerUrl: string;
  modelUsed: string;
}> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Google Sign-In is required to reprocess your saved profile.');
  }

  const userRef = doc(db, 'users', user.uid);
  const userSnap = await getDoc(userRef);
  const userData = userSnap.exists() ? userSnap.data() : null;
  const existingFf = mapUserFreeFireProfile(userData?.freeFireProfile);
  const ownerFlag = isUserOwner(user);

  let screenshotUrl = existingFf?.screenshotUrl || null;
  let memberDocId: string | null = null;
  let memberDocData: Record<string, unknown> | null = null;

  const myMembersSnap = await getDocs(
    query(collection(db, 'guild_members'), where('userUid', '==', user.uid), limit(5))
  );
  if (!myMembersSnap.empty) {
    memberDocId = myMembersSnap.docs[0].id;
    memberDocData = myMembersSnap.docs[0].data();
    if (!screenshotUrl) {
      screenshotUrl = sanitizeSafeUrl(
        typeof memberDocData.screenshotUrl === 'string' ? memberDocData.screenshotUrl : null
      );
    }
  } else if (existingFf?.uid) {
    const byUidSnap = await getDoc(doc(db, 'guild_members', existingFf.uid));
    if (byUidSnap.exists()) {
      const mData = byUidSnap.data();
      if (mData?.userUid === user.uid || ownerFlag) {
        memberDocId = byUidSnap.id;
        memberDocData = mData;
        if (!screenshotUrl) {
          screenshotUrl = sanitizeSafeUrl(
            typeof mData.screenshotUrl === 'string' ? mData.screenshotUrl : null
          );
        }
      }
    }
  }

  const myReqSnap = await getDocs(
    query(collection(db, 'guild_member_requests'), where('userUid', '==', user.uid), limit(10))
  );
  if (!screenshotUrl) {
    for (const reqDoc of myReqSnap.docs) {
      const rData = reqDoc.data();
      const cand = sanitizeSafeUrl(
        typeof rData.screenshotUrl === 'string' ? rData.screenshotUrl : null
      );
      if (cand) {
        screenshotUrl = cand;
        break;
      }
    }
  }

  if (!screenshotUrl) {
    throw new Error(
      'No saved original Free Fire profile screenshot was found in Firebase for your account. Please upload a fresh Free Fire profile screenshot.'
    );
  }

  ensureBackendAvailable('Saved profile reprocessing');
  const token = await user.getIdToken();

  const resp = await fetchWithTimeout(
    buildApiUrl('/api/ai/reprocess-saved-profile'),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ screenshotUrl }),
    },
    45000,
    'Reprocessing saved Free Fire screenshot timed out. Please try again.'
  );

  const data = await parseApiJsonResponse<{
    success?: boolean;
    extracted?: ProfileAnalysisResult;
    error?: string;
  }>(resp);

  if (!resp.ok || !data.success || !data.extracted) {
    throw new Error(
      data.error ||
        'Could not re-extract the avatar and banner from your saved screenshot. Please upload a clearer Free Fire profile screenshot.'
    );
  }

  const extracted = data.extracted;
  const validAvatarDataUrl = sanitizeSafeUrl(extracted.croppedAvatarDataUrl ?? null);
  const validBannerDataUrl = sanitizeSafeUrl(extracted.croppedBannerDataUrl ?? null);

  if (
    !extracted.certain ||
    !extracted.ign ||
    !extracted.uid ||
    !isValidFreeFirePlayerId(extracted.uid) ||
    !extracted.avatarBox ||
    !extracted.bannerBox ||
    !validAvatarDataUrl ||
    !validBannerDataUrl
  ) {
    throw new Error(
      extracted.clarityReason ||
        'Saved screenshot failed strict AVATAR + PROFILE BANNER validation. Please upload a clearer Free Fire profile screenshot.'
    );
  }

  // Verify HMAC integrity token for dual crops before saving to Firebase
  const valResp = await fetchWithTimeout(
    buildApiUrl('/api/player/validate-registration'),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        ign: extracted.ign,
        uid: extracted.uid,
        level: extracted.level,
        hasAvatarBox: true,
        hasAvatarCrop: true,
        hasBannerBox: true,
        hasBannerCrop: true,
        certain: extracted.certain,
        analysisProof: extracted.analysisProof,
        issuedAt: extracted.issuedAt,
      }),
    },
    7000,
    'Verification server timed out during saved profile update.'
  );

  const valData = await parseApiJsonResponse<{ valid?: boolean; error?: string }>(valResp);
  if (!valResp.ok || !valData.valid) {
    throw new Error(valData.error || 'Reprocessed profile failed integrity verification.');
  }

  const cleanUid = sanitizeUid(extracted.uid);
  const cleanIgn = extracted.ign.trim().slice(0, 64);
  const cleanLevel =
    typeof extracted.level === 'number' && Number.isFinite(extracted.level)
      ? Math.round(extracted.level)
      : existingFf?.level ?? null;

  const [storedAvatarUrl, storedBannerUrl] = await Promise.all([
    uploadImageAsset(validAvatarDataUrl, 'avatars', `${cleanUid}_v3`),
    uploadImageAsset(validBannerDataUrl, 'banners', `${cleanUid}_v3`),
  ]);

  if (!storedAvatarUrl || !storedBannerUrl) {
    throw new Error('Failed to upload the corrected avatar and banner images to Firebase.');
  }

  const nextOtherDetails: FreeFireProfileOtherDetails | null =
    extracted.otherDetails || existingFf?.otherDetails || null;

  const nextVerificationStatus: 'pending_verification' | 'verified' =
    ownerFlag && existingFf?.verificationStatus === 'verified'
      ? 'verified'
      : 'pending_verification';

  const updatedFreeFireProfile: UserFreeFireProfile = {
    uid: cleanUid,
    ign: cleanIgn,
    level: cleanLevel,
    avatarUrl: storedAvatarUrl,
    bannerUrl: storedBannerUrl,
    screenshotUrl,
    otherDetails: nextOtherDetails,
    verificationStatus: nextVerificationStatus,
    onboardingCompleted: true,
    modelUsed: extracted.modelUsed ? extracted.modelUsed.slice(0, 128) : 'groq-vision#v3',
    extractedAt: getPakistanTimeString().slice(0, 64),
  };

  if (userSnap.exists()) {
    await safeUpdateDoc(userRef, {
      freeFireProfile: updatedFreeFireProfile,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
  } else {
    await safeSetDoc(userRef, {
      uid: user.uid,
      email: (user.email || 'user@primeflick.local').trim().slice(0, 128),
      displayName: user.displayName ? user.displayName.trim().slice(0, 128) : null,
      photoURL: sanitizeSafeUrl(user.photoURL),
      staffRole: ownerFlag ? 'owner' : 'member',
      customRoleId: null,
      disabled: false,
      freeFireProfile: updatedFreeFireProfile,
      createdAt: serverTimestamp(),
      lastLoginAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
  }

  // Replace incorrect avatar/banner on guild_members/{uid} & guild_member_requests if authorized
  const canUpdateRoster =
    ownerFlag ||
    (userData &&
      userData.disabled === false &&
      (userData.staffRole === 'admin' || userData.staffRole === 'moderator'));

  if (memberDocId && memberDocData && canUpdateRoster) {
    try {
      await safeUpdateDoc(doc(db, 'guild_members', memberDocId), {
        avatarUrl: storedAvatarUrl,
        bannerUrl: storedBannerUrl,
        ign: cleanIgn,
        level: cleanLevel,
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      });
    } catch (memberErr) {
      console.warn('Roster avatar update notice:', memberErr);
    }
  }

  if (ownerFlag && !myReqSnap.empty) {
    for (const reqDoc of myReqSnap.docs) {
      try {
        await safeUpdateDoc(doc(db, 'guild_member_requests', reqDoc.id), {
          avatarUrl: storedAvatarUrl,
          bannerUrl: storedBannerUrl,
          updatedAt: serverTimestamp(),
          updatedByUid: user.uid,
        });
      } catch (reqErr) {
        console.warn('Request avatar update notice:', reqErr);
      }
    }
  }

  if (ownerFlag) {
    await logStaffActivity(
      'Reprocessed Saved Free Fire Profile',
      `Updated verified square avatar and wide banner for ${cleanIgn} (${cleanUid}) from stored screenshot.`,
      `users/${user.uid}`,
      'success'
    );
  }

  return {
    uid: cleanUid,
    ign: cleanIgn,
    avatarUrl: storedAvatarUrl,
    bannerUrl: storedBannerUrl,
    modelUsed: updatedFreeFireProfile.modelUsed || 'groq-vision#v3',
  };
}

// --- Player AI Registration (Always Enters Pending Verification Queue — Never Auto-Verifies) ---

export async function registerVerifiedPlayer(params: {
  analysis: ProfileAnalysisResult;
  croppedAvatarDataUrl: string | null;
  croppedBannerDataUrl?: string | null;
  screenshotDataUrl?: string | null;
}): Promise<{ outcome: 'registered' | 'queued'; uid: string; reason?: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Google Sign-In is required to submit guild verification.');
  }

  const executeRegistration = async (): Promise<{
    outcome: 'registered' | 'queued';
    uid: string;
    reason?: string;
  }> => {
    const { analysis, croppedAvatarDataUrl, croppedBannerDataUrl, screenshotDataUrl } = params;
    const token = await user.getIdToken();

    ensureBackendAvailable('Player verification');

    const valResp = await fetchWithTimeout(
      buildApiUrl('/api/player/validate-registration'),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ign: analysis.ign,
          uid: analysis.uid,
          level: analysis.level,
          hasAvatarBox: Boolean(analysis.avatarBox),
          hasAvatarCrop: Boolean(croppedAvatarDataUrl),
          hasBannerBox: Boolean(analysis.bannerBox),
          hasBannerCrop: Boolean(croppedBannerDataUrl),
          certain: analysis.certain,
          analysisProof: analysis.analysisProof,
          issuedAt: analysis.issuedAt,
        }),
      },
      7000,
      'Verification server timed out. Please check your connection and try again.'
    );

    const valData = await parseApiJsonResponse<{ valid?: boolean; error?: string }>(valResp);
    if (!valResp.ok || !valData.valid) {
      throw new Error(valData.error || 'Server verification of AI-extracted data failed.');
    }

    const cleanUid = analysis.uid ? sanitizeUid(analysis.uid) : '';
    const cleanIgn = analysis.ign ? analysis.ign.trim().slice(0, 64) : '';
    const cleanLevel = typeof analysis.level === 'number' ? Math.round(analysis.level) : null;
    const uidValid = isValidPlayerUid(cleanUid);

    if (uidValid) {
      const existingMember = await getDoc(doc(db, 'guild_members', cleanUid));
      if (existingMember.exists()) {
        throw new Error(
          `Player UID ${cleanUid} is already registered in PRIME FLICK. Duplicate UID records are not allowed.`
        );
      }
    }

    const existingAccountSnap = await getDocs(
      query(collection(db, 'guild_members'), where('userUid', '==', user.uid), limit(1))
    );
    if (!existingAccountSnap.empty) {
      const docData = existingAccountSnap.docs[0].data();
      throw new Error(
        `Your Google account is already registered with Player UID ${docData.uid || existingAccountSnap.docs[0].id}.`
      );
    }

    const myRequestsSnap = await getDocs(
      query(collection(db, 'guild_member_requests'), where('userUid', '==', user.uid), limit(15))
    );
    const activeReq = myRequestsSnap.docs
      .map((d) => d.data())
      .find((r) => {
        const st = normalizeApplicationStatus(r.status);
        return st === 'pending' || st === 'under_review';
      });
    if (activeReq) {
      throw new Error(
        `You already have an active application (${activeReq.ign || 'Pending'} · Status: ${String(activeReq.status).replace('_', ' ')}). Wait for review or cancel it before submitting again.`
      );
    }

    const [storedAvatarUrl, storedBannerUrl, storedScreenshotUrl] = await Promise.all([
      croppedAvatarDataUrl
        ? uploadImageAsset(croppedAvatarDataUrl, 'avatars', cleanUid || user.uid)
        : Promise.resolve(null),
      croppedBannerDataUrl
        ? uploadImageAsset(croppedBannerDataUrl, 'banners', cleanUid || user.uid)
        : Promise.resolve(null),
      screenshotDataUrl
        ? uploadImageAsset(screenshotDataUrl, 'verification-screenshots', cleanUid || user.uid)
        : Promise.resolve(null),
    ]);

    const reason =
      'Submitted profile screenshot for Guild Staff verification (awaiting manual approval).';
    const safeReqUid = uidValid ? cleanUid : `pending_${Date.now()}`;
    const requestId = `req_${safeReqUid}_${Date.now()}`;
    const nowEntry: ApplicationHistoryEntry = {
      status: 'pending',
      action: 'Submitted Application',
      actorEmail: user.email || 'member@primeflick.local',
      actorUid: user.uid,
      at: getPakistanTimeString(),
      note: reason,
    };

    await safeSetDoc(doc(db, 'guild_member_requests', requestId), {
      id: requestId,
      userUid: user.uid,
      userEmail: user.email || null,
      uid: cleanUid || 'UNABLE_TO_DETECT',
      ign: cleanIgn || 'Pending Verification',
      level: cleanLevel,
      totalGlory: 0,
      avatarUrl: storedAvatarUrl,
      avatarCropMeta: mapAvatarCropMeta(analysis.avatarCropMeta || analysis.avatarBox),
      bannerUrl: storedBannerUrl,
      screenshotUrl: storedScreenshotUrl,
      verificationMethod: 'ai_screenshot',
      reason,
      notes: null,
      targetRole: 'Member',
      status: 'pending',
      seen: false,
      history: [nowEntry],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });

    return { outcome: 'queued', uid: cleanUid || 'Pending Review', reason };
  };

  return await withTimeout(
    executeRegistration(),
    15000,
    'Registration timed out after 15 seconds while waiting on network/Firebase. Please check your connection and try again.'
  );
}

// --- Application Workflow Management (Seen, Under Review, Save, Accept, Reject, Cancel) ---

function buildHistoryArray(
  existingHistory: unknown,
  entry: ApplicationHistoryEntry
): ApplicationHistoryEntry[] {
  const prev = Array.isArray(existingHistory)
    ? (existingHistory as ApplicationHistoryEntry[]).map((item) => cleanUndefined(item))
    : [];
  const nextEntry: ApplicationHistoryEntry = {
    status: entry.status,
    action: entry.action,
    actorEmail: entry.actorEmail,
    actorUid: entry.actorUid,
    at: entry.at,
    ...(entry.note ? { note: entry.note } : {}),
  };
  return [...prev, nextEntry].slice(-25);
}

export async function markApplicationSeen(requestId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified staff authentication required.');
  }
  const reqRef = doc(db, 'guild_member_requests', requestId);
  const path = `guild_member_requests/${requestId}`;
  try {
    const snap = await getDoc(reqRef);
    if (!snap.exists()) throw new Error('Application record not found.');
    const d = snap.data();
    const currentStatus = normalizeApplicationStatus(d.status);
    const history = buildHistoryArray(d.history, {
      status: currentStatus,
      action: 'Marked as Seen',
      actorEmail: user.email || '',
      actorUid: user.uid,
      at: getPakistanTimeString(),
    });
    await safeUpdateDoc(reqRef, {
      seen: true,
      seenAt: serverTimestamp(),
      seenByUid: user.uid,
      history,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
    await logStaffActivity(
      'Marked Application Seen',
      `Marked ${d.ign || requestId} as seen.`,
      path,
      'success'
    );
  } catch (error) {
    if (error instanceof Error && error.message.includes('not found')) throw error;
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function saveApplicationChanges(input: {
  requestId: string;
  uid: string;
  ign: string;
  level: number | null;
  targetRole: GuildRole;
  notes?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  status?: 'pending' | 'under_review';
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified staff authentication required.');
  }
  const reqRef = doc(db, 'guild_member_requests', input.requestId);
  const path = `guild_member_requests/${input.requestId}`;

  const cleanUid = (input.uid || '').trim().slice(0, 32) || 'UNABLE_TO_DETECT';
  const cleanIgn = (input.ign || '').trim().slice(0, 64);
  if (!cleanIgn) {
    throw new Error('Player IGN cannot be empty when saving.');
  }
  if (input.level !== undefined && input.level !== null) {
    if (!Number.isFinite(input.level) || input.level < 1 || input.level > 200) {
      throw new Error('Player Level must be a valid number between 1 and 200.');
    }
  }
  const cleanLevel =
    typeof input.level === 'number' && Number.isFinite(input.level)
      ? Math.round(input.level)
      : null;
  const cleanNotes = input.notes ? input.notes.trim().slice(0, 500) : null;
  const cleanRole = normalizeRole(input.targetRole);

  try {
    const snap = await getDoc(reqRef);
    if (!snap.exists()) throw new Error('Application record not found.');
    const d = snap.data();
    const prevStatus = normalizeApplicationStatus(d.status);
    if (prevStatus !== 'pending' && prevStatus !== 'under_review' && !isUserOwner(user)) {
      throw new Error('Closed applications cannot be edited by non-owners.');
    }
    const nextStatus =
      input.status && (input.status === 'pending' || input.status === 'under_review')
        ? input.status
        : prevStatus === 'pending' || prevStatus === 'under_review'
          ? prevStatus
          : 'under_review';

    const history = buildHistoryArray(d.history, {
      status: nextStatus,
      action: nextStatus !== prevStatus ? `Status -> ${nextStatus}` : 'Saved Application Changes',
      actorEmail: user.email || '',
      actorUid: user.uid,
      at: getPakistanTimeString(),
      ...(cleanNotes ? { note: cleanNotes } : {}),
    });

    const updatePayload: Record<string, unknown> = {
      uid: cleanUid,
      ign: cleanIgn,
      level: cleanLevel,
      targetRole: cleanRole,
      notes: cleanNotes,
      status: nextStatus,
      seen: true,
      seenAt: d.seenAt ?? serverTimestamp(),
      seenByUid: d.seenByUid || user.uid,
      history,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    };

    if (input.avatarUrl !== undefined) {
      updatePayload.avatarUrl = sanitizeSafeUrl(input.avatarUrl);
    }
    if (input.bannerUrl !== undefined) {
      updatePayload.bannerUrl = sanitizeSafeUrl(input.bannerUrl);
    }

    await safeUpdateDoc(reqRef, updatePayload);

    await logStaffActivity(
      'Saved Application Changes',
      `Updated ${cleanIgn} (UID: ${cleanUid}, Status: ${nextStatus}).`,
      path,
      'success'
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('cannot be') ||
        error.message.includes('not found') ||
        error.message.includes('must be'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function approveGuildMemberRequest(
  requestId: string,
  overrides?: {
    uid?: string;
    ign?: string;
    level?: number | null;
    role?: GuildRole;
    notes?: string | null;
    avatarUrl?: string | null;
    bannerUrl?: string | null;
  }
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified staff or owner authentication required.');
  }

  const reqRef = doc(db, 'guild_member_requests', requestId);
  const path = `guild_member_requests/${requestId}`;

  try {
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) {
      throw new Error('Request not found.');
    }
    const d = reqSnap.data() as GuildMemberRequest;
    const prevStatus = normalizeApplicationStatus(d.status);
    if (prevStatus === 'approved') {
      throw new Error('This application has already been accepted.');
    }

    const finalUid = sanitizeUid(overrides?.uid || d.uid || '');
    if (!isValidPlayerUid(finalUid)) {
      throw new Error('Valid Player UID (5–32 chars) is required before accepting.');
    }

    const existingMember = await getDoc(doc(db, 'guild_members', finalUid));
    if (existingMember.exists()) {
      throw new Error(
        `Player UID ${finalUid} already exists in the Players roster. Duplicate UIDs cannot be created.`
      );
    }

    const finalIgn = (overrides?.ign || d.ign || '').trim().slice(0, 64);
    if (
      !finalIgn ||
      finalIgn.toLowerCase() === 'unable to detect' ||
      finalIgn.toLowerCase() === 'pending verification'
    ) {
      throw new Error('Verified Player IGN is required before accepting.');
    }
    const rawLevel =
      overrides?.level !== undefined ? overrides.level : d.level !== undefined ? d.level : null;
    if (rawLevel !== null && (!Number.isFinite(rawLevel) || rawLevel < 1 || rawLevel > 200)) {
      throw new Error('Player Level must be a valid number between 1 and 200.');
    }
    const finalLevel = typeof rawLevel === 'number' ? Math.round(rawLevel) : null;
    const finalRole = overrides?.role ? normalizeRole(overrides.role) : d.targetRole || 'Member';
    const finalAvatarUrl =
      overrides?.avatarUrl !== undefined
        ? sanitizeSafeUrl(overrides.avatarUrl)
        : sanitizeSafeUrl(d.avatarUrl ?? null);
    const finalBannerUrl =
      overrides?.bannerUrl !== undefined
        ? sanitizeSafeUrl(overrides.bannerUrl)
        : sanitizeSafeUrl(d.bannerUrl ?? null);
    const finalScreenshotUrl = sanitizeSafeUrl(d.screenshotUrl ?? null);
    const finalNotes =
      overrides?.notes !== undefined
        ? overrides.notes
          ? overrides.notes.trim().slice(0, 500)
          : null
        : d.notes || null;

    const history = buildHistoryArray(d.history, {
      status: 'approved',
      action: 'Accepted Application',
      actorEmail: user.email || '',
      actorUid: user.uid,
      at: getPakistanTimeString(),
      note: finalNotes || `Added as ${finalRole}`,
    });

    const memberRef = doc(db, 'guild_members', finalUid);
    const batch = writeBatch(db);

    cleanBatchSet(batch, memberRef, {
      uid: finalUid,
      userUid: d.userUid || null,
      ign: finalIgn,
      level: finalLevel,
      totalGlory: typeof d.totalGlory === 'number' && Number.isFinite(d.totalGlory) ? d.totalGlory : 0,
      role: finalRole,
      avatarUrl: finalAvatarUrl,
      bannerUrl: finalBannerUrl,
      screenshotUrl: finalScreenshotUrl,
      characterName: null,
      status: 'active',
      verified: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });

    cleanBatchUpdate(batch, reqRef, {
      status: 'approved',
      uid: finalUid,
      ign: finalIgn,
      level: finalLevel,
      avatarUrl: finalAvatarUrl,
      bannerUrl: finalBannerUrl,
      targetRole: finalRole,
      notes: finalNotes,
      seen: true,
      seenAt: d.seenAt ?? serverTimestamp(),
      seenByUid: d.seenByUid || user.uid,
      decidedAt: serverTimestamp(),
      decidedByUid: user.uid,
      history,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
    await batch.commit();
    await logStaffActivity(
      'Accepted Application',
      `Accepted ${finalIgn} (UID: ${finalUid}, Role: ${finalRole}).`,
      `guild_members/${finalUid}`,
      'success'
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already') ||
        error.message.includes('Valid Player') ||
        error.message.includes('Verified Player') ||
        error.message.includes('must be') ||
        error.message.includes('not found'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function rejectGuildMemberRequest(
  requestId: string,
  notes?: string | null
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified staff or owner authentication required.');
  }
  const reqRef = doc(db, 'guild_member_requests', requestId);
  const path = `guild_member_requests/${requestId}`;
  try {
    const snap = await getDoc(reqRef);
    if (!snap.exists()) throw new Error('Application record not found.');
    const d = snap.data();
    const prevStatus = normalizeApplicationStatus(d.status);
    if (prevStatus === 'approved') {
      throw new Error(
        'This application was already accepted onto the guild roster and cannot be rejected.'
      );
    }
    if (prevStatus === 'rejected') {
      throw new Error('This application has already been rejected.');
    }
    const cleanNotes =
      notes !== undefined ? (notes ? notes.trim().slice(0, 500) : null) : d.notes || null;
    const history = buildHistoryArray(d.history, {
      status: 'rejected',
      action: 'Rejected Application',
      actorEmail: user.email || '',
      actorUid: user.uid,
      at: getPakistanTimeString(),
      ...(cleanNotes ? { note: cleanNotes } : {}),
    });

    await safeUpdateDoc(reqRef, {
      status: 'rejected',
      notes: cleanNotes,
      seen: true,
      seenAt: d.seenAt ?? serverTimestamp(),
      seenByUid: d.seenByUid || user.uid,
      decidedAt: serverTimestamp(),
      decidedByUid: user.uid,
      history,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
    await logStaffActivity(
      'Rejected Application',
      `Rejected application ${d.ign || requestId}.`,
      path,
      'success'
    );
  } catch (error) {
    if (
      error instanceof Error &&
      !(error as { code?: string }).code &&
      (error.message.includes('not found') ||
        error.message.includes('already') ||
        error.message.includes('cannot'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelGuildMemberRequest(
  requestId: string,
  notes?: string | null
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified authentication required to cancel an application.');
  }
  const reqRef = doc(db, 'guild_member_requests', requestId);
  const path = `guild_member_requests/${requestId}`;
  try {
    const snap = await getDoc(reqRef);
    if (!snap.exists()) throw new Error('Application record not found.');
    const d = snap.data();
    const prevStatus = normalizeApplicationStatus(d.status);
    if (prevStatus === 'approved') {
      throw new Error(
        'Accepted applications cannot be cancelled. Remove the player from Player Management if needed.'
      );
    }
    if (prevStatus === 'cancelled') {
      throw new Error('This application has already been cancelled.');
    }
    if (prevStatus === 'rejected' && !isUserOwner(user)) {
      throw new Error('Rejected applications cannot be cancelled.');
    }

    const isSelf = d.userUid === user.uid;
    const cleanNotes = notes ? notes.trim().slice(0, 500) : d.notes || null;

    const history = buildHistoryArray(d.history, {
      status: 'cancelled',
      action: isSelf && !isUserOwner(user) ? 'Applicant Cancelled' : 'Cancelled Application',
      actorEmail: user.email || '',
      actorUid: user.uid,
      at: getPakistanTimeString(),
      ...(cleanNotes ? { note: cleanNotes } : {}),
    });

    const payload: Record<string, unknown> = {
      status: 'cancelled',
      decidedAt: serverTimestamp(),
      decidedByUid: user.uid,
      history,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    };

    if (!isSelf) {
      payload.notes = cleanNotes;
      payload.seen = true;
      payload.seenAt = d.seenAt ?? serverTimestamp();
      payload.seenByUid = d.seenByUid || user.uid;
    }

    await safeUpdateDoc(reqRef, payload);

    if (!isSelf) {
      await logStaffActivity(
        'Cancelled Application',
        `Cancelled application ${d.ign || requestId}.`,
        path,
        'success'
      );
    }
  } catch (error) {
    if (
      error instanceof Error &&
      !(error as { code?: string }).code &&
      (error.message.includes('not found') ||
        error.message.includes('already') ||
        error.message.includes('cannot'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- RBAC Roles & User Management (Owner / Admin Permissions Enforced in Rules) ---

export async function saveRbacRoleOwner(input: {
  id: string;
  name: string;
  description: string;
  baseRole: 'owner' | 'admin' | 'moderator' | 'staff';
  isSystem: boolean;
  priority: number;
  permissions: RolePermissionSet;
}): Promise<void> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    throw new Error('Only the Guild Owner can create or edit RBAC roles.');
  }
  const cleanId = input.id
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_')
    .slice(0, 64);
  if (!cleanId) {
    throw new Error('Valid Role ID is required.');
  }
  const roleRef = doc(db, 'rbac_roles', cleanId);
  const path = `rbac_roles/${cleanId}`;
  try {
    const existing = await getDoc(roleRef);
    const enforcedPerms: RolePermissionSet =
      cleanId === 'owner'
        ? { ...BUILT_IN_ROLE_DEFAULTS.owner.permissions }
        : {
            ...input.permissions,
            manageRoles: false,
            useOwnerAi: false,
          };

    const payload: Record<string, unknown> = {
      id: cleanId,
      name: input.name.trim().slice(0, 64) || cleanId,
      description: input.description.trim().slice(0, 300),
      baseRole: cleanId === 'owner' ? 'owner' : input.baseRole,
      isSystem: existing.exists() ? Boolean(existing.data()?.isSystem) : input.isSystem,
      priority: Math.max(1, Math.min(100, Math.round(input.priority))),
      permissions: enforcedPerms,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    };

    if (existing.exists()) {
      await safeUpdateDoc(roleRef, payload);
    } else {
      await safeSetDoc(roleRef, {
        ...payload,
        createdAt: serverTimestamp(),
      });
    }

    await logStaffActivity(
      existing.exists() ? 'Updated RBAC Role' : 'Created RBAC Role',
      `Saved role "${payload.name}" (${cleanId}).`,
      path,
      'success'
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteRbacRoleOwner(roleId: string): Promise<void> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    throw new Error('Only the Guild Owner can delete RBAC roles.');
  }
  if (['owner', 'admin', 'moderator', 'staff'].includes(roleId)) {
    throw new Error('Built-in system roles (Owner, Admin, Moderator, Staff) cannot be deleted.');
  }
  const path = `rbac_roles/${roleId}`;
  try {
    await deleteDoc(doc(db, 'rbac_roles', roleId));
    await logStaffActivity('Deleted RBAC Role', `Deleted custom role "${roleId}".`, path, 'success');
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function updateUserRoleAndStatus(input: {
  targetUid: string;
  staffRole: StaffRole;
  customRoleId: string | null;
  disabled: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified authentication required.');
  }
  const ownerFlag = isUserOwner(user);
  if (input.staffRole === 'owner') {
    throw new Error('Owner privileges cannot be granted through user assignment.');
  }
  if (!ownerFlag && input.staffRole === 'admin') {
    throw new Error('Only the Guild Owner can promote or modify Admin accounts.');
  }

  const userRef = doc(db, 'users', input.targetUid);
  const path = `users/${input.targetUid}`;
  try {
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      throw new Error('User profile not found.');
    }
    const existing = snap.data();
    if (existing.staffRole === 'owner' || existing.email?.toLowerCase() === OWNER_EMAIL) {
      throw new Error('The primary Owner account cannot be modified or disabled.');
    }
    if (!ownerFlag && existing.customRoleId) {
      throw new Error('Only the Guild Owner can modify accounts assigned a custom RBAC role.');
    }

    const payload: Record<string, unknown> = {
      staffRole: input.staffRole,
      disabled: input.disabled,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    };
    if (ownerFlag) {
      payload.customRoleId = input.customRoleId || null;
    }

    await safeUpdateDoc(userRef, payload);
    await logStaffActivity(
      'Updated User Access',
      `Set ${existing.email} -> role: ${input.staffRole}${input.customRoleId ? ` (${input.customRoleId})` : ''}, disabled: ${input.disabled}.`,
      path,
      'success'
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('cannot') ||
        error.message.includes('Only the Guild Owner') ||
        error.message.includes('not found'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// --- Owner Website Visual Editor Operations ---

export async function loadSiteDraftOwner(): Promise<SiteDraftRecord> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Authorized website editor authentication required.');
  }
  const snap = await getDoc(doc(db, 'site_config_draft', PRIME_FLICK_GUILD_ID));
  if (!snap.exists()) {
    const pubSnap = await getDoc(doc(db, 'site_config', PRIME_FLICK_GUILD_ID));
    const base = pubSnap.exists()
      ? mergeSiteConfig(pubSnap.data() as Partial<SiteConfig>)
      : mergeSiteConfig(DEFAULT_SITE_CONFIG);
    return { draft: base, history: [] };
  }
  const data = snap.data() as Partial<SiteDraftRecord>;
  return {
    draft: mergeSiteConfig(data.draft),
    history: Array.isArray(data.history)
      ? data.history.map((h) => ({ ...h, config: mergeSiteConfig(h.config) }))
      : [],
  };
}

export async function saveSiteDraftOwner(
  draft: SiteConfig,
  history: SiteVersionSnapshot[]
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Authorized website editor authentication required.');
  }
  const path = `site_config_draft/${PRIME_FLICK_GUILD_ID}`;
  try {
    await safeSetDoc(doc(db, 'site_config_draft', PRIME_FLICK_GUILD_ID), {
      draft,
      history: history.slice(0, 12),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
    await logStaffActivity('Saved Website Draft', `Draft v${draft.version} saved.`, path);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function publishSiteConfigOwner(
  config: SiteConfig,
  previousHistory: SiteVersionSnapshot[]
): Promise<SiteVersionSnapshot[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Authorized website publisher authentication required.');
  }

  const nextVersion = (config.version || 1) + 1;
  const publishedConfig: SiteConfig = {
    ...config,
    id: PRIME_FLICK_GUILD_ID,
    version: nextVersion,
  };

  const snapshotEntry: SiteVersionSnapshot = {
    version: config.version || 1,
    savedAt: getPakistanTimeString(),
    savedBy: user.email || OWNER_EMAIL,
    config,
  };

  const nextHistory = [snapshotEntry, ...previousHistory].slice(0, 12);

  const batch = writeBatch(db);
  cleanBatchSet(batch, doc(db, 'site_config', PRIME_FLICK_GUILD_ID), {
    ...publishedConfig,
    updatedAt: serverTimestamp(),
    updatedByUid: user.uid,
  });
  cleanBatchSet(batch, doc(db, 'site_config_draft', PRIME_FLICK_GUILD_ID), {
    draft: publishedConfig,
    history: nextHistory,
    updatedAt: serverTimestamp(),
    updatedByUid: user.uid,
  });

  try {
    await withTimeout(
      batch.commit(),
      10000,
      'Publishing timed out. Please verify network connection.'
    );
    await logStaffActivity('Published Website', `Published website version v${nextVersion}.`);
    return nextHistory;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `site_config/${PRIME_FLICK_GUILD_ID}`);
  }
}

// --- Guild Info & Settings ---

export async function saveGuildSettingsOwner(input: {
  guildId?: string;
  guildLevel: number | null;
  guildGlory?: number | null;
  maxMembers?: number | null;
  updateLeaderboardTimestamp?: boolean;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Authorized authentication required to update guild settings.');
  }

  const cleanGuildId = sanitizeUid(input.guildId || PRIME_FLICK_GUILD_ID);
  if (!isValidPlayerUid(cleanGuildId)) {
    throw new Error('Guild ID must be 5–32 valid alphanumeric/dash characters.');
  }

  const ref = doc(db, 'guild_settings', PRIME_FLICK_GUILD_ID);
  const path = `guild_settings/${PRIME_FLICK_GUILD_ID}`;

  try {
    const existing = await getDoc(ref);
    const timeStr = getPakistanTimeString();

    const payload: Record<string, unknown> = {
      guildId: cleanGuildId,
      guildName: 'PRIME FLICK',
      game: 'Free Fire MAX',
      region: 'Pakistan',
      guildLevel: input.guildLevel,
      guildGlory: input.guildGlory ?? null,
      maxMembers: input.maxMembers ?? 50,
      whatsappUrl: PRIME_FLICK_WHATSAPP_URL,
      discordStatus: 'coming_soon',
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    };

    if (input.updateLeaderboardTimestamp) {
      payload.leaderboardLastUpdated = timeStr;
    }

    if (existing.exists()) {
      await safeUpdateDoc(ref, payload);
    } else {
      await safeSetDoc(ref, payload);
    }
    await logStaffActivity(
      'Updated Guild Info',
      `ID: ${cleanGuildId}, Level: ${input.guildLevel ?? 'Unset'}, Glory: ${input.guildGlory ?? 'Unset'}`,
      path
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Player & Leaderboard CRUD ---

export async function upsertGuildMemberOwner(input: {
  uid: string;
  ign: string;
  level: number | null;
  totalGlory: number | null;
  role: GuildRole;
  status?: 'active' | 'departed';
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  userUid?: string | null;
  characterName?: string | null;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Authorized staff authentication required.');
  }
  const uid = sanitizeUid(input.uid);
  if (!isValidPlayerUid(uid)) {
    throw new Error('Invalid UID format (must be 5–32 valid characters).');
  }
  const ign = input.ign.trim().slice(0, 64);
  if (!ign) {
    throw new Error('Player IGN is required.');
  }

  const memberRef = doc(db, 'guild_members', uid);
  const path = `guild_members/${uid}`;

  try {
    const existing = await getDoc(memberRef);
    const existingData = existing.exists() ? existing.data() : null;
    const data = {
      uid,
      userUid:
        input.userUid !== undefined
          ? input.userUid
          : typeof existingData?.userUid === 'string'
            ? existingData.userUid
            : null,
      ign,
      level: input.level,
      totalGlory: input.totalGlory ?? 0,
      role: normalizeRole(input.role),
      avatarUrl:
        input.avatarUrl !== undefined
          ? sanitizeSafeUrl(input.avatarUrl)
          : sanitizeSafeUrl(existingData?.avatarUrl ?? null),
      bannerUrl:
        input.bannerUrl !== undefined
          ? sanitizeSafeUrl(input.bannerUrl)
          : sanitizeSafeUrl(existingData?.bannerUrl ?? null),
      screenshotUrl: sanitizeSafeUrl(existingData?.screenshotUrl ?? null),
      characterName:
        input.characterName !== undefined
          ? input.characterName
          : typeof existingData?.characterName === 'string'
            ? existingData.characterName
            : null,
      status: input.status === 'departed' ? ('departed' as const) : ('active' as const),
      verified: true,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    };

    if (existing.exists()) {
      await safeUpdateDoc(memberRef, data);
    } else {
      await safeSetDoc(memberRef, {
        ...data,
        createdAt: serverTimestamp(),
      });
    }
    await logStaffActivity('Saved Player Record', `Updated ${data.ign} (UID: ${uid}).`, path);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteGuildMemberOwner(uid: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Authorized staff authentication required.');
  }
  const cleanUid = sanitizeUid(uid);
  try {
    await deleteDoc(doc(db, 'guild_members', cleanUid));
    await logStaffActivity('Deleted Player Record', `Deleted UID: ${cleanUid}.`, `guild_members/${cleanUid}`);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `guild_members/${cleanUid}`);
  }
}

export async function saveLeaderboardChangesOwner(params: {
  updates: Array<{ uid: string; totalGlory: number }>;
  additions: Array<{ uid: string; ign: string; level: number | null; totalGlory: number; role?: GuildRole }>;
  removals: string[];
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Authorized leaderboard editor authentication required.');
  }

  const batch = writeBatch(db);
  const timeStr = getPakistanTimeString();

  for (const u of params.updates) {
    const cleanUid = sanitizeUid(u.uid);
    cleanBatchUpdate(batch, doc(db, 'guild_members', cleanUid), {
      totalGlory: u.totalGlory,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
  }

  for (const add of params.additions) {
    const cleanUid = sanitizeUid(add.uid);
    if (!isValidPlayerUid(cleanUid)) {
      throw new Error(`Invalid Player UID: ${add.uid}`);
    }
    const existing = await getDoc(doc(db, 'guild_members', cleanUid));
    if (existing.exists()) {
      throw new Error(`Duplicate UID ${cleanUid} already exists in guild roster.`);
    }
    cleanBatchSet(batch, doc(db, 'guild_members', cleanUid), {
      uid: cleanUid,
      ign: add.ign.trim().slice(0, 64),
      level: add.level,
      totalGlory: add.totalGlory,
      role: normalizeRole(add.role || 'Member'),
      avatarUrl: null,
      characterName: null,
      status: 'active',
      verified: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
  }

  for (const uid of params.removals) {
    batch.delete(doc(db, 'guild_members', sanitizeUid(uid)));
  }

  cleanBatchSet(
    batch,
    doc(db, 'guild_settings', PRIME_FLICK_GUILD_ID),
    {
      leaderboardLastUpdated: timeStr,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    },
    { merge: true }
  );

  await batch.commit();
  await logStaffActivity(
    'Saved Leaderboard Edits',
    `Updated ${params.updates.length}, added ${params.additions.length}, removed ${params.removals.length}.`
  );
}

export async function bulkUpdateGloryOwner(
  updates: Array<{ uid: string; totalGlory: number }>
): Promise<void> {
  await saveLeaderboardChangesOwner({ updates, additions: [], removals: [] });
}

// --- Groq AI Owner Control & Chat ---

function sanitizeOwnerChatThumbnail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (
    trimmed.length <= 250000 &&
    /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)
  ) {
    return trimmed;
  }
  return null;
}

export async function appendOwnerChatRecord(
  role: 'user' | 'assistant',
  content: string,
  imageUrl?: string | null
): Promise<void> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) return;
  const safeImage = sanitizeOwnerChatThumbnail(imageUrl);
  const clean = content.trim().slice(0, 9500) || (safeImage ? '[Uploaded photo]' : '');
  if (!clean) return;
  const suffix = role === 'user' ? 'u' : 'a';
  const msgId = `msg_${Date.now()}_${suffix}_${Math.random().toString(36).slice(2, 6)}`;
  const payload: Record<string, unknown> = {
    id: msgId,
    role,
    content: clean,
    createdAt: serverTimestamp(),
  };
  if (safeImage) {
    payload.imageUrl = safeImage;
  }
  await safeSetDoc(doc(db, 'owner_chat', msgId), payload);
}

export interface OwnerChatImageAttachment {
  imageBase64: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  previewThumbnailDataUrl?: string | null;
}

export async function sendOwnerAiCommand(
  promptText: string,
  historyContext?: string,
  imageAttachment?: OwnerChatImageAttachment | null
): Promise<OwnerAiCommandResponse> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    throw new Error('Only authorized guild owner (flickblaze7@gmail.com) can use Groq AI controls.');
  }

  const hasImage = Boolean(imageAttachment && imageAttachment.imageBase64.trim().length > 0);
  const clean = promptText.trim().slice(0, 2000);
  if (!clean && !hasImage) {
    throw new Error('Please enter a command or attach an image.');
  }

  try {
    await appendOwnerChatRecord(
      'user',
      clean || '[Uploaded photo for Groq Vision analysis]',
      imageAttachment?.previewThumbnailDataUrl ?? null
    );
  } catch (err) {
    console.warn('Could not persist user chat thumbnail, retrying text-only record:', err);
    await appendOwnerChatRecord('user', clean || '[Uploaded photo for Groq Vision analysis]');
  }

  ensureBackendAvailable('Owner AI assistant');

  const token = await user.getIdToken();
  const resp = await fetchWithTimeout(
    buildApiUrl('/api/ai/owner-command'),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        prompt: clean,
        historyContext,
        ...(hasImage && imageAttachment
          ? {
              imageBase64: imageAttachment.imageBase64,
              mimeType: imageAttachment.mimeType,
            }
          : {}),
      }),
    },
    hasImage ? 28000 : 18000,
    hasImage
      ? 'Groq Vision photo analysis timed out after 28 seconds. Please try a smaller photo or retry.'
      : 'Groq AI command timed out after 18 seconds. Please try again.'
  );

  const data = await parseApiJsonResponse<OwnerAiCommandResponse>(resp);
  if (!resp.ok || !data.success) {
    throw new Error(data.error || `Groq AI failed with status ${resp.status}.`);
  }

  if (data.mode !== 'confirm_required' && data.reply) {
    await appendOwnerChatRecord('assistant', data.reply);
  }

  return data;
}

export async function executeOwnerAiProposal(
  proposal: OwnerAiProposal
): Promise<OwnerAiExecuteResponse> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    throw new Error('Only authorized guild owner (flickblaze7@gmail.com) can confirm AI changes.');
  }

  ensureBackendAvailable('Owner AI action execution');

  const token = await user.getIdToken();
  const resp = await fetchWithTimeout(
    buildApiUrl('/api/ai/owner-execute'),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ proposal }),
    },
    15000,
    'Firebase save timed out after 15 seconds. Please verify your connection.'
  );

  const data = await parseApiJsonResponse<OwnerAiExecuteResponse>(resp);
  if (!resp.ok || !data.success) {
    throw new Error(data.error || `Action execution failed (${resp.status}).`);
  }

  const changesSummary = data.appliedChanges
    .map((d) => `• ${d.label}: "${d.before}" -> "${d.after}"`)
    .join('\n');
  await appendOwnerChatRecord(
    'assistant',
    `Saved to Firebase (${data.target}):\n${data.summary}\n${changesSummary}`
  );

  return data;
}

export async function sendOwnerChatMessage(
  content: string,
  contextSummary?: string
): Promise<void> {
  await sendOwnerAiCommand(content, contextSummary);
}

export async function testGroqConnection(): Promise<{
  success: boolean;
  textResponse?: string;
  chatModel?: string;
  chatModelStatus?: string;
  visionModel?: string;
  visionModelStatus?: string;
  modelsVerified?: string[];
  message?: string;
  error?: string;
}> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Authorized authentication required to test Groq API.');
  }

  ensureBackendAvailable('Groq API health check');

  const token = await user.getIdToken();
  const resp = await fetchWithTimeout(
    buildApiUrl('/api/ai/test-groq'),
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    },
    12000,
    'Groq API connection check timed out.'
  );

  const data = await parseApiJsonResponse<{
    success?: boolean;
    textResponse?: string;
    chatModel?: string;
    chatModelStatus?: string;
    visionModel?: string;
    visionModelStatus?: string;
    modelsVerified?: string[];
    message?: string;
    error?: string;
  }>(resp);
  if (!resp.ok) {
    throw new Error(data.error || `Groq test failed with status ${resp.status}`);
  }
  return {
    success: Boolean(data.success),
    textResponse: data.textResponse,
    chatModel: data.chatModel,
    chatModelStatus: data.chatModelStatus,
    visionModel: data.visionModel,
    visionModelStatus: data.visionModelStatus,
    modelsVerified: data.modelsVerified,
    message: data.message,
    error: data.error,
  };
}

export interface HealthProbeItem {
  id: string;
  label: string;
  status: 'healthy' | 'warning' | 'error';
  detail: string;
  checkedAt: string;
}

export async function runDashboardHealthChecksOwner(): Promise<HealthProbeItem[]> {
  const checkedAt = getPakistanTimeString();
  const user = auth.currentUser;
  const ownerFlag = isUserOwner(user);
  const results: HealthProbeItem[] = [];

  // 1. Firebase Connection
  results.push({
    id: 'firebase_app',
    label: 'Firebase Connection',
    status: app && firebaseConfig.projectId ? 'healthy' : 'error',
    detail: `Project: ${firebaseConfig.projectId} · DB: ${firebaseConfig.firestoreDatabaseId}`,
    checkedAt,
  });

  // 2. Authentication Status
  try {
    if (!user) throw new Error('Not signed in');
    const tokenRes = await withTimeout(
      user.getIdTokenResult(false),
      5000,
      'Auth token check timed out'
    );
    results.push({
      id: 'auth_status',
      label: 'Authentication Status',
      status: user.emailVerified ? 'healthy' : 'error',
      detail: `Verified session: ${user.email} (${ownerFlag ? 'Owner' : 'Staff'}) · Provider: ${tokenRes.signInProvider || 'google.com'}`,
      checkedAt,
    });
  } catch (err) {
    results.push({
      id: 'auth_status',
      label: 'Authentication Status',
      status: 'error',
      detail: err instanceof Error ? err.message : 'Authentication check failed',
      checkedAt,
    });
  }

  // 3. Firestore Read/Write Status
  try {
    const conn = await withTimeout(
      testFirestoreConnection(),
      6000,
      'Firestore read timed out'
    );
    if (!conn.ok) throw new Error(conn.error || 'Firestore offline');
    if (user && ownerFlag) {
      await withTimeout(
        safeSetDoc(
          doc(db, 'admins', user.uid),
          {
            uid: user.uid,
            email: user.email || OWNER_EMAIL,
            createdAt: serverTimestamp(),
          },
          { merge: true }
        ),
        6000,
        'Firestore write probe timed out'
      );
    }
    results.push({
      id: 'firestore_rw',
      label: 'Firestore Read / Write Status',
      status: 'healthy',
      detail: ownerFlag
        ? 'Server read & owner write probe succeeded'
        : 'Server read probe succeeded',
      checkedAt,
    });
  } catch (err) {
    results.push({
      id: 'firestore_rw',
      label: 'Firestore Read / Write Status',
      status: 'error',
      detail: err instanceof Error ? err.message : 'Firestore read/write failed',
      checkedAt,
    });
  }

  // 4. Firebase Storage Status (Strict honest live check — never fakes active status)
  if (user) {
    try {
      const bucketHealth = await checkStorageBucketAvailability(firebaseConfig.storageBucket, true);
      if (bucketHealth.status === 'connected') {
        results.push({
          id: 'firebase_storage',
          label: 'Firebase Storage Status',
          status: 'healthy',
          detail: `Connected — bucket ${firebaseConfig.storageBucket} verified`,
          checkedAt,
        });
      } else if (bucketHealth.status === 'not_activated') {
        results.push({
          id: 'firebase_storage',
          label: 'Firebase Storage Status',
          status: 'error',
          detail:
            bucketHealth.reason ||
            `Bucket ${firebaseConfig.storageBucket} is NOT ACTIVATED (HTTP 404). Enable Storage in Firebase Console -> Build -> Storage -> Get Started.`,
          checkedAt,
        });
      } else {
        results.push({
          id: 'firebase_storage',
          label: 'Firebase Storage Status',
          status: 'warning',
          detail:
            bucketHealth.reason ||
            `Bucket ${firebaseConfig.storageBucket} returned ${bucketHealth.status}`,
          checkedAt,
        });
      }
    } catch (err) {
      results.push({
        id: 'firebase_storage',
        label: 'Firebase Storage Status',
        status: 'error',
        detail: diagnoseFirebaseStorageError(err, firebaseConfig.storageBucket, null),
        checkedAt,
      });
    }
  }

  // 5, 6, 7. Groq API Connection, Text Model & Vision Model (Owner only)
  if (ownerFlag) {
    try {
      const groqRes = await testGroqConnection();
      results.push({
        id: 'groq_api',
        label: 'Groq API Connection',
        status: groqRes.success ? 'healthy' : 'error',
        detail: groqRes.message || 'Connected to api.groq.com',
        checkedAt,
      });
      results.push({
        id: 'groq_text_model',
        label: 'Text Model Status',
        status: groqRes.chatModelStatus === 'active' || groqRes.success ? 'healthy' : 'error',
        detail: `${groqRes.chatModel || 'openai/gpt-oss-120b'} — ${groqRes.chatModelStatus || 'verified'}`,
        checkedAt,
      });
      results.push({
        id: 'groq_vision_model',
        label: 'Vision Model Status',
        status:
          groqRes.visionModelStatus === 'active'
            ? 'healthy'
            : groqRes.visionModelStatus === 'unavailable_in_list'
              ? 'warning'
              : 'error',
        detail: `${groqRes.visionModel || 'Groq Vision'} — ${groqRes.visionModelStatus || 'checked'}`,
        checkedAt,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Groq probe failed';
      results.push({ id: 'groq_api', label: 'Groq API Connection', status: 'error', detail: msg, checkedAt });
      results.push({ id: 'groq_text_model', label: 'Text Model Status', status: 'error', detail: msg, checkedAt });
      results.push({ id: 'groq_vision_model', label: 'Vision Model Status', status: 'error', detail: msg, checkedAt });
    }
  }

  // 8. Website Publishing Status
  try {
    const pubSnap = await withTimeout(
      getDocFromServer(doc(db, 'site_config', PRIME_FLICK_GUILD_ID)),
      6000,
      'Published site config check timed out'
    );
    if (!pubSnap.exists()) {
      results.push({
        id: 'website_publish',
        label: 'Website Publishing Status',
        status: 'warning',
        detail: 'Using built-in defaults (no custom publish saved yet)',
        checkedAt,
      });
    } else {
      const d = pubSnap.data();
      results.push({
        id: 'website_publish',
        label: 'Website Publishing Status',
        status: d.maintenanceMode ? 'warning' : 'healthy',
        detail: `Published v${d.version ?? 1} · ${d.maintenanceMode ? 'Maintenance Mode Enabled' : 'Public Site Online'}`,
        checkedAt,
      });
    }
  } catch (err) {
    results.push({
      id: 'website_publish',
      label: 'Website Publishing Status',
      status: 'error',
      detail: err instanceof Error ? err.message : 'Failed to read published config',
      checkedAt,
    });
  }

  return results;
}
