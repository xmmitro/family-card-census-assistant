import React, { useRef, useState } from 'react';
import {
  Check,
  Crop,
  Download,
  Home,
  ImagePlus,
  Trash2,
  UserSquare2,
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
  suggestedBaseName,
  onOpenCropFromTray,
  onUploadDirectFile,
  onClearPhoto,
}) => {
  const isBn = lang === 'bn';
  const [pickingKind, setPickingKind] = useState<PortalPhotoKind | null>(null);
  const passportFileRef = useRef<HTMLInputElement>(null);
  const homeFileRef = useRef<HTMLInputElement>(null);

  const baseName = sanitizeDownloadBaseName(suggestedBaseName);

  const handleDownload = (photo: CroppedPortalPhoto) => {
    const suffix = photo.kind === 'passport' ? 'passport' : 'home';
    triggerImageDownload(photo.dataUrl, `${baseName}_${suffix}.jpg`);
  };

  const handleDownloadBoth = () => {
    if (passportPhoto) {
      triggerImageDownload(passportPhoto.dataUrl, `${baseName}_passport.jpg`);
    }
    if (homePhoto) {
      setTimeout(() => {
        triggerImageDownload(homePhoto.dataUrl, `${baseName}_home.jpg`);
      }, 150);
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
    if (kind === 'passport') {
      passportFileRef.current?.click();
    } else {
      homeFileRef.current?.click();
    }
  };

  const renderSlot = (kind: PortalPhotoKind, photo: CroppedPortalPhoto | null) => {
    const isPassport = kind === 'passport';
    const title = isPassport
      ? isBn
        ? 'পাসপোর্ট ছবি'
        : 'Passport Photo'
      : isBn
        ? 'বাড়ির ছবি'
        : 'Home Photo';
    const subtitle = isPassport
      ? isBn
        ? '৩৫:৪৫ ক্রপ · ≤২০০ KB'
        : '35:45 crop · ≤200 KB'
      : isBn
        ? 'মূল অনুপাত · ≤২০০ KB'
        : 'As-is / trimmed · ≤200 KB';

    const existingSourceAvailable = Boolean(
      photo?.sourceImageId &&
        trayImages.some((img) => img.id === photo.sourceImageId)
    );

    return (
      <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              {isPassport ? (
                <UserSquare2 className="w-4 h-4 text-emerald-700 shrink-0" />
              ) : (
                <Home className="w-4 h-4 text-emerald-700 shrink-0" />
              )}
              <span>{title}</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
              {photo
                ? `${formatBytesKb(photo.bytes)} · ${photo.width}×${photo.height} px`
                : subtitle}
            </p>
          </div>

          {photo && (
            <button
              type="button"
              onClick={() => onClearPhoto(kind)}
              aria-label={`Remove ${title}`}
              className="min-h-[34px] min-w-[34px] rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 flex items-center justify-center transition-colors cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>

        {photo ? (
          <>
            <div className="rounded-lg border border-slate-200 bg-white p-1.5 flex items-center justify-center h-36 overflow-hidden">
              <img
                src={photo.dataUrl}
                alt={title}
                className="max-h-full max-w-full object-contain"
              />
            </div>

            <div className="flex items-center justify-between gap-1.5 text-xs text-emerald-800 font-medium tabular-nums">
              <span className="flex items-center gap-1">
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {isBn
                    ? `প্রস্তুত (${formatBytesKb(photo.bytes)})`
                    : `Ready (${formatBytesKb(photo.bytes)})`}
                </span>
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleDownload(photo)}
                className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{isBn ? 'ডাউনলোড' : 'Download'}</span>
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
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium flex items-center justify-center gap-1 whitespace-nowrap cursor-pointer"
              >
                <Crop className="w-3.5 h-3.5" />
                <span>{isBn ? 'পুনরায়' : 'Re-crop'}</span>
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="rounded-lg border border-dashed border-slate-300 bg-white/80 h-28 flex flex-col items-center justify-center text-center px-3">
              <p className="text-xs text-slate-500 leading-relaxed">
                {trayImages.length > 0
                  ? isBn
                    ? 'পিডিএফ/ছবির তালিকা থেকে একটি ছবি নির্বাচন করে ক্রপ করুন'
                    : 'Pick a page from your PDF or photos to crop manually'
                  : isBn
                    ? 'পিডিএফ আপলোড করুন অথবা সরাসরি ছবি বেছে নিন'
                    : 'Upload a PDF above or select an image directly'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {trayImages.length > 0 && (
                <button
                  type="button"
                  onClick={() => openPickerOrCrop(kind)}
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Crop className="w-3.5 h-3.5" />
                  <span>
                    {isBn ? 'তালিকা থেকে ক্রপ' : 'Pick Page & Crop'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={() =>
                  isPassport
                    ? passportFileRef.current?.click()
                    : homeFileRef.current?.click()
                }
                className={`${
                  trayImages.length > 0 ? '' : 'flex-1'
                } min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-medium flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer`}
              >
                <ImagePlus className="w-3.5 h-3.5" />
                <span>{isBn ? 'ছবি দিন' : 'Upload File'}</span>
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base sm:text-lg font-semibold text-slate-900">
            {isBn
              ? 'পোর্টাল আপলোডের ছবি (≤ ২০০ KB)'
              : 'Portal Upload Photos (≤ 200 KB)'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isBn
              ? 'ফ্যামিলি কার্ড শুমারি পোর্টালে আপলোডের জন্য পাসপোর্ট ও বাড়ির ছবি ক্রপ ও কম্প্রেস করুন।'
              : 'Manually crop Passport & Home photos from your PDF/photos — auto-compressed under 200 KB.'}
          </p>
        </div>

        {passportPhoto && homePhoto && (
          <button
            type="button"
            onClick={handleDownloadBoth}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isBn ? 'দুইটি ডাউনলোড' : 'Download Both'}</span>
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {renderSlot('passport', passportPhoto)}
        {renderSlot('home', homePhoto)}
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

      {/* Quick Tray Page Picker Modal */}
      {pickingKind && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPickingKind(null)}
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm p-4 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl border border-slate-200 max-w-2xl w-full p-4 sm:p-5 flex flex-col gap-3 max-h-[88vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  {pickingKind === 'passport'
                    ? isBn
                      ? 'পাসপোর্ট ছবির জন্য পৃষ্ঠা বাছুন'
                      : 'Select page for Passport Photo'
                    : isBn
                      ? 'বাড়ির ছবির জন্য পৃষ্ঠা বাছুন'
                      : 'Select page for Home Photo'}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isBn
                    ? 'ছবির উপর ট্যাপ করলেই ম্যানুয়াল ক্রপার খুলবে।'
                    : 'Tap any page below to open the manual cropper.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickingKind(null)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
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
                  className="group relative rounded-xl overflow-hidden border border-slate-200 hover:border-emerald-600 bg-slate-100 aspect-[4/3] cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  <img
                    src={img.data}
                    alt={img.label || `Page ${idx + 1}`}
                    className="w-full h-full object-contain"
                  />
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-slate-900/80 text-white text-[11px] font-mono tabular-nums">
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
