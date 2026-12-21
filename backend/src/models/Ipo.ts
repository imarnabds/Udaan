import mongoose, { type Document, Schema } from 'mongoose';

export type IpoStatus = 'UPCOMING' | 'OPEN' | 'CLOSED' | 'LISTED';
export type PublicationStatus = 'DRAFT' | 'PUBLISHED';
export type RegistrarCode =
  'NONE' | 'MOCK_REGISTRAR' | 'KFINTECH' | 'LINKINTIME' | 'BIGSHARE' | 'CAMEO' | 'SKYLINE';

export interface IIpo extends Document {
  _id: mongoose.Types.ObjectId;
  companyName: string;
  ipoName: string;
  ipoPrice: number | null;
  openDate: Date;
  closeDate: Date;
  listingDate: Date | null;
  status: IpoStatus;
  publicationStatus: PublicationStatus;
  publishedAt: Date | null;
  isActive: boolean;
  description: string;
  registrarCode: RegistrarCode;
  registrarReferenceId: string;
  autoAllotmentCheckEnabled: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const ipoSchema = new Schema<IIpo>(
  {
    companyName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 140,
    },
    ipoName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 140,
    },
    ipoPrice: {
      type: Number,
      default: null,
      validate: {
        validator: (val: number | null | undefined) =>
          val === null ||
          val === undefined ||
          (typeof val === 'number' && Number.isFinite(val) && val > 0),
        message: 'IPO Price must be a positive number',
      },
    },
    openDate: {
      type: Date,
      required: true,
    },
    closeDate: {
      type: Date,
      required: true,
    },
    listingDate: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ['UPCOMING', 'OPEN', 'CLOSED', 'LISTED'],
      required: true,
      default: 'UPCOMING',
    },
    publicationStatus: {
      type: String,
      enum: ['DRAFT', 'PUBLISHED'],
      required: true,
      default: 'DRAFT',
    },
    publishedAt: {
      type: Date,
      default: null,
    },
    isActive: {
      type: Boolean,
      required: true,
      default: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    registrarCode: {
      type: String,
      enum: ['NONE', 'MOCK_REGISTRAR', 'KFINTECH', 'LINKINTIME', 'BIGSHARE', 'CAMEO', 'SKYLINE'],
      required: true,
      default: 'NONE',
    },
    registrarReferenceId: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    autoAllotmentCheckEnabled: {
      type: Boolean,
      required: true,
      default: false,
    },
  },
  {
    timestamps: true,
    collection: 'ipos',
  },
);

ipoSchema.index({ isActive: 1, publicationStatus: 1, status: 1 });
ipoSchema.index({ ipoName: 1, companyName: 1 });

export const Ipo = mongoose.model<IIpo>('Ipo', ipoSchema);
