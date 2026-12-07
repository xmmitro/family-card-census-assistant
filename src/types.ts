export type DocumentType = 'NID_SMART' | 'NID_OLD' | 'BIRTH_CERTIFICATE' | 'OTHER';

export type UiLanguage = 'en' | 'bn';

export type RelationshipType =
  | 'Head'
  | 'Spouse'
  | 'Child'
  | 'Parent'
  | 'Sibling'
  | 'Other';

export type SnippetKey =
  | 'nameEn'
  | 'nameBn'
  | 'idNumber'
  | 'dateOfBirth'
  | 'fatherName'
  | 'motherName'
  | 'address';

export interface FieldBoxes {
  nameEn?: number[];
  nameBn?: number[];
  idNumber?: number[];
  dateOfBirth?: number[];
  fatherName?: number[];
  motherName?: number[];
  address?: number[];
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
  gender: string;
  bloodGroup: string;
  birthPlace: string;
  address: string;
  issueDate: string;
  suggestedRelationship?: RelationshipType;
  confidenceNote: string;
  sourceImageIndex?: number;
  addressImageIndex?: number;
  cardRotation?: number;
  addressRotation?: number;
  fieldBoxes?: FieldBoxes;
}

export interface FamilyMemberDraft extends ExtractedPerson {
  localId: string;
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
  relationship: RelationshipType;
  mobile: string;
  notes: string;
}
