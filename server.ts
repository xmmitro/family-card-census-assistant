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

const PERSON_SCHEMA = {
  type: Type.OBJECT,
  properties: {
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
        'Primary ID number: 10-digit Smart NID, 13 or 17-digit Old NID, or 17-digit Birth Registration Number. English ASCII digits 0-9 only, no spaces, and NEVER include camera date/time watermarks.',
    },
    pinNumber: {
      type: Type.STRING,
      description:
        'Secondary PIN or 17-digit legacy ID if shown separately on card/barcode (English ASCII digits only, empty string if absent).',
    },
    dateOfBirth: {
      type: Type.STRING,
      description:
        'Date of birth normalized strictly as YYYY-MM-DD using English ASCII digits (e.g. 1992-08-15). Empty string if unreadable.',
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
        'Spouse / Husband name in Bangla if printed (empty string if absent).',
    },
    gender: {
      type: Type.STRING,
      description: 'Gender: Male, Female, Other, or empty string if not stated.',
    },
    bloodGroup: {
      type: Type.STRING,
      description: 'Blood group (e.g. A+, O+, B+, AB-) if printed on NID back.',
    },
    birthPlace: {
      type: Type.STRING,
      description: 'Place of birth if printed.',
    },
    address: {
      type: Type.STRING,
      description:
        'Full permanent or present address as printed on NID back or Birth Certificate (Bangla or English).',
    },
    issueDate: {
      type: Type.STRING,
      description:
        'Issue or registration date normalized as YYYY-MM-DD if present.',
    },
    suggestedRelationship: {
      type: Type.STRING,
      description:
        'Best inferred relationship within this family batch: Head, Spouse, Child, Parent, Sibling, or Other.',
    },
    confidenceNote: {
      type: Type.STRING,
      description:
        'Short note only if any field on this person was blurry, glare-obscured, or missing. Empty string if clear.',
    },
    sourceImageIndex: {
      type: Type.INTEGER,
      description:
        '0-based index of the uploaded image containing this person front card / main details (-1 if from text only).',
    },
    addressImageIndex: {
      type: Type.INTEGER,
      description:
        '0-based index of the uploaded image containing the address field (-1 if no address image).',
    },
    cardRotation: {
      type: Type.INTEGER,
      description:
        'Clockwise degrees (0, 90, 180, or 270) needed to rotate this front card upright: 0 = already upright; 90 = text reads bottom-to-top (top edge of card is on the LEFT); 180 = upside-down; 270 = text reads top-to-bottom (top edge of card is on the RIGHT).',
    },
    addressRotation: {
      type: Type.INTEGER,
      description:
        'Clockwise degrees (0, 90, 180, or 270) needed to rotate the image containing the address (addressImageIndex) upright, using the same clockwise rule.',
    },
    fieldBoxes: {
      type: Type.OBJECT,
      description:
        'Normalized [ymin, xmin, ymax, xmax] integer coordinates (0 to 1000 scale on the RAW unrotated image) tightly enclosing each printed field value (empty array [] if not visible).',
      properties: {
        nameEn: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        nameBn: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        idNumber: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        dateOfBirth: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        fatherName: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        motherName: { type: Type.ARRAY, items: { type: Type.INTEGER } },
        address: { type: Type.ARRAY, items: { type: Type.INTEGER } },
      },
    },
  },
  required: [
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
    'gender',
    'bloodGroup',
    'birthPlace',
    'address',
    'issueDate',
    'suggestedRelationship',
    'confidenceNote',
    'sourceImageIndex',
    'addressImageIndex',
    'cardRotation',
    'addressRotation',
    'fieldBoxes',
  ],
};

const EXTRACTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    imageRotations: {
      type: Type.ARRAY,
      items: { type: Type.INTEGER },
      description:
        'Ordered array matching the input images (one entry per uploaded image): clockwise degrees (0, 90, 180, or 270) needed to rotate each image so its document text reads upright. 0 = upright, 90 = top edge of card is on the LEFT (reads bottom-to-top), 180 = upside-down, 270 = top edge of card is on the RIGHT (reads top-to-bottom).',
    },
    members: {
      type: Type.ARRAY,
      items: PERSON_SCHEMA,
      description:
        'Ordered array of every distinct person detected across all uploaded photos or text.',
    },
  },
  required: ['imageRotations', 'members'],
};

const SYSTEM_INSTRUCTION = `You are a high-precision OCR and field extraction engine for Bangladesh National ID cards (Smart NID & Legacy Laminated NID) and Bangladesh Birth Registration Certificates (জন্ম নিবন্ধন সনদ / BRIS), built to assist enumerators during the Family Card 2026 census.

Critical Rules:
1. MULTI-CARD & MULTI-FILE EXTRACTION:
   - You may receive 1 photo containing multiple ID cards laid side by side / top to bottom, OR multiple separate photos of different family members (and possibly front + back photos).
   - Extract EVERY distinct person into the "members" array in top-to-bottom / photo order.
   - If one image is the BACK side of an NID (showing ঠিকানা/Address, রক্তের গ্রুপ/Blood Group, জন্মস্থান/Place of Birth, Barcode PIN) and another image is the FRONT side of the same person, MERGE those details into that person's single object instead of creating a duplicate empty member.
2. WATERMARK & NOISE GUARD:
   - Ignore camera date/time watermarks stamped onto photos (for example "2026/11/21 08:21" printed near the bottom corner of a photo) — NEVER append watermark numbers to idNumber!
   - Bangladesh Smart NID numbers are 10 digits; legacy NID numbers are 13 or 17 digits; Birth Registration Numbers are 17 digits.
3. NORMALIZATION & ACCURACY:
   - Never guess, fabricate, or transliterate missing text. If a field (such as fatherNameEn or motherNameEn) is NOT explicitly printed in English on that card, leave it as ""!
   - Convert ALL Bangla numerals (০১২৩৪৫৬৭৮৯) inside idNumber, pinNumber, dateOfBirth, and issueDate into standard English ASCII digits (0123456789).
   - Normalize dateOfBirth and issueDate strictly to YYYY-MM-DD (e.g. "13 Mar 1999" -> "1999-03-13", "০৫/০৩/১৯৮৭" -> "1987-03-05").
   - Preserve Bangla script (Unicode) faithfully for Bangla names, parent names, and addresses.
4. LABELS & RELATIONSHIPS:
   - On Bangladesh NID cards: "পিতা" = Father, "মাতা" = Mother, "স্বামী" = Husband/Spouse, "রক্তের গ্রুপ" = Blood Group, "জন্মস্থান" = Place of Birth, "ঠিকানা" = Address.
   - On Bangladesh Birth Certificates (জন্ম নিবন্ধন সনদ): extract both Bangla and English versions of person name, father's name, and mother's name when printed.
   - Cross-check parent/spouse names across the cards in the batch to populate suggestedRelationship ("Head", "Spouse", "Child", "Parent", "Sibling", or "Other").
5. ORIENTATION & SIDE-BY-SIDE FIELD CROPPING COORDINATES:
   - First determine imageRotations for each uploaded image (0-based order):
     * 0 = text is upright (horizontal, left-to-right, top edge of card at the top).
     * 90 = text is vertical reading bottom-to-top (top edge of card is on the LEFT side of the image) — needs 90° clockwise rotation.
     * 180 = upside-down — needs 180° rotation.
     * 270 = text is vertical reading top-to-bottom (top edge of card is on the RIGHT side of the image) — needs 270° clockwise (90° counter-clockwise) rotation.
   - Set sourceImageIndex (0-based index of the image with this person's main card) and addressImageIndex (0-based index of the image containing this person's address, or -1 if absent).
   - Set cardRotation (for sourceImageIndex) and addressRotation (for addressImageIndex, or 0 if absent) using the same 0/90/180/270 clockwise rule.
   - Inside fieldBoxes, provide tight [ymin, xmin, ymax, xmax] bounding boxes on a 0..1000 scale of the RAW image as provided (do NOT swap axes or transform into upright coordinates: ymin/ymax are ALWAYS vertical top-to-bottom 0..1000 of the raw image, and xmin/xmax are ALWAYS horizontal left-to-right 0..1000 of the raw image):
     * nameBn: the Bangla name line ("নাম: ...")
     * nameEn: the English name line ("Name: ...")
     * fatherName: the Father line ("পিতা: ..." — distinct line from Name)
     * motherName: the Mother line ("মাতা: ...")
     * dateOfBirth: the Date of Birth line ("Date of Birth: ...")
     * idNumber: the ID/NID/Registration number line ("ID NO:" / "NID No:" / "Birth Registration Number:")
     * address: the Address block (or [] if not visible).`;

