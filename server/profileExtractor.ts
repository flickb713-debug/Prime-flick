import sharp from 'sharp';
import {
  GroqApiError,
  ImageValidationError,
  callGroqChatCompletionsWithFallback,
  extractJsonFromModelText,
  resolveVerifiedGroqVisionModels,
  validateUploadedImagePayload,
} from './ownerAiCommands.ts';
import { getConfiguredSupabaseHostname } from './supabaseStorage.ts';
import {
  locateOrRefineSquareAvatarWithPixels,
} from './avatarCvLocator.ts';
import {
  buildHeaderRoiBox,
  computeBoxIoU,
  mapSubBoxToOriginal,
  normalizeSquareAvatarBox,
  parseRawBoundingBox,
  validateAvatarBoxGeometry,
  validateBannerBoxGeometry,
  type BoundingBoxPercent,
  type ImageDimensions,
} from './visionGeometry.ts';

export interface ProfileOtherDetails {
  guildName: string | null;
  likes: number | null;
  rank: string | null;
  signature: string | null;
  extraInfo: string | null;
  totalGlory?: number | null;
}

export interface ExtractedProfileOutcome {
  ign: string | null;
  uid: string | null;
  level: number | null;
  totalGlory?: number | null;
  avatarBox: BoundingBoxPercent | null;
  bannerBox: BoundingBoxPercent | null;
  croppedAvatarDataUrl: string | null;
  croppedBannerDataUrl: string | null;
  avatarWidth: number | null;
  avatarHeight: number | null;
  bannerWidth: number | null;
  bannerHeight: number | null;
  otherDetails: ProfileOtherDetails | null;
  isFreeFireProfile: boolean;
  clarityReason: string | null;
  certain: boolean;
  modelUsed: string;
}

export type VisionCallRunner = (params: {
  groqApiKey: string;
  models: string[];
  perAttemptTimeoutMs: number;
  buildBody: (useJsonFormat: boolean) => Record<string, unknown>;
}) => Promise<{ content: string; modelUsed: string }>;

const ALLOWED_STORAGE_BUCKET = 'prime-flick-47b80.firebasestorage.app';

export async function fetchValidatedStorageScreenshot(
  screenshotUrl: string
): Promise<{ cleanBase64: string; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }> {
  const trimmed = screenshotUrl.trim();
  if (!trimmed) {
    throw new ImageValidationError('No saved screenshot URL found on your profile.');
  }

  if (trimmed.startsWith('data:image/')) {
    return validateUploadedImagePayload(trimmed);
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new ImageValidationError('Saved screenshot URL is invalid.');
  }

  if (parsed.protocol !== 'https:') {
    throw new ImageValidationError('Saved screenshot URL must use HTTPS.');
  }

  const isFirebaseStorageApi =
    parsed.hostname === 'firebasestorage.googleapis.com' &&
    parsed.pathname.startsWith(`/v0/b/${ALLOWED_STORAGE_BUCKET}/o/`);
  const isDirectBucketHost = parsed.hostname === ALLOWED_STORAGE_BUCKET;
  const supabaseHost = getConfiguredSupabaseHostname();
  const isConfiguredSupabaseHost =
    Boolean(supabaseHost) &&
    parsed.hostname === supabaseHost &&
    parsed.pathname.startsWith('/storage/v1/object/');
  const isAnySupabaseStorageHost =
    parsed.hostname.endsWith('.supabase.co') &&
    parsed.pathname.startsWith('/storage/v1/object/public/');

  if (!isFirebaseStorageApi && !isDirectBucketHost && !isConfiguredSupabaseHost && !isAnySupabaseStorageHost) {
    throw new ImageValidationError(
      'Saved screenshot URL is not from an authorized PRIME FLICK Storage bucket.'
    );
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      redirect: 'error',
      signal: controller.signal,
    });
    if (!resp.ok) {
      throw new ImageValidationError(
        `Unable to download saved screenshot from Storage (HTTP ${resp.status}).`
      );
    }
    const contentType = (resp.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    const arrayBuf = await resp.arrayBuffer();
    if (arrayBuf.byteLength <= 0 || arrayBuf.byteLength > 4 * 1024 * 1024) {
      throw new ImageValidationError(
        'Saved screenshot file size is invalid or exceeds the 4 MB limit.'
      );
    }
    const buf = Buffer.from(arrayBuf);
    const mimeHint =
      contentType === 'image/png' || contentType === 'image/webp' || contentType === 'image/jpeg'
        ? contentType
        : contentType === 'image/jpg'
          ? 'image/jpeg'
          : undefined;
    return validateUploadedImagePayload(buf.toString('base64'), mimeHint);
  } catch (err) {
    if (err instanceof ImageValidationError) throw err;
    throw new ImageValidationError(
      err instanceof Error ? err.message : 'Failed to fetch saved screenshot for reprocessing.'
    );
  } finally {
    clearTimeout(timeout);
  }
}

function cleanOptionalText(val: unknown, maxLen: number): string | null {
  if (typeof val !== 'string') return null;
  const trimmed = val.trim().slice(0, maxLen);
  if (
    !trimmed ||
    ['not detected', 'not visible', 'unknown', 'n/a', 'null', 'none'].includes(
      trimmed.toLowerCase()
    )
  ) {
    return null;
  }
  return trimmed;
}

