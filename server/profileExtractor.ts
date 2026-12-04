import sharp from 'sharp';
import {
  GroqApiError,
  ImageValidationError,
  callGroqChatCompletionsWithFallback,
  extractJsonFromModelText,
  resolveVerifiedGroqVisionModels,
  validateUploadedImagePayload,
} from './ownerAiCommands.ts';
import {
  buildHeaderRoiBox,
  mapSubBoxToOriginal,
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
}

export interface ExtractedProfileOutcome {
  ign: string | null;
  uid: string | null;
  level: number | null;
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

  if (!isFirebaseStorageApi && !isDirectBucketHost) {
    throw new ImageValidationError(
      'Saved screenshot URL is not from the authorized PRIME FLICK Firebase Storage bucket.'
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
        `Unable to download saved screenshot from Firebase Storage (HTTP ${resp.status}).`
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

function parseOtherDetails(raw: unknown): ProfileOtherDetails | null {
  if (!raw || typeof raw !== 'object') return null;
  const od = raw as Record<string, unknown>;
  const guildName = cleanOptionalText(od.guildName, 64);
  const likes =
    typeof od.likes === 'number' && Number.isFinite(od.likes) && od.likes >= 0
      ? Math.round(od.likes)
      : typeof od.likes === 'string' && /^\d{1,9}$/.test(od.likes.replace(/,/g, '').trim())
        ? Number(od.likes.replace(/,/g, '').trim())
        : null;
  const rank = cleanOptionalText(od.rank, 64);
  const signature = cleanOptionalText(od.signature, 160);
  const extraInfo = cleanOptionalText(od.extraInfo, 180);

  if (!guildName && likes === null && !rank && !signature && !extraInfo) {
    return null;
  }
  return { guildName, likes, rank, signature, extraInfo };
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
  // 1. Crop square centered avatar without stretching with small safe margin
  const rawAvX = Math.max(0, Math.round((avatarBox.x / 100) * dims.width));
  const rawAvY = Math.max(0, Math.round((avatarBox.y / 100) * dims.height));
  const rawAvW = Math.max(1, Math.min(dims.width - rawAvX, Math.round((avatarBox.width / 100) * dims.width)));
  const rawAvH = Math.max(1, Math.min(dims.height - rawAvY, Math.round((avatarBox.height / 100) * dims.height)));

  const avSide = Math.max(20, Math.min(rawAvW, rawAvH));
  const avCx = rawAvX + rawAvW / 2;
  const avCy = rawAvY + rawAvH / 2;
  const avLeft = Math.max(0, Math.min(dims.width - avSide, Math.round(avCx - avSide / 2)));
  const avTop = Math.max(0, Math.min(dims.height - avSide, Math.round(avCy - avSide / 2)));

  let avatarOut: { buffer: Buffer; dataUrl: string; width: number; height: number } | null = null;
  const avExtract = sharp(normBuf).extract({
    left: avLeft,
    top: avTop,
    width: avSide,
    height: avSide,
  });
  const avTargetSize = Math.min(220, Math.max(128, avSide));
  const avResized = avExtract.resize(avTargetSize, avTargetSize, {
    fit: 'cover',
    kernel: sharp.kernel.lanczos3,
  });
  const avEncoded = await encodeJpegWithinLimit(avResized, 65000);
  if (await hasVisibleDetailSharp(avEncoded.buffer)) {
    avatarOut = {
      buffer: avEncoded.buffer,
      dataUrl: avEncoded.dataUrl,
      width: avTargetSize,
      height: avTargetSize,
    };
  }

  // 2. Crop wide horizontal profile banner preserving natural aspect ratio
  const banLeft = Math.max(0, Math.round((bannerBox.x / 100) * dims.width));
  const banTop = Math.max(0, Math.round((bannerBox.y / 100) * dims.height));
  const banW = Math.max(1, Math.min(dims.width - banLeft, Math.round((bannerBox.width / 100) * dims.width)));
  const banH = Math.max(1, Math.min(dims.height - banTop, Math.round((bannerBox.height / 100) * dims.height)));

  let bannerOut: { buffer: Buffer; dataUrl: string; width: number; height: number } | null = null;
  if (banW >= 45 && banH >= 16 && banW >= banH * 1.25) {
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
      fit: 'fill',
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

async function buildDualCropVerificationImage(
  avatarBuf: Buffer,
  bannerBuf: Buffer
): Promise<string> {
  const canvasW = 640;
  const avThumb = await sharp(avatarBuf).resize(150, 150, { fit: 'contain' }).png().toBuffer();
  const banMeta = await sharp(bannerBuf).metadata();
  const banRawW = banMeta.width || 480;
  const banRawH = banMeta.height || 140;
  const banTargetW = Math.min(580, Math.max(280, banRawW));
  const banTargetH = Math.max(48, Math.round((banTargetW / banRawW) * banRawH));
  const banThumb = await sharp(bannerBuf)
    .resize(banTargetW, banTargetH, { fit: 'inside' })
    .png()
    .toBuffer();
  const banThumbMeta = await sharp(banThumb).metadata();
  const actualBanW = banThumbMeta.width || banTargetW;
  const actualBanH = banThumbMeta.height || banTargetH;

  const canvasH = 50 + 150 + 54 + actualBanH + 28;
  const avLeft = Math.round((canvasW - 150) / 2);
  const banLeft = Math.round((canvasW - actualBanW) / 2);
  const banTop = 50 + 150 + 46;

  const labelSvg = Buffer.from(
    `<svg width="${canvasW}" height="${canvasH}" xmlns="http://www.w3.org/2000/svg">
      <rect width="100%" height="100%" fill="#0d0d10"/>
      <text x="${canvasW / 2}" y="30" fill="#ffffff" font-family="Arial, sans-serif" font-size="18" font-weight="bold" text-anchor="middle">1. AVATAR (MUST BE ONLY SMALL SQUARE ICON)</text>
      <rect x="${avLeft - 3}" y="47" width="156" height="156" fill="none" stroke="#dc143c" stroke-width="3"/>
      <text x="${canvasW / 2}" y="${banTop - 14}" fill="#ffffff" font-family="Arial, sans-serif" font-size="18" font-weight="bold" text-anchor="middle">2. PROFILE BANNER (MUST BE WIDE HORIZONTAL BANNER)</text>
      <rect x="${banLeft - 3}" y="${banTop - 3}" width="${actualBanW + 6}" height="${actualBanH + 6}" fill="none" stroke="#3b82f6" stroke-width="3"/>
    </svg>`
  );

  const composite = await sharp(labelSvg)
    .composite([
      { input: avThumb, left: avLeft, top: 50 },
      { input: banThumb, left: banLeft, top: banTop },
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
        max_tokens: 850,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text:
                  (isRetry
                    ? 'URGENT RETRY: Previous extraction failed to locate valid avatar coordinates. You MUST identify the small square profile icon beside the nickname in the upper-right panel.\n'
                    : 'Analyze this Free Fire / Free Fire MAX player profile screenshot. Extract ONLY clearly visible details.\n') +
                  'CRITICAL LAYOUT RULES:\n' +
                  '1. "characterBox": The LARGE standing 3D character in the center/left — NEVER THE AVATAR.\n' +
                  '2. "headerPanelBox": Upper-right profile card containing banner and nickname.\n' +
                  '3. "avatarBox": Tight JSON bounding box {"x":0.0,"y":0.0,"width":0.0,"height":0.0} (normalized 0 to 1 or 0 to 100 relative to original image) around ONLY the SMALL SQUARE profile icon next to the nickname.\n' +
                  '4. "bannerBox": Tight JSON bounding box around the WIDE HORIZONTAL profile banner strip in the header.\n' +
                  'Return STRICT JSON with keys: "isFreeFireProfile", "ign", "uid", "level", "characterBox", "headerPanelBox", "nicknameBox", "avatarBox", "bannerBox", "otherDetails", "clarityReason", "certain".',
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

  // Attempt 1
  let stage1 = await runStage1(false);
  let parsed1 = extractJsonFromModelText(stage1.content || '{}');

  let coarseAvatarRaw = parseRawBoundingBox(parsed1.avatarBox, dims);
  let coarseBannerRaw = parseRawBoundingBox(parsed1.bannerBox, dims);

  // If avatar coordinates were missing or invalid on attempt 1, retry once with explicit prompt instruction
  if (!coarseAvatarRaw) {
    try {
      stage1 = await runStage1(true);
      parsed1 = extractJsonFromModelText(stage1.content || '{}');
      coarseAvatarRaw = parseRawBoundingBox(parsed1.avatarBox, dims);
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
  const otherDetails = parseOtherDetails(parsed1.otherDetails);

  if (!isFreeFireProfile || !ignValid || !uidValid) {
    return {
      ign: ignValid ? rawIgn : null,
      uid: uidValid ? rawUid : null,
      level: rawLevel,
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
          : 'Your Free Fire nickname or numeric UID is unclear. Please upload a clearer Free Fire profile screenshot.'),
      certain: false,
      modelUsed: `${stage1.modelUsed}#v3`,
    };
  }

  const characterBox = parseRawBoundingBox(parsed1.characterBox, dims);
  const headerPanelBox = parseRawBoundingBox(parsed1.headerPanelBox, dims);
  const nicknameBox = parseRawBoundingBox(parsed1.nicknameBox, dims);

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

  const roiBox = buildHeaderRoiBox([
    headerPanelBox,
    coarseBannerRaw,
    nicknameBox,
    stage1AvatarCheck.box,
    coarseAvatarRaw,
  ]) || { x: 32, y: 0, width: 68, height: 52 };

  if (roiBox) {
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

    const roiUpscaleW = Math.min(1100, Math.max(760, roiW * 2));
    const roiUpscaleH = Math.max(120, Math.round((roiUpscaleW / roiW) * roiH));
    const roiDims: ImageDimensions = { width: roiUpscaleW, height: roiUpscaleH };
    const roiPipeline = sharp(normBuf)
      .extract({ left: roiLeft, top: roiTop, width: roiW, height: roiH })
      .resize(roiUpscaleW, roiUpscaleH, { fit: 'fill', kernel: sharp.kernel.lanczos3 });
    const roiJpeg = await encodeJpegWithinLimit(roiPipeline, 145000);

    try {
      const stage2 = await callVision({
        groqApiKey,
        models,
        perAttemptTimeoutMs: 14000,
        buildBody: (useJsonFormat) => ({
          temperature: 0,
          max_tokens: 450,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text:
                    `Zoomed-in profile header for "${rawIgn}" (${rawUid}). Locate avatarBox (small square icon beside nickname) and bannerBox (wide horizontal banner strip) in 0-100% coordinates relative to this zoomed crop.\n` +
                    'Return STRICT JSON: { "avatarBox": {"x":n,"y":n,"width":n,"height":n}|null, "bannerBox": {"x":n,"y":n,"width":n,"height":n}|null }',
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
      const subAvatar = parseRawBoundingBox(parsed2.avatarBox, roiDims);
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

  const finalAvatarVerified = validateAvatarBoxGeometry(finalAvatarBox, dims, {
    characterBox,
    headerPanelBox,
    nicknameBox,
    bannerBox: finalBannerBox,
  });

  // Fallback horizontal banner candidate near verified avatar or headerPanelBox if banner wasn't isolated separately
  if (!finalBannerBox && finalAvatarVerified.valid && finalAvatarVerified.box) {
    const av = finalAvatarVerified.box;
    const headerFallback: BoundingBoxPercent | null =
      headerPanelBox && headerPanelBox.width >= av.width * 1.4
        ? {
            x: headerPanelBox.x,
            y: Math.max(0, Math.min(av.y, headerPanelBox.y)),
            width: Math.min(55, headerPanelBox.width),
            height: Math.min(26, Math.max(12, av.height * 1.35)),
          }
        : {
            x: Math.max(0, av.x - 1),
            y: Math.max(0, av.y - 1),
            width: Math.min(45, Math.max(av.width * 3.2, 100 - av.x)),
            height: Math.min(24, Math.max(10, av.height * 1.25)),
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
        'Avatar coordinates were missing or invalid. Please select your avatar manually using the crop selector below.',
      certain: false,
      modelUsed: `${activeModelUsed}#v3`,
    };
  }

  if (!finalBannerVerified.valid || !finalBannerVerified.box) {
    return {
      ign: rawIgn,
      uid: rawUid,
      level: rawLevel,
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
        'Could not isolate the wide horizontal profile banner separately from the avatar. Please select your avatar manually or upload a clearer screenshot.',
      certain: false,
      modelUsed: `${activeModelUsed}#v3`,
    };
  }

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
      avatarBox: finalAvatarVerified.box,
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
        ? 'Extracted avatar crop was blank or invalid. Please select your avatar manually.'
        : 'Extracted profile banner crop was invalid.',
      certain: false,
      modelUsed: `${activeModelUsed}#v3`,
    };
  }

  const verificationComposite = await buildDualCropVerificationImage(
    crops.avatar.buffer,
    crops.banner.buffer
  );

  let avatarValidVisual = true;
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
        max_tokens: 260,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'text',
                text:
                  'Verify the two labelled crops:\n' +
                  '- "1. AVATAR": Must show ONLY the small square profile icon. Return "avatarIsValidSquareIcon": false if it shows standing character, torso, or wide banner.\n' +
                  '- "2. PROFILE BANNER": Must show wide horizontal banner. Return "bannerIsValidWideStrip": false if it shows square icon or standing character.\n' +
                  'Return STRICT JSON: { "avatarIsValidSquareIcon": boolean, "bannerIsValidWideStrip": boolean, "cropsAreDistinct": boolean, "reason": string|null }',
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

  if (!avatarValidVisual || !bannerValidVisual || !distinctVisual) {
    const rejectReason =
      visualReason ||
      (!avatarValidVisual
        ? 'Avatar validation failed: extracted crop did not contain only the small square profile icon.'
        : 'Banner validation failed.');

    return {
      ign: rawIgn,
      uid: rawUid,
      level: rawLevel,
      avatarBox: finalAvatarVerified.box,
      bannerBox: finalBannerVerified.box,
      croppedAvatarDataUrl: null,
      croppedBannerDataUrl: null,
      avatarWidth: null,
      avatarHeight: null,
      bannerWidth: null,
      bannerHeight: null,
      otherDetails,
      isFreeFireProfile: true,
      clarityReason: `${rejectReason} Please select your avatar manually using the crop selector below.`,
      certain: false,
      modelUsed: `${activeModelUsed}#v3`,
    };
  }

  return {
    ign: rawIgn,
    uid: rawUid,
    level: rawLevel,
    avatarBox: finalAvatarVerified.box,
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
    modelUsed: `${activeModelUsed}#v3`,
  };
}

export { GroqApiError, ImageValidationError };
