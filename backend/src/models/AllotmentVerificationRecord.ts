import mongoose, { type Document, Schema } from 'mongoose';
import type { ApplicationStatus } from './Application.js';
import type { RegistrarCode } from './Ipo.js';

export type VerificationSourceType = 'MOCK_PROVIDER' | 'OFFICIAL_API' | 'CSV_XLSX_IMPORT';
export type VerificationMatchType =
  'EXACT_PAN' | 'NAME_AND_UPI' | 'NAME_ONLY' | 'UNMATCHED' | 'AMBIGUOUS' | 'PROVIDER_LOOKUP';
export type VerificationReviewState =
  'AUTO_APPLIED' | 'PENDING_REVIEW' | 'APPROVED_AND_APPLIED' | 'RETRY_SCHEDULED' | 'DISMISSED';

export type ReportedAllotmentOutcome =
  | 'ALLOTTED'
  | 'NOT_ALLOTTED'
  | 'RESULT_NOT_PUBLISHED'
  | 'AMBIGUOUS'
  | 'NOT_FOUND'
  | 'PROVIDER_UNAVAILABLE'
  | 'CAPTCHA_OR_AUTH_REQUIRED'
  | 'CONSENT_REQUIRED'
  | 'FEASIBILITY_BLOCKED';

export interface IAllotmentVerificationRecord extends Document {
  _id: mongoose.Types.ObjectId;
  ipoId: mongoose.Types.ObjectId;
  applicationId: mongoose.Types.ObjectId | null;
  userId: mongoose.Types.ObjectId | null;
  batchId: mongoose.Types.ObjectId | null;
  runId: mongoose.Types.ObjectId | null;
  sourceType: VerificationSourceType;
  providerCode: RegistrarCode;
  rowNumber: number | null;
  applicantNameSnapshot: string;
  panMasked: string;
  panHmac?: string;
  externalReference: string;
  matchType: VerificationMatchType;
  confidence: number;
  reportedOutcome: ReportedAllotmentOutcome;
  allottedUnits: number | null;
  previousApplicationStatus: ApplicationStatus | null;
  appliedStatus: ApplicationStatus | null;
  dualConsentAuthorized: boolean;
  reviewState: VerificationReviewState;
  retryCount: number;
  nextRetryAt: Date | null;
  remarks: string;
  resolvedByAdminId: mongoose.Types.ObjectId | null;
  resolvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

const allotmentVerificationRecordSchema = new Schema<IAllotmentVerificationRecord>(
  {
    ipoId: {
      type: Schema.Types.ObjectId,
      ref: 'Ipo',
      required: true,
    },
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: 'Application',
      default: null,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    batchId: {
      type: Schema.Types.ObjectId,
      ref: 'AllotmentImportBatch',
      default: null,
    },
    runId: {
      type: Schema.Types.ObjectId,
      ref: 'AllotmentCheckRun',
      default: null,
    },
    sourceType: {
      type: String,
      enum: ['MOCK_PROVIDER', 'OFFICIAL_API', 'CSV_XLSX_IMPORT'],
      required: true,
    },
    providerCode: {
      type: String,
      enum: ['NONE', 'MOCK_REGISTRAR', 'KFINTECH', 'LINKINTIME', 'BIGSHARE', 'CAMEO', 'SKYLINE'],
      required: true,
    },
    rowNumber: {
      type: Number,
      default: null,
    },
    applicantNameSnapshot: {
      type: String,
      trim: true,
      maxlength: 140,
      default: '',
    },
    panMasked: {
      type: String,
      trim: true,
      maxlength: 20,
      default: '**********',
    },
    panHmac: {
      type: String,
      select: false,
      default: '',
    },
    externalReference: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    matchType: {
      type: String,
      enum: ['EXACT_PAN', 'NAME_AND_UPI', 'NAME_ONLY', 'UNMATCHED', 'AMBIGUOUS', 'PROVIDER_LOOKUP'],
      required: true,
    },
    confidence: {
      type: Number,
      required: true,
      min: 0,
      max: 1,
      default: 0,
    },
    reportedOutcome: {
      type: String,
      enum: [
        'ALLOTTED',
        'NOT_ALLOTTED',
        'RESULT_NOT_PUBLISHED',
        'AMBIGUOUS',
        'NOT_FOUND',
        'PROVIDER_UNAVAILABLE',
        'CAPTCHA_OR_AUTH_REQUIRED',
        'CONSENT_REQUIRED',
        'FEASIBILITY_BLOCKED',
      ],
      required: true,
    },
    allottedUnits: {
      type: Number,
      default: null,
    },
    previousApplicationStatus: {
      type: String,
      enum: ['APPLIED', 'ALLOTTED', 'NOT_ALLOTTED', null],
      default: null,
    },
    appliedStatus: {
      type: String,
      enum: ['APPLIED', 'ALLOTTED', 'NOT_ALLOTTED', null],
      default: null,
    },
    dualConsentAuthorized: {
      type: Boolean,
      required: true,
      default: false,
    },
    reviewState: {
      type: String,
      enum: [
        'AUTO_APPLIED',
        'PENDING_REVIEW',
        'APPROVED_AND_APPLIED',
        'RETRY_SCHEDULED',
        'DISMISSED',
      ],
      required: true,
      default: 'PENDING_REVIEW',
    },
    retryCount: {
      type: Number,
      required: true,
      default: 0,
    },
    nextRetryAt: {
      type: Date,
      default: null,
    },
    remarks: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    resolvedByAdminId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    collection: 'allotment_verification_records',
  },
);

allotmentVerificationRecordSchema.index({ ipoId: 1, reviewState: 1, createdAt: -1 });
allotmentVerificationRecordSchema.index({ batchId: 1, rowNumber: 1 });
allotmentVerificationRecordSchema.index({ applicationId: 1, reviewState: 1, nextRetryAt: 1 });
allotmentVerificationRecordSchema.index({ runId: 1 });

export const AllotmentVerificationRecord = mongoose.model<IAllotmentVerificationRecord>(
  'AllotmentVerificationRecord',
  allotmentVerificationRecordSchema,
);