function parseOptionalInteger(val: unknown, max = 999999999): number | null {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= max) {
    return Math.round(val);
  }
  if (typeof val === 'string') {
    const cleaned = val.replace(/,/g, '').trim();
    if (/^\d{1,10}$/.test(cleaned)) {
      const n = Number(cleaned);
      if (Number.isFinite(n) && n >= 0 && n <= max) return Math.round(n);
    }
  }
  return null;
}

function parseOtherDetails(raw: unknown, topLevelGlory?: unknown): ProfileOtherDetails | null {
  const od = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const guildName = cleanOptionalText(od.guildName, 64);
  const likes = parseOptionalInteger(od.likes);
  const rank = cleanOptionalText(od.rank, 64);
  const signature = cleanOptionalText(od.signature, 160);
  const extraInfo = cleanOptionalText(od.extraInfo, 180);
  const totalGlory =
    parseOptionalInteger(topLevelGlory) ??
    parseOptionalInteger(od.totalGlory) ??
    parseOptionalInteger(od.glory);

  if (!guildName && likes === null && !rank && !signature && !extraInfo && totalGlory === null) {
    return null;
  }
  return {
    guildName,
    likes,
    rank,
    signature,
    extraInfo,
    ...(totalGlory !== null ? { totalGlory } : {}),
  };
}

function parseConfidenceValue(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw > 1 && raw <= 100) return raw / 100;
    return Math.max(0, Math.min(1, raw));
  }
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/%$/, '');
    const num = Number(cleaned);
    if (Number.isFinite(num)) {
      if (num > 1 && num <= 100) return num / 100;
      return Math.max(0, Math.min(1, num));
    }
  }
  return null;
}

async function encodeJpegWithinLimit(
  pipeline: ReturnType<typeof sharp>,
  maxBytes: number
): Promise<{ buffer: Buffer; dataUrl: string }> {
  for (const quality of [90, 82, 74, 62, 50]) {
    const out = await pipeline.clone().jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.length <= maxBytes || quality === 50) {
      const dataUrl = `data:image/jpeg;base64,${out.toString('base64')}`;
      return { buffer: out, dataUrl };
    }
  }
  const fallback = await pipeline.clone().jpeg({ quality: 50 }).toBuffer();
  return {
    buffer: fallback,
    dataUrl: `data:image/jpeg;base64,${fallback.toString('base64')}`,
  };
}

async function encodePngWithinLimit(
  pipeline: ReturnType<typeof sharp>,
  targetSize: number,
  maxBytes: number
): Promise<{ buffer: Buffer; dataUrl: string; width: number; height: number }> {
  const sizes = Array.from(
    new Set([targetSize, Math.min(targetSize, 192), Math.min(targetSize, 160), 128])
  );
  for (const size of sizes) {
    const resized = pipeline.clone().resize(size, size, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      kernel: sharp.kernel.lanczos3,
    });
    const fullPng = await resized.clone().png({ compressionLevel: 9 }).toBuffer();
    if (fullPng.length <= maxBytes) {
      return {
        buffer: fullPng,
        dataUrl: `data:image/png;base64,${fullPng.toString('base64')}`,
        width: size,
        height: size,
      };
    }
    const palettePng = await resized
      .clone()
      .png({ compressionLevel: 9, palette: true, quality: 85 })
      .toBuffer();
    if (palettePng.length <= maxBytes || size === 128) {
      return {
        buffer: palettePng,
        dataUrl: `data:image/png;base64,${palettePng.toString('base64')}`,
        width: size,
        height: size,
      };
    }
  }
  const fallback = await pipeline
    .clone()
    .resize(128, 128, {
      fit: 'contain',
      background: { r: 0, g: 0, b: 0, alpha: 0 },
      kernel: sharp.kernel.lanczos3,
    })
    .png({ compressionLevel: 9, palette: true, quality: 80 })
    .toBuffer();
  return {
    buffer: fallback,
    dataUrl: `data:image/png;base64,${fallback.toString('base64')}`,
    width: 128,
    height: 128,
  };
}

async function hasVisibleDetailSharp(buffer: Buffer): Promise<boolean> {
  try {
    const stats = await sharp(buffer).stats();
    const maxStdev = Math.max(...stats.channels.slice(0, 3).map((c) => c.stdev));
    return maxStdev >= 5.5;
  } catch {
    return false;
  }
}

