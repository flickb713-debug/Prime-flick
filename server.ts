import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  GroqApiError,
  ImageValidationError,
  callGroqChatCompletionsWithFallback,
  executeOwnerProposal,
  extractJsonFromModelText,
  fetchGroqWithTimeout,
  fetchOfficialGroqModels,
  parseGroqApiError,
  planOwnerCommand,
  planOwnerImageCommand,
  resolveVerifiedGroqChatModel,
  resolveVerifiedGroqChatModels,
  resolveVerifiedGroqVisionModel,
  resolveVerifiedGroqVisionModels,
  validateUploadedImagePayload,
  type OwnerAiProposal,
} from './server/ownerAiCommands.ts';
import {
  extractAndVerifyFreeFireProfile,
  fetchValidatedStorageScreenshot,
  type ExtractedProfileOutcome,
} from './server/profileExtractor.ts';
import {
  AttachmentValidationError,
  analyzeReportWithGroq,
  moderateChatMessageAdvisory,
  queryReportsAssistantWithGroq,
  summarizeReportedChatsWithGroq,
  validateAttachmentMetadata,
  verifyCallerPermission,
} from './server/moderationAi.ts';
import {
  StorageBackendError,
  authorizeUserUpload,
  deleteSupabaseObjectOwnedByUser,
  normalizeStorageFolder,
  probeSupabaseStorageStatus,
  uploadValidatedBufferToSupabase,
} from './server/supabaseStorage.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const GUILD_ID = '3107533949';

interface FirebaseAppletConfig {
  projectId: string;
}

function loadFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const parsed = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as FirebaseAppletConfig;
    return typeof parsed.projectId === 'string' ? parsed.projectId : null;
  } catch {
    return null;
  }
}

let cachedCerts: { keys: Record<string, string>; expiresAt: number } | null = null;

async function getGoogleCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.keys;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Unable to fetch Firebase token verification certificates.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  const keys = (await resp.json()) as Record<string, string>;
  cachedCerts = { keys, expiresAt: now + ttlSeconds * 1000 };
  return keys;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, 'base64');
}

interface VerifiedTokenPayload {
  sub: string;
  email?: string;
  email_verified?: boolean;
  aud: string;
  iss: string;
  exp: number;
}

async function verifyFirebaseBearerToken(authHeader: string | undefined): Promise<VerifiedTokenPayload> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw new Error('Missing Authorization Bearer token.');
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed Firebase ID token.');
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token signing algorithm.');
  }

  const certs = await getGoogleCerts();
  const pem = certs[header.kid];
  if (!pem) {
    throw new Error('Token key ID not recognized.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const isValidSig = verifier.verify(pem, base64UrlDecode(signatureB64));
  if (!isValidSig) {
    throw new Error('Invalid Firebase token signature.');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf-8')) as VerifiedTokenPayload;
  const projectId = loadFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration is missing on the server.');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== projectId || payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token audience or issuer mismatch.');
  }
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Firebase ID token has expired.');
  }
  if (!payload.email_verified) {
    throw new Error('Verified email address is required.');
  }

  return payload;
}

const SIGNING_SECRET = process.env.SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

function signAnalysisPayload(payload: {
  userUid: string;
  ign: string | null;
  uid: string | null;
  level: number | null;
  hasAvatarBox: boolean;
  hasBannerBox: boolean;
  certain: boolean;
  issuedAt: number;
}): string {
  const canonical = JSON.stringify(payload);
  return crypto.createHmac('sha256', SIGNING_SECRET).update(canonical).digest('hex');
}

const profileAnalysisCache = new Map<
  string,
  { extracted: ExtractedProfileOutcome; modelUsed: string; expiresAt: number }
