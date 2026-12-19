import { useEffect, useRef, useState } from 'react';
import { Lightbulb, ListChecks, ScanLine } from 'lucide-react';
import { CapturePanel, MAX_TRAY_IMAGES } from './components/CapturePanel';
import { CopyFieldDeck } from './components/CopyFieldDeck';
import { Footer } from './components/Footer';
import { HouseholdList } from './components/HouseholdList';
import { PhotoCropModal } from './components/PhotoCropModal';
import { PortalPhotosPanel } from './components/PortalPhotosPanel';
import {
  OfflineIndicator,
  PWAInstallButton,
} from './components/PWAInstallButton';
import { QuickGuide } from './components/QuickGuide';
import { getText } from './i18n';
import {
  CensusRecord,
  CroppedPortalPhoto,
  ExtractedPerson,
  FamilyMemberDraft,
  ImageSlot,
  PortalPhotoKind,
  RelationshipType,
  ScanProgress,
  SnippetKey,
  UiLanguage,
} from './types';
import {
  autoConvertLegacyNid,
  extractFieldSnippetsForMembers,
  rotateImageDataUrl,
} from './utils/formatters';
import {
  clearAllSavedFamilyPhotos,
  clearAllSavedRecordSnippets,
  deleteSavedFamilyPhotos,
  deleteSavedRecordSnippets,
  getHouseholdGroupKey,
  loadActiveDraftSync,
  loadAllSavedFamilyPhotos,
  loadAllSavedRecordSnippets,
  loadDraftImages,
  loadPortalPhotos,
  PersistedPortalPhotos,
  SavedRecordSnippets,
  saveActiveDraftSync,
  saveDraftImages,
  savePortalPhotos,
  saveSavedFamilyPhotos,
  saveSavedRecordSnippetsBatch,
} from './utils/draftStorage';
import {
  readImageWithCropSource,
  resolveHighResCropSource,
} from './utils/pdfProcessor';
import { buildPortalPhotoBaseName } from './utils/photoExport';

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

  const converted = autoConvertLegacyNid(person);

  return {
    ...person,
    documentType: converted.documentType,
    idNumber: converted.idNumber,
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

function censusRecordToDraft(
  rec: CensusRecord,
  fieldSnippets?: SavedRecordSnippets
): FamilyMemberDraft {
  const resolvedSnippets =
    fieldSnippets?.idNumber
      ? { idNumber: fieldSnippets.idNumber }
      : rec.fieldSnippets?.idNumber
        ? { idNumber: rec.fieldSnippets.idNumber }
        : undefined;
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
    fieldSnippets: resolvedSnippets,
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

  const initialDraftRef = useRef<ReturnType<typeof loadActiveDraftSync> | null>(
    undefined as unknown as ReturnType<typeof loadActiveDraftSync> | null
  );
  if (initialDraftRef.current === undefined) {
    initialDraftRef.current = loadActiveDraftSync();
  }
  const initialDraft = initialDraftRef.current;

  const [activeView, setActiveView] = useState<ActiveView>('scan');
  const [docTypeHint, setDocTypeHint] = useState<
    'auto' | 'nid' | 'birth_certificate'
  >(() => initialDraft?.docTypeHint ?? 'auto');
  const [images, setImages] = useState<ImageSlot[]>([]);
  const [passportPhoto, setPassportPhoto] = useState<CroppedPortalPhoto | null>(
    null
  );
  const [homePhoto, setHomePhoto] = useState<CroppedPortalPhoto | null>(null);
  const [signaturePhoto, setSignaturePhoto] =
    useState<CroppedPortalPhoto | null>(null);
  const [savedFamilyPhotos, setSavedFamilyPhotos] = useState<
    Record<string, PersistedPortalPhotos>
  >({});
  const [savedRecordSnippets, setSavedRecordSnippets] = useState<
    Record<string, SavedRecordSnippets>
  >({});
  const [cropModalTarget, setCropModalTarget] = useState<{
    kind: PortalPhotoKind;
    image: ImageSlot;
  } | null>(null);
  const [rawText, setRawText] = useState(() => initialDraft?.rawText ?? '');
  const [members, setMembers] = useState<FamilyMemberDraft[]>(
    () => initialDraft?.members ?? []
  );
  const [activeMemberId, setActiveMemberId] = useState<string | null>(
    () => initialDraft?.activeMemberId ?? null
  );
  const [householdCode, setHouseholdCode] = useState(
    () => initialDraft?.householdCode ?? ''
  );
  const [familyGroupId, setFamilyGroupId] = useState<string>(
    () => initialDraft?.familyGroupId || createFamilyGroupId()
  );
  const [isExtracting, setIsExtracting] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const deckRef = useRef<HTMLDivElement>(null);
  const imagesTouchedRef = useRef(false);
  const portalPhotosTouchedRef = useRef(false);
  const draftImagesHydratedRef = useRef(false);
  const portalPhotosHydratedRef = useRef(false);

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

  useEffect(() => {
    saveActiveDraftSync({
      members,
      activeMemberId,
      householdCode,
      familyGroupId,
      rawText,
      docTypeHint,
    });
  }, [
    members,
    activeMemberId,
    householdCode,
    familyGroupId,
    rawText,
    docTypeHint,
  ]);

  useEffect(() => {
    let cancelled = false;
    loadDraftImages().then((savedImages) => {
      if (cancelled) return;
      draftImagesHydratedRef.current = true;
      if (!imagesTouchedRef.current && savedImages.length > 0) {
        setImages(savedImages);
      }
    });
    loadPortalPhotos().then((savedPortal) => {
      if (cancelled) return;
      portalPhotosHydratedRef.current = true;
      if (!portalPhotosTouchedRef.current) {
        if (savedPortal.passport) setPassportPhoto(savedPortal.passport);
        if (savedPortal.home) setHomePhoto(savedPortal.home);
        if (savedPortal.signature) setSignaturePhoto(savedPortal.signature);
      }
    });
    loadAllSavedFamilyPhotos().then((familyMap) => {
      if (cancelled) return;
      setSavedFamilyPhotos(familyMap);
    });
    loadAllSavedRecordSnippets().then((snippetMap) => {
      if (cancelled) return;
      setSavedRecordSnippets(snippetMap);
      if (Object.keys(snippetMap).length > 0) {
        setMembers((prev) => {
          let changed = false;
          const next = prev.map((m) => {
            if (
              m.savedRecordId &&
              !m.fieldSnippets?.idNumber &&
              snippetMap[m.savedRecordId]?.idNumber
            ) {
              changed = true;
              return {
                ...m,
                fieldSnippets: {
                  ...m.fieldSnippets,
                  idNumber: snippetMap[m.savedRecordId].idNumber,
                },
              };
            }
            return m;
          });
          return changed ? next : prev;
        });
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!draftImagesHydratedRef.current) return;
    saveDraftImages(images);
  }, [images]);

  useEffect(() => {
    if (!portalPhotosHydratedRef.current) return;
    savePortalPhotos({
      passport: passportPhoto,
      home: homePhoto,
      signature: signaturePhoto,
    });
  }, [passportPhoto, homePhoto, signaturePhoto]);

  const t = getText(lang);

  const handleNewFamily = () => {
    if (isExtracting) return;
    imagesTouchedRef.current = true;
    portalPhotosTouchedRef.current = true;
    setImages([]);
    setPassportPhoto(null);
    setHomePhoto(null);
    setSignaturePhoto(null);
    setCropModalTarget(null);
    setRawText('');
    setMembers([]);
    setActiveMemberId(null);
    setHouseholdCode('');
    setFamilyGroupId(createFamilyGroupId());
    setError(null);
    setActiveView('scan');
  };

  const handleRotateImage = async (id: string) => {
    if (isExtracting) return;
    const target = images.find((item) => item.id === id);
    if (!target) return;
    imagesTouchedRef.current = true;
    const rotated = await rotateImageDataUrl(target.data, 90);
    const highSrc = target.cropSourceData
      ? target.cropSourceData
      : target.pdfCacheId && target.pdfPageNumber
        ? await resolveHighResCropSource(target)
        : undefined;
    const rotatedCropSrc =
      highSrc && highSrc !== target.data
        ? await rotateImageDataUrl(highSrc, 90)
        : rotated;
    setImages((prev) =>
      prev.map((item) =>
        item.id === id
          ? {
              ...item,
              data: rotated.data,
              cropSourceData: rotatedCropSrc.data,
              mimeType: rotated.mimeType,
              scanStatus: 'pending',
              scanError: undefined,
            }
          : item
      )
    );
  };

  const handleToggleSkipOcr = (id: string) => {
    if (isExtracting) return;
    imagesTouchedRef.current = true;
    setImages((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, skipOcr: !item.skipOcr } : item
      )
    );
  };

  const handleOpenCropFromTray = async (
    kind: PortalPhotoKind,
    imageId: string
  ) => {
    const target = images.find((item) => item.id === imageId);
    if (!target) return;
    if (target.scanStatus === 'pending' && !target.skipOcr) {
      imagesTouchedRef.current = true;
      setImages((prev) =>
        prev.map((item) =>
          item.id === imageId ? { ...item, skipOcr: true } : item
        )
      );
    }

    let resolvedCropSrc = target.cropSourceData;
    if (!resolvedCropSrc && target.pdfCacheId && target.pdfPageNumber) {
      resolvedCropSrc = await resolveHighResCropSource(target);
      if (resolvedCropSrc && resolvedCropSrc !== target.data) {
        imagesTouchedRef.current = true;
        setImages((prev) =>
          prev.map((item) =>
            item.id === imageId
              ? { ...item, cropSourceData: resolvedCropSrc }
              : item
          )
        );
      }
    }

    setCropModalTarget({
      kind,
      image: resolvedCropSrc
        ? { ...target, cropSourceData: resolvedCropSrc }
        : target,
    });
  };

  const handleUploadDirectPortalFile = async (
    kind: PortalPhotoKind,
    file: File
  ) => {
    try {
      const loaded = await readImageWithCropSource(file);
      setCropModalTarget({
        kind,
        image: {
          id: `direct-${Date.now()}`,
          data: loaded.data,
          cropSourceData: loaded.cropSourceData,
          mimeType: loaded.mimeType,
          label: file.name,
        },
      });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load selected image.'
      );
    }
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

  const callExtractStreamApi = async (
    targetImages: ImageSlot[],
    textPayload: string,
    handlers: {
      onRotations?: (rotations: number[]) => void;
      onMember?: (member: ExtractedPerson) => void;
    },
    attempt = 0
  ): Promise<{ members: ExtractedPerson[]; imageRotations: number[] }> => {
    const res = await fetch('/api/extract/stream', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        images: targetImages.map((img) => ({
          data: img.data,
          mimeType: img.mimeType,
        })),
        rawText: textPayload,
        docTypeHint,
      }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      const htmlText = await res.text();
      if (attempt === 0) {
        const ready = await waitForApiReady(20000);
        if (ready) {
          return callExtractStreamApi(targetImages, textPayload, handlers, 1);
        }
      }
      const titleMatch = htmlText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const pageTitle = titleMatch
        ? titleMatch[1].replace(/\s+/g, ' ').trim().slice(0, 80)
        : '';
      throw new Error(
        `Preview server is still starting or returned an HTML page${
          pageTitle ? ` ("${pageTitle}")` : ''
        } (HTTP ${res.status}). Please wait a few seconds and tap Retry Unfinished.`
      );
    }

    if (!res.ok) {
      const errBody = await res.text();
      let msg = `Extraction failed (HTTP ${res.status}).`;
      try {
        const parsed = JSON.parse(errBody) as { error?: string };
        if (parsed?.error) msg = parsed.error;
      } catch {
        // Keep HTTP error fallback
      }
      const err = new Error(msg) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }

    if (!res.body) {
      const text = await res.text();
      const parsed = JSON.parse(text) as {
        members?: ExtractedPerson[];
        imageRotations?: number[];
      };
      const membersList = Array.isArray(parsed?.members) ? parsed.members : [];
      const rotations = Array.isArray(parsed?.imageRotations)
        ? parsed.imageRotations
        : [];
      if (rotations.length > 0) handlers.onRotations?.(rotations);
      for (const m of membersList) handlers.onMember?.(m);
      return { members: membersList, imageRotations: rotations };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let lineBuffer = '';
    const collectedMembers: ExtractedPerson[] = [];
    let collectedRotations: number[] = [];

    const processLine = (line: string) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      const evt = JSON.parse(trimmed) as {
        type?: string;
        imageRotations?: number[];
        member?: ExtractedPerson;
        error?: string;
        status?: number;
        partialCount?: number;
      };
      if (evt.type === 'rotations' && Array.isArray(evt.imageRotations)) {
        collectedRotations = evt.imageRotations;
        handlers.onRotations?.(evt.imageRotations);
      } else if (evt.type === 'member' && evt.member) {
        collectedMembers.push(evt.member);
        handlers.onMember?.(evt.member);
      } else if (evt.type === 'done' && Array.isArray(evt.imageRotations)) {
        if (collectedRotations.length === 0) {
          collectedRotations = evt.imageRotations;
        }
      } else if (evt.type === 'error') {
        const streamErr = new Error(
          evt.error || 'Extraction stream interrupted.'
        ) as Error & { status?: number; partialCount?: number };
        streamErr.status = evt.status;
        streamErr.partialCount = evt.partialCount ?? collectedMembers.length;
        throw streamErr;
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      lineBuffer += decoder.decode(value, { stream: true });
      const lines = lineBuffer.split('\n');
      lineBuffer = lines.pop() ?? '';
      for (const line of lines) {
        processLine(line);
      }
    }
    if (lineBuffer.trim()) {
      processLine(lineBuffer);
    }

    return {
      members: collectedMembers,
      imageRotations: collectedRotations,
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

  const handleExtract = async (
    mode: 'replace' | 'append' | 'retry',
    source: 'photos' | 'text' = 'photos'
  ) => {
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

    const isAppend =
      (mode === 'append' || mode === 'retry') && members.length > 0;
    let currentKnownCount = isAppend ? members.length : 0;
    let addedInThisRun = 0;
    let firstSelectedId: string | null = isAppend ? activeMemberId : null;

    if (!isAppend) {
      setMembers([]);
      setActiveMemberId(null);
      setFamilyGroupId(createFamilyGroupId());
    }

    const appendStreamedPerson = (
      person: ExtractedPerson,
      batchSourceDataUrls?: string[]
    ) => {
      const rawIdx =
        typeof person.sourceImageIndex === 'number' &&
        person.sourceImageIndex >= 0 &&
        batchSourceDataUrls &&
        person.sourceImageIndex < batchSourceDataUrls.length
          ? person.sourceImageIndex
          : 0;
      const snippetSourceDataUrl = batchSourceDataUrls?.[rawIdx];

      const normalizedPerson: ExtractedPerson = {
        ...person,
        sourceImageIndex: 0,
      };

      if (isBackSideOnly(normalizedPerson) && currentKnownCount > 0) {
        addedInThisRun++;
        setMembers((prev) => {
          if (prev.length === 0) return prev;
          let targetIdx = -1;
          for (let k = prev.length - 1; k >= 0; k--) {
            if (!prev[k].pinNumber.trim()) {
              targetIdx = k;
              break;
            }
          }
          if (targetIdx === -1) targetIdx = prev.length - 1;
          return prev.map((m, idx) =>
            idx === targetIdx
              ? {
                  ...m,
                  pinNumber: m.pinNumber || normalizedPerson.pinNumber,
                }
              : m
          );
        });
        return;
      }

      const prevCount = currentKnownCount;
      const draft = toDraft(normalizedPerson, currentKnownCount);
      currentKnownCount++;
      addedInThisRun++;

      setMembers((prev) => [...prev, draft]);

      if (!firstSelectedId) {
        firstSelectedId = draft.localId;
        setActiveMemberId((prevId) => prevId ?? draft.localId);
      }

      if (
        prevCount === 0 &&
        typeof window !== 'undefined' &&
        window.innerWidth < 1024
      ) {
        setTimeout(scrollToDeck, 120);
      }

      if (snippetSourceDataUrl && normalizedPerson.fieldBoxes?.idNumber) {
        extractFieldSnippetsForMembers(
          [normalizedPerson],
          [snippetSourceDataUrl]
        )
          .then((snippetsList) => {
            const snips = snippetsList[0];
            if (!snips || Object.keys(snips).length === 0) return;
            setMembers((prev) =>
              prev.map((m) =>
                m.localId === draft.localId ? { ...m, fieldSnippets: snips } : m
              )
            );
          })
          .catch(() => {
            // Snippet crop is an optional visual aid
          });
      }
    };

    try {
      // Text-only paste mode: single fast streaming call (never mixes stale tray photos)
      if (source === 'text') {
        setScanProgress({
          currentPhoto: 1,
          totalPhotos: 1,
          stage: 'scanning',
          detectedCount: currentKnownCount,
        });
        let textCount = 0;
        await callExtractStreamApi([], rawText, {
          onMember: (p) => {
            textCount++;
            appendStreamedPerson(p);
          },
        });
        if (textCount === 0) {
          throw new Error(
            lang === 'bn'
              ? 'কোনো এনআইডি বা জন্ম নিবন্ধন সনদ শনাক্ত করা যায়নি।'
              : 'No readable NID or Birth Certificate fields found.'
          );
        }
        return;
      }

      // Photo mode: determine which images to scan (skip photo-only pages marked skipOcr)
      const workingImages: ImageSlot[] = images.map((img) =>
        mode === 'replace' && !img.skipOcr
          ? { ...img, scanStatus: 'pending', scanError: undefined }
          : { ...img }
      );
      setImages([...workingImages]);

      let indicesToScan: number[];
      if (mode === 'retry') {
        indicesToScan = workingImages
          .map((img, idx) => (!img.skipOcr && img.scanStatus !== 'done' ? idx : -1))
          .filter((idx) => idx >= 0);
      } else if (mode === 'append') {
        const pendingIndices = workingImages
          .map((img, idx) => (!img.skipOcr && img.scanStatus !== 'done' ? idx : -1))
          .filter((idx) => idx >= 0);
        indicesToScan =
          pendingIndices.length > 0
            ? pendingIndices
            : workingImages
                .map((img, idx) => (!img.skipOcr ? idx : -1))
                .filter((idx) => idx >= 0);
      } else {
        indicesToScan = workingImages
          .map((img, idx) => (!img.skipOcr ? idx : -1))
          .filter((idx) => idx >= 0);
      }

      if (indicesToScan.length === 0) {
        return;
      }

      const totalToScan = indicesToScan.length;
      const photoErrors: string[] = [];
      let completedInRun = 0;
      let nextQueuePos = 0;
      let stopQueue = false;

      const syncScanProgress = (
        stage: 'scanning' | 'rotating' = 'scanning'
      ) => {
        setScanProgress({
          currentPhoto: Math.min(totalToScan, completedInRun + 1),
          totalPhotos: totalToScan,
          stage,
          detectedCount: currentKnownCount,
          photoStatuses: workingImages.map(
            (img) => img.scanStatus ?? 'pending'
          ),
        });
      };

      const scanBatchAt = async (batchIndices: number[]) => {
        for (const photoIdx of batchIndices) {
          workingImages[photoIdx] = {
            ...workingImages[photoIdx],
            scanStatus: 'scanning',
            scanError: undefined,
          };
        }
        setImages([...workingImages]);
        syncScanProgress('scanning');

        const batchPhotos = batchIndices.map((idx) => workingImages[idx]);
        const batchUrls = batchPhotos.map((p) => p.data);
        const uprightPhotos: Array<ImageSlot | null> = batchPhotos.map(
          () => null
        );
        const rotationPromises: Array<Promise<void> | undefined> =
          batchPhotos.map(() => undefined);
        let pass1Readable = false;
        let pass1Count = 0;

        const applyRotationsForBatch = (rotations: number[]) => {
          rotations.forEach((rawDeg, localIdx) => {
            if (localIdx >= batchIndices.length || rotationPromises[localIdx]) {
              return;
            }
            const deg = resolveSingleRotation([rawDeg], []);
            if (deg !== 0) {
              const targetPhotoIdx = batchIndices[localIdx];
              const orig = batchPhotos[localIdx];
              const p = rotateImageDataUrl(orig.data, deg)
                .then((rotated) => {
                  uprightPhotos[localIdx] = {
                    ...orig,
                    data: rotated.data,
                    mimeType: rotated.mimeType,
                  };
                  workingImages[targetPhotoIdx] = {
                    ...workingImages[targetPhotoIdx],
                    data: rotated.data,
                    mimeType: rotated.mimeType,
                  };
                  setImages([...workingImages]);
                })
                .catch(() => {
                  // Keep original orientation if canvas rotate fails
                });
              rotationPromises[localIdx] = p;
            }
          });
        };

        try {
          const pass1 = await callExtractStreamApi(batchPhotos, '', {
            onRotations: (rotations) => {
              applyRotationsForBatch(rotations);
            },
            onMember: (member) => {
              pass1Count++;
              if (
                Boolean(member.idNumber?.trim()) ||
                Boolean(member.nameEn?.trim()) ||
                Boolean(member.nameBn?.trim())
              ) {
                pass1Readable = true;
              }
              appendStreamedPerson(member, batchUrls);
              syncScanProgress('scanning');
            },
          });

          if (rotationPromises.some(Boolean)) {
            await Promise.all(rotationPromises);
          } else if (batchPhotos.length === 1) {
            const fallbackDeg = resolveSingleRotation(
              pass1.imageRotations,
              pass1.members
            );
            if (fallbackDeg !== 0) {
              applyRotationsForBatch([fallbackDeg]);
              await Promise.all(rotationPromises);
            }
          }

          // Only spend a second API call for a single rotated unreadable photo
          if (
            batchPhotos.length === 1 &&
            !pass1Readable &&
            pass1Count === 0 &&
            uprightPhotos[0] &&
            !stopQueue
          ) {
            syncScanProgress('rotating');
            const retryPhoto = uprightPhotos[0];
            await callExtractStreamApi([retryPhoto], '', {
              onMember: (member) => {
                appendStreamedPerson(member, [retryPhoto.data]);
                syncScanProgress('rotating');
              },
            });
          }

          for (const photoIdx of batchIndices) {
            workingImages[photoIdx] = {
              ...workingImages[photoIdx],
              scanStatus: 'done',
              scanError: undefined,
            };
          }
          completedInRun += batchIndices.length;
          setImages([...workingImages]);
          syncScanProgress('scanning');
        } catch (photoErr) {
          const msg =
            photoErr instanceof Error
              ? photoErr.message
              : 'Failed to read photo.';
          const status =
            typeof photoErr === 'object' &&
            photoErr !== null &&
            'status' in photoErr
              ? Number((photoErr as { status?: number }).status)
              : 0;

          for (const photoIdx of batchIndices) {
            workingImages[photoIdx] = {
              ...workingImages[photoIdx],
              scanStatus: 'error',
              scanError: msg,
            };
          }
          completedInRun += batchIndices.length;
          setImages([...workingImages]);
          syncScanProgress('scanning');
          photoErrors.push(
            `Photo #${batchIndices.map((i) => i + 1).join(',')}: ${msg}`
          );

          if (
            status === 429 ||
            msg.includes('HTML page') ||
            msg.includes('quota') ||
            msg.includes('429')
          ) {
            stopQueue = true;
          }
        }
      };

      // Pair 2 pages per streaming call when scanning 4+ pages to halve API calls & 429 throttling
      const batchSize =
        mode !== 'retry' && indicesToScan.length >= 4 ? 2 : 1;
      const batches: number[][] = [];
      for (let i = 0; i < indicesToScan.length; i += batchSize) {
        batches.push(indicesToScan.slice(i, i + batchSize));
      }

      const concurrency =
        batchSize === 2
          ? Math.min(2, batches.length)
          : Math.min(3, batches.length);
      const workers = Array.from({ length: concurrency }, async () => {
        while (!stopQueue) {
          const pos = nextQueuePos++;
          if (pos >= batches.length) break;
          await scanBatchAt(batches[pos]);
        }
      });

      await Promise.all(workers);

      if (currentKnownCount === 0 && addedInThisRun === 0) {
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

      if (mode === 'append' && photoErrors.length === 0) {
        setImages([]);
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
    existingId?: string,
    indexSeed = 0
  ): CensusRecord => ({
    documentType: draft.documentType,
    nameEn: draft.nameEn ?? '',
    nameBn: draft.nameBn ?? '',
    idNumber: draft.idNumber ?? '',
    pinNumber: draft.pinNumber ?? '',
    dateOfBirth: draft.dateOfBirth ?? '',
    fatherNameBn: draft.fatherNameBn ?? '',
    fatherNameEn: draft.fatherNameEn ?? '',
    motherNameBn: draft.motherNameBn ?? '',
    motherNameEn: draft.motherNameEn ?? '',
    spouseNameBn: draft.spouseNameBn ?? '',
    confidenceNote: draft.confidenceNote ?? '',
    id:
      existingId ??
      `${Date.now()}-${indexSeed}-${Math.random().toString(36).slice(2, 7)}`,
    savedAt: sharedSavedAt ?? new Date().toISOString(),
    householdCode: householdCode.trim(),
    familyGroupId: sharedGroupId ?? familyGroupId,
    relationship: draft.relationship || 'Other',
    mobile: (draft.mobile ?? '').trim(),
    notes: (draft.notes ?? '').trim(),
  });

  const persistPhotosForFamily = (
    groupKey: string,
    aliasKeysToRemove: string[] = []
  ) => {
    const entry: PersistedPortalPhotos = {
      passport: passportPhoto,
      home: homePhoto,
      signature: signaturePhoto,
    };
    const hasAny = Boolean(entry.passport || entry.home || entry.signature);

    setSavedFamilyPhotos((prev) => {
      const next = { ...prev };
      for (const oldKey of aliasKeysToRemove) {
        if (oldKey && oldKey !== groupKey) {
          delete next[oldKey];
        }
      }
      if (hasAny) {
        next[groupKey] = entry;
      } else {
        delete next[groupKey];
      }
      return next;
    });

    void saveSavedFamilyPhotos(groupKey, entry, aliasKeysToRemove);
  };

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
    if (replaceExistingId && existing?.householdCode && !rec.householdCode) {
      rec.householdCode = existing.householdCode;
    }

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

    if (draft.fieldSnippets?.idNumber) {
      const snippetEntry: SavedRecordSnippets = {
        idNumber: draft.fieldSnippets.idNumber,
      };
      setSavedRecordSnippets((prev) => ({
        ...prev,
        [rec.id]: snippetEntry,
      }));
      void saveSavedRecordSnippetsBatch([
        { recordId: rec.id, snippets: snippetEntry },
      ]);
    }

    const groupKey = getHouseholdGroupKey(rec);
    const oldKeys: string[] = [];
    if (existing) oldKeys.push(getHouseholdGroupKey(existing));
    if (rec.familyGroupId) oldKeys.push(`fg:${rec.familyGroupId}`);
    if (passportPhoto || homePhoto || signaturePhoto || existing) {
      persistPhotosForFamily(groupKey, oldKeys);
    }
  };

  const handleSaveWholeFamily = () => {
    if (members.length === 0) return;
    const sharedSavedAt = new Date().toISOString();
    const sharedGroupId = familyGroupId || createFamilyGroupId();
    const existingIds = new Set(records.map((r) => r.id));

    const updatedByExistingId = new Map<string, CensusRecord>();
    const newRecords: CensusRecord[] = [];
    const linkedIdByLocalId = new Map<string, string>();

    for (let idx = 0; idx < members.length; idx++) {
      const m = members[idx];
      const hasExisting = Boolean(
        m.savedRecordId && existingIds.has(m.savedRecordId)
      );
      const rec = draftToCensusRecord(
        m,
        sharedSavedAt,
        sharedGroupId,
        hasExisting ? m.savedRecordId : undefined,
        idx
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

    const snippetBatch: Array<{
      recordId: string;
      snippets: SavedRecordSnippets;
    }> = [];
    for (const m of members) {
      const recId = linkedIdByLocalId.get(m.localId);
      if (recId && m.fieldSnippets?.idNumber) {
        snippetBatch.push({
          recordId: recId,
          snippets: { idNumber: m.fieldSnippets.idNumber },
        });
      }
    }
    if (snippetBatch.length > 0) {
      setSavedRecordSnippets((prev) => {
        const next = { ...prev };
        for (const item of snippetBatch) {
          next[item.recordId] = item.snippets;
        }
        return next;
      });
      void saveSavedRecordSnippetsBatch(snippetBatch);
    }

    const groupKey = getHouseholdGroupKey({
      householdCode: householdCode.trim(),
      familyGroupId: sharedGroupId,
      savedAt: sharedSavedAt,
    });
    const oldKeys = [`fg:${sharedGroupId}`];
    for (const prevRec of records) {
      if (
        prevRec.familyGroupId === sharedGroupId ||
        updatedByExistingId.has(prevRec.id)
      ) {
        oldKeys.push(getHouseholdGroupKey(prevRec));
      }
    }
    persistPhotosForFamily(groupKey, oldKeys);
  };

  const handleLoadRecord = (
    rec: CensusRecord,
    photos?: PersistedPortalPhotos
  ) => {
    const draft = censusRecordToDraft(rec, savedRecordSnippets[rec.id]);
    portalPhotosTouchedRef.current = true;
    setMembers([draft]);
    setActiveMemberId(draft.localId);
    setHouseholdCode(rec.householdCode || '');
    setFamilyGroupId(rec.familyGroupId || createFamilyGroupId());
    setPassportPhoto(photos?.passport ?? null);
    setHomePhoto(photos?.home ?? null);
    setSignaturePhoto(photos?.signature ?? null);
    setCropModalTarget(null);
    setError(null);
    setActiveView('scan');
  };

  const handleLoadFamily = (
    familyRecords: CensusRecord[],
    photos?: PersistedPortalPhotos
  ) => {
    if (familyRecords.length === 0) return;
    const drafts = familyRecords.map((rec) =>
      censusRecordToDraft(rec, savedRecordSnippets[rec.id])
    );
    portalPhotosTouchedRef.current = true;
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
    setPassportPhoto(photos?.passport ?? null);
    setHomePhoto(photos?.home ?? null);
    setSignaturePhoto(photos?.signature ?? null);
    setCropModalTarget(null);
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
    setSavedRecordSnippets((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    void deleteSavedRecordSnippets([id]);
  };

  const handleDeleteFamily = (ids: string[], photoKeys: string[]) => {
    const idSet = new Set(ids);
    setRecords((prev) => prev.filter((r) => !idSet.has(r.id)));
    setMembers((prev) =>
      prev.map((m) =>
        m.savedRecordId && idSet.has(m.savedRecordId)
          ? { ...m, savedRecordId: undefined }
          : m
      )
    );
    if (ids.length > 0) {
      setSavedRecordSnippets((prev) => {
        const next = { ...prev };
        for (const id of ids) {
          delete next[id];
        }
        return next;
      });
      void deleteSavedRecordSnippets(ids);
    }
    if (photoKeys.length > 0) {
      setSavedFamilyPhotos((prev) => {
        const next = { ...prev };
        for (const key of photoKeys) {
          delete next[key];
        }
        return next;
      });
      void deleteSavedFamilyPhotos(photoKeys);
    }
  };

  const handleClearAllRecords = () => {
    setRecords([]);
    setSavedFamilyPhotos({});
    setSavedRecordSnippets({});
    void clearAllSavedFamilyPhotos();
    void clearAllSavedRecordSnippets();
    setMembers((prev) =>
      prev.map((m) =>
        m.savedRecordId ? { ...m, savedRecordId: undefined } : m
      )
    );
  };

  const handleImportBackup = (
    importedRecords: CensusRecord[],
    importedPhotos: Record<string, PersistedPortalPhotos>,
    importedSnippets: Record<string, SavedRecordSnippets> = {}
  ): { addedRecords: number; restoredPhotos: number } => {
    const existingIds = new Set(records.map((r) => r.id));
    const snippetBatch: Array<{
      recordId: string;
      snippets: SavedRecordSnippets;
    }> = [];

    for (const [recId, snips] of Object.entries(importedSnippets)) {
      if (recId && typeof snips?.idNumber === 'string' && snips.idNumber.trim()) {
        snippetBatch.push({
          recordId: recId,
          snippets: { idNumber: snips.idNumber },
        });
      }
    }

    const sanitizedNew: CensusRecord[] = [];
    for (const rec of importedRecords) {
      if (rec.fieldSnippets?.idNumber) {
        snippetBatch.push({
          recordId: rec.id,
          snippets: { idNumber: rec.fieldSnippets.idNumber },
        });
      }
      if (!existingIds.has(rec.id)) {
        const { fieldSnippets: _drop, ...lean } = rec;
        sanitizedNew.push(lean);
      }
    }

    if (sanitizedNew.length > 0) {
      setRecords((prev) => [...sanitizedNew, ...prev]);
    }

    if (snippetBatch.length > 0) {
      setSavedRecordSnippets((prev) => {
        const next = { ...prev };
        for (const item of snippetBatch) {
          next[item.recordId] = item.snippets;
        }
        return next;
      });
      void saveSavedRecordSnippetsBatch(snippetBatch);
    }

    const photoEntries = Object.entries(importedPhotos).filter(([, val]) =>
      Boolean(val && (val.passport || val.home || val.signature))
    );
    if (photoEntries.length > 0) {
      setSavedFamilyPhotos((prev) => {
        const next = { ...prev };
        for (const [key, val] of photoEntries) {
          next[key] = val;
        }
        return next;
      });
      for (const [key, val] of photoEntries) {
        void saveSavedFamilyPhotos(key, val);
      }
    }

    return {
      addedRecords: sanitizedNew.length,
      restoredPhotos: photoEntries.length,
    };
  };

  return (
    <div className="min-h-screen bg-[#f9f8f4] text-[#1a1b1a] flex flex-col pb-[calc(4.5rem+env(safe-area-inset-bottom))] md:pb-0">
      {/* Broadside Editorial Masthead */}
      <header className="bg-[#f9f8f4] border-b-2 border-[#1a1b1a] sticky top-0 z-30">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-9 py-3 sm:py-3.5 flex items-center justify-between gap-4 md:gap-8">
          <div className="flex items-baseline gap-4 shrink-0 min-w-0">
            <a
              href="#top"
              onClick={(e) => {
                e.preventDefault();
                setActiveView('scan');
              }}
              className="font-display text-xl sm:text-[1.5rem] font-semibold tracking-[-0.02em] text-[#1a1b1a] whitespace-nowrap shrink-0 leading-none"
            >
              {t.brand}
            </a>
            <span className="hidden lg:inline font-mono text-[0.65rem] uppercase tracking-[0.12em] text-[#5e635e] whitespace-nowrap">
              {lang === 'bn' ? 'শুমারি সহায়ক ২০২৬' : 'Census Helper 2026'}
            </span>
          </div>

          <nav
            aria-label="Primary"
            className="hidden md:flex items-center gap-6 text-[0.85rem] font-medium text-[#5e635e]"
          >
            <button
              type="button"
              onClick={() => setActiveView('scan')}
              className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'scan'
                  ? 'text-[#1a1b1a] font-semibold'
                  : 'hover:text-[#1a1b1a]'
              }`}
            >
              {t.navScan}
              {activeView === 'scan' && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 right-0 -bottom-[15px] h-[2px] bg-[#1a1b1a]"
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveView('list')}
              className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer tabular-nums ${
                activeView === 'list'
                  ? 'text-[#1a1b1a] font-semibold'
                  : 'hover:text-[#1a1b1a]'
              }`}
            >
              {t.navList} ({records.length})
              {activeView === 'list' && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 right-0 -bottom-[15px] h-[2px] bg-[#1a1b1a]"
                />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveView('guide')}
              className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                activeView === 'guide'
                  ? 'text-[#1a1b1a] font-semibold'
                  : 'hover:text-[#1a1b1a]'
              }`}
            >
              {t.navGuide}
              {activeView === 'guide' && (
                <span
                  aria-hidden="true"
                  className="absolute left-0 right-0 -bottom-[15px] h-[2px] bg-[#1a1b1a]"
                />
              )}
            </button>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleNewFamily}
              disabled={isExtracting}
              className="min-h-[38px] px-3.5 sm:px-[18px] py-2 bg-[#1a1b1a] text-[#f9f8f4] border border-[#1a1b1a] hover:bg-[#1e5a3c] hover:border-[#1e5a3c] disabled:opacity-50 disabled:cursor-not-allowed rounded-[4px] font-mono text-[0.7rem] sm:text-[0.72rem] uppercase tracking-[0.08em] font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.newScan}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main
        id="top"
        className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-9 py-5 sm:py-6 flex flex-col gap-5"
      >
        {/* Editorial Headline Banner */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between border-b border-[#d5d7d3] pb-[18px] gap-4 sm:gap-6">
          <div className="max-w-[820px]">
            <h1 className="font-display text-[1.75rem] sm:text-[2.15rem] font-normal leading-[1.08] tracking-[-0.03em] text-[#1a1b1a] text-balance">
              {t.heroTitle}
            </h1>
            <p className="text-[0.88rem] text-[#5e635e] mt-2 leading-[1.5]">
              {t.heroDesc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-end shrink-0">
            <PWAInstallButton lang={lang} />

            <div
              role="group"
              aria-label="Interface language"
              className="inline-flex border border-[#1a1b1a] rounded-[3px] bg-[#f9f8f4] overflow-hidden shrink-0"
            >
              <button
                type="button"
                onClick={() => setLang('en')}
                className={`min-h-[34px] px-3.5 py-1.5 font-mono text-[0.72rem] transition-colors whitespace-nowrap cursor-pointer ${
                  lang === 'en'
                    ? 'bg-[#1a1b1a] text-[#f9f8f4]'
                    : 'bg-transparent text-[#1a1b1a] hover:bg-[#ebf3ee]'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLang('bn')}
                className={`min-h-[34px] px-3.5 py-1.5 font-mono text-[0.72rem] transition-colors whitespace-nowrap cursor-pointer ${
                  lang === 'bn'
                    ? 'bg-[#1a1b1a] text-[#f9f8f4]'
                    : 'bg-transparent text-[#1a1b1a] hover:bg-[#ebf3ee]'
                }`}
              >
                বাংলা
              </button>
            </div>
          </div>
        </div>

        {/* Active View */}
        {activeView === 'scan' && (
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-[minmax(440px,500px)_1fr] lg:grid-rows-[auto_1fr] gap-5 lg:gap-x-8 lg:gap-y-4 items-stretch">
            <div className="order-1 lg:order-none lg:col-start-1 lg:row-start-1">
              <CapturePanel
                lang={lang}
                docTypeHint={docTypeHint}
                onDocTypeHintChange={setDocTypeHint}
                images={images}
                rawText={rawText}
                onAddImages={(added) => {
                  if (isExtracting) return;
                  imagesTouchedRef.current = true;
                  setImages((prev) => [...prev, ...added].slice(0, MAX_TRAY_IMAGES));
                }}
                onRemoveImage={(id) => {
                  if (isExtracting) return;
                  imagesTouchedRef.current = true;
                  setImages((prev) => prev.filter((item) => item.id !== id));
                }}
                onRotateImage={handleRotateImage}
                onToggleSkipOcr={handleToggleSkipOcr}
                onCropImageAs={handleOpenCropFromTray}
                onRawTextChange={setRawText}
                onExtract={handleExtract}
                onClearTray={() => {
                  if (isExtracting) return;
                  imagesTouchedRef.current = true;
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

            <div
              ref={deckRef}
              className="order-2 lg:order-none lg:col-start-2 lg:row-start-1 lg:row-span-2 scroll-mt-20 flex flex-col min-h-0"
            >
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

            <div className="order-3 lg:order-none lg:col-start-1 lg:row-start-2">
              <PortalPhotosPanel
                lang={lang}
                trayImages={images}
                passportPhoto={passportPhoto}
                homePhoto={homePhoto}
                signaturePhoto={signaturePhoto}
                suggestedBaseName={buildPortalPhotoBaseName({
                  householdCode,
                  leadName:
                    members.find((m) => m.relationship === 'Head')?.nameEn ||
                    members[0]?.nameEn,
                })}
                onOpenCropFromTray={handleOpenCropFromTray}
                onUploadDirectFile={handleUploadDirectPortalFile}
                onClearPhoto={(kind) => {
                  portalPhotosTouchedRef.current = true;
                  if (kind === 'passport') setPassportPhoto(null);
                  else if (kind === 'home') setHomePhoto(null);
                  else setSignaturePhoto(null);
                }}
              />
            </div>
          </div>
        )}

        {activeView === 'list' && (
          <HouseholdList
            lang={lang}
            records={records}
            savedFamilyPhotos={savedFamilyPhotos}
            savedRecordSnippets={savedRecordSnippets}
            onLoadRecord={handleLoadRecord}
            onLoadFamily={handleLoadFamily}
            onDeleteRecord={handleDeleteRecord}
            onDeleteFamily={handleDeleteFamily}
            onClearAll={handleClearAllRecords}
            onImportBackup={handleImportBackup}
            onGoToScan={() => setActiveView('scan')}
          />
        )}

        {activeView === 'guide' && (
          <QuickGuide lang={lang} onStartScan={() => setActiveView('scan')} />
        )}
      </main>

      <Footer lang={lang} />

      {cropModalTarget && (
        <PhotoCropModal
          lang={lang}
          kind={cropModalTarget.kind}
          sourceImage={cropModalTarget.image}
          onClose={() => setCropModalTarget(null)}
          onComplete={(result) => {
            portalPhotosTouchedRef.current = true;
            if (result.kind === 'passport') {
              setPassportPhoto(result);
            } else if (result.kind === 'home') {
              setHomePhoto(result);
            } else {
              setSignaturePhoto(result);
            }
            setCropModalTarget(null);
          }}
        />
      )}

      <OfflineIndicator lang={lang} />

      {/* Mobile Bottom Tab Bar */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[#f9f8f4]/95 backdrop-blur-sm border-t-2 border-[#1a1b1a] pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-3">
          <button
            type="button"
            onClick={() => {
              setActiveView('scan');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            aria-current={activeView === 'scan' ? 'page' : undefined}
            className={`relative min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
              activeView === 'scan'
                ? 'text-[#1e5a3c] font-semibold'
                : 'text-[#5e635e] hover:text-[#1a1b1a]'
            }`}
          >
            {activeView === 'scan' && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-5 h-0.5 bg-[#1e5a3c]"
              />
            )}
            <ScanLine className="w-5 h-5" />
            <span className="truncate max-w-full">{t.navScan}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView('list');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            aria-current={activeView === 'list' ? 'page' : undefined}
            className={`relative min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
              activeView === 'list'
                ? 'text-[#1e5a3c] font-semibold'
                : 'text-[#5e635e] hover:text-[#1a1b1a]'
            }`}
          >
            {activeView === 'list' && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-5 h-0.5 bg-[#1e5a3c]"
              />
            )}
            <span className="relative inline-flex items-center justify-center">
              <ListChecks className="w-5 h-5" />
              {records.length > 0 && (
                <span className="absolute -top-1.5 -right-3 min-w-[16px] h-4 px-1 rounded-[2px] bg-[#1e5a3c] text-white text-[10px] font-mono font-bold leading-4 text-center tabular-nums">
                  {records.length > 99 ? '99+' : records.length}
                </span>
              )}
            </span>
            <span className="truncate max-w-full">{t.navList}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView('guide');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            aria-current={activeView === 'guide' ? 'page' : undefined}
            className={`relative min-h-[56px] px-2 py-1.5 flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors cursor-pointer ${
              activeView === 'guide'
                ? 'text-[#1e5a3c] font-semibold'
                : 'text-[#5e635e] hover:text-[#1a1b1a]'
            }`}
          >
            {activeView === 'guide' && (
              <span
                aria-hidden="true"
                className="absolute top-0 inset-x-5 h-0.5 bg-[#1e5a3c]"
              />
            )}
            <Lightbulb className="w-5 h-5" />
            <span className="truncate max-w-full">{t.navGuide}</span>
          </button>
        </div>
      </nav>
    </div>
  );
}
