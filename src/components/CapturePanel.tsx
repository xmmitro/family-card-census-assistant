import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  EyeOff,
  FileText,
  Home,
  ImagePlus,
  Loader2,
  PenTool,
  Plus,
  RotateCcw,
  RotateCw,
  ScanLine,
  UserSquare2,
  X,
} from 'lucide-react';
import {
  ImageSlot,
  PortalPhotoKind,
  ScanProgress,
  UiLanguage,
} from '../types';
import { getText } from '../i18n';
import {
  readImageWithCropSource,
  renderPdfToImageSlots,
} from '../utils/pdfProcessor';

export type { ImageSlot };

interface CapturePanelProps {
  lang: UiLanguage;
  docTypeHint: 'auto' | 'nid' | 'birth_certificate';
  onDocTypeHintChange: (hint: 'auto' | 'nid' | 'birth_certificate') => void;
  images: ImageSlot[];
  rawText: string;
  onAddImages: (newImages: ImageSlot[]) => void;
  onRemoveImage: (id: string) => void;
  onRotateImage: (id: string) => void;
  onToggleSkipOcr: (id: string) => void;
  onCropImageAs: (kind: PortalPhotoKind, id: string) => void;
  onRawTextChange: (text: string) => void;
  onExtract: (
    mode: 'replace' | 'append' | 'retry',
    source: 'photos' | 'text'
  ) => void;
  onClearTray: () => void;
  hasActiveMembers: boolean;
  isExtracting: boolean;
  scanProgress: ScanProgress | null;
  error: string | null;
}

export const MAX_TRAY_IMAGES = 24;

