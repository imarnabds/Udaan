import type { Request, Response } from 'express';
import { Application, type ApplicationStatus } from '../models/Application.js';
import { AuditLog, type AuditEntityType } from '../models/AuditLog.js';
import { Ipo } from '../models/Ipo.js';
import { IpoRequest } from '../models/IpoRequest.js';
import { User } from '../models/User.js';
import {
  ensureConsentForApplication,
  resetConsentOnApplicationMutation,
} from '../services/allotment/consentService.js';
import { recordAuditLog } from '../services/auditService.js';
import {
  decryptSensitiveField,
  encryptSensitiveField,
  maskPan,
  maskUpi,
} from '../services/encryptionService.js';
import { createNotification } from '../services/notificationService.js';
import {
  emitApplicationCreated,
  emitApplicationDeleted,
  emitApplicationUpdated,
  emitNotificationNew,
} from '../sockets/socketServer.js';
import { toAdminApplicationDto, toAuditLogDto, toUserApplicationDto } from '../utils/dto.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { escapeRegex } from '../utils/regex.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';

const inFlightApplicantCreates = new Set<string>();

async function ensureNoDuplicatePanInUserIpo(params: {
  userId: string;
  ipoId: string;
  normalizedPan: string;
  excludeApplicationId?: string;
}): Promise<void> {
  const query: Record<string, unknown> = {
    userId: params.userId,
    ipoId: params.ipoId,
    isDeleted: false,
  };
  if (params.excludeApplicationId) {
    query._id = { $ne: params.excludeApplicationId };
  }

  const existing = await Application.find(query).select('panEncrypted').lean();
  for (const record of existing) {
    const existingPan = decryptSensitiveField(record.panEncrypted).trim().toUpperCase();
    if (existingPan === params.normalizedPan) {
      throw new ConflictError(
        'An active application with this PAN already exists for the selected user and IPO.',
        'DUPLICATE_APPLICANT',
      );
    }
  }
}

const STATUS_LABEL: Record<ApplicationStatus, string> = {
  APPLIED: 'Applied',
  ALLOTTED: 'Allotted',
  NOT_ALLOTTED: 'Not Allotted',
};

