export interface BoundingBoxPercent {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ImageDimensions {
  width: number;
  height: number;
}

export interface AvatarSpatialContext {
  characterBox?: BoundingBoxPercent | null;
  headerPanelBox?: BoundingBoxPercent | null;
  nicknameBox?: BoundingBoxPercent | null;
  bannerBox?: BoundingBoxPercent | null;
}

export interface AvatarValidationResult {
  valid: boolean;
  box: BoundingBoxPercent | null;
  reason?: string;
}

export interface BannerValidationResult {
  valid: boolean;
  box: BoundingBoxPercent | null;
  reason?: string;
}

export function getImageDimensionsFromBuffer(
  buffer: Buffer,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp'
): ImageDimensions | null {
  try {
    if (mimeType === 'image/png') {
      if (buffer.length >= 24 && buffer.toString('ascii', 12, 16) === 'IHDR') {
        const width = buffer.readUInt32BE(16);
        const height = buffer.readUInt32BE(20);
        if (width > 0 && height > 0) return { width, height };
      }
      return null;
    }

    if (mimeType === 'image/jpeg') {
      let offset = 2;
      while (offset + 4 < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = buffer[offset + 1];
        if (
          marker === 0xd8 ||
          marker === 0xd9 ||
          marker === 0x01 ||
          (marker >= 0xd0 && marker <= 0xd7)
        ) {
          offset += 2;
          continue;
        }
        if (offset + 4 >= buffer.length) break;
        const segmentLength = buffer.readUInt16BE(offset + 2);
        if (segmentLength < 2) break;
        const isSof =
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf);
        if (isSof && offset + 9 <= buffer.length) {
          const height = buffer.readUInt16BE(offset + 5);
          const width = buffer.readUInt16BE(offset + 7);
          if (width > 0 && height > 0) return { width, height };
        }
        offset += 2 + segmentLength;
      }
      return null;
    }

    if (mimeType === 'image/webp') {
      if (buffer.length >= 30 && buffer.toString('ascii', 12, 16) === 'VP8X') {
        const width = 1 + buffer.readUIntLE(24, 3);
        const height = 1 + buffer.readUIntLE(27, 3);
        if (width > 0 && height > 0) return { width, height };
      }
      if (buffer.length >= 30 && buffer.toString('ascii', 12, 16) === 'VP8 ') {
        const width = buffer.readUInt16LE(26) & 0x3fff;
        const height = buffer.readUInt16LE(28) & 0x3fff;
        if (width > 0 && height > 0) return { width, height };
      }
      if (buffer.length >= 25 && buffer.toString('ascii', 12, 16) === 'VP8L') {
        const bits = buffer.readUInt32LE(21);
        const width = (bits & 0x3fff) + 1;
        const height = ((bits >> 14) & 0x3fff) + 1;
        if (width > 0 && height > 0) return { width, height };
      }
      return null;
    }
    return null;
  } catch {
    return null;
  }
}

export function parseRawBoundingBox(
  rawBox: unknown,
  dims?: ImageDimensions | null
): BoundingBoxPercent | null {
  if (!rawBox || typeof rawBox !== 'object') return null;
  const box = rawBox as Record<string, unknown>;
  let x = Number(box.x);
  let y = Number(box.y);
  let width = Number(box.width);
  let height = Number(box.height);
  if (
    !Number.isFinite(x) ||
    !Number.isFinite(y) ||
    !Number.isFinite(width) ||
    !Number.isFinite(height)
  ) {
    return null;
  }

  // Handle 0..1 normalized coordinates (e.g., x: 0.55, width: 0.05)
  if (x >= 0 && x <= 1 && y >= 0 && y <= 1 && width > 0 && width <= 1 && height > 0 && height <= 1) {
    x *= 100;
    y *= 100;
    width *= 100;
    height *= 100;
  }
  // Handle absolute pixel coordinates if dims are provided and values exceed 100
  else if (
    dims &&
    dims.width > 0 &&
    dims.height > 0 &&
    (x > 100 || y > 100 || width > 100 || height > 100)
  ) {
    x = (x / dims.width) * 100;
    y = (y / dims.height) * 100;
    width = (width / dims.width) * 100;
    height = (height / dims.height) * 100;
  }

  if (x < -2 || y < -2 || width < 1 || height < 1 || x + width > 105 || y + height > 105) {
    return null;
  }
  const clampedX = Math.max(0, Math.min(98, x));
  const clampedY = Math.max(0, Math.min(98, y));
  const clampedW = Math.max(2, Math.min(100 - clampedX, width));
  const clampedH = Math.max(2, Math.min(100 - clampedY, height));
  return {
    x: Number(clampedX.toFixed(2)),
    y: Number(clampedY.toFixed(2)),
    width: Number(clampedW.toFixed(2)),
    height: Number(clampedH.toFixed(2)),
  };
}

