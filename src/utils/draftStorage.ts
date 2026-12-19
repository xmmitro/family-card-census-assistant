import {
  CensusRecord,
  CroppedPortalPhoto,
  FamilyMemberDraft,
  ImageSlot,
  SnippetKey,
} from '../types';

export type SavedRecordSnippets = Partial<Record<SnippetKey, string>>;

export type PersistedImageSlot = ImageSlot;

export interface PersistedPortalPhotos {
  passport: CroppedPortalPhoto | null;
  home: CroppedPortalPhoto | null;
  signature?: CroppedPortalPhoto | null;
}

export interface PersistedActiveDraft {
  members: FamilyMemberDraft[];
  activeMemberId: string | null;
  householdCode: string;
  familyGroupId: string;
  rawText: string;
  docTypeHint: 'auto' | 'nid' | 'birth_certificate';
}

const ACTIVE_DRAFT_KEY = 'familycard_active_draft_v1';
const IDB_NAME = 'familycard_draft_db';
const IDB_VERSION = 3;
const IDB_STORE = 'drafts';
const IDB_FAMILY_PHOTOS_STORE = 'family_photos';
const IDB_RECORD_SNIPPETS_STORE = 'record_snippets';
const IDB_IMAGES_KEY = 'active_images_v1';
const IDB_PORTAL_PHOTOS_KEY = 'active_portal_photos_v1';

export function getHouseholdGroupKey(
  rec: Pick<CensusRecord, 'householdCode' | 'familyGroupId' | 'savedAt'>
): string {
  const code = (rec.householdCode ?? '').trim();
  if (code) return `hh:${code.toLowerCase()}`;
  if (rec.familyGroupId) return `fg:${rec.familyGroupId}`;
  return `ts:${rec.savedAt}`;
}

export function loadActiveDraftSync(): PersistedActiveDraft | null {
  try {
    const raw = localStorage.getItem(ACTIVE_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedActiveDraft>;
    if (!parsed || typeof parsed !== 'object') return null;

    const members = Array.isArray(parsed.members) ? parsed.members : [];
    const activeMemberId =
      typeof parsed.activeMemberId === 'string' &&
      members.some((m) => m.localId === parsed.activeMemberId)
        ? parsed.activeMemberId
        : members[0]?.localId ?? null;

    return {
      members,
      activeMemberId,
      householdCode:
        typeof parsed.householdCode === 'string' ? parsed.householdCode : '',
      familyGroupId:
        typeof parsed.familyGroupId === 'string' ? parsed.familyGroupId : '',
      rawText: typeof parsed.rawText === 'string' ? parsed.rawText : '',
      docTypeHint:
        parsed.docTypeHint === 'nid' ||
        parsed.docTypeHint === 'birth_certificate'
          ? parsed.docTypeHint
          : 'auto',
    };
  } catch {
    return null;
  }
}

export function saveActiveDraftSync(draft: PersistedActiveDraft): void {
  const isEmpty =
    draft.members.length === 0 &&
    !draft.householdCode.trim() &&
    !draft.rawText.trim();

  try {
    if (isEmpty) {
      localStorage.removeItem(ACTIVE_DRAFT_KEY);
      return;
    }
    localStorage.setItem(ACTIVE_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    try {
      const compact: PersistedActiveDraft = {
        ...draft,
        members: draft.members.map(({ fieldSnippets: _drop, ...rest }) => rest),
      };
      localStorage.setItem(ACTIVE_DRAFT_KEY, JSON.stringify(compact));
    } catch {
      // Ignore storage quota errors in restricted private browsers
    }
  }
}

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
        if (!db.objectStoreNames.contains(IDB_FAMILY_PHOTOS_STORE)) {
          db.createObjectStore(IDB_FAMILY_PHOTOS_STORE);
        }
        if (!db.objectStoreNames.contains(IDB_RECORD_SNIPPETS_STORE)) {
          db.createObjectStore(IDB_RECORD_SNIPPETS_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function loadDraftImages(): Promise<PersistedImageSlot[]> {
  const db = await openDraftDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_IMAGES_KEY);
      req.onsuccess = () => {
        const raw = req.result;
        if (!Array.isArray(raw)) {
          resolve([]);
          return;
        }
        const sanitized: PersistedImageSlot[] = raw
          .filter(
            (item): item is PersistedImageSlot =>
              typeof item === 'object' &&
              item !== null &&
              typeof item.id === 'string' &&
              typeof item.data === 'string' &&
              typeof item.mimeType === 'string'
          )
          .map((item) => ({
            ...item,
            scanStatus:
              item.scanStatus === 'scanning' ? 'pending' : item.scanStatus,
          }));
        resolve(sanitized);
      };
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve([]);
    }
  });
}

