import mongoose, { type Document, Schema } from 'mongoose';

export type CheckRunTrigger = 'SCHEDULER' | 'MANUAL_ADMIN';
export type CheckRunStatus = 'COMPLETED' | 'COMPLETED_WITH_ERRORS' | 'SKIPPED_LOCKED';

export interface IAllotmentCheckRun extends Document {
  _id: mongoose.Types.ObjectId;
  ipoId: mongoose.Types.ObjectId | null;
  triggeredByAdminId: mongoose.Types.ObjectId | null;
  trigger: CheckRunTrigger;
  status: CheckRunStatus;
  metrics: {
    iposEvaluated: number;
    applicationsEvaluated: number;
    executedProviderLookups: number;
    allottedUpdates: number;
    notAllottedUpdates: number;
    retainedAppliedForRetry: number;
    flaggedForAdminReview: number;
    blockedNoConsent: number;
    blockedFeasibility: number;
    skippedRetryCooldown: number;
  };
  errorSummary: string;
  startedAt: Date;
  finishedAt: Date;
}

const allotmentCheckRunSchema = new Schema<IAllotmentCheckRun>(
  {
    ipoId: {
      type: Schema.Types.ObjectId,
      ref: 'Ipo',
      default: null,
    },
    triggeredByAdminId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    trigger: {
      type: String,
      enum: ['SCHEDULER', 'MANUAL_ADMIN'],
      required: true,
    },
    status: {
      type: String,
      enum: ['COMPLETED', 'COMPLETED_WITH_ERRORS', 'SKIPPED_LOCKED'],
      required: true,
    },
    metrics: {
      iposEvaluated: { type: Number, required: true, default: 0 },
      applicationsEvaluated: { type: Number, required: true, default: 0 },
      executedProviderLookups: { type: Number, required: true, default: 0 },
      allottedUpdates: { type: Number, required: true, default: 0 },
      notAllottedUpdates: { type: Number, required: true, default: 0 },
      retainedAppliedForRetry: { type: Number, required: true, default: 0 },
      flaggedForAdminReview: { type: Number, required: true, default: 0 },
      blockedNoConsent: { type: Number, required: true, default: 0 },
      blockedFeasibility: { type: Number, required: true, default: 0 },
      skippedRetryCooldown: { type: Number, required: true, default: 0 },
    },
    errorSummary: {
      type: String,
      trim: true,
      maxlength: 600,
      default: '',
    },
    startedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    finishedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    collection: 'allotment_check_runs',
  },
);

allotmentCheckRunSchema.index({ startedAt: -1 });
allotmentCheckRunSchema.index({ ipoId: 1, startedAt: -1 });

export const AllotmentCheckRun = mongoose.model<IAllotmentCheckRun>(
  'AllotmentCheckRun',
  allotmentCheckRunSchema,
);
