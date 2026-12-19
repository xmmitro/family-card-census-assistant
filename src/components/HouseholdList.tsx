import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  FolderOpen,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import { CensusRecord, RelationshipType, UiLanguage } from '../types';
import { getText } from '../i18n';
import {
  getHouseholdGroupKey,
  PersistedPortalPhotos,
} from '../utils/draftStorage';
import {
  buildTsvRow,
  copyToClipboard,
  downloadCensusCsv,
  formatDobVariants,
  toEnglishDigits,
} from '../utils/formatters';
import {
  buildPortalPhotoBaseName,
  formatBytesKb,
  triggerImageDownload,
} from '../utils/photoExport';

interface HouseholdListProps {
  lang: UiLanguage;
  records: CensusRecord[];
  savedFamilyPhotos: Record<string, PersistedPortalPhotos>;
  onLoadRecord: (record: CensusRecord, photos?: PersistedPortalPhotos) => void;
  onLoadFamily: (records: CensusRecord[], photos?: PersistedPortalPhotos) => void;
  onDeleteRecord: (id: string) => void;
  onDeleteFamily: (ids: string[], photoKeys: string[]) => void;
  onClearAll: () => void;
  onImportBackup: (
    records: CensusRecord[],
    photos: Record<string, PersistedPortalPhotos>
  ) => { addedRecords: number; restoredPhotos: number };
  onGoToScan: () => void;
}

interface HouseholdGroup {
  key: string;
  householdCode: string;
  members: CensusRecord[];
  latestSavedAt: string;
}

const RELATIONSHIP_ORDER: Record<RelationshipType, number> = {
  Head: 0,
  Spouse: 1,
  Child: 2,
  Parent: 3,
  Sibling: 4,
  Other: 5,
};

function groupRecordsByHousehold(records: CensusRecord[]): HouseholdGroup[] {
  const map = new Map<string, HouseholdGroup>();

  for (const rec of records) {
    const code = (rec.householdCode ?? '').trim();
    const key = getHouseholdGroupKey(rec);

    const existing = map.get(key);
    if (existing) {
      existing.members.push(rec);
      if (!existing.householdCode && code) {
        existing.householdCode = code;
      }
      if (rec.savedAt > existing.latestSavedAt) {
        existing.latestSavedAt = rec.savedAt;
      }
    } else {
      map.set(key, {
        key,
        householdCode: code,
        members: [rec],
        latestSavedAt: rec.savedAt,
      });
    }
  }

  const groups = Array.from(map.values());
  for (const group of groups) {
    group.members.sort((a, b) => {
      const rankA = RELATIONSHIP_ORDER[a.relationship] ?? 99;
      const rankB = RELATIONSHIP_ORDER[b.relationship] ?? 99;
      if (rankA !== rankB) return rankA - rankB;
      return a.savedAt.localeCompare(b.savedAt);
    });
  }

  groups.sort((a, b) => b.latestSavedAt.localeCompare(a.latestSavedAt));
  return groups;
}

