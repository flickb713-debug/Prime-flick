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

function parseNumericCoord(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'string') {
    const cleaned = value.trim().replace(/%$/, '').replace(/px$/i, '').trim();
    if (!cleaned) return null;
    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function parseRawBoundingBox(
  rawBox: unknown,
  dims?: ImageDimensions | null,
  options?: { isSquareHint?: boolean; expectedScale?: 'auto' | '1000' }
): BoundingBoxPercent | null {
  if (!rawBox) return null;

  let x: number | null = null;
  let y: number | null = null;
  let width: number | null = null;
  let height: number | null = null;
  let is1000GridHint = options?.expectedScale === '1000';

  // Support [ymin, xmin, ymax, xmax] array format (common in Gemini/Groq vision outputs)
  if (Array.isArray(rawBox)) {
    if (rawBox.length !== 4) return null;
    const ymin = parseNumericCoord(rawBox[0]);
    const xmin = parseNumericCoord(rawBox[1]);
    const ymax = parseNumericCoord(rawBox[2]);
    const xmax = parseNumericCoord(rawBox[3]);
    if (ymin === null || xmin === null || ymax === null || xmax === null) return null;
    x = Math.min(xmin, xmax);
    y = Math.min(ymin, ymax);
    width = Math.abs(xmax - xmin);
    height = Math.abs(ymax - ymin);
    is1000GridHint = is1000GridHint || (Math.max(xmax, ymax) > 105 && Math.max(xmax, ymax) <= 1005);
  } else if (typeof rawBox === 'object') {
    const obj = rawBox as Record<string, unknown>;
    if (Array.isArray(obj.box_2d)) {
      return parseRawBoundingBox(obj.box_2d, dims, options);
    }

    const directX = parseNumericCoord(obj.x ?? obj.left);
    const directY = parseNumericCoord(obj.y ?? obj.top);
    const directW = parseNumericCoord(obj.width ?? obj.w);
    const directH = parseNumericCoord(obj.height ?? obj.h);

    if (directX !== null && directY !== null && directW !== null && directH !== null) {
      x = directX;
      y = directY;
      width = directW;
      height = directH;
    } else {
      const xmin = parseNumericCoord(obj.xmin ?? obj.x1 ?? obj.left);
      const ymin = parseNumericCoord(obj.ymin ?? obj.y1 ?? obj.top);
      const xmax = parseNumericCoord(obj.xmax ?? obj.x2 ?? obj.right);
      const ymax = parseNumericCoord(obj.ymax ?? obj.y2 ?? obj.bottom);
      if (xmin !== null && ymin !== null && xmax !== null && ymax !== null) {
        x = Math.min(xmin, xmax);
        y = Math.min(ymin, ymax);
        width = Math.abs(xmax - xmin);
        height = Math.abs(ymax - ymin);
      }
    }
  }

  if (x === null || y === null || width === null || height === null) {
    return null;
  }
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) {
    return null;
  }
  if (width <= 0 || height <= 0) {
    return null;
  }

  const maxCoord = Math.max(x, y, width, height, x + width, y + height);

  // Case 1: 0..1 normalized coordinates
  if (x >= 0 && y >= 0 && maxCoord <= 1.05) {
    x *= 100;
    y *= 100;
    width *= 100;
    height *= 100;
  }
  // Case 2 vs Case 3: Disambiguate 0..1000 grid vs raw pixel coordinates cleanly
  else if (maxCoord > 105) {
    const fits1000Grid = maxCoord <= 1005;
    const exceedsImageDims =
      !dims ||
      dims.width <= 0 ||
      dims.height <= 0 ||
      x + width > dims.width * 1.02 ||
      y + height > dims.height * 1.02;

    let use1000Grid = fits1000Grid && (is1000GridHint || exceedsImageDims);

    // On square avatar hints where dims > 1000 (e.g. 1280x590 or 1080x2400), compare squareness under both scales
    if (fits1000Grid && !use1000Grid && dims && dims.width > 0 && dims.height > 0 && options?.isSquareHint) {
      const pxAspectAsPixels = width / height;
      const pxAspectAs1000 = ((width / 1000) * dims.width) / Math.max(0.01, (height / 1000) * dims.height);
      const pixelErr = Math.abs(Math.log(Math.max(0.01, pxAspectAsPixels)));
      const grid1000Err = Math.abs(Math.log(Math.max(0.01, pxAspectAs1000)));
      if (grid1000Err + 0.18 < pixelErr) {
        use1000Grid = true;
      }
    }

    if (use1000Grid) {
      x /= 10;
      y /= 10;
      width /= 10;
      height /= 10;
    } else if (dims && dims.width > 0 && dims.height > 0) {
      x = (x / dims.width) * 100;
      y = (y / dims.height) * 100;
      width = (width / dims.width) * 100;
      height = (height / dims.height) * 100;
    }
  }

  if (x < -3 || y < -3 || width < 0.5 || height < 0.5 || x + width > 106 || y + height > 106) {
    return null;
  }
  const clampedX = Math.max(0, Math.min(98.5, x));
  const clampedY = Math.max(0, Math.min(98.5, y));
  const clampedW = Math.max(1.5, Math.min(100 - clampedX, width));
  const clampedH = Math.max(1.5, Math.min(100 - clampedY, height));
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

/**
 * Expands a bounding box slightly into a clean square around its center in pixel space
 * so the decorative Free Fire square avatar border is preserved without clipping edges.
 */
export function normalizeSquareAvatarBox(
  box: BoundingBoxPercent,
  dims?: ImageDimensions | null,
  padRatio = 0.04
): BoundingBoxPercent {
  if (!dims || dims.width <= 0 || dims.height <= 0) {
    const sidePct = Math.min(36, Math.max(box.width, box.height) * (1 + padRatio));
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const x = Math.max(0, Math.min(100 - sidePct, cx - sidePct / 2));
    const y = Math.max(0, Math.min(100 - sidePct, cy - sidePct / 2));
    return {
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2)),
      width: Number(sidePct.toFixed(2)),
      height: Number(sidePct.toFixed(2)),
    };
  }

  const pxW = (box.width / 100) * dims.width;
  const pxH = (box.height / 100) * dims.height;
  const maxSide = Math.min(dims.width, dims.height);
  const sidePx = Math.max(12, Math.min(maxSide, Math.max(pxW, pxH) * (1 + padRatio)));
  const cxPx = ((box.x + box.width / 2) / 100) * dims.width;
  const cyPx = ((box.y + box.height / 2) / 100) * dims.height;
  const leftPx = Math.max(0, Math.min(dims.width - sidePx, cxPx - sidePx / 2));
  const topPx = Math.max(0, Math.min(dims.height - sidePx, cyPx - sidePx / 2));

  return {
    x: Number(((leftPx / dims.width) * 100).toFixed(2)),
    y: Number(((topPx / dims.height) * 100).toFixed(2)),
    width: Number(((sidePx / dims.width) * 100).toFixed(2)),
    height: Number(((sidePx / dims.height) * 100).toFixed(2)),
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

  // Expand generously to the left so the square avatar immediately left of player name is always inside ROI
  let roiX = Math.max(0, minX - 18);
  let roiY = Math.max(0, minY - 12);
  let roiMaxX = Math.min(100, maxX + 12);
  let roiMaxY = Math.min(100, maxY + 16);

  if (roiMaxX - roiX < 46) {
    const center = (roiX + roiMaxX) / 2;
    roiX = Math.max(0, center - 23);
    roiMaxX = Math.min(100, roiX + 46);
    if (roiMaxX - roiX < 46) roiX = Math.max(0, roiMaxX - 46);
  }
  if (roiMaxY - roiY < 26) {
    const center = (roiY + roiMaxY) / 2;
    roiY = Math.max(0, center - 13);
    roiMaxY = Math.min(100, roiY + 26);
    if (roiMaxY - roiY < 26) roiY = Math.max(0, roiMaxY - 26);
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
  if (areaRatio > 0.16 || box.width > 34 || box.height > 40) {
    return {
      valid: false,
      box: null,
      reason:
        'Detected region was too large to be the small square profile avatar (looks like a character or full panel).',
    };
  }

  const isLandscape = dims ? dims.width >= dims.height : true;
  const maxAllowedY = isLandscape ? 72 : 82;
  if (box.y > maxAllowedY) {
    return {
      valid: false,
      box: null,
      reason: 'Detected region is outside the upper profile information card.',
    };
  }

  if (dims && dims.width > 0 && dims.height > 0) {
    const pxW = (box.width / 100) * dims.width;
    const pxH = (box.height / 100) * dims.height;
    if (pxW < 10 || pxH < 10) {
      return {
        valid: false,
        box: null,
        reason: 'Detected profile avatar icon is too small or blurry to extract clearly.',
      };
    }
    const pxAspect = pxW / pxH;
    if (pxAspect < 0.55 || pxAspect > 1.85) {
      return {
        valid: false,
        box: null,
        reason:
          'Detected region is not a square profile avatar icon. Please upload a clearer Free Fire profile screenshot.',
      };
    }
  } else {
    const pctAspect = box.width / box.height;
    if (pctAspect < 0.3 || pctAspect > 2.2) {
      return {
        valid: false,
        box: null,
        reason: 'Detected avatar box proportions are not square.',
      };
    }
  }

  // Enforce position immediately to the LEFT of the player's name (nicknameBox)
  if (context?.nicknameBox) {
    const nick = context.nicknameBox;
    const avCx = box.x + box.width / 2;
    const avCy = box.y + box.height / 2;
    const nickCy = nick.y + nick.height / 2;

    // Avatar must be to the left of (or at most overlapping the left edge of) the player's name
    if (avCx > nick.x + Math.max(4, nick.width * 0.45)) {
      return {
        valid: false,
        box: null,
        reason:
          'Detected region is to the right of the player name instead of the square avatar immediately left of the name.',
      };
    }

    // Avatar must sit in the same horizontal header row as the player's name and level
    const maxVerticalDelta = Math.max(9, Math.min(20, Math.max(box.height * 0.95, nick.height * 2.4)));
    if (Math.abs(avCy - nickCy) > maxVerticalDelta) {
      return {
        valid: false,
        box: null,
        reason:
          'Detected region is vertically misaligned with the player name row.',
      };
    }

    const maxHorizontalGap = Math.max(10, Math.min(24, box.width * 1.45));
    if (horizontalGapBetween(box, nick) > maxHorizontalGap) {
      return {
        valid: false,
        box: null,
        reason:
          'Detected region is too far from the player name to be the adjacent square avatar.',
      };
    }
  }

  // Guard against central standing 3D character or pet
  if (context?.characterBox) {
    const charBox = context.characterBox;
    const charArea = (charBox.width * charBox.height) / 10000;
    const isLargeStandingCharacter = charBox.height >= 24 || charArea >= 0.05;
    if (isLargeStandingCharacter) {
      const overlapInChar = computeBoxOverlapOfA(box, charBox);
      if (overlapInChar >= 0.45) {
        const anchoredToNickname =
          Boolean(context.nicknameBox) &&
          box.x + box.width / 2 <= context.nicknameBox!.x + Math.max(4, context.nicknameBox!.width * 0.45) &&
          Math.abs(
            box.y + box.height / 2 - (context.nicknameBox!.y + context.nicknameBox!.height / 2)
          ) <= Math.max(9, box.height * 0.95) &&
          horizontalGapBetween(box, context.nicknameBox!) <= Math.max(10, box.width * 1.25);
        const anchoredToBanner =
          Boolean(context.bannerBox) &&
          context.bannerBox!.width >= box.width * 1.4 &&
          computeBoxOverlapOfA(box, context.bannerBox!) >= 0.3;
        const insideHeaderPanel =
          Boolean(context.headerPanelBox) &&
          isBoxCenterWithinOuter(box, context.headerPanelBox!, 4, 4);

        const charCenterY = charBox.y + charBox.height / 2;
        const avCenterY = box.y + box.height / 2;
        const insideTorsoBand =
          charBox.height >= 32 &&
          Math.abs(avCenterY - charCenterY) < charBox.height * 0.36 &&
          !insideHeaderPanel;

        if (insideTorsoBand || (!anchoredToNickname && !anchoredToBanner && !insideHeaderPanel)) {
          return {
            valid: false,
            box: null,
            reason:
              'Detected crop overlapped the central standing character instead of the small square avatar left of the player name.',
          };
        }
      }
    }
  }

  // Prevent accidentally returning the wide horizontal banner itself as the avatar
  if (context?.bannerBox) {
    const ban = context.bannerBox;
    if (box.width >= ban.width * 0.72 && ban.width >= ban.height * 1.6) {
      return {
        valid: false,
        box: null,
        reason: 'Detected crop covered the whole horizontal banner instead of only the square avatar.',
      };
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
  if (box.width < 10 || box.height > 48 || areaRatio > 0.45) {
    return {
      valid: false,
      box: null,
      reason: 'Banner dimensions do not match a horizontal profile nameplate strip.',
    };
  }

  if (dims && dims.width > 0 && dims.height > 0) {
    const pxW = (box.width / 100) * dims.width;
    const pxH = (box.height / 100) * dims.height;
    if (pxW < 40 || pxH < 14 || pxW < pxH * 1.15) {
      return {
        valid: false,
        box: null,
        reason: 'Banner must be a wide horizontal strip.',
      };
    }
  } else {
    const pctAspect = box.width / box.height;
    if (pctAspect < 1.1) {
      return {
        valid: false,
        box: null,
        reason: 'Banner proportions must be wide and horizontal.',
      };
    }
  }

  if (avatarBox) {
    const avWpx = dims ? (avatarBox.width / 100) * dims.width : avatarBox.width;
    const banWpx = dims ? (box.width / 100) * dims.width : box.width;
    const nearlySameSize =
      Math.abs(box.width - avatarBox.width) < 4 && Math.abs(box.height - avatarBox.height) < 4;
    const iou = computeBoxIoU(box, avatarBox);
    if (nearlySameSize || banWpx < avWpx * 1.35 || iou >= 0.72) {
      return {
        valid: false,
        box: null,
        reason: 'Banner cannot be the same square region as the avatar icon.',
      };
    }
  }

  if (characterBox && characterBox.height >= 30) {
    const overlap = computeBoxOverlapOfA(box, characterBox);
    if (overlap >= 0.72 && box.height > characterBox.height * 0.5) {
      return {
        valid: false,
        box: null,
        reason: 'Banner region overlapped the full-body character instead of the profile nameplate.',
      };
    }
  }

  return { valid: true, box };
}
