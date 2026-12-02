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
  executeOwnerProposal,
  fetchGroqWithTimeout,
  fetchOfficialGroqModels,
  parseGroqApiError,
  planOwnerCommand,
  planOwnerImageCommand,
  resolveVerifiedGroqChatModel,
  resolveVerifiedGroqVisionModel,
  validateUploadedImagePayload,
  type OwnerAiProposal,
} from './server/ownerAiCommands.ts';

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
  certain: boolean;
  issuedAt: number;
}): string {
  const canonical = JSON.stringify(payload);
  return crypto.createHmac('sha256', SIGNING_SECRET).update(canonical).digest('hex');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');

  const isAllowedCorsOrigin = (origin: string, req: Request): boolean => {
    const cleanOrigin = origin.trim().replace(/\/+$/, '');
    const staticAllowed = new Set<string>([
      'https://ais-pre-ta5pvrtyhv27cyjabj7mjg-402179108700.asia-northeast1.run.app',
      'https://prime-flick-47b80.web.app',
      'https://prime-flick-47b80.firebaseapp.com',
      'https://flickb713-debug.github.io',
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
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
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

  app.use(express.json({ limit: '10mb' }));
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (
      err &&
      typeof err === 'object' &&
      ('type' in err && (err as { type?: string }).type === 'entity.too.large')
    ) {
      res.status(413).json({
        success: false,
        error: 'Uploaded image exceeds the maximum request limit (4 MB image max).',
      });
      return;
    }
    next(err);
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, guildId: GUILD_ID, hasGroqKey: Boolean(process.env.GROQ_API_KEY?.trim()) });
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
          error: 'Groq API key (GROQ_API_KEY) is not configured in server secrets.',
        });
        return;
      }

      const validatedImg = validateUploadedImagePayload(imageBase64, mimeType);
      const visionModel = await resolveVerifiedGroqVisionModel(groqApiKey);

      const controller = new AbortController();
      const timeoutTimer = setTimeout(() => controller.abort(), 20000);
      let groqResp: globalThis.Response;
      try {
        groqResp = await fetch('https://api.groq.com/openai/v1/chat/completions', {
          method: 'POST',
          signal: controller.signal,
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${groqApiKey}`,
          },
          body: JSON.stringify({
            model: visionModel,
            temperature: 0,
            messages: [
              {
                role: 'user',
                content: [
                  {
                    type: 'text',
                    text:
                      'You are analyzing a Free Fire MAX player profile screenshot. Extract ONLY information that is clearly visible in the image. NEVER guess or invent details. Return STRICT JSON with exact keys:\n' +
                      '- "ign": string or null (the visible player in-game name / nickname; null if unreadable)\n' +
                      '- "uid": string or null (visible numeric player UID digits only, e.g. "1234567890"; null if unreadable)\n' +
                      '- "level": integer number or null (visible player level number, e.g. 72; null if unreadable)\n' +
                      '- "avatarBox": object { "x": number, "y": number, "width": number, "height": number } in percentage coordinates 0-100 framing the player avatar/profile portrait square if clearly visible, or null if no avatar portrait is visible\n' +
                      '- "certain": boolean (true ONLY if ign, uid, and level are all clearly legible and unambiguous in a Free Fire profile screenshot; false otherwise)',
                  },
                  {
                    type: 'image_url',
                    image_url: {
                      url: `data:${validatedImg.mimeType};base64,${validatedImg.cleanBase64}`,
                    },
                  },
                ],
              },
            ],
            response_format: { type: 'json_object' },
          }),
        });
      } finally {
        clearTimeout(timeoutTimer);
      }

      if (!groqResp.ok) {
        const errText = await groqResp.text();
        throw parseGroqApiError(groqResp.status, errText, visionModel);
      }

      const data = (await groqResp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = data.choices?.[0]?.message?.content;
      let extracted: {
        ign: string | null;
        uid: string | null;
        level: number | null;
        avatarBox: { x: number; y: number; width: number; height: number } | null;
        certain: boolean;
      } = {
        ign: null,
        uid: null,
        level: null,
        avatarBox: null,
        certain: false,
      };

      if (content) {
        const parsed = JSON.parse(content) as Record<string, unknown>;
        const rawIgn = typeof parsed.ign === 'string' ? parsed.ign.trim().slice(0, 64) : '';
        const rawUid =
          typeof parsed.uid === 'string' || typeof parsed.uid === 'number'
            ? String(parsed.uid).replace(/\D/g, '').trim().slice(0, 32)
            : '';
        const rawLevel =
          typeof parsed.level === 'number' && Number.isFinite(parsed.level) && parsed.level >= 1 && parsed.level <= 200
            ? Math.round(parsed.level)
            : typeof parsed.level === 'string' && /^\d{1,3}$/.test(parsed.level.trim())
              ? Number(parsed.level.trim())
              : null;

        let avatarBox: { x: number; y: number; width: number; height: number } | null = null;
        if (parsed.avatarBox && typeof parsed.avatarBox === 'object') {
          const box = parsed.avatarBox as Record<string, unknown>;
          const x = Number(box.x);
          const y = Number(box.y);
          const width = Number(box.width);
          const height = Number(box.height);
          if (
            Number.isFinite(x) &&
            Number.isFinite(y) &&
            Number.isFinite(width) &&
            Number.isFinite(height) &&
            x >= 0 &&
            y >= 0 &&
            width > 2 &&
            height > 2 &&
            x + width <= 102 &&
            y + height <= 102
          ) {
            avatarBox = {
              x: Math.max(0, Math.min(98, x)),
              y: Math.max(0, Math.min(98, y)),
              width: Math.max(4, Math.min(100 - x, width)),
              height: Math.max(4, Math.min(100 - y, height)),
            };
          }
        }

        const ignValid = rawIgn.length >= 1 && rawIgn.toLowerCase() !== 'unable to detect';
        const uidValid = rawUid.length >= 5;
        const levelValid = rawLevel !== null && rawLevel >= 1 && rawLevel <= 200;

        extracted = {
          ign: ignValid ? rawIgn : null,
          uid: uidValid ? rawUid : null,
          level: levelValid ? rawLevel : null,
          avatarBox,
          certain: Boolean(parsed.certain) && ignValid && uidValid && levelValid,
        };
      }

      const issuedAt = Date.now();
      const analysisProof = signAnalysisPayload({
        userUid: tokenPayload.sub,
        ign: extracted.ign,
        uid: extracted.uid,
        level: extracted.level,
        certain: extracted.certain,
        issuedAt,
      });

      res.json({
        success: true,
        extracted: {
          ...extracted,
          analysisProof,
          issuedAt,
          modelUsed: visionModel,
        },
      });
    } catch (err) {
      const status =
        err instanceof ImageValidationError || err instanceof GroqApiError ? err.statusCode : 500;
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Groq profile analysis failed.',
      });
    }
  });

  // Server-side validation of AI-extracted player registration payload
  app.post('/api/player/validate-registration', async (req: Request, res: Response) => {
    try {
      const tokenPayload = await verifyFirebaseBearerToken(req.headers.authorization);
      const { ign, uid, level, certain, analysisProof, issuedAt } = req.body as {
        ign?: string | null;
        uid?: string | null;
        level?: number | null;
        certain?: boolean;
        analysisProof?: string;
        issuedAt?: number;
      };

      if (!analysisProof || typeof issuedAt !== 'number') {
        res.status(403).json({
          valid: false,
          error: 'Missing AI extraction verification signature. Please upload your profile screenshot again.',
        });
        return;
      }

      if (Date.now() - issuedAt > 20 * 60 * 1000) {
        res.status(403).json({
          valid: false,
          error: 'AI verification session expired. Please upload your profile screenshot again.',
        });
        return;
      }

      const expectedSig = signAnalysisPayload({
        userUid: tokenPayload.sub,
        ign: ign ?? null,
        uid: uid ?? null,
        level: level ?? null,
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
          error: 'Groq API key (GROQ_API_KEY) is not configured in server secrets.',
        });
        return;
      }

      const chatModel = await resolveVerifiedGroqChatModel(groqApiKey);

      const groqResp = await fetchGroqWithTimeout(
        'https://api.groq.com/openai/v1/chat/completions',
        groqApiKey,
        {
          method: 'POST',
          body: JSON.stringify({
            model: chatModel,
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
        },
        15000
      );

      if (!groqResp.ok) {
        const errText = await groqResp.text();
        throw parseGroqApiError(groqResp.status, errText, chatModel);
      }

      const data = (await groqResp.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const reply = data.choices?.[0]?.message?.content || 'No response from Groq AI.';

      res.json({ success: true, reply, modelUsed: chatModel });
    } catch (err) {
      const status = err instanceof GroqApiError ? err.statusCode : 500;
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Groq AI chat failed.',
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
          error: 'Groq API key (GROQ_API_KEY) is not configured in server secrets.',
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
      res.status(status).json({
        success: false,
        error: err instanceof Error ? err.message : 'Owner AI command failed.',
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
          error: 'Groq API key (GROQ_API_KEY) is not configured in server secrets.',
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
