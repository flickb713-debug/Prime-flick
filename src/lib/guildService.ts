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
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadString } from 'firebase/storage';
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
  DEFAULT_SITE_CONFIG,
  mergeSiteConfig,
  PRIME_FLICK_GUILD_ID,
  PRIME_FLICK_WHATSAPP_URL,
} from './defaultSiteConfig';
import type {
  ActivityLogEntry,
  GuildMember,
  GuildMemberRequest,
  GuildRole,
  GuildSettings,
  OwnerAiCommandResponse,
  OwnerAiExecuteResponse,
  OwnerAiProposal,
  OwnerChatMessage,
  ProfileAnalysisResult,
  SiteConfig,
  SiteDraftRecord,
  SiteVersionSnapshot,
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

export function sanitizeUid(raw: string): string {
  return raw.trim().slice(0, 32);
}

export function isValidPlayerUid(uid: string): boolean {
  return UID_REGEX.test(uid);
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

export function subscribeGuildMemberRequests(
  onData: (requests: GuildMemberRequest[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    onError(new Error('Owner authentication required before listing player requests.'));
    return () => {};
  }
  const path = 'guild_member_requests';
  const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(100));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: GuildMemberRequest[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          userUid: typeof d.userUid === 'string' ? d.userUid : '',
          userEmail: typeof d.userEmail === 'string' ? d.userEmail : null,
          uid: typeof d.uid === 'string' ? d.uid : '',
          ign: typeof d.ign === 'string' ? d.ign : '',
          level: typeof d.level === 'number' ? d.level : null,
          totalGlory: typeof d.totalGlory === 'number' ? d.totalGlory : null,
          avatarUrl: sanitizeSafeUrl(typeof d.avatarUrl === 'string' ? d.avatarUrl : null),
          reason: typeof d.reason === 'string' ? d.reason : null,
          status: d.status === 'approved' || d.status === 'rejected' ? d.status : 'pending',
          decidedAt: d.decidedAt,
          decidedByUid: typeof d.decidedByUid === 'string' ? d.decidedByUid : null,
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
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    onError(new Error('Owner authentication required before listing activity logs.'));
    return () => {};
  }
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

export async function logOwnerActivity(
  action: string,
  detail: string,
  target = 'panel',
  result: 'success' | 'error' | 'blocked' = 'success'
): Promise<void> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) return;
  const id = `log_${Date.now()}`;
  try {
    await setDoc(doc(db, 'activity_logs', id), {
      id,
      action: action.slice(0, 128),
      detail: detail.slice(0, 500),
      actorEmail: user.email || OWNER_EMAIL,
      actorUid: user.uid,
      target: target.slice(0, 128),
      result,
      createdAt: serverTimestamp(),
    });
  } catch {
    // non-fatal audit log write
  }
}

// --- Fast Timeout-Bounded Storage Upload Helper ---

export async function uploadImageAsset(
  dataUrl: string,
  folder: 'avatars' | 'site-assets',
  fileKey: string
): Promise<string | null> {
  const user = auth.currentUser;
  const safeFallback = sanitizeSafeUrl(dataUrl);
  if (!user) return safeFallback;

  try {
    const cleanName = fileKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const ref = storageRef(storage, `${folder}/${user.uid}/${cleanName}_${Date.now()}.jpg`);

    // Cap Storage attempt at 2.5s so blocked/unconfigured Storage buckets never freeze registration
    const url = await withTimeout(
      (async () => {
        await uploadString(ref, dataUrl, 'data_url');
        return await getDownloadURL(ref);
      })(),
      2500,
      'Firebase Storage upload timed out'
    );
    return sanitizeSafeUrl(url) || safeFallback;
  } catch {
    return safeFallback;
  }
}

// --- Player AI Registration (10s Max Timeout, Duplicate Prevention, No Fake Success) ---

export async function registerVerifiedPlayer(params: {
  analysis: ProfileAnalysisResult;
  croppedAvatarDataUrl: string | null;
}): Promise<{ outcome: 'registered' | 'queued'; uid: string; reason?: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Verified Google Sign-In is required to register as a guild member.');
  }

  const executeRegistration = async (): Promise<{
    outcome: 'registered' | 'queued';
    uid: string;
    reason?: string;
  }> => {
    const { analysis, croppedAvatarDataUrl } = params;
    const token = await user.getIdToken();

    // 1. Server-side integrity check on AI extraction proof
    const valResp = await fetchWithTimeout(
      '/api/player/validate-registration',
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
          certain: analysis.certain,
          analysisProof: analysis.analysisProof,
          issuedAt: analysis.issuedAt,
        }),
      },
      7000,
      'Verification server timed out. Please check your connection and try again.'
    );

    const valData = (await valResp.json()) as { valid?: boolean; error?: string };
    if (!valResp.ok || !valData.valid) {
      throw new Error(valData.error || 'Server verification of AI-extracted data failed.');
    }

    const cleanUid = analysis.uid ? sanitizeUid(analysis.uid) : '';
    const cleanIgn = analysis.ign ? analysis.ign.trim().slice(0, 64) : '';
    const cleanLevel = typeof analysis.level === 'number' ? Math.round(analysis.level) : null;
    const uidValid = isValidPlayerUid(cleanUid);

    // 2. Prevent duplicate UID and duplicate registration by same Google account
    if (uidValid) {
      const existingMember = await getDoc(doc(db, 'guild_members', cleanUid));
      if (existingMember.exists()) {
        throw new Error(
          `Player UID ${cleanUid} is already registered in PRIME FLICK. Duplicate UID records are not allowed.`
        );
      }
    }

    const existingAccountQuery = query(
      collection(db, 'guild_members'),
      where('userUid', '==', user.uid),
      limit(1)
    );
    const existingAccountSnap = await getDocs(existingAccountQuery);
    if (!existingAccountSnap.empty) {
      const docData = existingAccountSnap.docs[0].data();
      throw new Error(
        `Your Google account is already registered with Player UID ${docData.uid || existingAccountSnap.docs[0].id}.`
      );
    }

    // 3. Upload extracted avatar (bounded 2.5s timeout -> fast inline compressed JPEG fallback)
    const storedAvatarUrl = croppedAvatarDataUrl
      ? await uploadImageAsset(croppedAvatarDataUrl, 'avatars', cleanUid || user.uid)
      : null;

    // 4. Route uncertain extractions to Owner review queue
    const missingFields = !cleanIgn || !uidValid || cleanLevel === null;
    if (!analysis.certain || missingFields) {
      const reason = 'Partial or uncertain AI extraction. Sent to Owner review.';
      const safeReqUid = uidValid ? cleanUid : `pending_${Date.now()}`;
      const requestId = `req_${safeReqUid}_${Date.now()}`;

      await setDoc(doc(db, 'guild_member_requests', requestId), {
        id: requestId,
        userUid: user.uid,
        userEmail: user.email || null,
        uid: cleanUid || 'UNABLE_TO_DETECT',
        ign: cleanIgn || 'Unable to detect',
        level: cleanLevel,
        totalGlory: 0,
        avatarUrl: storedAvatarUrl,
        reason,
        status: 'pending',
        createdAt: serverTimestamp(),
      });

      return { outcome: 'queued', uid: cleanUid || 'UNABLE_TO_DETECT', reason };
    }

    // 5. Confident unique extraction -> Save directly to guild_members (enforced by Firestore Rules)
    const memberPath = `guild_members/${cleanUid}`;
    try {
      await setDoc(doc(db, 'guild_members', cleanUid), {
        uid: cleanUid,
        userUid: user.uid,
        ign: cleanIgn,
        level: cleanLevel,
        totalGlory: 0,
        role: 'Member',
        avatarUrl: storedAvatarUrl,
        characterName: null,
        status: 'active',
        verified: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      });
      return { outcome: 'registered', uid: cleanUid };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, memberPath);
    }
  };

  return await withTimeout(
    executeRegistration(),
    10000,
    'Registration timed out after 10 seconds while waiting on network/Firebase. Please check your connection and try again.'
  );
}

