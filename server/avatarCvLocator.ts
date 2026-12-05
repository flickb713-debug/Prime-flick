import sharp from 'sharp';
import {
  computeBoxOverlapOfA,
  normalizeSquareAvatarBox,
  validateAvatarBoxGeometry,
  type BoundingBoxPercent,
  type ImageDimensions,
} from './visionGeometry.ts';

export interface AvatarCvSearchHints {
  avatarBoxHint?: BoundingBoxPercent | null;
  nicknameBox?: BoundingBoxPercent | null;
  bannerBox?: BoundingBoxPercent | null;
  headerPanelBox?: BoundingBoxPercent | null;
  characterBox?: BoundingBoxPercent | null;
}

export interface AvatarCvCandidateResult {
  box: BoundingBoxPercent;
  score: number;
  recoveredFromHint: boolean;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function rectSum(sat: Float64Array, stride: number, x0: number, y0: number, x1: number, y1: number): number {
  const ax = Math.max(0, x0);
  const ay = Math.max(0, y0);
  const bx = Math.max(ax, x1);
  const by = Math.max(ay, y1);
  return (
    sat[by * stride + bx] -
    sat[ay * stride + bx] -
    sat[by * stride + ax] +
    sat[ay * stride + ax]
  );
}

/**
 * Dynamically locates or refines the Free Fire square profile avatar using raw pixel gradients,
 * closed-square perimeter contrast, interior detail variance, and spatial anchors (left of player name / banner left edge).
 * Works across arbitrary landscape & portrait aspect ratios with zero hardcoded screenshot coordinates.
 */
export async function locateOrRefineSquareAvatarWithPixels(
  normBuf: Buffer,
  dims: ImageDimensions,
  hints: AvatarCvSearchHints
): Promise<AvatarCvCandidateResult | null> {
  if (dims.width < 40 || dims.height < 40) return null;

  const { avatarBoxHint, nicknameBox, bannerBox, headerPanelBox, characterBox } = hints;

  // Build dynamic search region in original % coordinates from OCR/panel hints
  let roiPct: BoundingBoxPercent | null = null;
  if (nicknameBox && bannerBox) {
    const minX = Math.max(0, Math.min(bannerBox.x - 3, nicknameBox.x - Math.max(22, bannerBox.height * 2.2)));
    const maxX = Math.min(100, Math.max(nicknameBox.x + 6, bannerBox.x + bannerBox.width * 0.45));
    const minY = Math.max(0, Math.min(bannerBox.y - 4, nicknameBox.y - Math.max(10, bannerBox.height * 0.45)));
    const maxY = Math.min(100, Math.max(bannerBox.y + bannerBox.height + 5, nicknameBox.y + nicknameBox.height * 2.8));
    roiPct = { x: minX, y: minY, width: Math.max(8, maxX - minX), height: Math.max(8, maxY - minY) };
  } else if (nicknameBox) {
    const minX = Math.max(0, nicknameBox.x - 28);
    const maxX = Math.min(100, nicknameBox.x + 6);
    const minY = Math.max(0, nicknameBox.y - 10);
    const maxY = Math.min(100, nicknameBox.y + Math.max(18, nicknameBox.height * 3.4));
    roiPct = { x: minX, y: minY, width: Math.max(8, maxX - minX), height: Math.max(8, maxY - minY) };
  } else if (bannerBox) {
    const minX = Math.max(0, bannerBox.x - 3);
    const maxX = Math.min(100, bannerBox.x + Math.max(18, bannerBox.width * 0.42));
    const minY = Math.max(0, bannerBox.y - 4);
    const maxY = Math.min(100, bannerBox.y + bannerBox.height + 5);
    roiPct = { x: minX, y: minY, width: Math.max(8, maxX - minX), height: Math.max(8, maxY - minY) };
  } else if (headerPanelBox) {
    roiPct = {
      x: headerPanelBox.x,
      y: headerPanelBox.y,
      width: Math.max(10, Math.min(headerPanelBox.width, headerPanelBox.width * 0.52)),
      height: Math.max(10, Math.min(headerPanelBox.height, headerPanelBox.height * 0.65)),
    };
  } else if (avatarBoxHint) {
    const padX = Math.max(4, avatarBoxHint.width * 0.45);
    const padY = Math.max(4, avatarBoxHint.height * 0.45);
    const minX = Math.max(0, avatarBoxHint.x - padX);
    const minY = Math.max(0, avatarBoxHint.y - padY);
    const maxX = Math.min(100, avatarBoxHint.x + avatarBoxHint.width + padX);
    const maxY = Math.min(100, avatarBoxHint.y + avatarBoxHint.height + padY);
    roiPct = { x: minX, y: minY, width: Math.max(8, maxX - minX), height: Math.max(8, maxY - minY) };
  }

  if (!roiPct) return null;

  // Ensure avatarBoxHint (if valid-ish) is included inside ROI
  if (avatarBoxHint) {
    const minX = Math.min(roiPct.x, Math.max(0, avatarBoxHint.x - 3));
    const minY = Math.min(roiPct.y, Math.max(0, avatarBoxHint.y - 3));
    const maxX = Math.max(roiPct.x + roiPct.width, Math.min(100, avatarBoxHint.x + avatarBoxHint.width + 3));
    const maxY = Math.max(roiPct.y + roiPct.height, Math.min(100, avatarBoxHint.y + avatarBoxHint.height + 3));
    roiPct = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  const roiLeft = Math.max(0, Math.floor((roiPct.x / 100) * dims.width));
  const roiTop = Math.max(0, Math.floor((roiPct.y / 100) * dims.height));
  const roiW = Math.max(16, Math.min(dims.width - roiLeft, Math.ceil((roiPct.width / 100) * dims.width)));
  const roiH = Math.max(16, Math.min(dims.height - roiTop, Math.ceil((roiPct.height / 100) * dims.height)));

  if (roiW < 18 || roiH < 18) return null;

  // Work at balanced working resolution so edge energy calculation is fast (< 6ms) and sharp
  const maxWorkW = 280;
  const scale = roiW > maxWorkW ? maxWorkW / roiW : 1;
  const w = Math.max(16, Math.round(roiW * scale));
  const h = Math.max(16, Math.round(roiH * scale));

  const { data: rgb } = await sharp(normBuf)
    .extract({ left: roiLeft, top: roiTop, width: roiW, height: roiH })
    .resize(w, h, { fit: 'fill', kernel: sharp.kernel.lanczos3 })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const totalPx = w * h;
  const lum = new Float64Array(totalPx);
  const gradX = new Float64Array(totalPx);
  const gradY = new Float64Array(totalPx);

  for (let i = 0; i < totalPx; i++) {
    const idx = i * 3;
    lum[i] = 0.299 * rgb[idx] + 0.587 * rgb[idx + 1] + 0.114 * rgb[idx + 2];
  }

  for (let y = 1; y < h - 1; y++) {
    const rowOff = y * w;
    for (let x = 1; x < w - 1; x++) {
      const i = rowOff + x;
      // Vertical edge detector (highlights left/right border of square avatar)
      gradX[i] = Math.abs(lum[i + 1] - lum[i - 1]);
      // Horizontal edge detector (highlights top/bottom border of square avatar)
      gradY[i] = Math.abs(lum[i + w] - lum[i - w]);
    }
  }

  const stride = w + 1;
  const satLum = new Float64Array((w + 1) * (h + 1));
  const satLumSq = new Float64Array((w + 1) * (h + 1));
  const satGx = new Float64Array((w + 1) * (h + 1));
  const satGy = new Float64Array((w + 1) * (h + 1));

  for (let y = 0; y < h; y++) {
    let rowL = 0;
    let rowL2 = 0;
    let rowGx = 0;
    let rowGy = 0;
    const prevRow = y * stride;
    const curRow = (y + 1) * stride;
    const pxRow = y * w;
    for (let x = 0; x < w; x++) {
      const l = lum[pxRow + x];
      rowL += l;
      rowL2 += l * l;
      rowGx += gradX[pxRow + x];
      rowGy += gradY[pxRow + x];
      satLum[curRow + x + 1] = satLum[prevRow + x + 1] + rowL;
      satLumSq[curRow + x + 1] = satLumSq[prevRow + x + 1] + rowL2;
      satGx[curRow + x + 1] = satGx[prevRow + x + 1] + rowGx;
      satGy[curRow + x + 1] = satGy[prevRow + x + 1] + rowGy;
    }
  }

  // Candidate square side range in working pixels
  const minScreenshotPx = Math.min(dims.width, dims.height) * scale;
  let minSide = Math.max(20, Math.round(minScreenshotPx * 0.072));
  let maxSide = Math.min(Math.min(w, h) - 2, Math.round(minScreenshotPx * 0.23));

  if (bannerBox) {
    const banPxH = (bannerBox.height / 100) * dims.height * scale;
    minSide = Math.max(minSide, Math.round(banPxH * 0.62));
    maxSide = Math.min(Math.min(w, h), Math.max(minSide + 8, Math.round(banPxH * 1.15)));
  } else if (avatarBoxHint) {
    const hintSide =
      Math.max((avatarBoxHint.width / 100) * dims.width, (avatarBoxHint.height / 100) * dims.height) * scale;
    minSide = Math.max(minSide, Math.round(hintSide * 0.72));
    maxSide = Math.min(Math.min(w, h), Math.max(minSide + 6, Math.round(hintSide * 1.32)));
  }

  if (maxSide < minSide) {
    maxSide = Math.min(w, h);
    minSide = Math.max(16, Math.round(maxSide * 0.45));
  }

  const nickWork = nicknameBox
    ? {
        x: (((nicknameBox.x / 100) * dims.width - roiLeft) * scale),
        y: (((nicknameBox.y / 100) * dims.height - roiTop) * scale),
        w: ((nicknameBox.width / 100) * dims.width * scale),
        h: ((nicknameBox.height / 100) * dims.height * scale),
      }
    : null;

  const hintWork = avatarBoxHint
    ? {
        x: (((avatarBoxHint.x / 100) * dims.width - roiLeft) * scale),
        y: (((avatarBoxHint.y / 100) * dims.height - roiTop) * scale),
        w: ((avatarBoxHint.width / 100) * dims.width * scale),
        h: ((avatarBoxHint.height / 100) * dims.height * scale),
      }
    : null;

  const sideStep = Math.max(2, Math.round((maxSide - minSide) / 14));
  const posStep = Math.max(2, Math.round(minSide * 0.08));

  let bestScore = -Infinity;
  let bestCandidate: { x: number; y: number; side: number; score: number } | null = null;

  for (let side = minSide; side <= maxSide; side += sideStep) {
    const band = Math.max(2, Math.round(side * 0.08));
    for (let y = 0; y <= h - side; y += posStep) {
      for (let x = 0; x <= w - side; x += posStep) {
        // Hard anchor check: avatar square must sit to the LEFT of nickname text (never centered inside player name)
        const cx = x + side / 2;
        const cy = y + side / 2;
        if (nickWork && x + side > nickWork.x + Math.max(6, side * 0.24)) {
          continue;
        }

        // 4 perimeter edge scores (requires strong edges on BOTH horizontal and vertical frame borders)
        const leftMean =
          rectSum(satGx, stride, x, y + band, x + band, y + side - band) /
          Math.max(1, band * (side - 2 * band));
        const rightMean =
          rectSum(satGx, stride, x + side - band, y + band, x + side, y + side - band) /
          Math.max(1, band * (side - 2 * band));
        const topMean =
          rectSum(satGy, stride, x + band, y, x + side - band, y + band) /
          Math.max(1, (side - 2 * band) * band);
        const bottomMean =
          rectSum(satGy, stride, x + band, y + side - band, x + side - band, y + side) /
          Math.max(1, (side - 2 * band) * band);

        const minSideEdge = Math.min(leftMean, rightMean, topMean, bottomMean);
        const avgEdge = (leftMean + rightMean + topMean + bottomMean) / 4;
        if (avgEdge < 10) continue;

        // Interior texture variance check
        const innerPad = Math.max(2, Math.round(side * 0.14));
        const innerW = Math.max(4, side - 2 * innerPad);
        const innerArea = innerW * innerW;
        const sumL = rectSum(satLum, stride, x + innerPad, y + innerPad, x + side - innerPad, y + side - innerPad);
        const sumL2 = rectSum(satLumSq, stride, x + innerPad, y + innerPad, x + side - innerPad, y + side - innerPad);
        const meanL = sumL / innerArea;
        const variance = Math.max(0, sumL2 / innerArea - meanL * meanL);
        const stdev = Math.sqrt(variance);
        if (stdev < 12) continue;

        // Frame uniformity, closed square score & preference for realistic avatar scale (~10-15% of short edge)
        const idealSide = minScreenshotPx * 0.125;
        const sizeFitBonus = Math.max(0, 14 - (Math.abs(side - idealSide) / Math.max(10, idealSide)) * 18);
        let score = avgEdge * 1.1 + minSideEdge * 1.45 + Math.min(48, stdev) * 0.45 + sizeFitBonus;

        // Strong spatial prior: immediately left of nicknameBox
        if (nickWork) {
          const rightEdgeDist = Math.abs(nickWork.x - (x + side));
          const maxReasonableGap = Math.max(12, side * 0.85);
          if (rightEdgeDist <= maxReasonableGap) {
            score += 22 * (1 - rightEdgeDist / maxReasonableGap);
          } else {
            score -= Math.min(30, (rightEdgeDist - maxReasonableGap) * 0.4);
          }
          const nickCenterY = nickWork.y + nickWork.h * 0.7;
          const vertDist = Math.abs(cy - nickCenterY);
          score -= Math.min(24, (vertDist / Math.max(12, side)) * 14);
        }

        // Gentle prior near Vision hint when available (breaks ties cleanly without overriding crisp border)
        if (hintWork) {
          const hCx = hintWork.x + hintWork.w / 2;
          const hCy = hintWork.y + hintWork.h / 2;
          const dist = Math.hypot(cx - hCx, cy - hCy) / Math.max(10, side);
          if (dist < 1.2) {
            score += (1.2 - dist) * 14;
          }
        }

        if (score > bestScore) {
          bestScore = score;
          bestCandidate = { x, y, side, score };
        }
      }
    }
  }

  if (!bestCandidate) return null;

  // Map back to original image % coordinates
  const origLeft = roiLeft + bestCandidate.x / scale;
  const origTop = roiTop + bestCandidate.y / scale;
  const origSide = bestCandidate.side / scale;

  const rawPercentBox: BoundingBoxPercent = {
    x: Number(clamp((origLeft / dims.width) * 100, 0, 98).toFixed(2)),
    y: Number(clamp((origTop / dims.height) * 100, 0, 98).toFixed(2)),
    width: Number(clamp((origSide / dims.width) * 100, 1.5, 40).toFixed(2)),
    height: Number(clamp((origSide / dims.height) * 100, 1.5, 45).toFixed(2)),
  };

  const normalized = normalizeSquareAvatarBox(rawPercentBox, dims, 0.04);
  const validation = validateAvatarBoxGeometry(normalized, dims, {
    characterBox,
    headerPanelBox,
    nicknameBox,
    bannerBox,
  });

  if (!validation.valid || !validation.box) {
    return null;
  }

  // Double-check against full-body standing character overlap when nickname wasn't matched tightly
  if (characterBox && characterBox.height >= 30 && !nicknameBox) {
    const overlap = computeBoxOverlapOfA(validation.box, characterBox);
    if (overlap >= 0.45) {
      return null;
    }
  }

  return {
    box: validation.box,
    score: bestCandidate.score,
    recoveredFromHint: Boolean(avatarBoxHint),
  };
}
