import type { ProfileBoundingBox } from '../types/guild';

const ALLOWED_SCREENSHOT_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

export interface PreparedScreenshot {
  dataUrl: string;
  mimeType: 'image/jpeg';
  width: number;
  height: number;
  fileName: string;
}

export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith('data:') && !src.startsWith('blob:')) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unsupported or corrupted screenshot image.'));
    img.src = src;
  });
}

export function validateScreenshotFile(file: File): void {
  const mime = file.type.trim().toLowerCase();
  const lowerName = file.name.trim().toLowerCase();
  const validType =
    ALLOWED_SCREENSHOT_TYPES.has(mime) ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.webp');

  if (!validType) {
    throw new Error('Please upload a JPG, PNG, or WEBP Free Fire profile screenshot.');
  }
  if (file.size <= 0 || file.size > 15 * 1024 * 1024) {
    throw new Error('Screenshot file must be between 1 KB and 15 MB.');
  }
}

export async function prepareScreenshotForAnalysis(file: File): Promise<PreparedScreenshot> {
  validateScreenshotFile(file);

  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read the selected screenshot file.'));
    reader.readAsDataURL(file);
  });

  const img = await loadHtmlImage(rawUrl);
  const origW = img.naturalWidth || img.width || 1;
  const origH = img.naturalHeight || img.height || 1;

  const maxSide = 1280;
  const scale = Math.min(1, maxSide / Math.max(origW, origH));
  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      dataUrl: rawUrl,
      mimeType: 'image/jpeg',
      width: origW,
      height: origH,
      fileName: file.name || 'profile_screenshot.jpg',
    };
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  for (const quality of [0.86, 0.78, 0.68, 0.56]) {
    const candidate = canvas.toDataURL('image/jpeg', quality);
    dataUrl = candidate;
    if (candidate.length <= 210000) {
      break;
    }
  }

  return {
    dataUrl,
    mimeType: 'image/jpeg',
    width: targetW,
    height: targetH,
    fileName: file.name || 'profile_screenshot.jpg',
  };
}

export async function cropBoxFromScreenshot(
  screenshotDataUrl: string,
  box: ProfileBoundingBox | null | undefined,
  options: {
    maxW: number;
    maxH: number;
    square?: boolean;
    maxChars?: number;
    minPx?: number;
    format?: 'png' | 'jpeg';
  }
): Promise<string | null> {
  if (!box || !screenshotDataUrl) return null;
  if (
    !Number.isFinite(box.x) ||
    !Number.isFinite(box.y) ||
    !Number.isFinite(box.width) ||
    !Number.isFinite(box.height)
  ) {
    return null;
  }

  try {
    const img = await loadHtmlImage(screenshotDataUrl);
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;
    if (!imgW || !imgH) return null;

    const rawSx = Math.max(0, Math.round((box.x / 100) * imgW));
    const rawSy = Math.max(0, Math.round((box.y / 100) * imgH));
    const rawSw = Math.max(1, Math.round((box.width / 100) * imgW));
    const rawSh = Math.max(1, Math.round((box.height / 100) * imgH));
    const boundedSw = Math.min(rawSw, imgW - rawSx);
    const boundedSh = Math.min(rawSh, imgH - rawSy);
    const minPx =
      typeof options.minPx === 'number' && Number.isFinite(options.minPx)
        ? Math.max(2, options.minPx)
        : 12;
    if (boundedSw < minPx || boundedSh < minPx) return null;

    const areaRatio = (box.width * box.height) / 10000;
    const pxAspect = boundedSw / boundedSh;
    const outputFormat = options.format ?? (options.square ? 'png' : 'jpeg');
    const maxChars = options.maxChars ?? (outputFormat === 'png' ? 220000 : 140000);

    if (options.square) {
      // Use max side with small border margin (clamped cleanly) so square border is never cut off
      const desiredSide = Math.max(boundedSw, boundedSh);
      const side = Math.max(minPx, Math.min(imgW, imgH, desiredSide));
      const centerX = rawSx + boundedSw / 2;
      const centerY = rawSy + boundedSh / 2;
      const srcX = Math.max(0, Math.min(imgW - side, Math.round(centerX - side / 2)));
      const srcY = Math.max(0, Math.min(imgH - side, Math.round(centerY - side / 2)));
      const targetDim =
        Number.isFinite(options.maxW) && options.maxW > 0 ? Math.round(options.maxW) : 220;

      const candidateSizes = Array.from(
        new Set([targetDim, Math.min(targetDim, 180), Math.min(targetDim, 144), 120])
      );

      for (const dim of candidateSizes) {
        const canvas = document.createElement('canvas');
        canvas.width = dim;
        canvas.height = dim;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.clearRect(0, 0, dim, dim);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        // Preserve aspect ratio with contain semantics
        const fitScale = Math.min(dim / side, dim / side);
        const drawW = Math.round(side * fitScale);
        const drawH = Math.round(side * fitScale);
        const dx = Math.round((dim - drawW) / 2);
        const dy = Math.round((dim - drawH) / 2);
        ctx.drawImage(img, srcX, srcY, side, side, dx, dy, drawW, drawH);

        if (outputFormat === 'png') {
          const pngUrl = canvas.toDataURL('image/png');
          if (pngUrl.length <= maxChars || dim === 120) {
            return pngUrl;
          }
        } else {
          for (const quality of [0.9, 0.8, 0.68, 0.55]) {
            const jpgUrl = canvas.toDataURL('image/jpeg', quality);
            if (jpgUrl.length <= maxChars) return jpgUrl;
          }
        }
      }
      return null;
    }

    // Horizontal profile banner guard: must be wide landscape strip, never a square or full screen
    if (areaRatio > 0.38 || box.width < 15 || box.height > 42 || pxAspect < 1.25) {
      return null;
    }
    const maxBannerW =
      Number.isFinite(options.maxW) && options.maxW > 0 ? Math.round(options.maxW) : 640;
    const maxBannerH =
      Number.isFinite(options.maxH) && options.maxH > 0 ? Math.round(options.maxH) : 220;
    const ratio = Math.min(maxBannerW / boundedSw, maxBannerH / boundedSh, 1);
    const outW = Math.max(48, Math.round(boundedSw * ratio));
    const outH = Math.max(20, Math.round(boundedSh * ratio));

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, rawSx, rawSy, boundedSw, boundedSh, 0, 0, outW, outH);

    if (outputFormat === 'png') {
      const pngUrl = canvas.toDataURL('image/png');
      return pngUrl.length <= maxChars ? pngUrl : canvas.toDataURL('image/jpeg', 0.86);
    }

    let candidate = canvas.toDataURL('image/jpeg', 0.9);
    for (const quality of [0.88, 0.76, 0.64, 0.5]) {
      candidate = canvas.toDataURL('image/jpeg', quality);
      if (candidate.length <= maxChars) {
        return candidate;
      }
    }
    return candidate.length <= maxChars ? candidate : null;
  } catch {
    return null;
  }
}
