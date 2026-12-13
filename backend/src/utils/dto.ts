import type { ApplicationStatus, IApplication } from '../models/Application.js';
import type { IAuditLog } from '../models/AuditLog.js';
import type { IIpo, IpoStatus, PublicationStatus } from '../models/Ipo.js';
import type { IIpoRequest, IpoRequestStatus } from '../models/IpoRequest.js';
import type { INotification, NotificationType } from '../models/Notification.js';
import type { IUser, UserRole } from '../models/User.js';
import { decryptSensitiveField, maskPan, maskUpi } from '../services/encryptionService.js';

export interface UserDto {
  id: string;
  name: string;
  username: string;
  email: string | null;
  role: UserRole;
  isActive: boolean;
  mustChangePassword: boolean;
  createdAt: string;
  updatedAt: string;
  totalApplications?: number;
}

export interface IpoDto {
  id: string;
  companyName: string;
  ipoName: string;
  ipoPrice: number | null;
  openDate: string;
  closeDate: string;
  listingDate: string | null;
  status: IpoStatus;
  publicationStatus: PublicationStatus;
  publishedAt: string | null;
  isActive: boolean;
  description: string;
  createdAt: string;
  updatedAt: string;
  applicantCount?: number;
  requestCount?: number;
}

export interface IpoRequestDto {
  id: string;
  userId: string;
  ipoId: string;
  status: IpoRequestStatus;
  requestedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  rejectionReason: string;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    name: string;
    username: string;
    email: string | null;
    isActive: boolean;
  };
  reviewer?: {
    id: string;
    name: string;
    username: string;
  } | null;
  ipo?: {
    id: string;
    ipoName: string;
    companyName: string;
    ipoPrice: number | null;
    openDate: string;
    closeDate: string;
    listingDate: string | null;
    status: IpoStatus;
    publicationStatus: PublicationStatus;
    isActive: boolean;
  };
  applicantCount?: number;
}

export interface AdminApplicationDto {
  id: string;
  userId: string;
  ipoId: string;
  applicantName: string;
  panMasked: string;
  upiMasked: string;
  status: ApplicationStatus;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  user?: {
    id: string;
    name: string;
    username: string;
  };
  ipo?: {
    id: string;
    ipoName: string;
    companyName: string;
    ipoPrice: number | null;
    status: IpoStatus;
  };
}

/**
 * User-facing application DTO strictly omits all PAN properties (`pan`, `panMasked`, `panEncrypted`).
 */
export interface UserApplicationDto {
  id: string;
  userId: string;
  ipoId: string;
  applicantName: string;
  upiMasked: string;
  status: ApplicationStatus;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
  ipo?: {
    id: string;
    ipoName: string;
    companyName: string;
    ipoPrice: number | null;
    status: IpoStatus;
  };
}

export interface NotificationDto {
  id: string;
  userId: string;
  applicationId: string | null;
  ipoRequestId: string | null;
  ipoId: string | null;
  type: NotificationType;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  adminId: string;
  admin?: {
    id: string;
    name: string;
    username: string;
  };
  action: string;
  entityType: string;
  entityId: string;
  previousValues: Record<string, unknown> | null;
  newValues: Record<string, unknown> | null;
  timestamp: string;
}

export function toUserDto(
  user: Pick<
    IUser,
    '_id' | 'name' | 'username' | 'email' | 'role' | 'isActive' | 'mustChangePassword' | 'createdAt' | 'updatedAt'
  >,
  totalApplications?: number,
): UserDto {
  const dto: UserDto = {
    id: user._id.toString(),
    name: user.name,
    username: user.username,
    email: user.email ?? null,
    role: user.role,
    isActive: user.isActive,
    mustChangePassword: user.mustChangePassword,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };

  if (typeof totalApplications === 'number') {
    dto.totalApplications = totalApplications;
  }

  return dto;
}

export function toIpoDto(
  ipo: Pick<
    IIpo,
    | '_id'
    | 'companyName'
    | 'ipoName'
    | 'openDate'
    | 'closeDate'
    | 'listingDate'
    | 'status'
    | 'isActive'
    | 'description'
    | 'createdAt'
    | 'updatedAt'
  > & { ipoPrice?: number | null; publicationStatus?: PublicationStatus; publishedAt?: Date | null },
  applicantCount?: number,
  requestCount?: number,
): IpoDto {
  const dto: IpoDto = {
    id: ipo._id.toString(),
    companyName: ipo.companyName,
    ipoName: ipo.ipoName,
    ipoPrice: typeof ipo.ipoPrice === 'number' && Number.isFinite(ipo.ipoPrice) ? ipo.ipoPrice : null,
    openDate: ipo.openDate.toISOString(),
    closeDate: ipo.closeDate.toISOString(),
    listingDate: ipo.listingDate ? ipo.listingDate.toISOString() : null,
    status: ipo.status,
    publicationStatus: ipo.publicationStatus ?? 'DRAFT',
    publishedAt: ipo.publishedAt ? ipo.publishedAt.toISOString() : null,
    isActive: ipo.isActive,
    description: ipo.description ?? '',
    createdAt: ipo.createdAt.toISOString(),
    updatedAt: ipo.updatedAt.toISOString(),
  };

  if (typeof applicantCount === 'number') {
    dto.applicantCount = applicantCount;
  }
  if (typeof requestCount === 'number') {
    dto.requestCount = requestCount;
  }

  return dto;
}