export const CapturePanel: React.FC<CapturePanelProps> = ({
  lang,
  docTypeHint,
  onDocTypeHintChange,
  images,
  rawText,
  onAddImages,
  onRemoveImage,
  onRotateImage,
  onToggleSkipOcr,
  onCropImageAs,
  onRawTextChange,
  onExtract,
  onClearTray,
  hasActiveMembers,
  isExtracting,
  scanProgress,
  error,
}) => {
  const t = getText(lang);
  const isBn = lang === 'bn';
  const [inputMode, setInputMode] = useState<'photos' | 'text'>('photos');
  const [isLiveCameraOpen, setIsLiveCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [previewImageId, setPreviewImageId] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [pdfRenderState, setPdfRenderState] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const [localFileError, setLocalFileError] = useState<string | null>(null);

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!isLiveCameraOpen) {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
      return;
    }

    let cancelled = false;
    setCameraError(null);

    async function openStream() {
      try {
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
          throw new Error(
            'Live camera is unavailable in this browser. Use Take Photo instead.'
          );
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch (err) {
        if (!cancelled) {
          setCameraError(
            err instanceof Error
              ? err.message
              : 'Camera access blocked. Use Take Photo or PDF / Photos.'
          );
        }
      }
    }

    openStream();

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [isLiveCameraOpen]);

  const previewIndex = previewImageId
    ? images.findIndex((img) => img.id === previewImageId)
    : -1;
  const previewImage = previewIndex >= 0 ? images[previewIndex] : null;

  useEffect(() => {
    if (!previewImage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setPreviewImageId(null);
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        const nextIdx = (previewIndex + 1) % images.length;
        setPreviewImageId(images[nextIdx].id);
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        const prevIdx = (previewIndex - 1 + images.length) % images.length;
        setPreviewImageId(images[prevIdx].id);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [previewImage, previewIndex, images]);

  const handleFilePick = async (files: FileList | null) => {
    if (!files || files.length === 0 || isExtracting) return;
    setLocalFileError(null);

    let remainingSlots = Math.max(0, MAX_TRAY_IMAGES - images.length);
    if (remainingSlots === 0) return;

    const selected = Array.from(files);
    const addedList: ImageSlot[] = [];

    for (const file of selected) {
      if (remainingSlots <= 0) break;
      const isPdf =
        file.type === 'application/pdf' ||
        file.name.toLowerCase().endsWith('.pdf');

      if (isPdf) {
        try {
          setPdfRenderState({ done: 0, total: 1 });
          const pdfSlots = await renderPdfToImageSlots(
            file,
            remainingSlots,
            (done, total) => setPdfRenderState({ done, total })
          );
          addedList.push(...pdfSlots);
          remainingSlots = Math.max(0, remainingSlots - pdfSlots.length);
        } catch (err) {
          console.error(err);
          setLocalFileError(
            isBn
              ? 'পিডিএফ ফাইলটি পড়া যায়নি। অনুগ্রহ করে পাসওয়ার্ডবিহীন পিডিএফ দিন।'
              : 'Could not read PDF file. Please make sure it is a valid, unencrypted PDF.'
          );
        } finally {
          setPdfRenderState(null);
        }
      } else {
        try {
          const loaded = await readImageWithCropSource(file);
          addedList.push({
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            data: loaded.data,
            cropSourceData: loaded.cropSourceData,
            mimeType: loaded.mimeType,
            scanStatus: 'pending',
          });
          remainingSlots--;
        } catch (err) {
          console.error(err);
        }
      }
    }

    if (addedList.length > 0) {
      onAddImages(addedList);
    }
  };

  const captureLiveFrame = () => {
    if (!videoRef.current || images.length >= MAX_TRAY_IMAGES) return;
    const video = videoRef.current;
    let width = video.videoWidth || 1024;
    let height = video.videoHeight || 576;
    const maxDim = 1024;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.round((height * maxDim) / width);
        width = maxDim;
      } else {
        width = Math.round((width * maxDim) / height);
        height = maxDim;
      }
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, width, height);
    const data = canvas.toDataURL('image/jpeg', 0.85);
    onAddImages([
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        data,
        cropSourceData: data,
        mimeType: 'image/jpeg',
        scanStatus: 'pending',
      },
    ]);
    if (images.length + 1 >= MAX_TRAY_IMAGES) {
      setIsLiveCameraOpen(false);
    }
  };

  const scannableImages = images.filter((img) => !img.skipOcr);
  const canExtract =
    !isExtracting &&
    !pdfRenderState &&
    (inputMode === 'photos'
      ? scannableImages.length > 0
      : rawText.trim().length > 0);
  const doneCount = scannableImages.filter(
    (img) => img.scanStatus === 'done'
  ).length;
  const unfinishedCount = scannableImages.filter(
    (img) => img.scanStatus !== 'done'
  ).length;
  const hasPartialProgress =
    inputMode === 'photos' && doneCount > 0 && unfinishedCount > 0;
  const allPhotosDone =
    inputMode === 'photos' &&
    scannableImages.length > 0 &&
    unfinishedCount === 0;

  return (
    <section className="bg-white border border-[#d5d7d3] rounded-[6px] p-[18px] flex flex-col gap-3.5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
      {/* Ledger Kicker Tag */}
      <div className="font-mono text-[0.65rem] uppercase tracking-[0.14em] text-[#1e5a3c] font-bold flex items-center justify-between gap-2">
        <span>{isBn ? 'বিভাগ [I]' : 'Section [I]'}</span>
        <span>{isBn ? 'ব্যাচ প্রেরণ' : 'Batch Dispatch'}</span>
      </div>

      {/* Document Mode & Input Source Switchers */}
      <div className="flex flex-col gap-2.5">
        <div
          role="group"
          aria-label="Document type"
          className="grid grid-cols-3 border border-[#d5d7d3] rounded-[4px] overflow-hidden bg-[#f9f8f4]"
        >
          {(
            [
              { id: 'auto', label: t.docModeAuto },
              { id: 'nid', label: t.docModeNid },
              { id: 'birth_certificate', label: t.docModeBirth },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onDocTypeHintChange(opt.id)}
              className={`min-h-[38px] px-2 py-2 text-xs transition-colors whitespace-nowrap text-center cursor-pointer ${
                docTypeHint === opt.id
                  ? 'bg-white text-[#1a1b1a] font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                  : 'bg-transparent text-[#5e635e] font-medium hover:text-[#1a1b1a]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div
          role="group"
          aria-label="Input mode"
          className="grid grid-cols-2 border border-[#d5d7d3] rounded-[4px] overflow-hidden bg-[#f9f8f4]"
        >
          <button
            type="button"
            onClick={() => setInputMode('photos')}
            className={`min-h-[38px] px-2.5 py-2 text-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              inputMode === 'photos'
                ? 'bg-white text-[#1a1b1a] font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                : 'bg-transparent text-[#5e635e] font-medium hover:text-[#1a1b1a]'
            }`}
          >
            <Camera className="w-3.5 h-3.5 shrink-0" />
            <span>{t.inputPhotos}</span>
          </button>
          <button
            type="button"
            onClick={() => setInputMode('text')}
            className={`min-h-[38px] px-2.5 py-2 text-xs transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
              inputMode === 'text'
                ? 'bg-white text-[#1a1b1a] font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                : 'bg-transparent text-[#5e635e] font-medium hover:text-[#1a1b1a]'
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>{t.inputText}</span>
          </button>
        </div>
      </div>

      {/* Live Camera Viewfinder when active */}
      {isLiveCameraOpen && (
        <div className="border border-[#1a1b1a] rounded-[4px] overflow-hidden bg-[#1a1b1a]">
          <div className="relative aspect-[16/10] w-full flex items-center justify-center bg-[#1a1b1a]">
            {cameraError ? (
              <div className="p-6 text-center text-sm text-rose-300 max-w-sm">
                {cameraError}
              </div>
            ) : (
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover"
              />
            )}
          </div>
          <div className="flex items-center justify-between gap-3 p-3 bg-[#1a1b1a] border-t border-white/10">
            <button
              type="button"
              onClick={() => setIsLiveCameraOpen(false)}
              className="min-h-[40px] px-3.5 py-1.5 rounded-[4px] text-xs font-mono uppercase tracking-[0.06em] text-[#f9f8f4] hover:bg-white/10 transition-colors whitespace-nowrap cursor-pointer"
            >
              {t.cancelCamera} ({images.length}/{MAX_TRAY_IMAGES})
            </button>
            {!cameraError && (
              <button
                type="button"
                onClick={captureLiveFrame}
                disabled={images.length >= MAX_TRAY_IMAGES || isExtracting}
                className="min-h-[40px] px-4 py-1.5 rounded-[4px] text-xs font-mono uppercase tracking-[0.06em] font-bold bg-[#1e5a3c] hover:bg-[#256f4a] disabled:bg-[#5e635e] disabled:cursor-not-allowed text-white transition-colors flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{t.captureFrame}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {inputMode === 'photos' ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            if (!isExtracting) setIsDraggingOver(true);
          }}
          onDragLeave={() => setIsDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDraggingOver(false);
            if (!isExtracting && e.dataTransfer.files?.length) {
              handleFilePick(e.dataTransfer.files);
            }
          }}
          className={`border border-dashed rounded-[4px] p-[14px] flex flex-col gap-3 transition-colors ${
            isDraggingOver
              ? 'border-[#1e5a3c] bg-[#ebf3ee]'
              : 'border-[#5e635e] bg-[#faf9f6]'
          }`}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="font-mono text-[0.75rem] font-bold text-[#1a1b1a] tabular-nums">
                {t.photoTrayTitle} · {images.length}/{MAX_TRAY_IMAGES}
              </h3>
              <p className="text-[0.72rem] text-[#5e635e] mt-1 leading-[1.4]">
                {t.photoTrayHint}
              </p>
            </div>
            {images.length > 0 && (
              <button
                type="button"
                onClick={onClearTray}
                disabled={isExtracting}
                className="min-h-[34px] px-2 text-[0.7rem] font-mono uppercase tracking-[0.06em] text-[#5e635e] hover:text-rose-700 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t.clearAll}</span>
              </button>
            )}
          </div>

          {pdfRenderState && (
            <div className="rounded-[4px] border border-[#1e5a3c]/40 bg-[#ebf3ee] px-3 py-2 text-xs font-mono text-[#1e5a3c] flex items-center gap-2 tabular-nums">
              <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
              <span>
                {isBn
                  ? `পিডিএফ পৃষ্ঠা প্রস্তুত হচ্ছে (${pdfRenderState.done}/${pdfRenderState.total})...`
                  : `Rendering PDF pages (${pdfRenderState.done}/${pdfRenderState.total})...`}
              </span>
            </div>
          )}

          {/* Thumbnail Grid */}
          {images.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {images.map((img, index) => {
                const photoState =
                  img.scanStatus ?? scanProgress?.photoStatuses?.[index];
                const isScanningThis = photoState === 'scanning';
                const isDoneThis = photoState === 'done';
                const isErrorThis = photoState === 'error';
                const isSkipped = Boolean(img.skipOcr);
                const isPendingAfterPartial =
                  !isExtracting &&
                  !isSkipped &&
                  doneCount > 0 &&
                  (photoState === 'pending' || photoState === undefined);

                return (
                  <div
                    key={img.id}
                    title={
                      isErrorThis && img.scanError ? img.scanError : undefined
                    }
                    className={`rounded-[4px] overflow-hidden border bg-white flex flex-col transition-all ${
                      isScanningThis
                        ? 'border-[#1e5a3c] ring-2 ring-[#1e5a3c]/30'
                        : isSkipped
                          ? 'border-[#5e635e]'
                          : isDoneThis
                            ? 'border-[#1e5a3c]'
                            : isErrorThis
                              ? 'border-rose-600 ring-1 ring-rose-500/40'
                              : isPendingAfterPartial
                                ? 'border-amber-500'
                                : 'border-[#d5d7d3] hover:border-[#1a1b1a]'
                    }`}
                  >
                    <div className="relative bg-[#f9f8f4] aspect-[4/3]">
                      <button
                        type="button"
                        onClick={() => setPreviewImageId(img.id)}
                        title={
                          isBn
                            ? 'বড় করে দেখতে ট্যাপ করুন'
                            : 'Tap to view full photo'
                        }
                        aria-label={
                          isBn
                            ? `ছবি #${index + 1} বড় করে দেখুন`
                            : `View photo #${index + 1}`
                        }
                        className="w-full h-full block cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-[#1e5a3c]"
                      >
                        <img
                          src={img.data}
                          alt={img.label || `Document photo ${index + 1}`}
                          className={`w-full h-full object-contain ${
                            isSkipped ? 'opacity-70' : ''
                          }`}
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleSkipOcr(img.id)}
                        disabled={isExtracting}
                        title={
                          isSkipped
                            ? isBn
                              ? 'OCR-এ আবার যুক্ত করুন'
                              : 'Photo-only (click to include in OCR)'
                            : isBn
                              ? 'OCR বাদ দিতে ট্যাপ করুন'
                              : 'Tap to skip OCR on photo-only page'
                        }
                        className={`absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-[2px] text-white text-[10px] font-mono tabular-nums inline-flex items-center gap-1 cursor-pointer ${
                          isScanningThis
                            ? 'bg-[#1e5a3c]'
                            : isSkipped
                              ? 'bg-[#5e635e] hover:bg-[#1a1b1a]'
                              : isDoneThis
                                ? 'bg-[#1e5a3c]'
                                : isErrorThis
                                  ? 'bg-rose-700'
                                  : isPendingAfterPartial
                                    ? 'bg-amber-700'
                                    : 'bg-[#1a1b1a]/80 hover:bg-[#1a1b1a]'
                        }`}
                      >
                        <span>{img.label || `#${index + 1}`}</span>
                        {isScanningThis && (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        )}
                        {isSkipped && <EyeOff className="w-3 h-3" />}
                        {!isSkipped && isDoneThis && (
                          <Check className="w-3 h-3" />
                        )}
                        {!isSkipped && isErrorThis && (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        {!isSkipped && isPendingAfterPartial && (
                          <Clock className="w-3 h-3" />
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => onRemoveImage(img.id)}
                        disabled={isExtracting}
                        aria-label={`Remove photo ${index + 1}`}
                        className="absolute top-1.5 right-1.5 min-w-[34px] min-h-[34px] sm:min-w-[26px] sm:min-h-[26px] rounded-[3px] bg-[#1a1b1a]/85 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRotateImage(img.id)}
                        disabled={isExtracting}
                        title={t.rotatePhoto}
                        aria-label={`${t.rotatePhoto} ${index + 1}`}
                        className="absolute bottom-1.5 right-1.5 min-w-[34px] min-h-[34px] sm:min-w-[26px] sm:min-h-[26px] rounded-[3px] bg-[#1a1b1a]/85 hover:bg-[#1e5a3c] disabled:opacity-40 disabled:cursor-not-allowed text-white flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Quick Manual Crop Triggers */}
                    <div className="grid grid-cols-3 divide-x divide-[#d5d7d3] border-t border-[#d5d7d3] bg-[#f9f8f4]">
                      <button
                        type="button"
                        onClick={() => onCropImageAs('passport', img.id)}
                        className="min-h-[42px] sm:min-h-[38px] px-1 py-1 text-[10px] font-mono leading-tight text-[#1a1b1a] hover:bg-[#ebf3ee] hover:text-[#1e5a3c] flex flex-col items-center justify-center gap-0.5 whitespace-nowrap cursor-pointer"
                      >
                        <UserSquare2 className="w-3.5 h-3.5 shrink-0" />
                        <span>{isBn ? 'পাসপোর্ট' : 'Passport'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onCropImageAs('home', img.id)}
                        className="min-h-[42px] sm:min-h-[38px] px-1 py-1 text-[10px] font-mono leading-tight text-[#1a1b1a] hover:bg-[#ebf3ee] hover:text-[#1e5a3c] flex flex-col items-center justify-center gap-0.5 whitespace-nowrap cursor-pointer"
                      >
                        <Home className="w-3.5 h-3.5 shrink-0" />
                        <span>{isBn ? 'বাড়ি' : 'Home'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onCropImageAs('signature', img.id)}
                        className="min-h-[42px] sm:min-h-[38px] px-1 py-1 text-[10px] font-mono leading-tight text-[#1a1b1a] hover:bg-[#ebf3ee] hover:text-[#1e5a3c] flex flex-col items-center justify-center gap-0.5 whitespace-nowrap cursor-pointer"
                      >
                        <PenTool className="w-3.5 h-3.5 shrink-0" />
                        <span>{isBn ? 'স্বাক্ষর' : 'Sign'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Add Photo / PDF Actions */}
          {images.length < MAX_TRAY_IMAGES && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => cameraInputRef.current?.click()}
                disabled={isExtracting || Boolean(pdfRenderState)}
                className="min-h-[40px] px-2.5 py-2 rounded-[4px] bg-[#1e5a3c] border border-[#1e5a3c] hover:bg-[#174830] disabled:opacity-50 disabled:cursor-not-allowed text-white text-[0.72rem] font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5 shrink-0" />
                <span>{t.takePhoto}</span>
              </button>
              <button
                type="button"
                onClick={() => galleryInputRef.current?.click()}
                disabled={isExtracting || Boolean(pdfRenderState)}
                className="min-h-[40px] px-2.5 py-2 rounded-[4px] bg-white border border-[#d5d7d3] hover:border-[#1a1b1a] hover:bg-[#f9f8f4] disabled:opacity-50 disabled:cursor-not-allowed text-[#1a1b1a] text-[0.72rem] font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                <span>{t.chooseFile}</span>
              </button>
              <button
                type="button"
                onClick={() => setIsLiveCameraOpen((v) => !v)}
                disabled={isExtracting || Boolean(pdfRenderState)}
                className="min-h-[40px] px-2.5 py-2 rounded-[4px] bg-white border border-[#d5d7d3] hover:border-[#1a1b1a] hover:bg-[#f9f8f4] disabled:opacity-50 disabled:cursor-not-allowed text-[#1a1b1a] text-[0.72rem] font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <ScanLine className="w-3.5 h-3.5 shrink-0" />
                <span>{t.liveCamera}</span>
              </button>
            </div>
          )}

          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => {
              handleFilePick(e.target.files);
              e.target.value = '';
            }}
          />
          <input
            ref={galleryInputRef}
            type="file"
            accept="image/*,application/pdf,.pdf"
            multiple
            className="hidden"
            onChange={(e) => {
              handleFilePick(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-2">
          <textarea
            value={rawText}
            onChange={(e) => onRawTextChange(e.target.value)}
            rows={7}
            placeholder={t.pastePlaceholder}
            className="w-full rounded-[4px] border border-[#d5d7d3] bg-[#faf9f6] px-3.5 py-3 text-sm text-[#1a1b1a] placeholder:text-[#5e635e]/70 focus:outline-none focus:border-[#1e5a3c] focus:ring-1 focus:ring-[#1e5a3c] focus:bg-white font-mono"
          />
        </div>
      )}

      {(localFileError || error) && (
        <div
          role="alert"
          className="rounded-[4px] border border-rose-300 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900"
        >
          {localFileError || error}
        </div>
      )}

      {/* Extract CTAs */}
      <div className="flex flex-col sm:flex-row items-stretch gap-2">
        {!isExtracting && hasPartialProgress ? (
          <>
            <button
              type="button"
              onClick={() => onExtract('retry', 'photos')}
              disabled={!canExtract}
              className="flex-1 min-h-[46px] px-4 py-3 rounded-[4px] border border-[#1a1b1a] bg-[#1a1b1a] hover:bg-[#1e5a3c] hover:border-[#1e5a3c] disabled:bg-[#d5d7d3] disabled:border-[#d5d7d3] disabled:text-[#5e635e] text-[#f9f8f4] font-mono text-[0.78rem] uppercase tracking-[0.1em] font-bold flex items-center justify-center gap-2 transition-colors text-center leading-tight cursor-pointer disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-4 h-4 shrink-0" />
              <span>
                {t.retryUnfinishedBtn} ({unfinishedCount})
              </span>
            </button>

            <button
              type="button"
              onClick={() => onExtract('replace', 'photos')}
              disabled={!canExtract}
              className="min-h-[46px] px-3.5 py-3 rounded-[4px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] disabled:bg-[#f9f8f4] disabled:text-[#5e635e] text-[#1a1b1a] font-mono text-[0.72rem] uppercase tracking-[0.08em] font-bold flex items-center justify-center gap-1.5 transition-colors text-center leading-tight shrink-0 cursor-pointer disabled:cursor-not-allowed"
            >
              <ScanLine className="w-3.5 h-3.5 shrink-0" />
              <span>{t.rescanAllBtn}</span>
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={() => onExtract('replace', inputMode)}
              disabled={!canExtract}
              className="flex-1 min-h-[46px] px-4 py-3 rounded-[4px] border border-[#1a1b1a] bg-[#1a1b1a] hover:bg-[#1e5a3c] hover:border-[#1e5a3c] disabled:bg-[#d5d7d3] disabled:border-[#d5d7d3] disabled:text-[#5e635e] text-[#f9f8f4] font-mono text-[0.78rem] uppercase tracking-[0.1em] font-bold flex items-center justify-center gap-2 transition-colors text-center leading-tight cursor-pointer disabled:cursor-not-allowed"
            >
              {isExtracting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span>
                    {scanProgress && scanProgress.totalPhotos > 1
                      ? `${t.extracting} (${scanProgress.currentPhoto}/${scanProgress.totalPhotos})`
                      : t.extracting}
                  </span>
                </>
              ) : (
                <>
                  <ScanLine className="w-4 h-4 shrink-0" />
                  <span>{allPhotosDone ? t.rescanAllBtn : t.extractNewBtn}</span>
                </>
              )}
            </button>

            {hasActiveMembers && (
              <button
                type="button"
                onClick={() => onExtract('append', inputMode)}
                disabled={!canExtract}
                className="min-h-[46px] px-3.5 py-3 rounded-[4px] border border-[#1e5a3c] bg-[#ebf3ee] hover:bg-[#d9e9df] disabled:border-[#d5d7d3] disabled:bg-[#f9f8f4] disabled:text-[#5e635e] text-[#1e5a3c] font-mono text-[0.72rem] uppercase tracking-[0.06em] font-bold flex items-center justify-center gap-1.5 transition-colors text-center leading-tight shrink-0 cursor-pointer disabled:cursor-not-allowed"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>{t.addToFamilyBtn}</span>
              </button>
            )}
          </>
        )}
      </div>

      {previewImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            isBn
              ? `ছবি #${previewIndex + 1}`
              : `Photo #${previewIndex + 1}`
          }
          onClick={() => setPreviewImageId(null)}
          className="fixed inset-0 z-50 bg-[#1a1b1a]/75 backdrop-blur-sm p-3 sm:p-4 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[6px] border border-[#1a1b1a] max-w-3xl w-full max-h-[92dvh] overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-3 shadow-xl"
          >
            {/* Top Header Row */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#d5d7d3]">
              <span className="font-display text-base font-semibold text-[#1a1b1a] tabular-nums truncate">
                {previewImage.label
                  ? `${previewImage.label} (${previewIndex + 1}/${images.length})`
                  : isBn
                    ? `ছবি #${previewIndex + 1} / ${images.length}`
                    : `Photo #${previewIndex + 1} of ${images.length}`}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                {images.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const prevIdx =
                          (previewIndex - 1 + images.length) % images.length;
                        setPreviewImageId(images[prevIdx].id);
                      }}
                      aria-label={isBn ? 'আগের ছবি' : 'Previous photo'}
                      className="min-h-[38px] min-w-[38px] rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] text-[#1a1b1a] flex items-center justify-center cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const nextIdx = (previewIndex + 1) % images.length;
                        setPreviewImageId(images[nextIdx].id);
                      }}
                      aria-label={isBn ? 'পরের ছবি' : 'Next photo'}
                      className="min-h-[38px] min-w-[38px] rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] text-[#1a1b1a] flex items-center justify-center cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setPreviewImageId(null)}
                  aria-label={isBn ? 'বন্ধ করুন' : 'Close preview'}
                  className="min-h-[38px] min-w-[38px] rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] text-[#1a1b1a] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Image Stage */}
            <div className="rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] p-2 flex items-center justify-center">
              <img
                src={previewImage.data}
                alt={`Document photo ${previewIndex + 1}`}
                className="max-h-[58dvh] sm:max-h-[68vh] w-full object-contain"
              />
            </div>

            {/* Action Toolbar */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  const id = previewImage.id;
                  setPreviewImageId(null);
                  onCropImageAs('passport', id);
                }}
                className="min-h-[40px] px-3 rounded-[4px] border border-[#1e5a3c]/40 bg-[#ebf3ee] hover:bg-[#d9e9df] text-[#1e5a3c] font-mono text-[0.7rem] uppercase font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <UserSquare2 className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'পাসপোর্ট ক্রপ' : 'Passport'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = previewImage.id;
                  setPreviewImageId(null);
                  onCropImageAs('home', id);
                }}
                className="min-h-[40px] px-3 rounded-[4px] border border-[#1e5a3c]/40 bg-[#ebf3ee] hover:bg-[#d9e9df] text-[#1e5a3c] font-mono text-[0.7rem] uppercase font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Home className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'বাড়ির ছবি' : 'Home Photo'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = previewImage.id;
                  setPreviewImageId(null);
                  onCropImageAs('signature', id);
                }}
                className="min-h-[40px] px-3 rounded-[4px] border border-[#1e5a3c]/40 bg-[#ebf3ee] hover:bg-[#d9e9df] text-[#1e5a3c] font-mono text-[0.7rem] uppercase font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <PenTool className="w-3.5 h-3.5 shrink-0" />
                <span>{isBn ? 'স্বাক্ষর' : 'Signature'}</span>
              </button>
              <button
                type="button"
                onClick={() => onRotateImage(previewImage.id)}
                disabled={isExtracting}
                title={t.rotatePhoto}
                aria-label={t.rotatePhoto}
                className="min-h-[40px] px-3 rounded-[4px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] disabled:opacity-40 disabled:cursor-not-allowed text-[#1a1b1a] font-mono text-[0.7rem] uppercase flex items-center justify-center gap-1.5 sm:ml-auto cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5 shrink-0" />
                <span>{t.rotatePhoto}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
