import React, { useState } from 'react';
import { Download, WifiOff, X } from 'lucide-react';
import { UiLanguage } from '../types';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';

interface PWAWidgetProps {
  lang: UiLanguage;
}

export const PWAInstallButton: React.FC<PWAWidgetProps> = ({ lang }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className="min-h-[36px] px-3 py-1.5 rounded-[3px] border border-[#1e5a3c] bg-[#ebf3ee] hover:bg-[#d9e9df] text-[#1e5a3c] font-mono text-[0.7rem] uppercase tracking-[0.06em] font-bold flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{lang === 'bn' ? 'অ্যাপ ইনস্টল' : 'Install App'}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[36px] px-3 py-1.5 rounded-[3px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] text-[#1a1b1a] font-mono text-[0.7rem] uppercase tracking-[0.06em] flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{lang === 'bn' ? 'হোম স্ক্রিনে যোগ' : 'Install App'}</span>
        </button>

        {showIOSGuide && (
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setShowIOSGuide(false)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-[#1a1b1a]/75 backdrop-blur-sm p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-[6px] border border-[#1a1b1a] bg-white p-5 shadow-xl flex flex-col gap-3"
            >
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#d5d7d3]">
                <h3 className="font-display text-lg font-semibold text-[#1a1b1a]">
                  {lang === 'bn'
                    ? 'আইফোন / আইপ্যাডে ইনস্টল করুন'
                    : 'Install on iPhone / iPad'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="min-h-[34px] min-w-[34px] rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] text-[#1a1b1a] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-[#5e635e] leading-relaxed">
                {lang === 'bn' ? (
                  <>
                    ১. সাফারি ব্রাউজারের <strong className="text-[#1a1b1a]">Share</strong> বাটনে ট্যাপ করুন।
                    <br />
                    ২. নিচে স্ক্রল করে <strong className="text-[#1a1b1a]">Add to Home Screen</strong> সিলেক্ট করুন।
                  </>
                ) : (
                  <>
                    1. Tap the <strong className="text-[#1a1b1a]">Share</strong> button in Safari&apos;s toolbar.
                    <br />
                    2. Scroll down and tap <strong className="text-[#1a1b1a]">Add to Home Screen</strong>.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="min-h-[40px] w-full rounded-[4px] bg-[#1a1b1a] hover:bg-[#1e5a3c] text-[#f9f8f4] font-mono text-[0.72rem] uppercase tracking-[0.08em] font-bold cursor-pointer"
              >
                {lang === 'bn' ? 'ঠিক আছে' : 'Close'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC<PWAWidgetProps> = ({ lang }) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-4 left-4 right-4 sm:right-auto z-40 flex items-center gap-2 rounded-[4px] border border-[#1a1b1a] bg-[#1a1b1a] px-3.5 py-2.5 font-mono text-xs text-[#f9f8f4] shadow-lg max-w-md"
    >
      <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
      <span>
        {lang === 'bn'
          ? 'অফলাইন মোড — সংরক্ষিত তালিকা ও কপি ডেক অফলাইনে চলবে।'
          : 'Offline Mode — Saved List & Copy Deck work offline.'}
      </span>
    </div>
  );
};
