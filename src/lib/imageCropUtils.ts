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

function hasVisiblePixelDetail(ctx: CanvasRenderingContext2D, w: number, h: number): boolean {
  if (w <= 0 || h <= 0) return false;
  try {
    const data = ctx.getImageData(0, 0, w, h).data;
    if (!data || data.length === 0) return false;
    let minLuma = 255;
    let maxLuma = 0;
    const step = Math.max(4, Math.floor((w * h) / 220) * 4);
    for (let i = 0; i < data.length; i += step) {
      const luma = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      if (luma < minLuma) minLuma = luma;
      if (luma > maxLuma) maxLuma = luma;
    }
    return maxLuma - minLuma >= 6;
  } catch {
    return false;
  }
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

  const maxSide = 1152;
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
  ctx.drawImage(img, 0, 0, targetW, targetH);

  let dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  for (const quality of [0.84, 0.74, 0.62, 0.5]) {
    const candidate = canvas.toDataURL('image/jpeg', quality);
    dataUrl = candidate;
    if (candidate.length <= 185000) {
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

    let srcX = rawSx;
    let srcY = rawSy;
    let srcW = boundedSw;
    let srcH = boundedSh;
    let outW: number;
    let outH: number;

    if (options.square) {
      const side = Math.max(minPx, Math.min(boundedSw, boundedSh, imgW, imgH));
      const centerX = Math.max(side / 2, Math.min(imgW - side / 2, rawSx + boundedSw / 2));
      const centerY = Math.max(side / 2, Math.min(imgH - side / 2, rawSy + boundedSh / 2));
      srcX = Math.max(0, Math.min(imgW - side, Math.round(centerX - side / 2)));
      srcY = Math.max(0, Math.min(imgH - side, Math.round(centerY - side / 2)));
      srcW = side;
      srcH = side;
      outW = Number.isFinite(options.maxW) && options.maxW > 0 ? Math.round(options.maxW) : 220;
      outH = outW;
    } else {
      // Horizontal profile banner guard: must be wide landscape strip, never a square or full screen
      if (areaRatio > 0.38 || box.width < 15 || box.height > 42 || pxAspect < 1.35) {
        return null;
      }
      const maxBannerW =
        Number.isFinite(options.maxW) && options.maxW > 0 ? Math.round(options.maxW) : 640;
      const maxBannerH =
        Number.isFinite(options.maxH) && options.maxH > 0 ? Math.round(options.maxH) : 220;
      const ratio = Math.min(maxBannerW / srcW, maxBannerH / srcH, 1);
      outW = Math.max(48, Math.round(srcW * ratio));
      outH = Math.max(20, Math.round(srcH * ratio));
    }

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, srcX, srcY, srcW, srcH, 0, 0, outW, outH);

    const maxChars = options.maxChars ?? 140000;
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