type PopulatedRef = { _id: { toString(): string } } & Record<string, unknown>;

function isObjectRecord(value: unknown): value is PopulatedRef {
  return typeof value === 'object' && value !== null && '_id' in value;
}

export function toIpoRequestDto(reqDoc: IIpoRequest, applicantCount?: number): IpoRequestDto {
  const userRef = reqDoc.userId as unknown;
  const ipoRef = reqDoc.ipoId as unknown;
  const reviewerRef = reqDoc.reviewedBy as unknown;

  const userIdStr = isObjectRecord(userRef) ? userRef._id.toString() : reqDoc.userId.toString();
  const ipoIdStr = isObjectRecord(ipoRef) ? ipoRef._id.toString() : reqDoc.ipoId.toString();
  const reviewedByStr = reqDoc.reviewedBy
    ? isObjectRecord(reviewerRef)
      ? reviewerRef._id.toString()
      : reqDoc.reviewedBy.toString()
    : null;

  const dto: IpoRequestDto = {
    id: reqDoc._id.toString(),
    userId: userIdStr,
    ipoId: ipoIdStr,
    status: reqDoc.status,
    requestedAt: reqDoc.requestedAt.toISOString(),
    reviewedBy: reviewedByStr,
    reviewedAt: reqDoc.reviewedAt ? reqDoc.reviewedAt.toISOString() : null,
    rejectionReason: reqDoc.rejectionReason ?? '',
    createdAt: reqDoc.createdAt.toISOString(),
    updatedAt: reqDoc.updatedAt.toISOString(),
  };

  if (isObjectRecord(userRef) && typeof userRef.username === 'string' && typeof userRef.name === 'string') {
    dto.user = {
      id: userIdStr,
      name: userRef.name,
      username: userRef.username,
      email: typeof userRef.email === 'string' ? userRef.email : null,
      isActive: typeof userRef.isActive === 'boolean' ? userRef.isActive : true,
    };
  }

  if (
    isObjectRecord(reviewerRef) &&
    typeof reviewerRef.username === 'string' &&
    typeof reviewerRef.name === 'string'
  ) {
    dto.reviewer = {
      id: reviewedByStr ?? reviewerRef._id.toString(),
      name: reviewerRef.name,
      username: reviewerRef.username,
    };
  }

  if (
    isObjectRecord(ipoRef) &&
    typeof ipoRef.ipoName === 'string' &&
    typeof ipoRef.companyName === 'string'
  ) {
    dto.ipo = {
      id: ipoIdStr,
      ipoName: ipoRef.ipoName,
      companyName: ipoRef.companyName,
      ipoPrice:
        typeof ipoRef.ipoPrice === 'number' && Number.isFinite(ipoRef.ipoPrice)
          ? ipoRef.ipoPrice
          : null,
      openDate: ipoRef.openDate instanceof Date ? ipoRef.openDate.toISOString() : String(ipoRef.openDate),
      closeDate:
        ipoRef.closeDate instanceof Date ? ipoRef.closeDate.toISOString() : String(ipoRef.closeDate),
      listingDate:
        ipoRef.listingDate instanceof Date
          ? ipoRef.listingDate.toISOString()
          : ipoRef.listingDate
            ? String(ipoRef.listingDate)
            : null,
      status: ipoRef.status as IpoStatus,
      publicationStatus: (ipoRef.publicationStatus as PublicationStatus | undefined) ?? 'DRAFT',
      isActive: typeof ipoRef.isActive === 'boolean' ? ipoRef.isActive : true,
    };
  }

  if (typeof applicantCount === 'number') {
    dto.applicantCount = applicantCount;
  }

  return dto;
}