export async function listAdminApplicationsController(req: Request, res: Response): Promise<void> {
  const { page, limit, search, userId, ipoId, status, sortBy, sortOrder } =
    req.validatedQuery as {
      page: number;
      limit: number;
      search: string;
      userId?: string;
      ipoId?: string;
      status: 'ALL' | ApplicationStatus;
      sortBy: 'updatedAt' | 'createdAt' | 'applicantName' | 'status';
      sortOrder: 'asc' | 'desc';
    };

  const filter: Record<string, unknown> = { isDeleted: false };
  if (userId) filter.userId = userId;
  if (ipoId) filter.ipoId = ipoId;
  if (status !== 'ALL') filter.status = status;

  if (search) {
    filter.applicantName = new RegExp(escapeRegex(search), 'i');
  }

  const sortDirection = sortOrder === 'asc' ? 1 : -1;
  const skip = (page - 1) * limit;

  const [applications, total] = await Promise.all([
    Application.find(filter)
      .sort({ [sortBy]: sortDirection })
      .skip(skip)
      .limit(limit)
      .populate('userId', 'name username')
      .populate('ipoId', 'ipoName companyName ipoPrice status'),
    Application.countDocuments(filter),
  ]);

  sendPaginated(res, applications.map(toAdminApplicationDto), {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function createApplicationController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const payload = req.validatedBody as {
    userId: string;
    ipoId: string;
    applicantName: string;
    pan: string;
    upiId: string;
    status: ApplicationStatus;
  };

  const [targetUser, targetIpo, approvedRequest] = await Promise.all([
    User.findOne({ _id: payload.userId, role: 'USER' }),
    Ipo.findById(payload.ipoId),
    IpoRequest.findOne({
      userId: payload.userId,
      ipoId: payload.ipoId,
      status: 'APPROVED',
    }),
  ]);

  if (!targetUser) {
    throw new NotFoundError('Selected user account not found');
  }
  if (!targetUser.isActive) {
    throw new BadRequestError(
      'Cannot add applicant entries under an inactive user account',
      undefined,
      'INACTIVE_USER',
    );
  }
  if (!targetIpo) {
    throw new NotFoundError('Selected IPO record not found');
  }
  if (!targetIpo.isActive) {
    throw new BadRequestError(
      'New applicant entries can only be added under an active IPO',
      undefined,
      'INACTIVE_IPO',
    );
  }
  if (!approvedRequest) {
    throw new BadRequestError(
      'An approved IPO request for this user and IPO is required before adding applicants.',
      undefined,
      'IPO_REQUEST_NOT_APPROVED',
    );
  }

  const normalizedPan = payload.pan.trim().toUpperCase();
  const lockKey = `${targetUser._id.toString()}:${targetIpo._id.toString()}:${normalizedPan}`;
  if (inFlightApplicantCreates.has(lockKey)) {
    throw new ConflictError(
      'Duplicate submission detected. Please wait for the current request to finish.',
      'DUPLICATE_SUBMISSION',
    );
  }

  inFlightApplicantCreates.add(lockKey);
  let created;
  try {
    await ensureNoDuplicatePanInUserIpo({
      userId: targetUser._id.toString(),
      ipoId: targetIpo._id.toString(),
      normalizedPan,
    });

    const panEncrypted = encryptSensitiveField(normalizedPan);
    const upiEncrypted = encryptSensitiveField(payload.upiId);

    created = await Application.create({
      userId: targetUser._id,
      ipoId: targetIpo._id,
      applicantName: payload.applicantName,
      panEncrypted,
      upiEncrypted,
      status: payload.status,
      isDeleted: false,
      createdBy: adminId,
      updatedBy: adminId,
    });

    await ensureConsentForApplication({
      applicationId: created._id,
      userId: targetUser._id,
      ipoId: targetIpo._id,
    });
  } finally {
    inFlightApplicantCreates.delete(lockKey);
  }

  await created.populate('userId', 'name username');
  await created.populate('ipoId', 'ipoName companyName ipoPrice status');

  const appDto = toAdminApplicationDto(created);
  const userSocketDto = toUserApplicationDto(created);

  await recordAuditLog({
    adminId,
    action: 'CREATE_APPLICATION',
    entityType: 'APPLICATION',
    entityId: created._id,
    previousValues: null,
    newValues: {
      userId: targetUser._id.toString(),
      username: targetUser.username,
      ipoId: targetIpo._id.toString(),
      ipoName: targetIpo.ipoName,
      applicantName: created.applicantName,
      panMasked: appDto.panMasked,
      upiMasked: appDto.upiMasked,
      status: created.status,
    },
  });

  const notification = await createNotification({
    userId: targetUser._id,
    applicationId: created._id,
    type: 'APPLICATION_CREATED',
    message: `${targetIpo.ipoName}: Applicant ${created.applicantName} added with status "${STATUS_LABEL[created.status]}".`,
  });

  const targetUserIdStr = targetUser._id.toString();
  await emitApplicationCreated(targetUserIdStr, userSocketDto);
  await emitNotificationNew(targetUserIdStr, notification);

  sendSuccess(res, { application: appDto }, 201);
}

export async function updateApplicationController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const payload = req.validatedBody as {
    userId?: string;
    ipoId?: string;
    applicantName?: string;
    pan?: string;
    upiId?: string;
    status?: ApplicationStatus;
  };

  const application = await Application.findOne({ _id: id, isDeleted: false });
  if (!application) {
    throw new NotFoundError('Application record not found or has been deleted');
  }

  const previousUserIdStr = application.userId.toString();
  const previousIpoIdStr = application.ipoId.toString();
  const previousStatus = application.status;
  const previousName = application.applicantName;
  const previousPanPlain = decryptSensitiveField(application.panEncrypted).trim().toUpperCase();
  const previousPanMasked = maskPan(previousPanPlain);
  const previousUpiMasked = maskUpi(decryptSensitiveField(application.upiEncrypted));

  let targetUser = await User.findById(application.userId);
  if (payload.userId && payload.userId !== previousUserIdStr) {
    targetUser = await User.findOne({ _id: payload.userId, role: 'USER' });
    if (!targetUser) {
      throw new NotFoundError('Target user account not found');
    }
    if (!targetUser.isActive) {
      throw new BadRequestError(
        'Cannot assign applicant to an inactive user account',
        undefined,
        'INACTIVE_USER',
      );
    }
    application.userId = targetUser._id;
  }
  if (!targetUser) {
    throw new NotFoundError('Associated user account not found');
  }

  let targetIpo = await Ipo.findById(application.ipoId);
  if (payload.ipoId && payload.ipoId !== previousIpoIdStr) {
    targetIpo = await Ipo.findById(payload.ipoId);
    if (!targetIpo) {
      throw new NotFoundError('Target IPO record not found');
    }
    if (!targetIpo.isActive) {
      throw new BadRequestError(
        'Cannot move applicant to an inactive IPO',
        undefined,
        'INACTIVE_IPO',
      );
    }
    application.ipoId = targetIpo._id;
  }
  if (!targetIpo) {
    throw new NotFoundError('Associated IPO record not found');
  }

  const nextPanNormalized = payload.pan ? payload.pan.trim().toUpperCase() : previousPanPlain;
  const panChanged = payload.pan !== undefined && nextPanNormalized !== previousPanPlain;
  if (
    targetUser._id.toString() !== previousUserIdStr ||
    targetIpo._id.toString() !== previousIpoIdStr
  ) {
    const approvedRequest = await IpoRequest.findOne({
      userId: targetUser._id,
      ipoId: targetIpo._id,
      status: 'APPROVED',
    });
    if (!approvedRequest) {
      throw new BadRequestError(
        'Target user and IPO must have an approved IPO request before reassigning.',
        undefined,
        'IPO_REQUEST_NOT_APPROVED',
      );
    }
  }
  if (
    payload.pan !== undefined ||
    targetUser._id.toString() !== previousUserIdStr ||
    targetIpo._id.toString() !== previousIpoIdStr
  ) {
    await ensureNoDuplicatePanInUserIpo({
      userId: targetUser._id.toString(),
      ipoId: targetIpo._id.toString(),
      normalizedPan: nextPanNormalized,
      excludeApplicationId: application._id.toString(),
    });
  }

  if (payload.applicantName !== undefined) {
    application.applicantName = payload.applicantName;
  }
  if (payload.pan !== undefined) {
    application.panEncrypted = encryptSensitiveField(nextPanNormalized);
  }
  if (payload.upiId !== undefined) {
    application.upiEncrypted = encryptSensitiveField(payload.upiId);
  }
  if (payload.status !== undefined) {
    application.status = payload.status;
  }
  application.updatedBy = adminId;

  await application.save();
  await resetConsentOnApplicationMutation({
    adminId,
    application,
    previousUserId: previousUserIdStr,
    previousIpoId: previousIpoIdStr,
    panChanged,
  });
  await application.populate('userId', 'name username');
  await application.populate('ipoId', 'ipoName companyName ipoPrice status');

  const appDto = toAdminApplicationDto(application);
  const userSocketDto = toUserApplicationDto(application);
  const statusChanged = payload.status !== undefined && payload.status !== previousStatus;
  const userChanged = targetUser._id.toString() !== previousUserIdStr;

  await recordAuditLog({
    adminId,
    action: statusChanged ? 'UPDATE_APPLICATION_STATUS' : 'UPDATE_APPLICATION',
    entityType: 'APPLICATION',
    entityId: application._id,
    previousValues: {
      userId: previousUserIdStr,
      ipoId: previousIpoIdStr,
      applicantName: previousName,
      panMasked: previousPanMasked,
      upiMasked: previousUpiMasked,
      status: previousStatus,
    },
    newValues: {
      userId: appDto.userId,
      ipoId: appDto.ipoId,
      ipoName: targetIpo.ipoName,
      applicantName: appDto.applicantName,
      panMasked: appDto.panMasked,
      upiMasked: appDto.upiMasked,
      status: appDto.status,
    },
  });

  if (userChanged) {
    // Notify previous owner that record was moved away and notify new owner
    const removalNote = await createNotification({
      userId: previousUserIdStr,
      applicationId: application._id,
      type: 'APPLICATION_DELETED',
      message: `${targetIpo.ipoName}: Applicant ${previousName} was reassigned by administrator.`,
    });
    await emitApplicationDeleted(previousUserIdStr, {
      applicationId: appDto.id,
      ipoId: previousIpoIdStr,
    });
    await emitNotificationNew(previousUserIdStr, removalNote);

    const newNote = await createNotification({
      userId: appDto.userId,
      applicationId: application._id,
      type: 'APPLICATION_CREATED',
      message: `${targetIpo.ipoName}: Applicant ${appDto.applicantName} assigned with status "${STATUS_LABEL[appDto.status]}".`,
    });
    await emitApplicationCreated(appDto.userId, userSocketDto);
    await emitNotificationNew(appDto.userId, newNote);
  } else {
    const message = statusChanged
      ? `${targetIpo.ipoName}: Status for ${appDto.applicantName} changed from "${STATUS_LABEL[previousStatus]}" to "${STATUS_LABEL[appDto.status]}".`
      : `${targetIpo.ipoName}: Details updated for applicant ${appDto.applicantName}.`;

    const notification = await createNotification({
      userId: appDto.userId,
      applicationId: application._id,
      type: statusChanged ? 'APPLICATION_STATUS_CHANGED' : 'APPLICATION_UPDATED',
      message,
    });

    await emitApplicationUpdated(appDto.userId, userSocketDto);
    await emitNotificationNew(appDto.userId, notification);
  }

  sendSuccess(res, { application: appDto });
}

export async function softDeleteApplicationController(
  req: Request,
  res: Response,
): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };

  const application = await Application.findById(id).populate('ipoId', 'ipoName');
  if (!application) {
    throw new NotFoundError('Application record not found');
  }
  if (application.isDeleted) {
    throw new BadRequestError('Application has already been deleted');
  }

  const panMasked = maskPan(decryptSensitiveField(application.panEncrypted));
  const upiMasked = maskUpi(decryptSensitiveField(application.upiEncrypted));
  const targetUserIdStr = application.userId.toString();

  const ipoDoc = application.ipoId as unknown as { _id: { toString(): string }; ipoName?: string };
  const ipoIdStr = ipoDoc?._id ? ipoDoc._id.toString() : application.ipoId.toString();
  const ipoName = ipoDoc?.ipoName ?? 'IPO';

  application.isDeleted = true;
  application.deletedAt = new Date();
  application.deletedBy = adminId;
  application.updatedBy = adminId;
  await application.save();

  await recordAuditLog({
    adminId,
    action: 'SOFT_DELETE_APPLICATION',
    entityType: 'APPLICATION',
    entityId: application._id,
    previousValues: {
      userId: targetUserIdStr,
      ipoId: ipoIdStr,
      applicantName: application.applicantName,
      panMasked,
      upiMasked,
      status: application.status,
      isDeleted: false,
    },
    newValues: {
      isDeleted: true,
      deletedAt: application.deletedAt.toISOString(),
    },
  });

  const notification = await createNotification({
    userId: targetUserIdStr,
    applicationId: application._id,
    type: 'APPLICATION_DELETED',
    message: `${ipoName}: Applicant ${application.applicantName} was removed by administrator.`,
  });

  await emitApplicationDeleted(targetUserIdStr, {
    applicationId: application._id.toString(),
    ipoId: ipoIdStr,
  });
  await emitNotificationNew(targetUserIdStr, notification);

  sendSuccess(res, {
    deleted: true,
    id: application._id.toString(),
  });
}

