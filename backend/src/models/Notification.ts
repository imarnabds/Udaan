import mongoose, { type Document, Schema } from 'mongoose';

export type NotificationType =
  | 'APPLICATION_CREATED'
  | 'APPLICATION_UPDATED'
  | 'APPLICATION_STATUS_CHANGED'
  | 'APPLICATION_DELETED'
  | 'IPO_PUBLISHED'
  | 'IPO_REQUEST_CREATED'
  | 'IPO_REQUEST_APPROVED'
  | 'IPO_REQUEST_REJECTED'
  | 'ALLOTMENT_CONSENT_UPDATED'
  | 'ALLOTMENT_RESULT_VERIFIED'
  | 'ALLOTMENT_CHECK_REVIEW_REQUIRED';

export interface INotification extends Document {
  _id: mongoose.Types.ObjectId;
  userId: mongoose.Types.ObjectId;
  applicationId: mongoose.Types.ObjectId | null;
  ipoRequestId: mongoose.Types.ObjectId | null;
  ipoId: mongoose.Types.ObjectId | null;
  type: NotificationType;
  message: string;
  isRead: boolean;
  createdAt: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    applicationId: {
      type: Schema.Types.ObjectId,
      ref: 'Application',
      default: null,
    },
    ipoRequestId: {
      type: Schema.Types.ObjectId,
      ref: 'IpoRequest',
      default: null,
    },
    ipoId: {
      type: Schema.Types.ObjectId,
      ref: 'Ipo',
      default: null,
    },
    type: {
      type: String,
      enum: [
        'APPLICATION_CREATED',
        'APPLICATION_UPDATED',
        'APPLICATION_STATUS_CHANGED',
        'APPLICATION_DELETED',
        'IPO_PUBLISHED',
        'IPO_REQUEST_CREATED',
        'IPO_REQUEST_APPROVED',
        'IPO_REQUEST_REJECTED',
        'ALLOTMENT_CONSENT_UPDATED',
        'ALLOTMENT_RESULT_VERIFIED',
        'ALLOTMENT_CHECK_REVIEW_REQUIRED',
      ],
      required: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 400,
    },
    isRead: {
      type: Boolean,
      required: true,
      default: false,
    },
    createdAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    collection: 'notifications',
  },
);

notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

export const Notification = mongoose.model<INotification>('Notification', notificationSchema);
