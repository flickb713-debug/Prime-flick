import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytesResumable } from 'firebase/storage';
import { auth, db, firebaseConfig, handleFirestoreError, OperationType, storage } from './firebase';
import { checkStorageBucketAvailability, diagnoseFirebaseStorageError } from './storageUtils';
import { cleanBatchUpdate, safeSetDoc, safeUpdateDoc } from './firestoreUtils';
import { buildApiUrl, ensureBackendAvailable, parseApiJsonResponse } from './apiConfig';
import type {
  ChatGlobalSettings,
  ChatMentionTarget,
  ChatMessageReportReason,
  ChatMessageReportRecord,
  ChatModerationLogRecord,
  ChatNotificationRecord,
  ChatPresenceRecord,
  ChatUserSettingRecord,
  FeedbackCategory,
  GroupChatMessage,
  MediaAttachmentItem,
  ReportAiAnalysis,
  ReportCategory,
  ReportLifecycleStatus,
  ReportPriorityLevel,
  WebsiteFeedbackRecord,
  WebsiteReportRecord,
} from '../types/guild';

export const DEFAULT_CHAT_GLOBAL_SETTINGS: ChatGlobalSettings = {
  id: 'global',
  chatEnabled: true,
  attachmentsEnabled: true,
  blockedWords: [],
  editWindowMinutes: 15,
  allowModeratorsPin: true,
  allowModeratorsDelete: true,
  allowModeratorsMute: true,
  aiModerationEnabled: true,
  welcomeBanner: 'Welcome to PRIME FLICK Chat. Be respectful, coordinate matches, and report issues via Report Center.',
};

async function readFileHeaderHex(file: File, byteCount = 32): Promise<string> {
  const slice = file.slice(0, byteCount);
  const buf = await slice.arrayBuffer();
  const view = new Uint8Array(buf);
  return Array.from(view)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function validateFileOnBackend(params: {
  file: File;
  endpoint: '/api/reports/validate-attachment' | '/api/chat/validate-attachment';
  allowVideo?: boolean;
}): Promise<{ kind: 'image' | 'video'; normalizedMime: string; safeFileName: string; byteSize: number }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Please sign in with a verified Google account before uploading files.');
  }

  ensureBackendAvailable('Attachment security validation');
  const idToken = await user.getIdToken();
  const headerHex = await readFileHeaderHex(params.file, 32);

  const resp = await fetch(buildApiUrl(params.endpoint), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      fileName: params.file.name,
      mimeType: params.file.type,
      byteSize: params.file.size,
      headerHex,
      allowVideo: params.allowVideo !== false,
    }),
  });

  const data = await parseApiJsonResponse<{
    success?: boolean;
    error?: string;
    kind?: 'image' | 'video';
    normalizedMime?: string;
    safeFileName?: string;
    byteSize?: number;
  }>(resp);

  if (!resp.ok || !data.success || !data.kind || !data.normalizedMime || !data.safeFileName) {
    throw new Error(data.error || 'Attachment failed backend security validation.');
  }

  return {
    kind: data.kind,
    normalizedMime: data.normalizedMime,
    safeFileName: data.safeFileName,
    byteSize: data.byteSize ?? params.file.size,
  };
}

export async function uploadPrivateEvidenceFile(params: {
  file: File;
  folderId: string;
  allowVideo: boolean;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<MediaAttachmentItem> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with a verified Google account to upload evidence.');
  }
  if (!storage) {
    throw new Error('Firebase Storage is not initialized in this browser session.');
  }
  if (params.signal?.aborted) {
    throw new Error('Upload cancelled by user.');
  }

  const validated = await validateFileOnBackend({
    file: params.file,
    endpoint: '/api/reports/validate-attachment',
    allowVideo: params.allowVideo,
  });

  const bucketHealth = await checkStorageBucketAvailability(firebaseConfig.storageBucket, true);
  if (!bucketHealth.available && bucketHealth.status === 'not_activated') {
    throw new Error(
      bucketHealth.reason ||
        `Firebase Storage bucket "${firebaseConfig.storageBucket}" is not provisioned in Firebase Console (HTTP 404).`
    );
  }
  if (bucketHealth.status === 'permission_error') {
    throw new Error(
      bucketHealth.reason ||
        `Firebase Storage permission denied on bucket "${firebaseConfig.storageBucket}".`
    );
  }

  const objectPath = `report-evidence/${user.uid}/${params.folderId}/${Date.now()}_${validated.safeFileName}`;
  const fileRef = storageRef(storage, objectPath);

  const url = await new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, params.file, {
      contentType: validated.normalizedMime,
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
        // ignore cancel error
      }
      cleanup();
      reject(
        new Error(
          `Upload timed out after 45s on Firebase Storage bucket "${firebaseConfig.storageBucket}". Check your network connection and retry.`
        )
      );
    }, 45000);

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
        reject(new Error(diagnoseFirebaseStorageError(err, firebaseConfig.storageBucket, bucketHealth)));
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
          reject(
            new Error(diagnoseFirebaseStorageError(err, firebaseConfig.storageBucket, bucketHealth))
          );
        }
      }
    );
  });

  return {
    type: validated.kind,
    url,
    name: validated.safeFileName,
    sizeBytes: validated.byteSize,
    mimeType: validated.normalizedMime,
  };
}