// --- Owner Website Visual Editor Operations ---

export async function loadSiteDraftOwner(): Promise<SiteDraftRecord> {
  const user = auth.currentUser;
  if (!isUserOwner(user)) {
    throw new Error('Only guild owner can access website drafts.');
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
  if (!isUserOwner(user) || !user) {
    throw new Error('Only guild owner can save website drafts.');
  }
  const path = `site_config_draft/${PRIME_FLICK_GUILD_ID}`;
  try {
    await setDoc(doc(db, 'site_config_draft', PRIME_FLICK_GUILD_ID), {
      draft,
      history: history.slice(0, 12),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
    await logOwnerActivity('Saved Website Draft', `Draft v${draft.version} saved.`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function publishSiteConfigOwner(
  config: SiteConfig,
  previousHistory: SiteVersionSnapshot[]
): Promise<SiteVersionSnapshot[]> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    throw new Error('Only guild owner can publish website changes.');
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
  batch.set(doc(db, 'site_config', PRIME_FLICK_GUILD_ID), {
    ...publishedConfig,
    updatedAt: serverTimestamp(),
    updatedByUid: user.uid,
  });
  batch.set(doc(db, 'site_config_draft', PRIME_FLICK_GUILD_ID), {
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
    await logOwnerActivity('Published Website', `Published website version v${nextVersion}.`);
    return nextHistory;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `site_config/${PRIME_FLICK_GUILD_ID}`);
  }
}

// --- Guild Member Requests Approval & Rejection ---

export async function approveGuildMemberRequest(
  requestId: string,
  overrides?: { uid?: string; ign?: string; level?: number | null; role?: GuildRole }
): Promise<void> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    throw new Error('Only guild owner (flickblaze7@gmail.com) can approve member requests.');
  }

  const reqRef = doc(db, 'guild_member_requests', requestId);
  const path = `guild_member_requests/${requestId}`;

  try {
    const reqSnap = await getDoc(reqRef);
    if (!reqSnap.exists()) {
      throw new Error('Request not found.');
    }
    const d = reqSnap.data() as GuildMemberRequest;
    const finalUid = sanitizeUid(overrides?.uid || d.uid);
    if (!isValidPlayerUid(finalUid)) {
      throw new Error('Valid Player UID (5–32 chars) is required before approving.');
    }

    const existingMember = await getDoc(doc(db, 'guild_members', finalUid));
    if (existingMember.exists()) {
      throw new Error(
        `Player UID ${finalUid} already exists in the Players roster. Duplicate UIDs cannot be created.`
      );
    }

    const finalIgn = (overrides?.ign || d.ign).trim().slice(0, 64);
    if (!finalIgn || finalIgn.toLowerCase() === 'unable to detect') {
      throw new Error('Valid Player IGN is required before approving.');
    }
    const finalLevel = overrides?.level !== undefined ? overrides.level : d.level;
    const finalRole = overrides?.role ? normalizeRole(overrides.role) : 'Member';

    const memberRef = doc(db, 'guild_members', finalUid);
    const batch = writeBatch(db);

    batch.set(memberRef, {
      uid: finalUid,
      userUid: d.userUid || null,
      ign: finalIgn,
      level: finalLevel,
      totalGlory: d.totalGlory ?? 0,
      role: finalRole,
      avatarUrl: sanitizeSafeUrl(d.avatarUrl),
      characterName: null,
      status: 'active',
      verified: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });

    batch.update(reqRef, {
      status: 'approved',
      uid: finalUid,
      ign: finalIgn,
      level: finalLevel,
      decidedAt: serverTimestamp(),
      decidedByUid: user.uid,
    });
    await batch.commit();
    await logOwnerActivity(
      'Approved Player Request',
      `Approved ${finalIgn} (UID: ${finalUid}).`,
      `guild_members/${finalUid}`
    );
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('already exists') ||
        error.message.includes('Valid Player'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function rejectGuildMemberRequest(requestId: string): Promise<void> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    throw new Error('Only guild owner can reject member requests.');
  }
  const reqRef = doc(db, 'guild_member_requests', requestId);
  try {
    await updateDoc(reqRef, {
      status: 'rejected',
      decidedAt: serverTimestamp(),
      decidedByUid: user.uid,
    });
    await logOwnerActivity(
      'Rejected Player Request',
      `Marked request ${requestId} rejected.`,
      `guild_member_requests/${requestId}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `guild_member_requests/${requestId}`);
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
  if (!isUserOwner(user) || !user) {
    throw new Error('Only guild owner (flickblaze7@gmail.com) can update guild settings.');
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
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, payload);
    }
    await logOwnerActivity(
      'Updated Guild Info',
      `ID: ${cleanGuildId}, Level: ${input.guildLevel ?? 'Unset'}, Glory: ${input.guildGlory ?? 'Unset'}`
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// --- Player & Leaderboard Owner CRUD ---

export async function upsertGuildMemberOwner(input: {
  uid: string;
  ign: string;
  level: number | null;
  totalGlory: number | null;
  role: GuildRole;
  status?: 'active' | 'departed';
  avatarUrl?: string | null;
}): Promise<void> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    throw new Error('Only guild owner can manage guild members.');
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
    const data = {
      uid,
      ign,
      level: input.level,
      totalGlory: input.totalGlory ?? 0,
      role: normalizeRole(input.role),
      avatarUrl:
        input.avatarUrl !== undefined
          ? sanitizeSafeUrl(input.avatarUrl)
          : existing.exists()
            ? sanitizeSafeUrl(existing.data()?.avatarUrl ?? null)
            : null,
      status: input.status === 'departed' ? ('departed' as const) : ('active' as const),
      verified: true,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    };

    if (existing.exists()) {
      await updateDoc(memberRef, data);
    } else {
      await setDoc(memberRef, {
        ...data,
        createdAt: serverTimestamp(),
      });
    }
    await logOwnerActivity('Saved Player Record', `Updated ${data.ign} (UID: ${uid}).`);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteGuildMemberOwner(uid: string): Promise<void> {
  const user = auth.currentUser;
  if (!isUserOwner(user) || !user) {
    throw new Error('Only guild owner can delete members.');
  }
  const cleanUid = sanitizeUid(uid);
  try {
    await deleteDoc(doc(db, 'guild_members', cleanUid));
    await logOwnerActivity('Deleted Player Record', `Deleted UID: ${cleanUid}.`);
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
  if (!isUserOwner(user) || !user) {
    throw new Error('Only guild owner can edit leaderboard entries.');
  }

  const batch = writeBatch(db);
  const timeStr = getPakistanTimeString();

  for (const u of params.updates) {
    const cleanUid = sanitizeUid(u.uid);
    batch.update(doc(db, 'guild_members', cleanUid), {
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
    batch.set(doc(db, 'guild_members', cleanUid), {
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

  batch.set(
    doc(db, 'guild_settings', PRIME_FLICK_GUILD_ID),
    {
      leaderboardLastUpdated: timeStr,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    },
    { merge: true }
  );

  await batch.commit();
  await logOwnerActivity(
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
  await setDoc(doc(db, 'owner_chat', msgId), payload);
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

  const token = await user.getIdToken();
  const resp = await fetchWithTimeout(
    '/api/ai/owner-command',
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

  const data = (await resp.json()) as OwnerAiCommandResponse;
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

  const token = await user.getIdToken();
  const resp = await fetchWithTimeout(
    '/api/ai/owner-execute',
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

  const data = (await resp.json()) as OwnerAiExecuteResponse;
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
  if (!isUserOwner(user) || !user) {
    throw new Error('Only guild owner can test Groq API.');
  }

  const token = await user.getIdToken();
  const resp = await fetchWithTimeout(
    '/api/ai/test-groq',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
    },
    10000,
    'Groq API connection check timed out.'
  );

  const data = (await resp.json()) as {
    success?: boolean;
    textResponse?: string;
    chatModel?: string;
    chatModelStatus?: string;
    visionModel?: string;
    visionModelStatus?: string;
    modelsVerified?: string[];
    message?: string;
    error?: string;
  };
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
      status: isUserOwner(user) ? 'healthy' : 'error',
      detail: `Verified Google session: ${user.email} (Provider: ${tokenRes.signInProvider || 'google.com'})`,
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

  // 3. Firestore Read/Write Status (real server read + owner doc write probe)
  try {
    const conn = await withTimeout(
      testFirestoreConnection(),
      6000,
      'Firestore read timed out'
    );
    if (!conn.ok) throw new Error(conn.error || 'Firestore offline');
    if (user && isUserOwner(user)) {
      await withTimeout(
        setDoc(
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
      detail: 'Server read & owner write probe succeeded',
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

  // 4. Firebase Storage Status (real upload probe bounded at 3s)
  if (user) {
    try {
      const probeRef = storageRef(storage, `avatars/${user.uid}/health_probe.txt`);
      await withTimeout(
        uploadString(probeRef, `ok:${Date.now()}`, 'raw'),
        3000,
        'Storage bucket unreachable or CORS/rules blocked within 3s'
      );
      results.push({
        id: 'firebase_storage',
        label: 'Firebase Storage Status',
        status: 'healthy',
        detail: `Bucket ${firebaseConfig.storageBucket} upload verified`,
        checkedAt,
      });
    } catch (err) {
      results.push({
        id: 'firebase_storage',
        label: 'Firebase Storage Status',
        status: 'warning',
        detail: `${err instanceof Error ? err.message : 'Storage unavailable'} (Compressed inline avatar fallback active)`,
        checkedAt,
      });
    }
  }

  // 5, 6, 7. Groq API Connection, Text Model & Vision Model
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
      detail: `${groqRes.visionModel || 'qwen/qwen3.8-27b'} — ${groqRes.visionModelStatus || 'checked'}`,
      checkedAt,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Groq probe failed';
    results.push({ id: 'groq_api', label: 'Groq API Connection', status: 'error', detail: msg, checkedAt });
    results.push({ id: 'groq_text_model', label: 'Text Model Status', status: 'error', detail: msg, checkedAt });
    results.push({ id: 'groq_vision_model', label: 'Vision Model Status', status: 'error', detail: msg, checkedAt });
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
