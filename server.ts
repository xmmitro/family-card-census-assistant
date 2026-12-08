import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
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
1. MULTI-CARD: Extract every distinct person into "members" in top-to-bottom / photo order. Merge front + back barcode PIN of the same person into one object.
2. NOISE GUARD: Ignore camera date/time watermarks (e.g. "2026/11/21 08:21") — never append them to idNumber. Smart NID = 10 digits; Old NID = 13 or 17 digits; Birth Reg = 17 digits.
3. ACCURACY: Never guess or transliterate missing text — leave unprinted fields as "". Convert Bangla numerals (০১২৩৪৫৬৭৮৯) in idNumber, pinNumber, and dateOfBirth to ASCII 0-9. Normalize dateOfBirth strictly to YYYY-MM-DD. Preserve Bangla Unicode faithfully.
4. LABELS: "পিতা" = Father, "মাতা" = Mother, "স্বামী" = Husband/Spouse. Cross-check parent/spouse names to infer suggestedRelationship.
5. ORIENTATION & ID BOX: Set imageRotations and cardRotation (0=upright, 90=top on LEFT, 180=upside-down, 270=top on RIGHT). In fieldBoxes, provide only the tight [ymin, xmin, ymax, xmax] (0..1000) on the RAW unrotated image for idNumber (NID No / Birth Registration Number).`;

const FAST_SYSTEM_INSTRUCTION = `Extract every distinct person from these Bangladesh NID card(s) or Birth Certificate(s) as JSON:
{"imageRotations":[0],"members":[{"documentType":"NID_SMART|NID_OLD|BIRTH_CERTIFICATE|OTHER","nameEn":"","nameBn":"","idNumber":"","pinNumber":"","dateOfBirth":"YYYY-MM-DD","fatherNameBn":"","fatherNameEn":"","motherNameBn":"","motherNameEn":"","spouseNameBn":"","suggestedRelationship":"Head|Spouse|Child|Parent|Sibling|Other","confidenceNote":""}]}
Rules: Ignore camera date/time watermarks. Convert Bangla digits (০-৯) to ASCII 0-9 in idNumber, pinNumber, dateOfBirth. Leave unprinted fields as "".`;

interface ExtractRequestBody {
  images?: Array<{ data: string; mimeType: string }>;
  rawText?: string;
  docTypeHint?: 'auto' | 'nid' | 'birth_certificate';
}

// Cooldown timestamp to avoid repeatedly hammering gemini-4-hydrogen when its quota returns 429
let hydrogenCooldownUntil = 0;

async function callExtractionModel(
  model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite',
  parts: Array<{ inlineData?: { data: string; mimeType: string }; text?: string }>,
  timeoutMs: number,
  fastMode = false
): Promise<{ text: string }> {
  const controller = new AbortController();
  const effectiveTimeout = Math.max(8000, timeoutMs);
  const timer = setTimeout(() => {
    controller.abort(new DOMException(`Model timed out after ${effectiveTimeout}ms`, 'TimeoutError'));
  }, effectiveTimeout);

  try {
    const config: Record<string, unknown> = {
      systemInstruction: fastMode ? FAST_SYSTEM_INSTRUCTION : SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      abortSignal: controller.signal,
    };

    if (model === 'gemini-4-hydrogen') {
      config.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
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

async function generateWithRetry(
  parts: Array<{ inlineData?: { data: string; mimeType: string }; text?: string }>
): Promise<{ text: string }> {
  const now = Date.now();
  const models: Array<'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'> =
    now < hydrogenCooldownUntil
      ? ['gemini-3.1-flash-lite']
      : ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];

  // Stay under typical 60s reverse-proxy timeout so we always return JSON
  const totalBudgetMs = 54_000;
  const startedAt = Date.now();
  const attemptLog: string[] = [];
  let lastError: unknown;

  for (const model of models) {
    const maxAttempts = model === 'gemini-3.1-flash-lite' ? 3 : 1;
    let fastMode = false;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const elapsed = Date.now() - startedAt;
      const remaining = totalBudgetMs - elapsed;
      if (remaining < 8000) {
        break;
      }

      const attemptTimeout =
        model === 'gemini-4-hydrogen'
          ? Math.min(22_000, remaining)
          : Math.min(fastMode ? 24_000 : 28_000, remaining);

      const attemptStart = Date.now();
      try {
        return await callExtractionModel(
          model,
          parts,
          attemptTimeout,
          fastMode
        );
      } catch (err: unknown) {
        lastError = err;
        const status = getHttpStatus(err);
        const tookSec = Math.max(1, Math.round((Date.now() - attemptStart) / 1000));
        attemptLog.push(
          `${model}${fastMode ? '-fast' : ''}:${status || 'ERR'}/${tookSec}s`
        );

        if (status === 429) {
          if (model === 'gemini-4-hydrogen') {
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
              // Switch to schema-free lightweight prompt on retry
              fastMode = true;
            } else {
              await new Promise((resolve) =>
                setTimeout(resolve, 600 * (attempt + 1))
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
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/extract', async (req: Request, res: Response) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          error: 'GEMINI_API_KEY is not configured on the server.',
        });
      }

      const { images = [], rawText = '', docTypeHint = 'auto' } =
        (req.body ?? {}) as ExtractRequestBody;

      if (images.length === 0 && !rawText.trim()) {
        return res.status(400).json({
          error: 'Please capture or upload at least one document photo, or paste card text.',
        });
      }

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
        'Detect every distinct person across the provided images/text and return them in the "members" array.',
      ];
      if (rawText.trim()) {
        promptSegments.push(`Pasted text / barcode content:\n${rawText.trim()}`);
      }

      parts.push({ text: promptSegments.join('\n\n') });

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
      const str = (v: unknown) => (typeof v === 'string' ? v : '');
      const numOr = (v: unknown, fallback: number) => {
        const n = Number(v);
        return Number.isFinite(n) ? n : fallback;
      };
      const members = rawMembers
        .filter((m): m is Record<string, unknown> => typeof m === 'object' && m !== null)
        .map((m) => ({
          documentType: str(m.documentType) || 'OTHER',
          nameEn: str(m.nameEn),
          nameBn: str(m.nameBn),
          idNumber: str(m.idNumber),
          pinNumber: str(m.pinNumber),
          dateOfBirth: str(m.dateOfBirth),
          fatherNameBn: str(m.fatherNameBn),
          fatherNameEn: str(m.fatherNameEn),
          motherNameBn: str(m.motherNameBn),
          motherNameEn: str(m.motherNameEn),
          spouseNameBn: str(m.spouseNameBn),
          suggestedRelationship: str(m.suggestedRelationship) || 'Other',
          confidenceNote: str(m.confidenceNote),
          sourceImageIndex: numOr(m.sourceImageIndex, 0),
          cardRotation: numOr(m.cardRotation, 0),
          fieldBoxes:
            typeof m.fieldBoxes === 'object' && m.fieldBoxes !== null
              ? m.fieldBoxes
              : undefined,
        }));
      const imageRotations = Array.isArray(parsed?.imageRotations)
        ? parsed.imageRotations.map((deg) => {
            const n = Number(deg);
            return n === 90 || n === 180 || n === 270 ? n : 0;
          })
        : [];

      return res.json({ members, imageRotations });
    } catch (err: unknown) {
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

      if (status === 429 || status === 503 || status === 504) {
        console.warn('Extraction deferred by upstream API:', status, attemptSuffix);
      } else {
        console.error('Extraction error:', err);
      }

      if (status === 429) {
        return res.status(429).json({
          error:
            'Free-tier API quota reached. Wait for quota reset, batch 3–4 cards in one photo, or select a billing-enabled Gemini API key in Settings > Secrets.',
        });
      }
      if (status === 503) {
        return res.status(500).json({
          error: hadQuota429
            ? `Primary free-tier quota is exhausted (429) and the fallback model is temporarily busy (503)${attemptSuffix}. Wait a moment and try again, or attach a billing-enabled Gemini API key in Settings > Secrets.`
            : `Gemini AI is temporarily experiencing high demand${attemptSuffix}. Please wait a few seconds and tap Scan again.`,
        });
      }
      if (status === 504) {
        return res.status(500).json({
          error: hadQuota429
            ? `Primary free-tier quota is exhausted (429) and the fallback model timed out${attemptSuffix}. Wait a moment and try again, scan 1 card per photo, or attach a billing-enabled Gemini API key in Settings > Secrets.`
            : `Extraction timed out due to slow network or model response${attemptSuffix}. Please try scanning again.`,
        });
      }
      const message =
        err instanceof Error ? err.message : 'Failed to extract document fields.';
      return res.status(safeApiHttpStatus(status)).json({ error: message });
    }
  });

  app.all('/api/extract', (_req: Request, res: Response) => {
    res.status(405).json({ error: 'Method not allowed. Use POST /api/extract.' });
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
      server: { middlewareMode: true },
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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`FamilyCard Scan & Copy server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
  
