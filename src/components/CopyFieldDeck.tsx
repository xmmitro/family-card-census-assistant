import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BookmarkPlus,
  Check,
  Copy,
  FileSpreadsheet,
  RotateCcw,
  ScanText,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  CensusRecord,
  DocumentType,
  FamilyMemberDraft,
  RelationshipType,
  SnippetKey,
  UiLanguage,
} from '../types';
import { getText } from '../i18n';
import {
  autoConvertLegacyNid,
  buildLegacyNidWithBirthYear,
  buildSummaryText,
  buildTsvRow,
  cleanIdDigits,
  copyToClipboard,
  findDuplicateSavedRecord,
  fixBanglaNameBisarga,
  formatDobVariants,
  toTitleCase,
  validateMemberFields,
} from '../utils/formatters';

interface CopyFieldDeckProps {
  lang: UiLanguage;
  members: FamilyMemberDraft[];
  savedRecords: CensusRecord[];
  activeMemberId: string | null;
  householdCode: string;
  onHouseholdCodeChange: (code: string) => void;
  onSelectMember: (localId: string) => void;
  onRemoveMember: (localId: string) => void;
  onUpdateMember: (updated: FamilyMemberDraft) => void;
  onSaveMember: (member: FamilyMemberDraft, replaceExistingId?: string) => void;
  onSaveWholeFamily: () => void;
  isExtracting: boolean;
}

type FieldKey =
  | 'nameEn'
  | 'nameBn'
  | 'idNumber'
  | 'dateOfBirth'
  | 'pinNumber'
  | 'fatherNameBn'
  | 'fatherNameEn'
  | 'motherNameBn'
  | 'motherNameEn'
  | 'spouseNameBn';

const ORDERED_FIELDS: Array<{
  key: FieldKey;
  mono?: boolean;
  multiline?: boolean;
}> = [
  { key: 'nameEn' },
  { key: 'nameBn' },
  { key: 'idNumber', mono: true },
  { key: 'dateOfBirth', mono: true },
  { key: 'pinNumber', mono: true },
  { key: 'fatherNameBn' },
  { key: 'fatherNameEn' },
  { key: 'motherNameBn' },
  { key: 'motherNameEn' },
  { key: 'spouseNameBn' },
];

const FIELD_META_MAP: Record<
  FieldKey,
  { key: FieldKey; mono?: boolean; multiline?: boolean }
> = ORDERED_FIELDS.reduce(
  (acc, item) => {
    acc[item.key] = item;
    return acc;
  },
  {} as Record<FieldKey, { key: FieldKey; mono?: boolean; multiline?: boolean }>
);

const DEFAULT_FIELD_ORDER: FieldKey[] = ORDERED_FIELDS.map((f) => f.key);

const DEFAULT_SEQUENCE_ENABLED: Record<FieldKey, boolean> = {
  nameEn: true,
  nameBn: true,
  idNumber: true,
  dateOfBirth: true,
  pinNumber: false,
  fatherNameBn: true,
  fatherNameEn: true,
  motherNameBn: true,
  motherNameEn: true,
  spouseNameBn: true,
};

type NameEnFormat = 'as_is' | 'upper' | 'title';
type DobFormat = 'slash' | 'dash' | 'iso';

interface CopyDeckPrefs {
  fieldOrder: FieldKey[];
  enabledSequenceKeys: Record<FieldKey, boolean>;
  nameEnFormat: NameEnFormat;
  dobFormat: DobFormat;
}

const COPY_PREFS_STORAGE_KEY = 'familycard_copy_prefs_v1';

const DEFAULT_COPY_PREFS: CopyDeckPrefs = {
  fieldOrder: DEFAULT_FIELD_ORDER,
  enabledSequenceKeys: DEFAULT_SEQUENCE_ENABLED,
  nameEnFormat: 'as_is',
  dobFormat: 'slash',
};