export async function uploadChatMediaFile(params: {
  file: File;
  messageId: string;
  onProgress?: (pct: number) => void;
  signal?: AbortSignal;
}): Promise<{ type: 'image' | 'video'; url: string; name: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Sign in with a verified Google account to share media.');
  }
  if (!storage) {
    throw new Error('Firebase Storage is not initialized in this browser session.');
  }
  if (params.signal?.aborted) {
    throw new Error('Upload cancelled by user.');
  }

  const validated = await validateFileOnBackend({
    file: params.file,
    endpoint: '/api/chat/validate-attachment',
    allowVideo: true,
  });

  const bucketHealth = await checkStorageBucketAvailability(firebaseConfig.storageBucket, true);
  if (!bucketHealth.available && bucketHealth.status === 'not_activated') {
    throw new Error(
      bucketHealth.reason ||
        `Firebase Storage bucket "${firebaseConfig.storageBucket}" is not provisioned in Firebase Console (HTTP 404).`
    );
  }
  if (bucketHealth.status === 'permission_error') {
    throw new Error(
      bucketHealth.reason ||
        `Firebase Storage permission denied on bucket "${firebaseConfig.storageBucket}".`
    );
  }

  const objectPath = `chat-media/${user.uid}/${params.messageId}/${Date.now()}_${validated.safeFileName}`;
  const fileRef = storageRef(storage, objectPath);

  const url = await new Promise<string>((resolve, reject) => {
    const task = uploadBytesResumable(fileRef, params.file, {
      contentType: validated.normalizedMime,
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
        // ignore cancel error
      }
      cleanup();
      reject(
        new Error(
          `Upload timed out after 45s on Firebase Storage bucket "${firebaseConfig.storageBucket}". Check your network connection and retry.`
        )
      );
    }, 45000);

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
        reject(new Error(diagnoseFirebaseStorageError(err, firebaseConfig.storageBucket, bucketHealth)));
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
          reject(
            new Error(diagnoseFirebaseStorageError(err, firebaseConfig.storageBucket, bucketHealth))
          );
        }
      }
    );
  });

  return {
    type: validated.kind,
    url,
    name: validated.safeFileName,
  };
}

// ============================================================================
// REPORT CENTER & FEEDBACK SERVICES
// ============================================================================

