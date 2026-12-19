import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer } from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT =
  process.env.NODE_ENV === 'production'
    ? Number(process.env.PORT) || 3000
    : 3000;

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const PERSON_BASE_PROPERTIES = {
  documentType: {
    type: Type.STRING,
    description:
      'Detected Bangladesh document category: NID_SMART, NID_OLD, BIRTH_CERTIFICATE, or OTHER.',
  },
  nameEn: {
    type: Type.STRING,
    description:
      'Full name in English exactly as printed (empty string if absent).',
  },
  nameBn: {
    type: Type.STRING,
    description:
      'Full name in Bangla Unicode script exactly as printed (empty string if absent).',
  },
  idNumber: {
    type: Type.STRING,
    description:
      'Primary ID number: 10-digit Smart NID, 13 or 17-digit Old NID, or 17-digit Birth Registration Number. English ASCII digits 0-9 only, no spaces, NEVER camera watermarks.',
  },
  pinNumber: {
    type: Type.STRING,
    description:
      'Secondary PIN or 17-digit legacy ID if shown separately on card/barcode (English ASCII digits only, "" if absent).',
  },
  dateOfBirth: {
    type: Type.STRING,
    description:
      'Date of birth normalized strictly as YYYY-MM-DD in English ASCII digits (e.g. 1992-08-15). Empty string if unreadable.',
  },
  fatherNameBn: {
    type: Type.STRING,
    description: "Father's name in Bangla Unicode script if present.",
  },
  fatherNameEn: {
    type: Type.STRING,
    description: "Father's name in English if present.",
  },
  motherNameBn: {
    type: Type.STRING,
    description: "Mother's name in Bangla Unicode script if present.",
  },
  motherNameEn: {
    type: Type.STRING,
    description: "Mother's name in English if present.",
  },
  spouseNameBn: {
    type: Type.STRING,
    description:
      'Spouse / Husband name in Bangla if printed ("" if absent).',
  },
  suggestedRelationship: {
    type: Type.STRING,
    description:
      'Best inferred relationship within this family batch: Head, Spouse, Child, Parent, Sibling, or Other.',
  },
  confidenceNote: {
    type: Type.STRING,
    description:
      'Short note only if any field on this person was blurry, glare-obscured, or missing. "" if clear.',
  },
  sourceImageIndex: {
    type: Type.INTEGER,
    description:
      '0-based index of the uploaded image containing this person (-1 if from text only).',
  },
  cardRotation: {
    type: Type.INTEGER,
    description:
      'Clockwise degrees (0, 90, 180, or 270) needed to rotate this card upright.',
  },
};

const PERSON_BASE_REQUIRED = [
  'documentType',
  'nameEn',
  'nameBn',
  'idNumber',
  'pinNumber',
  'dateOfBirth',
  'fatherNameBn',
  'fatherNameEn',
  'motherNameBn',
  'motherNameEn',
  'spouseNameBn',
  'suggestedRelationship',
  'confidenceNote',
  'sourceImageIndex',
  'cardRotation',
];

const PERSON_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    ...PERSON_BASE_PROPERTIES,
    fieldBoxes: {
      type: Type.OBJECT,
      description:
        'Normalized [ymin, xmin, ymax, xmax] integer coordinates (0..1000 on RAW unrotated image) enclosing only the printed ID / Birth Registration number ([] if not visible).',
      properties: {
        idNumber: { type: Type.ARRAY, items: { type: Type.INTEGER } },
      },
    },
  },
  required: [...PERSON_BASE_REQUIRED, 'fieldBoxes'],
};

const EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    imageRotations: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description:
        'Clockwise degrees (0, 90, 180, or 270) to rotate each uploaded image upright.',
    },
    members: {
      type: Type.ARRAY,
      items: PERSON_SCHEMA,
      description:
        'Ordered array of every distinct person detected across the uploaded photos or text.',
    },
  },
  required: ['imageRotations', 'members'],
};