export function computeBoxIntersectionArea(a: BoundingBoxPercent, b: BoundingBoxPercent): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.width, b.x + b.width);
  const y2 = Math.min(a.y + a.height, b.y + b.height);
  if (x2 <= x1 || y2 <= y1) return 0;
  return (x2 - x1) * (y2 - y1);
}

export function computeBoxOverlapOfA(a: BoundingBoxPercent, b: BoundingBoxPercent): number {
  const areaA = a.width * a.height;
  if (areaA <= 0) return 0;
  return computeBoxIntersectionArea(a, b) / areaA;
}

export function computeBoxIoU(a: BoundingBoxPercent, b: BoundingBoxPercent): number {
  const inter = computeBoxIntersectionArea(a, b);
  if (inter <= 0) return 0;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

export function isBoxCenterWithinOuter(
  inner: BoundingBoxPercent,
  outer: BoundingBoxPercent,
  marginX = 8,
  marginY = 8
): boolean {
  const cx = inner.x + inner.width / 2;
  const cy = inner.y + inner.height / 2;
  return (
    cx >= outer.x - marginX &&
    cx <= outer.x + outer.width + marginX &&
    cy >= outer.y - marginY &&
    cy <= outer.y + outer.height + marginY
  );
}

function horizontalGapBetween(a: BoundingBoxPercent, b: BoundingBoxPercent): number {
  if (a.x + a.width < b.x) return b.x - (a.x + a.width);
  if (b.x + b.width < a.x) return a.x - (b.x + b.width);
  return 0;
}

export function mapSubBoxToOriginal(
  subBox: BoundingBoxPercent,
  roiBox: BoundingBoxPercent
): BoundingBoxPercent {
  const x = Math.max(0, Math.min(98, roiBox.x + (subBox.x / 100) * roiBox.width));
  const y = Math.max(0, Math.min(98, roiBox.y + (subBox.y / 100) * roiBox.height));
  const width = Math.max(1.5, Math.min(100 - x, (subBox.width / 100) * roiBox.width));
  const height = Math.max(1.5, Math.min(100 - y, (subBox.height / 100) * roiBox.height));
  return {
    x: Number(x.toFixed(2)),
    y: Number(y.toFixed(2)),
    width: Number(width.toFixed(2)),
    height: Number(height.toFixed(2)),
  };
}

export function buildHeaderRoiBox(
  candidates: Array<BoundingBoxPercent | null | undefined>
): BoundingBoxPercent | null {
  const valid = candidates.filter((b): b is BoundingBoxPercent => Boolean(b));
  if (valid.length === 0) return null;

  let minX = 100;
  let minY = 100;
  let maxX = 0;
  let maxY = 0;
  for (const b of valid) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }

  let roiX = Math.max(0, minX - 12);
  let roiY = Math.max(0, minY - 12);
  let roiMaxX = Math.min(100, maxX + 12);
  let roiMaxY = Math.min(100, maxY + 15);

  if (roiMaxX - roiX < 42) {
    const center = (roiX + roiMaxX) / 2;
    roiX = Math.max(0, center - 21);
    roiMaxX = Math.min(100, roiX + 42);
    if (roiMaxX - roiX < 42) roiX = Math.max(0, roiMaxX - 42);
  }
  if (roiMaxY - roiY < 24) {
    const center = (roiY + roiMaxY) / 2;
    roiY = Math.max(0, center - 12);
    roiMaxY = Math.min(100, roiY + 24);
    if (roiMaxY - roiY < 24) roiY = Math.max(0, roiMaxY - 24);
  }

  return {
    x: Number(roiX.toFixed(2)),
    y: Number(roiY.toFixed(2)),
    width: Number(Math.max(10, roiMaxX - roiX).toFixed(2)),
    height: Number(Math.max(10, roiMaxY - roiY).toFixed(2)),
  };
}

