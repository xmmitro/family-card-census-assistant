import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Eraser,
  Loader2,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import { CroppedPortalPhoto, PortalPhotoKind, UiLanguage } from '../types';
import { rotateImageDataUrl } from '../utils/formatters';
import {
  cropAndCompressPortalPhoto,
  CropBoxNormalized,
  DEFAULT_MAX_PORTAL_BYTES,
  PASSPORT_ASPECT_RATIO,
} from '../utils/photoExport';

interface PhotoCropModalProps {
  lang: UiLanguage;
  kind: PortalPhotoKind;
  sourceImage: {
    id: string;
    data: string;
    cropSourceData?: string;
    label?: string;
  };
  onClose: () => void;
  onComplete: (result: CroppedPortalPhoto) => void;
}

type DragHandle =
  | 'move'
  | 'nw'
  | 'ne'
  | 'sw'
  | 'se'
  | 'n'
  | 's'
  | 'e'
  | 'w';

interface DragSession {
  handle: DragHandle;
  startClientX: number;
  startClientY: number;
  startBox: CropBoxNormalized;
  stageW: number;
  stageH: number;
  imgAspect: number;
}

const PHOTO_SIZE_OPTIONS_KB = [100, 200, 300] as const;
const SIGNATURE_SIZE_OPTIONS_KB = [60, 100, 200] as const;

function getDefaultMaxKb(kind: PortalPhotoKind): number {
  return kind === 'signature' ? 100 : Math.round(DEFAULT_MAX_PORTAL_BYTES / 1024);
}

function buildDefaultCrop(
  kind: PortalPhotoKind,
  imgAspect: number
): CropBoxNormalized {
  if (kind === 'home') {
    return { x: 0, y: 0, width: 1, height: 1 };
  }
  if (kind === 'signature') {
    return { x: 0.12, y: 0.32, width: 0.76, height: 0.36 };
  }

  // Passport: centered 35:45 box covering ~70% height or ~80% width
  let height = 0.72;
  let width = (height * PASSPORT_ASPECT_RATIO) / Math.max(0.1, imgAspect);
  if (width > 0.82) {
    width = 0.82;
    height = (width * imgAspect) / PASSPORT_ASPECT_RATIO;
  }
  if (height > 0.88) {
    height = 0.88;
    width = (height * PASSPORT_ASPECT_RATIO) / Math.max(0.1, imgAspect);
  }
  return {
    x: Math.max(0, (1 - width) / 2),
    y: Math.max(0, (1 - height) / 2),
    width: Math.min(1, width),
    height: Math.min(1, height),
  };
}

