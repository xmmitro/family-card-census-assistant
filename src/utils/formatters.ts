import {
  CensusRecord,
  ExtractedPerson,
  SnippetKey,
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

export function formatDobVariants(rawDate: string): DobVariants | null {
  const normalized = toEnglishDigits(rawDate).trim();
  const isoMatch = normalized.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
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

  return null;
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
  maxDimension = 2048,
  quality = 0.9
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
    person.gender,
    person.fatherNameBn || person.fatherNameEn,
    person.motherNameBn || person.motherNameEn,
    person.bloodGroup,
    extra?.mobile ?? '',
    person.address.replace(/[\r\n]+/g, ' '),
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
    person.gender ? `Gender: ${person.gender}` : '',
    person.fatherNameBn || person.fatherNameEn
      ? `Father: ${person.fatherNameBn || person.fatherNameEn}`
      : '',
    person.motherNameBn || person.motherNameEn
      ? `Mother: ${person.motherNameBn || person.motherNameEn}`
      : '',
    person.spouseNameBn ? `Spouse: ${person.spouseNameBn}` : '',
    person.bloodGroup ? `Blood Group: ${person.bloodGroup}` : '',
    person.birthPlace ? `Birth Place: ${person.birthPlace}` : '',
    person.address ? `Address: ${person.address}` : '',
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
    'Gender',
    'Father Name (BN)',
    'Father Name (EN)',
    'Mother Name (BN)',
    'Mother Name (EN)',
    'Spouse Name (BN)',
    'Blood Group',
    'Mobile',
    'Birth Place',
    'Address',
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
      r.gender,
      r.fatherNameBn,
      r.fatherNameEn,
      r.motherNameBn,
      r.motherNameEn,
      r.spouseNameBn,
      r.bloodGroup,
      r.mobile ? `="${r.mobile}"` : '',
      r.birthPlace,
      r.address,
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

    if (mainImg) {
      const mainKeys: Array<Exclude<SnippetKey, 'address'>> = [
        'nameEn',
        'nameBn',
        'idNumber',
        'dateOfBirth',
        'fatherName',
        'motherName',
      ];
      for (const k of mainKeys) {
        const url = cropBoxToDataUrl(mainImg, boxes[k], rotation, canvas);
        if (url) snippets[k] = url;
      }
    }

    const addrIdx =
      typeof person.addressImageIndex === 'number' &&
      person.addressImageIndex >= 0 &&
      person.addressImageIndex < decodedImages.length
        ? person.addressImageIndex
        : mainIdx;
    const addrImg = decodedImages[addrIdx];
    if (addrImg && boxes.address) {
      const addrRot =
        typeof person.addressRotation === 'number'
          ? person.addressRotation
          : addrIdx === mainIdx
            ? rotation
            : 0;
      const addrUrl = cropBoxToDataUrl(
        addrImg,
        boxes.address,
        addrRot,
        canvas
      );
      if (addrUrl) snippets.address = addrUrl;
    }

    return snippets;
  });
}
