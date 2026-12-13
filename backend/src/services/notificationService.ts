import type mongoose from 'mongoose';
import type { ClientSession } from 'mongoose';
import { Notification, type NotificationType } from '../models/Notification.js';
import { type NotificationDto, toNotificationDto } from '../utils/dto.js';

export interface CreateNotificationParams {
  userId: mongoose.Types.ObjectId | string;
  applicationId?: mongoose.Types.ObjectId | string | null;
  ipoRequestId?: mongoose.Types.ObjectId | string | null;
  ipoId?: mongoose.Types.ObjectId | string | null;
  type: NotificationType;
  message: string;
  session?: ClientSession;
}

export async function createNotification(
  params: CreateNotificationParams,
): Promise<NotificationDto> {
  const docs = await Notification.create(
    [
      {
        userId: params.userId,
        applicationId: params.applicationId ?? null,
        ipoRequestId: params.ipoRequestId ?? null,
        ipoId: params.ipoId ?? null,
        type: params.type,
        message: params.message,
        isRead: false,
        createdAt: new Date(),
      },
    ],
    params.session ? { session: params.session } : undefined,
  );

  return toNotificationDto(docs[0]!);
}