export async function cropValidatedRegionsWithSharp(
  normBuf: Buffer,
  dims: ImageDimensions,
  avatarBox: BoundingBoxPercent,
  bannerBox: BoundingBoxPercent
): Promise<{
  avatar: { buffer: Buffer; dataUrl: string; width: number; height: number } | null;
  banner: { buffer: Buffer; dataUrl: string; width: number; height: number } | null;
}> {
  // 1. Crop complete square avatar including its decorative border (never clip or stretch)
  const paddedAvatar = normalizeSquareAvatarBox(avatarBox, dims, 0.05);
  const rawAvX = Math.max(0, Math.round((paddedAvatar.x / 100) * dims.width));
  const rawAvY = Math.max(0, Math.round((paddedAvatar.y / 100) * dims.height));
  const rawAvW = Math.max(
    1,
    Math.min(dims.width - rawAvX, Math.round((paddedAvatar.width / 100) * dims.width))
  );
  const rawAvH = Math.max(
    1,
    Math.min(dims.height - rawAvY, Math.round((paddedAvatar.height / 100) * dims.height))
  );

  // Use exact extract of bounded crop then fit:'contain' into a clean square PNG
  let avatarOut: { buffer: Buffer; dataUrl: string; width: number; height: number } | null = null;
  if (rawAvW >= 12 && rawAvH >= 12) {
    const avExtract = sharp(normBuf).extract({
      left: rawAvX,
      top: rawAvY,
      width: rawAvW,
      height: rawAvH,
    });
    const avTargetSize = Math.min(240, Math.max(160, Math.max(rawAvW, rawAvH)));
    const avPng = await encodePngWithinLimit(avExtract, avTargetSize, 135000);
    if (await hasVisibleDetailSharp(avPng.buffer)) {
      avatarOut = avPng;
    }
  }

  // 2. Crop wide horizontal profile banner preserving natural aspect ratio
  const banLeft = Math.max(0, Math.round((bannerBox.x / 100) * dims.width));
  const banTop = Math.max(0, Math.round((bannerBox.y / 100) * dims.height));
  const banW = Math.max(
    1,
    Math.min(dims.width - banLeft, Math.round((bannerBox.width / 100) * dims.width))
  );
  const banH = Math.max(
    1,
    Math.min(dims.height - banTop, Math.round((bannerBox.height / 100) * dims.height))
  );

  let bannerOut: { buffer: Buffer; dataUrl: string; width: number; height: number } | null = null;
  if (banW >= 40 && banH >= 14 && banW >= banH * 1.15) {
    const scale = Math.min(900 / banW, 300 / banH, 1.5);
    const outW = Math.max(80, Math.round(banW * scale));
    const outH = Math.max(24, Math.round(banH * scale));
    const banExtract = sharp(normBuf).extract({
      left: banLeft,
      top: banTop,
      width: banW,
      height: banH,
    });
    const banResized = banExtract.resize(outW, outH, {
      fit: 'inside',
      kernel: sharp.kernel.lanczos3,
    });
    const banEncoded = await encodeJpegWithinLimit(banResized, 105000);
    if (await hasVisibleDetailSharp(banEncoded.buffer)) {
      bannerOut = {
        buffer: banEncoded.buffer,
        dataUrl: banEncoded.dataUrl,
        width: outW,
        height: outH,
      };
    }
  }

  return { avatar: avatarOut, banner: bannerOut };
}

