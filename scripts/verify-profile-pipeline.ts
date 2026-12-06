import assert from 'node:assert/strict';
import sharp from 'sharp';
import { locateOrRefineSquareAvatarWithPixels } from '../server/avatarCvLocator.ts';
import { extractAndVerifyFreeFireProfile, type VisionCallRunner } from '../server/profileExtractor.ts';
import {
  parseRawBoundingBox,
  validateAvatarBoxGeometry,
  validateBannerBoxGeometry,
  type ImageDimensions,
} from '../server/visionGeometry.ts';
import {
  buildHorizontalBannerBoxAroundAvatar,
  computeSquareCropGeometry,
  resizeSquareCropFromCorner,
} from '../src/lib/imageCropUtils.ts';
import { diagnoseFirebaseStorageError } from '../src/lib/storageUtils.ts';

async function createSyntheticFreeFireScreenshot(
  width: number,
  height: number,
  layout: 'landscape' | 'portrait'
): Promise<{
  buffer: Buffer;
  dims: ImageDimensions;
  expectedAvatarPx: { x: number; y: number; side: number };
  nicknameBoxPct: { x: number; y: number; width: number; height: number };
  headerPanelBoxPct: { x: number; y: number; width: number; height: number };
  characterBoxPct: { x: number; y: number; width: number; height: number };
}> {
  const avSide = layout === 'landscape' ? Math.round(height * 0.14) : Math.round(width * 0.14);
  const panelX = layout === 'landscape' ? Math.round(width * 0.54) : Math.round(width * 0.05);
  const panelY = layout === 'landscape' ? Math.round(height * 0.08) : Math.round(height * 0.06);
  const panelW = layout === 'landscape' ? Math.round(width * 0.42) : Math.round(width * 0.9);
  const panelH = Math.round(avSide * 2.5);

  const avX = panelX + Math.round(avSide * 0.15);
  const avY = panelY + Math.round(avSide * 0.15);

  const nickX = avX + avSide + Math.round(avSide * 0.16);
  const nickY = avY + Math.round(avSide * 0.1);
  const nickW = Math.round(panelW * 0.48);
  const nickH = Math.round(avSide * 0.38);

  const charX = layout === 'landscape' ? Math.round(width * 0.28) : Math.round(width * 0.25);
  const charY = layout === 'landscape' ? Math.round(height * 0.18) : Math.round(height * 0.42);
  const charW = Math.round(width * 0.22);
  const charH = Math.round(height * 0.65);

  const svg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#141320"/>
        <stop offset="100%" stop-color="#22121a"/>
      </linearGradient>
      <linearGradient id="avGrad" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#f97316"/>
        <stop offset="50%" stop-color="#dc143c"/>
        <stop offset="100%" stop-color="#1d4ed8"/>
      </linearGradient>
    </defs>
    <rect width="100%" height="100%" fill="url(#bg)"/>
    <!-- Standing central 3D character placeholder -->
    <rect x="${charX}" y="${charY}" width="${charW}" height="${charH}" rx="18" fill="#3a2f4d" stroke="#8b5cf6" stroke-width="3"/>
    <circle cx="${charX + charW / 2}" cy="${charY + charH * 0.16}" r="${Math.round(charW * 0.24)}" fill="#e2e8f0"/>

    <!-- Header panel card -->
    <rect x="${panelX}" y="${panelY}" width="${panelW}" height="${panelH}" rx="8" fill="#1e2430" stroke="#475569" stroke-width="2"/>
    <!-- Wide banner nameplate strip -->
    <rect x="${avX}" y="${avY - 2}" width="${panelW - Math.round(avSide * 0.3)}" height="${Math.round(avSide * 1.06)}" fill="#263248" stroke="#38bdf8" stroke-width="1"/>
    <!-- Crisp bordered square profile avatar immediately left of player name -->
    <rect x="${avX}" y="${avY}" width="${avSide}" height="${avSide}" fill="url(#avGrad)" stroke="#ffffff" stroke-width="3"/>
    <circle cx="${avX + avSide * 0.5}" cy="${avY + avSide * 0.42}" r="${Math.round(avSide * 0.24)}" fill="#fef3c7"/>
    <rect x="${avX + avSide * 0.22}" y="${avY + avSide * 0.68}" width="${Math.round(avSide * 0.56)}" height="${Math.round(avSide * 0.2)}" fill="#facc15"/>

    <!-- Player Name / Level / UID -->
    <text x="${nickX}" y="${nickY + Math.round(nickH * 0.78)}" fill="#ffffff" font-family="Arial, sans-serif" font-size="${Math.max(14, Math.round(avSide * 0.26))}" font-weight="bold">PRIME x ZIXU</text>
    <text x="${nickX}" y="${avY + Math.round(avSide * 0.92)}" fill="#cbd5e1" font-family="Arial, sans-serif" font-size="${Math.max(12, Math.round(avSide * 0.2))}">UID: 18975818095 · Lv.22 · Glory: 48500</text>
  </svg>`;

  const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
  return {
    buffer,
    dims: { width, height },
    expectedAvatarPx: { x: avX, y: avY, side: avSide },
    nicknameBoxPct: {
      x: Number(((nickX / width) * 100).toFixed(2)),
      y: Number(((nickY / height) * 100).toFixed(2)),
      width: Number(((nickW / width) * 100).toFixed(2)),
      height: Number(((nickH / height) * 100).toFixed(2)),
    },
    headerPanelBoxPct: {
      x: Number(((panelX / width) * 100).toFixed(2)),
      y: Number(((panelY / height) * 100).toFixed(2)),
      width: Number(((panelW / width) * 100).toFixed(2)),
      height: Number(((panelH / height) * 100).toFixed(2)),
    },
    characterBoxPct: {
      x: Number(((charX / width) * 100).toFixed(2)),
      y: Number(((charY / height) * 100).toFixed(2)),
      width: Number(((charW / width) * 100).toFixed(2)),
      height: Number(((charH / height) * 100).toFixed(2)),
    },
  };
}

async function runTests() {
  console.log('1. Testing parseRawBoundingBox 0..1000 / 0..1 / pixels / arrays...');
  const dims1280: ImageDimensions = { width: 1280, height: 590 };
  // On 1280x590, an avatar on 0..1000 grid around x=780,y=110,w=65,h=140 must be parsed as 0..1000 (78%,11%,6.5%,14%), NOT raw pixels
  const gridObj = parseRawBoundingBox(
    { x: 780, y: 110, width: 65, height: 140 },
    dims1280,
    { isSquareHint: true }
  );
  assert.ok(gridObj, 'Expected 0..1000 grid object to parse');
  assert.ok(gridObj.x >= 77 && gridObj.x <= 79, `Expected x ~78%, got ${gridObj.x}`);
  assert.ok(gridObj.width >= 6 && gridObj.width <= 7, `Expected width ~6.5%, got ${gridObj.width}`);

  const arrBox = parseRawBoundingBox([110, 780, 250, 845], dims1280, { isSquareHint: true });
  assert.ok(arrBox && Math.abs(arrBox.x - 78) < 0.5 && Math.abs(arrBox.y - 11) < 0.5);

  console.log('2. Testing validateAvatarBoxGeometry & validateBannerBoxGeometry rejection rules...');
  const nickLandscape = { x: 64, y: 12, width: 14, height: 4 };
  const charLandscape = { x: 28, y: 18, width: 22, height: 65 };
  // Should reject central standing character selected as avatar
  const charReject = validateAvatarBoxGeometry(
    { x: 30, y: 20, width: 12, height: 22 },
    { width: 1280, height: 720 },
    { characterBox: charLandscape, nicknameBox: nickLandscape }
  );
  assert.equal(charReject.valid, false, 'Central character must be rejected as avatar');

  // Should reject region to the right of player name
  const rightReject = validateAvatarBoxGeometry(
    { x: 82, y: 10, width: 8, height: 14 },
    { width: 1280, height: 720 },
    { nicknameBox: nickLandscape }
  );
  assert.equal(rightReject.valid, false, 'Region right of player name must be rejected');

  // Should reject portrait-tall or full-screen banner
  const squareBannerReject = validateBannerBoxGeometry(
    { x: 56, y: 10, width: 9, height: 15 },
    { width: 1280, height: 720 },
    { x: 56, y: 10, width: 9, height: 15 }
  );
  assert.equal(squareBannerReject.valid, false, 'Square box must be rejected as banner');

  console.log('3. Testing dynamic pixel CV avatar recovery (Landscape 1280x720)...');
  const synLand = await createSyntheticFreeFireScreenshot(1280, 720, 'landscape');
  const cvLand = await locateOrRefineSquareAvatarWithPixels(synLand.buffer, synLand.dims, {
    nicknameBox: synLand.nicknameBoxPct,
    headerPanelBox: synLand.headerPanelBoxPct,
    characterBox: synLand.characterBoxPct,
  });
  assert.ok(cvLand && cvLand.box, 'CV locator must find bordered square avatar left of nickname');
  const detectedCenterX = ((cvLand.box.x + cvLand.box.width / 2) / 100) * synLand.dims.width;
  const detectedCenterY = ((cvLand.box.y + cvLand.box.height / 2) / 100) * synLand.dims.height;
  const expectedCenterX = synLand.expectedAvatarPx.x + synLand.expectedAvatarPx.side / 2;
  const expectedCenterY = synLand.expectedAvatarPx.y + synLand.expectedAvatarPx.side / 2;
  assert.ok(
    Math.abs(detectedCenterX - expectedCenterX) <= 18 &&
      Math.abs(detectedCenterY - expectedCenterY) <= 18,
    `Expected CV avatar center near (${expectedCenterX},${expectedCenterY}), got (${detectedCenterX},${detectedCenterY})`
  );

  console.log('4. Testing full extraction pipeline with Vision missing avatarBox + CV recovery + Total Glory...');
  let stageCounter = 0;
  const mockVisionMissingAvatar: VisionCallRunner = async () => {
    stageCounter += 1;
    if (stageCounter <= 2) {
      // Simulate Vision omitting avatarBox and bannerBox, only reading OCR + nicknameBox + headerPanelBox
      return {
        modelUsed: 'mock-vision',
        content: JSON.stringify({
          isFreeFireProfile: true,
          ign: 'PRIME x ZIXU',
          uid: '18975818095',
          level: 22,
          totalGlory: 48500,
          characterBox: synLand.characterBoxPct,
          headerPanelBox: synLand.headerPanelBoxPct,
          nicknameBox: synLand.nicknameBoxPct,
          avatarBox: null,
          bannerBox: null,
          avatarConfidence: 0.72,
          otherDetails: {
            guildName: 'PRIME FLICK',
            likes: 28,
            rank: 'Heroic',
            signature: 'KHAMOSH HUN KAMZOR NAHI',
            totalGlory: 48500,
          },
          certain: true,
        }),
      };
    }
    // Stage 3 verification accepts recovered crop
    return {
      modelUsed: 'mock-vision',
      content: JSON.stringify({
        isLeftOfPlayerName: true,
        avatarIsValidSquareIcon: true,
        bannerIsValidWideStrip: true,
        cropsAreDistinct: true,
        reason: null,
      }),
    };
  };

  const landOutcome = await extractAndVerifyFreeFireProfile({
    imgBuffer: synLand.buffer,
    groqApiKey: 'test-key',
    callVision: mockVisionMissingAvatar,
    visionModels: ['mock-vision'],
  });
  assert.equal(landOutcome.certain, true, `Expected certain=true, got clarityReason=${landOutcome.clarityReason}`);
  assert.equal(landOutcome.ign, 'PRIME x ZIXU');
  assert.equal(landOutcome.uid, '18975818095');
  assert.equal(landOutcome.level, 22);
  assert.equal(landOutcome.totalGlory, 48500);
  assert.ok(landOutcome.croppedAvatarDataUrl?.startsWith('data:image/png;base64,'));
  assert.ok(landOutcome.croppedBannerDataUrl?.startsWith('data:image/jpeg;base64,'));
  assert.equal(landOutcome.avatarWidth, landOutcome.avatarHeight, 'Extracted avatar must be square 1:1');

  console.log('5. Testing Portrait screenshot (720x1280) with CV recovery + pixel-space horizontal banner fallback...');
  const synPort = await createSyntheticFreeFireScreenshot(720, 1280, 'portrait');
  let portStage = 0;
  const mockVisionPortrait: VisionCallRunner = async () => {
    portStage += 1;
    if (portStage <= 2) {
      return {
        modelUsed: 'mock-vision-portrait',
        content: JSON.stringify({
          isFreeFireProfile: true,
          ign: 'PRIME x ZIXU',
          uid: '18975818095',
          level: 22,
          totalGlory: 12340,
          characterBox: synPort.characterBoxPct,
          headerPanelBox: synPort.headerPanelBoxPct,
          nicknameBox: synPort.nicknameBoxPct,
          avatarBox: null,
          bannerBox: null,
          avatarConfidence: 0.75,
          certain: true,
        }),
      };
    }
    return {
      modelUsed: 'mock-vision-portrait',
      content: JSON.stringify({
        isLeftOfPlayerName: true,
        avatarIsValidSquareIcon: true,
        bannerIsValidWideStrip: true,
        cropsAreDistinct: true,
        reason: null,
      }),
    };
  };

  const portOutcome = await extractAndVerifyFreeFireProfile({
    imgBuffer: synPort.buffer,
    groqApiKey: 'test-key',
    callVision: mockVisionPortrait,
    visionModels: ['mock-vision-portrait'],
  });
  assert.equal(portOutcome.certain, true, `Portrait extraction failed: ${portOutcome.clarityReason}`);
  assert.ok(portOutcome.bannerWidth && portOutcome.bannerHeight && portOutcome.bannerWidth > portOutcome.bannerHeight);
  assert.equal(portOutcome.avatarWidth, portOutcome.avatarHeight);

  console.log('6. Testing Manual Crop Modal 1:1 Geometry, 4-Corner Resize & Portrait Banner Builder...');
  const geomPortrait = computeSquareCropGeometry({ x: 10, y: 12, size: 20 }, 720, 1280);
  const pxW = (geomPortrait.widthPct / 100) * 720;
  const pxH = (geomPortrait.heightPct / 100) * 1280;
  assert.ok(Math.abs(pxW - pxH) < 0.6, `Expected 1:1 square pixels, got ${pxW}x${pxH}`);

  const resizedSe = resizeSquareCropFromCorner({
    boxStart: { x: 10, y: 12, size: 20 },
    corner: 'se',
    dxPx: 40,
    dyPx: 40,
    targetRectW: 360,
    targetRectH: 640,
    imgW: 720,
    imgH: 1280,
  });
  assert.ok(resizedSe.size > 20, 'SE corner drag outward should increase crop size');
  assert.equal(resizedSe.x, 10, 'SE corner drag should keep top-left x anchored');

  const resizedNw = resizeSquareCropFromCorner({
    boxStart: { x: 20, y: 20, size: 20 },
    corner: 'nw',
    dxPx: -30,
    dyPx: -30,
    targetRectW: 360,
    targetRectH: 640,
    imgW: 720,
    imgH: 1280,
  });
  assert.ok(resizedNw.size > 20 && resizedNw.x < 20 && resizedNw.y < 20, 'NW outward drag should move x/y up-left while increasing size');

  const portBanner = buildHorizontalBannerBoxAroundAvatar(
    { x: geomPortrait.leftPct, y: geomPortrait.topPct, width: geomPortrait.widthPct, height: geomPortrait.heightPct },
    720,
    1280
  );
  const portBannerCheck = validateBannerBoxGeometry(portBanner, { width: 720, height: 1280 });
  assert.equal(portBannerCheck.valid, true, `Portrait manual banner invalid: ${portBannerCheck.reason}`);

  console.log('7. Testing Firebase Storage diagnostics for storage/unknown & 404 bucket...');
  const diag404 = diagnoseFirebaseStorageError(
    { code: 'storage/unknown', message: 'Firebase Storage: An unknown error occurred (storage/unknown).' },
    'prime-flick-47b80.firebasestorage.app',
    {
      checkedAt: Date.now(),
      available: false,
      status: 'not_activated',
      bucket: 'prime-flick-47b80.firebasestorage.app',
      statusCode: 404,
      reason: 'Firebase Storage bucket "prime-flick-47b80.firebasestorage.app" is not provisioned (HTTP 404).',
    }
  );
  assert.ok(diag404.includes('not provisioned') || diag404.includes('404'), `Unexpected diagnostic: ${diag404}`);

  const diagUnauth = diagnoseFirebaseStorageError(
    { code: 'storage/unauthorized', message: 'Unauthorized' },
    'prime-flick-47b80.firebasestorage.app',
    {
      checkedAt: Date.now(),
      available: false,
      status: 'permission_error',
      bucket: 'prime-flick-47b80.firebasestorage.app',
      statusCode: 403,
      reason: 'Storage permission denied by rules.',
    }
  );
  assert.ok(diagUnauth.includes('Permission denied') || diagUnauth.includes('rules'));

  console.log('8. Testing CV avatar localization on real Free Fire MAX profile screenshot...');
  const realFfCrop = await sharp(
    'public/assets/aistudio/Screenshot_2026-12-05-16-07-17-267_com.flickwebstudio.primeflick_b7e91a90.jpg'
  )
    .extract({ left: 112, top: 1480, width: 856, height: 396 })
    .resize(1280, 592)
    .png()
    .toBuffer();
  const realCv = await locateOrRefineSquareAvatarWithPixels(
    realFfCrop,
    { width: 1280, height: 592 },
    {
      headerPanelBox: { x: 58.0, y: 12.0, width: 33.0, height: 35.0 },
      nicknameBox: { x: 67.5, y: 24.0, width: 10.5, height: 4.5 },
      characterBox: { x: 34.0, y: 18.0, width: 14.0, height: 70.0 },
    }
  );
  assert.ok(realCv && realCv.box, 'Expected CV locator to detect square avatar on real Free Fire screenshot');
  assert.ok(
    realCv.box.x >= 60 && realCv.box.x <= 68 && realCv.box.y >= 18 && realCv.box.y <= 32,
    `Real Free Fire avatar box out of expected top-right card bounds: ${JSON.stringify(realCv.box)}`
  );

  console.log('ALL PROFILE PIPELINE, CROP, GEOMETRY, AND STORAGE DIAGNOSTIC TESTS PASSED!');
}

runTests().catch((err) => {
  console.error('TEST FAILURE:', err);
  process.exit(1);
});
