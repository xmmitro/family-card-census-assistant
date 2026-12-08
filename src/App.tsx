import { useEffect, useRef, useState } from 'react';
import { CapturePanel, ImageSlot } from './components/CapturePanel';
import { CopyFieldDeck } from './components/CopyFieldDeck';
import { HouseholdList } from './components/HouseholdList';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';
import { QuickGuide } from './components/QuickGuide';
import { getText } from './i18n';
import {
  CensusRecord,
  ExtractedPerson,
  FamilyMemberDraft,
  PhotoScanState,
  RelationshipType,
  ScanProgress,
  SnippetKey,
  UiLanguage,
} from './types';
import {
  extractFieldSnippetsForMembers,
  rotateImageDataUrl,
} from './utils/formatters';

const STORAGE_KEY = 'familycard_census_records_v1';
const LANG_STORAGE_KEY = 'familycard_ui_lang_v1';

type ActiveView = 'scan' | 'list' | 'guide';

const VALID_RELATIONSHIPS: RelationshipType[] = [
  'Head',
  'Spouse',
  'Child',
  'Parent',
  'Sibling',
  'Other',
];

function toDraft(
  person: ExtractedPerson,
  fallbackIndex: number,
  fieldSnippets?: Partial<Record<SnippetKey, string>>
): FamilyMemberDraft {
  const suggested = VALID_RELATIONSHIPS.includes(
    person.suggestedRelationship as RelationshipType
  )
    ? (person.suggestedRelationship as RelationshipType)
    : fallbackIndex === 0
      ? 'Head'
      : 'Other';

  return {
    ...person,
    localId: `${Date.now()}-${fallbackIndex}-${Math.random()
      .toString(36)
      .slice(2, 6)}`,
    relationship: suggested,
    mobile: '',
    notes: '',
    copiedKeys: {},
    fieldSnippets,
  };
}