const SYSTEM_INSTRUCTION = `You are a high-precision OCR extractor for Bangladesh National IDs (Smart & Legacy NID) and Birth Certificates (জন্ম নিবন্ধন সনদ). Extract only identity, family names, ID/PIN, and DOB.

Rules:
1. NON-DOCUMENT GUARD: If an image contains only a portrait/human photo, signature, or house/home photo with NO NID card or Birth Certificate text, immediately return {"imageRotations":[0],"members":[]}.
2. MULTI-CARD: Extract every distinct person into "members" in top-to-bottom / photo order. Merge front + back barcode PIN of the same person into one object. Set sourceImageIndex (0-based) accurately for each person.
3. NOISE GUARD: Ignore camera date/time watermarks (e.g. "2026/11/21 08:21") — never append them to idNumber. Smart NID = 10 digits; Old NID = 13 or 17 digits; Birth Reg = 17 digits.
4. ACCURACY: Never guess or transliterate missing text — leave unprinted fields as "". Convert Bangla numerals (০১২৩৪৫৬৭৮৯) in idNumber, pinNumber, and dateOfBirth to ASCII 0-9. Normalize dateOfBirth strictly to YYYY-MM-DD. Preserve Bangla Unicode faithfully, and always use Bangla Bisarga "ঃ" (e.g. "মোছাঃ", "মোঃ")—never ASCII colon ":"—in Bangla name prefixes.
5. LABELS: "পিতা" = Father, "মাতা" = Mother, "স্বামী" = Husband/Spouse. Cross-check parent/spouse names to infer suggestedRelationship.
6. ORIENTATION & ID BOX: Set imageRotations and cardRotation (0=upright, 90=top on LEFT, 180=upside-down, 270=top on RIGHT). In fieldBoxes, provide only the tight [ymin, xmin, ymax, xmax] (0..1000) on the RAW unrotated image for idNumber (NID No / Birth Registration Number).`;

const FAST_SYSTEM_INSTRUCTION = `Extract every distinct person from these Bangladesh NID card(s) or Birth Certificate(s) as JSON:
{"imageRotations":[0],"members":[{"documentType":"NID_SMART|NID_OLD|BIRTH_CERTIFICATE|OTHER","nameEn":"","nameBn":"","idNumber":"","pinNumber":"","dateOfBirth":"YYYY-MM-DD","fatherNameBn":"","fatherNameEn":"","motherNameBn":"","motherNameEn":"","spouseNameBn":"","suggestedRelationship":"Head|Spouse|Child|Parent|Sibling|Other","confidenceNote":"","sourceImageIndex":0,"cardRotation":0}]}
Rules: If image is only a portrait, signature, or house photo with no NID/Birth Cert, return {"imageRotations":[0],"members":[]}. Ignore camera date/time watermarks. Convert Bangla digits (০-৯) to ASCII 0-9 in idNumber, pinNumber, dateOfBirth. Use Bangla Bisarga "ঃ" (e.g. "মোছাঃ", "মোঃ") instead of ":" in Bangla name prefixes. Leave unprinted fields as "".`;

interface ExtractRequestBody {
  images?: Array<{ data: string; mimeType: string }>;
  rawText?: string;
  docTypeHint?: 'auto' | 'nid' | 'birth_certificate';
}

type ExtractionModelName = 'gemini-3.1-flash-lite' | 'gemini-4-hydrogen';

// Cooldown timestamps to avoid hammering a model returning 429 quota errors
let flashLiteCooldownUntil = 0;
let hydrogenCooldownUntil = 0;

function strVal(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function numOr(v: unknown, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

const BN_DIGIT_MAP: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function toAsciiDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => BN_DIGIT_MAP[ch] ?? ch);
}

