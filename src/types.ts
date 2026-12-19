export type DocumentType = 'NID_SMART' | 'NID_OLD' | 'BIRTH_CERTIFICATE' | 'OTHER';

export type UiLanguage = 'en' | 'bn';

export type RelationshipType =
  | 'Head'
  | 'Spouse'
  | 'Child'
  | 'Parent'
  | 'Sibling'
  | 'Other';

export type SnippetKey = 'idNumber';

export interface FieldBoxes {
  idNumber?: number[];
}

export interface ExtractedPerson {
  documentType: DocumentType;
  nameEn: string;
  nameBn: string;
  idNumber: string;
  pinNumber: string;
  dateOfBirth: string; // YYYY-MM-DD
  fatherNameBn: string;
  fatherNameEn: string;
  motherNameBn: string;
  motherNameEn: string;
  spouseNameBn: string;
  suggestedRelationship?: RelationshipType;
  confidenceNote: string;
  sourceImageIndex?: number;
  cardRotation?: number;
  fieldBoxes?: FieldBoxes;
}

export interface FamilyMemberDraft extends ExtractedPerson {
  localId: string;
  savedRecordId?: string;
  relationship: RelationshipType;
  mobile: string;
  notes: string;
  copiedKeys: Record<string, boolean>;
  fieldSnippets?: Partial<Record<SnippetKey, string>>;
}

export interface CensusRecord extends ExtractedPerson {
  id: string;
  savedAt: string;
  householdCode: string;
  familyGroupId?: string;
  relationship: RelationshipType;
  mobile: string;
  notes: string;
  fieldSnippets?: Partial<Record<SnippetKey, string>>;
}

export type PhotoScanState = 'pending' | 'scanning' | 'done' | 'error';

export interface ImageSlot {
  id: string;
  data: string;
  cropSourceData?: string;
  pdfCacheId?: string;
  pdfPageNumber?: number;
  mimeType: string;
  label?: string;
  skipOcr?: boolean;
  scanStatus?: PhotoScanState;
  scanError?: string;
}

export interface ScanProgress {
  currentPhoto: number;
  totalPhotos: number;
  stage: 'scanning' | 'rotating';
  detectedCount: number;
  photoStatuses?: PhotoScanState[];
}

export type PortalPhotoKind = 'passport' | 'home' | 'signature';

export interface CroppedPortalPhoto {
  kind: PortalPhotoKind;
  dataUrl: string;
  bytes: number;
  width: number;
  height: number;
  maxBytes: number;
  sourceImageId?: string;
  createdAt: string;
}
