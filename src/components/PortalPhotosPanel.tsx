import React, { useRef, useState } from 'react';
import {
  Check,
  Crop,
  Download,
  ImagePlus,
  Trash2,
  X,
} from 'lucide-react';
import {
  CroppedPortalPhoto,
  ImageSlot,
  PortalPhotoKind,
  UiLanguage,
} from '../types';
import {
  formatBytesKb,
  sanitizeDownloadBaseName,
  triggerImageDownload,
} from '../utils/photoExport';

interface PortalPhotosPanelProps {
  lang: UiLanguage;
  trayImages: ImageSlot[];
  passportPhoto: CroppedPortalPhoto | null;
  homePhoto: CroppedPortalPhoto | null;
  signaturePhoto: CroppedPortalPhoto | null;
  suggestedBaseName: string;
  onOpenCropFromTray: (kind: PortalPhotoKind, imageId: string) => void;
  onUploadDirectFile: (kind: PortalPhotoKind, file: File) => void;
  onClearPhoto: (kind: PortalPhotoKind) => void;
}

export const PortalPhotosPanel: React.FC<PortalPhotosPanelProps> = ({
  lang,
  trayImages,
  passportPhoto,
  homePhoto,
  signaturePhoto,
  suggestedBaseName,
  onOpenCropFromTray,
  onUploadDirectFile,
  onClearPhoto,
}) => {
  const isBn = lang === 'bn';
  const [pickingKind, setPickingKind] = useState<PortalPhotoKind | null>(null);
  const passportFileRef = useRef<HTMLInputElement>(null);
  const homeFileRef = useRef<HTMLInputElement>(null);
  const signatureFileRef = useRef<HTMLInputElement>(null);

  const baseName = sanitizeDownloadBaseName(suggestedBaseName);
  const readyPhotos = [passportPhoto, homePhoto, signaturePhoto].filter(
    (p): p is CroppedPortalPhoto => Boolean(p)
  );

  const handleDownload = (photo: CroppedPortalPhoto) => {
    triggerImageDownload(photo.dataUrl, `${baseName}_${photo.kind}.jpg`);
  };

  const handleDownloadAll = () => {
    readyPhotos.forEach((photo, idx) => {
      if (idx === 0) {
        handleDownload(photo);
      } else {
        setTimeout(() => handleDownload(photo), idx * 150);
      }
    });
  };

  const triggerDirectFileInput = (kind: PortalPhotoKind) => {
    if (kind === 'passport') {
      passportFileRef.current?.click();
    } else if (kind === 'home') {
      homeFileRef.current?.click();
    } else {
      signatureFileRef.current?.click();
    }
  };

  const openPickerOrCrop = (kind: PortalPhotoKind) => {
    if (trayImages.length === 1) {
      onOpenCropFromTray(kind, trayImages[0].id);
      return;
    }
    if (trayImages.length > 1) {
      setPickingKind(kind);
      return;
    }
    triggerDirectFileInput(kind);
  };

  const renderSlot = (kind: PortalPhotoKind, photo: CroppedPortalPhoto | null) => {
    const isPassport = kind === 'passport';
    const isSignature = kind === 'signature';
    const title = isPassport
      ? isBn
        ? 'পাসপোর্ট'
        : 'Passport'
      : isSignature
        ? isBn
          ? 'স্বাক্ষর'
          : 'Signature'
        : isBn
          ? 'বাড়ি'
          : 'Home';
    const dimLabel = isPassport
      ? isBn
        ? '৩৫:৪৫ · ≤২০০ KB'
        : '35:45 · ≤200 KB'
      : isSignature
        ? isBn
          ? 'ফ্রি · ≤১০০ KB'
          : 'Free · ≤100 KB'
        : isBn
          ? 'মূল · ≤২০০ KB'
          : 'As-is · ≤200 KB';

    const existingSourceAvailable = Boolean(
      photo?.sourceImageId &&
        trayImages.some((img) => img.id === photo.sourceImageId)
    );

    return (
      <div className="bg-[#f9f8f4] border border-[#d5d7d3] rounded-[4px] p-2.5 flex flex-col gap-2 min-w-0">
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0">
            <div className="text-[0.72rem] font-semibold text-[#1a1b1a] leading-tight">
              {title}
            </div>
            <div className="font-mono text-[0.62rem] text-[#1e5a3c] leading-tight mt-0.5 tabular-nums truncate">
              {photo
                ? `${formatBytesKb(photo.bytes)}`
                : dimLabel}
            </div>
          </div>

          {photo && (
            <button
              type="button"
              onClick={() => onClearPhoto(kind)}
              aria-label={`Remove ${title}`}
              className="min-h-[26px] min-w-[26px] -mt-0.5 -mr-0.5 rounded-[3px] text-[#5e635e] hover:text-rose-700 hover:bg-rose-50 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {photo ? (
          <>
            <div className="h-[72px] rounded-[3px] border border-[#d5d7d3] bg-white p-1 flex items-center justify-center overflow-hidden">
              <img
                src={photo.dataUrl}
                alt={title}
                className="max-h-full max-w-full object-contain"
              />
            </div>

            <div className="flex items-center justify-between gap-1 text-[0.62rem] font-mono text-[#1e5a3c] tabular-nums">
              <span className="flex items-center gap-1 truncate">
                <Check className="w-3 h-3 shrink-0" />
                <span>
                  {photo.width}×{photo.height}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleDownload(photo)}
                className="flex-1 min-h-[30px] px-1.5 py-1 rounded-[3px] bg-[#1e5a3c] hover:bg-[#174830] text-white font-mono text-[0.62rem] uppercase flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3 h-3 shrink-0" />
                <span>{isBn ? 'সেভ' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (existingSourceAvailable && photo.sourceImageId) {
                    onOpenCropFromTray(kind, photo.sourceImageId);
                  } else {
                    openPickerOrCrop(kind);
                  }
                }}
                aria-label={isBn ? 'পুনরায় ক্রপ' : 'Re-crop'}
                title={isBn ? 'পুনরায় ক্রপ' : 'Re-crop'}
                className="min-h-[30px] min-w-[30px] px-1.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] text-[#1a1b1a] flex items-center justify-center cursor-pointer shrink-0"
              >
                <Crop className="w-3 h-3" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="h-[72px] border border-dashed border-[#d5d7d3] bg-white rounded-[3px] flex items-center justify-center text-center px-1.5">
              <p className="text-[0.65rem] text-[#5e635e] leading-[1.3]">
                {trayImages.length > 0
                  ? isBn
                    ? 'তালিকা থেকে পৃষ্ঠা বাছুন'
                    : 'Pick a page above or upload directly'
                  : isBn
                    ? 'পিডিএফ আপলোড করুন বা সরাসরি ছবি দিন'
                    : 'Upload a PDF above or select an image directly'}
              </p>
            </div>

            <div className="flex flex-col gap-1">
              {trayImages.length > 0 ? (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openPickerOrCrop(kind)}
                    className="flex-1 min-h-[30px] px-1.5 py-1 rounded-[3px] bg-[#1a1b1a] hover:bg-[#1e5a3c] text-[#f9f8f4] font-mono text-[0.62rem] uppercase flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Crop className="w-3 h-3 shrink-0" />
                    <span>{isBn ? 'ক্রপ' : 'Crop'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerDirectFileInput(kind)}
                    title={isBn ? 'ছবি দিন' : 'Upload File'}
                    aria-label={isBn ? 'ছবি দিন' : 'Upload File'}
                    className="min-h-[30px] min-w-[30px] px-1.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] text-[#1a1b1a] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <ImagePlus className="w-3 h-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => triggerDirectFileInput(kind)}
                  className="w-full min-h-[30px] px-2 py-1 rounded-[3px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] font-mono text-[0.65rem] uppercase text-[#1a1b1a] flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <span>{isBn ? 'ছবি দিন' : 'Upload File'}</span>
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  return (
    <section className="bg-white border border-[#d5d7d3] rounded-[6px] p-4 flex flex-col gap-3 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#d5d7d3] pb-2">
        <h2 className="font-display text-[1.05rem] font-semibold text-[#1a1b1a]">
          {isBn
            ? 'পোর্টাল আপলোডের ছবি (≤ ২০০ KB)'
            : 'Portal Upload Photos (≤ 200 KB)'}
        </h2>

        <div className="flex items-center gap-2">
          {readyPhotos.length >= 2 ? (
            <button
              type="button"
              onClick={handleDownloadAll}
              className="min-h-[28px] px-2.5 py-1 rounded-[3px] bg-[#1a1b1a] hover:bg-[#1e5a3c] text-[#f9f8f4] font-mono text-[0.62rem] uppercase flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer tabular-nums"
            >
              <Download className="w-3 h-3" />
              <span>
                {isBn
                  ? `সব ডাউনলোড (${readyPhotos.length})`
                  : `Download All (${readyPhotos.length})`}
              </span>
            </button>
          ) : (
            <span className="font-mono text-[0.65rem] uppercase text-[#5e635e]">
              {isBn ? 'ম্যানুয়াল ক্রপ ও কম্প্রেশন' : 'Manual Crop & Compression'}
            </span>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        {renderSlot('passport', passportPhoto)}
        {renderSlot('home', homePhoto)}
        {renderSlot('signature', signaturePhoto)}
      </div>

      <input
        ref={passportFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadDirectFile('passport', f);
          e.target.value = '';
        }}
      />
      <input
        ref={homeFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadDirectFile('home', f);
          e.target.value = '';
        }}
      />
      <input
        ref={signatureFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onUploadDirectFile('signature', f);
          e.target.value = '';
        }}
      />

      {/* Quick Tray Page Picker Modal */}
      {pickingKind && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPickingKind(null)}
          className="fixed inset-0 z-50 bg-[#1a1b1a]/75 backdrop-blur-sm p-4 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[6px] border border-[#1a1b1a] max-w-2xl w-full p-4 sm:p-5 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-3 max-h-[88dvh] overflow-y-auto shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#d5d7d3]">
              <div>
                <h3 className="font-display text-lg font-semibold text-[#1a1b1a]">
                  {pickingKind === 'passport'
                    ? isBn
                      ? 'পাসপোর্ট ছবির জন্য পৃষ্ঠা বাছুন'
                      : 'Select page for Passport Photo'
                    : pickingKind === 'signature'
                      ? isBn
                        ? 'স্বাক্ষরের জন্য পৃষ্ঠা বাছুন'
                        : 'Select page for Signature'
                      : isBn
                        ? 'বাড়ির ছবির জন্য পৃষ্ঠা বাছুন'
                        : 'Select page for Home Photo'}
                </h3>
                <p className="text-xs text-[#5e635e] mt-0.5">
                  {isBn
                    ? 'ছবির উপর ট্যাপ করলেই ম্যানুয়াল ক্রপার খুলবে।'
                    : 'Tap any page below to open the manual cropper.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickingKind(null)}
                className="min-h-[38px] min-w-[38px] rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] text-[#1a1b1a] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {trayImages.map((img, idx) => (
                <button
                  key={img.id}
                  type="button"
                  onClick={() => {
                    const targetKind = pickingKind;
                    setPickingKind(null);
                    onOpenCropFromTray(targetKind, img.id);
                  }}
                  className="group relative rounded-[4px] overflow-hidden border border-[#d5d7d3] hover:border-[#1e5a3c] bg-[#f9f8f4] aspect-[4/3] cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#1e5a3c]"
                >
                  <img
                    src={img.data}
                    alt={img.label || `Page ${idx + 1}`}
                    className="w-full h-full object-contain"
                  />
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-[2px] bg-[#1a1b1a]/85 text-white text-[10px] font-mono tabular-nums">
                    {img.label || `#${idx + 1}`}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