export async function getAdminApplicationSensitiveController(
  req: Request,
  res: Response,
): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };

  const application = await Application.findOne({ _id: id, isDeleted: false });
  if (!application) {
    throw new NotFoundError('Application record not found');
  }

  const pan = decryptSensitiveField(application.panEncrypted);
  const upiId = decryptSensitiveField(application.upiEncrypted);

  await recordAuditLog({
    adminId,
    action: 'REVEAL_APPLICATION_SENSITIVE',
    entityType: 'APPLICATION',
    entityId: application._id,
    previousValues: null,
    newValues: {
      applicantName: application.applicantName,
      panMasked: maskPan(pan),
      upiMasked: maskUpi(upiId),
    },
  });

  sendSuccess(res, {
    id: application._id.toString(),
    pan,
    upiId,
  });
}

export async function listAuditLogsController(req: Request, res: Response): Promise<void> {
  const { page, limit, search, entityType, action } = req.validatedQuery as {
    page: number;
    limit: number;
    search: string;
    entityType: 'ALL' | AuditEntityType;
    action: string;
  };

  const filter: Record<string, unknown> = {};
  if (entityType !== 'ALL') {
    filter.entityType = entityType;
  }
  if (action) {
    filter.action = new RegExp(escapeRegex(action), 'i');
  }
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [
      { action: regex },
      { entityType: regex },
      { 'newValues.applicantName': regex },
      { 'newValues.username': regex },
      { 'newValues.ipoName': regex },
    ];
  }

  const skip = (page - 1) * limit;
  const [logs, total] = await Promise.all([
    AuditLog.find(filter)
      .sort({ timestamp: -1 })
      .skip(skip)
      .limit(limit)
      .populate('adminId', 'name username'),
    AuditLog.countDocuments(filter),
  ]);

  sendPaginated(res, logs.map(toAuditLogDto), {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}