export function validateAvatarBoxGeometry(
  rawBox: unknown,
  dims?: ImageDimensions | null,
  context?: AvatarSpatialContext
): AvatarValidationResult {
  const box = parseRawBoundingBox(rawBox, dims);
  if (!box) {
    return {
      valid: false,
      box: null,
      reason: 'Avatar coordinates were missing or invalid.',
    };
  }

  const areaRatio = (box.width * box.height) / 10000;
  if (areaRatio > 0.14 || box.width > 32 || box.height > 38) {
    return {
      valid: false,
      box: null,
      reason:
        'Detected region was too large to be the small square profile icon (looks like a character or full panel).',
    };
  }

  if (box.y > 70) {
    return {
      valid: false,
      box: null,
      reason: 'Detected region is outside the upper profile header area.',
    };
  }

  if (dims && dims.width > 0 && dims.height > 0) {
    const pxW = (box.width / 100) * dims.width;
    const pxH = (box.height / 100) * dims.height;
    if (pxW < 14 || pxH < 14) {
      return {
        valid: false,
        box: null,
        reason: 'Detected profile avatar icon is too small or blurry to extract clearly.',
      };
    }
    const pxAspect = pxW / pxH;
    if (pxAspect < 0.55 || pxAspect > 1.75) {
      return {
        valid: false,
        box: null,
        reason:
          'Detected region is not a square profile avatar icon. Please upload a clearer Free Fire profile screenshot.',
      };
    }
  } else {
    const pctAspect = box.width / box.height;
    if (pctAspect < 0.35 || pctAspect > 1.95) {
      return {
        valid: false,
        box: null,
        reason: 'Detected avatar box proportions are not square.',
      };
    }
  }

  if (context?.characterBox) {
    const charBox = context.characterBox;
    const charArea = (charBox.width * charBox.height) / 10000;
    const isLargeStandingCharacter = charBox.height >= 24 || charArea >= 0.05;
    if (isLargeStandingCharacter) {
      const overlapInChar = computeBoxOverlapOfA(box, charBox);
      if (overlapInChar >= 0.5) {
        const anchoredToNickname =
          context.nicknameBox &&
          Math.abs(box.y + box.height / 2 - (context.nicknameBox.y + context.nicknameBox.height / 2)) <=
            Math.max(22, box.height * 2.0) &&
          horizontalGapBetween(box, context.nicknameBox) <= 30;
        const anchoredToBanner =
          context.bannerBox &&
          context.bannerBox.width >= box.width * 1.5 &&
          computeBoxOverlapOfA(box, context.bannerBox) >= 0.35;

        const charCenterY = charBox.y + charBox.height / 2;
        const avCenterY = box.y + box.height / 2;
        const insideTorsoBand =
          charBox.height >= 32 && Math.abs(avCenterY - charCenterY) < charBox.height * 0.32;

        if (insideTorsoBand || (!anchoredToNickname && !anchoredToBanner)) {
          return {
            valid: false,
            box: null,
            reason:
              'Detected crop overlapped the standing 3D character instead of the small square avatar beside the nickname.',
          };
        }
      }
    }
  }

  return { valid: true, box };
}

export function validateBannerBoxGeometry(
  rawBox: unknown,
  dims?: ImageDimensions | null,
  avatarBox?: BoundingBoxPercent | null,
  characterBox?: BoundingBoxPercent | null
): BannerValidationResult {
  const box = parseRawBoundingBox(rawBox, dims);
  if (!box) {
    return { valid: false, box: null, reason: 'Banner coordinates missing.' };
  }

  const areaRatio = (box.width * box.height) / 10000;
  if (box.width < 12 || box.height > 46 || areaRatio > 0.42) {
    return {
      valid: false,
      box: null,
      reason: 'Banner dimensions do not match a horizontal profile nameplate strip.',
    };
  }

  if (dims && dims.width > 0 && dims.height > 0) {
    const pxW = (box.width / 100) * dims.width;
    const pxH = (box.height / 100) * dims.height;
    if (pxW < 60 || pxH < 20 || pxW < pxH * 1.35) {
      return {
        valid: false,
        box: null,
        reason: 'Banner must be a wide horizontal strip.',
      };
    }
  } else {
    const pctAspect = box.width / box.height;
    if (pctAspect < 1.15) {
      return {
        valid: false,
        box: null,
        reason: 'Banner proportions must be wide and horizontal.',
      };
    }
  }

  if (avatarBox) {
    const nearlySameSize =
      Math.abs(box.width - avatarBox.width) < 5 && Math.abs(box.height - avatarBox.height) < 5;
    const iou = computeBoxIoU(box, avatarBox);
    if (nearlySameSize || box.width < avatarBox.width * 1.45 || iou >= 0.65) {
      return {
        valid: false,
        box: null,
        reason: 'Banner cannot be the same square region as the avatar icon.',
      };
    }
  }

  if (characterBox && characterBox.height >= 30) {
    const overlap = computeBoxOverlapOfA(box, characterBox);
    if (overlap >= 0.7 && box.height > characterBox.height * 0.5) {
      return {
        valid: false,
        box: null,
        reason: 'Banner region overlapped the full-body character instead of the profile nameplate.',
      };
    }
  }

  return { valid: true, box };
}
