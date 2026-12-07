import { useEffect, useState } from 'react';
import { CapturePanel, ImageSlot } from './components/CapturePanel';
import { CopyFieldDeck } from './components/CopyFieldDeck';
import { HouseholdList } from './components/HouseholdList';
import { QuickGuide } from './components/QuickGuide';
import { getText } from './i18n';
import {
  CensusRecord,
  ExtractedPerson,
  FamilyMemberDraft,
  RelationshipType,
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
  const [isExtracting, setIsExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  const callExtractApi = async (
    targetImages: ImageSlot[]
  ): Promise<{ members: ExtractedPerson[]; imageRotations: number[] }> => {
    const res = await fetch('/api/extract', {
      method: 'POST',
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
        throw new Error(
          `Extraction API returned an HTML page (HTTP ${res.status}). Please reload the page and try again.`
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

  const resolveNeededRotations = (
    count: number,
    imageRotations: number[],
    detectedMembers: ExtractedPerson[]
  ): number[] => {
    const normalizeDeg = (deg: unknown): number => {
      const n = ((Math.round(Number(deg)) % 360) + 360) % 360;
      return n === 90 || n === 180 || n === 270 ? n : 0;
    };

    const result = Array.from({ length: count }, (_, idx) =>
      normalizeDeg(imageRotations[idx] ?? 0)
    );

    for (const m of detectedMembers) {
      if (
        typeof m.sourceImageIndex === 'number' &&
        m.sourceImageIndex >= 0 &&
        m.sourceImageIndex < count &&
        result[m.sourceImageIndex] === 0
      ) {
        result[m.sourceImageIndex] = normalizeDeg(m.cardRotation);
      }
      if (
        typeof m.addressImageIndex === 'number' &&
        m.addressImageIndex >= 0 &&
        m.addressImageIndex < count &&
        result[m.addressImageIndex] === 0
      ) {
        result[m.addressImageIndex] = normalizeDeg(m.addressRotation);
      }
    }

    return result;
  };

  const handleExtract = async (mode: 'replace' | 'append') => {
    setError(null);
    setIsExtracting(true);
    try {
      const pass1 = await callExtractApi(images);
      let activeImages = images;
      let incoming = pass1.members;

      if (images.length > 0) {
        const rotations = resolveNeededRotations(
          images.length,
          pass1.imageRotations,
          pass1.members
        );
        const needsRotation = rotations.some((deg) => deg !== 0);

        if (needsRotation) {
          const uprightImages = await Promise.all(
            images.map(async (img, idx) => {
              const deg = rotations[idx] ?? 0;
              if (deg === 0) return img;
              const rotated = await rotateImageDataUrl(img.data, deg);
              return {
                ...img,
                data: rotated.data,
                mimeType: rotated.mimeType,
              };
            })
          );

          // Reflect upright images in the tray
          setImages(uprightImages);

          try {
            const pass2 = await callExtractApi(uprightImages);
            if (pass2.members.length > 0) {
              activeImages = uprightImages;
              incoming = pass2.members;
            }
          } catch {
            // If Pass 2 fails (e.g. rate limit), keep Pass 1 results using original images
            activeImages = images;
            incoming = pass1.members;
          }
        }
      }

      if (incoming.length === 0) {
        throw new Error(
          lang === 'bn'
            ? 'কোনো এনআইডি বা জন্ম নিবন্ধন সনদ শনাক্ত করা যায়নি। আরও পরিষ্কার ছবি দিন।'
            : 'No readable NID or Birth Certificate fields found. Please try a clearer photo.'
        );
      }

      const snippetsList = await extractFieldSnippetsForMembers(
        incoming,
        activeImages.map((img) => img.data)
      );

      const drafts = incoming.map((p, idx) =>
        toDraft(
          p,
          mode === 'append' ? members.length + idx : idx,
          snippetsList[idx]
        )
      );

      if (mode === 'append' && members.length > 0) {
        setMembers((prev) => [...prev, ...drafts]);
        setActiveMemberId(drafts[0].localId);
        // Clear tray so enumerator can immediately snap the next person
        setImages([]);
        setRawText('');
      } else {
        setMembers(drafts);
        setActiveMemberId(drafts[0].localId);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Unexpected extraction error.'
      );
    } finally {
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

  const handleApplyAddressToAll = (address: string) => {
    const cleanAddr = address.trim();
    if (!cleanAddr) return;
    setMembers((prev) =>
      prev.map((m) => (m.address.trim() ? m : { ...m, address: cleanAddr }))
    );
  };

  const draftToCensusRecord = (draft: FamilyMemberDraft): CensusRecord => ({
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
    gender: draft.gender,
    bloodGroup: draft.bloodGroup,
    birthPlace: draft.birthPlace,
    address: draft.address,
    issueDate: draft.issueDate,
    confidenceNote: draft.confidenceNote,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    savedAt: new Date().toISOString(),
    householdCode: householdCode.trim(),
    relationship: draft.relationship,
    mobile: draft.mobile.trim(),
    notes: draft.notes.trim(),
  });

  const handleSaveMember = (draft: FamilyMemberDraft) => {
    const rec = draftToCensusRecord(draft);
    setRecords((prev) => [rec, ...prev]);
  };

  const handleSaveWholeFamily = () => {
    if (members.length === 0) return;
    const newRecords = members.map((m) => draftToCensusRecord(m));
    setRecords((prev) => [...newRecords, ...prev]);
  };

  const handleLoadRecord = (rec: CensusRecord) => {
    const draft: FamilyMemberDraft = {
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
      gender: rec.gender,
      bloodGroup: rec.bloodGroup,
      birthPlace: rec.birthPlace,
      address: rec.address,
      issueDate: rec.issueDate,
      confidenceNote: rec.confidenceNote,
      localId: `loaded-${rec.id}`,
      relationship: rec.relationship || 'Head',
      mobile: rec.mobile || '',
      notes: rec.notes || '',
      copiedKeys: {},
    };
    setMembers([draft]);
    setActiveMemberId(draft.localId);
    setHouseholdCode(rec.householdCode || '');
    setActiveView('scan');
  };

  const handleDeleteRecord = (id: string) => {
    setRecords((prev) => prev.filter((r) => r.id !== id));
  };

  const handleClearAllRecords = () => {
    setRecords([]);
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

          <div
            role="group"
            aria-label="Interface language"
            className="inline-flex items-center p-1 bg-slate-200/70 rounded-xl self-start sm:self-end shrink-0"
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
                error={error}
              />
            </div>

            <div className="lg:col-span-7">
              <CopyFieldDeck
                lang={lang}
                members={members}
                activeMemberId={activeMemberId}
                householdCode={householdCode}
                onHouseholdCodeChange={setHouseholdCode}
                onSelectMember={setActiveMemberId}
                onRemoveMember={handleRemoveMember}
                onUpdateMember={handleUpdateMember}
                onApplyAddressToAll={handleApplyAddressToAll}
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
            onDeleteRecord={handleDeleteRecord}
            onClearAll={handleClearAllRecords}
            onGoToScan={() => setActiveView('scan')}
          />
        )}

        {activeView === 'guide' && (
          <QuickGuide lang={lang} onStartScan={() => setActiveView('scan')} />
        )}
      </main>
    </div>
  );
}
