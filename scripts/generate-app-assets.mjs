import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const EMBLEM_SVG_PATH = path.join(ROOT_DIR, 'public/logos/prime-flick-emblem.svg');
const SQUARE_SVG_PATH = path.join(ROOT_DIR, 'public/logos/prime-flick-square.svg');
const PUBLIC_ICONS_DIR = path.join(ROOT_DIR, 'public/icons');
const ANDROID_RES_DIR = path.join(ROOT_DIR, 'android/app/src/main/res');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function buildMaskBackgroundSvg(size, withGlow = true) {
  const glow = withGlow
    ? `<defs>
        <radialGradient id="crimsonGlow" cx="50%" cy="50%" r="46%">
          <stop offset="0%" stop-color="#DC143C" stop-opacity="0.34"/>
          <stop offset="55%" stop-color="#DC143C" stop-opacity="0.10"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <circle cx="${size / 2}" cy="${size / 2}" r="${Math.round(size * 0.46)}" fill="url(#crimsonGlow)"/>`
    : '';
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
      <rect width="${size}" height="${size}" fill="#000000"/>
      ${glow}
    </svg>`
  );
}

async function renderSquareBadgePng(size, outPath) {
  const svgBuf = fs.readFileSync(SQUARE_SVG_PATH);
  await sharp(svgBuf, { density: 384 })
    .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function renderPaddedEmblemOnBlack(size, emblemRatio, outPath, withGlow = true) {
  const bgSvg = buildMaskBackgroundSvg(size, withGlow);
  const emblemSvg = fs.readFileSync(EMBLEM_SVG_PATH);
  const emblemMax = Math.round(size * emblemRatio);
  const emblemPng = await sharp(emblemSvg, { density: 512 })
    .resize(emblemMax, emblemMax, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const meta = await sharp(emblemPng).metadata();
  const top = Math.round((size - (meta.height || emblemMax)) / 2);
  const left = Math.round((size - (meta.width || emblemMax)) / 2);

  await sharp(bgSvg)
    .composite([{ input: emblemPng, top, left }])
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function renderTransparentForeground(size, emblemRatio, outPath) {
  const emblemSvg = fs.readFileSync(EMBLEM_SVG_PATH);
  const emblemMax = Math.round(size * emblemRatio);
  const emblemPng = await sharp(emblemSvg, { density: 512 })
    .resize(emblemMax, emblemMax, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  const meta = await sharp(emblemPng).metadata();
  const top = Math.round((size - (meta.height || emblemMax)) / 2);
  const left = Math.round((size - (meta.width || emblemMax)) / 2);

  await sharp({
    create: {
      width: size,
      height: size,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  })
    .composite([{ input: emblemPng, top, left }])
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function renderRoundLauncher(size, outPath) {
  const squareBuf = await (async () => {
    const bgSvg = buildMaskBackgroundSvg(size, true);
    const emblemSvg = fs.readFileSync(EMBLEM_SVG_PATH);
    const emblemMax = Math.round(size * 0.66);
    const emblemPng = await sharp(emblemSvg, { density: 512 })
      .resize(emblemMax, emblemMax, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    const meta = await sharp(emblemPng).metadata();
    return sharp(bgSvg)
      .composite([
        {
          input: emblemPng,
          top: Math.round((size - (meta.height || emblemMax)) / 2),
          left: Math.round((size - (meta.width || emblemMax)) / 2),
        },
      ])
      .png()
      .toBuffer();
  })();

  const r = size / 2;
  const circleMask = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">
      <circle cx="${r}" cy="${r}" r="${r - 1}" fill="#ffffff"/>
    </svg>`
  );

  await sharp(squareBuf)
    .composite([{ input: circleMask, blend: 'dest-in' }])
    .png({ compressionLevel: 9 })
    .toFile(outPath);
}