function extractBirthYear(rawDob: string): string | null {
  const s = toAsciiDigits(rawDob).trim();
  const iso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (iso) {
    const y = Number(iso[1]);
    if (y >= 1900 && y <= new Date().getFullYear()) return iso[1];
  }
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (dmy) {
    const y = Number(dmy[3]);
    if (y >= 1900 && y <= new Date().getFullYear()) return dmy[3];
  }
  const txt = s.match(/^\d{1,2}[\s-]+[A-Za-z]+[\s,-]+(\d{4})$/);
  if (txt) {
    const y = Number(txt[1]);
    if (y >= 1900 && y <= new Date().getFullYear()) return txt[1];
  }
  return null;
}

function normalizeBanglaName(v: unknown): string {
  return strVal(v).replace(/([\u0980-\u09FF])\s*[:：∶]/g, '$1ঃ');
}

function normalizeMember(m: Record<string, unknown>) {
  let documentType = strVal(m.documentType) || 'OTHER';
  let idNumber = strVal(m.idNumber);
  const dateOfBirth = strVal(m.dateOfBirth);

  const idDigits = toAsciiDigits(idNumber).replace(/[^\d]/g, '');
  if (documentType !== 'BIRTH_CERTIFICATE' && idDigits.length === 13) {
    const birthYear = extractBirthYear(dateOfBirth);
    if (birthYear) {
      idNumber = `${birthYear}${idDigits}`;
      if (documentType === 'NID_SMART' || documentType === 'OTHER') {
        documentType = 'NID_OLD';
      }
    }
  }

  return {
    documentType,
    nameEn: strVal(m.nameEn),
    nameBn: normalizeBanglaName(m.nameBn),
    idNumber,
    pinNumber: strVal(m.pinNumber),
    dateOfBirth,
    fatherNameBn: normalizeBanglaName(m.fatherNameBn),
    fatherNameEn: strVal(m.fatherNameEn),
    motherNameBn: normalizeBanglaName(m.motherNameBn),
    motherNameEn: strVal(m.motherNameEn),
    spouseNameBn: normalizeBanglaName(m.spouseNameBn),
    suggestedRelationship: strVal(m.suggestedRelationship) || 'Other',
    confidenceNote: strVal(m.confidenceNote),
    sourceImageIndex: numOr(m.sourceImageIndex, 0),
    cardRotation: numOr(m.cardRotation, 0),
    fieldBoxes:
      typeof m.fieldBoxes === 'object' && m.fieldBoxes !== null
        ? m.fieldBoxes
        : undefined,
  };
}

function normalizeRotations(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((deg) => {
    const n = Number(deg);
    return n === 90 || n === 180 || n === 270 ? n : 0;
  });
}

/**
 * Incrementally parses `"imageRotations"` and each completed `{...}` object
 * inside `"members": [ ... ]` as JSON chunks arrive from Gemini.
 */
class IncrementalExtractionParser {
  private buffer = '';
  private rotationsEmitted = false;
  private imageRotations: number[] = [];
  private emittedMemberCount = 0;

  private inMembersArray = false;
  private membersArrayDone = false;
  private cursor = 0;
  private inString = false;
  private escapeNext = false;
  private objStart = -1;
  private braceDepth = 0;
  private bracketDepth = 0;

  private readonly onRotations: (rotations: number[]) => void;
  private readonly onMember: (
    member: ReturnType<typeof normalizeMember>
  ) => void;

  constructor(
    onRotations: (rotations: number[]) => void,
    onMember: (member: ReturnType<typeof normalizeMember>) => void
  ) {
    this.onRotations = onRotations;
    this.onMember = onMember;
  }

  getRotations(): number[] {
    return this.imageRotations;
  }

  getEmittedCount(): number {
    return this.emittedMemberCount;
  }

  push(chunkText: string): void {
    if (!chunkText) return;
    this.buffer += chunkText;

    if (!this.rotationsEmitted) {
      const rotMatch = this.buffer.match(/"imageRotations"\s*:\s*(\[[^\]]*\])/);
      if (rotMatch) {
        try {
          const parsedRot = JSON.parse(rotMatch[1]);
          this.imageRotations = normalizeRotations(parsedRot);
          this.rotationsEmitted = true;
          this.onRotations(this.imageRotations);
        } catch {
          // Wait for complete array
        }
      }
    }

