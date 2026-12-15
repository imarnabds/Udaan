import mongoose, { type Document, Schema } from 'mongoose';
import type { RegistrarCode } from './Ipo.js';

export type ImportBatchApplyMode = 'PREVIEW' | 'APPLY_EXACT_MATCHES';
export type ImportBatchStatus = 'PREVIEWED' | 'APPLIED' | 'PARTIAL_REVIEW';

export interface IAllotmentImportBatch extends Document {
  _id: mongoose.Types.ObjectId;
  ipoId: mongoose.Types.ObjectId;
  uploadedByAdminId: mongoose.Types.ObjectId;
  sourceRegistrar: RegistrarCode;
  fileName: string;
  fileType: 'CSV' | 'XLSX';
  fileSha256: string;
  applyMode: ImportBatchApplyMode;
  status: ImportBatchStatus;
  summary: {
    totalRows: number;
    exactMatches: number;
    appliedCount: number;
    pendingReviewCount: number;
    unmatchedCount: number;
    ambiguousCount: number;
    notPublishedCount: number;
    skippedAlreadyDecidedCount: number;
  };
  createdAt: Date;
  updatedAt: Date;
}

const allotmentImportBatchSchema = new Schema<IAllotmentImportBatch>(
  {
    ipoId: {
      type: Schema.Types.ObjectId,
      ref: 'Ipo',
      required: true,
    },
    uploadedByAdminId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    sourceRegistrar: {
      type: String,
      enum: ['NONE', 'MOCK_REGISTRAR', 'KFINTECH', 'LINKINTIME', 'BIGSHARE', 'CAMEO', 'SKYLINE'],
      required: true,
      default: 'NONE',
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    fileType: {
      type: String,
      enum: ['CSV', 'XLSX'],
      required: true,
    },
    fileSha256: {
      type: String,
      required: true,
      trim: true,
      maxlength: 64,
    },
    applyMode: {
      type: String,
      enum: ['PREVIEW', 'APPLY_EXACT_MATCHES'],
      required: true,
      default: 'PREVIEW',
    },
    status: {
      type: String,
      enum: ['PREVIEWED', 'APPLIED', 'PARTIAL_REVIEW'],
      required: true,
      default: 'PREVIEWED',
    },
    summary: {
      totalRows: { type: Number, required: true, default: 0 },
      exactMatches: { type: Number, required: true, default: 0 },
      appliedCount: { type: Number, required: true, default: 0 },
      pendingReviewCount: { type: Number, required: true, default: 0 },
      unmatchedCount: { type: Number, required: true, default: 0 },
      ambiguousCount: { type: Number, required: true, default: 0 },
      notPublishedCount: { type: Number, required: true, default: 0 },
      skippedAlreadyDecidedCount: { type: Number, required: true, default: 0 },
    },
  },
  {
    timestamps: true,
    collection: 'allotment_import_batches',
  },
);

allotmentImportBatchSchema.index({ ipoId: 1, createdAt: -1 });

export const AllotmentImportBatch = mongoose.model<IAllotmentImportBatch>(
  'AllotmentImportBatch',
  allotmentImportBatchSchema,
);
