import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Info,
  Loader2,
  Minus,
  Move,
  Plus,
  RotateCcw,
  Sparkles,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { confirmExtractedPlayerProfile } from '../lib/guildService';
import { formatFirestoreErrorMessage } from '../lib/firestoreUtils';
import {
  buildHorizontalBannerBoxAroundAvatar,
  computeSquareCropGeometry,
  cropBoxFromScreenshot,
  resizeSquareCropFromCorner,
  type CropResizeCorner,
  type SquareCropState,
} from '../lib/imageCropUtils';
import type { ProfileAnalysisResult, ProfileBoundingBox } from '../types/guild';

export interface ManualCropSavedMeta {
  uid: string;
  ign: string;
  avatarUrl: string;
  bannerUrl: string;
  storageSynced: boolean;
  storageWarning: string | null;
}

interface ManualAvatarCropModalProps {
  screenshotDataUrl: string;
  isOpen: boolean;
  onClose: () => void;
  analysis?: ProfileAnalysisResult | null;
  /** When true, saves draft profile & returns user to the Profile Analysis screen with Continue button */
  deferCompletion?: boolean;
  onCropConfirmed?: (
    croppedDataUrl: string,
    box: ProfileBoundingBox,
    savedMeta?: ManualCropSavedMeta
  ) => void;
  onSaveSuccess?: (savedAvatarUrl: string) => void;
}

const DEFAULT_CROP_BOX: SquareCropState = { x: 58, y: 12, size: 16 };

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hasCanvasVisibleDetail(canvas: HTMLCanvasElement): boolean {
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) return true;
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    if (!data || data.length < 16) return false;
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 16) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      sum += lum;
      sumSq += lum * lum;
      count += 1;
    }
    if (count === 0) return false;
    const mean = sum / count;
    const stdev = Math.sqrt(Math.max(0, sumSq / count - mean * mean));
    return stdev >= 4.2;
  } catch {
    return true;
  }
}

