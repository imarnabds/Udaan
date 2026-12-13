import mongoose, { type Document, Schema } from 'mongoose';

export type IpoRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface IIpoRequest extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  ipoId: mongoose.Types.ObjectId;
  status: IpoRequestStatus;
  requestedAt: Date;
  reviewedBy: mongoose.Types.ObjectId | null;
  reviewedAt: Date | null;
  rejectionReason: string;
  createdAt: Date;
  updatedAt: Date;
}

const ipoRequestSchema = new Schema<IIpoRequest>(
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
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      required: true,
      default: 'PENDING',
    },
    requestedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    reviewedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
  },
  {
    timestamps: true,
    collection: 'ipo_requests',
  },
);

// Prevent duplicate PENDING or APPROVED requests for the same user + IPO while retaining historical rejected records
ipoRequestSchema.index(
  { userId: 1, ipoId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['PENDING', 'APPROVED'] } },
  },
);
ipoRequestSchema.index({ status: 1, requestedAt: -1 });
ipoRequestSchema.index({ userId: 1, requestedAt: -1 });
ipoRequestSchema.index({ ipoId: 1, status: 1 });

export const IpoRequest = mongoose.model<IIpoRequest>('IpoRequest', ipoRequestSchema);
