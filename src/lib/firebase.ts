import { initializeApp, type FirebaseApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { doc, getDocFromServer, getFirestore, type Firestore } from 'firebase/firestore';
import { getStorage, type FirebaseStorage } from 'firebase/storage';
import firebaseConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

let app = null as unknown as FirebaseApp;
let db = null as unknown as Firestore;
let auth = null as unknown as Auth;
let storage = null as unknown as FirebaseStorage;
let googleProvider = null as unknown as GoogleAuthProvider;
export let firebaseInitError: string | null = null;

try {
  if (!firebaseConfig?.projectId || !firebaseConfig?.apiKey) {
    throw new Error('Firebase configuration is incomplete.');
  }
  app = initializeApp(firebaseConfig);
  db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
  auth = getAuth(app);
  try {
    const bucketUrl = firebaseConfig.storageBucket?.trim()
      ? firebaseConfig.storageBucket.trim().startsWith('gs://')
        ? firebaseConfig.storageBucket.trim()
        : `gs://${firebaseConfig.storageBucket.trim()}`
      : undefined;
    storage = bucketUrl ? getStorage(app, bucketUrl) : getStorage(app);
    storage.maxUploadRetryTime = 15000;
    storage.maxOperationRetryTime = 15000;
  } catch (storageErr) {
    console.warn('Firebase Storage initialization notice:', storageErr);
  }
  googleProvider = new GoogleAuthProvider();
  googleProvider.setCustomParameters({ prompt: 'select_account' });
} catch (error) {
  const raw = error instanceof Error ? error.message : String(error);
  console.error('Failed to initialize Firebase SDK:', raw);
  firebaseInitError =
    'Unable to initialize guild services in this browser session. Please reload or try another browser.';
}

export { app, auth, db, storage, firebaseConfig, googleProvider };

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const currentUser = auth?.currentUser ?? null;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid ?? null,
      email: currentUser?.email ?? null,
      emailVerified: currentUser?.emailVerified ?? null,
      isAnonymous: currentUser?.isAnonymous ?? null,
      tenantId: currentUser?.tenantId ?? null,
      providerInfo:
        currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) ?? [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testFirestoreConnection(): Promise<{ ok: boolean; error?: string }> {
  if (!db) {
    return {
      ok: false,
      error: firebaseInitError || 'Firestore client is unavailable.',
    };
  }
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return { ok: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('the client is offline')) {
      console.error('Firestore connection failed: client is offline. Verify Firebase configuration.');
      return {
        ok: false,
        error: 'Firestore client is offline. Verify network connectivity and refresh the page.',
      };
    }
    // Permission or missing doc on test/connection still confirms server roundtrip succeeded unless offline
    return { ok: true };
  }
}