export const PhotoCropModal: React.FC<PhotoCropModalProps> = ({
  lang,
  kind,
  sourceImage,
  onClose,
  onComplete,
}) => {
  const isBn = lang === 'bn';
  const [workingSrc, setWorkingSrc] = useState(
    sourceImage.cropSourceData || sourceImage.data
  );
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: 1000,
    h: 1000,
  });
  const [crop, setCrop] = useState<CropBoxNormalized>({
    x: 0,
    y: 0,
    width: 1,
    height: 1,
  });
  const [maxKb, setMaxKb] = useState<number>(() => getDefaultMaxKb(kind));
  const [cleanSignatureBg, setCleanSignatureBg] = useState<boolean>(
    kind === 'signature'
  );
  const [isProcessing, setIsProcessing] = useState(false);
  const [isRotating, setIsRotating] = useState(false);
  const [cropError, setCropError] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragSession | null>(null);
  const hasInitializedCropRef = useRef(false);

  useEffect(() => {
    setMaxKb(getDefaultMaxKb(kind));
    setCleanSignatureBg(kind === 'signature');
  }, [kind]);

  useEffect(() => {
    hasInitializedCropRef.current = false;
    setWorkingSrc(sourceImage.cropSourceData || sourceImage.data);
  }, [sourceImage.id, sourceImage.cropSourceData, sourceImage.data]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isProcessing) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, isProcessing]);

  const handleImageLoad = (e: React.SyntheticEvent<HTMLImageElement>) => {
    const img = e.currentTarget;
    const nw = img.naturalWidth || 1000;
    const nh = img.naturalHeight || 1000;
    setNaturalSize({ w: nw, h: nh });
    if (!hasInitializedCropRef.current) {
      hasInitializedCropRef.current = true;
      setCrop(buildDefaultCrop(kind, nw / nh));
    }
  };

  const handleRotate90 = async () => {
    if (isRotating || isProcessing) return;
    setIsRotating(true);
    setCropError(null);
    try {
      const rotated = await rotateImageDataUrl(workingSrc, 90);
      hasInitializedCropRef.current = false;
      setWorkingSrc(rotated.data);
    } catch {
      setCropError(
        isBn ? 'ছবি ঘোরানো যায়নি।' : 'Could not rotate image.'
      );
    } finally {
      setIsRotating(false);
    }
  };

  const handleResetCrop = () => {
    const imgAspect = naturalSize.w / Math.max(1, naturalSize.h);
    setCrop(buildDefaultCrop(kind, imgAspect));
  };

  const startDrag = (
    handle: DragHandle,
    e: React.PointerEvent<HTMLElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startBox: { ...crop },
      stageW: rect.width,
      stageH: rect.height,
      imgAspect: naturalSize.w / Math.max(1, naturalSize.h),
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const session = dragRef.current;
    if (!session) return;
    const dx = (e.clientX - session.startClientX) / session.stageW;
    const dy = (e.clientY - session.startClientY) / session.stageH;
    const sb = session.startBox;
    const minSize = kind === 'signature' ? 0.04 : 0.08;

    if (session.handle === 'move') {
      const nextX = Math.max(0, Math.min(1 - sb.width, sb.x + dx));
      const nextY = Math.max(0, Math.min(1 - sb.height, sb.y + dy));
      setCrop({ ...sb, x: nextX, y: nextY });
      return;
    }

    if (kind === 'passport') {
      // Aspect-locked corner resize (35:45)
      const ratioNorm = session.imgAspect / PASSPORT_ASPECT_RATIO; // height = width * ratioNorm
      const anchorX =
        session.handle === 'nw' || session.handle === 'sw'
          ? sb.x + sb.width
          : sb.x;
      const anchorY =
        session.handle === 'nw' || session.handle === 'ne'
          ? sb.y + sb.height
          : sb.y;

      const movingLeft = session.handle === 'nw' || session.handle === 'sw';
      const movingTop = session.handle === 'nw' || session.handle === 'ne';

      let rawW = movingLeft ? sb.width - dx : sb.width + dx;
      let rawH = movingTop ? sb.height - dy : sb.height + dy;

      // Choose dominant axis delta cleanly
      if (Math.abs(dx) >= Math.abs(dy)) {
        rawH = rawW * ratioNorm;
      } else {
        rawW = rawH / ratioNorm;
      }

      const maxAvailW = movingLeft ? anchorX : 1 - anchorX;
      const maxAvailH = movingTop ? anchorY : 1 - anchorY;
      const maxWByBounds = Math.min(maxAvailW, maxAvailH / ratioNorm);

      const minW = Math.max(minSize, minSize / ratioNorm);
      const clampedW = Math.max(minW, Math.min(maxWByBounds, rawW));
      const clampedH = clampedW * ratioNorm;

      const nextX = movingLeft ? anchorX - clampedW : anchorX;
      const nextY = movingTop ? anchorY - clampedH : anchorY;

      setCrop({
        x: Math.max(0, nextX),
        y: Math.max(0, nextY),
        width: clampedW,
        height: clampedH,
      });
      return;
    }

    // Free-form resize for Home photo
    let left = sb.x;
    let top = sb.y;
    let right = sb.x + sb.width;
    let bottom = sb.y + sb.height;

    if (session.handle.includes('w')) {
      left = Math.max(0, Math.min(right - minSize, sb.x + dx));
    }
    if (session.handle.includes('e')) {
      right = Math.min(1, Math.max(left + minSize, sb.x + sb.width + dx));
    }
    if (session.handle.includes('n')) {
      top = Math.max(0, Math.min(bottom - minSize, sb.y + dy));
    }
    if (session.handle.includes('s')) {
      bottom = Math.min(1, Math.max(top + minSize, sb.y + sb.height + dy));
    }

    setCrop({
      x: left,
      y: top,
      width: right - left,
      height: bottom - top,
    });
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (dragRef.current) {
      dragRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if not captured
      }
    }
  };

  const handleApply = async () => {
    if (isProcessing) return;
    setIsProcessing(true);
    setCropError(null);
    try {
      const result = await cropAndCompressPortalPhoto({
        sourceDataUrl: workingSrc,
        crop,
        kind,
        maxBytes: maxKb * 1024,
        sourceImageId: sourceImage.id,
        cleanSignatureBackground: kind === 'signature' && cleanSignatureBg,
      });
      onComplete(result);
    } catch (err) {
      setCropError(
        err instanceof Error ? err.message : 'Failed to crop and compress photo.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  const approxCropW = Math.max(1, Math.round(crop.width * naturalSize.w));
  const approxCropH = Math.max(1, Math.round(crop.height * naturalSize.h));
  const sizeOptions =
    kind === 'signature' ? SIGNATURE_SIZE_OPTIONS_KB : PHOTO_SIZE_OPTIONS_KB;

  const modalTitle =
    kind === 'passport'
      ? isBn
        ? 'পাসপোর্ট ছবি ক্রপ (৩৫×৪৫)'
        : 'Crop Passport Photo (35:45)'
      : kind === 'signature'
        ? isBn
          ? 'স্বাক্ষর ক্রপ ও কম্প্রেস'
          : 'Crop Signature'
        : isBn
          ? 'বাড়ির ছবি ক্রপ ও কম্প্রেস'
          : 'Prepare Home Photo';

  const modalSubtitle =
    kind === 'passport'
      ? isBn
        ? 'মুখ ও কাঁধ মাঝখানে রেখে ফ্রেম টানুন। স্বয়ংক্রিয়ভাবে ২০০ কেবি-র নিচে কম্প্রেস হবে।'
        : 'Drag corners to frame face & shoulders. Compresses automatically under target KB.'
      : kind === 'signature'
        ? isBn
          ? 'কোণা বা ধার টেনে স্বাক্ষরের অংশটুকু বাছাই করুন। স্বয়ংক্রিয়ভাবে লক্ষ্যমাত্রার নিচে কম্প্রেস হবে।'
          : 'Drag corners or edges to frame the signature. Compresses automatically under target KB.'
        : isBn
          ? 'পুরো ছবি রাখতে সরাসরি সেভ করুন, অথবা বর্ডার কাটতে কোণা টেনে ক্রপ করুন।'
          : 'Keep full image as-is or drag edges to trim margins. Compresses under target KB.';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={modalTitle}
      onClick={() => {
        if (!isProcessing) onClose();
      }}
      className="fixed inset-0 z-50 bg-[#1a1b1a]/80 backdrop-blur-sm p-2.5 sm:p-5 flex items-center justify-center"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white rounded-[6px] border border-[#1a1b1a] max-w-3xl w-full p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-3.5 max-h-[94dvh] overflow-y-auto shadow-xl"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#d5d7d3]">
          <div>
            <h3 className="font-display text-lg sm:text-xl font-semibold text-[#1a1b1a]">
              {modalTitle}
            </h3>
            <p className="text-xs text-[#5e635e] mt-0.5 tabular-nums">
              {modalSubtitle}
            </p>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleRotate90}
              disabled={isRotating || isProcessing}
              className="min-h-[38px] px-3 rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] disabled:opacity-50 text-[#1a1b1a] font-mono text-[0.7rem] uppercase flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" />
              <span>{isBn ? '৯০°' : 'Rotate'}</span>
            </button>
            <button
              type="button"
              onClick={handleResetCrop}
              disabled={isProcessing}
              className="min-h-[38px] px-3 rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] disabled:opacity-50 text-[#1a1b1a] font-mono text-[0.7rem] uppercase flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isBn ? 'রিসেট' : 'Reset'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              disabled={isProcessing}
              aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
              className="min-h-[38px] min-w-[38px] rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] disabled:opacity-50 text-[#1a1b1a] flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Interactive Crop Stage */}
        <div className="rounded-[4px] bg-[#1a1b1a] p-3 flex items-center justify-center overflow-hidden select-none">
          <div
            ref={stageRef}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="relative inline-block max-w-full touch-none"
          >
            <img
              src={workingSrc}
              alt="Crop source"
              onLoad={handleImageLoad}
              draggable={false}
              className={`block max-h-[48dvh] sm:max-h-[52vh] max-w-full w-auto h-auto select-none pointer-events-none ${
                kind === 'signature' && cleanSignatureBg
                  ? 'brightness-110 contrast-125'
                  : ''
              }`}
            />

            {/* Darkened outside mask using box-shadow around crop box */}
            <div
              role="presentation"
              onPointerDown={(e) => startDrag('move', e)}
              style={{
                left: `${crop.x * 100}%`,
                top: `${crop.y * 100}%`,
                width: `${crop.width * 100}%`,
                height: `${crop.height * 100}%`,
                boxShadow: '0 0 0 9999px rgba(26, 27, 26, 0.62)',
              }}
              className="absolute border-2 border-[#4ea87a] cursor-move touch-none"
            >
              {/* Subtle guide overlay */}
              {kind === 'passport' ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-[54%] h-[58%] -mt-[8%] rounded-full border border-dashed border-white/60" />
                </div>
              ) : kind === 'signature' ? (
                <div className="pointer-events-none absolute inset-x-3 bottom-[26%] border-b border-dashed border-white/45" />
              ) : (
                <div className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3">
                  <div className="border-r border-b border-white/25" />
                  <div className="border-r border-b border-white/25" />
                  <div className="border-b border-white/25" />
                  <div className="border-r border-b border-white/25" />
                  <div className="border-r border-b border-white/25" />
                  <div className="border-b border-white/25" />
                  <div className="border-r border-white/25" />
                  <div className="border-r border-white/25" />
                  <div />
                </div>
              )}

              {/* 4 Corner Handles */}
              {(
                [
                  { id: 'nw', pos: '-top-5 -left-5 cursor-nwse-resize' },
                  { id: 'ne', pos: '-top-5 -right-5 cursor-nesw-resize' },
                  { id: 'sw', pos: '-bottom-5 -left-5 cursor-nesw-resize' },
                  { id: 'se', pos: '-bottom-5 -right-5 cursor-nwse-resize' },
                ] as const
              ).map((h) => (
                <div
                  key={h.id}
                  onPointerDown={(e) => startDrag(h.id, e)}
                  className={`absolute w-11 h-11 flex items-center justify-center touch-none ${h.pos}`}
                >
                  <span className="w-4 h-4 sm:w-3.5 sm:h-3.5 rounded-[2px] bg-white border-2 border-[#1e5a3c] shadow-sm" />
                </div>
              ))}

              {/* 4 Edge Handles in Free mode */}
              {(kind === 'home' || kind === 'signature') &&
                (
                  [
                    {
                      id: 'n',
                      pos: '-top-4 left-1/2 -translate-x-1/2 cursor-ns-resize w-14 h-8',
                      bar: 'w-7 h-1.5 sm:w-6 sm:h-1',
                    },
                    {
                      id: 's',
                      pos: '-bottom-4 left-1/2 -translate-x-1/2 cursor-ns-resize w-14 h-8',
                      bar: 'w-7 h-1.5 sm:w-6 sm:h-1',
                    },
                    {
                      id: 'w',
                      pos: '-left-4 top-1/2 -translate-y-1/2 cursor-ew-resize w-8 h-14',
                      bar: 'w-1.5 h-7 sm:w-1 sm:h-6',
                    },
                    {
                      id: 'e',
                      pos: '-right-4 top-1/2 -translate-y-1/2 cursor-ew-resize w-8 h-14',
                      bar: 'w-1.5 h-7 sm:w-1 sm:h-6',
                    },
                  ] as const
                ).map((edge) => (
                  <div
                    key={edge.id}
                    onPointerDown={(e) => startDrag(edge.id, e)}
                    className={`absolute flex items-center justify-center touch-none ${edge.pos}`}
                  >
                    <span
                      className={`rounded-full bg-white border border-[#1e5a3c] shadow-sm ${edge.bar}`}
                    />
                  </div>
                ))}
            </div>
          </div>
        </div>

        {cropError && (
          <div className="rounded-[4px] border border-rose-300 bg-rose-50 px-3.5 py-2 text-xs text-rose-900">
            {cropError}
          </div>
        )}

        {/* Footer Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-mono tabular-nums text-[#5e635e]">
              {sourceImage.label ? `${sourceImage.label} · ` : ''}
              {approxCropW}×{approxCropH} px
              {kind === 'passport' ? ' · 35:45' : ''}
            </span>

            <div
              role="group"
              aria-label="Maximum file size"
              className="inline-flex border border-[#d5d7d3] rounded-[4px] overflow-hidden bg-[#f9f8f4]"
            >
              {sizeOptions.map((kb) => (
                <button
                  key={kb}
                  type="button"
                  onClick={() => setMaxKb(kb)}
                  disabled={isProcessing}
                  className={`min-h-[34px] px-2.5 py-1 text-xs font-mono tabular-nums transition-colors whitespace-nowrap cursor-pointer ${
                    maxKb === kb
                      ? 'bg-[#1a1b1a] text-[#f9f8f4] font-bold'
                      : 'text-[#5e635e] hover:text-[#1a1b1a]'
                  }`}
                >
                  ≤{kb}KB
                </button>
              ))}
            </div>

            {kind === 'signature' && (
              <button
                type="button"
                aria-pressed={cleanSignatureBg}
                onClick={() => setCleanSignatureBg((v) => !v)}
                disabled={isProcessing}
                className={`min-h-[36px] px-3 py-1.5 rounded-[4px] border font-mono text-[0.68rem] uppercase flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                  cleanSignatureBg
                    ? 'border-[#1e5a3c] bg-[#ebf3ee] text-[#1e5a3c] font-bold'
                    : 'border-[#d5d7d3] bg-white text-[#5e635e] hover:border-[#1a1b1a]'
                }`}
              >
                <Eraser className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isBn ? 'সাদা কাগজ পরিষ্কার' : 'Clean White BG'}
                </span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-[auto_1fr] sm:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={isProcessing}
              className="min-h-[42px] px-4 py-2 rounded-[4px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] text-[#1a1b1a] font-mono text-[0.72rem] uppercase tracking-[0.06em] whitespace-nowrap cursor-pointer"
            >
              {isBn ? 'বাতিল' : 'Cancel'}
            </button>
            <button
              type="button"
              onClick={handleApply}
              disabled={isProcessing || isRotating}
              className="min-h-[42px] px-5 py-2 rounded-[4px] bg-[#1e5a3c] hover:bg-[#174830] disabled:opacity-50 text-white font-mono text-[0.72rem] uppercase tracking-[0.06em] font-bold flex items-center justify-center gap-2 text-center leading-tight cursor-pointer"
            >
              {isProcessing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>{isBn ? 'কম্প্রেস হচ্ছে...' : 'Compressing...'}</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 shrink-0" />
                  <span>
                    {isBn
                      ? `ক্রপ ও সেভ (≤${maxKb}KB)`
                      : `Save (≤${maxKb}KB)`}
                  </span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