export function toAdminApplicationDto(app: IApplication): AdminApplicationDto {
  const panPlain = decryptSensitiveField(app.panEncrypted);
  const upiPlain = decryptSensitiveField(app.upiEncrypted);

  const userRef = app.userId as unknown;
  const ipoRef = app.ipoId as unknown;

  const userIdStr = isObjectRecord(userRef)
    ? String(userRef._id.toString())
    : String(app.userId.toString());

  const ipoIdStr = isObjectRecord(ipoRef)
    ? String(ipoRef._id.toString())
    : String(app.ipoId.toString());

  const dto: AdminApplicationDto = {
    id: app._id.toString(),
    userId: userIdStr,
    ipoId: ipoIdStr,
    applicantName: app.applicantName,
    panMasked: maskPan(panPlain),
    upiMasked: maskUpi(upiPlain),
    status: app.status,
    isDeleted: app.isDeleted,
    createdAt: app.createdAt.toISOString(),
    updatedAt: app.updatedAt.toISOString(),
  };

  if (isObjectRecord(userRef) && typeof userRef.username === 'string' && typeof userRef.name === 'string') {
    dto.user = {
      id: userIdStr,
      name: userRef.name,
      username: userRef.username,
    };
  }

  if (
    isObjectRecord(ipoRef) &&
    typeof ipoRef.ipoName === 'string' &&
    typeof ipoRef.companyName === 'string' &&
    typeof ipoRef.status === 'string'
  ) {
    dto.ipo = {
      id: ipoIdStr,
      ipoName: ipoRef.ipoName,
      companyName: ipoRef.companyName,
      ipoPrice:
        typeof ipoRef.ipoPrice === 'number' && Number.isFinite(ipoRef.ipoPrice)
          ? ipoRef.ipoPrice
          : null,
      status: ipoRef.status as IpoStatus,
    };
  }

  return dto;
}

/**
 * Strict User-scoped serializer: does not read, decrypt, mask, or emit any PAN property.
 */
export function toUserApplicationDto(app: IApplication): UserApplicationDto {
  const upiPlain = decryptSensitiveField(app.upiEncrypted);

  const ipoRef = app.ipoId as unknown;
  const userRef = app.userId as unknown;

  const userIdStr = isObjectRecord(userRef)
    ? String(userRef._id.toString())
    : String(app.userId.toString());

  const ipoIdStr = isObjectRecord(ipoRef)
    ? String(ipoRef._id.toString())
    : String(app.ipoId.toString());

  const dto: UserApplicationDto = {
    id: app._id.toString(),
    userId: userIdStr,
    ipoId: ipoIdStr,
    applicantName: app.applicantName,
    upiMasked: maskUpi(upiPlain),
    status: app.status,
    isDeleted: app.isDeleted,
    createdAt: app.createdAt.toISOString(),
    updatedAt: app.updatedAt.toISOString(),
  };

  if (
    isObjectRecord(ipoRef) &&
    typeof ipoRef.ipoName === 'string' &&
    typeof ipoRef.companyName === 'string' &&
    typeof ipoRef.status === 'string'
  ) {
    dto.ipo = {
      id: ipoIdStr,
      ipoName: ipoRef.ipoName,
      companyName: ipoRef.companyName,
      ipoPrice:
        typeof ipoRef.ipoPrice === 'number' && Number.isFinite(ipoRef.ipoPrice)
          ? ipoRef.ipoPrice
          : null,
      status: ipoRef.status as IpoStatus,
    };
  }

  return dto;
}

export function toNotificationDto(notification: INotification): NotificationDto {
  return {
    id: notification._id.toString(),
    userId: notification.userId.toString(),
    applicationId: notification.applicationId ? notification.applicationId.toString() : null,
    ipoRequestId: notification.ipoRequestId ? notification.ipoRequestId.toString() : null,
    ipoId: notification.ipoId ? notification.ipoId.toString() : null,
    type: notification.type,
    message: notification.message,
    isRead: notification.isRead,
    createdAt: notification.createdAt.toISOString(),
  };
}

export function toAuditLogDto(log: IAuditLog): AuditLogDto {
  const adminRef = log.adminId as unknown;
  const adminIdStr = isObjectRecord(adminRef)
    ? String(adminRef._id.toString())
    : String(log.adminId.toString());

  const dto: AuditLogDto = {
    id: log._id.toString(),
    adminId: adminIdStr,
    action: log.action,
    entityType: log.entityType,
    entityId: log.entityId.toString(),
    previousValues: log.previousValues ?? null,
    newValues: log.newValues ?? null,
    timestamp: log.timestamp.toISOString(),
  };

  if (
    isObjectRecord(adminRef) &&
    typeof adminRef.name === 'string' &&
    typeof adminRef.username === 'string'
  ) {
    dto.admin = {
      id: adminIdStr,
      name: adminRef.name,
      username: adminRef.username,
    };
  }

  return dto;
}