function loadCopyPrefs(): CopyDeckPrefs {
  try {
    const raw = localStorage.getItem(COPY_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_COPY_PREFS;
    const parsed = JSON.parse(raw) as Partial<CopyDeckPrefs>;
    const validKeys = new Set<FieldKey>(DEFAULT_FIELD_ORDER);
    const savedOrder = Array.isArray(parsed.fieldOrder)
      ? parsed.fieldOrder.filter((k): k is FieldKey =>
          validKeys.has(k as FieldKey)
        )
      : [];
    const mergedOrder = Array.from(
      new Set([...savedOrder, ...DEFAULT_FIELD_ORDER])
    );

    const enabledSequenceKeys = { ...DEFAULT_SEQUENCE_ENABLED };
    if (
      parsed.enabledSequenceKeys &&
      typeof parsed.enabledSequenceKeys === 'object'
    ) {
      for (const k of DEFAULT_FIELD_ORDER) {
        if (typeof parsed.enabledSequenceKeys[k] === 'boolean') {
          enabledSequenceKeys[k] = parsed.enabledSequenceKeys[k];
        }
      }
    }

    const nameEnFormat: NameEnFormat =
      parsed.nameEnFormat === 'upper' || parsed.nameEnFormat === 'title'
        ? parsed.nameEnFormat
        : 'as_is';
    const dobFormat: DobFormat =
      parsed.dobFormat === 'dash' || parsed.dobFormat === 'iso'
        ? parsed.dobFormat
        : 'slash';

    return {
      fieldOrder: mergedOrder,
      enabledSequenceKeys,
      nameEnFormat,
      dobFormat,
    };
  } catch {
    return DEFAULT_COPY_PREFS;
  }
}

function formatCopyValue(
  key: FieldKey,
  rawValue: string,
  prefs: CopyDeckPrefs
): string {
  if (!rawValue.trim()) return '';
  if (key === 'nameEn') {
    if (prefs.nameEnFormat === 'upper') return rawValue.toUpperCase();
    if (prefs.nameEnFormat === 'title') return toTitleCase(rawValue);
    return rawValue;
  }
  if (key === 'dateOfBirth') {
    const variants = formatDobVariants(rawValue);
    if (!variants) return rawValue;
    return variants[prefs.dobFormat];
  }
  return rawValue;
}

function getActiveFormatBadge(
  key: FieldKey,
  prefs: CopyDeckPrefs
): string | null {
  if (key === 'nameEn') {
    if (prefs.nameEnFormat === 'upper') return 'UPPERCASE';
    if (prefs.nameEnFormat === 'title') return 'Title Case';
    return null;
  }
  if (key === 'dateOfBirth') {
    if (prefs.dobFormat === 'dash') return 'DD-MM-YYYY';
    if (prefs.dobFormat === 'iso') return 'YYYY-MM-DD';
    return null;
  }
  return null;
}

function isBanglaNameField(key: FieldKey): boolean {
  return (
    key === 'nameBn' ||
    key === 'fatherNameBn' ||
    key === 'motherNameBn' ||
    key === 'spouseNameBn'
  );
}

function getSnippetKey(key: FieldKey): SnippetKey | null {
  return key === 'idNumber' ? 'idNumber' : null;
}

export const CopyFieldDeck: React.FC<CopyFieldDeckProps> = ({
  lang,
  members,
  savedRecords,
  activeMemberId,
  householdCode,
  onHouseholdCodeChange,
  onSelectMember,
  onRemoveMember,
  onUpdateMember,
  onSaveMember,
  onSaveWholeFamily,
  isExtracting,
}) => {
  const t = getText(lang);
  const [lastFlashKey, setLastFlashKey] = useState<string | null>(null);
  const [zoomedSnippet, setZoomedSnippet] = useState<{
    label: string;
    url: string;
  } | null>(null);
  const [batchFlash, setBatchFlash] = useState<
    'tsv' | 'summary' | 'saved_one' | 'updated_one' | 'saved_all' | 'updated_all' | null
  >(null);
  const [copyPrefs, setCopyPrefs] = useState<CopyDeckPrefs>(() =>
    loadCopyPrefs()
  );
  const [showDeckPrefs, setShowDeckPrefs] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(COPY_PREFS_STORAGE_KEY, JSON.stringify(copyPrefs));
    } catch {
      // Ignore storage quota errors
    }
  }, [copyPrefs]);

  const moveFieldInOrder = (key: FieldKey, direction: -1 | 1) => {
    setCopyPrefs((prev) => {
      const idx = prev.fieldOrder.indexOf(key);
      const nextIdx = idx + direction;
      if (idx < 0 || nextIdx < 0 || nextIdx >= prev.fieldOrder.length) {
        return prev;
      }
      const nextOrder = [...prev.fieldOrder];
      const [moved] = nextOrder.splice(idx, 1);
      nextOrder.splice(nextIdx, 0, moved);
      return { ...prev, fieldOrder: nextOrder };
    });
  };

  const toggleFieldInSequence = (key: FieldKey) => {
    setCopyPrefs((prev) => ({
      ...prev,
      enabledSequenceKeys: {
        ...prev.enabledSequenceKeys,
        [key]: !prev.enabledSequenceKeys[key],
      },
    }));
  };

  const activeIndex = members.findIndex((m) => m.localId === activeMemberId);
  const activeMember =
    activeIndex >= 0 ? members[activeIndex] : members[0] ?? null;

  const handleCopy = async (
    member: FamilyMemberDraft,
    key: string,
    value: string
  ) => {
    if (!value.trim()) return;
    const ok = await copyToClipboard(value);
    if (ok) {
      onUpdateMember({
        ...member,
        copiedKeys: { ...member.copiedKeys, [key]: true },
      });
      setLastFlashKey(`${member.localId}:${key}`);
      setTimeout(() => {
        setLastFlashKey((prev) =>
          prev === `${member.localId}:${key}` ? null : prev
        );
      }, 1000);
    }
  };

  if (isExtracting && members.length === 0) {
    return (
      <section className="flex-1 bg-white border border-[#d5d7d3] rounded-[6px] p-6 sm:p-8 flex flex-col gap-4 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
        <div className="flex items-center justify-between border-b border-[#d5d7d3] pb-3">
          <div className="h-6 w-48 bg-[#ebf3ee] rounded-[3px] animate-pulse" />
          <div className="h-5 w-24 bg-[#f9f8f4] rounded-[3px] animate-pulse" />
        </div>
        <div className="flex gap-2">
          <div className="h-10 w-28 bg-[#f9f8f4] border border-[#d5d7d3] rounded-[4px] animate-pulse" />
          <div className="h-10 w-28 bg-[#f9f8f4] border border-[#d5d7d3] rounded-[4px] animate-pulse" />
          <div className="h-10 w-28 bg-[#f9f8f4] border border-[#d5d7d3] rounded-[4px] animate-pulse" />
        </div>
        <div className="flex flex-col gap-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div
              key={idx}
              className="h-14 w-full rounded-[4px] bg-[#faf9f6] border border-[#d5d7d3]/60 animate-pulse"
            />
          ))}
        </div>
      </section>
    );
  }

  if (!activeMember) {
    return (
      <section className="flex-1 bg-white border border-[#d5d7d3] rounded-[6px] p-8 flex flex-col items-center justify-center text-center min-h-[360px] shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
        <div className="w-[58px] h-[58px] rounded-full border border-[#1e5a3c] bg-[#ebf3ee] text-[#1e5a3c] flex items-center justify-center mb-4">
          <ScanText className="w-6 h-6" strokeWidth={1.8} />
        </div>
        <h2 className="font-display text-[1.45rem] font-semibold text-[#1a1b1a] mb-1.5">
          {t.deckEmptyTitle}
        </h2>
        <p className="text-[0.85rem] text-[#5e635e] max-w-[440px] leading-[1.5]">
          {t.deckEmptyDesc}
        </p>
      </section>
    );
  }

  const customOrderedFields = copyPrefs.fieldOrder.map(
    (key) => FIELD_META_MAP[key]
  );

  const populatedFields = customOrderedFields.filter(
    (f) =>
      activeMember[f.key]?.trim() !== '' ||
      f.key === 'nameEn' ||
      f.key === 'nameBn' ||
      f.key === 'idNumber' ||
      f.key === 'dateOfBirth'
  );

  const nonEmptyCount = populatedFields.filter(
    (f) => activeMember[f.key]?.trim() !== ''
  ).length;
  const copiedCount = populatedFields.filter(
    (f) =>
      activeMember[f.key]?.trim() !== '' && activeMember.copiedKeys[f.key]
  ).length;

  // Next uncopied field for 1-tap Copy Next workflow respecting custom order & enabled toggles
  const nextFieldKey = copyPrefs.fieldOrder.find(
    (k) =>
      copyPrefs.enabledSequenceKeys[k] &&
      (activeMember[k] ?? '').trim() !== '' &&
      !activeMember.copiedKeys[k]
  );
  const nextFieldValue = nextFieldKey
    ? formatCopyValue(nextFieldKey, activeMember[nextFieldKey] ?? '', copyPrefs)
    : '';
  const nextFormatBadge = nextFieldKey
    ? getActiveFormatBadge(nextFieldKey, copyPrefs)
    : null;

  const nextMember =
    members.length > 1
      ? members[(Math.max(0, activeIndex) + 1) % members.length]
      : null;

  const dobVariants = formatDobVariants(activeMember.dateOfBirth);
  const legacyNid17 =
    activeMember.documentType !== 'BIRTH_CERTIFICATE'
      ? buildLegacyNidWithBirthYear(
          activeMember.idNumber,
          activeMember.dateOfBirth
        )
      : null;
  const activeWarnings = validateMemberFields(activeMember, lang);
  const activeDuplicateSaved = findDuplicateSavedRecord(
    activeMember,
    savedRecords
  );
  const activeIdDigits = cleanIdDigits(activeMember.idNumber);
  const activeDuplicateInBatch =
    activeIdDigits.length >= 6
      ? members.find(
          (m) =>
            m.localId !== activeMember.localId &&
            cleanIdDigits(m.idNumber) === activeIdDigits
        ) ?? null
      : null;
  const allMembersLinked =
    members.length > 0 && members.every((m) => Boolean(m.savedRecordId));

  const handleBatchCopyTsv = async () => {
    const rows = members.map((m) =>
      buildTsvRow(m, {
        householdCode,
        relationship: m.relationship,
        mobile: m.mobile,
      })
    );
    const ok = await copyToClipboard(rows.join('\n'));
    if (ok) {
      setBatchFlash('tsv');
      setTimeout(() => setBatchFlash(null), 1500);
    }
  };

  const handleBatchCopySummary = async () => {
    const text = buildSummaryText(activeMember);
    const ok = await copyToClipboard(text);
    if (ok) {
      setBatchFlash('summary');
      setTimeout(() => setBatchFlash(null), 1500);
    }
  };

  return (
    <section className="flex-1 bg-white border border-[#d5d7d3] rounded-[6px] p-5 sm:p-6 flex flex-col gap-5 shadow-[0_2px_12px_rgba(0,0,0,0.03)]">
      {/* Shared Family Header & Household Holding Code */}
      <div className="flex flex-col gap-3 pb-4 border-b border-[#d5d7d3]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1a1b1a] leading-tight">
              {t.deckTitle}
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#5e635e] mt-1 tabular-nums">
              <span className="font-mono text-[0.7rem]">
                {members.length}{' '}
                {lang === 'bn' ? 'জন সদস্য' : members.length === 1 ? 'member' : 'members'}
              </span>
              <span aria-hidden="true">·</span>
              <select
                aria-label={
                  lang === 'bn' ? 'ডকুমেন্টের ধরন' : 'Document type'
                }
                value={activeMember.documentType}
                onChange={(e) =>
                  onUpdateMember({
                    ...activeMember,
                    documentType: e.target.value as DocumentType,
                  })
                }
                className="rounded-[3px] border border-[#1e5a3c]/40 bg-[#ebf3ee] px-2 py-0.5 font-mono text-[0.7rem] font-bold text-[#1e5a3c] focus:outline-none focus:ring-1 focus:ring-[#1e5a3c] cursor-pointer"
              >
                <option value="NID_SMART">{t.docBadges.NID_SMART}</option>
                <option value="NID_OLD">{t.docBadges.NID_OLD}</option>
                <option value="BIRTH_CERTIFICATE">
                  {t.docBadges.BIRTH_CERTIFICATE}
                </option>
                <option value="OTHER">{t.docBadges.OTHER}</option>
              </select>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-[0.7rem]">
                {copiedCount}/{nonEmptyCount} {t.fieldsCopiedOf}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowDeckPrefs((prev) => !prev)}
              aria-expanded={showDeckPrefs}
              className={`min-h-[36px] px-3 py-1.5 rounded-[4px] border font-mono text-[0.68rem] uppercase tracking-[0.04em] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                showDeckPrefs
                  ? 'border-[#1e5a3c] bg-[#ebf3ee] text-[#1e5a3c] font-bold'
                  : 'border-[#d5d7d3] bg-white hover:border-[#1a1b1a] text-[#5e635e] hover:text-[#1a1b1a]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'ক্রম ও ফরম্যাট' : 'Order & Formats'}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateMember({ ...activeMember, copiedKeys: {} })
              }
              className="min-h-[36px] px-3 py-1.5 rounded-[4px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] font-mono text-[0.68rem] uppercase tracking-[0.04em] text-[#5e635e] hover:text-[#1a1b1a] flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.resetMarks}</span>
            </button>
          </div>
        </div>

        {showDeckPrefs && (
          <div className="rounded-[4px] border border-[#d5d7d3] bg-[#faf9f6] p-3.5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-[0.7rem] uppercase tracking-[0.06em] font-bold text-[#1a1b1a]">
                {lang === 'bn'
                  ? 'পোর্টাল অনুযায়ী কপি ক্রম ও ডিফল্ট ফরম্যাট'
                  : 'Custom Copy Sequence & Default Formats'}
              </div>
              <button
                type="button"
                onClick={() => setCopyPrefs(DEFAULT_COPY_PREFS)}
                className="text-xs font-medium text-[#5e635e] hover:text-[#1a1b1a] underline decoration-[#1e5a3c] cursor-pointer"
              >
                {lang === 'bn' ? 'ডিফল্ট ফিরিয়ে আনুন' : 'Reset Default'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-mono uppercase tracking-[0.04em] text-[#5e635e] mb-1">
                  {lang === 'bn'
                    ? 'ইংরেজি নামের ডিফল্ট কপি'
                    : 'Default Name (EN) Copy'}
                </label>
                <select
                  value={copyPrefs.nameEnFormat}
                  onChange={(e) =>
                    setCopyPrefs((prev) => ({
                      ...prev,
                      nameEnFormat: e.target.value as NameEnFormat,
                    }))
                  }
                  className="w-full min-h-[38px] rounded-[4px] border border-[#d5d7d3] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1a1b1a] focus:outline-none focus:border-[#1e5a3c] focus:ring-1 focus:ring-[#1e5a3c]"
                >
                  <option value="as_is">
                    {lang === 'bn' ? 'কার্ডে যেমন আছে (As-is)' : 'As-is (Extracted)'}
                  </option>
                  <option value="upper">UPPERCASE</option>
                  <option value="title">Title Case</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono uppercase tracking-[0.04em] text-[#5e635e] mb-1">
                  {lang === 'bn'
                    ? 'জন্ম তারিখের ডিফল্ট কপি'
                    : 'Default Date of Birth Copy'}
                </label>
                <select
                  value={copyPrefs.dobFormat}
                  onChange={(e) =>
                    setCopyPrefs((prev) => ({
                      ...prev,
                      dobFormat: e.target.value as DobFormat,
                    }))
                  }
                  className="w-full min-h-[38px] rounded-[4px] border border-[#d5d7d3] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1a1b1a] focus:outline-none focus:border-[#1e5a3c] focus:ring-1 focus:ring-[#1e5a3c]"
                >
                  <option value="slash">DD/MM/YYYY</option>
                  <option value="dash">DD-MM-YYYY</option>
                  <option value="iso">YYYY-MM-DD</option>
                </select>
              </div>
            </div>

            <div>
              <p className="text-[11px] text-[#5e635e] mb-2">
                {lang === 'bn'
                  ? 'তীর চিহ্ন দিয়ে ঘরের ক্রম ঠিক করুন এবং "পরবর্তীটি কপি" বোতামে কোন কোন ঘর থাকবে তা টিক দিন।'
                  : 'Reorder fields to match your portal form and choose which fields appear in "Copy Next".'}
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                {copyPrefs.fieldOrder.map((key, idx) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-2 rounded-[4px] border border-[#d5d7d3] bg-white px-2.5 py-1.5"
                  >
                    <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={copyPrefs.enabledSequenceKeys[key]}
                        onChange={() => toggleFieldInSequence(key)}
                        className="w-4 h-4 accent-[#1e5a3c] rounded-[2px] cursor-pointer shrink-0"
                      />
                      <span className="text-xs font-medium text-[#1a1b1a] truncate">
                        {t.fieldLabels[key]}
                      </span>
                    </label>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => moveFieldInOrder(key, -1)}
                        disabled={idx === 0}
                        aria-label={`Move ${t.fieldLabels[key]} up`}
                        className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] rounded-[3px] border border-[#d5d7d3] hover:border-[#1a1b1a] text-[#5e635e] hover:text-[#1a1b1a] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveFieldInOrder(key, 1)}
                        disabled={idx === copyPrefs.fieldOrder.length - 1}
                        aria-label={`Move ${t.fieldLabels[key]} down`}
                        className="min-h-[34px] min-w-[34px] sm:min-h-[28px] sm:min-w-[28px] rounded-[3px] border border-[#d5d7d3] hover:border-[#1a1b1a] text-[#5e635e] hover:text-[#1a1b1a] disabled:opacity-30 flex items-center justify-center cursor-pointer disabled:cursor-not-allowed"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Shared Household Code */}
        <div>
          <label
            htmlFor="shared-household-code"
            className="block font-mono text-[0.68rem] uppercase tracking-[0.06em] text-[#5e635e] mb-1"
          >
            {t.householdCode}
          </label>
          <input
            id="shared-household-code"
            type="text"
            value={householdCode}
            onChange={(e) => onHouseholdCodeChange(e.target.value)}
            placeholder="e.g. W4-H102"
            className="w-full min-h-[42px] rounded-[4px] border border-[#d5d7d3] bg-[#faf9f6] focus:bg-white focus:border-[#1e5a3c] px-3.5 py-2 text-sm text-[#1a1b1a] font-mono focus:outline-none focus:ring-1 focus:ring-[#1e5a3c]"
          />
        </div>
      </div>

      {/* Member Switcher Tabs */}
      {members.length > 0 && (
        <div
          role="tablist"
          aria-label="Family members"
          className="flex items-center gap-2 overflow-x-auto pb-1"
        >
          {members.map((m, idx) => {
            const isActive = m.localId === activeMember.localId;
            const mFields = ORDERED_FIELDS.filter(
              (f) => m[f.key]?.trim() !== ''
            );
            const mCopied = mFields.filter(
              (f) => m.copiedKeys[f.key]
            ).length;
            const mTotal = mFields.length;
            const shortName =
              (m.nameEn || m.nameBn || `${t.memberPrefix} ${idx + 1}`).split(
                ' '
              )[0];
            const allDone = mTotal > 0 && mCopied >= Math.min(4, mTotal);
            const mWarnings = validateMemberFields(m, lang);
            const mDupSaved = findDuplicateSavedRecord(m, savedRecords);
            const mDigits = cleanIdDigits(m.idNumber);
            const mDupBatch =
              mDigits.length >= 6 &&
              members.some(
                (other) =>
                  other.localId !== m.localId &&
                  cleanIdDigits(other.idNumber) === mDigits
              );
            const mHasWarning =
              Object.keys(mWarnings).length > 0 ||
              Boolean(mDupSaved) ||
              mDupBatch;

            return (
              <div
                key={m.localId}
                className={`inline-flex items-center rounded-[4px] border transition-colors shrink-0 ${
                  isActive
                    ? 'bg-[#1a1b1a] border-[#1a1b1a] text-[#f9f8f4]'
                    : 'bg-[#f9f8f4] border-[#d5d7d3] text-[#1a1b1a] hover:border-[#1a1b1a]'
                }`}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => onSelectMember(m.localId)}
                  className="min-h-[40px] px-3 py-1.5 text-xs sm:text-sm font-medium flex items-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <span className="tabular-nums">
                    {idx + 1}. {shortName}
                  </span>
                  {mHasWarning && (
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-amber-300' : 'text-amber-700'
                      }`}
                      aria-label="Needs review"
                    />
                  )}
                  <span
                    className={`text-[10px] font-mono tabular-nums ${
                      isActive
                        ? 'text-[#a3d9bc]'
                        : allDone
                          ? 'text-[#1e5a3c]'
                          : 'text-[#5e635e]'
                    }`}
                  >
                    {mCopied}/{mTotal}
                    {allDone ? ' ✓' : ''}
                  </span>
                </button>
                {members.length > 1 && (
                  <button
                    type="button"
                    onClick={() => onRemoveMember(m.localId)}
                    aria-label={`Remove member ${idx + 1}`}
                    className={`min-h-[40px] px-2 flex items-center justify-center rounded-r-[4px] transition-colors cursor-pointer ${
                      isActive
                        ? 'text-[#d5d7d3] hover:text-white'
                        : 'text-[#5e635e] hover:text-rose-700'
                    }`}
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* One-Tap Sequential Copy Next Bar */}
      <div className="rounded-[4px] border border-[#1e5a3c]/40 bg-[#ebf3ee] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0 flex items-center gap-3">
          {nextFieldKey &&
            (() => {
              const sk = getSnippetKey(nextFieldKey);
              const nextCrop = sk ? activeMember.fieldSnippets?.[sk] : undefined;
              if (!nextCrop) return null;
              return (
                <button
                  type="button"
                  onClick={() =>
                    setZoomedSnippet({
                      label: t.fieldLabels[nextFieldKey],
                      url: nextCrop,
                    })
                  }
                  className="shrink-0 rounded-[3px] border border-[#1e5a3c]/40 bg-white overflow-hidden cursor-pointer"
                >
                  <img
                    src={nextCrop}
                    alt={`${t.fieldLabels[nextFieldKey]} crop`}
                    className="h-10 w-auto max-w-[140px] object-contain"
                  />
                </button>
              );
            })()}
          <div className="min-w-0">
            {nextFieldKey ? (
              <>
                <div className="font-mono text-[0.68rem] uppercase tracking-[0.06em] font-bold text-[#1e5a3c]">
                  {t.copyNextBtn}: {t.fieldLabels[nextFieldKey]}
                  {nextFormatBadge ? ` · ${nextFormatBadge}` : ''}
                </div>
                <div className="text-sm font-semibold text-[#1a1b1a] truncate mt-0.5 font-mono">
                  {nextFieldValue}
                </div>
              </>
            ) : (
              <div className="text-sm font-medium text-[#1e5a3c]">
                {t.allCopiedHint} ✓
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {nextFieldKey ? (
            <button
              type="button"
              onClick={() =>
                handleCopy(activeMember, nextFieldKey, nextFieldValue)
              }
              className="min-h-[42px] px-4 py-2 rounded-[4px] bg-[#1e5a3c] hover:bg-[#174830] text-white font-mono text-[0.72rem] uppercase tracking-[0.08em] font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>{t.copyNextBtn}</span>
            </button>
          ) : nextMember ? (
            <button
              type="button"
              onClick={() => onSelectMember(nextMember.localId)}
              className="min-h-[42px] px-4 py-2 rounded-[4px] bg-[#1a1b1a] hover:bg-[#1e5a3c] text-[#f9f8f4] font-mono text-[0.72rem] uppercase tracking-[0.08em] font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer"
            >
              <span>{t.nextMemberBtn}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : null}
        </div>
      </div>

      {activeMember.confidenceNote && (
        <div className="rounded-[4px] border border-amber-300 bg-amber-50/70 px-3.5 py-2.5 text-xs sm:text-sm text-amber-950">
          {activeMember.confidenceNote}
        </div>
      )}

      {activeDuplicateSaved && (
        <div
          role="status"
          className="rounded-[4px] border border-amber-400 bg-amber-50/80 px-3.5 py-2.5 text-xs sm:text-sm text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
        >
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0 mt-0.5" />
            <span>
              {lang === 'bn'
                ? `এই আইডি নম্বরটি ইতোমধ্যে সংরক্ষিত আছে: ${activeDuplicateSaved.nameEn || activeDuplicateSaved.nameBn || 'সংরক্ষিত সদস্য'}${activeDuplicateSaved.householdCode ? ` (হোল্ডিং ${activeDuplicateSaved.householdCode})` : ''}।`
                : `Duplicate ID already in Saved List: ${activeDuplicateSaved.nameEn || activeDuplicateSaved.nameBn || 'Saved member'}${activeDuplicateSaved.householdCode ? ` (Holding ${activeDuplicateSaved.householdCode})` : ''}.`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              onSaveMember(activeMember, activeDuplicateSaved.id);
              setBatchFlash('updated_one');
              setTimeout(() => setBatchFlash(null), 1600);
            }}
            className="min-h-[34px] px-3 py-1.5 rounded-[3px] bg-amber-900 hover:bg-amber-950 text-white font-mono text-[0.68rem] uppercase font-bold whitespace-nowrap shrink-0 self-start sm:self-center cursor-pointer"
          >
            {lang === 'bn' ? 'আগেরটি হালনাগাদ করুন' : 'Update Existing'}
          </button>
        </div>
      )}

      {activeDuplicateInBatch && (
        <div
          role="status"
          className="rounded-[4px] border border-amber-400 bg-amber-50/80 px-3.5 py-2.5 text-xs sm:text-sm text-amber-950 flex items-center gap-2"
        >
          <AlertTriangle className="w-4 h-4 text-amber-800 shrink-0" />
          <span>
            {lang === 'bn'
              ? `সতর্কতা: চলতি পরিবারের অন্য এক সদস্যের সাথেও এই আইডি নম্বর (${activeDuplicateInBatch.nameEn || activeDuplicateInBatch.nameBn || 'অন্য ট্যাব'}) মিলে যাচ্ছে।`
              : `Duplicate ID in this batch: matches ${activeDuplicateInBatch.nameEn || activeDuplicateInBatch.nameBn || 'another member tab'}.`}
          </span>
        </div>
      )}

      {/* Active Member Field Rows */}
      <div className="flex flex-col divide-y divide-[#d5d7d3]/60">
        {populatedFields.map(({ key, mono, multiline }) => {
          const val = activeMember[key] ?? '';
          const primaryCopyVal = formatCopyValue(key, val, copyPrefs);
          const formatBadge = getActiveFormatBadge(key, copyPrefs);
          const isCopied = Boolean(activeMember.copiedKeys[key]);
          const isFlashing = lastFlashKey === `${activeMember.localId}:${key}`;
          const snippetKey = getSnippetKey(key);
          const snippetUrl = snippetKey
            ? activeMember.fieldSnippets?.[snippetKey]
            : undefined;
          const fieldWarning =
            key === 'idNumber'
              ? activeWarnings.idNumber
              : key === 'pinNumber'
                ? activeWarnings.pinNumber
                : key === 'dateOfBirth'
                  ? activeWarnings.dateOfBirth
                  : key === 'nameBn'
                    ? activeWarnings.nameBn
                    : key === 'fatherNameBn'
                      ? activeWarnings.fatherNameBn
                      : key === 'motherNameBn'
                        ? activeWarnings.motherNameBn
                        : key === 'spouseNameBn'
                          ? activeWarnings.spouseNameBn
                          : undefined;
          const fixedBanglaVal =
            isBanglaNameField(key) && val.trim()
              ? fixBanglaNameBisarga(val)
              : '';
          const canQuickFixBisarga =
            Boolean(fieldWarning) &&
            Boolean(fixedBanglaVal) &&
            fixedBanglaVal !== val.trim();

          return (
            <div
              key={key}
              className="py-3 first:pt-0 last:pb-0 flex flex-col gap-2"
            >
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor={`field-${activeMember.localId}-${key}`}
                  className="font-mono text-[0.68rem] uppercase tracking-[0.06em] font-bold text-[#5e635e]"
                >
                  {t.fieldLabels[key]}
                  {formatBadge && (
                    <span className="ml-1.5 text-[0.65rem] text-[#1e5a3c]">
                      · {formatBadge}
                    </span>
                  )}
                </label>
                {isCopied && (
                  <span className="font-mono text-[0.68rem] font-bold text-[#1e5a3c]">
                    {t.copiedLabel} ✓
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row sm:items-stretch gap-2">
                {snippetUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      setZoomedSnippet({
                        label: t.fieldLabels[key],
                        url: snippetUrl,
                      })
                    }
                    title={
                      lang === 'bn'
                        ? 'বড় করে দেখতে ট্যাপ করুন'
                        : 'Tap to enlarge'
                    }
                    className={`sm:w-44 md:w-52 shrink-0 min-h-[44px] rounded-[4px] border border-[#d5d7d3] bg-[#faf9f6] hover:border-[#1e5a3c] px-1.5 py-1 flex items-center justify-center overflow-hidden transition-colors cursor-pointer ${
                      multiline ? 'max-h-20' : 'max-h-14'
                    }`}
                  >
                    <img
                      src={snippetUrl}
                      alt={`${t.fieldLabels[key]} reference`}
                      className={`w-auto max-w-full object-contain ${
                        multiline ? 'max-h-16' : 'max-h-11'
                      }`}
                    />
                  </button>
                )}

                <div className="flex-1 min-w-0 flex items-stretch gap-2">
                  {multiline ? (
                    <textarea
                      id={`field-${activeMember.localId}-${key}`}
                      rows={2}
                      value={val}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        if (key === 'dateOfBirth') {
                          const converted = autoConvertLegacyNid({
                            documentType: activeMember.documentType,
                            idNumber: activeMember.idNumber,
                            dateOfBirth: nextVal,
                          });
                          onUpdateMember({
                            ...activeMember,
                            dateOfBirth: nextVal,
                            documentType: converted.documentType,
                            idNumber: converted.idNumber,
                          });
                          return;
                        }
                        onUpdateMember({
                          ...activeMember,
                          [key]: nextVal,
                        });
                      }}
                      className={`flex-1 min-w-0 rounded-[4px] border px-3 py-2 text-sm text-[#1a1b1a] focus:outline-none focus:ring-1 ${
                        fieldWarning
                          ? 'border-amber-500 bg-amber-50/40 focus:bg-white focus:ring-amber-600'
                          : 'border-[#d5d7d3] bg-[#faf9f6] focus:bg-white focus:border-[#1e5a3c] focus:ring-[#1e5a3c]'
                      }`}
                    />
                  ) : (
                    <input
                      id={`field-${activeMember.localId}-${key}`}
                      type="text"
                      value={val}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        if (key === 'dateOfBirth') {
                          const converted = autoConvertLegacyNid({
                            documentType: activeMember.documentType,
                            idNumber: activeMember.idNumber,
                            dateOfBirth: nextVal,
                          });
                          onUpdateMember({
                            ...activeMember,
                            dateOfBirth: nextVal,
                            documentType: converted.documentType,
                            idNumber: converted.idNumber,
                          });
                          return;
                        }
                        onUpdateMember({
                          ...activeMember,
                          [key]: nextVal,
                        });
                      }}
                      className={`flex-1 min-w-0 min-h-[44px] rounded-[4px] border px-3.5 py-2 text-[0.95rem] text-[#1a1b1a] focus:outline-none focus:ring-1 ${
                        fieldWarning
                          ? 'border-amber-500 bg-amber-50/40 focus:bg-white focus:ring-amber-600'
                          : 'border-[#d5d7d3] bg-[#faf9f6] focus:bg-white focus:border-[#1e5a3c] focus:ring-[#1e5a3c]'
                      } ${
                        mono ? 'font-mono tabular-nums tracking-tight' : ''
                      }`}
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => handleCopy(activeMember, key, primaryCopyVal)}
                    disabled={!val.trim()}
                    aria-label={`${isFlashing ? t.copiedLabel : t.copyBtn} ${t.fieldLabels[key]}`}
                    className={`min-h-[44px] min-w-[48px] sm:min-w-[88px] px-3 sm:px-3.5 rounded-[4px] font-mono text-[0.72rem] uppercase tracking-[0.06em] font-bold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isFlashing
                        ? 'bg-[#1e5a3c] text-white'
                        : isCopied
                          ? 'bg-[#ebf3ee] text-[#1e5a3c] border border-[#1e5a3c]/40 hover:bg-[#d9e9df]'
                          : 'bg-[#1a1b1a] hover:bg-[#1e5a3c] text-[#f9f8f4]'
                    }`}
                  >
                    {isFlashing || isCopied ? (
                      <Check className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <span className="hidden sm:inline">
                      {isFlashing ? t.copiedLabel : t.copyBtn}
                    </span>
                  </button>
                </div>
              </div>

              {fieldWarning && (
                <div className="text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                    <span>{fieldWarning}</span>
                  </p>
                  {canQuickFixBisarga && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMember({
                          ...activeMember,
                          [key]: fixedBanglaVal,
                        })
                      }
                      className="min-h-[32px] px-2.5 py-1 rounded-[3px] border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 font-semibold text-xs whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {lang === 'bn'
                        ? `ঃ ঠিক করুন → ${fixedBanglaVal}`
                        : `Fix ঃ → ${fixedBanglaVal}`}
                    </button>
                  )}
                </div>
              )}

              {/* Format Helpers */}
              {key === 'nameEn' && val.trim() && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        activeMember,
                        'nameEn_upper',
                        val.toUpperCase()
                      )
                    }
                    className="min-h-[30px] px-2.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] font-mono text-[0.68rem] text-[#1a1b1a] cursor-pointer"
                  >
                    {activeMember.copiedKeys['nameEn_upper'] ? '✓ ' : ''}
                    UPPERCASE
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        activeMember,
                        'nameEn_title',
                        toTitleCase(val)
                      )
                    }
                    className="min-h-[30px] px-2.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] font-mono text-[0.68rem] text-[#1a1b1a] cursor-pointer"
                  >
                    {activeMember.copiedKeys['nameEn_title'] ? '✓ ' : ''}
                    Title Case
                  </button>
                </div>
              )}

              {key === 'idNumber' && val.trim() && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        activeMember,
                        'idNumber_digits',
                        cleanIdDigits(val)
                      )
                    }
                    className="min-h-[30px] px-2.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] font-mono text-[0.68rem] text-[#1a1b1a] cursor-pointer"
                  >
                    {activeMember.copiedKeys['idNumber_digits'] ? '✓ ' : ''}
                    {cleanIdDigits(val)} ({cleanIdDigits(val).length} digits)
                  </button>
                  {legacyNid17 && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateMember({
                          ...activeMember,
                          documentType:
                            activeMember.documentType === 'NID_SMART' ||
                            activeMember.documentType === 'OTHER'
                              ? 'NID_OLD'
                              : activeMember.documentType,
                          idNumber: legacyNid17,
                        })
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-[3px] border border-amber-400 bg-amber-50 hover:bg-amber-100 font-mono text-[0.68rem] font-bold text-amber-950 cursor-pointer"
                    >
                      {lang === 'bn'
                        ? `+ জন্ম সাল যোগ করুন: ${legacyNid17} (১৭ ডিজিট)`
                        : `+ Birth Year: ${legacyNid17} (17 digits)`}
                    </button>
                  )}
                </div>
              )}

              {key === 'dateOfBirth' && dobVariants && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(
                        activeMember,
                        'dob_slash',
                        dobVariants.slash
                      )
                    }
                    className="min-h-[30px] px-2.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] font-mono text-[0.68rem] text-[#1a1b1a] cursor-pointer"
                  >
                    {activeMember.copiedKeys['dob_slash'] ? '✓ ' : ''}
                    {dobVariants.slash}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(activeMember, 'dob_dash', dobVariants.dash)
                    }
                    className="min-h-[30px] px-2.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] font-mono text-[0.68rem] text-[#1a1b1a] cursor-pointer"
                  >
                    {activeMember.copiedKeys['dob_dash'] ? '✓ ' : ''}
                    {dobVariants.dash}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(activeMember, 'dob_day', dobVariants.day)
                    }
                    className="min-h-[30px] px-2.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] font-mono text-[0.68rem] text-[#1a1b1a] cursor-pointer"
                  >
                    {activeMember.copiedKeys['dob_day'] ? '✓ ' : ''}DD:{' '}
                    {dobVariants.day}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(activeMember, 'dob_month', dobVariants.month)
                    }
                    className="min-h-[30px] px-2.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] font-mono text-[0.68rem] text-[#1a1b1a] cursor-pointer"
                  >
                    {activeMember.copiedKeys['dob_month'] ? '✓ ' : ''}MM:{' '}
                    {dobVariants.month}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      handleCopy(activeMember, 'dob_year', dobVariants.year)
                    }
                    className="min-h-[30px] px-2.5 py-1 rounded-[3px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] font-mono text-[0.68rem] text-[#1a1b1a] cursor-pointer"
                  >
                    {activeMember.copiedKeys['dob_year'] ? '✓ ' : ''}YYYY:{' '}
                    {dobVariants.year}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Member Relation, Mobile & Batch Save */}
      <div className="pt-4 border-t border-[#d5d7d3] flex flex-col gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block font-mono text-[0.68rem] uppercase tracking-[0.06em] text-[#5e635e] mb-1">
              {t.relationship}
            </label>
            <select
              value={activeMember.relationship}
              onChange={(e) =>
                onUpdateMember({
                  ...activeMember,
                  relationship: e.target.value as RelationshipType,
                })
              }
              className="w-full min-h-[42px] rounded-[4px] border border-[#d5d7d3] bg-[#faf9f6] focus:bg-white focus:border-[#1e5a3c] px-3 py-2 text-sm text-[#1a1b1a] focus:outline-none focus:ring-1 focus:ring-[#1e5a3c]"
            >
              <option value="Head">Head / খানা প্রধান</option>
              <option value="Spouse">Spouse / স্বামী-স্ত্রী</option>
              <option value="Child">Child / সন্তান</option>
              <option value="Parent">Parent / পিতা-মাতা</option>
              <option value="Sibling">Sibling / ভাই-বোন</option>
              <option value="Other">Other / অন্যান্য</option>
            </select>
          </div>

          <div>
            <label className="block font-mono text-[0.68rem] uppercase tracking-[0.06em] text-[#5e635e] mb-1">
              {t.mobile}
            </label>
            <input
              type="tel"
              value={activeMember.mobile}
              onChange={(e) =>
                onUpdateMember({ ...activeMember, mobile: e.target.value })
              }
              placeholder="01XXXXXXXXX"
              className={`w-full min-h-[42px] rounded-[4px] border px-3 py-2 text-sm font-mono tabular-nums text-[#1a1b1a] focus:outline-none focus:ring-1 ${
                activeWarnings.mobile
                  ? 'border-amber-500 bg-amber-50/40 focus:bg-white focus:ring-amber-600'
                  : 'border-[#d5d7d3] bg-[#faf9f6] focus:bg-white focus:border-[#1e5a3c] focus:ring-[#1e5a3c]'
              }`}
            />
            {activeWarnings.mobile && (
              <p className="text-xs text-amber-900 flex items-center gap-1.5 mt-1">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-700" />
                <span>{activeWarnings.mobile}</span>
              </p>
            )}
          </div>
        </div>

        <input
          type="text"
          value={activeMember.notes}
          onChange={(e) =>
            onUpdateMember({ ...activeMember, notes: e.target.value })
          }
          placeholder={t.notes}
          className="w-full min-h-[42px] rounded-[4px] border border-[#d5d7d3] bg-[#faf9f6] focus:bg-white focus:border-[#1e5a3c] px-3 py-2 text-sm text-[#1a1b1a] focus:outline-none focus:ring-1 focus:ring-[#1e5a3c]"
        />

        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 pt-1">
          {members.length > 1 ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onSaveWholeFamily();
                  setBatchFlash(allMembersLinked ? 'updated_all' : 'saved_all');
                  setTimeout(() => setBatchFlash(null), 1800);
                }}
                className="col-span-2 sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-[4px] bg-[#1e5a3c] hover:bg-[#174830] text-white font-mono text-[0.74rem] uppercase tracking-[0.06em] font-bold flex items-center justify-center gap-2 transition-colors text-center leading-tight cursor-pointer"
              >
                {batchFlash === 'saved_all' || batchFlash === 'updated_all' ? (
                  <>
                    <Check className="w-4 h-4 shrink-0" />
                    <span>
                      {batchFlash === 'updated_all'
                        ? `${t.updatedSuccess} (${members.length})`
                        : `${t.savedSuccess} (${members.length})`}
                    </span>
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-4 h-4 shrink-0" />
                    <span>
                      {allMembersLinked
                        ? `${t.updateWholeFamily} (${members.length})`
                        : `${t.saveWholeFamily} (${members.length})`}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  onSaveMember(activeMember);
                  setBatchFlash(
                    activeMember.savedRecordId ? 'updated_one' : 'saved_one'
                  );
                  setTimeout(() => setBatchFlash(null), 1600);
                }}
                className="col-span-2 sm:col-span-1 min-h-[44px] px-3.5 py-2.5 rounded-[4px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] text-[#1a1b1a] font-mono text-[0.7rem] uppercase tracking-[0.04em] font-bold flex items-center justify-center gap-1.5 transition-colors text-center leading-tight cursor-pointer"
              >
                {batchFlash === 'saved_one' || batchFlash === 'updated_one' ? (
                  <Check className="w-3.5 h-3.5 text-[#1e5a3c] shrink-0" />
                ) : (
                  <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {activeMember.savedRecordId
                    ? t.updateMember
                    : lang === 'bn'
                      ? 'শুধু ১ জন সেভ'
                      : 'Save 1 Only'}
                </span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                onSaveMember(activeMember);
                setBatchFlash(
                  activeMember.savedRecordId ? 'updated_one' : 'saved_one'
                );
                setTimeout(() => setBatchFlash(null), 1800);
              }}
              className="col-span-2 sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-[4px] bg-[#1e5a3c] hover:bg-[#174830] text-white font-mono text-[0.74rem] uppercase tracking-[0.06em] font-bold flex items-center justify-center gap-2 transition-colors text-center leading-tight cursor-pointer"
            >
              {batchFlash === 'saved_one' || batchFlash === 'updated_one' ? (
                <>
                  <Check className="w-4 h-4 shrink-0" />
                  <span>
                    {batchFlash === 'updated_one'
                      ? t.updatedSuccess
                      : t.savedSuccess}
                  </span>
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-4 h-4 shrink-0" />
                  <span>
                    {activeMember.savedRecordId ? t.updateMember : t.saveMember}
                  </span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={handleBatchCopyTsv}
            className="min-h-[44px] px-3 py-2.5 rounded-[4px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] text-[#1a1b1a] font-mono text-[0.7rem] uppercase tracking-[0.04em] font-bold flex items-center justify-center gap-1.5 transition-colors text-center leading-tight cursor-pointer"
          >
            {batchFlash === 'tsv' ? (
              <Check className="w-3.5 h-3.5 text-[#1e5a3c] shrink-0" />
            ) : (
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {batchFlash === 'tsv'
                ? t.copiedLabel
                : members.length > 1
                  ? `${t.copyTsvFamily} (${members.length})`
                  : t.copyTsvSingle}
            </span>
          </button>

          <button
            type="button"
            onClick={handleBatchCopySummary}
            className="min-h-[44px] px-3 py-2.5 rounded-[4px] border border-[#d5d7d3] bg-white hover:border-[#1a1b1a] text-[#1a1b1a] font-mono text-[0.7rem] uppercase tracking-[0.04em] font-bold flex items-center justify-center gap-1.5 transition-colors text-center leading-tight cursor-pointer"
          >
            {batchFlash === 'summary' ? (
              <Check className="w-3.5 h-3.5 text-[#1e5a3c] shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{batchFlash === 'summary' ? t.copiedLabel : t.copyAll}</span>
          </button>
        </div>
      </div>

      {zoomedSnippet && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomedSnippet(null)}
          className="fixed inset-0 z-50 bg-[#1a1b1a]/75 backdrop-blur-sm p-4 flex items-center justify-center"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[6px] border border-[#1a1b1a] max-w-xl w-full max-h-[90dvh] overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-3 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#d5d7d3]">
              <span className="font-display text-base font-semibold text-[#1a1b1a]">
                {zoomedSnippet.label}
              </span>
              <button
                type="button"
                onClick={() => setZoomedSnippet(null)}
                className="min-h-[36px] min-w-[36px] rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] hover:border-[#1a1b1a] text-[#1a1b1a] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="rounded-[4px] border border-[#d5d7d3] bg-[#f9f8f4] p-2 flex items-center justify-center">
              <img
                src={zoomedSnippet.url}
                alt={zoomedSnippet.label}
                className="max-h-[60dvh] sm:max-h-[60vh] w-full object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
