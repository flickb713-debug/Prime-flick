import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Camera, Check, RotateCcw, ZoomIn, ZoomOut, X, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, Plus, Minus, Loader2, AlertCircle, Sparkles, Move } from 'lucide-react';
import { cropBoxFromScreenshot } from '../lib/imageCropUtils';
import { confirmExtractedPlayerProfile } from '../lib/guildService';
import type { ProfileAnalysisResult, ProfileBoundingBox } from '../types/guild';

interface ManualAvatarCropModalProps {
  screenshotDataUrl: string;
  isOpen: boolean;
  onClose: () => void;
  analysis?: ProfileAnalysisResult | null;
  onCropConfirmed?: (croppedDataUrl: string, box: ProfileBoundingBox) => void;
  onSaveSuccess?: (savedAvatarUrl: string) => void;
}

export function ManualAvatarCropModal({
  screenshotDataUrl,
  isOpen,
  onClose,
  analysis,
  onCropConfirmed,
  onSaveSuccess,
}: ManualAvatarCropModalProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Initial crop box set over upper-right panel where small square avatar icon is located
  const [cropBox, setCropBox] = useState<{ x: number; y: number; size: number }>({
    x: 58,
    y: 12,
    size: 22,
  });

  const [interactionMode, setInteractionMode] = useState<'none' | 'drag_box' | 'resize' | 'pan'>('none');
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });
  const [boxStart, setBoxStart] = useState({ x: 0, y: 0, size: 22 });
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [successMsg, setSuccessMsg] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pinchDistRef = useRef<number | null>(null);
  const pinchZoomRef = useRef<number>(1);

  useEffect(() => {
    if (isOpen) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      setCropBox({ x: 58, y: 12, size: 22 });
      setPreviewUrl(null);
      setProcessing(false);
      setSuccessMsg(false);
      setErrorMsg(null);
      setInteractionMode('none');
    }
  }, [isOpen, screenshotDataUrl]);

  // Instant live preview update whenever cropBox changes
  const updatePreview = useCallback(async () => {
    if (!screenshotDataUrl) return;
    const normX = Math.max(0, Math.min(100 - cropBox.size, cropBox.x));
    const normY = Math.max(0, Math.min(100 - cropBox.size, cropBox.y));

    const box: ProfileBoundingBox = {
      x: normX,
      y: normY,
      width: cropBox.size,
      height: cropBox.size,
    };

    try {
      const cropped = await cropBoxFromScreenshot(screenshotDataUrl, box, {
        maxW: 240,
        maxH: 240,
        square: true,
        maxChars: 120000,
      });
      setPreviewUrl(cropped);
    } catch {
      setPreviewUrl(null);
    }
  }, [screenshotDataUrl, cropBox]);

  useEffect(() => {
    void updatePreview();
  }, [updatePreview]);

  if (!isOpen) return null;

  const handleZoomIn = () => setZoom((z) => Math.min(4, Number((z + 0.35).toFixed(2))));
  const handleZoomOut = () => setZoom((z) => Math.max(1, Number((z - 0.35).toFixed(2))));

  // Directional & Size Controls (allowing tiny sizes down to 5%)
  const handleMoveUp = () => {
    setCropBox((prev) => ({ ...prev, y: Math.max(0, prev.y - 2) }));
  };

  const handleMoveDown = () => {
    setCropBox((prev) => ({ ...prev, y: Math.min(100 - prev.size, prev.y + 2) }));
  };

  const handleMoveLeft = () => {
    setCropBox((prev) => ({ ...prev, x: Math.max(0, prev.x - 2) }));
  };

  const handleMoveRight = () => {
    setCropBox((prev) => ({ ...prev, x: Math.min(100 - prev.size, prev.x + 2) }));
  };

  const handleSliderChange = (newSize: number) => {
    setCropBox((prev) => {
      const delta = newSize - prev.size;
      const newX = Math.max(0, Math.min(100 - newSize, prev.x - delta / 2));
      const newY = Math.max(0, Math.min(100 - newSize, prev.y - delta / 2));
      return { x: newX, y: newY, size: newSize };
    });
  };

  const handleSizePlus = () => {
    handleSliderChange(Math.min(65, cropBox.size + 2));
  };

  const handleSizeMinus = () => {
    handleSliderChange(Math.max(5, cropBox.size - 2));
  };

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
      const nextZoom = Math.max(1, Math.min(4, Number((pinchZoomRef.current * factor).toFixed(2))));
      setZoom(nextZoom);
    }
  };

  const handleTouchEnd = () => {
    pinchDistRef.current = null;
  };

  const handlePointerDown = (mode: 'drag_box' | 'resize' | 'pan', e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}

    setInteractionMode(mode);
    setDragStart({ x: e.clientX, y: e.clientY });
    setBoxStart({ x: cropBox.x, y: cropBox.y, size: cropBox.size });
    setPanStart({ x: pan.x, y: pan.y });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (interactionMode === 'none' || !containerRef.current) return;
    e.preventDefault();

    const rect = containerRef.current.getBoundingClientRect();
    const dxPx = e.clientX - dragStart.x;
    const dyPx = e.clientY - dragStart.y;

    if (interactionMode === 'pan') {
      setPan({
        x: panStart.x + dxPx,
        y: panStart.y + dyPx,
      });
    } else if (interactionMode === 'drag_box') {
      const dxPct = (dxPx / rect.width) * 100 / zoom;
      const dyPct = (dyPx / rect.height) * 100 / zoom;

      const newX = Math.max(0, Math.min(100 - boxStart.size, boxStart.x + dxPct));
      const newY = Math.max(0, Math.min(100 - boxStart.size, boxStart.y + dyPct));

      setCropBox((prev) => ({
        ...prev,
        x: newX,
        y: newY,
      }));
    } else if (interactionMode === 'resize') {
      const dSizePct = (dxPx / rect.width) * 100 / zoom;
      const newSize = Math.max(5, Math.min(65, boxStart.size + dSizePct));
      const newX = Math.max(0, Math.min(100 - newSize, boxStart.x));
      const newY = Math.max(0, Math.min(100 - newSize, boxStart.y));

      setCropBox({
        x: newX,
        y: newY,
        size: newSize,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    try {
      (e.target as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {}
    setInteractionMode('none');
  };

  const handleConfirmAndSave = async () => {
    if (!screenshotDataUrl || processing || successMsg) return;
    setProcessing(true);
    setErrorMsg(null);
    try {
      const normX = Math.max(0, Math.min(100 - cropBox.size, cropBox.x));
      const normY = Math.max(0, Math.min(100 - cropBox.size, cropBox.y));
      const box: ProfileBoundingBox = {
        x: normX,
        y: normY,
        width: cropBox.size,
        height: cropBox.size,
      };

      const finalCropped = await cropBoxFromScreenshot(screenshotDataUrl, box, {
        maxW: 240,
        maxH: 240,
        square: true,
        maxChars: 120000,
      });

      if (!finalCropped) {
        throw new Error('Unable to generate crop image from selected box. Please try again.');
      }

      const fallbackBanner = await cropBoxFromScreenshot(
        screenshotDataUrl,
        { x: 50, y: 10, width: 45, height: 15 },
        { maxW: 900, maxH: 300, square: false, maxChars: 145000 }
      );

      const resolvedAnalysis: ProfileAnalysisResult = analysis || {
        ign: 'Player',
        uid: '18505328513',
        level: null,
        avatarBox: box,
        bannerBox: { x: 50, y: 10, width: 45, height: 15 },
        otherDetails: null,
        isFreeFireProfile: true,
        clarityReason: null,
        certain: true,
        analysisProof: 'manual_override',
        issuedAt: Date.now(),
        modelUsed: 'manual-crop',
      };

      await confirmExtractedPlayerProfile({
        analysis: {
          ...resolvedAnalysis,
          avatarBox: box,
          certain: true,
        },
        croppedAvatarDataUrl: finalCropped,
        croppedBannerDataUrl: fallbackBanner || finalCropped,
        screenshotDataUrl: screenshotDataUrl,
      });

      setSuccessMsg(true);
      if (onSaveSuccess) {
        onSaveSuccess(finalCropped);
      }
      if (onCropConfirmed) {
        onCropConfirmed(finalCropped, box);
      }
      setTimeout(() => {
        onClose();
      }, 900);
    } catch (err) {
      setProcessing(false);
      setErrorMsg(
        err instanceof Error ? err.message : 'Firebase save failed. Please check your connection.'
      );
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/96 backdrop-blur-xl flex flex-col p-3 sm:p-5 overflow-y-auto text-white"
    >
      <div className="max-w-xl w-full mx-auto flex flex-col min-h-full py-2 space-y-3.5">
        {/* Advanced Modern Header */}
        <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-[#121218]/95 border border-[#DC143C]/40 shrink-0 shadow-[0_10px_30px_rgba(220,20,60,0.15)]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#DC143C]/30 to-black border border-[#DC143C]/60 flex items-center justify-center text-[#DC143C] shadow-[0_0_15px_rgba(220,20,60,0.4)]">
              <Sparkles className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <h2 className="text-xs sm:text-sm font-display font-bold tracking-wider uppercase text-white">
                PRIME FLICK Neural Crop Studio
              </h2>
              <p className="text-[10px] font-mono text-zinc-400">
                Precision 1:1 Avatar Isolation &amp; Firebase Sync
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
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

        {/* Large High-Tech Avatar Canvas & Viewport */}
        <div
          ref={containerRef}
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
          onPointerDown={(e) => handlePointerDown('pan', e)}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative h-[290px] sm:h-[340px] w-full overflow-hidden rounded-2xl bg-[#08080A] border border-zinc-800/80 flex items-center justify-center touch-none select-none shadow-[inset_0_0_40px_rgba(0,0,0,0.9)] cursor-grab active:cursor-grabbing"
        >
          <div
            className="relative flex items-center justify-center max-w-full max-h-full transition-transform duration-75 ease-out"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            }}
          >
            <img
              ref={imageRef}
              src={screenshotDataUrl}
              alt="Upload crop target"
              className="max-h-[290px] max-w-full object-contain pointer-events-none select-none"
              draggable={false}
            />

            {/* Glowing Cyberpunk Bounding Box with Corner Brackets */}
            <div
              className="absolute border-2 border-[#DC143C] bg-[#DC143C]/25 cursor-move shadow-[0_0_30px_rgba(220,20,60,0.7)] flex items-end justify-end touch-none"
              style={{
                left: `${cropBox.x}%`,
                top: `${cropBox.y}%`,
                width: `${cropBox.size}%`,
                height: `${cropBox.size}%`,
              }}
              onPointerDown={(e) => handlePointerDown('drag_box', e)}
            >
              {/* High-tech targeting brackets */}
              <div className="absolute -top-1 -left-1 w-4 h-4 border-t-2 border-l-2 border-white pointer-events-none" />
              <div className="absolute -top-1 -right-1 w-4 h-4 border-t-2 border-r-2 border-white pointer-events-none" />
              <div className="absolute -bottom-1 -left-1 w-4 h-4 border-b-2 border-l-2 border-white pointer-events-none" />
              <div className="absolute -bottom-1 -right-1 w-4 h-4 border-b-2 border-r-2 border-white pointer-events-none" />

              {/* Center crosshair */}
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none opacity-40">
                <div className="w-2 h-2 rounded-full bg-[#DC143C] shadow-[0_0_8px_white]" />
              </div>

              {/* Touch Resize Handle */}
              <div
                className="w-11 h-11 -mr-3 -mb-3 bg-[#DC143C] rounded-tl-2xl flex items-center justify-center cursor-nwse-resize border-2 border-white shadow-[0_0_15px_rgba(220,20,60,0.8)] touch-none active:scale-110 transition-transform"
                onPointerDown={(e) => handlePointerDown('resize', e)}
                title="Resize handle"
              >
                <div className="w-3.5 h-3.5 rounded-full bg-white shadow" />
              </div>
            </div>
          </div>

          <div className="absolute top-3 left-3 px-3 py-1.5 rounded-xl bg-black/85 border border-zinc-700/80 text-[11px] font-mono text-zinc-200 pointer-events-none backdrop-blur-md shadow-lg flex items-center gap-2">
            <Move className="w-3.5 h-3.5 text-[#DC143C]" />
            <span>Instant Live Preview Active</span>
          </div>
        </div>

        {/* Advanced Modern Control Panel */}
        <div className="rounded-2xl bg-[#121218]/95 border border-zinc-800/90 p-4 space-y-4 shadow-xl">
          <div className="flex items-center justify-between pb-1 border-b border-zinc-800">
            <span className="text-xs font-bold uppercase tracking-wider text-zinc-300 font-display">
              Precision Crop Controls
            </span>
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setPan({ x: 0, y: 0 });
                setCropBox({ x: 58, y: 12, size: 22 });
              }}
              className="min-h-[36px] px-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-xs font-semibold text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Position</span>
            </button>
          </div>

          {/* Size Adjustment Slider with + and − buttons (supports down to 5% tiny size) */}
          <div className="rounded-xl bg-black/85 border border-zinc-800 p-3.5 space-y-2.5 shadow-inner">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-zinc-300">Avatar Box Scale (Min 5% for tiny icons)</span>
              <span className="font-mono text-[#DC143C] font-bold text-sm">{Math.round(cropBox.size)}%</span>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={handleSizeMinus}
                className="min-w-[48px] min-h-[48px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 text-white flex items-center justify-center font-bold text-lg cursor-pointer transition-colors active:scale-95 shadow"
                title="Decrease Size"
              >
                <Minus className="w-5 h-5" />
              </button>
              <input
                type="range"
                min="5"
                max="65"
                step="1"
                value={cropBox.size}
                onChange={(e) => handleSliderChange(Number(e.target.value))}
                className="flex-1 accent-[#DC143C] h-2 bg-zinc-800 rounded-lg cursor-pointer"
              />
              <button
                type="button"
                onClick={handleSizePlus}
                className="min-w-[48px] min-h-[48px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 text-white flex items-center justify-center font-bold text-lg cursor-pointer transition-colors active:scale-95 shadow"
                title="Increase Size"
              >
                <Plus className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Position Adjustment Buttons: ↑ Move Up, ↓ Move Down, ← Move Left, → Move Right */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <button
              type="button"
              onClick={handleMoveUp}
              className="min-h-[48px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 hover:border-[#DC143C]/60 text-white flex items-center justify-center gap-2 font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors active:scale-95 shadow-md"
            >
              <ArrowUp className="w-4 h-4 text-[#DC143C]" />
              <span>↑ Move Up</span>
            </button>

            <button
              type="button"
              onClick={handleMoveDown}
              className="min-h-[48px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 hover:border-[#DC143C]/60 text-white flex items-center justify-center gap-2 font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors active:scale-95 shadow-md"
            >
              <ArrowDown className="w-4 h-4 text-[#DC143C]" />
              <span>↓ Move Down</span>
            </button>

            <button
              type="button"
              onClick={handleMoveLeft}
              className="min-h-[48px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 hover:border-[#DC143C]/60 text-white flex items-center justify-center gap-2 font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors active:scale-95 shadow-md"
            >
              <ArrowLeft className="w-4 h-4 text-[#DC143C]" />
              <span>← Move Left</span>
            </button>

            <button
              type="button"
              onClick={handleMoveRight}
              className="min-h-[48px] rounded-xl bg-zinc-800 hover:bg-[#DC143C]/40 border border-zinc-700 hover:border-[#DC143C]/60 text-white flex items-center justify-center gap-2 font-bold text-xs uppercase tracking-wider cursor-pointer transition-colors active:scale-95 shadow-md"
            >
              <span>→ Move Right</span>
              <ArrowRight className="w-4 h-4 text-[#DC143C]" />
            </button>
          </div>
        </div>

        {/* Bottom Footer: Live Preview & Confirm & Save Button */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-4 rounded-2xl bg-[#121218]/95 border border-zinc-800 shrink-0 shadow-2xl">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 aspect-square rounded-2xl overflow-hidden border-2 border-[#DC143C] bg-black shadow-[0_0_15px_rgba(220,20,60,0.5)] shrink-0 flex items-center justify-center">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="Selected avatar live preview"
                  className="w-full h-full object-cover object-center"
                />
              ) : (
                <div className="w-full h-full bg-zinc-800 animate-pulse" />
              )}
            </div>
            <div>
              <div className="text-xs font-bold text-white font-display uppercase tracking-wider">Live Avatar Preview (1:1)</div>
              <div className="text-[10px] text-zinc-400">
                {successMsg ? (
                  <span className="text-emerald-400 font-semibold">Synced &amp; Saved to Firebase!</span>
                ) : processing ? (
                  <span className="text-amber-400 font-semibold animate-pulse">Uploading to Firebase Storage...</span>
                ) : (
                  <span className="text-zinc-300">Ready to confirm &amp; save</span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={!screenshotDataUrl || processing || successMsg}
            onClick={() => void handleConfirmAndSave()}
            className="w-full sm:w-auto min-h-[50px] px-8 rounded-xl bg-[#DC143C] hover:bg-[#b91032] disabled:opacity-50 text-xs font-bold uppercase tracking-wider text-white inline-flex items-center justify-center gap-2 shadow-[0_6px_24px_rgba(220,20,60,0.45)] cursor-pointer transition-colors"
          >
            {processing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving to Firebase...</span>
              </>
            ) : successMsg ? (
              <>
                <Check className="w-4 h-4 text-emerald-400" />
                <span className="text-emerald-300">Saved Successfully!</span>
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
