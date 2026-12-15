import mongoose, { type Document, Schema } from 'mongoose';

export type UserConsentStatus = 'PENDING' | 'GRANTED' | 'REVOKED';
export type AdminConsentStatus = 'PENDING' | 'VERIFIED' | 'REVOKED';
export type ConsentProofSource =
  | 'NOT_COLLECTED'
  | 'WRITTEN'
  | 'VERBAL_RECORDED'
  | 'DIGITAL_AUTHORIZATION';

export interface IAllotmentConsent extends Document {
  _id: mongoose.Types.ObjectId;
  applicationId: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  ipoId: mongoose.Types.ObjectId;
  userGate: {
    status: UserConsentStatus;
    actorUserId: mongoose.Types.ObjectId | null;
    updatedAt: Date | null;
    note: string;
  };
  adminGate: {
    status: AdminConsentStatus;
    verifiedByAdminId: mongoose.Types.ObjectId | null;
    verifiedAt: Date | null;
    consentSource: ConsentProofSource;
    proofReference: string;
    revokedAt: Date | null;
    revocationReason: string;
  };
  consentVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

const allotmentConsentSchema = new Schema<IAllotmentConsent>(
  {
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: 'Application',
      required: true,
    },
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
    userGate: {
      status: {
        type: String,
        enum: ['PENDING', 'GRANTED', 'REVOKED'],
        required: true,
        default: 'PENDING',
      },
      actorUserId: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      updatedAt: {
        type: Date,
        default: null,
      },
      note: {
        type: String,
        trim: true,
        maxlength: 300,
        default: '',
      },
    },
    adminGate: {
      status: {
        type: String,
        enum: ['PENDING', 'VERIFIED', 'REVOKED'],
        required: true,
        default: 'PENDING',
      },
      verifiedByAdminId: {
        type: Schema.Types.ObjectId,
        ref: 'User',
        default: null,
      },
      verifiedAt: {
        type: Date,
        default: null,
      },
      consentSource: {
        type: String,
        enum: ['NOT_COLLECTED', 'WRITTEN', 'VERBAL_RECORDED', 'DIGITAL_AUTHORIZATION'],
        required: true,
        default: 'NOT_COLLECTED',
      },
      proofReference: {
        type: String,
        trim: true,
        maxlength: 300,
        default: '',
      },
      revokedAt: {
        type: Date,
        default: null,
      },
      revocationReason: {
        type: String,
        trim: true,
        maxlength: 300,
        default: '',
      },
    },
    consentVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1,
    },
  },
  {
    timestamps: true,
    collection: 'allotment_consents',
  },
);

allotmentConsentSchema.index({ applicationId: 1 }, { unique: true });
allotmentConsentSchema.index({ userId: 1, ipoId: 1 });
allotmentConsentSchema.index({ 'userGate.status': 1, 'adminGate.status': 1 });

export const AllotmentConsent = mongoose.model<IAllotmentConsent>(
  'AllotmentConsent',
  allotmentConsentSchema,
);