    if (!this.inMembersArray && !this.membersArrayDone) {
      const membersKeyMatch = this.buffer.match(/"members"\s*:\s*\[/);
      if (membersKeyMatch && membersKeyMatch.index !== undefined) {
        this.inMembersArray = true;
        this.cursor = membersKeyMatch.index + membersKeyMatch[0].length;
        this.inString = false;
        this.escapeNext = false;
        this.objStart = -1;
        this.braceDepth = 0;
        this.bracketDepth = 0;
      }
    }

    if (!this.inMembersArray || this.membersArrayDone) return;

    for (let i = this.cursor; i < this.buffer.length; i++) {
      const ch = this.buffer[i];

      if (this.inString) {
        if (this.escapeNext) {
          this.escapeNext = false;
        } else if (ch === '\\') {
          this.escapeNext = true;
        } else if (ch === '"') {
          this.inString = false;
        }
        continue;
      }

      if (ch === '"') {
        this.inString = true;
        continue;
      }

      if (this.braceDepth === 0) {
        if (ch === '{') {
          this.objStart = i;
          this.braceDepth = 1;
        } else if (ch === '[') {
          this.bracketDepth++;
        } else if (ch === ']') {
          if (this.bracketDepth === 0) {
            this.membersArrayDone = true;
            this.cursor = i + 1;
            return;
          }
          this.bracketDepth--;
        }
      } else {
        if (ch === '{') {
          this.braceDepth++;
        } else if (ch === '}') {
          this.braceDepth--;
          if (this.braceDepth === 0 && this.objStart >= 0) {
            const objSlice = this.buffer.slice(this.objStart, i + 1);
            this.objStart = -1;
            try {
              const parsed = JSON.parse(objSlice);
              if (typeof parsed === 'object' && parsed !== null) {
                this.emittedMemberCount++;
                this.onMember(normalizeMember(parsed as Record<string, unknown>));
              }
            } catch {
              // Skip malformed object slice; final pass will recover if valid
            }
          }
        }
      }
    }

    this.cursor = this.buffer.length;
  }

  finalize(): void {
    const clean = this.buffer
      .trim()
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!clean) return;
    try {
      const parsed = JSON.parse(clean) as {
        imageRotations?: unknown[];
        members?: unknown[];
      };
      if (!this.rotationsEmitted && Array.isArray(parsed?.imageRotations)) {
        this.imageRotations = normalizeRotations(parsed.imageRotations);
        this.rotationsEmitted = true;
        this.onRotations(this.imageRotations);
      }
      if (Array.isArray(parsed?.members)) {
        const remaining = parsed.members.slice(this.emittedMemberCount);
        for (const raw of remaining) {
          if (typeof raw === 'object' && raw !== null) {
            this.emittedMemberCount++;
            this.onMember(normalizeMember(raw as Record<string, unknown>));
          }
        }
      }
    } catch {
      // Partial buffer already emitted completed members
    }
  }
}

async function callExtractionModel(
  model: ExtractionModelName,
  parts: Array<{ inlineData?: { data: string; mimeType: string }; text?: string }>,
  timeoutMs: number,
  fastMode = false,
  onChunkText?: (chunk: string) => void
): Promise<{ text: string }> {
  const controller = new AbortController();
  const effectiveTimeout = Math.max(8000, timeoutMs);
  const timer = setTimeout(() => {
    controller.abort(
      new DOMException(`Model timed out after ${effectiveTimeout}ms`, 'TimeoutError')
    );
  }, effectiveTimeout);

  try {
    const config: Record<string, unknown> = {
      systemInstruction: fastMode ? FAST_SYSTEM_INSTRUCTION : SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      abortSignal: controller.signal,
    };

    if (model === 'gemini-4-hydrogen') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
    }
    if (!fastMode) {
      config.responseSchema = EXTRACTION_SCHEMA;
    }

    const stream = await ai.models.generateContentStream({
      model,
      contents: { parts },
      config,
    });

    let fullText = '';
    for await (const chunk of stream) {
      if (controller.signal.aborted) {
        throw controller.signal.reason ?? new DOMException('Aborted', 'TimeoutError');
      }
      if (chunk.text) {
        fullText += chunk.text;
        onChunkText?.(chunk.text);
      }
    }

    return { text: fullText };
  } finally {
    clearTimeout(timer);
  }
}

