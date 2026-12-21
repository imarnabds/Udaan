import type { Request, Response } from 'express';
import type mongoose from 'mongoose';
import { Application } from '../models/Application.js';
import { Ipo, type IpoStatus, type PublicationStatus, type RegistrarCode } from '../models/Ipo.js';
import { IpoRequest } from '../models/IpoRequest.js';
import { User } from '../models/User.js';
import { recordAuditLog } from '../services/auditService.js';
import { createNotification } from '../services/notificationService.js';
import {
  emitIpoPublished,
  emitIpoUnpublished,
  emitNotificationNew,
} from '../sockets/socketServer.js';
import { type IpoDto, toIpoDto } from '../utils/dto.js';
import { BadRequestError, NotFoundError } from '../utils/errors.js';
import { escapeRegex } from '../utils/regex.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';

async function notifyUsersOnIpoPublish(ipoDto: IpoDto): Promise<void> {
  const activeUsers = await User.find({ role: 'USER', isActive: true }).select('_id').lean();
  const notifications = await Promise.all(
    activeUsers.map((u) =>
      createNotification({
        userId: u._id,
        ipoId: ipoDto.id,
        type: 'IPO_PUBLISHED',
        message: `New IPO published: ${ipoDto.ipoName} (${ipoDto.companyName}).`,
      }),
    ),
  );

  await emitIpoPublished(ipoDto);
  for (const note of notifications) {
    await emitNotificationNew(note.userId, note);
  }
}

export async function listIposController(req: Request, res: Response): Promise<void> {
  const { page, limit, search, status, publicationStatus, active, sortBy, sortOrder } =
    req.validatedQuery as {
      page: number;
      limit: number;
      search: string;
      status: 'ALL' | IpoStatus;
      publicationStatus: 'ALL' | PublicationStatus;
      active: 'all' | 'true' | 'false';
      sortBy: 'createdAt' | 'openDate' | 'closeDate' | 'ipoName';
      sortOrder: 'asc' | 'desc';
    };

  const filter: Record<string, unknown> = {};
  if (status !== 'ALL') {
    filter.status = status;
  }
  if (publicationStatus === 'PUBLISHED') {
    filter.publicationStatus = 'PUBLISHED';
  } else if (publicationStatus === 'DRAFT') {
    filter.$or = [
      ...(Array.isArray(filter.$or) ? filter.$or : []),
      { publicationStatus: 'DRAFT' },
      { publicationStatus: { $exists: false } },
    ];
  }
  if (active === 'true') {
    filter.isActive = true;
  } else if (active === 'false') {
    filter.isActive = false;
  }

  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    const searchCond = [{ ipoName: regex }, { companyName: regex }];
    if (filter.$or) {
      filter.$and = [{ $or: filter.$or }, { $or: searchCond }];
      delete filter.$or;
    } else {
      filter.$or = searchCond;
    }
  }

  const sortDirection = sortOrder === 'asc' ? 1 : -1;
  const skip = (page - 1) * limit;

  const [ipos, total] = await Promise.all([
    Ipo.find(filter)
      .sort({ [sortBy]: sortDirection })
      .skip(skip)
      .limit(limit),
    Ipo.countDocuments(filter),
  ]);

  const ipoIds = ipos.map((ipo) => ipo._id);
  const [appCounts, reqCounts] = await Promise.all([
    Application.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { ipoId: { $in: ipoIds }, isDeleted: false } },
      { $group: { _id: '$ipoId', count: { $sum: 1 } } },
    ]),
    IpoRequest.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
      { $match: { ipoId: { $in: ipoIds } } },
      { $group: { _id: '$ipoId', count: { $sum: 1 } } },
    ]),
  ]);

  const appCountMap = new Map(appCounts.map((item) => [item._id.toString(), item.count]));
  const reqCountMap = new Map(reqCounts.map((item) => [item._id.toString(), item.count]));

  const items = ipos.map((ipo) =>
    toIpoDto(
      ipo,
      appCountMap.get(ipo._id.toString()) ?? 0,
      reqCountMap.get(ipo._id.toString()) ?? 0,
    ),
  );

  sendPaginated(res, items, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function createIpoController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const payload = req.validatedBody as {
    companyName: string;
    ipoName: string;
    ipoPrice: number;
    openDate: Date;
    closeDate: Date;
    listingDate?: Date | null;
    status: IpoStatus;
    publicationStatus: PublicationStatus;
    description: string;
    registrarCode?: RegistrarCode;
    registrarReferenceId?: string;
    autoAllotmentCheckEnabled?: boolean;
    isActive: boolean;
  };

  const publishedAt = payload.publicationStatus === 'PUBLISHED' ? new Date() : null;

  const created = await Ipo.create({
    companyName: payload.companyName,
    ipoName: payload.ipoName,
    ipoPrice: payload.ipoPrice,
    openDate: payload.openDate,
    closeDate: payload.closeDate,
    listingDate: payload.listingDate ?? null,
    status: payload.status,
    publicationStatus: payload.publicationStatus,
    publishedAt,
    description: payload.description,
    registrarCode: payload.registrarCode ?? 'NONE',
    registrarReferenceId: payload.registrarReferenceId ?? '',
    autoAllotmentCheckEnabled: Boolean(payload.autoAllotmentCheckEnabled),
    isActive: payload.isActive,
  });

  await recordAuditLog({
    adminId,
    action: 'CREATE_IPO',
    entityType: 'IPO',
    entityId: created._id,
    previousValues: null,
    newValues: {
      companyName: created.companyName,
      ipoName: created.ipoName,
      ipoPrice: created.ipoPrice,
      status: created.status,
      publicationStatus: created.publicationStatus,
      registrarCode: created.registrarCode,
      autoAllotmentCheckEnabled: created.autoAllotmentCheckEnabled,
      isActive: created.isActive,
      openDate: created.openDate.toISOString(),
      closeDate: created.closeDate.toISOString(),
    },
  });

  const ipoDto = toIpoDto(created, 0, 0);
  if (created.publicationStatus === 'PUBLISHED' && created.isActive) {
    await notifyUsersOnIpoPublish(ipoDto);
  }

  sendSuccess(res, { ipo: ipoDto }, 201);
}