export async function saveDraftImages(
  images: PersistedImageSlot[]
): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (images.length === 0) {
        store.delete(IDB_IMAGES_KEY);
      } else {
        store.put(images, IDB_IMAGES_KEY);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadPortalPhotos(): Promise<PersistedPortalPhotos> {
  const db = await openDraftDb();
  if (!db) return { passport: null, home: null, signature: null };
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(IDB_PORTAL_PHOTOS_KEY);
      req.onsuccess = () => {
        const raw = req.result as Partial<PersistedPortalPhotos> | undefined;
        resolve({
          passport: raw?.passport?.dataUrl ? raw.passport : null,
          home: raw?.home?.dataUrl ? raw.home : null,
          signature: raw?.signature?.dataUrl ? raw.signature : null,
        });
      };
      req.onerror = () => resolve({ passport: null, home: null, signature: null });
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve({ passport: null, home: null, signature: null });
    }
  });
}

export async function savePortalPhotos(
  photos: PersistedPortalPhotos
): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (!photos.passport && !photos.home && !photos.signature) {
        store.delete(IDB_PORTAL_PHOTOS_KEY);
      } else {
        store.put(photos, IDB_PORTAL_PHOTOS_KEY);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadAllSavedFamilyPhotos(): Promise<
  Record<string, PersistedPortalPhotos>
> {
  const db = await openDraftDb();
  if (!db) return {};
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_FAMILY_PHOTOS_STORE, 'readonly');
      const store = tx.objectStore(IDB_FAMILY_PHOTOS_STORE);
      const out: Record<string, PersistedPortalPhotos> = {};
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const val = cursor.value as Partial<PersistedPortalPhotos> | undefined;
          const passport = val?.passport?.dataUrl ? val.passport : null;
          const home = val?.home?.dataUrl ? val.home : null;
          const signature = val?.signature?.dataUrl ? val.signature : null;
          if (passport || home || signature) {
            out[String(cursor.key)] = { passport, home, signature };
          }
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => resolve({});
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve({});
    }
  });
}

export async function saveSavedFamilyPhotos(
  groupKey: string,
  photos: PersistedPortalPhotos,
  keysToRemove: string[] = []
): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_FAMILY_PHOTOS_STORE, 'readwrite');
      const store = tx.objectStore(IDB_FAMILY_PHOTOS_STORE);
      for (const oldKey of keysToRemove) {
        if (oldKey && oldKey !== groupKey) {
          store.delete(oldKey);
        }
      }
      if (!photos.passport && !photos.home && !photos.signature) {
        store.delete(groupKey);
      } else {
        store.put(photos, groupKey);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function deleteSavedFamilyPhotos(keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_FAMILY_PHOTOS_STORE, 'readwrite');
      const store = tx.objectStore(IDB_FAMILY_PHOTOS_STORE);
      for (const key of keys) {
        if (key) store.delete(key);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearAllSavedFamilyPhotos(): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_FAMILY_PHOTOS_STORE, 'readwrite');
      const store = tx.objectStore(IDB_FAMILY_PHOTOS_STORE);
      store.clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function loadAllSavedRecordSnippets(): Promise<
  Record<string, SavedRecordSnippets>
> {
  const db = await openDraftDb();
  if (!db) return {};
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_RECORD_SNIPPETS_STORE, 'readonly');
      const store = tx.objectStore(IDB_RECORD_SNIPPETS_STORE);
      const out: Record<string, SavedRecordSnippets> = {};
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          const val = cursor.value as SavedRecordSnippets | undefined;
          if (val && typeof val.idNumber === 'string' && val.idNumber.trim()) {
            out[String(cursor.key)] = { idNumber: val.idNumber };
          }
          cursor.continue();
        } else {
          resolve(out);
        }
      };
      req.onerror = () => resolve({});
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    } catch {
      db.close();
      resolve({});
    }
  });
}

export async function saveSavedRecordSnippetsBatch(
  entries: Array<{ recordId: string; snippets: SavedRecordSnippets }>
): Promise<void> {
  const valid = entries.filter(
    (e) => e.recordId && typeof e.snippets?.idNumber === 'string' && e.snippets.idNumber.trim()
  );
  if (valid.length === 0) return;
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_RECORD_SNIPPETS_STORE, 'readwrite');
      const store = tx.objectStore(IDB_RECORD_SNIPPETS_STORE);
      for (const { recordId, snippets } of valid) {
        store.put({ idNumber: snippets.idNumber }, recordId);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function deleteSavedRecordSnippets(
  recordIds: string[]
): Promise<void> {
  if (recordIds.length === 0) return;
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_RECORD_SNIPPETS_STORE, 'readwrite');
      const store = tx.objectStore(IDB_RECORD_SNIPPETS_STORE);
      for (const id of recordIds) {
        if (id) store.delete(id);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearAllSavedRecordSnippets(): Promise<void> {
  const db = await openDraftDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_RECORD_SNIPPETS_STORE, 'readwrite');
      const store = tx.objectStore(IDB_RECORD_SNIPPETS_STORE);
      store.clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