async function buildDualCropVerificationImage(params: {
  normBuf: Buffer;
  dims: ImageDimensions;
  roiBox: BoundingBoxPercent;
  avatarBox: BoundingBoxPercent;
  avatarBuf: Buffer;
  bannerBuf: Buffer;
}): Promise<string> {
  const { normBuf, dims, roiBox, avatarBox, avatarBuf, bannerBuf } = params;
  const canvasW = 680;

  // Render context strip: zoomed profile card with a bright crimson highlight rectangle around the detected avatarBox
  const roiLeft = Math.max(0, Math.round((roiBox.x / 100) * dims.width));
  const roiTop = Math.max(0, Math.round((roiBox.y / 100) * dims.height));
  const roiW = Math.max(40, Math.min(dims.width - roiLeft, Math.round((roiBox.width / 100) * dims.width)));
  const roiH = Math.max(30, Math.min(dims.height - roiTop, Math.round((roiBox.height / 100) * dims.height)));

  const ctxTargetW = 620;
  const ctxTargetH = Math.max(90, Math.min(260, Math.round((ctxTargetW / roiW) * roiH)));
  const ctxImage = await sharp(normBuf)
    .extract({ left: roiLeft, top: roiTop, width: roiW, height: roiH })
    .resize(ctxTargetW, ctxTargetH, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .png()
    .toBuffer();

  const avRelX = ((avatarBox.x - roiBox.x) / roiBox.width) * ctxTargetW;
  const avRelY = ((avatarBox.y - roiBox.y) / roiBox.height) * ctxTargetH;
  const avRelW = Math.max(8, (avatarBox.width / roiBox.width) * ctxTargetW);
  const avRelH = Math.max(8, (avatarBox.height / roiBox.height) * ctxTargetH);

  const avThumb = await sharp(avatarBuf)
    .resize(150, 150, { fit: 'contain', background: { r: 10, g: 10, b: 14, alpha: 1 } })
    .png()
    .toBuffer();

  const banMeta = await sharp(bannerBuf).metadata();
  const banRawW = banMeta.width || 420;
  const banRawH = banMeta.height || 120;
  const banTargetW = Math.min(430, Math.max(240, banRawW));
  const banTargetH = Math.max(48, Math.min(150, Math.round((banTargetW / banRawW) * banRawH)));
  const banThumb = await sharp(bannerBuf)
    .resize(banTargetW, banTargetH, { fit: 'inside' })
    .png()
    .toBuffer();
  const banThumbMeta = await sharp(banThumb).metadata();
  const actualBanW = banThumbMeta.width || banTargetW;
  const actualBanH = banThumbMeta.height || banTargetH;

  const ctxTop = 44;
  const bottomRowTop = ctxTop + ctxTargetH + 48;
  const rowH = Math.max(150, actualBanH);
  const canvasH = bottomRowTop + rowH + 28;
  const ctxLeft = Math.round((canvasW - ctxTargetW) / 2);
  const avLeft = 36;
  const banLeft = 216;

  const boxX = Math.max(ctxLeft, Math.round(ctxLeft + avRelX));
  const boxY = Math.max(ctxTop, Math.round(ctxTop + avRelY));

  const labelSvg = Buffer.from(
    `<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#0b0b0f"/>
      <text x="${canvasW / 2}" y="27" fill="#ffffff" font-family="Arial, sans-serif" font-size="16" font-weight="bold" text-anchor="middle">1. PROFILE CARD CONTEXT (RED BOX MUST BE SMALL SQUARE AVATAR LEFT OF NAME)</text>
      <text x="${avLeft + 75}" y="${bottomRowTop - 12}" fill="#ffffff" font-family="Arial, sans-serif" font-size="15" font-weight="bold" text-anchor="middle">2. EXTRACTED AVATAR</text>
      <rect x="${avLeft - 3}" y="${bottomRowTop - 3}" width="156" height="156" fill="none" stroke="#dc143c" stroke-width="3"/>
      <text x="${banLeft + actualBanW / 2}" y="${bottomRowTop - 12}" fill="#ffffff" font-family="Arial, sans-serif" font-size="15" font-weight="bold" text-anchor="middle">3. PROFILE BANNER</text>
      <rect x="${banLeft - 3}" y="${bottomRowTop - 3}" width="${actualBanW + 6}" height="${actualBanH + 6}" fill="none" stroke="#3b82f6" stroke-width="3"/>
    </svg>`
  );

  const highlightSvg = Buffer.from(
    `<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">
      <rect x="${boxX}" y="${boxY}" width="${Math.round(avRelW)}" height="${Math.round(avRelH)}" fill="none" stroke="#ff1e42" stroke-width="4"/>
    </svg>`
  );

  const composite = await sharp(labelSvg)
    .composite([
      { input: ctxImage, left: ctxLeft, top: ctxTop },
      { input: highlightSvg, left: 0, top: 0 },
      { input: avThumb, left: avLeft, top: bottomRowTop },
      { input: banThumb, left: banLeft, top: bottomRowTop },
    ])
    .jpeg({ quality: 88 })
    .toBuffer();

  return `data:image/jpeg;base64,${composite.toString('base64')}`;
}

export async function extractAndVerifyFreeFireProfile(params: {
  imgBuffer: Buffer;
  groqApiKey: string;
  callVision?: VisionCallRunner;
  visionModels?: string[];
}): Promise<ExtractedProfileOutcome> {
  const { imgBuffer, groqApiKey } = params;
  const callVision: VisionCallRunner =
    params.callVision ||
    (async (args) =>
      callGroqChatCompletionsWithFallback({
        groqApiKey: args.groqApiKey,
        models: args.models,
        perAttemptTimeoutMs: args.perAttemptTimeoutMs,
        buildBody: args.buildBody,
      }));

  const { data: normBuf, info } = await sharp(imgBuffer)
    .rotate()
    .png({ compressionLevel: 1 })
    .toBuffer({ resolveWithObject: true });

  const dims: ImageDimensions = {
    width: info.width || 1,
    height: info.height || 1,
  };

  const fullJpeg = await encodeJpegWithinLimit(sharp(normBuf), 185000);
  const models = params.visionModels || (await resolveVerifiedGroqVisionModels(groqApiKey));

  const runStage1 = async (isRetry = false) => {
    return await callVision({
      groqApiKey,
      models,
      perAttemptTimeoutMs: 16000,
      buildBody: (useJsonFormat) => ({
        temperature: 0,
        max_tokens: 900,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text:
                  (isRetry
                    ? 'URGENT RETRY: Previous pass did not accurately locate the small square profile avatar left of the player name. Inspect the upper-right (or upper) Free Fire player info panel carefully.\n'
                    : 'Analyze this Free Fire / Free Fire MAX player profile screenshot (landscape or portrait, any resolution). Extract OCR player fields and exact UI coordinates.\n') +
                  'CRITICAL FREE FIRE UI LAYOUT RULES:\n' +
                  '1. "headerPanelBox": The player information panel/card (typically TOP-RIGHT in landscape screenshots, or upper profile card in portrait screenshots) containing the player name, level (Lv.XX), UID, and banner.\n' +
                  '2. "nicknameBox": Tight bounding box around ONLY the player name / IGN text inside "headerPanelBox".\n' +
                  '3. "avatarBox": Tight JSON bounding box {"x":0.0,"y":0.0,"width":0.0,"height":0.0} (normalized 0..1 or 0..100 or 0..1000) around ONLY the SMALL SQUARE profile avatar picture with its decorative border located inside the player info panel IMMEDIATELY TO THE LEFT of "nicknameBox" (and above or beside player level Lv.XX — include the full square frame even if Lv.XX slightly overlaps the bottom corner). Keep the complete decorative square frame intact.\n' +
                  '4. "bannerBox": Tight bounding box around the wide horizontal nameplate banner strip in the player info card.\n' +
                  '5. "characterBox": The LARGE central 3D character standing in the middle/left — NEVER confuse with avatarBox! Also NEVER select pet, guild logo, rank tier badge, weapon image, or background artwork as avatarBox.\n' +
                  '6. "totalGlory": Total Glory / Guild Glory numeric score if visible on screen (else null).\n' +
                  'Return STRICT JSON: { "isFreeFireProfile": boolean, "ign": string|null, "uid": string|null, "level": number|null, "totalGlory": number|null, "characterBox": box|null, "headerPanelBox": box|null, "nicknameBox": box|null, "avatarBox": box|null, "bannerBox": box|null, "avatarConfidence": number, "otherDetails": { "guildName": string|null, "likes": number|null, "totalGlory": number|null, "rank": string|null, "signature": string|null, "extraInfo": string|null }, "clarityReason": string|null, "certain": boolean }.',
              },
              {
                type: 'image_url',
                image_url: { url: fullJpeg.dataUrl },
              },
            ],
          },
        ],
        ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
      }),
    });
  };

  // Stage 1 (Attempt 1 + single automatic retry if missing avatar coordinates)
  let stage1 = await runStage1(false);
  let parsed1 = extractJsonFromModelText(stage1.content || '{}');

  let coarseAvatarRaw = parseRawBoundingBox(parsed1.avatarBox, dims, { isSquareHint: true });
  let coarseBannerRaw = parseRawBoundingBox(parsed1.bannerBox, dims);

  if (!coarseAvatarRaw) {
    try {
      stage1 = await runStage1(true);
      parsed1 = extractJsonFromModelText(stage1.content || '{}');
      coarseAvatarRaw = parseRawBoundingBox(parsed1.avatarBox, dims, { isSquareHint: true });
      coarseBannerRaw = parseRawBoundingBox(parsed1.bannerBox, dims);
    } catch {
      // ignore retry exception
    }
  }

  const isFreeFireProfile =
    parsed1.isFreeFireProfile === undefined ? true : Boolean(parsed1.isFreeFireProfile);
  const rawIgn = typeof parsed1.ign === 'string' ? parsed1.ign.trim().slice(0, 64) : '';
  const rawUid =
    typeof parsed1.uid === 'string' || typeof parsed1.uid === 'number'
      ? String(parsed1.uid).replace(/\D/g, '').trim().slice(0, 32)
      : '';
  const rawLevel =
    typeof parsed1.level === 'number' &&
    Number.isFinite(parsed1.level) &&
    parsed1.level >= 1 &&
    parsed1.level <= 200
      ? Math.round(parsed1.level)
      : typeof parsed1.level === 'string' && /^\d{1,3}$/.test(parsed1.level.trim())
        ? Number(parsed1.level.trim())
        : null;

  const ignValid =
    rawIgn.length >= 1 &&
    ![
      'unable to detect',
      'not detected',
      'not visible',
      'unknown',
      'n/a',
      'null',
      'none',
    ].includes(rawIgn.toLowerCase());
  const uidValid = rawUid.length >= 5 && rawUid.length <= 15;
  const otherDetails = parseOtherDetails(parsed1.otherDetails, parsed1.totalGlory ?? parsed1.glory);
  const totalGlory = otherDetails?.totalGlory ?? null;

  if (!isFreeFireProfile || !ignValid || !uidValid) {
    return {
      ign: ignValid ? rawIgn : null,
      uid: uidValid ? rawUid : null,
      level: rawLevel,
      totalGlory,
      avatarBox: null,
      bannerBox: null,
      croppedAvatarDataUrl: null,
      croppedBannerDataUrl: null,
      avatarWidth: null,
      avatarHeight: null,
      bannerWidth: null,
      bannerHeight: null,
      otherDetails,
      isFreeFireProfile,
      clarityReason:
        cleanOptionalText(parsed1.clarityReason, 220) ||
        (!isFreeFireProfile
          ? 'This image does not appear to be a Free Fire player profile screen.'
          : 'Your Free Fire player name or numeric UID could not be read clearly. Please upload a clearer Free Fire profile screenshot.'),
      certain: false,
      modelUsed: `${stage1.modelUsed}#v5`,
    };
  }

  const characterBox = parseRawBoundingBox(parsed1.characterBox, dims);
  const headerPanelBox = parseRawBoundingBox(parsed1.headerPanelBox, dims);
  let nicknameBox = parseRawBoundingBox(parsed1.nicknameBox, dims);
  const stage1Conf = parseConfidenceValue(parsed1.avatarConfidence);

  const stage1AvatarCheck = validateAvatarBoxGeometry(coarseAvatarRaw, dims, {
    characterBox,
    headerPanelBox,
    nicknameBox,
    bannerBox: coarseBannerRaw,
  });
  const stage1BannerCheck = validateBannerBoxGeometry(
    coarseBannerRaw,
    dims,
    stage1AvatarCheck.box || coarseAvatarRaw,
    characterBox
  );

  let finalAvatarBox: BoundingBoxPercent | null = stage1AvatarCheck.box;
  let finalBannerBox: BoundingBoxPercent | null = stage1BannerCheck.box;
  let avatarRejectReason = stage1AvatarCheck.reason;
  let bannerRejectReason = stage1BannerCheck.reason;
  let activeModelUsed = stage1.modelUsed;
  let refinedConfidence = stage1Conf;

  const isLandscape = dims.width >= dims.height;
  const defaultHeaderRoi: BoundingBoxPercent = isLandscape
    ? { x: 35, y: 0, width: 65, height: 55 }
    : { x: 0, y: 0, width: 100, height: 70 };

  const roiBox =
    buildHeaderRoiBox([
      headerPanelBox,
      coarseBannerRaw,
      nicknameBox,
      stage1AvatarCheck.box,
      coarseAvatarRaw,
    ]) || defaultHeaderRoi;

  // Stage 2: High-res zoomed inspection inside the profile information panel
  {
    const roiLeft = Math.max(0, Math.round((roiBox.x / 100) * dims.width));
    const roiTop = Math.max(0, Math.round((roiBox.y / 100) * dims.height));
    const roiW = Math.max(
      40,
      Math.min(dims.width - roiLeft, Math.round((roiBox.width / 100) * dims.width))
    );
    const roiH = Math.max(
      30,
      Math.min(dims.height - roiTop, Math.round((roiBox.height / 100) * dims.height))
    );

    const roiUpscaleW = Math.min(1152, Math.max(800, roiW * 2));
    const roiUpscaleH = Math.max(140, Math.round((roiUpscaleW / roiW) * roiH));
    const roiDims: ImageDimensions = { width: roiUpscaleW, height: roiUpscaleH };
    const roiPipeline = sharp(normBuf)
      .extract({ left: roiLeft, top: roiTop, width: roiW, height: roiH })
      .resize(roiUpscaleW, roiUpscaleH, { fit: 'fill', kernel: sharp.kernel.lanczos3 });
    const roiJpeg = await encodeJpegWithinLimit(roiPipeline, 150000);

    try {
      const stage2 = await callVision({
        groqApiKey,
        models,
        perAttemptTimeoutMs: 14000,
        buildBody: (useJsonFormat) => ({
          temperature: 0,
          max_tokens: 520,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text:
                    `Zoomed Free Fire profile header panel for Player "${rawIgn}" (UID: ${rawUid}).\n` +
                    'Return tight bounding boxes in 0-100% coordinates relative to THIS zoomed crop:\n' +
                    `- "nicknameBox": box around player name "${rawIgn}".\n` +
                    '- "avatarBox": box around ONLY the COMPLETE SMALL SQUARE profile avatar with its decorative border located IMMEDIATELY TO THE LEFT of the player name (do NOT crop its decorative border, do NOT select rank badge, guild emblem, or central character).\n' +
                    '- "bannerBox": box around the wide horizontal nameplate banner strip behind/around the nickname.\n' +
                    '- "avatarConfidence": number between 0.0 and 1.0.\n' +
                    'Return STRICT JSON: { "nicknameBox": box|null, "avatarBox": box|null, "bannerBox": box|null, "avatarConfidence": number }',
                },
                {
                  type: 'image_url',
                  image_url: { url: roiJpeg.dataUrl },
                },
              ],
            },
          ],
          ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
        }),
      });

      activeModelUsed = stage2.modelUsed || activeModelUsed;
      const parsed2 = extractJsonFromModelText(stage2.content || '{}');
      const stage2Conf = parseConfidenceValue(parsed2.avatarConfidence);
      if (stage2Conf !== null) {
        refinedConfidence = stage2Conf;
      }

      const subNickname = parseRawBoundingBox(parsed2.nicknameBox, roiDims);
      const mappedNickname = subNickname ? mapSubBoxToOriginal(subNickname, roiBox) : null;
      if (mappedNickname) {
        nicknameBox = mappedNickname;
      }

      const subAvatar = parseRawBoundingBox(parsed2.avatarBox, roiDims, { isSquareHint: true });
      const subBanner = parseRawBoundingBox(parsed2.bannerBox, roiDims);

      const mappedBanner = subBanner ? mapSubBoxToOriginal(subBanner, roiBox) : null;
      const mappedAvatar = subAvatar ? mapSubBoxToOriginal(subAvatar, roiBox) : null;

      const refinedBannerCandidate = validateBannerBoxGeometry(
        mappedBanner,
        dims,
        mappedAvatar || finalAvatarBox,
        characterBox
      );
      const refinedAvatarCheck = validateAvatarBoxGeometry(mappedAvatar, dims, {
        characterBox,
        headerPanelBox,
        nicknameBox,
        bannerBox: refinedBannerCandidate.box || finalBannerBox,
      });

      if (refinedAvatarCheck.valid && refinedAvatarCheck.box) {
        finalAvatarBox = refinedAvatarCheck.box;
        avatarRejectReason = undefined;
      } else if (mappedAvatar) {
        avatarRejectReason = refinedAvatarCheck.reason || avatarRejectReason;
      }

      if (refinedBannerCandidate.valid && refinedBannerCandidate.box) {
        finalBannerBox = refinedBannerCandidate.box;
        bannerRejectReason = undefined;
      } else if (mappedBanner) {
        bannerRejectReason = refinedBannerCandidate.reason || bannerRejectReason;
      }
    } catch {
      // Stage 2 refinement non-fatal if stage 1 was valid
    }
  }

  // Dynamic Pixel CV Square Avatar Locator & Border Refiner:
  // Recovers avatarBox if Vision missed or mis-sized it, or snaps to the exact decorative square border
  let cvVerified = false;
  try {
    const cvCandidate = await locateOrRefineSquareAvatarWithPixels(normBuf, dims, {
      avatarBoxHint: finalAvatarBox || coarseAvatarRaw,
      nicknameBox,
      bannerBox: finalBannerBox || coarseBannerRaw,
      headerPanelBox,
      characterBox,
    });
    if (cvCandidate && cvCandidate.box) {
      if (!finalAvatarBox) {
        finalAvatarBox = cvCandidate.box;
        avatarRejectReason = undefined;
        cvVerified = true;
        if (refinedConfidence === null || refinedConfidence < 0.65) {
          refinedConfidence = 0.78;
        }
      } else {
        const iouWithVision = computeBoxIoU(finalAvatarBox, cvCandidate.box);
        if (iouWithVision >= 0.35 || (refinedConfidence !== null && refinedConfidence < 0.72 && cvCandidate.score >= 30)) {
          finalAvatarBox = cvCandidate.box;
          avatarRejectReason = undefined;
          cvVerified = true;
        }
      }
    }
  } catch {
    // Non-fatal CV fallback
  }

  const finalAvatarVerified = validateAvatarBoxGeometry(finalAvatarBox, dims, {
    characterBox,
    headerPanelBox,
    nicknameBox,
    bannerBox: finalBannerBox,
  });

  if (refinedConfidence !== null && refinedConfidence < 0.45 && !cvVerified) {
    return {
      ign: rawIgn,
      uid: rawUid,
      level: rawLevel,
      totalGlory,
      avatarBox: null,
      bannerBox: finalBannerBox || null,
      croppedAvatarDataUrl: null,
      croppedBannerDataUrl: null,
      avatarWidth: null,
      avatarHeight: null,
      bannerWidth: null,
      bannerHeight: null,
      otherDetails,
      isFreeFireProfile: true,
      clarityReason:
        'Avatar detection confidence was too low. Please upload a clearer Free Fire profile screenshot showing your info card and the small square avatar left of your name.',
      certain: false,
      modelUsed: `${activeModelUsed}#v5`,
    };
  }

  // Fallback horizontal banner strip computed in PIXEL space (portrait & landscape safe) anchored to verified avatar & nickname
  if (!finalBannerBox && finalAvatarVerified.valid && finalAvatarVerified.box) {
    const av = finalAvatarVerified.box;
    const avPxX = (av.x / 100) * dims.width;
    const avPxY = (av.y / 100) * dims.height;
    const avPxW = Math.max(12, (av.width / 100) * dims.width);
    const avPxH = Math.max(12, (av.height / 100) * dims.height);

    const banPxX = headerPanelBox && headerPanelBox.width >= av.width * 1.4
      ? Math.max(0, Math.round((headerPanelBox.x / 100) * dims.width))
      : Math.max(0, Math.round(avPxX - avPxW * 0.12));
    const banPxY = Math.max(0, Math.round(avPxY - avPxH * 0.08));
    const banPxH = Math.max(24, Math.min(dims.height - banPxY, Math.round(avPxH * 1.24)));

    const nickRightPx = nicknameBox ? ((nicknameBox.x + nicknameBox.width) / 100) * dims.width + avPxW * 1.2 : 0;
    const panelRightPx = headerPanelBox && headerPanelBox.width >= av.width * 1.4
      ? ((headerPanelBox.x + headerPanelBox.width) / 100) * dims.width
      : 0;
    const minBanPxW = Math.max(Math.round(banPxH * 2.15), Math.round(avPxW * 2.4));
    const desiredRightPx = Math.max(
      banPxX + minBanPxW,
      nickRightPx,
      panelRightPx,
      avPxX + avPxW * 3.6
    );
    const maxAllowedRightPx = Math.min(dims.width * 0.99, banPxX + dims.width * 0.62);
    const finalRightPx = Math.min(maxAllowedRightPx, desiredRightPx);
    const banPxW = Math.max(minBanPxW, Math.min(dims.width - banPxX, Math.round(finalRightPx - banPxX)));

    const headerFallback: BoundingBoxPercent = {
      x: Number(((banPxX / dims.width) * 100).toFixed(2)),
      y: Number(((banPxY / dims.height) * 100).toFixed(2)),
      width: Number(Math.min(100 - (banPxX / dims.width) * 100, (banPxW / dims.width) * 100).toFixed(2)),
      height: Number(Math.min(100 - (banPxY / dims.height) * 100, (banPxH / dims.height) * 100).toFixed(2)),
    };

    const fallbackBannerCheck = validateBannerBoxGeometry(
      headerFallback,
      dims,
      finalAvatarVerified.box,
      characterBox
    );
    if (fallbackBannerCheck.valid && fallbackBannerCheck.box) {
      finalBannerBox = fallbackBannerCheck.box;
    }
  }

  const finalBannerVerified = validateBannerBoxGeometry(
    finalBannerBox,
    dims,
    finalAvatarVerified.box,
    characterBox
  );

  if (!finalAvatarVerified.valid || !finalAvatarVerified.box) {
    return {
      ign: rawIgn,
      uid: rawUid,
      level: rawLevel,
      totalGlory,
      avatarBox: null,
      bannerBox: finalBannerVerified.box || null,
      croppedAvatarDataUrl: null,
      croppedBannerDataUrl: null,
      avatarWidth: null,
      avatarHeight: null,
      bannerWidth: null,
      bannerHeight: null,
      otherDetails,
      isFreeFireProfile: true,
      clarityReason:
        finalAvatarVerified.reason ||
        avatarRejectReason ||
        'Could not locate the small square avatar left of your player name. Use Select Avatar Manually or upload a clearer screenshot.',
      certain: false,
      modelUsed: `${activeModelUsed}#v5`,
    };
  }

  if (!finalBannerVerified.valid || !finalBannerVerified.box) {
    return {
      ign: rawIgn,
      uid: rawUid,
      level: rawLevel,
      totalGlory,
      avatarBox: finalAvatarVerified.box,
      bannerBox: null,
      croppedAvatarDataUrl: null,
      croppedBannerDataUrl: null,
      avatarWidth: null,
      avatarHeight: null,
      bannerWidth: null,
      bannerHeight: null,
      otherDetails,
      isFreeFireProfile: true,
      clarityReason:
        finalBannerVerified.reason ||
        bannerRejectReason ||
        'Could not isolate the profile info banner around your avatar. Use Select Avatar Manually or upload a clearer screenshot.',
      certain: false,
      modelUsed: `${activeModelUsed}#v5`,
    };
  }

  const normalizedAvatarBox = normalizeSquareAvatarBox(finalAvatarVerified.box, dims, 0.05);
  const crops = await cropValidatedRegionsWithSharp(
    normBuf,
    dims,
    finalAvatarVerified.box,
    finalBannerVerified.box
  );

  if (!crops.avatar || !crops.banner) {
    return {
      ign: rawIgn,
      uid: rawUid,
      level: rawLevel,
      totalGlory,
      avatarBox: normalizedAvatarBox,
      bannerBox: finalBannerVerified.box,
      croppedAvatarDataUrl: crops.avatar?.dataUrl || null,
      croppedBannerDataUrl: crops.banner?.dataUrl || null,
      avatarWidth: crops.avatar?.width || null,
      avatarHeight: crops.avatar?.height || null,
      bannerWidth: crops.banner?.width || null,
      bannerHeight: crops.banner?.height || null,
      otherDetails,
      isFreeFireProfile: true,
      clarityReason: !crops.avatar
        ? 'Extracted avatar crop was blank or invalid. Please adjust manually or upload another screenshot.'
        : 'Extracted profile banner crop was invalid.',
      certain: false,
      modelUsed: `${activeModelUsed}#v5`,
    };
  }

  const verificationComposite = await buildDualCropVerificationImage({
    normBuf,
    dims,
    roiBox,
    avatarBox: normalizedAvatarBox,
    avatarBuf: crops.avatar.buffer,
    bannerBuf: crops.banner.buffer,
  });

  let avatarValidVisual = true;
  let isLeftOfPlayerName = true;
  let bannerValidVisual = true;
  let distinctVisual = true;
  let visualReason: string | null = null;

  try {
    const verifyResp = await callVision({
      groqApiKey,
      models,
      perAttemptTimeoutMs: 14000,
      buildBody: (useJsonFormat) => ({
        temperature: 0,
        max_tokens: 300,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text:
                  `Verify the avatar extraction for Free Fire Player "${rawIgn}" (UID: ${rawUid}):\n` +
                  '- "1. PROFILE CARD CONTEXT": Does the RED BOX highlight ONLY the small square avatar icon immediately to the LEFT of the player name?\n' +
                  '- "2. EXTRACTED AVATAR": Must show that square profile avatar icon with its decorative frame (a small Lv.XX corner badge overlapping the bottom edge is normal in Free Fire MAX and is STILL valid). Set "avatarIsValidSquareIcon": false ONLY if it shows the large standing central 3D character, pet, guild logo, rank tier icon alone, banner text only, or blank background.\n' +
                  '- "3. PROFILE BANNER": Wide horizontal nameplate banner strip.\n' +
                  'Return STRICT JSON: { "isLeftOfPlayerName": boolean, "avatarIsValidSquareIcon": boolean, "bannerIsValidWideStrip": boolean, "cropsAreDistinct": boolean, "reason": string|null }',
              },
              {
                type: 'image_url',
                image_url: { url: verificationComposite },
              },
            ],
          },
        ],
        ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
      }),
    });

    const parsedVerify = extractJsonFromModelText(verifyResp.content || '{}');
    isLeftOfPlayerName =
      parsedVerify.isLeftOfPlayerName === undefined
        ? true
        : Boolean(parsedVerify.isLeftOfPlayerName);
    avatarValidVisual =
      parsedVerify.avatarIsValidSquareIcon === undefined
        ? true
        : Boolean(parsedVerify.avatarIsValidSquareIcon);
    bannerValidVisual =
      parsedVerify.bannerIsValidWideStrip === undefined
        ? true
        : Boolean(parsedVerify.bannerIsValidWideStrip);
    distinctVisual =
      parsedVerify.cropsAreDistinct === undefined ? true : Boolean(parsedVerify.cropsAreDistinct);
    visualReason = cleanOptionalText(parsedVerify.reason, 220);
  } catch {
    // Non-fatal if visual verification API call times out
  }

  if (!isLeftOfPlayerName || !avatarValidVisual || !bannerValidVisual || !distinctVisual) {
    const rejectReason =
      visualReason ||
      (!isLeftOfPlayerName
        ? 'Avatar validation failed: highlighted square was not immediately to the left of your player name.'
        : !avatarValidVisual
          ? 'Avatar validation failed: extracted crop was not the small square profile avatar.'
          : 'Banner validation failed.');

    return {
      ign: rawIgn,
      uid: rawUid,
      level: rawLevel,
      totalGlory,
      avatarBox: normalizedAvatarBox,
      bannerBox: finalBannerVerified.box,
      croppedAvatarDataUrl: null,
      croppedBannerDataUrl: null,
      avatarWidth: null,
      avatarHeight: null,
      bannerWidth: null,
      bannerHeight: null,
      otherDetails,
      isFreeFireProfile: true,
      clarityReason: `${rejectReason} Adjust using Select Avatar Manually or upload a clearer screenshot.`,
      certain: false,
      modelUsed: `${activeModelUsed}#v5`,
    };
  }

  return {
    ign: rawIgn,
    uid: rawUid,
    level: rawLevel,
    totalGlory,
    avatarBox: normalizedAvatarBox,
    bannerBox: finalBannerVerified.box,
    croppedAvatarDataUrl: crops.avatar.dataUrl,
    croppedBannerDataUrl: crops.banner.dataUrl,
    avatarWidth: crops.avatar.width,
    avatarHeight: crops.avatar.height,
    bannerWidth: crops.banner.width,
    bannerHeight: crops.banner.height,
    otherDetails,
    isFreeFireProfile: true,
    clarityReason: null,
    certain: true,
    modelUsed: `${activeModelUsed}#v5`,
  };
}

export { GroqApiError, ImageValidationError };
