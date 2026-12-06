import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FolderOpen,
  Search,
  Trash2,
} from 'lucide-react';
import { CensusRecord, UiLanguage } from '../types';
import { getText } from '../i18n';
import {
  buildTsvRow,
  copyToClipboard,
  downloadCensusCsv,
  formatDobVariants,
} from '../utils/formatters';

interface HouseholdListProps {
  lang: UiLanguage;
  records: CensusRecord[];
  onLoadRecord: (record: CensusRecord) => void;
  onDeleteRecord: (id: string) => void;
  onClearAll: () => void;
  onGoToScan: () => void;
}

export const HouseholdList: React.FC<HouseholdListProps> = ({
  lang,
  records,
  onLoadRecord,
  onDeleteRecord,
  onClearAll,
  onGoToScan,
}) => {
  const t = getText(lang);
  const [query, setQuery] = useState('');
  const [copiedRowId, setCopiedRowId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) =>
      [
        r.nameEn,
        r.nameBn,
        r.idNumber,
        r.pinNumber,
        r.householdCode,
        r.mobile,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [records, query]);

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

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col gap-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">{t.listTitle}</h2>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
            {records.length} {lang === 'bn' ? 'জন সদস্য সংরক্ষিত' : 'members saved locally'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {records.length > 0 && (
            <>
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

      {/* List */}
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
      ) : filtered.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-500">
          {lang === 'bn' ? 'কোনো মিল পাওয়া যায়নি।' : 'No matching records found.'}
        </div>
      ) : (
        <div className="flex flex-col divide-y divide-slate-200">
          {filtered.map((rec) => {
            const dob = formatDobVariants(rec.dateOfBirth)?.slash ?? rec.dateOfBirth;
            const docLabel = t.docBadges[rec.documentType] ?? t.docBadges.OTHER;
            const isCopied = copiedRowId === rec.id;

            return (
              <div
                key={rec.id}
                className="py-4 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-base font-semibold text-slate-900 truncate">
                    {rec.nameEn || rec.nameBn || 'Unnamed Record'}
                    {rec.nameEn && rec.nameBn ? (
                      <span className="font-normal text-slate-600 ml-2">
                        ({rec.nameBn})
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mt-1 tabular-nums">
                    <span className="font-medium text-emerald-800">{docLabel}</span>
                    {rec.idNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-700">{rec.idNumber}</span>
                      </>
                    )}
                    {dob && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{dob}</span>
                      </>
                    )}
                    {rec.householdCode && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Holding {rec.householdCode}</span>
                      </>
                    )}
                    {rec.relationship && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{rec.relationship}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => onLoadRecord(rec)}
                    className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>{t.loadIntoDeck}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleCopyRow(rec)}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {isCopied ? (
                      <Check className="w-4 h-4 text-emerald-700" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>{isCopied ? t.copiedLabel : 'TSV'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteRecord(rec.id)}
                    aria-label="Delete record"
                    className="min-h-[44px] min-w-[44px] rounded-xl border border-slate-200 hover:border-rose-300 hover:bg-rose-50 text-slate-500 hover:text-rose-700 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
};