function getHttpStatus(err: unknown): number {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    const num = Number((err as { status?: number }).status);
    if (Number.isFinite(num) && num > 0) return num;
  }
  const name = err instanceof Error ? err.name : '';
  if (name === 'TimeoutError' || name === 'AbortError') {
    return 504;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return 429;
  }
  if (msg.includes('"code":503') || msg.includes('UNAVAILABLE')) {
    return 503;
  }
  if (
    msg.includes('"code":504') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('timed out') ||
    msg.includes('aborted')
  ) {
    return 504;
  }
  if (msg.includes('"code":500') || msg.includes('INTERNAL')) {
    return 500;
  }
  return 0;
}

function safeApiHttpStatus(status: number): number {
  if (!Number.isFinite(status) || status < 400 || status > 599) return 500;
  // Nginx proxy_intercept_errors replaces 403/502/503/504 with HTML pages; map them to 500 so JSON reaches the client
  if (status === 403 || status === 502 || status === 503 || status === 504) {
    return 500;
  }
  return status;
}

function buildActiveModels(): ExtractionModelName[] {
  const now = Date.now();
  const ordered: ExtractionModelName[] = [];
  if (now >= flashLiteCooldownUntil) ordered.push('gemini-3.1-flash-lite');
  if (now >= hydrogenCooldownUntil) ordered.push('gemini-4-hydrogen');
  if (ordered.length === 0) {
    return ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];
  }
  return ordered;
}

function formatExtractionError(err: unknown): {
  status: number;
  httpStatus: number;
  message: string;
} {
  const status = getHttpStatus(err) || 500;
  const attemptLog =
    err instanceof Error && 'attemptLog' in err
      ? (err as Error & { attemptLog?: string[] }).attemptLog
      : undefined;
  const attemptSuffix =
    attemptLog && attemptLog.length > 0 ? ` (${attemptLog.join(', ')})` : '';
  const hadQuota429 = Boolean(
    attemptLog?.some((entry) => entry.includes(':429'))
  );

  if (status === 429) {
    return {
      status: 429,
      httpStatus: 429,
      message:
        'Free-tier API quota reached. Wait a moment and tap Retry Unfinished, batch 3–4 cards in one photo, or attach a billing-enabled Gemini API key in Settings > Secrets.',
    };
  }
  if (status === 503) {
    return {
      status: 503,
      httpStatus: 500,
      message: hadQuota429
        ? `Primary free-tier quota is exhausted (429) and the fallback model is temporarily busy (503)${attemptSuffix}. Wait a moment and tap Retry Unfinished.`
        : `Gemini AI is temporarily experiencing high demand${attemptSuffix}. Wait a few seconds and tap Retry Unfinished.`,
    };
  }
  if (status === 504) {
    return {
      status: 504,
      httpStatus: 500,
      message: hadQuota429
        ? `API quota is exhausted (429) and the fallback model timed out${attemptSuffix}. Wait a moment and tap Retry Unfinished.`
        : `Extraction timed out due to slow network or model response${attemptSuffix}. Tap Retry Unfinished to try again.`,
    };
  }
  const message =
    err instanceof Error ? err.message : 'Failed to extract document fields.';
  return { status, httpStatus: safeApiHttpStatus(status), message };
}