export function ManualAvatarCropModal({
  screenshotDataUrl,
  isOpen,
  onClose,
  analysis,
  deferCompletion = false,
  onCropConfirmed,
  onSaveSuccess,
}: ManualAvatarCropModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [cropBox, setCropBox] = useState<SquareCropState>(DEFAULT_CROP_BOX);

  const [ignInput, setIgnInput] = useState('');
  const [uidInput, setUidInput] = useState('');

  const [interactionMode, setInteractionMode] = useState<'none' | 'drag_box' | 'resize' | 'pan'>('none');
  const [resizeCorner, setResizeCorner] = useState<CropResizeCorner>('se');
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [boxStart, setBoxStart] = useState<SquareCropState>(DEFAULT_CROP_BOX);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  const [previewReady, setPreviewReady] = useState(false);
  const [previewHasDetail, setPreviewHasDetail] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [successMsg, setSuccessMsg] = useState(false);
  const [storageNote, setStorageNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pinchDistRef = useRef<number | null>(null);
  const pinchZoomRef = useRef<number>(1);

  const squareGeometry = useMemo(() => {
    return computeSquareCropGeometry(
      cropBox,
      naturalSize?.w || 1280,
      naturalSize?.h || 720
    );
  }, [cropBox, naturalSize]);

  const applyInitialBoxForDims = (imgW: number, imgH: number) => {
    const minDim = Math.min(imgW, imgH);
    if (analysis?.avatarBox) {
      const boxSidePx = Math.max(
        (analysis.avatarBox.width / 100) * imgW,
        (analysis.avatarBox.height / 100) * imgH
      );
      const exactSize = clampNum(Math.round((boxSidePx / minDim) * 100), 5, 65);
      setCropBox({
        x: clampNum(analysis.avatarBox.x, 0, 95),
        y: clampNum(analysis.avatarBox.y, 0, 95),
        size: exactSize,
      });
    } else if (imgH > imgW) {
      // Dynamic default for portrait layout: upper-left avatar area inside top player card
      setCropBox({ x: 8, y: 12, size: 18 });
    } else {
      setCropBox(DEFAULT_CROP_BOX);
    }
  };

  // Reset state cleanly whenever modal opens or screenshot changes
  useEffect(() => {
    if (!isOpen) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setProcessing(false);
    setSuccessMsg(false);
    setStorageNote(null);
    setErrorMsg(null);
    setInteractionMode('none');
    setPreviewReady(false);

    const detectedIgn =
      analysis?.ign &&
      !['unable to detect', 'pending verification', 'player'].includes(analysis.ign.toLowerCase())
        ? analysis.ign.trim()
        : '';
    const detectedUid =
      analysis?.uid && /^[0-9]{5,15}$/.test(analysis.uid.replace(/\D/g, ''))
        ? analysis.uid.replace(/\D/g, '')
        : '';
    setIgnInput(detectedIgn);
    setUidInput(detectedUid);

    const el = imageRef.current;
    if (el && el.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
      const w = el.naturalWidth;
      const h = el.naturalHeight;
      setNaturalSize({ w, h });
      applyInitialBoxForDims(w, h);
    } else if (analysis?.avatarBox) {
      setCropBox({
        x: clampNum(analysis.avatarBox.x, 0, 92),
        y: clampNum(analysis.avatarBox.y, 0, 92),
        size: clampNum(Math.max(analysis.avatarBox.width, analysis.avatarBox.height), 5, 65),
      });
    } else {
      setCropBox(DEFAULT_CROP_BOX);
    }
  }, [isOpen, screenshotDataUrl, analysis]);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const imgEl = e.currentTarget;
    const w = imgEl.naturalWidth || imgEl.width || 1280;
    const h = imgEl.naturalHeight || imgEl.height || 720;
    setNaturalSize({ w, h });
    applyInitialBoxForDims(w, h);
  };

  // Synchronous 60fps 1:1 live canvas preview whenever crop box or image changes
  useEffect(() => {
    if (!isOpen || !screenshotDataUrl || !naturalSize) return;
    const imgEl = imageRef.current;
    const canvas = previewCanvasRef.current;
    if (!imgEl || !canvas || !imgEl.complete || imgEl.naturalWidth <= 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const { leftPct, topPct, sidePx, imgW, imgH } = squareGeometry;
    const side = Math.max(4, Math.min(Math.round(sidePx), imgW, imgH));
    const sx = Math.max(0, Math.min(imgW - side, Math.round((leftPct / 100) * imgW)));
    const sy = Math.max(0, Math.min(imgH - side, Math.round((topPct / 100) * imgH)));

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(imgEl, sx, sy, side, side, 0, 0, canvas.width, canvas.height);
    setPreviewReady(true);
    setPreviewHasDetail(hasCanvasVisibleDetail(canvas));
  }, [isOpen, screenshotDataUrl, naturalSize, squareGeometry]);

  // Keyboard arrow support when modal is open and user isn't typing in IGN/UID fields
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const step = zoom >= 2 ? 0.8 : 1.5;
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCropBox((prev) => ({
          ...prev,
          y: clampNum(prev.y - step, 0, Math.max(0, 100 - squareGeometry.heightPct)),
        }));
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCropBox((prev) => ({
          ...prev,
          y: clampNum(prev.y + step, 0, Math.max(0, 100 - squareGeometry.heightPct)),
        }));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCropBox((prev) => ({
          ...prev,
          x: clampNum(prev.x - step, 0, Math.max(0, 100 - squareGeometry.widthPct)),
        }));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCropBox((prev) => ({
          ...prev,
          x: clampNum(prev.x + step, 0, Math.max(0, 100 - squareGeometry.widthPct)),
        }));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, zoom, squareGeometry.widthPct, squareGeometry.heightPct]);

  if (!isOpen) return null;

  const getInitialBox = (): SquareCropState => {
    if (analysis?.avatarBox && naturalSize) {
      const minDim = Math.min(naturalSize.w, naturalSize.h);
      const boxSidePx = Math.max(
        (analysis.avatarBox.width / 100) * naturalSize.w,
        (analysis.avatarBox.height / 100) * naturalSize.h
      );
      return {
        x: clampNum(analysis.avatarBox.x, 0, 95),
        y: clampNum(analysis.avatarBox.y, 0, 95),
        size: clampNum(Math.round((boxSidePx / minDim) * 100), 5, 65),
      };
    }
    if (naturalSize && naturalSize.h > naturalSize.w) {
      return { x: 8, y: 12, size: 18 };
    }
    return DEFAULT_CROP_BOX;
  };

  const nudgeStepPct = zoom >= 2 ? 1.2 : 2.2;

  const handleZoomIn = () => setZoom((z) => clampNum(Number((z + 0.35).toFixed(2)), 1, 4));
  const handleZoomOut = () => {
    const nextZoom = clampNum(Number((zoom - 0.35).toFixed(2)), 1, 4);
    setZoom(nextZoom);
    if (nextZoom <= 1.01) {
      setPan({ x: 0, y: 0 });
    }
  };

  const handleMoveUp = () => {
    setCropBox((prev) => ({
      ...prev,
      y: clampNum(prev.y - nudgeStepPct, 0, Math.max(0, 100 - squareGeometry.heightPct)),
    }));
  };

  const handleMoveDown = () => {
    setCropBox((prev) => ({
      ...prev,
      y: clampNum(prev.y + nudgeStepPct, 0, Math.max(0, 100 - squareGeometry.heightPct)),
    }));
  };

  const handleMoveLeft = () => {
    setCropBox((prev) => ({
      ...prev,
      x: clampNum(prev.x - nudgeStepPct, 0, Math.max(0, 100 - squareGeometry.widthPct)),
    }));
  };

  const handleMoveRight = () => {
    setCropBox((prev) => ({
      ...prev,
      x: clampNum(prev.x + nudgeStepPct, 0, Math.max(0, 100 - squareGeometry.widthPct)),
    }));
  };

  const handleSliderChange = (newSizeRaw: number) => {
    const newSize = clampNum(newSizeRaw, 5, 65);
    const w = naturalSize?.w || 1280;
    const h = naturalSize?.h || 720;
    const minDim = Math.min(w, h);
    const newSidePx = (newSize / 100) * minDim;
    const newW = Math.min(100, (newSidePx / w) * 100);
    const newH = Math.min(100, (newSidePx / h) * 100);

    setCropBox((prev) => {
      const centerX = prev.x + squareGeometry.widthPct / 2;
      const centerY = prev.y + squareGeometry.heightPct / 2;
      return {
        x: clampNum(centerX - newW / 2, 0, Math.max(0, 100 - newW)),
        y: clampNum(centerY - newH / 2, 0, Math.max(0, 100 - newH)),
        size: newSize,
      };
    });
  };

  const handleSizePlus = () => handleSliderChange(cropBox.size + 2);
  const handleSizeMinus = () => handleSliderChange(cropBox.size - 2);

  const getTouchDistance = (e: React.TouchEvent | TouchEvent) => {
    if (e.touches.length < 2) return 0;
    const dx = e.touches[0].clientX - e.touches[1].clientX;
    const dy = e.touches[0].clientY - e.touches[1].clientY;
    return Math.sqrt(dx * dx + dy * dy);
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      pinchDistRef.current = getTouchDistance(e);
      pinchZoomRef.current = zoom;
      setInteractionMode('none');
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchDistRef.current) {
      const dist = getTouchDistance(e);
      const factor = dist / pinchDistRef.current;
      const nextZoom = clampNum(Number((pinchZoomRef.current * factor).toFixed(2)), 1, 4);
      setZoom(nextZoom);
      if (nextZoom <= 1.01) {
        setPan({ x: 0, y: 0 });
      }
    }
  };

  const handleTouchEnd = () => {
    pinchDistRef.current = null;
  };

  const handlePointerDown = (
    mode: 'drag_box' | 'resize' | 'pan',
    e: React.PointerEvent,
    corner: CropResizeCorner = 'se'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
      // ignore if pointer capture unavailable
    }

    setInteractionMode(mode);
    if (mode === 'resize') {
      setResizeCorner(corner);
    }
    setDragStart({ x: e.clientX, y: e.clientY });
    setBoxStart({
      x: squareGeometry.leftPct,
      y: squareGeometry.topPct,
      size: cropBox.size,
    });
    setPanStart({ x: pan.x, y: pan.y });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (interactionMode === 'none' || !containerRef.current) return;
    e.preventDefault();

    const imgRect = imageRef.current?.getBoundingClientRect();
    const containerRect = containerRef.current.getBoundingClientRect();
    const targetRect =
      imgRect && imgRect.width > 10 && imgRect.height > 10 ? imgRect : containerRect;

    const dxPx = e.clientX - dragStart.x;
    const dyPx = e.clientY - dragStart.y;

    if (interactionMode === 'pan') {
      const maxPanX = Math.max(80, (targetRect.width * Math.max(0, zoom - 1)) / 2 + 60);
      const maxPanY = Math.max(80, (targetRect.height * Math.max(0, zoom - 1)) / 2 + 60);
      setPan({
        x: clampNum(panStart.x + dxPx, -maxPanX, maxPanX),
        y: clampNum(panStart.y + dyPx, -maxPanY, maxPanY),
      });
    } else if (interactionMode === 'drag_box') {
      const dxPct = (dxPx / targetRect.width) * 100;
      const dyPct = (dyPx / targetRect.height) * 100;

      const newX = clampNum(boxStart.x + dxPct, 0, Math.max(0, 100 - squareGeometry.widthPct));
      const newY = clampNum(boxStart.y + dyPct, 0, Math.max(0, 100 - squareGeometry.heightPct));

      setCropBox((prev) => ({
        ...prev,
        x: newX,
        y: newY,
      }));
    } else if (interactionMode === 'resize') {
      const nextBox = resizeSquareCropFromCorner({
        boxStart,
        corner: resizeCorner,
        dxPx,
        dyPx,
        targetRectW: targetRect.width,
        targetRectH: targetRect.height,
        imgW: naturalSize?.w || 1280,
        imgH: naturalSize?.h || 720,
      });
      setCropBox(nextBox);
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    setInteractionMode('none');
  };

  const handleConfirmAndSave = async () => {
    if (!screenshotDataUrl || processing || successMsg) return;
    setErrorMsg(null);
    setStorageNote(null);

    const cleanIgn = ignInput.trim().slice(0, 64);
    const cleanUid = uidInput.replace(/\D/g, '').trim();

    if (!cleanIgn) {
      setErrorMsg('Please enter your in-game Free Fire Nickname (IGN) before saving.');
      return;
    }
    if (!/^[0-9]{5,15}$/.test(cleanUid)) {
      setErrorMsg('Please enter a valid Free Fire numeric UID (5 to 15 digits) before saving.');
      return;
    }

    if (
      !Number.isFinite(squareGeometry.leftPct) ||
      !Number.isFinite(squareGeometry.topPct) ||
      !Number.isFinite(squareGeometry.widthPct) ||
      !Number.isFinite(squareGeometry.heightPct) ||
      squareGeometry.sidePx < 8
    ) {
      setErrorMsg('Selected crop square is too small or invalid. Please resize around your avatar.');
      return;
    }

    if (previewReady && !previewHasDetail) {
      setErrorMsg(
        'Selected crop region looks blank or uniform. Drag the red square over your actual Free Fire profile avatar icon.'
      );
      return;
    }

    setProcessing(true);
    try {
      const exactBox: ProfileBoundingBox = {
        x: Number(squareGeometry.leftPct.toFixed(2)),
        y: Number(squareGeometry.topPct.toFixed(2)),
        width: Number(squareGeometry.widthPct.toFixed(2)),
        height: Number(squareGeometry.heightPct.toFixed(2)),
      };

      let finalCropped: string | null = await cropBoxFromScreenshot(screenshotDataUrl, exactBox, {
        maxW: 220,
        maxH: 220,
        square: true,
        maxChars: 200000,
        minPx: 6,
        format: 'png',
      });

      if (!finalCropped && previewCanvasRef.current && previewReady) {
        finalCropped = previewCanvasRef.current.toDataURL('image/png');
      }

      if (!finalCropped || !finalCropped.startsWith('data:image/')) {
        throw new Error('Unable to generate avatar crop from selection. Please adjust the red square.');
      }

      const imgW = naturalSize?.w || 1280;
      const imgH = naturalSize?.h || 720;
      const bannerBoxCandidate = buildHorizontalBannerBoxAroundAvatar(
        exactBox,
        imgW,
        imgH,
        analysis?.bannerBox
      );

      const fallbackBanner = await cropBoxFromScreenshot(screenshotDataUrl, bannerBoxCandidate, {
        maxW: 900,
        maxH: 300,
        square: false,
        maxChars: 145000,
        minPx: 4,
      });

      const resolvedAnalysis: ProfileAnalysisResult = {
        ign: cleanIgn,
        uid: cleanUid,
        level: analysis?.level ?? null,
        totalGlory: analysis?.totalGlory ?? analysis?.otherDetails?.totalGlory ?? null,
        avatarBox: exactBox,
        avatarCropMeta: {
          ...exactBox,
          zoom: Number(zoom.toFixed(2)),
        },
        bannerBox: bannerBoxCandidate,
        otherDetails: analysis?.otherDetails ?? null,
        isFreeFireProfile: true,
        clarityReason: null,
        certain: true,
        analysisProof: 'manual_override',
        issuedAt: Date.now(),
        modelUsed: analysis?.modelUsed ? `${analysis.modelUsed}+manual` : 'manual-crop',
      };

      const savedResult = await confirmExtractedPlayerProfile({
        analysis: resolvedAnalysis,
        croppedAvatarDataUrl: finalCropped,
        croppedBannerDataUrl: fallbackBanner || finalCropped,
        screenshotDataUrl,
        avatarCropMeta: {
          ...exactBox,
          zoom: Number(zoom.toFixed(2)),
        },
        // Use Firebase Storage when available, and reliably save compact PNG/JPEG to Firestore if bucket isn't provisioned
        requireStorageAvatar: false,
        onboardingCompleted: !deferCompletion,
      });

      if (savedResult.storageWarning) {
        setStorageNote(savedResult.storageWarning);
      }

      setSuccessMsg(true);
      if (onSaveSuccess) {
        onSaveSuccess(savedResult.avatarUrl);
      }
      if (onCropConfirmed) {
        onCropConfirmed(finalCropped, exactBox, savedResult);
      }
      setTimeout(() => {
        onClose();
      }, savedResult.storageWarning ? 1100 : 700);
    } catch (err) {
      setProcessing(false);
      setErrorMsg(
        formatFirestoreErrorMessage(
          err,
          'Unable to save selected avatar. Please verify your internet connection and permissions.'
        )
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/96 backdrop-blur-xl flex flex-col p-3 sm:p-5 overflow-y-auto text-white"
    >
      <div className="max-w-xl w-full mx-auto flex flex-col min-h-full py-2 space-y-3">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#121218]/95 border border-[#DC143C]/40 shrink-0 shadow-[0_10px_30px_rgba(220,20,60,0.15)]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#DC143C]/30 to-black border border-[#DC143C]/60 flex items-center justify-center text-[#DC143C] shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-display font-bold tracking-wider uppercase text-white truncate">
                PRIME FLICK Avatar Crop Editor
              </h2>
              <p className="text-[10px] font-mono text-zinc-400 truncate">
                1:1 Square Selection · Drag, Resize &amp; Save
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1 bg-black/80 rounded-xl p-1 border border-zinc-800">
              <button
                type="button"
                onClick={handleZoomOut}
                aria-label="Zoom Out"
                className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-xs font-bold cursor-pointer transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="px-2 text-xs font-mono font-semibold text-zinc-300">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                onClick={handleZoomIn}
                aria-label="Zoom In"
                className="w-8 h-8 rounded-lg bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-xs font-bold cursor-pointer transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-9 h-9 rounded-xl bg-zinc-800 hover:bg-zinc-700 flex items-center justify-center text-zinc-300 hover:text-white cursor-pointer transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-2xl bg-[#DC143C]/20 border border-[#DC143C]/60 p-3.5 text-xs text-red-200 flex items-start gap-2.5 shadow-lg"
          >
            <AlertCircle className="w-4 h-4 text-[#DC143C] shrink-0 mt-0.5" />
            <span className="leading-relaxed">{errorMsg}</span>
          </div>
        )}

        {storageNote && (
          <div className="rounded-2xl bg-amber-500/15 border border-amber-500/45 p-3 text-[11px] text-amber-200 flex items-start gap-2">
            <Info className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <span className="leading-relaxed">
              Saved avatar directly to your profile ({storageNote})
            </span>
          </div>
        )}

        {/* Interactive Image Canvas Viewport */}
        <div
          ref={containerRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onPointerDown={(e) => handlePointerDown('pan', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative h-[270px] sm:h-[330px] w-full overflow-hidden rounded-2xl bg-[#08080A] border border-zinc-800/80 flex items-center justify-center touch-none select-none shadow-[inset_0_0_40px_rgba(0,0,0,0.9)] cursor-grab active:cursor-grabbing"
        >
          <div
            className="relative inline-flex items-center justify-center transition-transform duration-75 ease-out"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            <img
              ref={imageRef}
              src={screenshotDataUrl}
              alt="Upload crop target"
              onLoad={handleImageLoad}
              className="max-h-[260px] sm:max-h-[320px] max-w-full w-auto h-auto object-contain pointer-events-none select-none block"
              draggable={false}
            />

            {/* Exact 1:1 Pixel-Synced Square Crop Frame with 4 interactive corner handles */}
            <div
              className="absolute border-2 border-[#DC143C] bg-[#DC143C]/20 cursor-move shadow-[0_0_24px_rgba(220,20,60,0.65)] touch-none"
              style={{
                left: `${squareGeometry.leftPct}%`,
                top: `${squareGeometry.topPct}%`,
                width: `${squareGeometry.widthPct}%`,
                height: `${squareGeometry.heightPct}%`,
              }}
              onPointerDown={(e) => handlePointerDown('drag_box', e)}
            >
              {/* Top-left corner resize handle */}
              <div
                onPointerDown={(e) => handlePointerDown('resize', e, 'nw')}
                title="Drag corner to resize"
                className="absolute -top-2.5 -left-2.5 w-6 h-6 flex items-center justify-center cursor-nwse-resize touch-none"
              >
                <div className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[#DC143C] shadow" />
              </div>

              {/* Top-right corner resize handle */}
              <div
                onPointerDown={(e) => handlePointerDown('resize', e, 'ne')}
                title="Drag corner to resize"
                className="absolute -top-2.5 -right-2.5 w-6 h-6 flex items-center justify-center cursor-nesw-resize touch-none"
              >
                <div className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[#DC143C] shadow" />
              </div>

              {/* Bottom-left corner resize handle */}
              <div
                onPointerDown={(e) => handlePointerDown('resize', e, 'sw')}
                title="Drag corner to resize"
                className="absolute -bottom-2.5 -left-2.5 w-6 h-6 flex items-center justify-center cursor-nesw-resize touch-none"
              >
                <div className="w-3.5 h-3.5 rounded-full bg-white border-2 border-[#DC143C] shadow" />
              </div>

              {/* Bottom-right primary touch resize handle */}
              <div
                onPointerDown={(e) => handlePointerDown('resize', e, 'se')}
                title="Drag to resize crop square"
                className="absolute -bottom-3 -right-3 w-8 h-8 bg-[#DC143C] rounded-full flex items-center justify-center cursor-nwse-resize border-2 border-white shadow-[0_0_12px_rgba(220,20,60,0.85)] touch-none active:scale-110 transition-transform"
              >
                <div className="w-2.5 h-2.5 rounded-full bg-white" />
              </div>

              <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-65">
                <div className="w-1.5 h-1.5 rounded-full bg-[#DC143C] shadow-[0_0_6px_white]" />
              </div>
            </div>
          </div>

          <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-xl bg-black/85 border border-zinc-700/80 text-[10px] font-mono text-zinc-200 pointer-events-none backdrop-blur-md flex items-center gap-1.5">
            <Move className="w-3 h-3 text-[#DC143C]" />
            <span>1:1 Square · Drag box or corners</span>
          </div>
        </div>

        {/* Crop Adjustment Controls */}
        <div className="rounded-2xl bg-[#121218]/95 border border-zinc-800/90 p-3.5 space-y-3 shadow-xl">
          <div className="flex items-center justify-between pb-1 border-b border-zinc-800">
            <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-300 font-display">
              Precision Crop Controls
            </span>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
                setCropBox(getInitialBox());
              }}
              className="min-h-[34px] px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-[11px] font-semibold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          {/* Box Scale Controls */}
          <div className="rounded-xl bg-black/85 border border-zinc-800 p-3 space-y-2 shadow-inner">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-300">Avatar Box Size</span>
              <span className="font-mono text-[#DC143C] font-bold text-sm">
                {Math.round(cropBox.size)}%
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleSizeMinus}
                aria-label="Decrease crop size"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 text-white flex items-center justify-center cursor-pointer transition-colors active:scale-95"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="range"
                min="5"
                max="65"
                step="1"
                value={Math.round(cropBox.size)}
                onChange={(e) => handleSliderChange(Number(e.target.value))}
                className="flex-1 accent-[#DC143C] h-2 bg-zinc-800 rounded-lg cursor-pointer"
              />
              <button
                type="button"
                onClick={handleSizePlus}
                aria-label="Increase crop size"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 text-white flex items-center justify-center cursor-pointer transition-colors active:scale-95"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Touch Directional Controls */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={handleMoveUp}
              className="min-h-[44px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 hover:border-[#DC143C]/60 text-white flex items-center justify-center gap-1.5 font-bold text-[11px] uppercase tracking-wider cursor-pointer active:scale-95"
            >
              <ArrowUp className="w-4 h-4 text-[#DC143C]" />
              <span>Move Up</span>
            </button>

            <button
              type="button"
              onClick={handleMoveDown}
              className="min-h-[44px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 hover:border-[#DC143C]/60 text-white flex items-center justify-center gap-1.5 font-bold text-[11px] uppercase tracking-wider cursor-pointer active:scale-95"
            >
              <ArrowDown className="w-4 h-4 text-[#DC143C]" />
              <span>Move Down</span>
            </button>

            <button
              type="button"
              onClick={handleMoveLeft}
              className="min-h-[44px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 hover:border-[#DC143C]/60 text-white flex items-center justify-center gap-1.5 font-bold text-[11px] uppercase tracking-wider cursor-pointer active:scale-95"
            >
              <ArrowLeft className="w-4 h-4 text-[#DC143C]" />
              <span>Move Left</span>
            </button>

            <button
              type="button"
              onClick={handleMoveRight}
              className="min-h-[44px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 hover:border-[#DC143C]/60 text-white flex items-center justify-center gap-1.5 font-bold text-[11px] uppercase tracking-wider cursor-pointer active:scale-95"
            >
              <span>Move Right</span>
              <ArrowRight className="w-4 h-4 text-[#DC143C]" />
            </button>
          </div>

          {/* Player IGN & UID Confirmation Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <label className="block text-[11px] text-zinc-400">
              Free Fire IGN (Player Name)
              <input
                type="text"
                value={ignInput}
                onChange={(e) => setIgnInput(e.target.value)}
                placeholder="Enter exact in-game name"
                maxLength={64}
                className="mt-1 w-full px-3 py-2 rounded-xl bg-black/85 border border-zinc-800 focus:border-[#DC143C] text-xs text-white focus:outline-none"
              />
            </label>
            <label className="block text-[11px] text-zinc-400">
              Free Fire UID (5-15 digits)
              <input
                type="text"
                inputMode="numeric"
                value={uidInput}
                onChange={(e) => setUidInput(e.target.value.replace(/\D/g, '').slice(0, 15))}
                placeholder="e.g. 9756424325"
                className="mt-1 w-full px-3 py-2 rounded-xl bg-black/85 border border-zinc-800 focus:border-[#DC143C] text-xs font-mono text-white focus:outline-none"
              />
            </label>
          </div>
        </div>

        {/* Bottom Footer: Live Synchronous 1:1 Preview + Confirm & Save */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-3.5 rounded-2xl bg-[#121218]/95 border border-zinc-800 shrink-0 shadow-2xl">
          <div className="flex items-center gap-3.5 w-full sm:w-auto">
            <div className="w-16 h-16 aspect-square rounded-2xl overflow-hidden border-2 border-[#DC143C] bg-black shadow-[0_0_15px_rgba(220,20,60,0.5)] shrink-0 flex items-center justify-center relative">
              <canvas
                ref={previewCanvasRef}
                width={160}
                height={160}
                className={`w-full h-full block ${previewReady ? 'opacity-100' : 'opacity-0'}`}
              />
              {!previewReady && (
                <div className="absolute inset-0 bg-zinc-800 animate-pulse" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white font-display uppercase tracking-wider">
                Live Avatar Preview (1:1)
              </div>
              <div className="text-[11px] text-zinc-400">
                {successMsg ? (
                  <span className="text-emerald-400 font-semibold">Avatar Saved!</span>
                ) : processing ? (
                  <span className="text-amber-400 font-semibold animate-pulse">
                    Saving avatar &amp; profile...
                  </span>
                ) : !previewHasDetail ? (
                  <span className="text-amber-400 font-semibold">
                    Area looks empty · Drag onto square avatar
                  </span>
                ) : (
                  <span className="text-zinc-300">
                    {Math.round(squareGeometry.sidePx)}×{Math.round(squareGeometry.sidePx)}px · Ready
                    to confirm
                  </span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={!screenshotDataUrl || processing || successMsg}
            onClick={() => void handleConfirmAndSave()}
            className="w-full sm:w-auto min-h-[48px] px-7 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-50 text-xs font-bold uppercase tracking-wider text-white inline-flex items-center justify-center gap-2 shadow-[0_6px_24px_rgba(220,20,60,0.45)] cursor-pointer transition-colors"
          >
            {processing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Avatar...</span>
              </>
            ) : successMsg ? (
              <>
                <Check className="w-4 h-4 text-emerald-400" />
                <span className="text-emerald-300">Avatar Confirmed!</span>
              </>
            ) : (
              <>
                <Check className="w-4 h-4" />
                <span>Confirm &amp; Save</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
