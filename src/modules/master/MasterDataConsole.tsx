import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Database,
  Edit3,
  FlaskConical,
  Layers,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Stethoscope,
  X,
} from 'lucide-react';
import { useAppState } from '../../contexts/AppStateContext';
import { authFetch } from '../../lib/firebase';
import { useI18n } from '../../lib/i18n';
import { hasPermission, type PermissionKey } from '../../lib/permissions';

interface FieldSpec {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'checkbox' | 'select' | 'csv';
  required?: boolean;
  defaultValue?: string | number | boolean;
  options?: { value: string; label: string }[];
  placeholder?: string;
  showInTable?: boolean;
}

interface MasterEntityConfig {
  id: string;
  group: string;
  label: string;
  endpoint: string;
  filterQuery?: string;
  writePermission: PermissionKey;
  idKey: string;
  description: string;
  fields: FieldSpec[];
}

const SPECIALTY_OPTIONS = [
  'HEMATOLOGY', 'CLINICAL_PATHOLOGY', 'CYTOPATHOLOGY', 'HISTOPATHOLOGY',
  'MICROBIOLOGY', 'BIOCHEMISTRY', 'IMMUNOLOGY',
].map((v) => ({ value: v, label: v }));

const MASTER_ENTITIES: MasterEntityConfig[] = [
  // 1–6: Organization & Network
  {
    id: 'organizations',
    group: 'Organization & Network',
    label: '1. Organizations',
    endpoint: '/api/master/organizations',
    writePermission: 'org:manage',
    idKey: 'id',
    description: 'Multi-organization legal entities, GSTIN, CIN & HQ settings.',
    fields: [
      { key: 'code', label: 'Org Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'Display Name', type: 'text', required: true, showInTable: true },
      { key: 'legalName', label: 'Legal Name', type: 'text', required: true, showInTable: true },
      { key: 'gstin', label: 'GSTIN', type: 'text', showInTable: true },
      { key: 'cin', label: 'CIN', type: 'text' },
      { key: 'hqStateCode', label: 'HQ State', type: 'text', defaultValue: 'DL', required: true, showInTable: true },
      { key: 'supportEmail', label: 'Support Email', type: 'text' },
      { key: 'supportPhone', label: 'Support Phone', type: 'text' },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true, showInTable: true },
    ],
  },
  {
    id: 'states',
    group: 'Organization & Network',
    label: '2a. State Master',
    endpoint: '/api/master/states',
    writePermission: 'master:write',
    idKey: 'id',
    description: 'Indian states & UTs with GST state codes and operational zones.',
    fields: [
      { key: 'code', label: 'State Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'State Name', type: 'text', required: true, showInTable: true },
      { key: 'gstStateCode', label: 'GST Code', type: 'text', required: true, showInTable: true },
      { key: 'zone', label: 'Zone', type: 'select', defaultValue: 'NORTH', options: ['NORTH','SOUTH','EAST','WEST','CENTRAL','NORTHEAST'].map((z) => ({ value: z, label: z })), showInTable: true },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true, showInTable: true },
    ],
  },
  {
    id: 'districts',
    group: 'Organization & Network',
    label: '2b. District Master',
    endpoint: '/api/master/districts',
    writePermission: 'master:write',
    idKey: 'id',
    description: 'District mapping linked to State Master.',
    fields: [
      { key: 'stateCode', label: 'State Code', type: 'text', required: true, showInTable: true },
      { key: 'code', label: 'District Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'District Name', type: 'text', required: true, showInTable: true },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true, showInTable: true },
    ],
  },
  {
    id: 'branches',
    group: 'Organization & Network',
    label: '3. Branches (All)',
    endpoint: '/api/master/branches',
    writePermission: 'master:write',
    idKey: 'id',
    description: 'Unified multi-state branches, hubs, centres, franchises, and reference labs.',
    fields: [
      { key: 'id', label: 'Branch ID', type: 'text', required: true, placeholder: 'LAB-DEL-02', showInTable: true },
      { key: 'branchCode', label: 'Branch Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'Name', type: 'text', required: true, showInTable: true },
      { key: 'branchType', label: 'Type', type: 'select', defaultValue: 'COLLECTION_CENTRE', options: ['CENTRAL_LAB','REGIONAL_LAB','COLLECTION_CENTRE','FRANCHISE_CENTRE','REFERENCE_LAB'].map((v) => ({ value: v, label: v })), showInTable: true },
      { key: 'stateCode', label: 'State', type: 'text', defaultValue: 'DL', required: true, showInTable: true },
      { key: 'city', label: 'City', type: 'text', required: true, showInTable: true },
      { key: 'address', label: 'Address', type: 'text', required: true },
      { key: 'pincode', label: 'Pincode (6 digits)', type: 'text', required: true },
      { key: 'phone', label: 'Phone', type: 'text' },
      { key: 'isProcessingLab', label: 'Processing Lab', type: 'checkbox', defaultValue: false },
      { key: 'isCollectionCentre', label: 'Collection Centre', type: 'checkbox', defaultValue: true },
      { key: 'isFranchise', label: 'Franchise', type: 'checkbox', defaultValue: false },
      { key: 'isNablAccredited', label: 'NABL Accredited', type: 'checkbox', defaultValue: false, showInTable: true },
      { key: 'nablCertNo', label: 'NABL Cert No', type: 'text' },
      { key: 'nablValidUntil', label: 'NABL Valid Until', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', defaultValue: 'ACTIVE', options: ['ACTIVE','SUSPENDED','CLOSED'].map((v) => ({ value: v, label: v })), showInTable: true },
    ],
  },
  {
    id: 'collection_centres',
    group: 'Organization & Network',
    label: '4. Collection Centres',
    endpoint: '/api/master/branches',
    filterQuery: '?branchType=COLLECTION_CENTRE',
    writePermission: 'master:write',
    idKey: 'id',
    description: 'Dedicated view of walk-in & phlebotomy collection centres.',
    fields: [
      { key: 'id', label: 'Centre ID', type: 'text', required: true, placeholder: 'CC-LKO-01', showInTable: true },
      { key: 'branchCode', label: 'Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'Centre Name', type: 'text', required: true, showInTable: true },
      { key: 'branchType', label: 'Type', type: 'select', defaultValue: 'COLLECTION_CENTRE', options: [{ value: 'COLLECTION_CENTRE', label: 'COLLECTION_CENTRE' }] },
      { key: 'stateCode', label: 'State', type: 'text', defaultValue: 'UP', required: true, showInTable: true },
      { key: 'city', label: 'City', type: 'text', required: true, showInTable: true },
      { key: 'address', label: 'Address', type: 'text', required: true },
      { key: 'pincode', label: 'Pincode', type: 'text', required: true },
      { key: 'phone', label: 'Phone', type: 'text', showInTable: true },
      { key: 'isCollectionCentre', label: 'Active Collection', type: 'checkbox', defaultValue: true },
      { key: 'status', label: 'Status', type: 'select', defaultValue: 'ACTIVE', options: ['ACTIVE','SUSPENDED','CLOSED'].map((v) => ({ value: v, label: v })), showInTable: true },
    ],
  },
  {
    id: 'processing_labs',
    group: 'Organization & Network',
    label: '5. Processing Labs',
    endpoint: '/api/master/branches',
    filterQuery: '?branchType=REGIONAL_LAB',
    writePermission: 'master:write',
    idKey: 'id',
    description: 'Regional, Central & Reference processing laboratories and NABL validity.',
    fields: [
      { key: 'id', label: 'Lab ID', type: 'text', required: true, placeholder: 'LAB-HYD-01', showInTable: true },
      { key: 'branchCode', label: 'Lab Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'Lab Name', type: 'text', required: true, showInTable: true },
      { key: 'branchType', label: 'Lab Type', type: 'select', defaultValue: 'REGIONAL_LAB', options: ['CENTRAL_LAB','REGIONAL_LAB','REFERENCE_LAB'].map((v) => ({ value: v, label: v })), showInTable: true },
      { key: 'stateCode', label: 'State', type: 'text', defaultValue: 'TS', required: true, showInTable: true },
      { key: 'city', label: 'City', type: 'text', required: true, showInTable: true },
      { key: 'address', label: 'Address', type: 'text', required: true },
      { key: 'pincode', label: 'Pincode', type: 'text', required: true },
      { key: 'isProcessingLab', label: 'Processing Lab', type: 'checkbox', defaultValue: true },
      { key: 'isNablAccredited', label: 'NABL Accredited', type: 'checkbox', defaultValue: false, showInTable: true },
      { key: 'nablCertNo', label: 'NABL Cert No', type: 'text', showInTable: true },
      { key: 'nablValidUntil', label: 'Valid Until', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', defaultValue: 'ACTIVE', options: ['ACTIVE','SUSPENDED','CLOSED'].map((v) => ({ value: v, label: v })), showInTable: true },
    ],
  },
  {
    id: 'franchises',
    group: 'Organization & Network',
    label: '6. Franchises',
    endpoint: '/api/master/franchises',
    writePermission: 'franchise:manage',
    idKey: 'id',
    description: 'Franchise onboarding, agreements, royalty %, inspection scores & renewals.',
    fields: [
      { key: 'code', label: 'Franchise Code', type: 'text', required: true, showInTable: true },
      { key: 'applicantName', label: 'Entity / Partner', type: 'text', required: true, showInTable: true },
      { key: 'ownerEmail', label: 'Owner Email', type: 'text', required: true },
      { key: 'phone', label: 'Phone', type: 'text', required: true },
      { key: 'stateCode', label: 'State', type: 'text', defaultValue: 'MH', required: true, showInTable: true },
      { key: 'city', label: 'City', type: 'text', required: true, showInTable: true },
      { key: 'branchId', label: 'Linked Branch ID', type: 'text' },
      { key: 'agreementNo', label: 'Agreement No', type: 'text', showInTable: true },
      { key: 'royaltyPercent', label: 'Royalty %', type: 'number', defaultValue: 0 },
      { key: 'renewalDueDate', label: 'Renewal Due', type: 'date' },
      { key: 'complianceVerified', label: 'Compliance Verified', type: 'checkbox', defaultValue: false },
      { key: 'status', label: 'Status', type: 'select', defaultValue: 'ENQUIRY', options: ['ENQUIRY','INSPECTION_SCHEDULED','AGREEMENT_PENDING','APPROVED','SUSPENDED','CLOSED'].map((v) => ({ value: v, label: v })), showInTable: true },
    ],
  },

  // 7–11: People & Equipment
  {
    id: 'doctors',
    group: 'People & Equipment',
    label: '7. Doctor Master',
    endpoint: '/api/master/doctors',
    writePermission: 'master:write',
    idKey: 'id',
    description: 'Referring clinicians, NMC registration numbers & QR-TRF tokens.',
    fields: [
      { key: 'fullName', label: 'Doctor Name', type: 'text', required: true, showInTable: true },
      { key: 'nmcRegNo', label: 'NMC Reg No', type: 'text', required: true, showInTable: true },
      { key: 'qualification', label: 'Qualification', type: 'text', required: true, showInTable: true },
      { key: 'specialty', label: 'Specialty', type: 'text', required: true, showInTable: true },
      { key: 'clinicName', label: 'Clinic / Hospital', type: 'text', required: true },
      { key: 'primaryBranchId', label: 'Primary Branch', type: 'text', defaultValue: 'LAB-DEL-01', required: true },
      { key: 'stateCode', label: 'State', type: 'text', defaultValue: 'DL', required: true },
      { key: 'city', label: 'City', type: 'text', required: true },
      { key: 'phone', label: 'Phone', type: 'text', required: true },
      { key: 'email', label: 'Email', type: 'text' },
      { key: 'verified', label: 'Verified', type: 'checkbox', defaultValue: true, showInTable: true },
      { key: 'status', label: 'Status', type: 'select', defaultValue: 'ACTIVE', options: ['ACTIVE','INACTIVE','SUSPENDED'].map((v) => ({ value: v, label: v })) },
    ],
  },
  {
    id: 'pathologists',
    group: 'People & Equipment',
    label: '8. Pathologist Master',
    endpoint: '/api/master/pathologists',
    writePermission: 'master:write',
    idKey: 'id',
    description: 'Authorized reporting professionals, council registration & signing authority.',
    fields: [
      { key: 'fullName', label: 'Full Name', type: 'text', required: true, showInTable: true },
      { key: 'councilRegNo', label: 'Council Reg No', type: 'text', required: true, showInTable: true },
      { key: 'qualification', label: 'Qualification', type: 'text', required: true, showInTable: true },
      { key: 'specialty', label: 'Specialty', type: 'text', required: true },
      { key: 'primaryBranchId', label: 'Primary Lab ID', type: 'text', defaultValue: 'LAB-DEL-01', required: true, showInTable: true },
      { key: 'experienceYears', label: 'Experience (Yrs)', type: 'number', defaultValue: 5 },
      { key: 'allowedDisciplines', label: 'Disciplines (comma-sep)', type: 'csv', defaultValue: 'HEMATOLOGY,BIOCHEMISTRY' },
      { key: 'signatureLabel', label: 'Signature Label', type: 'text' },
      { key: 'signingAuthority', label: 'Signing Authority', type: 'checkbox', defaultValue: true, showInTable: true },
      { key: 'status', label: 'Status', type: 'select', defaultValue: 'ACTIVE', options: ['ACTIVE','INACTIVE','SUSPENDED'].map((v) => ({ value: v, label: v })), showInTable: true },
    ],
  },
  {
    id: 'staff',
    group: 'People & Equipment',
    label: '9. Staff Master',
    endpoint: '/api/master/staff',
    writePermission: 'hr:manage',
    idKey: 'id',
    description: 'Employee directory, role codes, departments & branch assignments.',
    fields: [
      { key: 'employeeCode', label: 'Emp Code', type: 'text', required: true, showInTable: true },
      { key: 'fullName', label: 'Full Name', type: 'text', required: true, showInTable: true },
      { key: 'roleCode', label: 'Role Code', type: 'text', defaultValue: 'LAB_TECHNICIAN', required: true, showInTable: true },
      { key: 'primaryBranchId', label: 'Branch ID', type: 'text', defaultValue: 'LAB-DEL-01', required: true, showInTable: true },
      { key: 'department', label: 'Department', type: 'text', required: true, showInTable: true },
      { key: 'designation', label: 'Designation', type: 'text', required: true },
      { key: 'phone', label: 'Phone', type: 'text' },
      { key: 'email', label: 'Email', type: 'text' },
      { key: 'joiningDate', label: 'Joining Date', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', defaultValue: 'ACTIVE', options: ['ACTIVE','ON_LEAVE','SUSPENDED','RESIGNED'].map((v) => ({ value: v, label: v })), showInTable: true },
    ],
  },
  {
    id: 'qualifications',
    group: 'People & Equipment',
    label: '10. Qualifications & Reg.',
    endpoint: '/api/master/qualifications',
    writePermission: 'hr:manage',
    idKey: 'id',
    description: 'Degree, council registration, expiry & verification records.',
    fields: [
      { key: 'personType', label: 'Person Type', type: 'select', defaultValue: 'PATHOLOGIST', options: ['DOCTOR','PATHOLOGIST','STAFF'].map((v) => ({ value: v, label: v })), showInTable: true },
      { key: 'personId', label: 'Person ID', type: 'number', defaultValue: 1, required: true },
      { key: 'personName', label: 'Person Name', type: 'text', required: true, showInTable: true },
      { key: 'qualificationName', label: 'Qualification', type: 'text', required: true, showInTable: true },
      { key: 'institution', label: 'Institution', type: 'text', required: true },
      { key: 'registrationCouncil', label: 'Council', type: 'text', required: true },
      { key: 'registrationNumber', label: 'Reg Number', type: 'text', required: true, showInTable: true },
      { key: 'validFrom', label: 'Valid From', type: 'date' },
      { key: 'validUntil', label: 'Valid Until', type: 'date', showInTable: true },
      { key: 'status', label: 'Status', type: 'select', defaultValue: 'VERIFIED', options: ['PENDING','VERIFIED','EXPIRED'].map((v) => ({ value: v, label: v })), showInTable: true },
    ],
  },
  {
    id: 'equipment',
    group: 'People & Equipment',
    label: '11. Equipment Master',
    endpoint: '/api/master/equipment',
    writePermission: 'master:write',
    idKey: 'id',
    description: 'Analyzers, calibration due dates, AMC contracts & HL7/ASTM protocols.',
    fields: [
      { key: 'equipmentCode', label: 'Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'Instrument Name', type: 'text', required: true, showInTable: true },
      { key: 'branchId', label: 'Branch ID', type: 'text', defaultValue: 'LAB-DEL-01', required: true, showInTable: true },
      { key: 'manufacturer', label: 'Manufacturer', type: 'text', required: true },
      { key: 'model', label: 'Model', type: 'text', required: true },
      { key: 'serialNumber', label: 'Serial No', type: 'text', required: true },
      { key: 'department', label: 'Department', type: 'text', required: true },
      { key: 'interfaceProtocol', label: 'Protocol', type: 'select', defaultValue: 'HL7', options: ['HL7','ASTM','CSV','MANUAL'].map((v) => ({ value: v, label: v })), showInTable: true },
      { key: 'calibrationDueDate', label: 'Calibration Due', type: 'date', showInTable: true },
      { key: 'amcValidUntil', label: 'AMC Valid Until', type: 'date' },
      { key: 'status', label: 'Status', type: 'select', defaultValue: 'OPERATIONAL', options: ['OPERATIONAL','CALIBRATION_DUE','MAINTENANCE','RETIRED'].map((v) => ({ value: v, label: v })), showInTable: true },
    ],
  },

  // 12–18: Test & Sample Masters
  {
    id: 'test_categories',
    group: 'Test & Sample Masters',
    label: '12. Test Categories',
    endpoint: '/api/master/test-categories',
    writePermission: 'catalog:write',
    idKey: 'id',
    description: 'Top-level diagnostic departments with English & Hindi names.',
    fields: [
      { key: 'code', label: 'Category Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'Name (EN)', type: 'text', required: true, showInTable: true },
      { key: 'nameHi', label: 'Name (HI)', type: 'text', showInTable: true },
      { key: 'specialtyDeck', label: 'Specialty Deck', type: 'select', defaultValue: 'BIOCHEMISTRY', options: SPECIALTY_OPTIONS, showInTable: true },
      { key: 'sortOrder', label: 'Sort Order', type: 'number', defaultValue: 0 },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true, showInTable: true },
    ],
  },
  {
    id: 'test_subcategories',
    group: 'Test & Sample Masters',
    label: '13. Test Subcategories',
    endpoint: '/api/master/test-subcategories',
    writePermission: 'catalog:write',
    idKey: 'id',
    description: 'Clinical sub-groups linked to parent Test Category.',
    fields: [
      { key: 'categoryId', label: 'Category ID', type: 'number', required: true, showInTable: true },
      { key: 'code', label: 'Subcat Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'Name (EN)', type: 'text', required: true, showInTable: true },
      { key: 'nameHi', label: 'Name (HI)', type: 'text', showInTable: true },
      { key: 'sortOrder', label: 'Sort Order', type: 'number', defaultValue: 0 },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true, showInTable: true },
    ],
  },
  {
    id: 'test_catalog',
    group: 'Test & Sample Masters',
    label: '14. Test Catalogue',
    endpoint: '/api/master/test-catalog',
    writePermission: 'catalog:write',
    idKey: 'testCode',
    description: 'Master test list — each test enforces a strictly UNIQUE test code.',
    fields: [
      { key: 'testCode', label: 'Unique Test Code', type: 'text', required: true, placeholder: 'LIPID-01', showInTable: true },
      { key: 'name', label: 'Test Name (EN)', type: 'text', required: true, showInTable: true },
      { key: 'nameHi', label: 'Test Name (HI)', type: 'text' },
      { key: 'categoryName', label: 'Category', type: 'text', defaultValue: 'Biochemistry', required: true, showInTable: true },
      { key: 'methodName', label: 'Method', type: 'text', defaultValue: 'Photometry', required: true },
      { key: 'sampleType', label: 'Sample Type', type: 'text', defaultValue: 'Serum (SST)', required: true },
      { key: 'containerType', label: 'Container', type: 'text', defaultValue: 'Yellow Top SST', required: true },
      { key: 'specimenRepeatability', label: 'Repeatability', type: 'select', defaultValue: 'REPEATABLE', options: ['REPEATABLE','LIMITED_REPEAT','NON_REPEATABLE'].map((v) => ({ value: v, label: v })) },
      { key: 'specialtyDeck', label: 'Deck', type: 'select', defaultValue: 'BIOCHEMISTRY', options: SPECIALTY_OPTIONS },
      { key: 'tatHours', label: 'TAT (hrs)', type: 'number', defaultValue: 12, required: true, showInTable: true },
      { key: 'urgentTatHours', label: 'Urgent TAT (hrs)', type: 'number', defaultValue: 4 },
      { key: 'mrpInr', label: 'MRP (INR)', type: 'number', defaultValue: 500, required: true, showInTable: true },
      { key: 'offerPriceInr', label: 'Offer Price (INR)', type: 'number', defaultValue: 399, required: true, showInTable: true },
      { key: 'defaultPerformingLabId', label: 'Performing Lab ID', type: 'text', defaultValue: 'LAB-DEL-01', required: true, showInTable: true },
      { key: 'defaultIssuingLabId', label: 'Report Issuing Lab ID', type: 'text', defaultValue: 'LAB-DEL-01', required: true },
      { key: 'isOutsourced', label: 'Outsourced', type: 'checkbox', defaultValue: false },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true, showInTable: true },
    ],
  },
  {
    id: 'test_methods',
    group: 'Test & Sample Masters',
    label: '15. Test Methods',
    endpoint: '/api/master/test-methods',
    writePermission: 'catalog:write',
    idKey: 'id',
    description: 'Analytical methodologies, assay principles & standard references.',
    fields: [
      { key: 'code', label: 'Method Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'Method Name', type: 'text', required: true, showInTable: true },
      { key: 'principle', label: 'Principle', type: 'text', required: true, showInTable: true },
      { key: 'standardRef', label: 'Standard Ref', type: 'text', showInTable: true },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true, showInTable: true },
    ],
  },
  {
    id: 'sample_requirements',
    group: 'Test & Sample Masters',
    label: '16. Sample Requirements',
    endpoint: '/api/master/sample-requirements',
    writePermission: 'catalog:write',
    idKey: 'id',
    description: 'Specimen types, minimum volume, fasting & transport rules.',
    fields: [
      { key: 'code', label: 'Code', type: 'text', required: true, showInTable: true },
      { key: 'sampleType', label: 'Sample Type', type: 'text', required: true, showInTable: true },
      { key: 'minimumVolume', label: 'Min Volume', type: 'text', required: true, showInTable: true },
      { key: 'fastingRequired', label: 'Fasting Req.', type: 'checkbox', defaultValue: false, showInTable: true },
      { key: 'fastingHours', label: 'Fasting Hrs', type: 'number', defaultValue: 0 },
      { key: 'collectionInstructions', label: 'Collection Instructions', type: 'text', required: true },
      { key: 'transportConditions', label: 'Transport', type: 'text', defaultValue: '2-8°C Cold Chain', required: true, showInTable: true },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true },
    ],
  },
  {
    id: 'containers',
    group: 'Test & Sample Masters',
    label: '17. Tubes & Containers',
    endpoint: '/api/master/containers',
    writePermission: 'catalog:write',
    idKey: 'id',
    description: 'Vacutainer cap colors, additives, capacity & order of draw.',
    fields: [
      { key: 'code', label: 'Code', type: 'text', required: true, showInTable: true },
      { key: 'name', label: 'Container Name', type: 'text', required: true, showInTable: true },
      { key: 'capColor', label: 'Cap Color', type: 'text', required: true, showInTable: true },
      { key: 'additive', label: 'Additive', type: 'text', required: true, showInTable: true },
      { key: 'drawOrder', label: 'Order of Draw', type: 'number', defaultValue: 1, showInTable: true },
      { key: 'volumeCapacity', label: 'Capacity', type: 'text', required: true, showInTable: true },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true },
    ],
  },
  {
    id: 'sample_stability',
    group: 'Test & Sample Masters',
    label: '18. Stability Rules',
    endpoint: '/api/master/sample-stability',
    writePermission: 'catalog:write',
    idKey: 'id',
    description: 'Ambient, refrigerated, frozen stability limits & rejection criteria.',
    fields: [
      { key: 'sampleRequirementId', label: 'Sample Req ID', type: 'number', required: true, showInTable: true },
      { key: 'containerId', label: 'Container ID', type: 'number', required: true, showInTable: true },
      { key: 'ambientHours', label: 'Ambient (hrs)', type: 'number', defaultValue: 6, showInTable: true },
      { key: 'refrigeratedHours', label: '2-8°C (hrs)', type: 'number', defaultValue: 24, showInTable: true },
      { key: 'frozenDays', label: 'Frozen (days)', type: 'number', defaultValue: 7, showInTable: true },
      { key: 'rejectionCriteria', label: 'Rejection Criteria', type: 'text', required: true, showInTable: true },
      { key: 'notes', label: 'Notes', type: 'text' },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true },
    ],
  },

  // 19–22: Mapping, Effective-Date Versioning & Packages
  {
    id: 'test_mappings',
    group: 'Mapping, Versioning & Packages',
    label: '19. Lab & Scope Mapping',
    endpoint: '/api/master/test-mappings',
    writePermission: 'mapping:write',
    idKey: 'id',
    description: 'Separately records Performing Lab, Issuing Lab, Accreditation Status, Approved Scope & Authorized Signatory.',
    fields: [
      { key: 'testCode', label: 'Test Code', type: 'text', required: true, showInTable: true },
      { key: 'sourceBranchId', label: 'Source Branch', type: 'text', defaultValue: 'LAB-DEL-01', required: true, showInTable: true },
      { key: 'performingLabId', label: 'Performing Lab', type: 'text', defaultValue: 'LAB-DEL-01', required: true, showInTable: true },
      { key: 'issuingLabId', label: 'Report Issuing Lab', type: 'text', defaultValue: 'LAB-DEL-01', required: true, showInTable: true },
      { key: 'accreditationStatus', label: 'Accreditation', type: 'select', defaultValue: 'NON_ACCREDITED', options: ['NABL_ACCREDITED','NON_ACCREDITED','IN_PROCESS','EXPIRED'].map((v) => ({ value: v, label: v })), showInTable: true },
      { key: 'nablCertNo', label: 'NABL Cert No', type: 'text' },
      { key: 'approvedScope', label: 'Approved Scope', type: 'text', required: true, showInTable: true },
      { key: 'authorizedProfessionalName', label: 'Authorized Signatory', type: 'text', showInTable: true },
      { key: 'isOutsourced', label: 'Outsourced', type: 'checkbox', defaultValue: false },
      { key: 'effectiveFrom', label: 'Effective From', type: 'date', defaultValue: '2026-01-01', required: true },
      { key: 'effectiveTo', label: 'Effective To', type: 'date' },
    ],
  },
  {
    id: 'test_tat_configs',
    group: 'Mapping, Versioning & Packages',
    label: '20. TAT Config (Versioned)',
    endpoint: '/api/master/test-tat-configs',
    writePermission: 'catalog:write',
    idKey: 'id',
    description: 'Effective-date versioned routine/urgent TAT & cutoff timings per branch.',
    fields: [
      { key: 'testCode', label: 'Test Code', type: 'text', required: true, showInTable: true },
      { key: 'branchId', label: 'Branch ID', type: 'text', defaultValue: 'LAB-DEL-01', required: true, showInTable: true },
      { key: 'routineTatHours', label: 'Routine TAT (hrs)', type: 'number', defaultValue: 12, required: true, showInTable: true },
      { key: 'urgentTatHours', label: 'Urgent TAT (hrs)', type: 'number', defaultValue: 4, required: true, showInTable: true },
      { key: 'cutoffTime', label: 'Cutoff Time', type: 'text', defaultValue: '17:00', required: true, showInTable: true },
      { key: 'workingDays', label: 'Working Days', type: 'text', defaultValue: 'MON-SUN', required: true },
      { key: 'effectiveFrom', label: 'Effective From', type: 'date', defaultValue: '2026-01-01', required: true, showInTable: true },
      { key: 'effectiveTo', label: 'Effective To', type: 'date' },
    ],
  },
  {
    id: 'test_prices',
    group: 'Mapping, Versioning & Packages',
    label: '21a. Pricing & Offers (Ver.)',
    endpoint: '/api/master/test-prices',
    writePermission: 'pricing:write',
    idKey: 'id',
    description: 'Effective-date versioned MRP, Offer, B2B tariff & GST % per state.',
    fields: [
      { key: 'testCode', label: 'Test Code', type: 'text', required: true, showInTable: true },
      { key: 'stateCode', label: 'State (or ALL)', type: 'text', defaultValue: 'ALL', required: true, showInTable: true },
      { key: 'mrpInr', label: 'MRP (INR)', type: 'number', required: true, showInTable: true },
      { key: 'offerPriceInr', label: 'Offer (INR)', type: 'number', required: true, showInTable: true },
      { key: 'b2bPriceInr', label: 'B2B (INR)', type: 'number' },
      { key: 'gstPercent', label: 'GST %', type: 'number', defaultValue: 0 },
      { key: 'offerLabel', label: 'Offer Label', type: 'text', showInTable: true },
      { key: 'effectiveFrom', label: 'Effective From', type: 'date', defaultValue: '2026-04-01', required: true, showInTable: true },
      { key: 'effectiveTo', label: 'Effective To', type: 'date' },
      { key: 'changeReason', label: 'Change Reason', type: 'text', defaultValue: 'Scheduled tariff revision', required: true },
    ],
  },
  {
    id: 'test_ref_ranges',
    group: 'Mapping, Versioning & Packages',
    label: '21b. Ref. Ranges (Ver.)',
    endpoint: '/api/master/test-reference-ranges',
    writePermission: 'catalog:write',
    idKey: 'id',
    description: 'Effective-date versioned biological reference & panic ranges.',
    fields: [
      { key: 'testCode', label: 'Test Code', type: 'text', required: true, showInTable: true },
      { key: 'parameterCode', label: 'Param Code', type: 'text', required: true, showInTable: true },
      { key: 'parameterLabel', label: 'Label', type: 'text', required: true, showInTable: true },
      { key: 'unit', label: 'Unit', type: 'text', required: true, showInTable: true },
      { key: 'gender', label: 'Gender', type: 'select', defaultValue: 'ALL', options: ['ALL','M','F'].map((v) => ({ value: v, label: v })), showInTable: true },
      { key: 'ageMinYears', label: 'Min Age', type: 'number', defaultValue: 0 },
      { key: 'ageMaxYears', label: 'Max Age', type: 'number', defaultValue: 125 },
      { key: 'refLow', label: 'Ref Low', type: 'text' },
      { key: 'refHigh', label: 'Ref High', type: 'text' },
      { key: 'refText', label: 'Ref Text', type: 'text', required: true, showInTable: true },
      { key: 'panicLow', label: 'Panic Low', type: 'text' },
      { key: 'panicHigh', label: 'Panic High', type: 'text' },
      { key: 'effectiveFrom', label: 'Effective From', type: 'date', defaultValue: '2026-01-01', required: true, showInTable: true },
      { key: 'effectiveTo', label: 'Effective To', type: 'date' },
    ],
  },
  {
    id: 'health_packages',
    group: 'Mapping, Versioning & Packages',
    label: '22. Health Packages',
    endpoint: '/api/master/health-packages',
    writePermission: 'pricing:write',
    idKey: 'id',
    description: 'Bundle unique test codes into versioned state-scoped health checkup packages.',
    fields: [
      { key: 'id', label: 'Package Code', type: 'text', required: true, placeholder: 'PKG-EXEC-01', showInTable: true },
      { key: 'name', label: 'Package Name (EN)', type: 'text', required: true, showInTable: true },
      { key: 'nameHi', label: 'Package Name (HI)', type: 'text' },
      { key: 'tagline', label: 'Tagline', type: 'text', required: true },
      { key: 'testCodes', label: 'Test Codes (comma-sep)', type: 'csv', defaultValue: 'CBC-01,HBA1C-01', required: true, showInTable: true },
      { key: 'applicableStates', label: 'States (comma-sep)', type: 'csv', defaultValue: 'DL,MH', required: true },
      { key: 'mrpInr', label: 'MRP (INR)', type: 'number', required: true, showInTable: true },
      { key: 'offerPriceInr', label: 'Offer (INR)', type: 'number', required: true, showInTable: true },
      { key: 'idealFor', label: 'Ideal For', type: 'text', defaultValue: 'Adults 18+', required: true },
      { key: 'fastingRequired', label: 'Fasting Req.', type: 'checkbox', defaultValue: false },
      { key: 'effectiveFrom', label: 'Effective From', type: 'date', defaultValue: '2026-01-01', required: true },
      { key: 'effectiveTo', label: 'Effective To', type: 'date' },
      { key: 'active', label: 'Active', type: 'checkbox', defaultValue: true, showInTable: true },
    ],
  },
];

const GROUP_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  'Organization & Network': Building2,
  'People & Equipment': Stethoscope,
  'Test & Sample Masters': FlaskConical,
  'Mapping, Versioning & Packages': Layers,
};

export function MasterDataConsole() {
  const { currentUser, firebaseUser, demoMode } = useAppState();
  const { t } = useI18n();
  const [selectedEntityId, setSelectedEntityId] = useState<string>('organizations');
  const [items, setItems] = useState<Record<string, unknown>[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, unknown>>({});

  const entity = useMemo(
    () => MASTER_ENTITIES.find((e) => e.id === selectedEntityId) || MASTER_ENTITIES[0],
    [selectedEntityId],
  );

  const canWrite = hasPermission(currentUser, entity.writePermission);

  const groups = useMemo(() => {
    const map = new Map<string, MasterEntityConfig[]>();
    for (const cfg of MASTER_ENTITIES) {
      const list = map.get(cfg.group) || [];
      list.push(cfg);
      map.set(cfg.group, list);
    }
    return Array.from(map.entries());
  }, []);

  const fetchItems = useCallback(async () => {
    if (demoMode || !firebaseUser) {
      setItems([]);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await authFetch(`${entity.endpoint}${entity.filterQuery || ''}`);
      const data = (await res.json()) as { ok: boolean; items?: Record<string, unknown>[]; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load master records.');
      }
      setItems(data.items || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch records.');
    } finally {
      setLoading(false);
    }
  }, [entity, demoMode, firebaseUser]);

  useEffect(() => {
    setFormOpen(false);
    setEditing(false);
    setFeedback(null);
    setSearch('');
    void fetchItems();
  }, [fetchItems]);

  const openNewForm = () => {
    const defaults: Record<string, unknown> = {};
    for (const f of entity.fields) {
      defaults[f.key] = f.defaultValue ?? (f.type === 'checkbox' ? false : '');
    }
    setFormValues(defaults);
    setEditing(false);
    setFormOpen(true);
    setError(null);
    setFeedback(null);
  };

  const openEditForm = (row: Record<string, unknown>) => {
    const values: Record<string, unknown> = { ...row };
    for (const f of entity.fields) {
      if (f.type === 'csv' && Array.isArray(row[f.key])) {
        values[f.key] = (row[f.key] as string[]).join(',');
      } else if (values[f.key] == null) {
        values[f.key] = f.type === 'checkbox' ? false : '';
      }
    }
    setFormValues(values);
    setEditing(true);
    setFormOpen(true);
    setError(null);
    setFeedback(null);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const payload: Record<string, unknown> = { isUpdate: editing };
      if (editing && formValues.id != null && entity.idKey === 'id') {
        payload.id = Number(formValues.id) || formValues.id;
      }
      for (const f of entity.fields) {
        const raw = formValues[f.key];
        if (f.type === 'checkbox') payload[f.key] = Boolean(raw);
        else if (f.type === 'number') payload[f.key] = raw === '' || raw == null ? undefined : Number(raw);
        else if (f.type === 'csv') {
          payload[f.key] = String(raw || '')
            .split(',')
            .map((s) => s.trim().toUpperCase())
            .filter(Boolean);
        } else if (raw === '') payload[f.key] = undefined;
        else payload[f.key] = raw;
      }
      const res = await authFetch(entity.endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { ok: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to save record.');
      }
      setFeedback(`Saved ${entity.label} record to PostgreSQL.`);
      setFormOpen(false);
      await fetchItems();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((row) => JSON.stringify(row).toLowerCase().includes(q));
  }, [items, search]);

  const tableFields = entity.fields.filter((f) => f.showInTable);

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Database className="w-5 h-5 text-[#0284C7]" />
            <span>{t('master.title')}</span>
          </h2>
          <p className="text-xs text-slate-600 mt-0.5">{t('master.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-semibold text-[#0F766E]">
          <ShieldCheck className="w-4 h-4" />
          <span>PostgreSQL RLS · Audit Logged</span>
        </div>
      </div>

      {demoMode && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 text-xs text-amber-950">
          Live PostgreSQL Master Data CRUD requires a verified Firebase login (Google SSO or Staff
          Email login). Sign in with <span className="font-mono font-semibold">alibrary.in@gmail.com</span>{' '}
          to view and edit all 22 live tables.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left Navigation — All 22 Modules */}
        <aside className="lg:col-span-3 bg-white border border-slate-200 rounded-lg p-3 space-y-4 max-h-[75vh] overflow-y-auto">
          {groups.map(([groupName, cfgs]) => {
            const Icon = GROUP_ICONS[groupName] || MapPin;
            return (
              <div key={groupName} className="space-y-1">
                <div className="px-2 py-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  <Icon className="w-3.5 h-3.5 text-[#0284C7]" />
                  <span>{groupName}</span>
                </div>
                {cfgs.map((cfg) => (
                  <button
                    key={cfg.id}
                    type="button"
                    onClick={() => setSelectedEntityId(cfg.id)}
                    className={`w-full text-left px-2.5 py-1.5 rounded text-xs font-medium transition-colors cursor-pointer ${
                      cfg.id === entity.id
                        ? 'bg-slate-900 text-white'
                        : 'text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {cfg.label}
                  </button>
                ))}
              </div>
            );
          })}
        </aside>

        {/* Right Workspace */}
        <div className="lg:col-span-9 space-y-4">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{entity.label}</h3>
                <p className="text-xs text-slate-500 mt-0.5">{entity.description}</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void fetchItems()}
                  disabled={loading || demoMode}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium border border-slate-200 rounded hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                  <span>{t('common.refresh')}</span>
                </button>
                {canWrite && !demoMode && (
                  <button
                    type="button"
                    onClick={openNewForm}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-[#0284C7] rounded cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('common.addNew')}</span>
                  </button>
                )}
              </div>
            </div>

            {error && (
              <div className="p-3 rounded border border-rose-200 bg-rose-50 text-xs text-rose-900">
                {error}
              </div>
            )}
            {feedback && (
              <div className="p-3 rounded border border-emerald-200 bg-emerald-50 text-xs text-emerald-900">
                {feedback}
              </div>
            )}

            {/* Inline Create / Edit Form */}
            {formOpen && (
              <form
                onSubmit={handleSave}
                className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3"
              >
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-slate-900">
                    {editing ? `Edit — ${entity.label}` : `Create New — ${entity.label}`}
                  </div>
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {entity.fields.map((f) => (
                    <div key={f.key} className={f.type === 'checkbox' ? 'flex items-center gap-2 pt-5' : ''}>
                      {f.type === 'checkbox' ? (
                        <>
                          <input
                            id={`field-${f.key}`}
                            type="checkbox"
                            checked={Boolean(formValues[f.key])}
                            onChange={(e) =>
                              setFormValues((prev) => ({ ...prev, [f.key]: e.target.checked }))
                            }
                            className="w-4 h-4 rounded border-slate-300"
                          />
                          <label htmlFor={`field-${f.key}`} className="text-xs font-medium text-slate-700">
                            {f.label}
                          </label>
                        </>
                      ) : (
                        <>
                          <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                            {f.label} {f.required && <span className="text-rose-600">*</span>}
                          </label>
                          {f.type === 'select' ? (
                            <select
                              value={String(formValues[f.key] ?? f.defaultValue ?? '')}
                              onChange={(e) =>
                                setFormValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                              }
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded"
                            >
                              {f.options?.map((o) => (
                                <option key={o.value} value={o.value}>
                                  {o.label}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              type={f.type === 'csv' ? 'text' : f.type}
                              required={f.required}
                              disabled={editing && f.key === entity.idKey && entity.idKey !== 'id'}
                              placeholder={f.placeholder}
                              value={String(formValues[f.key] ?? '')}
                              onChange={(e) =>
                                setFormValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                              }
                              step={f.type === 'number' ? 'any' : undefined}
                              className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded disabled:bg-slate-100"
                            />
                          )}
                        </>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
                  <button
                    type="button"
                    onClick={() => setFormOpen(false)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded hover:bg-slate-100 cursor-pointer"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-[#0284C7] rounded cursor-pointer disabled:opacity-60"
                  >
                    {saving ? 'Saving...' : t('common.save')}
                  </button>
                </div>
              </form>
            )}

            {/* Search & Count */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative max-w-sm w-full">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder={t('common.search')}
                  className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-md"
                />
              </div>
              <div className="text-[11px] font-mono text-slate-500">
                {filteredItems.length} record(s)
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-md">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                  <tr>
                    {tableFields.map((f) => (
                      <th key={f.key} className="py-2 px-3 whitespace-nowrap font-semibold">
                        {f.label}
                      </th>
                    ))}
                    {canWrite && <th className="py-2 px-3 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={tableFields.length + 1} className="py-6 text-center text-slate-500">
                        {t('common.loading')}
                      </td>
                    </tr>
                  ) : filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={tableFields.length + 1} className="py-6 text-center text-slate-500">
                        {t('common.noRecords')}
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((row, idx) => (
                      <tr key={String(row[entity.idKey] ?? idx)} className="hover:bg-slate-50/70">
                        {tableFields.map((f) => {
                          const val = row[f.key];
                          const rendered = Array.isArray(val)
                            ? val.join(', ')
                            : typeof val === 'boolean'
                              ? val
                                ? 'Yes'
                                : 'No'
                              : val == null || val === ''
                                ? '—'
                                : String(val);
                          return (
                            <td key={f.key} className="py-2 px-3 whitespace-nowrap text-slate-800">
                              {f.key.toLowerCase().includes('code') || f.key.toLowerCase().includes('id')
                                ? <span className="font-mono text-[11px]">{rendered}</span>
                                : rendered}
                            </td>
                          );
                        })}
                        {canWrite && (
                          <td className="py-2 px-3 text-right">
                            <button
                              type="button"
                              onClick={() => openEditForm(row)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#0284C7] border border-sky-200 rounded hover:bg-sky-50 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>{t('common.edit')}</span>
                            </button>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
