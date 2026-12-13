import mongoose, { type Document, Schema } from 'mongoose';

export type ApplicationStatus = 'APPLIED' | 'ALLOTTED' | 'NOT_ALLOTTED';

export interface IApplication extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  ipoId: mongoose.Types.ObjectId;
  applicantName: string;
  panEncrypted: string;
  upiEncrypted: string;
  status: ApplicationStatus;
  isDeleted: boolean;
  deletedAt: Date | null;
  deletedBy: mongoose.Types.ObjectId | null;
  createdBy: mongoose.Types.ObjectId;
  updatedBy: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const applicationSchema = new Schema<IApplication>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    ipoId: {
      type: Schema.Types.ObjectId,
      ref: 'Ipo',
      required: true,
    },
    applicantName: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 120,
    },
    panEncrypted: {
      type: String,
      required: true,
    },
    upiEncrypted: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['APPLIED', 'ALLOTTED', 'NOT_ALLOTTED'],
      required: true,
      default: 'APPLIED',
    },
    isDeleted: {
      type: Boolean,
      required: true,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  {
    timestamps: true,
    collection: 'applications',
  },
);

applicationSchema.index({ userId: 1, ipoId: 1, isDeleted: 1 });
applicationSchema.index({ ipoId: 1, isDeleted: 1 });
applicationSchema.index({ userId: 1, isDeleted: 1, status: 1 });
applicationSchema.index({ isDeleted: 1, updatedAt: -1 });

export const Application = mongoose.model<IApplication>('Application', applicationSchema);
