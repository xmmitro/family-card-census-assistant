import {
  CensusRecord,
  DocumentType,
  ExtractedPerson,
  SnippetKey,
  UiLanguage,
} from '../types';

const BANGLA_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

export function toEnglishDigits(input: string): string {
  return input.replace(/[০-৯]/g, (char) => {
    const idx = BANGLA_DIGITS.indexOf(char);
    return idx >= 0 ? String(idx) : char;
  });
}

export function cleanIdDigits(input: string): string {
  return toEnglishDigits(input).replace(/[^\d]/g, '');
}

export function normalizeBdMobile(input: string): string {
  const digits = cleanIdDigits(input);
  if (digits.startsWith('8801') && digits.length === 13) {
    return digits.slice(2);
  }
  return digits;
}

export function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .replace(/\b\w/g, (char) => char.toUpperCase())
    .trim();
}

export interface DobVariants {
  iso: string; // YYYY-MM-DD
  slash: string; // DD/MM/YYYY
  dash: string; // DD-MM-YYYY
  day: string;
  month: string;
  year: string;
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(year, month - 1, day);
  if (
    dt.getFullYear() !== year ||
    dt.getMonth() !== month - 1 ||
    dt.getDate() !== day
  ) {
    return false;
  }
  const now = new Date();
  return dt.getTime() <= now.getTime();
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

export function formatDobVariants(rawDate: string): DobVariants | null {
  const normalized = toEnglishDigits(rawDate).trim();
  const isoMatch = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    if (!isValidCalendarDate(Number(y), Number(m), Number(d))) return null;
    const mm = m.padStart(2, '0');
    const dd = d.padStart(2, '0');
    return {
      iso: `${y}-${mm}-${dd}`,
      slash: `${dd}/${mm}/${y}`,
      dash: `${dd}-${mm}-${y}`,
      day: dd,
      month: mm,
      year: y,
    };
  }

  const dmyMatch = normalized.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    if (!isValidCalendarDate(Number(y), Number(m), Number(d))) return null;
    const mm = m.padStart(2, '0');
    const dd = d.padStart(2, '0');
    return {
      iso: `${y}-${mm}-${dd}`,
      slash: `${dd}/${mm}/${y}`,
      dash: `${dd}-${mm}-${y}`,
      day: dd,
      month: mm,
      year: y,
    };
  }

  const textMonthMatch = normalized.match(
    /^(\d{1,2})[\s-]+([A-Za-z]+)[\s,-]+(\d{4})$/
  );
  if (textMonthMatch) {
    const [, d, monText, y] = textMonthMatch;
    const mNum = MONTH_NAME_MAP[monText.toLowerCase()];
    if (!mNum || !isValidCalendarDate(Number(y), mNum, Number(d))) return null;
    const mm = String(mNum).padStart(2, '0');
    const dd = d.padStart(2, '0');
    return {
      iso: `${y}-${mm}-${dd}`,
      slash: `${dd}/${mm}/${y}`,
      dash: `${dd}-${mm}-${y}`,
      day: dd,
      month: mm,
      year: y,
    };
  }

  return null;
}

export interface MemberValidationWarnings {
  idNumber?: string;
  pinNumber?: string;
  dateOfBirth?: string;
  mobile?: string;
}

export function buildLegacyNidWithBirthYear(
  idNumber: string,
  dateOfBirth: string
): string | null {
  const digits = cleanIdDigits(idNumber);
  if (digits.length !== 13) return null;
  const dobYear = formatDobVariants(dateOfBirth)?.year;
  if (!dobYear || dobYear.length !== 4) return null;
  return `${dobYear}${digits}`;
}

