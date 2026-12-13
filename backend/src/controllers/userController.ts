import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Application, type ApplicationStatus } from '../models/Application.js';
import { Ipo } from '../models/Ipo.js';
import { IpoRequest, type IpoRequestStatus } from '../models/IpoRequest.js';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { recordAuditLog } from '../services/auditService.js';
import { decryptSensitiveField } from '../services/encryptionService.js';
import { createNotification } from '../services/notificationService.js';
import { emitAdminNotificationNew, emitIpoRequestCreated } from '../sockets/socketServer.js';
import {
  toIpoDto,
  toIpoRequestDto,
  toNotificationDto,
  toUserApplicationDto,
} from '../utils/dto.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { escapeRegex } from '../utils/regex.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';
import { runWithOptionalTransaction } from '../utils/transaction.js';

export async function getUserDashboardController(req: Request, res: Response): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { ipoId } = req.validatedQuery as { ipoId?: string };

  const baseMatch: Record<string, unknown> = {
    userId: authenticatedUserId,
    isDeleted: false,
  };

  if (ipoId) {
    baseMatch.ipoId = new mongoose.Types.ObjectId(ipoId);
  }

  const [
    totalApplicants,
    appliedCount,
    allottedCount,
    notAllottedCount,
    pendingRequestsCount,
    approvedRequestsCount,
    publishedIposCount,
    unreadNotificationsCount,
  ] = await Promise.all([
    Application.countDocuments(baseMatch),
    Application.countDocuments({ ...baseMatch, status: 'APPLIED' }),
    Application.countDocuments({ ...baseMatch, status: 'ALLOTTED' }),
    Application.countDocuments({ ...baseMatch, status: 'NOT_ALLOTTED' }),
    IpoRequest.countDocuments({ userId: authenticatedUserId, status: 'PENDING' }),
    IpoRequest.countDocuments({ userId: authenticatedUserId, status: 'APPROVED' }),
    Ipo.countDocuments({ publicationStatus: 'PUBLISHED', isActive: true }),
    Notification.countDocuments({ userId: authenticatedUserId, isRead: false }),
  ]);

  sendSuccess(res, {
    stats: {
      totalApplicants,
      appliedCount,
      allottedCount,
      notAllottedCount,
      pendingRequestsCount,
      approvedRequestsCount,
      publishedIposCount,
      unreadNotificationsCount,
    },
  });
}

export async function getAvailableIposController(req: Request, res: Response): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;

  const publishedIpos = await Ipo.find({
    publicationStatus: 'PUBLISHED',
    isActive: true,
  }).sort({ openDate: -1 });

  const ipoIds = publishedIpos.map((i) => i._id);
  const userRequests = await IpoRequest.find({
    userId: authenticatedUserId,
    ipoId: { $in: ipoIds },
  })
    .sort({ requestedAt: -1 })
    .lean();

  const latestReqMap = new Map<string, (typeof userRequests)[number]>();
  const rejectedCountMap = new Map<string, number>();

  for (const r of userRequests) {
    const key = r.ipoId.toString();
    if (!latestReqMap.has(key)) {
      latestReqMap.set(key, r);
    }
    if (r.status === 'REJECTED') {
      rejectedCountMap.set(key, (rejectedCountMap.get(key) ?? 0) + 1);
    }
  }

  const items = publishedIpos.map((ipo) => {
    const dto = toIpoDto(ipo);
    const idStr = ipo._id.toString();
    const latest = latestReqMap.get(idStr);
    const rejectedCount = rejectedCountMap.get(idStr) ?? 0;

    const requestStatus = latest?.status ?? null;
    const isClosedOrListed = ipo.status === 'CLOSED' || ipo.status === 'LISTED';
    const canRequest =
      !isClosedOrListed &&
      (requestStatus === null || (requestStatus === 'REJECTED' && rejectedCount < 2));
    const canReRequest =
      !isClosedOrListed && requestStatus === 'REJECTED' && rejectedCount < 2;

    return {
      ...dto,
      requestStatus,
      requestId: latest ? latest._id.toString() : null,
      rejectionReason: latest?.rejectionReason ?? '',
      canRequest,
      canReRequest,
    };
  });

  sendSuccess(res, { ipos: items });
}

