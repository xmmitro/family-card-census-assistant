import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ImageSlot } from '../types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

const OCR_MAX_DIMENSION = 1024;
const CROP_SOURCE_MAX_DIMENSION = 1800;
const MAX_CACHED_PDFS = 2;

interface CachedPdfEntry {
  loadingTask: PDFDocumentLoadingTask;
  pdf: PDFDocumentProxy;
}

const pdfDocCache = new Map<string, CachedPdfEntry>();

function cachePdfDocument(
  cacheId: string,
  loadingTask: PDFDocumentLoadingTask,
  pdf: PDFDocumentProxy
): void {
  pdfDocCache.set(cacheId, { loadingTask, pdf });
  while (pdfDocCache.size > MAX_CACHED_PDFS) {
    const oldestKey = pdfDocCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = pdfDocCache.get(oldestKey);
    pdfDocCache.delete(oldestKey);
    if (oldest) {
      void oldest.loadingTask.destroy().catch(() => {});
    }
  }
}

function downscaleCanvasToDataUrl(
  sourceCanvas: HTMLCanvasElement,
  maxDimension: number,
  quality: number
): string {
  const { width, height } = sourceCanvas;
  if (width <= maxDimension && height <= maxDimension) {
    return sourceCanvas.toDataURL('image/jpeg', quality);
  }
  const scale =
    width >= height ? maxDimension / width : maxDimension / height;
  const targetW = Math.max(1, Math.round(width * scale));
  const targetH = Math.max(1, Math.round(height * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    return sourceCanvas.toDataURL('image/jpeg', quality);
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(sourceCanvas, 0, 0, targetW, targetH);
  return outCanvas.toDataURL('image/jpeg', quality);
}

async function renderPdfPageToJpeg(
  pdf: PDFDocumentProxy,
  pageNum: number,
  maxDimension: number,
  quality: number
): Promise<string> {
  const page = await pdf.getPage(pageNum);
  try {
    const baseViewport = page.getViewport({ scale: 1 });
    const maxBaseSide = Math.max(baseViewport.width, baseViewport.height);
    const targetScale = Math.min(
      maxDimension >= 1500 ? 2.6 : 1.9,
      Math.max(0.8, maxDimension / Math.max(1, maxBaseSide))
    );
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewport.width));
    canvas.height = Math.max(1, Math.round(viewport.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context unavailable for PDF rendering.');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({
      canvas,
      canvasContext: ctx,
      viewport,
    }).promise;

    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    page.cleanup();
  }
}

export async function renderPdfToImageSlots(
  file: File,
  maxPages = 24,
  onProgress?: (rendered: number, total: number) => void
): Promise<ImageSlot[]> {
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
  });
  const pdf = await loadingTask.promise;
  const pdfCacheId = `pdf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  cachePdfDocument(pdfCacheId, loadingTask, pdf);

  const totalToRender = Math.min(pdf.numPages, maxPages);
  const results: Array<ImageSlot | null> = new Array(totalToRender).fill(null);
  let completed = 0;
  let nextPage = 1;

  // Render at OCR resolution (1024px) upfront for ~4x faster PDF import;
  // high-res 1800px crop source is rendered on demand only for pages the user crops.
  const renderPage = async (pageNum: number) => {
    const ocrData = await renderPdfPageToJpeg(
      pdf,
      pageNum,
      OCR_MAX_DIMENSION,
      0.75
    );

    results[pageNum - 1] = {
      id: `${Date.now()}-pdf-p${pageNum}-${Math.random()
        .toString(36)
        .slice(2, 6)}`,
      data: ocrData,
      pdfCacheId,
      pdfPageNumber: pageNum,
      mimeType: 'image/jpeg',
      label: `PDF p.${pageNum}`,
      scanStatus: 'pending',
    };
    completed++;
    onProgress?.(completed, totalToRender);
  };

  const workerCount = Math.min(4, totalToRender);
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const pageNum = nextPage++;
      if (pageNum > totalToRender) break;
      await renderPage(pageNum);
    }
  });

  await Promise.all(workers);
  return results.filter((item): item is ImageSlot => item !== null);
}

export async function resolveHighResCropSource(slot: {
  data: string;
  cropSourceData?: string;
  pdfCacheId?: string;
  pdfPageNumber?: number;
}): Promise<string> {
  if (slot.cropSourceData && slot.cropSourceData !== slot.data) {
    return slot.cropSourceData;
  }
  if (slot.pdfCacheId && slot.pdfPageNumber) {
    const cached = pdfDocCache.get(slot.pdfCacheId);
    if (cached) {
      try {
        return await renderPdfPageToJpeg(
          cached.pdf,
          slot.pdfPageNumber,
          CROP_SOURCE_MAX_DIMENSION,
          0.9
        );
      } catch {
        // Fallback to standard dataUrl below
      }
    }
  }
  return slot.cropSourceData || slot.data;
}

export async function readImageWithCropSource(
  file: File
): Promise<{ data: string; cropSourceData: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () =>
        reject(new Error('Unsupported or corrupted image file.'));
      img.onload = () => {
        const { naturalWidth: w, naturalHeight: h } = img;
        const hiScale =
          w > CROP_SOURCE_MAX_DIMENSION || h > CROP_SOURCE_MAX_DIMENSION
            ? Math.min(
                CROP_SOURCE_MAX_DIMENSION / w,
                CROP_SOURCE_MAX_DIMENSION / h
              )
            : 1;

        const hiCanvas = document.createElement('canvas');
        hiCanvas.width = Math.max(1, Math.round(w * hiScale));
        hiCanvas.height = Math.max(1, Math.round(h * hiScale));
        const hiCtx = hiCanvas.getContext('2d');
        if (!hiCtx) {
          const fallback = String(reader.result);
          resolve({
            data: fallback,
            cropSourceData: fallback,
            mimeType: file.type || 'image/jpeg',
          });
          return;
        }
        hiCtx.fillStyle = '#ffffff';
        hiCtx.fillRect(0, 0, hiCanvas.width, hiCanvas.height);
        hiCtx.drawImage(img, 0, 0, hiCanvas.width, hiCanvas.height);

        const cropSourceData = hiCanvas.toDataURL('image/jpeg', 0.92);
        const ocrData = downscaleCanvasToDataUrl(
          hiCanvas,
          OCR_MAX_DIMENSION,
          0.75
        );
        resolve({
          data: ocrData,
          cropSourceData,
          mimeType: 'image/jpeg',
        });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