export function validateMemberFields(
  person: {
    documentType: DocumentType;
    idNumber: string;
    pinNumber: string;
    dateOfBirth: string;
    mobile?: string;
  },
  lang: UiLanguage
): MemberValidationWarnings {
  const warnings: MemberValidationWarnings = {};
  const isBn = lang === 'bn';
  const dobYear = formatDobVariants(person.dateOfBirth)?.year;

  const rawId = person.idNumber.trim();
  if (rawId) {
    const digits = cleanIdDigits(rawId);
    const len = digits.length;
    if (person.documentType === 'BIRTH_CERTIFICATE') {
      if (len !== 17) {
        warnings.idNumber = isBn
          ? `১৭ ডিজিটের জন্ম নিবন্ধন নম্বর প্রয়োজন (পাওয়া গেছে ${len} ডিজিট)`
          : `Birth Certificate requires 17 digits (found ${len})`;
      }
    } else if (person.documentType === 'NID_SMART') {
      if (len !== 10) {
        if (len === 13) {
          warnings.idNumber = isBn
            ? dobYear
              ? `সাধারণ স্মার্ট এনআইডি ১০ ডিজিটের হয়। ১৩ ডিজিট পুরাতন এনআইডি হলে আগে জন্ম সাল (${dobYear}) বসিয়ে ১৭ ডিজিট করুন।`
              : 'সাধারণ স্মার্ট এনআইডি ১০ ডিজিটের হয়। ১৩ ডিজিট পুরাতন এনআইডি হলে আগে জন্ম সাল (YYYY) বসিয়ে ১৭ ডিজিট করুন।'
            : dobYear
              ? `Regular Smart NID must be 10 digits (13 digits looks like Legacy NID — add birth year ${dobYear} before ID or switch type)`
              : 'Regular Smart NID must be 10 digits (13 digits looks like Legacy NID — add 4-digit birth year before ID or switch type)';
        } else if (len === 17) {
          warnings.idNumber = isBn
            ? 'সাধারণ স্মার্ট এনআইডি ১০ ডিজিটের হয় (১৭ ডিজিট পুরাতন এনআইডি বা জন্ম নিবন্ধন হতে পারে)'
            : 'Regular Smart NID must be 10 digits (17 digits looks like Legacy NID or Birth Certificate)';
        } else {
          warnings.idNumber = isBn
            ? `সাধারণ এনআইডি ১০ ডিজিটের হতে হবে (পাওয়া গেছে ${len} ডিজিট)`
            : `Regular Smart NID requires 10 digits (found ${len})`;
        }
      }
    } else if (person.documentType === 'NID_OLD') {
      if (len === 13) {
        warnings.idNumber = isBn
          ? dobYear
            ? `পুরাতন ১৩ ডিজিটের এনআইডি-তে ১৭ ডিজিট করতে নম্বরের আগে জন্ম সাল (${dobYear}) ব্যবহার করুন`
            : 'পুরাতন ১৩ ডিজিটের এনআইডি-তে ১৭ ডিজিট করতে নম্বরের আগে ৪ ডিজিটের জন্ম সাল (YYYY) ব্যবহার করুন'
          : dobYear
            ? `Legacy 13-digit NID should use birth year (${dobYear}) before the NID number to make 17 digits`
            : 'Legacy 13-digit NID should use 4-digit birth year (YYYY) before the NID number to make 17 digits';
      } else if (len === 17) {
        if (dobYear && !digits.startsWith(dobYear)) {
          warnings.idNumber = isBn
            ? `১৭ ডিজিটের পুরাতন এনআইডি সাধারণত জন্ম সাল (${dobYear}) দিয়ে শুরু হয় — নম্বরটি যাচাই করুন`
            : `17-digit Legacy NID should start with birth year (${dobYear}) before the 13-digit ID`;
        }
      } else {
        warnings.idNumber = isBn
          ? `পুরাতন এনআইডি ১৭ ডিজিটের (জন্ম সাল + ১৩ ডিজিট) হতে হবে (পাওয়া গেছে ${len} ডিজিট)`
          : `Legacy NID must be 17 digits (birth year + 13 digits) or 13 digits (found ${len})`;
      }
    } else {
      if (len === 13) {
        warnings.idNumber = isBn
          ? dobYear
            ? `১৩ ডিজিটের পুরাতন এনআইডি-তে নম্বরের আগে জন্ম সাল (${dobYear}) যোগ করুন (স্মার্ট এনআইডি ১০ ডিজিটের)`
            : '১৩ ডিজিটের পুরাতন এনআইডি-তে নম্বরের আগে জন্ম সাল (YYYY) যোগ করুন (স্মার্ট এনআইডি ১০ ডিজিটের)'
          : dobYear
            ? `13-digit Legacy NID needs birth year (${dobYear}) before ID (regular Smart NID is 10 digits)`
            : '13-digit Legacy NID needs 4-digit birth year (YYYY) before ID (regular Smart NID is 10 digits)';
      } else if (len !== 10 && len !== 17) {
        warnings.idNumber = isBn
          ? `সাধারণ এনআইডি ১০ ডিজিট বা পুরাতন/জন্ম নিবন্ধন ১৭ ডিজিটের হতে হবে (পাওয়া গেছে ${len} ডিজিট)`
          : `Regular NID is 10 digits, Legacy NID / Birth Cert is 17 digits (found ${len})`;
      }
    }
  }

  const rawPin = person.pinNumber.trim();
  if (rawPin) {
    const pinDigits = cleanIdDigits(rawPin);
    if (pinDigits.length !== 13 && pinDigits.length !== 17) {
      warnings.pinNumber = isBn
        ? `পিন নম্বর ১৩ বা ১৭ ডিজিটের হতে হবে (পাওয়া গেছে ${pinDigits.length} ডিজিট)`
        : `PIN / Legacy ID must be 13 or 17 digits (found ${pinDigits.length})`;
    }
  }

  const rawDob = person.dateOfBirth.trim();
  if (rawDob && !formatDobVariants(rawDob)) {
    warnings.dateOfBirth = isBn
      ? 'সঠিক জন্ম তারিখ দিন (YYYY-MM-DD বা DD/MM/YYYY)'
      : 'Invalid date of birth (use YYYY-MM-DD or DD/MM/YYYY)';
  }

  const rawMobile = (person.mobile ?? '').trim();
  if (rawMobile) {
    const norm = normalizeBdMobile(rawMobile);
    if (!/^01[3-9]\d{8}$/.test(norm)) {
      warnings.mobile = isBn
        ? 'বাংলাদেশি মোবাইল নম্বর ১১ ডিজিটের (01XXXXXXXXX) হতে হবে'
        : 'BD mobile must be 11 digits (01XXXXXXXXX)';
    }
  }

  return warnings;
}