export async function listUserRequestsController(req: Request, res: Response): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { page, limit, search, status } = req.validatedQuery as {
    page: number;
    limit: number;
    search: string;
    status: 'ALL' | IpoRequestStatus;
  };

  const filter: Record<string, unknown> = { userId: authenticatedUserId };
  if (status !== 'ALL') {
    filter.status = status;
  }

  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    const matchedIpos = await Ipo.find({
      $or: [{ ipoName: regex }, { companyName: regex }],
    })
      .select('_id')
      .lean();
    filter.ipoId = { $in: matchedIpos.map((i) => i._id) };
  }

  const skip = (page - 1) * limit;
  const [requests, total] = await Promise.all([
    IpoRequest.find(filter)
      .sort({ requestedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('ipoId', 'ipoName companyName ipoPrice openDate closeDate listingDate status publicationStatus isActive')
      .populate('reviewedBy', 'name username'),
    IpoRequest.countDocuments(filter),
  ]);

  const approvedIpoIds = requests
    .filter((r) => r.status === 'APPROVED')
    .map((r) => (r.ipoId as unknown as { _id?: mongoose.Types.ObjectId })?._id ?? r.ipoId);

  let countMap = new Map<string, number>();
  if (approvedIpoIds.length > 0) {
    const counts = await Application.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      {
        $match: {
          userId: authenticatedUserId,
          ipoId: { $in: approvedIpoIds },
          isDeleted: false,
        },
      },
      { $group: { _id: '$ipoId', count: { $sum: 1 } } },
    ]);
    countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));
  }

  const items = requests.map((reqDoc) => {
    const iId =
      (reqDoc.ipoId as unknown as { _id?: mongoose.Types.ObjectId })?._id?.toString() ??
      reqDoc.ipoId.toString();
    return toIpoRequestDto(reqDoc, countMap.get(iId) ?? 0);
  });

  sendPaginated(res, items, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function createUserRequestController(req: Request, res: Response): Promise<void> {
  const authenticatedUser = req.auth!.user;
  const authenticatedUserId = authenticatedUser._id;
  const { ipoId } = req.validatedBody as { ipoId: string };

  const ipo = await Ipo.findById(ipoId);
  if (!ipo || ipo.publicationStatus !== 'PUBLISHED' || !ipo.isActive) {
    throw new NotFoundError('Published IPO not found or not available for requests');
  }

  if (ipo.status === 'CLOSED' || ipo.status === 'LISTED') {
    throw new BadRequestError('Applications are closed for this IPO', undefined, 'IPO_CLOSED');
  }

  const [existingActive, rejectedCount] = await Promise.all([
    IpoRequest.findOne({
      userId: authenticatedUserId,
      ipoId: ipo._id,
      status: { $in: ['PENDING', 'APPROVED'] },
    }),
    IpoRequest.countDocuments({
      userId: authenticatedUserId,
      ipoId: ipo._id,
      status: 'REJECTED',
    }),
  ]);

  if (existingActive) {
    const msg =
      existingActive.status === 'APPROVED'
        ? 'Your request for this IPO has already been approved.'
        : 'You already have a pending request for this IPO.';
    throw new ConflictError(msg, 'DUPLICATE_REQUEST');
  }

  if (rejectedCount >= 2) {
    throw new ConflictError(
      'Re-request limit reached after repeated rejections for this IPO.',
      'REREQUEST_LIMIT_REACHED',
    );
  }

  const { requestDto, adminNotifications } = await runWithOptionalTransaction(async (session) => {
    const [created] = await IpoRequest.create(
      [
        {
          userId: authenticatedUserId,
          ipoId: ipo._id,
          status: 'PENDING',
          requestedAt: new Date(),
        },
      ],
      session ? { session } : undefined,
    );

    await created!.populate('userId', 'name username email isActive');
    await created!.populate(
      'ipoId',
      'ipoName companyName ipoPrice openDate closeDate listingDate status publicationStatus isActive',
    );

    const dto = toIpoRequestDto(created!, 0);

    await recordAuditLog({
      adminId: authenticatedUserId,
      action: 'CREATE_IPO_REQUEST',
      entityType: 'IPO_REQUEST',
      entityId: created!._id,
      previousValues: null,
      newValues: {
        userId: authenticatedUserId.toString(),
        username: authenticatedUser.username,
        ipoId: ipo._id.toString(),
        ipoName: ipo.ipoName,
        status: 'PENDING',
      },
      session,
    });

    const admins = await User.find({ role: 'ADMIN', isActive: true })
      .select('_id')
      .session(session ?? null)
      .lean();

    const notes = await Promise.all(
      admins.map((admin) =>
        createNotification({
          userId: admin._id,
          ipoRequestId: created!._id,
          ipoId: ipo._id,
          type: 'IPO_REQUEST_CREATED',
          message: `${authenticatedUser.name} (@${authenticatedUser.username}) requested to apply for ${ipo.ipoName}.`,
          session,
        }),
      ),
    );

    return { requestDto: dto, adminNotifications: notes };
  });

  emitIpoRequestCreated(requestDto);
  for (const note of adminNotifications) {
    emitAdminNotificationNew(note.userId, note);
  }

  sendSuccess(res, { request: requestDto }, 201);
}

export async function getUserIposController(req: Request, res: Response): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;

  const [appCounts, approvedRequests] = await Promise.all([
    Application.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      {
        $match: {
          userId: authenticatedUserId,
          isDeleted: false,
        },
      },
      {
        $group: {
          _id: '$ipoId',
          count: { $sum: 1 },
        },
      },
    ]),
    IpoRequest.find({
      userId: authenticatedUserId,
      status: 'APPROVED',
    })
      .select('ipoId')
      .lean(),
  ]);

  const ipoIdSet = new Set<string>();
  const countMap = new Map<string, number>();

  for (const entry of appCounts) {
    const idStr = entry._id.toString();
    ipoIdSet.add(idStr);
    countMap.set(idStr, entry.count);
  }
  for (const reqDoc of approvedRequests) {
    ipoIdSet.add(reqDoc.ipoId.toString());
  }

  if (ipoIdSet.size === 0) {
    sendSuccess(res, { ipos: [] });
    return;
  }

  const ipos = await Ipo.find({ _id: { $in: Array.from(ipoIdSet) } }).sort({ openDate: -1 });
  sendSuccess(res, {
    ipos: ipos.map((ipo) => toIpoDto(ipo, countMap.get(ipo._id.toString()) ?? 0)),
  });
}