export async function updateIpoController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const payload = req.validatedBody as {
    companyName?: string;
    ipoName?: string;
    ipoPrice?: number;
    openDate?: Date;
    closeDate?: Date;
    listingDate?: Date | null;
    status?: IpoStatus;
    publicationStatus?: PublicationStatus;
    description?: string;
    registrarCode?: RegistrarCode;
    registrarReferenceId?: string;
    autoAllotmentCheckEnabled?: boolean;
    isActive?: boolean;
  };

  const ipo = await Ipo.findById(id);
  if (!ipo) {
    throw new NotFoundError('IPO record not found');
  }

  const nextOpenDate = payload.openDate ?? ipo.openDate;
  const nextCloseDate = payload.closeDate ?? ipo.closeDate;
  const nextListingDate =
    payload.listingDate !== undefined ? payload.listingDate : ipo.listingDate;

  if (nextCloseDate.getTime() < nextOpenDate.getTime()) {
    throw new BadRequestError('Closing date must be on or after the opening date');
  }
  if (nextListingDate && nextListingDate.getTime() < nextCloseDate.getTime()) {
    throw new BadRequestError('Listing date must be on or after the closing date');
  }

  const prevPublication = ipo.publicationStatus ?? 'DRAFT';
  const wasVisibleToUsers = prevPublication === 'PUBLISHED' && ipo.isActive;

  const previousValues = {
    companyName: ipo.companyName,
    ipoName: ipo.ipoName,
    ipoPrice: ipo.ipoPrice ?? null,
    status: ipo.status,
    publicationStatus: prevPublication,
    registrarCode: ipo.registrarCode ?? 'NONE',
    registrarReferenceId: ipo.registrarReferenceId ?? '',
    autoAllotmentCheckEnabled: Boolean(ipo.autoAllotmentCheckEnabled),
    isActive: ipo.isActive,
    openDate: ipo.openDate.toISOString(),
    closeDate: ipo.closeDate.toISOString(),
    listingDate: ipo.listingDate ? ipo.listingDate.toISOString() : null,
  };

  if (payload.companyName !== undefined) ipo.companyName = payload.companyName;
  if (payload.ipoName !== undefined) ipo.ipoName = payload.ipoName;
  if (payload.ipoPrice !== undefined) ipo.ipoPrice = payload.ipoPrice;
  if (payload.openDate !== undefined) ipo.openDate = payload.openDate;
  if (payload.closeDate !== undefined) ipo.closeDate = payload.closeDate;
  if (payload.listingDate !== undefined) ipo.listingDate = payload.listingDate;
  if (payload.status !== undefined) ipo.status = payload.status;
  if (payload.publicationStatus !== undefined) {
    ipo.publicationStatus = payload.publicationStatus;
    if (payload.publicationStatus === 'PUBLISHED' && !ipo.publishedAt) {
      ipo.publishedAt = new Date();
    }
  }
  if (payload.description !== undefined) ipo.description = payload.description;
  if (payload.registrarCode !== undefined) ipo.registrarCode = payload.registrarCode;
  if (payload.registrarReferenceId !== undefined) {
    ipo.registrarReferenceId = payload.registrarReferenceId;
  }
  if (payload.autoAllotmentCheckEnabled !== undefined) {
    ipo.autoAllotmentCheckEnabled = payload.autoAllotmentCheckEnabled;
  }
  if (payload.isActive !== undefined) ipo.isActive = payload.isActive;

  await ipo.save();

  const isVisibleNow = ipo.publicationStatus === 'PUBLISHED' && ipo.isActive;

  let action = 'UPDATE_IPO';
  if (!wasVisibleToUsers && isVisibleNow) {
    action = 'PUBLISH_IPO';
  } else if (wasVisibleToUsers && !isVisibleNow) {
    action = 'UNPUBLISH_IPO';
  }

  await recordAuditLog({
    adminId,
    action,
    entityType: 'IPO',
    entityId: ipo._id,
    previousValues,
    newValues: {
      companyName: ipo.companyName,
      ipoName: ipo.ipoName,
      ipoPrice: ipo.ipoPrice ?? null,
      status: ipo.status,
      publicationStatus: ipo.publicationStatus,
      registrarCode: ipo.registrarCode,
      registrarReferenceId: ipo.registrarReferenceId,
      autoAllotmentCheckEnabled: ipo.autoAllotmentCheckEnabled,
      isActive: ipo.isActive,
      openDate: ipo.openDate.toISOString(),
      closeDate: ipo.closeDate.toISOString(),
      listingDate: ipo.listingDate ? ipo.listingDate.toISOString() : null,
    },
  });

  const [applicantCount, requestCount] = await Promise.all([
    Application.countDocuments({ ipoId: ipo._id, isDeleted: false }),
    IpoRequest.countDocuments({ ipoId: ipo._id }),
  ]);
  const ipoDto = toIpoDto(ipo, applicantCount, requestCount);

  if (!wasVisibleToUsers && isVisibleNow) {
    await notifyUsersOnIpoPublish(ipoDto);
  } else if (wasVisibleToUsers && !isVisibleNow) {
    await emitIpoUnpublished({ ipoId: ipoDto.id, ipoName: ipoDto.ipoName });
  }

  sendSuccess(res, { ipo: ipoDto });
}

export async function publishIpoController(req: Request, res: Response): Promise<void> {
  const { publicationStatus } = req.validatedBody as { publicationStatus: PublicationStatus };
  req.validatedBody = { publicationStatus };
  return updateIpoController(req, res);
}