export function findDuplicateSavedRecord(
  draft: { idNumber: string; savedRecordId?: string },
  records: CensusRecord[]
): CensusRecord | null {
  const digits = cleanIdDigits(draft.idNumber);
  if (digits.length < 6) return null;
  return (
    records.find(
      (r) => r.id !== draft.savedRecordId && cleanIdDigits(r.idNumber) === digits
    ) ?? null
  );
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      triggerHaptic();
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy for restricted Android WebViews
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    if (ok) {
      triggerHaptic();
    }
    return ok;
  } catch {
    return false;
  }
}

function triggerHaptic() {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(14);
    } catch {
      // Ignore on unsupported browsers
    }
  }
}

export async function compressImageToDataUrl(
  file: File,
  maxDimension = 1024,
  quality = 0.76
): Promise<{ data: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({
            data: String(reader.result),
            mimeType: file.type || 'image/jpeg',
          });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve({ data: compressed, mimeType: 'image/jpeg' });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export async function rotateImageDataUrl(
  dataUrl: string,
  degrees: number
): Promise<{ data: string; mimeType: string }> {
  const rot = ((Math.round(degrees) % 360) + 360) % 360;
  if (rot === 0) {
    return { data: dataUrl, mimeType: 'image/jpeg' };
  }

  const img = await loadDecodedImage(dataUrl);
  if (!img) {
    return { data: dataUrl, mimeType: 'image/jpeg' };
  }

  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const isRightAngle = rot === 90 || rot === 270;
  const outW = isRightAngle ? h : w;
  const outH = isRightAngle ? w : h;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { data: dataUrl, mimeType: 'image/jpeg' };
  }

  ctx.save();
  if (rot === 90) {
    ctx.translate(outW, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, 0, 0, w, h);
  } else if (rot === 180) {
    ctx.translate(outW, outH);
    ctx.rotate(Math.PI);
    ctx.drawImage(img, 0, 0, w, h);
  } else if (rot === 270) {
    ctx.translate(0, outH);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(img, 0, 0, w, h);
  } else {
    ctx.drawImage(img, 0, 0, w, h);
  }
  ctx.restore();

  return { data: canvas.toDataURL('image/jpeg', 0.92), mimeType: 'image/jpeg' };
}