export async function submitWebsiteReport(params: {
  reportId: string;
  category: ReportCategory;
  isPlayerRelated: boolean;
  reportedPlayerName?: string | null;
  reportedPlayerUid?: string | null;
  title: string;
  description: string;
  evidenceDetails?: string | null;
  attachments: MediaAttachmentItem[];
  reporterName: string;
  reporterPlayerUid?: string | null;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Please sign in with Google before submitting a report.');
  }

  const cleanId = params.reportId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = doc(db, 'website_reports', cleanId);

  try {
    await safeSetDoc(ref, {
      id: cleanId,
      reporterUid: user.uid,
      reporterEmail: user.email || null,
      reporterName: params.reporterName.trim().slice(0, 64) || 'Player',
      reporterPlayerUid: params.reporterPlayerUid ? params.reporterPlayerUid.trim().slice(0, 32) : null,
      category: params.category,
      isPlayerRelated: params.isPlayerRelated,
      reportedPlayerName: params.reportedPlayerName ? params.reportedPlayerName.trim().slice(0, 64) : null,
      reportedPlayerUid: params.reportedPlayerUid ? params.reportedPlayerUid.trim().slice(0, 32) : null,
      title: params.title.trim().slice(0, 150),
      description: params.description.trim().slice(0, 3000),
      evidenceDetails: params.evidenceDetails ? params.evidenceDetails.trim().slice(0, 1000) : null,
      attachments: params.attachments.slice(0, 5),
      status: 'pending',
      priority: params.category === 'Security Issue' || params.category === 'Cheating / Hacking Report' ? 'high' : 'medium',
      assignedToUid: null,
      assignedToName: null,
      adminNotes: null,
      adminReply: null,
      repliedAt: null,
      repliedByUid: null,
      userFollowUp: null,
      userFollowUpAt: null,
      aiAnalysis: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
    return cleanId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `website_reports/${cleanId}`);
  }
}

export async function submitWebsiteFeedback(params: {
  feedbackId: string;
  category: FeedbackCategory;
  title: string;
  message: string;
  attachmentUrl?: string | null;
  attachmentType?: 'image' | 'video' | null;
  attachmentName?: string | null;
  userName: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Please sign in with Google before submitting feedback.');
  }

  const cleanId = params.feedbackId.replace(/[^a-zA-Z0-9_-]/g, '');
  const ref = doc(db, 'website_feedback', cleanId);

  try {
    await safeSetDoc(ref, {
      id: cleanId,
      userUid: user.uid,
      userEmail: user.email || null,
      userName: params.userName.trim().slice(0, 64) || 'Player',
      category: params.category,
      title: params.title.trim().slice(0, 150),
      message: params.message.trim().slice(0, 3000),
      attachmentUrl: params.attachmentUrl || null,
      attachmentType: params.attachmentUrl ? params.attachmentType || 'image' : null,
      attachmentName: params.attachmentName ? params.attachmentName.slice(0, 160) : null,
      status: 'pending',
      assignedToUid: null,
      assignedToName: null,
      adminNotes: null,
      adminReply: null,
      repliedAt: null,
      repliedByUid: null,
      aiSummary: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
    return cleanId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `website_feedback/${cleanId}`);
  }
}

export async function submitReportFollowUp(reportId: string, followUpText: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Authentication required.');
  }
  const ref = doc(db, 'website_reports', reportId);
  try {
    await safeUpdateDoc(ref, {
      userFollowUp: followUpText.trim().slice(0, 1500),
      userFollowUpAt: new Date().toISOString(),
      status: 'under_review',
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `website_reports/${reportId}`);
  }
}

export function subscribeMyReports(
  userUid: string,
  onData: (reports: WebsiteReportRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'website_reports'), where('reporterUid', '==', userUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as WebsiteReportRecord)
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'website_reports');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeMyFeedback(
  userUid: string,
  onData: (items: WebsiteFeedbackRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'website_feedback'), where('userUid', '==', userUid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as WebsiteFeedbackRecord)
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt));
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'website_feedback');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAllReports(
  onData: (reports: WebsiteReportRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'website_reports'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as WebsiteReportRecord));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'website_reports');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeAllFeedback(
  onData: (items: WebsiteFeedbackRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'website_feedback'), orderBy('createdAt', 'desc'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as WebsiteFeedbackRecord));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'website_feedback');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateReportModeration(params: {
  report: WebsiteReportRecord;
  status?: ReportLifecycleStatus;
  priority?: ReportPriorityLevel;
  assignedToUid?: string | null;
  assignedToName?: string | null;
  adminNotes?: string | null;
  adminReply?: string | null;
  aiAnalysis?: ReportAiAnalysis | null;
  senderName: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');

  const ref = doc(db, 'website_reports', params.report.id);
  const nextReply = params.adminReply !== undefined ? params.adminReply : params.report.adminReply;
  const replyChanged =
    typeof params.adminReply === 'string' &&
    params.adminReply.trim().length > 0 &&
    params.adminReply.trim() !== (params.report.adminReply || '').trim();

  const patch: Record<string, unknown> = {
    status: params.status ?? params.report.status,
    priority: params.priority ?? params.report.priority,
    assignedToUid: params.assignedToUid !== undefined ? params.assignedToUid : params.report.assignedToUid,
    assignedToName: params.assignedToName !== undefined ? params.assignedToName : params.report.assignedToName,
    adminNotes: params.adminNotes !== undefined ? params.adminNotes : params.report.adminNotes,
    adminReply: nextReply ?? null,
    aiAnalysis: params.aiAnalysis !== undefined ? params.aiAnalysis : params.report.aiAnalysis,
    updatedAt: serverTimestamp(),
    updatedByUid: user.uid,
  };

  if (replyChanged) {
    patch.repliedAt = new Date().toISOString();
    patch.repliedByUid = user.uid;
  }

  try {
    await safeUpdateDoc(ref, patch);

    if (
      (replyChanged || params.status === 'more_info_requested') &&
      params.report.reporterUid &&
      params.report.reporterUid !== user.uid
    ) {
      const notifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await safeSetDoc(doc(db, 'chat_notifications', notifId), {
        id: notifId,
        recipientUid: params.report.reporterUid,
        type: 'report_reply',
        title:
          params.status === 'more_info_requested'
            ? `More Info Requested: ${params.report.title.slice(0, 60)}`
            : `Reply on Report: ${params.report.title.slice(0, 60)}`,
        body: (nextReply || 'Staff updated the status of your report. Check My Reports.').slice(0, 280),
        messageId: null,
        reportId: params.report.id,
        senderUid: user.uid,
        senderName: params.senderName.slice(0, 64) || 'PRIME FLICK Staff',
        read: false,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `website_reports/${params.report.id}`);
  }
}

export async function updateFeedbackModeration(params: {
  feedback: WebsiteFeedbackRecord;
  status?: ReportLifecycleStatus;
  assignedToUid?: string | null;
  assignedToName?: string | null;
  adminNotes?: string | null;
  adminReply?: string | null;
  senderName: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');

  const ref = doc(db, 'website_feedback', params.feedback.id);
  const nextReply = params.adminReply !== undefined ? params.adminReply : params.feedback.adminReply;
  const replyChanged =
    typeof params.adminReply === 'string' &&
    params.adminReply.trim().length > 0 &&
    params.adminReply.trim() !== (params.feedback.adminReply || '').trim();

  const patch: Record<string, unknown> = {
    status: params.status ?? params.feedback.status,
    assignedToUid: params.assignedToUid !== undefined ? params.assignedToUid : params.feedback.assignedToUid,
    assignedToName: params.assignedToName !== undefined ? params.assignedToName : params.feedback.assignedToName,
    adminNotes: params.adminNotes !== undefined ? params.adminNotes : params.feedback.adminNotes,
    adminReply: nextReply ?? null,
    updatedAt: serverTimestamp(),
    updatedByUid: user.uid,
  };

  if (replyChanged) {
    patch.repliedAt = new Date().toISOString();
    patch.repliedByUid = user.uid;
  }

  try {
    await safeUpdateDoc(ref, patch);

    if (replyChanged && params.feedback.userUid && params.feedback.userUid !== user.uid) {
      const notifId = `notif_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      await safeSetDoc(doc(db, 'chat_notifications', notifId), {
        id: notifId,
        recipientUid: params.feedback.userUid,
        type: 'report_reply',
        title: `Reply on Feedback: ${params.feedback.title.slice(0, 60)}`,
        body: (nextReply || 'Staff responded to your feedback. Check My Reports.').slice(0, 280),
        messageId: null,
        reportId: params.feedback.id,
        senderUid: user.uid,
        senderName: params.senderName.slice(0, 64) || 'PRIME FLICK Staff',
        read: false,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `website_feedback/${params.feedback.id}`);
  }
}

export async function deleteWebsiteReportOwner(reportId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'website_reports', reportId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `website_reports/${reportId}`);
  }
}

export async function deleteWebsiteFeedbackOwner(feedbackId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'website_feedback', feedbackId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `website_feedback/${feedbackId}`);
  }
}

export async function analyzeReportViaBackend(params: {
  report: WebsiteReportRecord;
  recentReports: WebsiteReportRecord[];
}): Promise<ReportAiAnalysis> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  ensureBackendAvailable('Groq AI Report Triage');

  const idToken = await user.getIdToken();
  const resp = await fetch(buildApiUrl('/api/reports/ai-analyze'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      report: {
        category: params.report.category,
        title: params.report.title,
        description: params.report.description,
        reportedPlayerName: params.report.reportedPlayerName,
        reportedPlayerUid: params.report.reportedPlayerUid,
        evidenceDetails: params.report.evidenceDetails,
        attachmentCount: params.report.attachments.length,
      },
      recentReportsSummary: params.recentReports
        .filter((r) => r.id !== params.report.id)
        .slice(0, 20)
        .map((r) => ({
          id: r.id,
          category: r.category,
          title: r.title,
          reportedPlayerUid: r.reportedPlayerUid,
          reportedPlayerName: r.reportedPlayerName,
          status: r.status,
        })),
    }),
  });

  const data = await parseApiJsonResponse<{
    success?: boolean;
    error?: string;
    analysis?: ReportAiAnalysis;
  }>(resp);

  if (!resp.ok || !data.success || !data.analysis) {
    throw new Error(data.error || 'Groq AI analysis failed.');
  }

  return data.analysis;
}

export async function queryReportsAiViaBackend(params: {
  question: string;
  reports: WebsiteReportRecord[];
  feedback: WebsiteFeedbackRecord[];
}): Promise<{ reply: string; matchingReportIds: string[]; matchingFeedbackIds: string[]; modelUsed: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  ensureBackendAvailable('Groq AI Report Search Assistant');

  const idToken = await user.getIdToken();
  const resp = await fetch(buildApiUrl('/api/reports/ai-assistant'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      question: params.question,
      reports: params.reports.slice(0, 60).map((r) => ({
        id: r.id,
        category: r.category,
        title: r.title,
        reportedPlayerName: r.reportedPlayerName,
        reportedPlayerUid: r.reportedPlayerUid,
        status: r.status,
        priority: r.priority,
        description: r.description.slice(0, 260),
      })),
      feedback: params.feedback.slice(0, 40).map((f) => ({
        id: f.id,
        category: f.category,
        title: f.title,
        status: f.status,
        message: f.message.slice(0, 220),
      })),
    }),
  });

  const data = await parseApiJsonResponse<{
    success?: boolean;
    error?: string;
    reply?: string;
    matchingReportIds?: string[];
    matchingFeedbackIds?: string[];
    modelUsed?: string;
  }>(resp);

  if (!resp.ok || !data.success || !data.reply) {
    throw new Error(data.error || 'Groq AI report assistant failed.');
  }

  return {
    reply: data.reply,
    matchingReportIds: data.matchingReportIds ?? [],
    matchingFeedbackIds: data.matchingFeedbackIds ?? [],
    modelUsed: data.modelUsed ?? 'groq',
  };
}

// ============================================================================
// REAL-TIME GROUP CHAT, PRESENCE, MENTIONS, NOTIFICATIONS & MODERATION
// ============================================================================

export function subscribeGroupMessages(
  messageLimit: number,
  onData: (messages: GroupChatMessage[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'group_messages'), orderBy('createdAtMs', 'desc'), limit(messageLimit));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as GroupChatMessage).reverse();
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'group_messages');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export function subscribeChatSettings(
  onData: (settings: ChatGlobalSettings) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'chat_settings', 'global'),
    (snap) => {
      if (!snap.exists()) {
        onData(DEFAULT_CHAT_GLOBAL_SETTINGS);
        return;
      }
      onData({ ...DEFAULT_CHAT_GLOBAL_SETTINGS, ...(snap.data() as Partial<ChatGlobalSettings>) });
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, 'chat_settings/global');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function saveChatGlobalSettings(settings: Omit<ChatGlobalSettings, 'updatedAt' | 'updatedByUid'>): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  try {
    await safeSetDoc(doc(db, 'chat_settings', 'global'), {
      ...settings,
      id: 'global',
      blockedWords: settings.blockedWords.slice(0, 100),
      editWindowMinutes: Math.max(1, Math.min(1440, Math.round(settings.editWindowMinutes || 15))),
      welcomeBanner: settings.welcomeBanner ? settings.welcomeBanner.slice(0, 300) : null,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'chat_settings/global');
  }
}

export function subscribeMyChatUserSetting(
  uid: string,
  onData: (setting: ChatUserSettingRecord | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'chat_user_settings', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as ChatUserSettingRecord) : null);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `chat_user_settings/${uid}`);
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateMyChatPreferences(params: {
  displayName: string | null;
  mentionsMuted: boolean;
  compactMode: boolean;
  existing: ChatUserSettingRecord | null;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  const ref = doc(db, 'chat_user_settings', user.uid);
  try {
    if (!params.existing) {
      await safeSetDoc(ref, {
        uid: user.uid,
        displayName: params.displayName ? params.displayName.slice(0, 64) : null,
        muted: false,
        mutedUntilMs: null,
        chatBanned: false,
        moderationReason: null,
        mentionsMuted: params.mentionsMuted,
        compactMode: params.compactMode,
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      });
    } else {
      await safeUpdateDoc(ref, {
        displayName: params.displayName ? params.displayName.slice(0, 64) : params.existing.displayName,
        mentionsMuted: params.mentionsMuted,
        compactMode: params.compactMode,
        updatedAt: serverTimestamp(),
        updatedByUid: user.uid,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chat_user_settings/${user.uid}`);
  }
}

export function subscribeAllChatUserSettings(
  onData: (items: ChatUserSettingRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'chat_user_settings'),
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ChatUserSettingRecord));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'chat_user_settings');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateUserChatModeration(params: {
  targetUid: string;
  displayName: string | null;
  muted: boolean;
  mutedUntilMs: number | null;
  chatBanned: boolean;
  moderationReason: string | null;
  existing?: ChatUserSettingRecord | null;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  const ref = doc(db, 'chat_user_settings', params.targetUid);
  try {
    await safeSetDoc(ref, {
      uid: params.targetUid,
      displayName: params.displayName ? params.displayName.slice(0, 64) : null,
      muted: params.muted,
      mutedUntilMs: params.mutedUntilMs,
      chatBanned: params.chatBanned,
      moderationReason: params.moderationReason ? params.moderationReason.slice(0, 300) : null,
      mentionsMuted: params.existing?.mentionsMuted ?? false,
      compactMode: params.existing?.compactMode ?? false,
      updatedAt: serverTimestamp(),
      updatedByUid: user.uid,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `chat_user_settings/${params.targetUid}`);
  }
}

export function subscribeChatPresence(
  onData: (onlineUsers: ChatPresenceRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, 'chat_presence'),
    (snap) => {
      const list = snap.docs.map((d) => d.data() as ChatPresenceRecord);
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'chat_presence');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function heartbeatChatPresence(params: {
  displayName: string;
  avatarUrl: string | null;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  try {
    await safeSetDoc(doc(db, 'chat_presence', user.uid), {
      uid: user.uid,
      displayName: params.displayName.trim().slice(0, 64) || 'Player',
      avatarUrl: params.avatarUrl || null,
      lastSeenAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Presence heartbeat notice:', err instanceof Error ? err.message : err);
  }
}

export async function removeChatPresence(uid: string): Promise<void> {
  if (!uid || !auth.currentUser) return;
  try {
    await deleteDoc(doc(db, 'chat_presence', uid));
  } catch {
    // ignore cleanup failures
  }
}

export async function sendGroupMessage(params: {
  messageId: string;
  senderName: string;
  senderPlayerUid: string | null;
  senderAvatarUrl: string | null;
  senderRole: string;
  text: string;
  attachmentUrl?: string | null;
  attachmentType?: 'image' | 'video' | null;
  attachmentName?: string | null;
  replyTo?: { messageId: string; senderName: string; snippet: string } | null;
  mentions: ChatMentionTarget[];
  recentTexts: string[];
  chatSettings: ChatGlobalSettings;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Sign in with Google to chat.');

  const cleanText = params.text.trim().slice(0, 2000);
  if (!cleanText && !params.attachmentUrl) {
    throw new Error('Write a message or attach a photo/video first.');
  }

  // Enforce configured blocked words clearly client-side if present, while backend moderation still logs anomalies
  const cleanMentions = params.mentions.slice(0, 15);
  const nowMs = Date.now();
  const msgRef = doc(db, 'group_messages', params.messageId);

  try {
    await safeSetDoc(msgRef, {
      id: params.messageId,
      senderUid: user.uid,
      senderName: params.senderName.trim().slice(0, 64) || 'Player',
      senderPlayerUid: params.senderPlayerUid ? params.senderPlayerUid.slice(0, 32) : null,
      senderAvatarUrl: params.senderAvatarUrl || null,
      senderRole: params.senderRole.slice(0, 32) || 'Member',
      text: cleanText,
      attachmentUrl: params.attachmentUrl || null,
      attachmentType: params.attachmentType || null,
      attachmentName: params.attachmentName ? params.attachmentName.slice(0, 160) : null,
      replyToMessageId: params.replyTo?.messageId ?? null,
      replyToSenderName: params.replyTo?.senderName ? params.replyTo.senderName.slice(0, 64) : null,
      replyToSnippet: params.replyTo?.snippet ? params.replyTo.snippet.slice(0, 200) : null,
      mentions: cleanMentions,
      pinned: false,
      pinnedByUid: null,
      edited: false,
      editedAt: null,
      deleted: false,
      deletedByUid: null,
      createdAt: serverTimestamp(),
      createdAtMs: nowMs,
      updatedAt: serverTimestamp(),
    });

    // Write structured @mentions & personal notifications
    for (const target of cleanMentions) {
      if (!target.uid || target.uid === user.uid) continue;
      const mentionId = `mnt_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
      await safeSetDoc(doc(db, 'chat_mentions', mentionId), {
        id: mentionId,
        messageId: params.messageId,
        mentionedUid: target.uid,
        mentionedName: target.displayName.slice(0, 64),
        senderUid: user.uid,
        senderName: params.senderName.slice(0, 64),
        snippet: (cleanText || 'Sent an attachment').slice(0, 240),
        createdAt: serverTimestamp(),
      });

      const notifId = `ntf_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
      await safeSetDoc(doc(db, 'chat_notifications', notifId), {
        id: notifId,
        recipientUid: target.uid,
        type: 'mention',
        title: `${params.senderName.slice(0, 40)} mentioned you in Chat`,
        body: (cleanText || 'Shared media attachment').slice(0, 280),
        messageId: params.messageId,
        reportId: null,
        senderUid: user.uid,
        senderName: params.senderName.slice(0, 64),
        read: false,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `group_messages/${params.messageId}`);
  }

  // Non-blocking advisory moderation check via Node backend (never blocks sending)
  if (cleanText.length >= 2) {
    void user.getIdToken().then((idToken) =>
      fetch(buildApiUrl('/api/chat/ai-moderate'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          messageId: params.messageId,
          senderName: params.senderName,
          text: cleanText,
          recentTexts: params.recentTexts.slice(0, 5),
          blockedWords: params.chatSettings.blockedWords.slice(0, 100),
          aiModerationEnabled: params.chatSettings.aiModerationEnabled,
        }),
      }).catch(() => undefined)
    );
  }
}

export async function editGroupMessage(params: {
  messageId: string;
  nextText: string;
  mentions: ChatMentionTarget[];
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  const cleanText = params.nextText.trim().slice(0, 2000);
  if (!cleanText) throw new Error('Message cannot be empty.');
  try {
    await safeUpdateDoc(doc(db, 'group_messages', params.messageId), {
      text: cleanText,
      mentions: params.mentions.slice(0, 15),
      edited: true,
      editedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `group_messages/${params.messageId}`);
  }
}

export async function softDeleteGroupMessage(messageId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  try {
    await safeUpdateDoc(doc(db, 'group_messages', messageId), {
      deleted: true,
      deletedByUid: user.uid,
      pinned: false,
      pinnedByUid: null,
      text: '[Message removed]',
      attachmentUrl: null,
      attachmentType: null,
      attachmentName: null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `group_messages/${messageId}`);
  }
}

export async function togglePinGroupMessage(messageId: string, pinned: boolean): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  try {
    await safeUpdateDoc(doc(db, 'group_messages', messageId), {
      pinned,
      pinnedByUid: pinned ? user.uid : null,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `group_messages/${messageId}`);
  }
}

export async function reportChatMessage(params: {
  message: GroupChatMessage;
  reason: ChatMessageReportReason;
  details: string;
  reporterName: string;
}): Promise<string> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Sign in with Google to report messages.');
  const reportId = `cmr_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await safeSetDoc(doc(db, 'chat_message_reports', reportId), {
      id: reportId,
      messageId: params.message.id,
      messageSenderUid: params.message.senderUid,
      messageSenderName: params.message.senderName.slice(0, 64),
      messageText: (params.message.text || '').slice(0, 2000),
      messageAttachmentUrl: params.message.attachmentUrl || null,
      reporterUid: user.uid,
      reporterName: params.reporterName.trim().slice(0, 64) || 'Player',
      reason: params.reason,
      details: params.details.trim() ? params.details.trim().slice(0, 600) : null,
      status: 'pending',
      adminNotes: null,
      reviewedByUid: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reportId;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `chat_message_reports/${reportId}`);
  }
}

export function subscribeChatMessageReports(
  onData: (items: ChatMessageReportRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'chat_message_reports'), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ChatMessageReportRecord));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'chat_message_reports');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateChatMessageReport(params: {
  id: string;
  status: 'pending' | 'reviewed' | 'dismissed' | 'actioned';
  adminNotes: string | null;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  try {
    await safeUpdateDoc(doc(db, 'chat_message_reports', params.id), {
      status: params.status,
      adminNotes: params.adminNotes ? params.adminNotes.slice(0, 600) : null,
      reviewedByUid: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chat_message_reports/${params.id}`);
  }
}

export function subscribeChatModerationLogs(
  onData: (items: ChatModerationLogRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'chat_moderation_logs'), orderBy('createdAt', 'desc'), limit(150));
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ChatModerationLogRecord));
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'chat_moderation_logs');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateChatModerationLogStatus(params: {
  id: string;
  status: 'flagged' | 'reviewed' | 'dismissed' | 'actioned';
  actionTaken: string;
}): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  try {
    await safeUpdateDoc(doc(db, 'chat_moderation_logs', params.id), {
      status: params.status,
      actionTaken: params.actionTaken.slice(0, 200),
      reviewedByUid: user.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chat_moderation_logs/${params.id}`);
  }
}

export function subscribeMyChatNotifications(
  uid: string,
  onData: (items: ChatNotificationRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, 'chat_notifications'), where('recipientUid', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs
        .map((d) => d.data() as ChatNotificationRecord)
        .sort((a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt))
        .slice(0, 60);
      onData(list);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, 'chat_notifications');
      } catch (wrapped) {
        if (onError) onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function markChatNotificationRead(notifId: string): Promise<void> {
  try {
    await safeUpdateDoc(doc(db, 'chat_notifications', notifId), { read: true });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `chat_notifications/${notifId}`);
  }
}

export async function markAllChatNotificationsRead(notifications: ChatNotificationRecord[]): Promise<void> {
  const unread = notifications.filter((n) => !n.read);
  if (unread.length === 0) return;
  try {
    const batch = writeBatch(db);
    for (const item of unread.slice(0, 40)) {
      cleanBatchUpdate(batch, doc(db, 'chat_notifications', item.id), { read: true });
    }
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, 'chat_notifications');
  }
}

export async function summarizeReportedChatsViaBackend(params: {
  reportedMessages: ChatMessageReportRecord[];
  moderationLogs: ChatModerationLogRecord[];
}): Promise<{ summary: string; recommendedActions: string[]; modelUsed: string }> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) throw new Error('Authentication required.');
  ensureBackendAvailable('Groq AI Chat Moderation Summarizer');

  const idToken = await user.getIdToken();
  const resp = await fetch(buildApiUrl('/api/chat/ai-summarize'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      reportedMessages: params.reportedMessages.slice(0, 35).map((r) => ({
        id: r.id,
        messageSenderName: r.messageSenderName,
        reason: r.reason,
        messageText: r.messageText.slice(0, 300),
        reporterName: r.reporterName,
        status: r.status,
        details: r.details,
      })),
      moderationLogs: params.moderationLogs.slice(0, 35).map((l) => ({
        targetName: l.targetName,
        flagCategories: l.flagCategories,
        severity: l.severity,
        aiReason: l.aiReason,
        status: l.status,
        messageSnippet: l.messageSnippet,
      })),
    }),
  });

  const data = await parseApiJsonResponse<{
    success?: boolean;
    error?: string;
    summary?: string;
    recommendedActions?: string[];
    modelUsed?: string;
  }>(resp);

  if (!resp.ok || !data.success || !data.summary) {
    throw new Error(data.error || 'Failed to summarize chat reports.');
  }

  return {
    summary: data.summary,
    recommendedActions: data.recommendedActions ?? [],
    modelUsed: data.modelUsed ?? 'groq',
  };
}

export function getTimeMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') {
    const t = Date.parse(val);
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof val === 'object' && val !== null) {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  return 0;
}

export function formatTimestampLabel(val: unknown): string {
  const ms = getTimeMs(val);
  if (!ms) return 'Just now';
  try {
    return new Date(ms).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return 'Recent';
  }
}