function formatSavedTime(iso: string, lang: UiLanguage): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleString(lang === 'bn' ? 'bn-BD' : 'en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const HouseholdList: React.FC<HouseholdListProps> = ({
  lang,
  records,
  savedFamilyPhotos,
  onLoadRecord,
  onLoadFamily,
  onDeleteRecord,
  onDeleteFamily,
  onClearAll,
  onImportBackup,
  onGoToScan,
}) => {
  const t = getText(lang);
  const [query, setQuery] = useState('');
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [copiedGroupKey, setCopiedGroupKey] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDeleteGroupKey, setConfirmDeleteGroupKey] = useState<string | null>(
    null
  );
  const [backupNotice, setBackupNotice] = useState<{
    type: 'ok' | 'error';
    text: string;
  } | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);

  const allGroups = useMemo(() => groupRecordsByHousehold(records), [records]);

  const filteredGroups = useMemo(() => {
    const q = toEnglishDigits(query.trim()).toLowerCase();
    if (!q) return allGroups;
    return allGroups.filter((group) =>
      group.members.some((r) =>
        toEnglishDigits(
          [
            r.nameEn,
            r.nameBn,
            r.idNumber,
            r.pinNumber,
            r.householdCode,
            r.mobile,
          ].join(' ')
        )
          .toLowerCase()
          .includes(q)
      )
    );
  }, [allGroups, query]);

  const handleDownloadJsonBackup = () => {
    const payload = {
      version: 1,
      exportedAt: new Date().toISOString(),
      records,
      familyPhotos: savedFamilyPhotos,
    };
    const blob = new Blob([JSON.stringify(payload)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `family_card_backup_${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setBackupNotice({
      type: 'ok',
      text:
        lang === 'bn'
          ? `ব্যাকআপ ডাউনলোড হয়েছে (${records.length} জন সদস্য)।`
          : `Backup downloaded (${records.length} members).`,
    });
  };

  const handleRestoreFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as {
        records?: unknown[];
        familyPhotos?: Record<string, PersistedPortalPhotos>;
      };
      if (!parsed || !Array.isArray(parsed.records)) {
        throw new Error('Invalid backup file format.');
      }
      const validRecords = parsed.records.filter(
        (r): r is CensusRecord =>
          typeof r === 'object' &&
          r !== null &&
          typeof (r as CensusRecord).id === 'string'
      );
      const validPhotos =
        parsed.familyPhotos && typeof parsed.familyPhotos === 'object'
          ? parsed.familyPhotos
          : {};
      const stats = onImportBackup(validRecords, validPhotos);
      setBackupNotice({
        type: 'ok',
        text:
          lang === 'bn'
            ? `${stats.addedRecords} জন নতুন সদস্য ও ${stats.restoredPhotos}টি ছবির সেট পুনরুদ্ধার হয়েছে।`
            : `Restored ${stats.addedRecords} new members and ${stats.restoredPhotos} photo sets.`,
      });
    } catch {
      setBackupNotice({
        type: 'error',
        text:
          lang === 'bn'
            ? 'ব্যাকআপ ফাইলটি পড়া যায়নি। সঠিক JSON ব্যাকআপ ফাইল দিন।'
            : 'Could not read backup file. Please select a valid FamilyCard JSON backup.',
      });
    }
  };

  const handleCopyRow = async (record: CensusRecord) => {
    const tsv = buildTsvRow(record, {
      householdCode: record.householdCode,
      relationship: record.relationship,
      mobile: record.mobile,
    });
    const ok = await copyToClipboard(tsv);
    if (ok) {
      setCopiedRowId(record.id);
      setTimeout(() => setCopiedRowId(null), 1500);
    }
  };

  const handleCopyGroupTsv = async (group: HouseholdGroup) => {
    const tsv = group.members
      .map((record) =>
        buildTsvRow(record, {
          householdCode: record.householdCode,
          relationship: record.relationship,
          mobile: record.mobile,
        })
      )
      .join('\n');
    const ok = await copyToClipboard(tsv);
    if (ok) {
      setCopiedGroupKey(group.key);
      setTimeout(() => setCopiedGroupKey(null), 1500);
    }
  };

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col gap-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{t.listTitle}</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {lang === 'bn'
              ? `${allGroups.length}টি পরিবার · মোট ${records.length} জন সদস্য সংরক্ষিত`
              : `${allGroups.length} ${allGroups.length === 1 ? 'household' : 'households'} · ${records.length} ${records.length === 1 ? 'member' : 'members'} saved locally`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => restoreInputRef.current?.click()}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>{lang === 'bn' ? 'রিস্টোর' : 'Restore'}</span>
          </button>
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              void handleRestoreFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {records.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleDownloadJsonBackup}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <FileJson className="w-4 h-4" />
                <span>{lang === 'bn' ? 'ব্যাকআপ' : 'Backup'}</span>
              </button>

              <button
                type="button"
                onClick={() => downloadCensusCsv(records)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>{t.exportCsv}</span>
              </button>

              {confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClear(false);
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                  >
                    {lang === 'bn' ? 'নিশ্চিত মুছুন' : 'Confirm Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-slate-700 text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{t.clearList}</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {backupNotice && (
        <div
          role="status"
          className={`rounded-xl border px-3.5 py-2.5 text-xs sm:text-sm flex items-center justify-between gap-2 ${
            backupNotice.type === 'error'
              ? 'border-rose-200 bg-rose-50 text-rose-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900'
          }`}
        >
          <span>{backupNotice.text}</span>
          <button
            type="button"
            onClick={() => setBackupNotice(null)}
            className="text-xs font-medium underline cursor-pointer shrink-0"
          >
            {lang === 'bn' ? 'বন্ধ' : 'Dismiss'}
          </button>
        </div>
      )}

      {/* Search */}
      {records.length > 0 && (
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.listSearch}
            className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
          />
        </div>
      )}

      {/* Household Groups */}
      {records.length === 0 ? (
        <div className="py-12 px-4 text-center flex flex-col items-center gap-4">
          <p className="text-sm text-slate-600 max-w-md">{t.emptyList}</p>
          <button
            type="button"
            onClick={onGoToScan}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-medium cursor-pointer"
          >
            {t.newScan}
          </button>
        </div>
      ) : filteredGroups.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500">
          {lang === 'bn' ? 'কোনো মিল পাওয়া যায়নি।' : 'No matching records found.'}
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {filteredGroups.map((group) => {
            const leadMember = group.members[0];
            const leadName =
              leadMember?.nameEn || leadMember?.nameBn || t.unnamedFamily;
            const groupTitle = group.householdCode
              ? `${t.holdingPrefix} ${group.householdCode}`
              : group.members.length > 1
                ? `${t.unnamedFamily} · ${leadName}`
                : leadName;
            const isGroupTsvCopied = copiedGroupKey === group.key;
            const isConfirmingDelete = confirmDeleteGroupKey === group.key;
            const savedStamp = formatSavedTime(group.latestSavedAt, lang);
            const candidatePhotoKeys = Array.from(
              new Set([
                group.key,
                ...group.members
                  .map((m) => (m.familyGroupId ? `fg:${m.familyGroupId}` : ''))
                  .filter(Boolean),
              ])
            );
            const groupPhotos = candidatePhotoKeys
              .map((k) => savedFamilyPhotos[k])
              .find((p) => Boolean(p && (p.passport || p.home || p.signature)));
            const photoBaseName = buildPortalPhotoBaseName({
              householdCode: group.householdCode,
              leadName: leadMember?.nameEn,
            });

            return (
              <article
                key={group.key}
                className="rounded-2xl border border-slate-200 bg-slate-50/50 overflow-hidden"
              >
                {/* Household Header */}
                <div className="px-4 py-3.5 bg-white border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-base font-semibold text-slate-900">
                      <Users className="w-4 h-4 text-emerald-700 shrink-0" />
                      <span className="truncate">{groupTitle}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1 tabular-nums">
                      <span className="font-medium text-emerald-800">
                        {group.members.length}{' '}
                        {lang === 'bn'
                          ? 'জন সদস্য'
                          : group.members.length === 1
                            ? 'member'
                            : 'members'}
                      </span>
                      {group.householdCode && leadName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="truncate max-w-[220px]">
                            {leadName}
                          </span>
                        </>
                      )}
                      {savedStamp && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{savedStamp}</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onLoadFamily(group.members, groupPhotos)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <FolderOpen className="w-4 h-4" />
                      <span>
                        {group.members.length > 1
                          ? `${t.openFamilyDeck} (${group.members.length})`
                          : t.loadIntoDeck}
                      </span>
                    </button>

                    {group.members.length > 1 && (
                      <button
                        type="button"
                        onClick={() => handleCopyGroupTsv(group)}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        {isGroupTsvCopied ? (
                          <Check className="w-4 h-4 text-emerald-700" />
                        ) : (
                          <FileSpreadsheet className="w-4 h-4" />
                        )}
                        <span>
                          {isGroupTsvCopied ? t.copiedLabel : t.copyFamilyTsv}
                        </span>
                      </button>
                    )}

                    {isConfirmingDelete ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onDeleteFamily(
                              group.members.map((m) => m.id),
                              candidatePhotoKeys
                            );
                            setConfirmDeleteGroupKey(null);
                          }}
                          className="min-h-[44px] px-3 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                        >
                          {lang === 'bn' ? 'মুছুন' : 'Delete'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteGroupKey(null)}
                          className="min-h-[44px] px-2.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs font-medium whitespace-nowrap cursor-pointer"
                        >
                          {lang === 'bn' ? 'বাতিল' : 'Cancel'}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          if (group.members.length === 1) {
                            onDeleteFamily(
                              [group.members[0].id],
                              candidatePhotoKeys
                            );
                          } else {
                            setConfirmDeleteGroupKey(group.key);
                          }
                        }}
                        aria-label={
                          lang === 'bn' ? 'পরিবার মুছুন' : 'Delete household'
                        }
                        className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 bg-white hover:border-rose-300 hover:bg-rose-50 text-slate-500 hover:text-rose-700 flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Saved Portal Photos Strip */}
                {groupPhotos &&
                  (groupPhotos.passport ||
                    groupPhotos.home ||
                    groupPhotos.signature) && (
                    <div className="px-4 py-3 bg-emerald-50/40 border-b border-slate-200 flex flex-wrap items-center gap-3">
                    {groupPhotos.passport && (
                      <div className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-xl p-2 pr-3">
                        <img
                          src={groupPhotos.passport.dataUrl}
                          alt="Saved passport"
                          className="w-10 h-12 rounded object-cover border border-slate-200 bg-slate-50 shrink-0"
                        />
                        <div className="text-xs">
                          <div className="font-semibold text-slate-800">
                            {lang === 'bn' ? 'পাসপোর্ট ছবি' : 'Passport'}
                          </div>
                          <div className="text-slate-500 font-mono tabular-nums">
                            {formatBytesKb(groupPhotos.passport.bytes)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            triggerImageDownload(
                              groupPhotos.passport!.dataUrl,
                              `${photoBaseName}_passport.jpg`
                            )
                          }
                          aria-label={
                            lang === 'bn'
                              ? 'পাসপোর্ট ছবি ডাউনলোড'
                              : 'Download passport photo'
                          }
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
                        </button>
                      </div>
                    )}

                    {groupPhotos.home && (
                      <div className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-xl p-2 pr-3">
                        <img
                          src={groupPhotos.home.dataUrl}
                          alt="Saved home"
                          className="w-14 h-12 rounded object-cover border border-slate-200 bg-slate-50 shrink-0"
                        />
                        <div className="text-xs">
                          <div className="font-semibold text-slate-800">
                            {lang === 'bn' ? 'বাড়ির ছবি' : 'Home Photo'}
                          </div>
                          <div className="text-slate-500 font-mono tabular-nums">
                            {formatBytesKb(groupPhotos.home.bytes)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            triggerImageDownload(
                              groupPhotos.home!.dataUrl,
                              `${photoBaseName}_home.jpg`
                            )
                          }
                          aria-label={
                            lang === 'bn'
                              ? 'বাড়ির ছবি ডাউনলোড'
                              : 'Download home photo'
                          }
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
                        </button>
                      </div>
                    )}

                    {groupPhotos.signature && (
                      <div className="flex items-center gap-2.5 bg-white border border-slate-200 rounded-xl p-2 pr-3">
                        <img
                          src={groupPhotos.signature.dataUrl}
                          alt="Saved signature"
                          className="w-20 h-12 rounded object-contain border border-slate-200 bg-white shrink-0"
                        />
                        <div className="text-xs">
                          <div className="font-semibold text-slate-800">
                            {lang === 'bn' ? 'স্বাক্ষর' : 'Signature'}
                          </div>
                          <div className="text-slate-500 font-mono tabular-nums">
                            {formatBytesKb(groupPhotos.signature.bytes)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            triggerImageDownload(
                              groupPhotos.signature!.dataUrl,
                              `${photoBaseName}_signature.jpg`
                            )
                          }
                          aria-label={
                            lang === 'bn'
                              ? 'স্বাক্ষর ডাউনলোড'
                              : 'Download signature'
                          }
                          className="min-h-[36px] px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'ডাউনলোড' : 'Download'}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Member Rows */}
                <div className="divide-y divide-slate-200 px-4">
                  {group.members.map((rec, idx) => {
                    const dob =
                      formatDobVariants(rec.dateOfBirth)?.slash ??
                      rec.dateOfBirth;
                    const docLabel =
                      t.docBadges[rec.documentType] ?? t.docBadges.OTHER;
                    const isCopied = copiedRowId === rec.id;

                    return (
                      <div
                        key={rec.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm sm:text-base font-medium text-slate-900 truncate">
                            <span className="text-slate-400 font-mono text-xs mr-1.5 tabular-nums">
                              {idx + 1}.
                            </span>
                            {rec.nameEn || rec.nameBn || 'Unnamed Record'}
                            {rec.nameEn && rec.nameBn ? (
                              <span className="font-normal text-slate-600 ml-2">
                                ({rec.nameBn})
                              </span>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1 tabular-nums">
                            {rec.relationship && (
                              <>
                                <span className="font-medium text-slate-700">
                                  {rec.relationship}
                                </span>
                                <span aria-hidden="true">·</span>
                              </>
                            )}
                            <span className="font-medium text-emerald-800">
                              {docLabel}
                            </span>
                            {rec.idNumber && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono text-slate-700">
                                  {rec.idNumber}
                                </span>
                              </>
                            )}
                            {dob && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{dob}</span>
                              </>
                            )}
                            {rec.mobile && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono">{rec.mobile}</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {group.members.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onLoadRecord(rec, groupPhotos)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              <FolderOpen className="w-3.5 h-3.5" />
                              <span>
                                {lang === 'bn' ? 'শুধু এই জন' : 'Open 1'}
                              </span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => handleCopyRow(rec)}
                            className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            {isCopied ? (
                              <Check className="w-3.5 h-3.5 text-emerald-700" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                            <span>{isCopied ? t.copiedLabel : 'TSV'}</span>
                          </button>

                          {group.members.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteRecord(rec.id)}
                              aria-label="Delete record"
                              className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 bg-white hover:border-rose-300 hover:bg-rose-50 text-slate-500 hover:text-rose-700 flex items-center justify-center transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
};