export async function listUserApplicationsController(req: Request, res: Response): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { page, limit, search, ipoId, status, sortBy, sortOrder } = req.validatedQuery as {
    page: number;
    limit: number;
    search: string;
    ipoId?: string;
    status: 'ALL' | ApplicationStatus;
    sortBy: 'updatedAt' | 'createdAt' | 'applicantName' | 'status';
    sortOrder: 'asc' | 'desc';
  };

  // Strict server-side ownership enforcement: userId always derived from session
  const filter: Record<string, unknown> = {
    userId: authenticatedUserId,
    isDeleted: false,
  };

  if (ipoId) {
    filter.ipoId = ipoId;
  }
  if (status !== 'ALL') {
    filter.status = status;
  }
  if (search) {
    filter.applicantName = new RegExp(escapeRegex(search), 'i');
  }

  const sortDirection = sortOrder === 'asc' ? 1 : -1;
  const skip = (page - 1) * limit;

  const [applications, total] = await Promise.all([
    Application.find(filter)
      .select('-panEncrypted')
      .sort({ [sortBy]: sortDirection })
      .skip(skip)
      .limit(limit)
      .populate('ipoId', 'ipoName companyName ipoPrice status'),
    Application.countDocuments(filter),
  ]);

  sendPaginated(res, applications.map(toUserApplicationDto), {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function getUserApplicationByIdController(req: Request, res: Response): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };

  const application = await Application.findOne({
    _id: id,
    userId: authenticatedUserId,
    isDeleted: false,
  })
    .select('-panEncrypted')
    .populate('ipoId', 'ipoName companyName ipoPrice status');

  if (!application) {
    throw new NotFoundError('Application record not found');
  }

  sendSuccess(res, { application: toUserApplicationDto(application) });
}

export async function getUserApplicationSensitiveController(
  req: Request,
  res: Response,
): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };

  const application = await Application.findOne({
    _id: id,
    userId: authenticatedUserId,
    isDeleted: false,
  }).select('-panEncrypted');

  if (!application) {
    throw new NotFoundError('Application record not found');
  }

  const upiId = decryptSensitiveField(application.upiEncrypted);

  res.setHeader('Cache-Control', 'no-store');
  sendSuccess(res, {
    id: application._id.toString(),
    upiId,
  });
}

export async function listUserNotificationsController(req: Request, res: Response): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { page, limit, unreadOnly } = req.validatedQuery as {
    page: number;
    limit: number;
    unreadOnly: 'true' | 'false';
  };

  const filter: Record<string, unknown> = { userId: authenticatedUserId };
  if (unreadOnly === 'true') {
    filter.isRead = false;
  }

  const skip = (page - 1) * limit;
  const [notifications, total, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId: authenticatedUserId, isRead: false }),
  ]);

  res.status(200).json({
    success: true,
    data: {
      items: notifications.map(toNotificationDto),
      unreadCount,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  });
}

export async function markNotificationReadController(req: Request, res: Response): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };

  const notification = await Notification.findOneAndUpdate(
    { _id: id, userId: authenticatedUserId },
    { $set: { isRead: true } },
    { new: true },
  );

  if (!notification) {
    throw new NotFoundError('Notification not found');
  }

  sendSuccess(res, { notification: toNotificationDto(notification) });
}

export async function markAllNotificationsReadController(
  req: Request,
  res: Response,
): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;

  const result = await Notification.updateMany(
    { userId: authenticatedUserId, isRead: false },
    { $set: { isRead: true } },
  );

  sendSuccess(res, { modifiedCount: result.modifiedCount });
}
