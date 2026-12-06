export type DocumentType = 'NID_SMART' | 'NID_OLD' | 'BIRTH_CERTIFICATE' | 'OTHER';

export type UiLanguage = 'en' | 'bn';

export type RelationshipType =
  | 'Head'
  | 'Spouse'
  | 'Child'
  | 'Parent'
  | 'Sibling'
  | 'Other';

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
}

export interface FamilyMemberDraft extends ExtractedPerson {
  localId: string;
  relationship: RelationshipType;
  mobile: string;
  notes: string;
  copiedKeys: Record<string, boolean>;
}

export interface CensusRecord extends ExtractedPerson {
  id: string;
  savedAt: string;
  householdCode: string;
  relationship: RelationshipType;
  mobile: string;
  notes: string;
}