>();

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  const isAllowedCorsOrigin = (origin: string, req: Request): boolean => {
    const cleanOrigin = origin.trim().replace(/\/+$/, '');
    const staticAllowed = new Set<string>([
      'https://prime-flick.ethiodeploy.app',
      'https://flickb713-debug.github.io',
      'https://prime-flick-47b80.web.app',
      'https://prime-flick-47b80.firebaseapp.com',
      'https://ais-pre-ta5pvrtyhv27cyjabj7mjg-402179108700.asia-northeast1.run.app',
      'https://localhost',
      'capacitor://localhost',
      'http://localhost',
    ]);
    const configuredAppUrl = process.env.APP_URL?.trim().replace(/\/+$/, '');
    if (configuredAppUrl) {
      staticAllowed.add(configuredAppUrl);
    }
    if (staticAllowed.has(cleanOrigin)) {
      return true;
    }

    const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    const directHost = String(req.headers.host || '').trim();
    const candidateHosts = [forwardedHost, directHost].filter(Boolean);
    for (const h of candidateHosts) {
      if (cleanOrigin === `https://${h}` || cleanOrigin === `http://${h}`) {
        return true;
      }
    }

    if (process.env.NODE_ENV !== 'production') {
      if (cleanOrigin === `http://localhost:${PORT}` || cleanOrigin === `http://127.0.0.1:${PORT}`) {
        return true;
      }
    }
    return false;
  };

  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.trim()) {
      res.setHeader('Vary', 'Origin');
      if (isAllowedCorsOrigin(origin, req)) {
        res.setHeader('Access-Control-Allow-Origin', origin.trim().replace(/\/+$/, ''));
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
        res.setHeader(
          'Access-Control-Allow-Headers',
          'Content-Type, Authorization, X-PF-Folder, X-PF-File-Name, X-PF-Mime-Type, X-PF-Context-Id'
        );
        if (req.method === 'OPTIONS') {
          res.status(204).end();
          return;
        }
      } else if (req.method === 'OPTIONS' || req.path.startsWith('/api/')) {
        res.status(403).json({
          success: false,
          error: 'Cross-origin request blocked by CORS policy.',
        });
        return;
      }
    } else if (req.method === 'OPTIONS' && req.path.startsWith('/api/')) {
      res.status(204).end();
      return;
    }
    next();
  });

  app.get('/api/storage/status', async (_req: Request, res: Response) => {
    const report = await probeSupabaseStorageStatus();
    res.json(report);
  });

  app.post(
    '/api/storage/upload',
    express.raw({ limit: '16mb', type: () => true }),
    async (req: Request, res: Response) => {
      let tokenPayload: VerifiedTokenPayload;
      try {
        tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
      } catch (authErr) {
        res.status(401).json({
          success: false,
          code: 'UNAUTHORIZED',
          error: authErr instanceof Error ? authErr.message : 'Authentication required.',
        });
        return;
      }

      const bearerToken = req.headers.authorization!.slice('Bearer '.length).trim();

      try {
        const rawFolder = String(req.headers['x-pf-folder'] || req.query.folder || '');
        const folder = normalizeStorageFolder(rawFolder);
        const rawFileNameHeader = String(req.headers['x-pf-file-name'] || req.query.fileName || 'upload.bin');
        let decodedFileName = rawFileNameHeader;
        try {
          decodedFileName = decodeURIComponent(rawFileNameHeader);
        } catch {
          decodedFileName = rawFileNameHeader;
        }
        const declaredMime = String(
          req.headers['x-pf-mime-type'] || req.headers['content-type'] || 'application/octet-stream'
        )
          .split(';')[0]
          .trim();
        const contextId = String(req.headers['x-pf-context-id'] || req.query.contextId || 'media');

        await authorizeUserUpload({
          bearerToken,
          uid: tokenPayload.sub,
          email: tokenPayload.email,
          folder,
        });

        const bodyBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const uploaded = await uploadValidatedBufferToSupabase({
          uid: tokenPayload.sub,
          folder,
          contextId,
          fileName: decodedFileName,
          declaredMime,
          buffer: bodyBuf,
        });

        res.json({ success: true, ...uploaded });
      } catch (err) {
        const status = err instanceof StorageBackendError ? err.statusCode : 400;
        const code = err instanceof StorageBackendError ? err.code : 'UPLOAD_FAILED';
        res.status(status).json({
          success: false,
          code,
          error: err instanceof Error ? err.message : 'File upload failed.',
        });
      }
    }
  );

  app.use(express.json({ limit: '10mb' }));
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (
      err &&
      typeof err === 'object' &&
      ('type' in err && (err as { type?: string }).type === 'entity.too.large')
    ) {
      res.status(413).json({
        success: false,
        code: 'FILE_TOO_LARGE',
        error: req.path.startsWith('/api/storage/upload')
          ? 'Uploaded file exceeds the maximum backend size limit (15 MB max).'
          : 'Uploaded image exceeds the maximum request limit (4 MB image max).',
      });
      return;
    }
    next(err);
  });

  app.delete('/api/storage/object', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    try {
      const objectPath = String(req.query.path || (req.body as { path?: string } | undefined)?.path || '');
      await deleteSupabaseObjectOwnedByUser({
        uid: tokenPayload.sub,
        email: tokenPayload.email,
        objectPath,
      });
      res.json({ success: true });
    } catch (err) {
      const status = err instanceof StorageBackendError ? err.statusCode : 400;
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Failed to delete storage object.',
      });
    }
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      guildId: GUILD_ID,
      hasGroqKey: Boolean(process.env.GROQ_API_KEY?.trim()),
      storageProvider: 'supabase',
      hasSupabaseStorage: Boolean(
        process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
      ),
    });
  });

  // Groq AI Profile Screenshot Analysis endpoint (GROQ ONLY)
  app.post('/api/ai/analyze-profile', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    try {
      const { imageBase64, mimeType } = req.body as { imageBase64?: string; mimeType?: string };
      if (!imageBase64 || typeof imageBase64 !== 'string') {
        res.status(400).json({ success: false, error: 'Missing imageBase64 data.' });
        return;
      }

      const groqApiKey = process.env.GROQ_API_KEY?.trim();
      if (!groqApiKey) {
        res.status(503).json({
          success: false,
          code: 'GROQ_KEY_MISSING',
          error:
            'Groq API key (GROQ_API_KEY) is not configured in server secrets. Add GROQ_API_KEY to EthioDeploy environment secrets and restart the Node.js service.',
        });
        return;
      }

      const validatedImg = validateUploadedImagePayload(imageBase64, mimeType);
      const cacheKey = crypto
        .createHash('sha256')
        .update(`v5:${tokenPayload.sub}:${validatedImg.cleanBase64}`)
        .digest('hex');
      const nowMs = Date.now();
      const cachedHit = profileAnalysisCache.get(cacheKey);
      if (cachedHit && cachedHit.expiresAt > nowMs) {
        const issuedAt = nowMs;
        const analysisProof = signAnalysisPayload({
          userUid: tokenPayload.sub,
          ign: cachedHit.extracted.ign,
          uid: cachedHit.extracted.uid,
          level: cachedHit.extracted.level,
          hasAvatarBox: Boolean(cachedHit.extracted.avatarBox),
          hasBannerBox: Boolean(cachedHit.extracted.bannerBox),
          certain: cachedHit.extracted.certain,
          issuedAt,
        });
        res.json({
          success: true,
          extracted: {
            ...cachedHit.extracted,
            analysisProof,
            issuedAt,
          },
        });
        return;
      }

      const imgBuffer = Buffer.from(validatedImg.cleanBase64, 'base64');
      const extracted = await extractAndVerifyFreeFireProfile({
        imgBuffer,
        groqApiKey,
      });

      if (profileAnalysisCache.size >= 60) {
        const firstKey = profileAnalysisCache.keys().next().value;
        if (firstKey) profileAnalysisCache.delete(firstKey);
      }
      profileAnalysisCache.set(cacheKey, {
        extracted,
        modelUsed: extracted.modelUsed,
        expiresAt: Date.now() + 15 * 60 * 1000,
      });

      const issuedAt = Date.now();
      const analysisProof = signAnalysisPayload({
        userUid: tokenPayload.sub,
        ign: extracted.ign,
        uid: extracted.uid,
        level: extracted.level,
        hasAvatarBox: Boolean(extracted.avatarBox),
        hasBannerBox: Boolean(extracted.bannerBox),
        certain: extracted.certain,
        issuedAt,
      });

      res.json({
        success: true,
        extracted: {
          ...extracted,
          analysisProof,
          issuedAt,
        },
      });
    } catch (err) {
      const status =
        err instanceof ImageValidationError || err instanceof GroqApiError ? err.statusCode : 500;
      const retryAfterSeconds =
        err instanceof GroqApiError && typeof err.retryAfterSeconds === 'number'
          ? err.retryAfterSeconds
          : undefined;
      if (retryAfterSeconds) {
        res.setHeader('Retry-After', String(retryAfterSeconds));
      }
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Groq profile analysis failed.',
        ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
      });
    }
  });

  // Reprocess an existing saved Firebase Storage / inline Free Fire screenshot using the v3 extractor
  app.post('/api/ai/reprocess-saved-profile', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    try {
      const { screenshotUrl } = req.body as { screenshotUrl?: string };
      if (!screenshotUrl || typeof screenshotUrl !== 'string') {
        res.status(400).json({ success: false, error: 'Missing saved screenshotUrl.' });
        return;
      }

      const groqApiKey = process.env.GROQ_API_KEY?.trim();
      if (!groqApiKey) {
        res.status(503).json({
          success: false,
          code: 'GROQ_KEY_MISSING',
          error:
            'Groq API key (GROQ_API_KEY) is not configured in server secrets. Add GROQ_API_KEY to EthioDeploy environment secrets and restart the Node.js service.',
        });
        return;
      }

      const validatedImg = await fetchValidatedStorageScreenshot(screenshotUrl);
      const cacheKey = crypto
        .createHash('sha256')
        .update(`v5:${tokenPayload.sub}:${validatedImg.cleanBase64}`)
        .digest('hex');
      const nowMs = Date.now();
      const cachedHit = profileAnalysisCache.get(cacheKey);
      if (cachedHit && cachedHit.expiresAt > nowMs) {
        const issuedAt = nowMs;
        const analysisProof = signAnalysisPayload({
          userUid: tokenPayload.sub,
          ign: cachedHit.extracted.ign,
          uid: cachedHit.extracted.uid,
          level: cachedHit.extracted.level,
          hasAvatarBox: Boolean(cachedHit.extracted.avatarBox),
          hasBannerBox: Boolean(cachedHit.extracted.bannerBox),
          certain: cachedHit.extracted.certain,
          issuedAt,
        });
        res.json({
          success: true,
          extracted: {
            ...cachedHit.extracted,
            analysisProof,
            issuedAt,
          },
        });
        return;
      }

      const imgBuffer = Buffer.from(validatedImg.cleanBase64, 'base64');
      const extracted = await extractAndVerifyFreeFireProfile({
        imgBuffer,
        groqApiKey,
      });

      if (profileAnalysisCache.size >= 60) {
        const firstKey = profileAnalysisCache.keys().next().value;
        if (firstKey) profileAnalysisCache.delete(firstKey);
      }
      profileAnalysisCache.set(cacheKey, {
        extracted,
        modelUsed: extracted.modelUsed,
        expiresAt: Date.now() + 15 * 60 * 1000,
      });

      const issuedAt = Date.now();
      const analysisProof = signAnalysisPayload({
        userUid: tokenPayload.sub,
        ign: extracted.ign,
        uid: extracted.uid,
        level: extracted.level,
        hasAvatarBox: Boolean(extracted.avatarBox),
        hasBannerBox: Boolean(extracted.bannerBox),
        certain: extracted.certain,
        issuedAt,
      });

      res.json({
        success: true,
        extracted: {
          ...extracted,
          analysisProof,
          issuedAt,
        },
      });
    } catch (err) {
      const status =
        err instanceof ImageValidationError || err instanceof GroqApiError ? err.statusCode : 500;
      const retryAfterSeconds =
        err instanceof GroqApiError && typeof err.retryAfterSeconds === 'number'
          ? err.retryAfterSeconds
          : undefined;
      if (retryAfterSeconds) {
        res.setHeader('Retry-After', String(retryAfterSeconds));
      }
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Reprocessing saved screenshot failed.',
        ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
      });
    }
  });

  // Server-side validation of AI-extracted player registration payload (requires BOTH verified avatar AND banner)
  app.post('/api/player/validate-registration', async (req: Request, res: Response) => {
    try {
      const tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
      const {
        ign,
        uid,
        level,
        hasAvatarBox,
        hasAvatarCrop,
        hasBannerBox,
        hasBannerCrop,
        certain,
        analysisProof,
        issuedAt,
      } = req.body as {
        ign?: string | null;
        uid?: string | null;
        level?: number | null;
        hasAvatarBox?: boolean;
        hasAvatarCrop?: boolean;
        hasBannerBox?: boolean;
        hasBannerCrop?: boolean;
        certain?: boolean;
        analysisProof?: string;
        issuedAt?: number;
      };

      if (analysisProof === 'manual_override') {
        if (!ign || !uid || !/^[0-9]{5,15}$/.test(uid.trim()) || !hasAvatarBox || !hasAvatarCrop) {
          res.status(400).json({
            valid: false,
            error:
              'Avatar coordinates, cropped avatar image, player name, and valid UID (5-15 digits) are required.',
          });
          return;
        }
        res.json({
          valid: true,
          userUid: tokenPayload.sub,
          certain: true,
        });
        return;
      }

      if (!analysisProof || typeof issuedAt !== 'number') {
        res.status(403).json({
          valid: false,
          error: 'Missing AI extraction verification signature. Please analyze your profile screenshot again.',
        });
        return;
      }

      if (Date.now() - issuedAt > 20 * 60 * 1000) {
        res.status(403).json({
          valid: false,
          error: 'AI verification session expired. Please upload and analyze your profile screenshot again.',
        });
        return;
      }

      const expectedSig = signAnalysisPayload({
        userUid: tokenPayload.sub,
        ign: ign ?? null,
        uid: uid ?? null,
        level: level ?? null,
        hasAvatarBox: Boolean(hasAvatarBox),
        hasBannerBox: Boolean(hasBannerBox),
        certain: Boolean(certain),
        issuedAt,
      });

      const providedBuf = Buffer.from(analysisProof, 'utf8');
      const expectedBuf = Buffer.from(expectedSig, 'utf8');
      if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(providedBuf, expectedBuf)) {
        res.status(403).json({
          valid: false,
          error: 'Extracted player data failed integrity verification.',
        });
        return;
      }

      if (!certain || !ign || !uid || !/^[0-9]{5,15}$/.test(uid.trim())) {
        res.status(400).json({
          valid: false,
          error: 'Profile text is unclear or incomplete. Please upload a clearer Free Fire profile screenshot.',
        });
        return;
      }

      if (!hasAvatarBox || !hasAvatarCrop) {
        res.status(400).json({
          valid: false,
          error:
            'Avatar preview validation failed: could not isolate only the small square Free Fire avatar icon beside your nickname.',
        });
        return;
      }

      if (!hasBannerBox || !hasBannerCrop) {
        res.status(400).json({
          valid: false,
          error:
            'Profile banner preview validation failed: could not isolate the wide horizontal profile banner separately from the avatar icon.',
        });
        return;
      }

      res.json({
        valid: true,
        userUid: tokenPayload.sub,
        certain: Boolean(certain),
      });
    } catch (err) {
      res.status(401).json({
        valid: false,
        error: err instanceof Error ? err.message : 'Validation failed.',
      });
    }
  });

  // Groq AI Owner Chat endpoint (GROQ ONLY: openai/gpt-oss-120b)
  app.post('/api/ai/owner-chat', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    try {
      if (tokenPayload.email?.trim().toLowerCase() !== 'flickblaze7@gmail.com') {
        res.status(403).json({ error: 'Owner access required for Groq AI chat.' });
        return;
      }

      const { prompt, contextSummary } = req.body as { prompt?: string; contextSummary?: string };
      if (!prompt) {
        res.status(400).json({ error: 'Missing prompt.' });
        return;
      }

      const groqApiKey = process.env.GROQ_API_KEY?.trim();
      if (!groqApiKey) {
        res.status(503).json({
          success: false,
          code: 'GROQ_KEY_MISSING',
          error:
            'Groq API key (GROQ_API_KEY) is not configured in server secrets. Add GROQ_API_KEY to EthioDeploy environment secrets and restart the Node.js service.',
        });
        return;
      }

      const chatModels = await resolveVerifiedGroqChatModels(groqApiKey);

      const { content: reply, modelUsed: chatModel } = await callGroqChatCompletionsWithFallback({
        groqApiKey,
        models: chatModels,
        perAttemptTimeoutMs: 15000,
        buildBody: () => ({
          max_tokens: 1100,
          messages: [
            {
              role: 'system',
              content:
                'You are Groq AI assistant helping the owner of PRIME FLICK (Free Fire MAX Guild ID: 3107533949, Pakistan region, owner: flickblaze7@gmail.com). Assist the owner with managing player submissions, summarizing roster statistics, and preparing weekly Monday leaderboard updates. Be concise, professional, and clear.',
            },
            {
              role: 'user',
              content: `Context: ${contextSummary || 'Guild PRIME FLICK'}\n\nOwner Question/Request: ${prompt}`,
            },
          ],
        }),
      });

      res.json({ success: true, reply: reply || 'No response from Groq AI.', modelUsed: chatModel });
    } catch (err) {
      const status = err instanceof GroqApiError ? err.statusCode : 500;
      const retryAfterSeconds =
        err instanceof GroqApiError && typeof err.retryAfterSeconds === 'number'
          ? err.retryAfterSeconds
          : undefined;
      if (retryAfterSeconds) {
        res.setHeader('Retry-After', String(retryAfterSeconds));
      }
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Groq AI chat failed.',
        ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
      });
    }
  });

  // Strict Owner-Only Groq AI Control Command Interpreter (Plan + Read)
  app.post('/api/ai/owner-command', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    if (
      !tokenPayload.email_verified ||
      tokenPayload.email?.trim().toLowerCase() !== 'flickblaze7@gmail.com'
    ) {
      res.status(403).json({
        success: false,
        error: 'Access denied. Only verified owner flickblaze7@gmail.com can execute administrative AI commands.',
      });
      return;
    }

    try {
      const { prompt, imageBase64, mimeType, historyContext } = req.body as {
        prompt?: string;
        imageBase64?: string;
        mimeType?: string;
        historyContext?: string;
      };

      const hasImage = typeof imageBase64 === 'string' && imageBase64.trim().length > 0;
      const cleanPrompt = typeof prompt === 'string' ? prompt.trim().slice(0, 2000) : '';

      if (!hasImage && !cleanPrompt) {
        res.status(400).json({ success: false, error: 'Please provide a message or attach an image.' });
        return;
      }

      const groqApiKey = process.env.GROQ_API_KEY?.trim();
      if (!groqApiKey) {
        res.status(503).json({
          success: false,
          code: 'GROQ_KEY_MISSING',
          error:
            'Groq API key (GROQ_API_KEY) is not configured in server secrets. Add GROQ_API_KEY to EthioDeploy environment secrets and restart the Node.js service.',
        });
        return;
      }

      const bearerToken = req.headers.authorization!.slice('Bearer '.length).trim();
      const result = hasImage
        ? await planOwnerImageCommand({
            prompt: cleanPrompt,
            imageBase64: imageBase64!,
            mimeType,
            bearerToken,
            ownerUid: tokenPayload.sub,
            ownerEmail: tokenPayload.email,
            groqApiKey,
            signingSecret: SIGNING_SECRET,
            historyContext:
              typeof historyContext === 'string' ? historyContext.slice(0, 2500) : undefined,
          })
        : await planOwnerCommand({
            prompt: cleanPrompt,
            bearerToken,
            ownerUid: tokenPayload.sub,
            ownerEmail: tokenPayload.email,
            groqApiKey,
            signingSecret: SIGNING_SECRET,
            historyContext:
              typeof historyContext === 'string' ? historyContext.slice(0, 2500) : undefined,
          });

      res.json(result);
    } catch (err) {
      const status =
        err instanceof ImageValidationError || err instanceof GroqApiError ? err.statusCode : 500;
      const retryAfterSeconds =
        err instanceof GroqApiError && typeof err.retryAfterSeconds === 'number'
          ? err.retryAfterSeconds
          : undefined;
      if (retryAfterSeconds) {
        res.setHeader('Retry-After', String(retryAfterSeconds));
      }
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Owner AI command failed.',
        ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
      });
    }
  });

  // Strict Owner-Only Confirmed Action Executor (HMAC Verified -> Atomic Firestore Commit + Audit Log)
  app.post('/api/ai/owner-execute', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    if (
      !tokenPayload.email_verified ||
      tokenPayload.email?.trim().toLowerCase() !== 'flickblaze7@gmail.com'
    ) {
      res.status(403).json({
        success: false,
        error: 'Access denied. Only verified owner flickblaze7@gmail.com can confirm administrative AI changes.',
      });
      return;
    }

    try {
      const { proposal } = req.body as { proposal?: OwnerAiProposal };
      if (!proposal || typeof proposal !== 'object') {
        res.status(400).json({ success: false, error: 'Missing action proposal payload.' });
        return;
      }

      const bearerToken = req.headers.authorization!.slice('Bearer '.length).trim();
      const executed = await executeOwnerProposal({
        proposal,
        bearerToken,
        ownerUid: tokenPayload.sub,
        ownerEmail: tokenPayload.email,
        signingSecret: SIGNING_SECRET,
      });

      res.json(executed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Execution failed.';
      const status = msg.includes('integrity') || msg.includes('expired') ? 403 : 500;
      res.status(status).json({
        success: false,
        error: msg,
      });
    }
  });

  // Test Groq API connection and model verification (GROQ ONLY)
  app.post('/api/ai/test-groq', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    try {
      if (tokenPayload.email?.trim().toLowerCase() !== 'flickblaze7@gmail.com') {
        res.status(403).json({ error: 'Owner access required to test Groq API.' });
        return;
      }

      const groqApiKey = process.env.GROQ_API_KEY?.trim();
      if (!groqApiKey) {
        res.status(503).json({
          success: false,
          code: 'GROQ_KEY_MISSING',
          error:
            'Groq API key (GROQ_API_KEY) is not configured in server secrets. Add GROQ_API_KEY to EthioDeploy environment secrets and restart the Node.js service.',
        });
        return;
      }

      const models = await fetchOfficialGroqModels(groqApiKey);
      const chatModel = await resolveVerifiedGroqChatModel(groqApiKey);
      let visionModel = 'unavailable';
      let hasVisionModel = false;
      try {
        visionModel = await resolveVerifiedGroqVisionModel(groqApiKey);
        hasVisionModel = models.includes(visionModel);
      } catch {
        visionModel = 'unavailable';
        hasVisionModel = false;
      }

      const textResp = await fetchGroqWithTimeout(
        'https://api.groq.com/openai/v1/chat/completions',
        groqApiKey,
        {
          method: 'POST',
          body: JSON.stringify({
            model: chatModel,
            messages: [
              { role: 'user', content: 'Respond with "GROQ API CONNECTED SUCCESSFULLY" if you read this.' },
            ],
          }),
        },
        12000
      );

      if (!textResp.ok) {
        const errText = await textResp.text();
        throw parseGroqApiError(textResp.status, errText, chatModel);
      }

      const textData = (await textResp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const textReply = textData.choices?.[0]?.message?.content || '';

      const hasChatModel = models.includes(chatModel);

      res.json({
        success: true,
        textResponse: textReply,
        chatModel,
        chatModelStatus: hasChatModel ? 'active' : 'tested_ok',
        visionModel,
        visionModelStatus: hasVisionModel ? 'active' : 'unavailable_in_list',
        modelsVerified: [
          `${chatModel} (${hasChatModel ? 'listed' : 'tested'})`,
          `${visionModel} (${hasVisionModel ? 'listed' : 'not_listed'})`,
        ],
        availableModelsCount: models.length,
        message: 'Groq API connection test successful!',
      });
    } catch (err) {
      const status = err instanceof GroqApiError ? err.statusCode : 500;
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Groq test request failed.',
      });
    }
  });

  // --- Report Center & Feedback Attachment Validation ---
  app.post('/api/reports/validate-attachment', async (req: Request, res: Response) => {
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    try {
      const { fileName, mimeType, byteSize, headerHex, allowVideo } = req.body as {
        fileName?: string;
        mimeType?: string;
        byteSize?: number;
        headerHex?: string;
        allowVideo?: boolean;
      };
      const result = validateAttachmentMetadata({
        fileName: String(fileName || ''),
        mimeType: String(mimeType || ''),
        byteSize: Number(byteSize || 0),
        headerHex: String(headerHex || ''),
        allowVideo: allowVideo !== false,
      });
      res.json({ success: true, ...result });
    } catch (err) {
      const status = err instanceof AttachmentValidationError ? err.statusCode : 400;
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Attachment validation failed.',
      });
    }
  });

  // --- Groq AI Report Triage (Owner + manageReports Staff, Strictly Advisory) ---
  app.post('/api/reports/ai-analyze', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    const bearerToken = req.headers.authorization!.slice('Bearer '.length).trim();
    const allowed = await verifyCallerPermission({
      bearerToken,
      uid: tokenPayload.sub,
      email: tokenPayload.email,
      requiredPerm: 'manageReports',
    });
    if (!allowed) {
      res.status(403).json({
        success: false,
        error: 'Access denied. Owner or Report Moderator permission required.',
      });
      return;
    }

    try {
      const groqApiKey = process.env.GROQ_API_KEY?.trim();
      if (!groqApiKey) {
        res.status(503).json({
          success: false,
          code: 'GROQ_KEY_MISSING',
          error:
            'Groq API key (GROQ_API_KEY) is not configured in server secrets. Add GROQ_API_KEY to EthioDeploy environment secrets and restart the Node.js service.',
        });
        return;
      }

      const { report, recentReportsSummary } = req.body as {
        report?: {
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
      };

      if (!report || !report.title || !report.description) {
        res.status(400).json({ success: false, error: 'Missing report title or description.' });
        return;
      }

      const analysis = await analyzeReportWithGroq({
        groqApiKey,
        report,
        recentReportsSummary: Array.isArray(recentReportsSummary) ? recentReportsSummary : [],
      });
      res.json({ success: true, analysis });
    } catch (err) {
      const status = err instanceof GroqApiError ? err.statusCode : 500;
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Groq AI report triage failed.',
      });
    }
  });

  // --- Groq AI Report Search & Summary Assistant ---
  app.post('/api/reports/ai-assistant', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    const bearerToken = req.headers.authorization!.slice('Bearer '.length).trim();
    const allowed = await verifyCallerPermission({
      bearerToken,
      uid: tokenPayload.sub,
      email: tokenPayload.email,
      requiredPerm: 'manageReports',
    });
    if (!allowed) {
      res.status(403).json({
        success: false,
        error: 'Access denied. Owner or Report Moderator permission required.',
      });
      return;
    }

    try {
      const groqApiKey = process.env.GROQ_API_KEY?.trim();
      if (!groqApiKey) {
        res.status(503).json({
          success: false,
          code: 'GROQ_KEY_MISSING',
          error:
            'Groq API key (GROQ_API_KEY) is not configured in server secrets. Add GROQ_API_KEY to EthioDeploy environment secrets and restart the Node.js service.',
        });
        return;
      }

      const { question, reports, feedback } = req.body as {
        question?: string;
        reports?: Array<{
          id: string;
          category: string;
          title: string;
          reportedPlayerName?: string | null;
          reportedPlayerUid?: string | null;
          status: string;
          priority: string;
          description: string;
        }>;
        feedback?: Array<{
          id: string;
          category: string;
          title: string;
          status: string;
          message: string;
        }>;
      };

      if (!question || !question.trim()) {
        res.status(400).json({ success: false, error: 'Missing question.' });
        return;
      }

      const result = await queryReportsAssistantWithGroq({
        groqApiKey,
        question: question.trim().slice(0, 600),
        reports: Array.isArray(reports) ? reports : [],
        feedback: Array.isArray(feedback) ? feedback : [],
      });
      res.json({ success: true, ...result });
    } catch (err) {
      const status = err instanceof GroqApiError ? err.statusCode : 500;
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Groq AI report assistant failed.',
      });
    }
  });

  // --- Group Chat Attachment Validation ---
  app.post('/api/chat/validate-attachment', async (req: Request, res: Response) => {
    try {
      await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    try {
      const { fileName, mimeType, byteSize, headerHex } = req.body as {
        fileName?: string;
        mimeType?: string;
        byteSize?: number;
        headerHex?: string;
      };
      const result = validateAttachmentMetadata({
        fileName: String(fileName || ''),
        mimeType: String(mimeType || ''),
        byteSize: Number(byteSize || 0),
        headerHex: String(headerHex || ''),
        allowVideo: true,
      });
      res.json({ success: true, ...result });
    } catch (err) {
      const status = err instanceof AttachmentValidationError ? err.statusCode : 400;
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Chat attachment validation failed.',
      });
    }
  });

  // --- Group Chat Advisory Moderation Monitor (Flags only, never auto-punishes) ---
  app.post('/api/chat/ai-moderate', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    try {
      const bearerToken = req.headers.authorization!.slice('Bearer '.length).trim();
      const { messageId, senderName, text, recentTexts, blockedWords, aiModerationEnabled } =
        req.body as {
          messageId?: string;
          senderName?: string;
          text?: string;
          recentTexts?: string[];
          blockedWords?: string[];
          aiModerationEnabled?: boolean;
        };

      const result = await moderateChatMessageAdvisory({
        groqApiKey: process.env.GROQ_API_KEY?.trim(),
        bearerToken,
        messageId: String(messageId || ''),
        senderUid: tokenPayload.sub,
        senderEmail: tokenPayload.email,
        senderName: String(senderName || 'Player'),
        text: String(text || ''),
        recentTexts: Array.isArray(recentTexts) ? recentTexts.slice(0, 6) : [],
        blockedWords: Array.isArray(blockedWords) ? blockedWords.slice(0, 100) : [],
        aiModerationEnabled: aiModerationEnabled !== false,
      });

      res.json({ success: true, ...result });
    } catch (err) {
      res.status(500).json({
        success: false,
        error: err instanceof Error ? err.message : 'Chat moderation check failed.',
      });
    }
  });

  // --- Groq AI Reported Chat Summarizer (Owner + moderateChat Staff) ---
  app.post('/api/chat/ai-summarize', async (req: Request, res: Response) => {
    let tokenPayload: VerifiedTokenPayload;
    try {
      tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
    } catch (authErr) {
      res.status(401).json({
        success: false,
        error: authErr instanceof Error ? authErr.message : 'Authentication required.',
      });
      return;
    }

    const bearerToken = req.headers.authorization!.slice('Bearer '.length).trim();
    const allowed = await verifyCallerPermission({
      bearerToken,
      uid: tokenPayload.sub,
      email: tokenPayload.email,
      requiredPerm: 'moderateChat',
    });
    if (!allowed) {
      res.status(403).json({
        success: false,
        error: 'Access denied. Owner or Chat Moderator permission required.',
      });
      return;
    }

    try {
      const groqApiKey = process.env.GROQ_API_KEY?.trim();
      if (!groqApiKey) {
        res.status(503).json({
          success: false,
          code: 'GROQ_KEY_MISSING',
          error:
            'Groq API key (GROQ_API_KEY) is not configured in server secrets. Add GROQ_API_KEY to EthioDeploy environment secrets and restart the Node.js service.',
        });
        return;
      }

      const { reportedMessages, moderationLogs } = req.body as {
        reportedMessages?: Array<{
          id: string;
          messageSenderName: string;
          reason: string;
          messageText: string;
          reporterName: string;
          status: string;
          details?: string | null;
        }>;
        moderationLogs?: Array<{
          targetName?: string | null;
          flagCategories: string[];
          severity: string;
          aiReason: string;
          status: string;
          messageSnippet?: string | null;
        }>;
      };

      const result = await summarizeReportedChatsWithGroq({
        groqApiKey,
        reportedMessages: Array.isArray(reportedMessages) ? reportedMessages : [],
        moderationLogs: Array.isArray(moderationLogs) ? moderationLogs : [],
      });
      res.json({ success: true, ...result });
    } catch (err) {
      const status = err instanceof GroqApiError ? err.statusCode : 500;
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Chat report summary failed.',
      });
    }
  });

  app.all('/api/*', (_req: Request, res: Response) => {
    res.status(404).json({
      success: false,
      error: 'API endpoint not found.',
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.get('/', (_req: Request, res: Response) => {
      res.redirect('/Prime-flick/');
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    app.use('/Prime-flick', express.static(distPath, { index: 'index.html' }));
    app.use(express.static(distPath, { index: 'index.html' }));
    app.get('*', (_req: Request, res: Response) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res.status(503).send('Production build missing. Run npm run build before starting server.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PRIME FLICK server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
