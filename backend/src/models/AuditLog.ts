import mongoose, { type Document, Schema } from 'mongoose';

export type AuditEntityType =
  | 'USER'
  | 'IPO'
  | 'IPO_REQUEST'
  | 'APPLICATION'
  | 'AUTH'
  | 'ALLOTMENT_CONSENT'
  | 'ALLOTMENT_PROVIDER'
  | 'ALLOTMENT_IMPORT'
  | 'ALLOTMENT_CHECK';

export interface IAuditLog extends Document {
  _id: mongoose.Types.ObjectId;
  adminId: mongoose.Types.ObjectId;
  action: string;
  entityType: AuditEntityType;
  entityId: mongoose.Types.ObjectId;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  timestamp: Date;
}

const auditLogSchema = new Schema<IAuditLog>(
  {
    adminId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    entityType: {
      type: String,
      enum: [
        'USER',
        'IPO',
        'IPO_REQUEST',
        'APPLICATION',
        'AUTH',
        'ALLOTMENT_CONSENT',
        'ALLOTMENT_PROVIDER',
        'ALLOTMENT_IMPORT',
        'ALLOTMENT_CHECK',
      ],
      required: true,
    },
    entityId: {
      type: Schema.Types.ObjectId,
      required: true,
    },
    previousValues: {
      type: Schema.Types.Mixed,
      default: null,
    },
    newValues: {
      type: Schema.Types.Mixed,
      default: null,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    collection: 'audit_logs',
  },
);

auditLogSchema.index({ entityId: 1, timestamp: -1 });
auditLogSchema.index({ timestamp: -1 });
auditLogSchema.index({ adminId: 1, timestamp: -1 });
auditLogSchema.index({ entityType: 1, action: 1, timestamp: -1 });

export const AuditLog = mongoose.model<IAuditLog>('AuditLog', auditLogSchema);
