import { CroppedPortalPhoto, PortalPhotoKind } from '../types';

export interface CropBoxNormalized {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
}

export const DEFAULT_MAX_PORTAL_BYTES = 200 * 1024; // 200 KB
export const PASSPORT_ASPECT_RATIO = 35 / 45; // 35mm x 45mm standard passport ratio

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode image for cropping.'));
    img.src = src;
  });
}

function canvasToJpegBlob(
  canvas: HTMLCanvasElement,
  quality: number
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode JPEG image.'));
          return;
        }
        resolve(blob);
      },
      'image/jpeg',
      quality
    );
  });
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read compressed blob.'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
}

function whitenSignaturePaper(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;
  const hist = new Uint32Array(256);
  let sampleCount = 0;

  // Stride by 2 pixels for instant luminance histogram of paper background
  for (let i = 0; i < data.length; i += 8) {
    const lum = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
    hist[lum]++;
    sampleCount++;
  }

  if (sampleCount === 0) return;

  // Estimate paper brightness around 75th percentile
  const target = Math.floor(sampleCount * 0.75);
  let cumulative = 0;
  let bgLum = 210;
  for (let l = 0; l < 256; l++) {
    cumulative += hist[l];
    if (cumulative >= target) {
      bgLum = l;
      break;
    }
  }

  const whiteCut = Math.max(135, Math.min(234, Math.round(bgLum * 0.86)));
  const blackCut = Math.max(40, Math.round(whiteCut * 0.52));
  const span = Math.max(1, whiteCut - blackCut);

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = (77 * r + 150 * g + 29 * b) >> 8;

    if (lum >= whiteCut) {
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
    } else if (lum > blackCut) {
      const t = (lum - blackCut) / span;
      const blend = t * t; // Keep ink crisp while smoothly fading paper grain
      data[i] = Math.round(r + (255 - r) * blend);
      data[i + 1] = Math.round(g + (255 - g) * blend);
      data[i + 2] = Math.round(b + (255 - b) * blend);
    } else {
      // Slightly deepen dark ink strokes for crisp portal readability
      data[i] = Math.round(r * 0.85);
      data[i + 1] = Math.round(g * 0.85);
      data[i + 2] = Math.round(b * 0.85);
    }
  }

  ctx.putImageData(imageData, 0, 0);
}

export async function cropAndCompressPortalPhoto(options: {
  sourceDataUrl: string;
  crop: CropBoxNormalized;
  kind: PortalPhotoKind;
  maxBytes?: number;
  sourceImageId?: string;
  cleanSignatureBackground?: boolean;
}): Promise<CroppedPortalPhoto> {
  const {
    sourceDataUrl,
    crop,
    kind,
    maxBytes = DEFAULT_MAX_PORTAL_BYTES,
    sourceImageId,
    cleanSignatureBackground = false,
  } = options;

  const img = await loadHtmlImage(sourceDataUrl);
  const natW = img.naturalWidth;
  const natH = img.naturalHeight;

  const clampedX = Math.max(0, Math.min(0.98, crop.x));
  const clampedY = Math.max(0, Math.min(0.98, crop.y));
  const clampedW = Math.max(0.02, Math.min(1 - clampedX, crop.width));
  const clampedH = Math.max(0.02, Math.min(1 - clampedY, crop.height));

  const sx = Math.round(clampedX * natW);
  const sy = Math.round(clampedY * natH);
  const sw = Math.max(1, Math.round(clampedW * natW));
  const sh = Math.max(1, Math.round(clampedH * natH));

  let baseW: number;
  let baseH: number;

  if (kind === 'passport') {
    // Clean high-res passport proportions (35:45), capped at 600x771 for crisp 200KB output
    const desiredW = Math.max(413, Math.min(600, sw));
    baseW = desiredW;
    baseH = Math.round(desiredW / PASSPORT_ASPECT_RATIO);
  } else {
    // Home & Signature preserve exact cropped aspect ratio, capped cleanly
    const maxSide = kind === 'signature' ? 800 : 1400;
    if (sw > maxSide || sh > maxSide) {
      const scale = sw >= sh ? maxSide / sw : maxSide / sh;
      baseW = Math.max(1, Math.round(sw * scale));
      baseH = Math.max(1, Math.round(sh * scale));
    } else {
      baseW = sw;
      baseH = sh;
    }
  }

  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context unavailable.');
  }

  let scaleFactor = 1;
  let bestBlob: Blob | null = null;
  let finalW = baseW;
  let finalH = baseH;

  for (let scaleAttempt = 0; scaleAttempt < 5; scaleAttempt++) {
    const outW = Math.max(40, Math.round(baseW * scaleFactor));
    const outH = Math.max(40, Math.round(baseH * scaleFactor));
    canvas.width = outW;
    canvas.height = outH;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);

    if (kind === 'signature' && cleanSignatureBackground) {
      whitenSignaturePaper(ctx, outW, outH);
    }

    // Fast path: check top quality first
    const highBlob = await canvasToJpegBlob(canvas, 0.92);
    if (highBlob.size <= maxBytes) {
      bestBlob = highBlob;
      finalW = outW;
      finalH = outH;
      break;
    }

    // Check minimum acceptable quality at this resolution
    const minQuality = 0.42;
    const lowBlob = await canvasToJpegBlob(canvas, minQuality);
    if (lowBlob.size <= maxBytes) {
      // Binary search for highest JPEG quality strictly <= maxBytes
      let lo = minQuality;
      let hi = 0.92;
      let winningBlob = lowBlob;

      for (let iter = 0; iter < 6; iter++) {
        const mid = (lo + hi) / 2;
        const candidate = await canvasToJpegBlob(canvas, mid);
        if (candidate.size <= maxBytes) {
          winningBlob = candidate;
          lo = mid;
        } else {
          hi = mid;
        }
      }

      bestBlob = winningBlob;
      finalW = outW;
      finalH = outH;
      break;
    }

    // Still over maxBytes even at minQuality: downscale dimensions slightly and retry
    bestBlob = lowBlob;
    finalW = outW;
    finalH = outH;
    scaleFactor *= 0.8;
  }

  if (!bestBlob) {
    throw new Error('Could not compress cropped image.');
  }

  const dataUrl = await blobToDataUrl(bestBlob);

  return {
    kind,
    dataUrl,
    bytes: bestBlob.size,
    width: finalW,
    height: finalH,
    maxBytes,
    sourceImageId,
    createdAt: new Date().toISOString(),
  };
}

export function formatBytesKb(bytes: number): string {
  const kb = bytes / 1024;
  return kb >= 100 ? `${Math.round(kb)} KB` : `${kb.toFixed(1)} KB`;
}

export function sanitizeDownloadBaseName(
  rawName: string,
  fallback = 'family_card'
): string {
  const cleaned = rawName
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

export function buildPortalPhotoBaseName(options: {
  householdCode?: string;
  leadName?: string;
}): string {
  const hh = sanitizeDownloadBaseName(options.householdCode ?? '', '');
  const name = sanitizeDownloadBaseName(options.leadName ?? '', '');
  if (hh && name) return `${hh}_${name}`.slice(0, 48);
  if (hh) return hh;
  if (name) return name;
  return 'family_card';
}

export function triggerImageDownload(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