async function renderSplashImage(width, height, outPath) {
  const minDim = Math.min(width, height);
  const glowRadius = Math.round(minDim * 0.42);
  const bgSvg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <radialGradient id="bgGlow" cx="50%" cy="46%" r="50%">
          <stop offset="0%" stop-color="#DC143C" stop-opacity="0.28"/>
          <stop offset="55%" stop-color="#DC143C" stop-opacity="0.06"/>
          <stop offset="100%" stop-color="#000000" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="${width}" height="${height}" fill="#000000"/>
      <circle cx="${Math.round(width / 2)}" cy="${Math.round(height * 0.46)}" r="${glowRadius}" fill="url(#bgGlow)"/>
    </svg>`
  );

  const emblemSvg = fs.readFileSync(EMBLEM_SVG_PATH);
  const emblemSize = Math.round(minDim * 0.34);
  const emblemPng = await sharp(emblemSvg, { density: 512 })
    .resize(emblemSize, emblemSize, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  const meta = await sharp(emblemPng).metadata();

  await sharp(bgSvg)
    .composite([
      {
        input: emblemPng,
        top: Math.round(height * 0.46 - (meta.height || emblemSize) / 2),
        left: Math.round(width / 2 - (meta.width || emblemSize) / 2),
      },
    ])
    .png({ compressionLevel: 8 })
    .toFile(outPath);
}

async function generatePwaIcons() {
  ensureDir(PUBLIC_ICONS_DIR);
  const standardSizes = [16, 32, 72, 96, 128, 144, 152, 192, 384, 512];
  for (const size of standardSizes) {
    await renderSquareBadgePng(size, path.join(PUBLIC_ICONS_DIR, `icon-${size}x${size}.png`));
  }

  // Maskable icons need ~62% central emblem inside solid #000000 safe zone
  await renderPaddedEmblemOnBlack(192, 0.62, path.join(PUBLIC_ICONS_DIR, 'icon-maskable-192x192.png'));
  await renderPaddedEmblemOnBlack(512, 0.62, path.join(PUBLIC_ICONS_DIR, 'icon-maskable-512x512.png'));

  // Apple touch icon (opaque background required on iOS)
  await renderPaddedEmblemOnBlack(180, 0.72, path.join(PUBLIC_ICONS_DIR, 'apple-touch-icon.png'));

  // Splash preview/app icon helper
  await renderPaddedEmblemOnBlack(512, 0.68, path.join(PUBLIC_ICONS_DIR, 'splash-logo-512.png'));

  console.log('Generated PWA icons in public/icons/');
}

async function generateAndroidResources() {
  if (!fs.existsSync(ANDROID_RES_DIR)) {
    console.log('android/app/src/main/res not present yet; skipping native Android resource copy.');
    return;
  }

  const launcherDensities = [
    { dir: 'mipmap-mdpi', launcher: 48, foreground: 108 },
    { dir: 'mipmap-hdpi', launcher: 72, foreground: 162 },
    { dir: 'mipmap-xhdpi', launcher: 96, foreground: 216 },
    { dir: 'mipmap-xxhdpi', launcher: 144, foreground: 324 },
    { dir: 'mipmap-xxxhdpi', launcher: 192, foreground: 432 },
  ];

  for (const d of launcherDensities) {
    const targetDir = path.join(ANDROID_RES_DIR, d.dir);
    ensureDir(targetDir);
    await renderPaddedEmblemOnBlack(d.launcher, 0.68, path.join(targetDir, 'ic_launcher.png'));
    await renderRoundLauncher(d.launcher, path.join(targetDir, 'ic_launcher_round.png'));
    // Adaptive icon safe zone is inner 66% (72dp of 108dp), so 0.54 fits crisply inside adaptive mask
    await renderTransparentForeground(
      d.foreground,
      0.54,
      path.join(targetDir, 'ic_launcher_foreground.png')
    );
  }

  // Android 12+ adaptive background color
  const valuesDir = path.join(ANDROID_RES_DIR, 'values');
  ensureDir(valuesDir);
  fs.writeFileSync(
    path.join(valuesDir, 'ic_launcher_background.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#000000</color>\n</resources>\n`,
    'utf-8'
  );

  // Capacitor Splash screens
  const splashTargets = [
    { dir: 'drawable', w: 480, h: 800 },
    { dir: 'drawable-port-mdpi', w: 320, h: 480 },
    { dir: 'drawable-port-hdpi', w: 480, h: 800 },
    { dir: 'drawable-port-xhdpi', w: 720, h: 1280 },
    { dir: 'drawable-port-xxhdpi', w: 960, h: 1600 },
    { dir: 'drawable-port-xxxhdpi', w: 1280, h: 1920 },
    { dir: 'drawable-land-mdpi', w: 480, h: 320 },
    { dir: 'drawable-land-hdpi', w: 800, h: 480 },
    { dir: 'drawable-land-xhdpi', w: 1280, h: 720 },
    { dir: 'drawable-land-xxhdpi', w: 1600, h: 960 },
    { dir: 'drawable-land-xxxhdpi', w: 1920, h: 1280 },
  ];

  for (const s of splashTargets) {
    const dirPath = path.join(ANDROID_RES_DIR, s.dir);
    ensureDir(dirPath);
    await renderSplashImage(s.w, s.h, path.join(dirPath, 'splash.png'));
  }

  console.log('Generated native Android mipmap & splash assets in android/app/src/main/res/');
}

async function main() {
  await generatePwaIcons();
  await generateAndroidResources();
}

main().catch((err) => {
  console.error('Asset generation failed:', err);
  process.exit(1);
});