function buildPromptParts(body: ExtractRequestBody) {
  const { images = [], rawText = '', docTypeHint = 'auto' } = body;
  const parts: Array<{
    inlineData?: { data: string; mimeType: string };
    text?: string;
  }> = [];

  for (const img of images.slice(0, 8)) {
    if (img?.data && img?.mimeType) {
      const base64Clean = img.data.includes(',')
        ? img.data.split(',')[1]
        : img.data;
      parts.push({
        inlineData: {
          mimeType: img.mimeType,
          data: base64Clean,
        },
      });
    }
  }

  const hintText =
    docTypeHint === 'nid'
      ? 'Document hint: Bangladesh National IDs (NID / Smart Cards).'
      : docTypeHint === 'birth_certificate'
        ? 'Document hint: Bangladesh Birth Registration Certificates (জন্ম নিবন্ধন সনদ).'
        : 'Document hint: Auto-detect Bangladesh NIDs or Birth Certificates.';

  const promptSegments = [
    hintText,
    images.length > 1
      ? `There are ${Math.min(8, images.length)} images in order (index 0 to ${Math.min(8, images.length) - 1}). Detect every distinct person across them, merge front/back of the same person, and set imageRotations (length ${Math.min(8, images.length)}) and each person's sourceImageIndex.`
      : 'Detect every distinct person across the provided image/text and return them in the "members" array.',
  ];
  if (rawText.trim()) {
    promptSegments.push(`Pasted text / barcode content:\n${rawText.trim()}`);
  }

  parts.push({ text: promptSegments.join('\n\n') });
  return parts;
}

async function generateWithRetry(
  parts: Array<{ inlineData?: { data: string; mimeType: string }; text?: string }>,
  streamCallbacks?: {
    onRotations: (rotations: number[]) => void;
    onMember: (member: ReturnType<typeof normalizeMember>) => void;
  }
): Promise<{ text: string; parser?: IncrementalExtractionParser }> {
  const models = buildActiveModels();

  // Stay under typical 60s reverse-proxy timeout so we always return cleanly
  const totalBudgetMs = 48_000;
  const startedAt = Date.now();
  const attemptLog: string[] = [];
  let lastError: unknown;

  for (const model of models) {
    const maxAttempts = model === 'gemini-3.1-flash-lite' ? 2 : 1;
    let fastMode = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const elapsed = Date.now() - startedAt;
      const remaining = totalBudgetMs - elapsed;
      if (remaining < 8000) {
        break;
      }

      const attemptTimeout =
        model === 'gemini-3.1-flash-lite'
          ? Math.min(fastMode ? 18_000 : 20_000, remaining)
          : Math.min(22_000, remaining);

      const attemptStart = Date.now();
      const parser = streamCallbacks
        ? new IncrementalExtractionParser(
            streamCallbacks.onRotations,
            streamCallbacks.onMember
          )
        : undefined;

      try {
        const res = await callExtractionModel(
          model,
          parts,
          attemptTimeout,
          fastMode,
          parser ? (chunk) => parser.push(chunk) : undefined
        );
        parser?.finalize();
        return { text: res.text, parser };
      } catch (err: unknown) {
        lastError = err;
        const status = getHttpStatus(err);
        const tookSec = Math.max(
          1,
          Math.round((Date.now() - attemptStart) / 1000)
        );
        attemptLog.push(
          `${model}${fastMode ? '-fast' : ''}:${status || 'ERR'}/${tookSec}s`
        );

        // If partial members were already streamed out, do not silently switch models and duplicate them
        if (parser && parser.getEmittedCount() > 0) {
          if (err instanceof Error) {
            (err as Error & { attemptLog?: string[] }).attemptLog = attemptLog;
          }
          throw err;
        }

        if (status === 429) {
          if (model === 'gemini-3.1-flash-lite') {
            flashLiteCooldownUntil = Date.now() + 60_000;
          } else if (model === 'gemini-4-hydrogen') {
            hydrogenCooldownUntil = Date.now() + 90_000;
          }
          break;
        }

        if (status === 504 || status === 503 || status >= 500) {
          const leftAfterErr = totalBudgetMs - (Date.now() - startedAt);
          if (
            model === 'gemini-3.1-flash-lite' &&
            attempt + 1 < maxAttempts &&
            leftAfterErr >= 10_000
          ) {
            if (status === 504) {
              fastMode = true;
            } else {
              await new Promise((resolve) =>
                setTimeout(resolve, 450 * (attempt + 1))
              );
            }
            continue;
          }
          break;
        }

        throw err;
      }
    }
  }

  console.warn('Extraction upstream unavailable:', attemptLog.join(', '));
  if (lastError instanceof Error) {
    (lastError as Error & { attemptLog?: string[] }).attemptLog = attemptLog;
  }
  throw lastError;
}

