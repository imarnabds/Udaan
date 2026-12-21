import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Application } from '../models/Application.js';
import { Ipo } from '../models/Ipo.js';
import { IpoRequest, type IpoRequestStatus } from '../models/IpoRequest.js';
import { User } from '../models/User.js';
import { recordAuditLog } from '../services/auditService.js';
import { createNotification } from '../services/notificationService.js';
import { emitIpoRequestUpdated, emitNotificationNew } from '../sockets/socketServer.js';
import { toIpoDto, toIpoRequestDto } from '../utils/dto.js';
import { ConflictError, NotFoundError } from '../utils/errors.js';
import { escapeRegex } from '../utils/regex.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';
import { runWithOptionalTransaction } from '../utils/transaction.js';

export async function listAdminRequestsController(req: Request, res: Response): Promise<void> {
  const { page, limit, search, status, userId, ipoId } = req.validatedQuery as {
    page: number;
    limit: number;
    search: string;
    status: 'ALL' | IpoRequestStatus;
    userId?: string;
    ipoId?: string;
  };

  const filter: Record<string, unknown> = {};
  if (status !== 'ALL') filter.status = status;
  if (userId) filter.userId = userId;
  if (ipoId) filter.ipoId = ipoId;

  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    const [matchedUsers, matchedIpos] = await Promise.all([
      User.find({ $or: [{ name: regex }, { username: regex }] })
        .select('_id')
        .lean(),
      Ipo.find({ $or: [{ ipoName: regex }, { companyName: regex }] })
        .select('_id')
        .lean(),
    ]);
    filter.$or = [
      { userId: { $in: matchedUsers.map((u) => u._id) } },
      { ipoId: { $in: matchedIpos.map((i) => i._id) } },
    ];
  }

  const skip = (page - 1) * limit;
  const [requests, total] = await Promise.all([
    IpoRequest.find(filter)
      .sort({ requestedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('userId', 'name username email isActive')
      .populate(
        'ipoId',
        'ipoName companyName ipoPrice openDate closeDate listingDate status publicationStatus isActive',
      )
      .populate('reviewedBy', 'name username'),
    IpoRequest.countDocuments(filter),
  ]);

  const pairs = requests.map((r) => ({
    userId: (r.userId as unknown as { _id: mongoose.Types.ObjectId })._id ?? r.userId,
    ipoId: (r.ipoId as unknown as { _id: mongoose.Types.ObjectId })._id ?? r.ipoId,
  }));

  let countMap = new Map<string, number>();
  if (pairs.length > 0) {
    const counts = await Application.aggregate<{
      _id: { userId: mongoose.Types.ObjectId; ipoId: mongoose.Types.ObjectId };
      count: number;
    }>([
      {
        $match: {
          isDeleted: false,
          $or: pairs.map((p) => ({ userId: p.userId, ipoId: p.ipoId })),
        },
      },
      {
        $group: {
          _id: { userId: '$userId', ipoId: '$ipoId' },
          count: { $sum: 1 },
        },
      },
    ]);
    countMap = new Map(
      counts.map((c) => [`${c._id.userId.toString()}:${c._id.ipoId.toString()}`, c.count]),
    );
  }

  const items = requests.map((reqDoc) => {
    const uId =
      (reqDoc.userId as unknown as { _id?: mongoose.Types.ObjectId })?._id?.toString() ??
      reqDoc.userId.toString();
    const iId =
      (reqDoc.ipoId as unknown as { _id?: mongoose.Types.ObjectId })?._id?.toString() ??
      reqDoc.ipoId.toString();
    return toIpoRequestDto(reqDoc, countMap.get(`${uId}:${iId}`) ?? 0);
  });

  sendPaginated(res, items, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function getAdminRequestByIdController(req: Request, res: Response): Promise<void> {
  const { id } = req.validatedParams as { id: string };
  const reqDoc = await IpoRequest.findById(id)
    .populate('userId', 'name username email isActive')
    .populate(
      'ipoId',
      'ipoName companyName openDate closeDate listingDate status publicationStatus isActive',
    )
    .populate('reviewedBy', 'name username');

  if (!reqDoc) {
    throw new NotFoundError('IPO request not found');
  }

  const uId = (reqDoc.userId as unknown as { _id?: mongoose.Types.ObjectId })?._id ?? reqDoc.userId;
  const iId = (reqDoc.ipoId as unknown as { _id?: mongoose.Types.ObjectId })?._id ?? reqDoc.ipoId;
  const applicantCount = await Application.countDocuments({
    userId: uId,
    ipoId: iId,
    isDeleted: false,
  });

  sendSuccess(res, { request: toIpoRequestDto(reqDoc, applicantCount) });
}

export async function approveRequestController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };

  const { requestDto, notification, userIdStr } = await runWithOptionalTransaction(
    async (session) => {
      const updated = await IpoRequest.findOneAndUpdate(
        { _id: id, status: 'PENDING' },
        {
          $set: {
            status: 'APPROVED',
            reviewedBy: adminId,
            reviewedAt: new Date(),
            rejectionReason: '',
          },
        },
        { new: true, ...(session ? { session } : {}) },
      )
        .populate('userId', 'name username email isActive')
        .populate(
          'ipoId',
          'ipoName companyName ipoPrice openDate closeDate listingDate status publicationStatus isActive',
        )
        .populate('reviewedBy', 'name username');

      if (!updated) {
        const existing = await IpoRequest.findById(id).session(session ?? null);
        if (!existing) {
          throw new NotFoundError('IPO request not found');
        }
        throw new ConflictError(`Request has already been ${existing.status.toLowerCase()}`);
      }

      const dto = toIpoRequestDto(updated, 0);
      const ipoName = dto.ipo?.ipoName ?? 'IPO';

      await recordAuditLog({
        adminId,
        action: 'APPROVE_IPO_REQUEST',
        entityType: 'IPO_REQUEST',
        entityId: updated._id,
        previousValues: { status: 'PENDING' },
        newValues: {
          status: 'APPROVED',
          userId: dto.userId,
          username: dto.user?.username ?? '',
          ipoId: dto.ipoId,
          ipoName,
        },
        session,
      });

      const note = await createNotification({
        userId: dto.userId,
        ipoRequestId: updated._id,
        ipoId: dto.ipoId,
        type: 'IPO_REQUEST_APPROVED',
        message: `Your request to apply for ${ipoName} has been approved by the administrator.`,
        session,
      });

      return { requestDto: dto, notification: note, userIdStr: dto.userId };
    },
  );

  await emitIpoRequestUpdated(userIdStr, requestDto);
  await emitNotificationNew(userIdStr, notification);

  sendSuccess(res, { request: requestDto });
}

export async function rejectRequestController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const { rejectionReason } = req.validatedBody as { rejectionReason: string };

  const { requestDto, notification, userIdStr } = await runWithOptionalTransaction(
    async (session) => {
      const updated = await IpoRequest.findOneAndUpdate(
        { _id: id, status: 'PENDING' },
        {
          $set: {
            status: 'REJECTED',
            reviewedBy: adminId,
            reviewedAt: new Date(),
            rejectionReason: rejectionReason ?? '',
          },
        },
        { new: true, ...(session ? { session } : {}) },
      )
        .populate('userId', 'name username email isActive')
        .populate(
          'ipoId',
          'ipoName companyName ipoPrice openDate closeDate listingDate status publicationStatus isActive',
        )
        .populate('reviewedBy', 'name username');

      if (!updated) {
        const existing = await IpoRequest.findById(id).session(session ?? null);
        if (!existing) {
          throw new NotFoundError('IPO request not found');
        }
        throw new ConflictError(`Request has already been ${existing.status.toLowerCase()}`);
      }

      const dto = toIpoRequestDto(updated, 0);
      const ipoName = dto.ipo?.ipoName ?? 'IPO';

      await recordAuditLog({
        adminId,
        action: 'REJECT_IPO_REQUEST',
        entityType: 'IPO_REQUEST',
        entityId: updated._id,
        previousValues: { status: 'PENDING' },
        newValues: {
          status: 'REJECTED',
          userId: dto.userId,
          username: dto.user?.username ?? '',
          ipoId: dto.ipoId,
          ipoName,
          rejectionReason: dto.rejectionReason,
        },
        session,
      });

      const reasonSuffix = dto.rejectionReason ? ` Reason: ${dto.rejectionReason}` : '';
      const note = await createNotification({
        userId: dto.userId,
        ipoRequestId: updated._id,
        ipoId: dto.ipoId,
        type: 'IPO_REQUEST_REJECTED',
        message: `Your request to apply for ${ipoName} was rejected.${reasonSuffix}`,
        session,
      });

      return { requestDto: dto, notification: note, userIdStr: dto.userId };
    },
  );

  await emitIpoRequestUpdated(userIdStr, requestDto);
  await emitNotificationNew(userIdStr, notification);

  sendSuccess(res, { request: requestDto });
}

export async function getApprovedIposForUserController(req: Request, res: Response): Promise<void> {
  const { id } = req.validatedParams as { id: string };

  const user = await User.findOne({ _id: id, role: 'USER' });
  if (!user) {
    throw new NotFoundError('User not found');
  }

  const approvedRequests = await IpoRequest.find({
    userId: user._id,
    status: 'APPROVED',
  })
    .select('ipoId')
    .lean();

  if (approvedRequests.length === 0) {
    sendSuccess(res, { ipos: [] });
    return;
  }

  const approvedIpoIds = approvedRequests.map((r) => r.ipoId);
  const [ipos, appCounts] = await Promise.all([
    Ipo.find({ _id: { $in: approvedIpoIds }, isActive: true }).sort({ openDate: -1 }),
    Application.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { userId: user._id, ipoId: { $in: approvedIpoIds }, isDeleted: false } },
      { $group: { _id: '$ipoId', count: { $sum: 1 } } },
    ]),
  ]);

  const countMap = new Map(appCounts.map((c) => [c._id.toString(), c.count]));
  sendSuccess(res, {
    ipos: ipos.map((ipo) => toIpoDto(ipo, countMap.get(ipo._id.toString()) ?? 0)),
  });
}