function createFamilyGroupId(): string {
  return `fam-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function censusRecordToDraft(rec: CensusRecord): FamilyMemberDraft {
  return {
    documentType: rec.documentType,
    nameEn: rec.nameEn,
    nameBn: rec.nameBn,
    idNumber: rec.idNumber,
    pinNumber: rec.pinNumber,
    dateOfBirth: rec.dateOfBirth,
    fatherNameBn: rec.fatherNameBn,
    fatherNameEn: rec.fatherNameEn,
    motherNameBn: rec.motherNameBn,
    motherNameEn: rec.motherNameEn,
    spouseNameBn: rec.spouseNameBn,
    confidenceNote: rec.confidenceNote,
    localId: `loaded-${rec.id}-${Math.random().toString(36).slice(2, 5)}`,
    savedRecordId: rec.id,
    relationship: rec.relationship || 'Head',
    mobile: rec.mobile || '',
    notes: rec.notes || '',
    copiedKeys: {},
  };
}

export default function App() {
  const [lang, setLang] = useState<UiLanguage>(() => {
    try {
      const saved = localStorage.getItem(LANG_STORAGE_KEY);
      return saved === 'bn' ? 'bn' : 'en';
    } catch {
      return 'en';
    }
  });

  const [activeView, setActiveView] = useState<ActiveView>('scan');
  const [docTypeHint, setDocTypeHint] = useState<
    'auto' | 'nid' | 'birth_certificate'
  >('auto');
  const [images, setImages] = useState<ImageSlot[]>([]);
  const [rawText, setRawText] = useState('');
  const [members, setMembers] = useState<FamilyMemberDraft[]>([]);
  const [activeMemberId, setActiveMemberId] = useState<string | null>(null);
  const [householdCode, setHouseholdCode] = useState('');
  const [familyGroupId, setFamilyGroupId] = useState<string>(() =>
    createFamilyGroupId()
  );
  const [isExtracting, setIsExtracting] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const deckRef = useRef<HTMLDivElement>(null);

  const scrollToDeck = () => {
    deckRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const [records, setRecords] = useState<CensusRecord[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(records));
    } catch {
      // Ignore storage quota errors on restricted private browsers
    }
  }, [records]);

  useEffect(() => {
    try {
      localStorage.setItem(LANG_STORAGE_KEY, lang);
    } catch {
      // Ignore
    }
  }, [lang]);

  const t = getText(lang);

  const handleNewFamily = () => {
    setImages([]);
    setRawText('');
    setMembers([]);
    setActiveMemberId(null);
    setHouseholdCode('');
    setFamilyGroupId(createFamilyGroupId());
    setError(null);
    setActiveView('scan');
  };

  const handleRotateImage = async (id: string) => {
    const target = images.find((item) => item.id === id);
    if (!target) return;
    const rotated = await rotateImageDataUrl(target.data, 90);
    setImages((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, data: rotated.data, mimeType: rotated.mimeType }
          : item
      )
    );
  };

  const waitForApiReady = async (maxWaitMs = 20000): Promise<boolean> => {
    const deadline = Date.now() + maxWaitMs;
    while (Date.now() < deadline) {
      try {
        const res = await fetch('/api/health', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const ct = res.headers.get('content-type') || '';
        if (res.ok && ct.includes('application/json')) {
          const data = (await res.json()) as { ok?: boolean };
          if (data?.ok) return true;
        }
      } catch {
        // Server still booting
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    return false;
  };

  const callExtractApi = async (
    targetImages: ImageSlot[],
    attempt = 0
  ): Promise<{ members: ExtractedPerson[]; imageRotations: number[] }> => {
    const res = await fetch('/api/extract', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        images: targetImages.map((img) => ({
          data: img.data,
          mimeType: img.mimeType,
        })),
        rawText,
        docTypeHint,
      }),
    });

    const rawBody = await res.text();
    let payload: {
      members?: ExtractedPerson[];
      imageRotations?: number[];
      error?: string;
    } | null = null;
    try {
      payload = rawBody ? JSON.parse(rawBody) : null;
    } catch {
      const looksLikeHtml =
        rawBody.trimStart().startsWith('<') ||
        res.headers.get('content-type')?.includes('text/html');
      if (looksLikeHtml) {
        if (attempt === 0) {
          const ready = await waitForApiReady(20000);
          if (ready) {
            return callExtractApi(targetImages, 1);
          }
        }
        const titleMatch = rawBody.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
        const pageTitle = titleMatch
          ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 80)
          : '';
        throw new Error(
          `Preview server is still starting or returned an HTML page${
            pageTitle ? ` ("${pageTitle}")` : ''
          } (HTTP ${res.status}). Please wait a few seconds and try again.`
        );
      }
      throw new Error(
        `Unexpected server response (HTTP ${res.status}). Please try again.`
      );
    }

    if (!res.ok) {
      throw new Error(
        payload?.error || `Extraction failed (HTTP ${res.status}).`
      );
    }

    return {
      members: Array.isArray(payload?.members) ? payload.members : [],
      imageRotations: Array.isArray(payload?.imageRotations)
        ? payload.imageRotations
        : [],
    };
  };

  const resolveSingleRotation = (
    imageRotations: number[],
    detectedMembers: ExtractedPerson[]
  ): number => {
    const normalizeDeg = (deg: unknown): number => {
      const n = ((Math.round(Number(deg)) % 360) + 360) % 360;
      return n === 90 || n === 180 || n === 270 ? n : 0;
    };

    const topRot = normalizeDeg(imageRotations[0] ?? 0);
    if (topRot !== 0) return topRot;

    for (const m of detectedMembers) {
      const cr = normalizeDeg(m.cardRotation);
      if (cr !== 0) return cr;
    }
    return 0;
  };

  const isBackSideOnly = (p: ExtractedPerson): boolean => {
    const hasIdentity = Boolean(
      p.nameEn?.trim() || p.nameBn?.trim() || p.idNumber?.trim()
    );
    return !hasIdentity && Boolean(p.pinNumber?.trim());
  };

  const handleExtract = async (mode: 'replace' | 'append') => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setError(
        lang === 'bn'
          ? 'আপনি এখন অফলাইনে আছেন। ছবি স্ক্যান করতে ইন্টারনেট সংযোগ প্রয়োজন, তবে সংরক্ষিত তালিকা ও কপি ডেক অফলাইনে ব্যবহার করা যাবে।'
          : 'You are currently offline. AI photo scanning needs an internet connection, while Saved List and Copy Deck continue working offline.'
      );
      return;
    }

    setError(null);
    setIsExtracting(true);
    setScanProgress(null);

    const isAppend = mode === 'append' && members.length > 0;
    let runningDrafts: FamilyMemberDraft[] = isAppend ? [...members] : [];
    let firstSelectedId: string | null = isAppend ? activeMemberId : null;

    if (!isAppend) {
      setMembers([]);
      setActiveMemberId(null);
      setFamilyGroupId(createFamilyGroupId());
    }

    try {
      // Text-only paste mode: single fast call
      if (images.length === 0) {
        setScanProgress({
          currentPhoto: 1,
          totalPhotos: 1,
          stage: 'scanning',
          detectedCount: runningDrafts.length,
        });
        const res = await callExtractApi([]);
        if (res.members.length === 0) {
          throw new Error(
            lang === 'bn'
              ? 'কোনো এনআইডি বা জন্ম নিবন্ধন সনদ শনাক্ত করা যায়নি।'
              : 'No readable NID or Birth Certificate fields found.'
          );
        }
        const newDrafts = res.members.map((p, idx) =>
          toDraft(p, runningDrafts.length + idx)
        );
        runningDrafts = [...runningDrafts, ...newDrafts];
        setMembers(runningDrafts);
        setActiveMemberId(firstSelectedId ?? newDrafts[0].localId);
        return;
      }

      // Photo mode: scan one photo at a time so members appear immediately one by one
      const workingImages = [...images];
      const total = workingImages.length;
      const photoStatuses: PhotoScanState[] = workingImages.map(() => 'pending');
      const photoErrors: string[] = [];

      for (let i = 0; i < total; i++) {
        if (i > 0) {
          await new Promise((resolve) => setTimeout(resolve, 450));
        }
        photoStatuses[i] = 'scanning';
        setScanProgress({
          currentPhoto: i + 1,
          totalPhotos: total,
          stage: 'scanning',
          detectedCount: runningDrafts.length,
          photoStatuses: [...photoStatuses],
        });

        try {
          let activePhoto = workingImages[i];
          const pass1 = await callExtractApi([activePhoto]);
          let incoming = pass1.members;

          const rotDeg = resolveSingleRotation(
            pass1.imageRotations,
            pass1.members
          );
          if (rotDeg !== 0) {
            const rotated = await rotateImageDataUrl(activePhoto.data, rotDeg);
            const uprightPhoto: ImageSlot = {
              ...activePhoto,
              data: rotated.data,
              mimeType: rotated.mimeType,
            };
            workingImages[i] = uprightPhoto;
            setImages([...workingImages]);

            const pass1Readable =
              incoming.length > 0 &&
              incoming.some(
                (m) =>
                  Boolean(m.idNumber?.trim()) ||
                  Boolean(m.nameEn?.trim()) ||
                  Boolean(m.nameBn?.trim())
              );

            // Only spend a second API call if pass1 failed to read any main fields
            if (!pass1Readable) {
              setScanProgress({
                currentPhoto: i + 1,
                totalPhotos: total,
                stage: 'rotating',
                detectedCount: runningDrafts.length,
                photoStatuses: [...photoStatuses],
              });
              try {
                const pass2 = await callExtractApi([uprightPhoto]);
                if (pass2.members.length > 0) {
                  activePhoto = uprightPhoto;
                  incoming = pass2.members;
                }
              } catch {
                // Keep pass1 results if pass2 fails
              }
            }
          }

          if (incoming.length === 0) {
            photoStatuses[i] = 'done';
            setScanProgress({
              currentPhoto: i + 1,
              totalPhotos: total,
              stage: 'scanning',
              detectedCount: runningDrafts.length,
              photoStatuses: [...photoStatuses],
            });
            continue;
          }

          // Normalize indices to single-photo array for snippet cropping
          const normalizedPersons = incoming.map((p) => ({
            ...p,
            sourceImageIndex: 0,
          }));
          const snippetsList = await extractFieldSnippetsForMembers(
            normalizedPersons,
            [activePhoto.data]
          );

          const prevCount = runningDrafts.length;
          const newlyAdded: FamilyMemberDraft[] = [];
          normalizedPersons.forEach((p, idx) => {
            const snips = snippetsList[idx];
            if (isBackSideOnly(p) && runningDrafts.length > 0) {
              // Merge back-side barcode PIN into most recent member lacking a PIN
              let targetIdx = -1;
              for (let k = runningDrafts.length - 1; k >= 0; k--) {
                if (!runningDrafts[k].pinNumber.trim()) {
                  targetIdx = k;
                  break;
                }
              }
              if (targetIdx === -1) targetIdx = runningDrafts.length - 1;
              const prevTarget = runningDrafts[targetIdx];
              runningDrafts[targetIdx] = {
                ...prevTarget,
                pinNumber: prevTarget.pinNumber || p.pinNumber,
              };
            } else {
              const draft = toDraft(p, runningDrafts.length, snips);
              runningDrafts.push(draft);
              newlyAdded.push(draft);
            }
          });

          photoStatuses[i] = 'done';
          setMembers([...runningDrafts]);
          setScanProgress({
            currentPhoto: i + 1,
            totalPhotos: total,
            stage: 'scanning',
            detectedCount: runningDrafts.length,
            photoStatuses: [...photoStatuses],
          });

          if (!firstSelectedId && newlyAdded.length > 0) {
            firstSelectedId = newlyAdded[0].localId;
            setActiveMemberId(firstSelectedId);
          } else if (!firstSelectedId && runningDrafts.length > 0) {
            firstSelectedId = runningDrafts[0].localId;
            setActiveMemberId(firstSelectedId);
          }

          if (
            prevCount === 0 &&
            runningDrafts.length > 0 &&
            typeof window !== 'undefined' &&
            window.innerWidth < 1024
          ) {
            setTimeout(scrollToDeck, 120);
          }
        } catch (photoErr) {
          photoStatuses[i] = 'error';
          setScanProgress({
            currentPhoto: i + 1,
            totalPhotos: total,
            stage: 'scanning',
            detectedCount: runningDrafts.length,
            photoStatuses: [...photoStatuses],
          });
          const msg =
            photoErr instanceof Error
              ? photoErr.message
              : 'Failed to read photo.';
          photoErrors.push(`Photo #${i + 1}: ${msg}`);
          // Stop early if API returned HTML proxy error or quota 429
          if (
            msg.includes('HTML page') ||
            msg.includes('quota') ||
            msg.includes('429')
          ) {
            if (runningDrafts.length === 0) throw photoErr;
            break;
          }
        }
      }

      if (runningDrafts.length === 0) {
        if (photoErrors.length > 0) {
          throw new Error(photoErrors[0]);
        }
        throw new Error(
          lang === 'bn'
            ? 'কোনো এনআইডি বা জন্ম নিবন্ধন সনদ শনাক্ত করা যায়নি। আরও পরিষ্কার ছবি দিন।'
            : 'No readable NID or Birth Certificate fields found. Please try a clearer photo.'
        );
      }

      if (photoErrors.length > 0) {
        setError(photoErrors[0]);
      }

      if (isAppend) {
        setImages([]);
        setRawText('');
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unexpected extraction error.'
      );
    } finally {
      setScanProgress(null);
      setIsExtracting(false);
    }
  };

  const handleUpdateMember = (updated: FamilyMemberDraft) => {
    setMembers((prev) =>
      prev.map((m) => (m.localId === updated.localId ? updated : m))
    );
  };

  const handleRemoveMember = (localId: string) => {
    setMembers((prev) => {
      const next = prev.filter((m) => m.localId !== localId);
      if (activeMemberId === localId) {
        setActiveMemberId(next[0]?.localId ?? null);
      }
      return next;
    });
  };

  const draftToCensusRecord = (
    draft: FamilyMemberDraft,
    sharedSavedAt?: string,
    sharedGroupId?: string,
    existingId?: string
  ): CensusRecord => ({
    documentType: draft.documentType,
    nameEn: draft.nameEn,
    nameBn: draft.nameBn,
    idNumber: draft.idNumber,
    pinNumber: draft.pinNumber,
    dateOfBirth: draft.dateOfBirth,
    fatherNameBn: draft.fatherNameBn,
    fatherNameEn: draft.fatherNameEn,
    motherNameBn: draft.motherNameBn,
    motherNameEn: draft.motherNameEn,
    spouseNameBn: draft.spouseNameBn,
    confidenceNote: draft.confidenceNote,
    id:
      existingId ??
      `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    savedAt: sharedSavedAt ?? new Date().toISOString(),
    householdCode: householdCode.trim(),
    familyGroupId: sharedGroupId ?? familyGroupId,
    relationship: draft.relationship,
    mobile: draft.mobile.trim(),
    notes: draft.notes.trim(),
  });

  const handleSaveMember = (
    draft: FamilyMemberDraft,
    replaceExistingId?: string
  ) => {
    const targetId = replaceExistingId ?? draft.savedRecordId;
    const existing = targetId
      ? records.find((r) => r.id === targetId)
      : undefined;
    const rec = draftToCensusRecord(
      draft,
      undefined,
      existing?.familyGroupId ?? familyGroupId,
      existing?.id
    );

    if (existing) {
      setRecords((prev) => prev.map((r) => (r.id === existing.id ? rec : r)));
    } else {
      setRecords((prev) => [rec, ...prev]);
    }

    setMembers((prev) =>
      prev.map((m) =>
        m.localId === draft.localId ? { ...m, savedRecordId: rec.id } : m
      )
    );
  };

  const handleSaveWholeFamily = () => {
    if (members.length === 0) return;
    const sharedSavedAt = new Date().toISOString();
    const sharedGroupId = familyGroupId || createFamilyGroupId();
    const existingIds = new Set(records.map((r) => r.id));

    const updatedByExistingId = new Map<string, CensusRecord>();
    const newRecords: CensusRecord[] = [];
    const linkedIdByLocalId = new Map<string, string>();

    for (const m of members) {
      const hasExisting = Boolean(
        m.savedRecordId && existingIds.has(m.savedRecordId)
      );
      const rec = draftToCensusRecord(
        m,
        sharedSavedAt,
        sharedGroupId,
        hasExisting ? m.savedRecordId : undefined
      );
      linkedIdByLocalId.set(m.localId, rec.id);
      if (hasExisting) {
        updatedByExistingId.set(rec.id, rec);
      } else {
        newRecords.push(rec);
      }
    }

    setRecords((prev) => {
      const updatedPrev = prev.map(
        (r) => updatedByExistingId.get(r.id) ?? r
      );
      return [...newRecords, ...updatedPrev];
    });

    setMembers((prev) =>
      prev.map((m) => ({
        ...m,
        savedRecordId: linkedIdByLocalId.get(m.localId) ?? m.savedRecordId,
      }))
    );
  };

  const handleLoadRecord = (rec: CensusRecord) => {
    const draft = censusRecordToDraft(rec);
    setMembers([draft]);
    setActiveMemberId(draft.localId);
    setHouseholdCode(rec.householdCode || '');
    setFamilyGroupId(rec.familyGroupId || createFamilyGroupId());
    setError(null);
    setActiveView('scan');
  };

  const handleLoadFamily = (familyRecords: CensusRecord[]) => {
    if (familyRecords.length === 0) return;
    const drafts = familyRecords.map((rec) => censusRecordToDraft(rec));
    setMembers(drafts);
    setActiveMemberId(drafts[0].localId);
    setHouseholdCode(
      familyRecords.find((r) => r.householdCode?.trim())?.householdCode?.trim() ||
        ''
    );
    setFamilyGroupId(
      familyRecords.find((r) => r.familyGroupId)?.familyGroupId ||
        createFamilyGroupId()
    );
    setError(null);
    setActiveView('scan');
  };

  const handleDeleteRecord = (id: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== id));
    setMembers((prev) =>
      prev.map((m) =>
        m.savedRecordId === id ? { ...m, savedRecordId: undefined } : m
      )
    );
  };

  const handleDeleteFamily = (ids: string[]) => {
    const idSet = new Set(ids);
    setRecords((prev) => prev.filter((r) => !idSet.has(r.id)));
    setMembers((prev) =>
      prev.map((m) =>
        m.savedRecordId && idSet.has(m.savedRecordId)
          ? { ...m, savedRecordId: undefined }
          : m
      )
    );
  };

  const handleClearAllRecords = () => {
    setRecords([]);
    setMembers((prev) =>
      prev.map((m) =>
        m.savedRecordId ? { ...m, savedRecordId: undefined } : m
      )
    );
  };

  return (
    <div className="min-h-screen bg-stone-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 h-14">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 md:gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveView('scan');
            }}
            className="text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            {t.brand}
          </a>

          {/* Zone 2: Concise single-line text navigation links */}
          <nav
            aria-label="Primary"
            className="flex items-center gap-4 sm:gap-6 text-xs sm:text-sm font-medium text-slate-600 overflow-x-auto"
          >
            <button
              type="button"
              onClick={() => setActiveView('scan')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'scan'
                  ? 'border-emerald-700 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              {t.navScan}
            </button>
            <button
              type="button"
              onClick={() => setActiveView('list')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                activeView === 'list'
                  ? 'border-emerald-700 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              {t.navList} ({records.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveView('guide')}
              className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'guide'
                  ? 'border-emerald-700 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              {t.navGuide}
            </button>
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleNewFamily}
              className="min-h-[40px] px-3.5 sm:px-4 py-1.5 text-xs sm:text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.newScan}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        id="top"
        className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8 flex flex-col gap-6"
      >
        {/* Workspace Intro + Language Switch Toolbar */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 text-balance">
              {t.heroTitle}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 mt-1.5 leading-relaxed">
              {t.heroDesc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-end shrink-0">
            <PWAInstallButton lang={lang} />

            <div
              role="group"
              aria-label="Interface language"
              className="inline-flex items-center p-1 bg-slate-200/70 rounded-xl shrink-0"
            >
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  lang === 'en'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLang('bn')}
                className={`min-h-[40px] px-3.5 py-1.5 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                  lang === 'bn'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                বাংলা
              </button>
            </div>
          </div>
        </div>

        {/* Active View */}
        {activeView === 'scan' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-5">
              <CapturePanel
                lang={lang}
                docTypeHint={docTypeHint}
                onDocTypeHintChange={setDocTypeHint}
                images={images}
                rawText={rawText}
                onAddImages={(added) =>
                  setImages((prev) => [...prev, ...added].slice(0, 8))
                }
                onRemoveImage={(id) =>
                  setImages((prev) => prev.filter((item) => item.id !== id))
                }
                onRotateImage={handleRotateImage}
                onRawTextChange={setRawText}
                onExtract={handleExtract}
                onClearTray={() => {
                  setImages([]);
                  setRawText('');
                  setError(null);
                }}
                hasActiveMembers={members.length > 0}
                isExtracting={isExtracting}
                scanProgress={scanProgress}
                error={error}
              />
            </div>

            <div ref={deckRef} className="lg:col-span-7 scroll-mt-20">
              <CopyFieldDeck
                lang={lang}
                members={members}
                savedRecords={records}
                activeMemberId={activeMemberId}
                householdCode={householdCode}
                onHouseholdCodeChange={setHouseholdCode}
                onSelectMember={setActiveMemberId}
                onRemoveMember={handleRemoveMember}
                onUpdateMember={handleUpdateMember}
                onSaveMember={handleSaveMember}
                onSaveWholeFamily={handleSaveWholeFamily}
                isExtracting={isExtracting}
              />
            </div>
          </div>
        )}

        {activeView === 'list' && (
          <HouseholdList
            lang={lang}
            records={records}
            onLoadRecord={handleLoadRecord}
            onLoadFamily={handleLoadFamily}
            onDeleteRecord={handleDeleteRecord}
            onDeleteFamily={handleDeleteFamily}
            onClearAll={handleClearAllRecords}
            onGoToScan={() => setActiveView('scan')}
          />
        )}

        {activeView === 'guide' && (
          <QuickGuide lang={lang} onStartScan={() => setActiveView('scan')} />
        )}
      </main>

      <OfflineIndicator lang={lang} />
    </div>
  );
}