async function startServer() {
  const app = express();
  const httpServer = createServer(app);
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/extract/stream', async (req: Request, res: Response) => {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(500).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
      });
    }

    const body = (req.body ?? {}) as ExtractRequestBody;
    const { images = [], rawText = '' } = body;
    if (images.length === 0 && !rawText.trim()) {
      return res.status(400).json({
        error:
          'Please capture or upload at least one document photo, or paste card text.',
      });
    }

    res.status(200);
    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (event: Record<string, unknown>) => {
      if (!res.writableEnded) {
        res.write(`${JSON.stringify(event)}\n`);
      }
    };

    let emittedCount = 0;
    let latestRotations: number[] = [];

    try {
      const parts = buildPromptParts(body);
      const { parser } = await generateWithRetry(parts, {
        onRotations: (rotations) => {
          latestRotations = rotations;
          writeEvent({ type: 'rotations', imageRotations: rotations });
        },
        onMember: (member) => {
          emittedCount++;
          writeEvent({ type: 'member', member });
        },
      });

      writeEvent({
        type: 'done',
        imageRotations: parser?.getRotations() ?? latestRotations,
        memberCount: emittedCount,
      });
      res.end();
    } catch (err: unknown) {
      const { status, message } = formatExtractionError(err);
      if (status === 429 || status === 503 || status === 504) {
        console.warn('Stream extraction deferred by upstream API:', status);
      } else {
        console.error('Stream extraction error:', err);
      }
      writeEvent({
        type: 'error',
        status,
        error: message,
        partialCount: emittedCount,
      });
      res.end();
    }
  });

  app.post('/api/extract', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const body = (req.body ?? {}) as ExtractRequestBody;
      const { images = [], rawText = '' } = body;

      if (images.length === 0 && !rawText.trim()) {
        return res.status(400).json({
          error:
            'Please capture or upload at least one document photo, or paste card text.',
        });
      }

      const parts = buildPromptParts(body);
      const response = await generateWithRetry(parts);
      const rawTextOut = (response.text ?? '{"imageRotations":[],"members":[]}')
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();
      const parsed = JSON.parse(rawTextOut) as {
        imageRotations?: unknown[];
        members?: unknown[];
      };
      const rawMembers = Array.isArray(parsed?.members) ? parsed.members : [];
      const members = rawMembers
        .filter((m): m is Record<string, unknown> => typeof m === 'object' && m !== null)
        .map((m) => normalizeMember(m));
      const imageRotations = normalizeRotations(parsed?.imageRotations);

      return res.json({ members, imageRotations });
    } catch (err: unknown) {
      const { status, httpStatus, message } = formatExtractionError(err);
      if (status === 429 || status === 503 || status === 504) {
        console.warn('Extraction deferred by upstream API:', status);
      } else {
        console.error('Extraction error:', err);
      }
      return res.status(httpStatus).json({ error: message });
    }
  });

  app.all(['/api/extract', '/api/extract/stream'], (_req: Request, res: Response) => {
    res.status(405).json({ error: 'Method not allowed. Use POST.' });
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      const rawStatus =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status) || 500
          : 500;
      const message =
        err instanceof Error ? err.message : 'Internal server error.';
      res.status(safeApiHttpStatus(rawStatus)).json({ error: message });
      return;
    }
    next(err);
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr:
          process.env.DISABLE_HMR === 'true'
            ? false
            : { server: httpServer },
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`FamilyCard Scan & Copy server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
  