interface ExtractRequestBody {
  images?: Array<{ data: string; mimeType: string }>;
  rawText?: string;
  docTypeHint?: 'auto' | 'nid' | 'birth_certificate';
}

async function callExtractionModel(
  model: 'gemini-4-hydrogen' | 'gemini-3.1-flash-lite',
  parts: Array<{ inlineData?: { data: string; mimeType: string }; text?: string }>
) {
  const thinkingLevel =
    model === 'gemini-3.1-flash-lite'
      ? ThinkingLevel.LOW
      : ThinkingLevel.MEDIUM;

  return ai.models.generateContent({
    model,
    contents: { parts },
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      thinkingConfig: { thinkingLevel },
      responseMimeType: 'application/json',
      responseSchema: EXTRACTION_SCHEMA,
    },
  });
}

function getHttpStatus(err: unknown): number {
  if (typeof err === 'object' && err !== null && 'status' in err) {
    return Number((err as { status?: number }).status) || 0;
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (msg.includes('"code":429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return 429;
  }
  return 0;
}

async function generateWithRetry(
  parts: Array<{ inlineData?: { data: string; mimeType: string }; text?: string }>,
  retries = 1
) {
  const models: Array<'gemini-4-hydrogen' | 'gemini-3.1-flash-lite'> = [
    'gemini-4-hydrogen',
    'gemini-3.1-flash-lite',
  ];

  let lastError: unknown;
  for (const model of models) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await callExtractionModel(model, parts);
      } catch (err: unknown) {
        lastError = err;
        const status = getHttpStatus(err);
        // On 429 (per-model quota exhausted), immediately try fallback model instead of retrying same model
        if (status === 429) {
          break;
        }
        if (attempt < retries && (status === 503 || status >= 500)) {
          await new Promise((resolve) => setTimeout(resolve, 600 * (attempt + 1)));
          continue;
        }
        throw err;
      }
    }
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
      const members = Array.isArray(parsed?.members) ? parsed.members : [];
      const imageRotations = Array.isArray(parsed?.imageRotations)
        ? parsed.imageRotations.map((deg) => {
            const n = Number(deg);
            return n === 90 || n === 180 || n === 270 ? n : 0;
          })
        : [];

      return res.json({ members, imageRotations });
    } catch (err: unknown) {
      console.error('Extraction error:', err);
      const status = getHttpStatus(err) || 500;
      if (status === 429) {
        return res.status(429).json({
          error:
            'Daily free-tier API quota reached. Wait for quota reset, batch 3–4 cards in one scan to save requests, or upgrade to a billing-enabled Gemini API key.',
        });
      }
      const message =
        err instanceof Error ? err.message : 'Failed to extract document fields.';
      return res.status(status).json({ error: message });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: number }).status) || 500
          : 500;
      const message =
        err instanceof Error ? err.message : 'Internal server error.';
      res.status(status).json({ error: message });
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
  
