import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseConfigFile {
  projectId: string;
  firestoreDatabaseId?: string;
}

let cachedConfig: { projectId: string; databaseId: string } | null = null;

export function getFirestoreTarget(): { projectId: string; databaseId: string } {
  if (cachedConfig) return cachedConfig;
  const cfgPath = path.resolve(__dirname, '..', 'firebase-applet-config.json');
  if (!fs.existsSync(cfgPath)) {
    throw new Error('Missing firebase-applet-config.json on server.');
  }
  const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf-8')) as FirebaseConfigFile;
  if (!parsed.projectId) {
    throw new Error('Missing projectId in firebase-applet-config.json.');
  }
  cachedConfig = {
    projectId: parsed.projectId,
    databaseId: parsed.firestoreDatabaseId || '(default)',
  };
  return cachedConfig;
}

export function getDocumentsBaseUrl(): string {
  const { projectId, databaseId } = getFirestoreTarget();
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents`;
}

export function getDocumentResourceName(docPath: string): string {
  const { projectId, databaseId } = getFirestoreTarget();
  const cleanPath = docPath.replace(/^\/+/, '');
  return `projects/${projectId}/databases/${databaseId}/documents/${cleanPath}`;
}

export type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { timestampValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

export function encodeFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { nullValue: null };
    if (Number.isInteger(val)) {
      return { integerValue: String(val) };
    }
    return { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (val instanceof Date) {
    return { timestampValue: val.toISOString() };
  }
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeFirestoreValue(item)),
      },
    };
  }
  if (typeof val === 'object') {
    const fields: Record<string, FirestoreValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (v === undefined) continue;
      fields[k] = encodeFirestoreValue(v);
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(val) };
}

export function encodeFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = encodeFirestoreValue(v);
  }
  return fields;
}

export function decodeFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val || typeof val !== 'object') return null;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return val.stringValue;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    const arr = val.arrayValue.values || [];
    return arr.map((item) => decodeFirestoreValue(item));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return null;
}

export function decodeFirestoreDoc(doc: {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}): { id: string; data: Record<string, unknown> } {
  const name = doc.name || '';
  const id = name.split('/').pop() || '';
  const data: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(doc.fields || {})) {
    data[k] = decodeFirestoreValue(v);
  }
  return { id, data };
}

async function fetchFirestore(
  url: string,
  bearerToken: string,
  init: RequestInit = {},
  timeoutMs = 9000
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${bearerToken}`,
        ...(init.headers || {}),
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('Firestore request timed out.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export async function getFirestoreDoc(
  bearerToken: string,
  docPath: string
): Promise<{ exists: boolean; id: string; data: Record<string, unknown> | null }> {
  const cleanPath = docPath.replace(/^\/+/, '');
  const id = cleanPath.split('/').pop() || '';
  const url = `${getDocumentsBaseUrl()}/${cleanPath}`;
  const resp = await fetchFirestore(url, bearerToken, { method: 'GET' });
  if (resp.status === 404) {
    return { exists: false, id, data: null };
  }
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Firestore read error (${resp.status}): ${errText}`);
  }
  const json = (await resp.json()) as {
    name?: string;
    fields?: Record<string, FirestoreValue>;
  };
  const decoded = decodeFirestoreDoc(json);
  return { exists: true, id: decoded.id, data: decoded.data };
}

export async function listFirestoreCollection(
  bearerToken: string,
  collectionName: string,
  pageSize = 250
): Promise<Array<{ id: string; data: Record<string, unknown> }>> {
  const url = `${getDocumentsBaseUrl()}:runQuery`;
  const resp = await fetchFirestore(url, bearerToken, {
    method: 'POST',
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collectionName }],
        limit: pageSize,
      },
    }),
  });
  if (resp.status === 404) {
    return [];
  }
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Firestore list error (${resp.status}) on "${collectionName}": ${errText}`);
  }
  const rows = (await resp.json()) as Array<{
    document?: { name?: string; fields?: Record<string, FirestoreValue> };
  }>;
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => Boolean(row.document))
    .map((row) => decodeFirestoreDoc(row.document!));
}

export interface FirestoreCommitWrite {
  update?: {
    name: string;
    fields: Record<string, FirestoreValue>;
  };
  delete?: string;
  updateMask?: {
    fieldPaths: string[];
  };
  currentDocument?: {
    exists: boolean;
  };
  updateTransforms?: Array<{
    fieldPath: string;
    setToServerValue: 'REQUEST_TIME';
  }>;
}

export async function commitFirestoreWrites(
  bearerToken: string,
  writes: FirestoreCommitWrite[]
): Promise<void> {
  if (writes.length === 0) return;
  const { projectId, databaseId } = getFirestoreTarget();
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(databaseId)}/documents:commit`;
  const resp = await fetchFirestore(url, bearerToken, {
    method: 'POST',
    body: JSON.stringify({ writes }),
  });
  if (!resp.ok) {
    const errText = await resp.text();
    throw new Error(`Firestore commit failed (${resp.status}): ${errText}`);
  }
}

export async function writeBackendAuditLog(
  bearerToken: string,
  entry: {
    actorUid: string;
    actorEmail: string;
    action: string;
    target: string;
    result: 'success' | 'error' | 'blocked';
    detail: string;
  }
): Promise<string | null> {
  const id = `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  try {
    await commitFirestoreWrites(bearerToken, [
      {
        update: {
          name: getDocumentResourceName(`activity_logs/${id}`),
          fields: encodeFirestoreFields({
            id,
            action: entry.action.slice(0, 128),
            detail: entry.detail.slice(0, 500),
            actorEmail: entry.actorEmail.slice(0, 128),
            actorUid: entry.actorUid.slice(0, 128),
            target: entry.target.slice(0, 128),
            result: entry.result,
          }),
        },
        currentDocument: { exists: false },
        updateTransforms: [
          {
            fieldPath: 'createdAt',
            setToServerValue: 'REQUEST_TIME',
          },
        ],
      },
    ]);
    return id;
  } catch {
    return null;
  }
}