export function buildTsvRow(
  person: ExtractedPerson,
  extra?: { householdCode?: string; relationship?: string; mobile?: string }
): string {
  const dob = formatDobVariants(person.dateOfBirth)?.slash ?? person.dateOfBirth;
  const cols = [
    extra?.householdCode ?? '',
    extra?.relationship ?? '',
    person.documentType,
    person.idNumber,
    person.pinNumber,
    person.nameEn,
    person.nameBn,
    dob,
    person.fatherNameBn || person.fatherNameEn,
    person.motherNameBn || person.motherNameEn,
    extra?.mobile ?? '',
  ];
  return cols.map((c) => c.replace(/\t/g, ' ').trim()).join('\t');
}

export function buildSummaryText(person: ExtractedPerson): string {
  const dob = formatDobVariants(person.dateOfBirth)?.slash ?? person.dateOfBirth;
  const lines = [
    person.nameEn ? `Name (EN): ${person.nameEn}` : '',
    person.nameBn ? `Name (BN): ${person.nameBn}` : '',
    person.idNumber ? `ID No: ${person.idNumber}` : '',
    person.pinNumber ? `PIN / Legacy ID: ${person.pinNumber}` : '',
    dob ? `Date of Birth: ${dob}` : '',
    person.fatherNameBn || person.fatherNameEn
      ? `Father: ${person.fatherNameBn || person.fatherNameEn}`
      : '',
    person.motherNameBn || person.motherNameEn
      ? `Mother: ${person.motherNameBn || person.motherNameEn}`
      : '',
    person.spouseNameBn ? `Spouse: ${person.spouseNameBn}` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

export function downloadCensusCsv(records: CensusRecord[]): void {
  const headers = [
    'Household Code',
    'Relationship',
    'Document Type',
    'ID Number',
    'PIN / Legacy ID',
    'Name (EN)',
    'Name (BN)',
    'Date of Birth (DD/MM/YYYY)',
    'Father Name (BN)',
    'Father Name (EN)',
    'Mother Name (BN)',
    'Mother Name (EN)',
    'Spouse Name (BN)',
    'Mobile',
    'Saved At',
  ];

  const escapeCsv = (val: string) => {
    const clean = (val ?? '').replace(/"/g, '""');
    return `"${clean}"`;
  };

  const rows = records.map((r) => {
    const dob = formatDobVariants(r.dateOfBirth)?.slash ?? r.dateOfBirth;
    return [
      r.householdCode,
      r.relationship,
      r.documentType,
      r.idNumber ? `="${r.idNumber}"` : '',
      r.pinNumber ? `="${r.pinNumber}"` : '',
      r.nameEn,
      r.nameBn,
      dob,
      r.fatherNameBn,
      r.fatherNameEn,
      r.motherNameBn,
      r.motherNameEn,
      r.spouseNameBn,
      r.mobile ? `="${r.mobile}"` : '',
      r.savedAt,
    ]
      .map(escapeCsv)
      .join(',');
  });

  const csvContent = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  link.href = url;
  link.download = `family_card_census_${stamp}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function loadDecodedImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function cropBoxToDataUrl(
  img: HTMLImageElement,
  box: number[] | undefined,
  rotationDeg: number,
  canvas: HTMLCanvasElement
): string | undefined {
  if (!Array.isArray(box) || box.length !== 4) return undefined;
  const [n0, n1, n2, n3] = box.map(Number);
  if (
    !Number.isFinite(n0) ||
    !Number.isFinite(n1) ||
    !Number.isFinite(n2) ||
    !Number.isFinite(n3)
  ) {
    return undefined;
  }

  const rawYMin = Math.max(0, Math.min(n0, n2));
  const rawYMax = Math.min(1000, Math.max(n0, n2));
  const rawXMin = Math.max(0, Math.min(n1, n3));
  const rawXMax = Math.min(1000, Math.max(n1, n3));

  const boxW = rawXMax - rawXMin;
  const boxH = rawYMax - rawYMin;
  if (boxW < 5 || boxH < 5) return undefined;

  const rot = ((Math.round(rotationDeg) % 360) + 360) % 360;
  const isRightAngle = rot === 90 || rot === 270;

  // Apply generous padding along the text line-height axis and moderate padding along line length
  const padX = isRightAngle
    ? Math.max(12, boxW * 0.3)
    : Math.max(10, boxW * 0.08);
  const padY = isRightAngle
    ? Math.max(10, boxH * 0.08)
    : Math.max(12, boxH * 0.3);

  const ymin = Math.max(0, rawYMin - padY);
  const xmin = Math.max(0, rawXMin - padX);
  const ymax = Math.min(1000, rawYMax + padY);
  const xmax = Math.min(1000, rawXMax + padX);

  const sx = (xmin / 1000) * img.naturalWidth;
  const sy = (ymin / 1000) * img.naturalHeight;
  const sw = Math.max(1, ((xmax - xmin) / 1000) * img.naturalWidth);
  const sh = Math.max(1, ((ymax - ymin) / 1000) * img.naturalHeight);

  const targetRawW = isRightAngle ? sh : sw;
  const targetRawH = isRightAngle ? sw : sh;
  const maxOut = 640;
  const scale = targetRawW > maxOut ? maxOut / targetRawW : 1;

  const outW = Math.max(1, Math.round(targetRawW * scale));
  const outH = Math.max(1, Math.round(targetRawH * scale));

  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return undefined;

  ctx.save();
  if (rot === 90) {
    ctx.translate(outW, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outH, outW);
  } else if (rot === 180) {
    ctx.translate(outW, outH);
    ctx.rotate(Math.PI);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  } else if (rot === 270) {
    ctx.translate(0, outH);
    ctx.rotate(-Math.PI / 2);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outH, outW);
  } else {
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
  }
  ctx.restore();

  return canvas.toDataURL('image/jpeg', 0.9);
}

export async function extractFieldSnippetsForMembers(
  members: ExtractedPerson[],
  imageDataUrls: string[]
): Promise<Array<Partial<Record<SnippetKey, string>>>> {
  if (members.length === 0 || imageDataUrls.length === 0) {
    return members.map(() => ({}));
  }

  // Decode each source image only once so all crops complete in milliseconds
  const decodedImages = await Promise.all(
    imageDataUrls.map((url) => loadDecodedImage(url))
  );
  const canvas = document.createElement('canvas');

  return members.map((person) => {
    const snippets: Partial<Record<SnippetKey, string>> = {};
    const boxes = person.fieldBoxes;
    if (!boxes) return snippets;

    const mainIdx =
      typeof person.sourceImageIndex === 'number' &&
      person.sourceImageIndex >= 0 &&
      person.sourceImageIndex < decodedImages.length
        ? person.sourceImageIndex
        : 0;
    const mainImg = decodedImages[mainIdx];
    const rotation =
      typeof person.cardRotation === 'number' ? person.cardRotation : 0;

    if (mainImg && boxes.idNumber) {
      const url = cropBoxToDataUrl(mainImg, boxes.idNumber, rotation, canvas);
      if (url) snippets.idNumber = url;
    }

    return snippets;
  });
}
