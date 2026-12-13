import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Application } from '../models/Application.js';
import { AuditLog } from '../models/AuditLog.js';
import { Ipo } from '../models/Ipo.js';
import { IpoRequest } from '../models/IpoRequest.js';
import { User } from '../models/User.js';
import { recordAuditLog } from '../services/auditService.js';
import { hashPassword } from '../services/passwordService.js';
import { revokeUserSessions } from '../services/sessionService.js';
import { disconnectUserSockets } from '../sockets/socketServer.js';
import { toAuditLogDto, toUserDto } from '../utils/dto.js';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors.js';
import { escapeRegex } from '../utils/regex.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';

export async function getAdminDashboardController(_req: Request, res: Response): Promise<void> {
  const [
    totalUsers,
    activeUsers,
    totalActiveIpos,
    publishedIposCount,
    totalIpos,
    pendingRequestsCount,
    approvedRequestsCount,
    totalApplicants,
    appliedCount,
    allottedCount,
    notAllottedCount,
    recentLogsRaw,
    userCountsRaw,
  ] = await Promise.all([
    User.countDocuments({ role: 'USER' }),
    User.countDocuments({ role: 'USER', isActive: true }),
    Ipo.countDocuments({ isActive: true }),
    Ipo.countDocuments({ isActive: true, publicationStatus: 'PUBLISHED' }),
    Ipo.countDocuments({}),
    IpoRequest.countDocuments({ status: 'PENDING' }),
    IpoRequest.countDocuments({ status: 'APPROVED' }),
    Application.countDocuments({ isDeleted: false }),
    Application.countDocuments({ isDeleted: false, status: 'APPLIED' }),
    Application.countDocuments({ isDeleted: false, status: 'ALLOTTED' }),
    Application.countDocuments({ isDeleted: false, status: 'NOT_ALLOTTED' }),
    AuditLog.find({})
      .sort({ timestamp: -1 })
      .limit(8)
      .populate('adminId', 'name username'),
    Application.aggregate<{
      _id: mongoose.Types.ObjectId;
      total: number;
      applied: number;
      allotted: number;
      notAllotted: number;
    }>([
      { $match: { isDeleted: false } },
      {
        $group: {
          _id: '$userId',
          total: { $sum: 1 },
          applied: {
            $sum: { $cond: [{ $eq: ['$status', 'APPLIED'] }, 1, 0] },
          },
          allotted: {
            $sum: { $cond: [{ $eq: ['$status', 'ALLOTTED'] }, 1, 0] },
          },
          notAllotted: {
            $sum: { $cond: [{ $eq: ['$status', 'NOT_ALLOTTED'] }, 1, 0] },
          },
        },
      },
      { $sort: { total: -1 } },
      { $limit: 10 },
    ]),
  ]);

  const userIds = userCountsRaw.map((item) => item._id);
  const users = await User.find({ _id: { $in: userIds } }).select('name username isActive');
  const userMap = new Map(users.map((u) => [u._id.toString(), u]));

  const userBreakdown = userCountsRaw
    .map((row) => {
      const u = userMap.get(row._id.toString());
      if (!u) return null;
      return {
        userId: row._id.toString(),
        name: u.name,
        username: u.username,
        isActive: u.isActive,
        total: row.total,
        applied: row.applied,
        allotted: row.allotted,
        notAllotted: row.notAllotted,
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  sendSuccess(res, {
    stats: {
      totalUsers,
      activeUsers,
      totalActiveIpos,
      publishedIposCount,
      totalIpos,
      pendingRequestsCount,
      approvedRequestsCount,
      totalApplicants,
      appliedCount,
      allottedCount,
      notAllottedCount,
    },
    userBreakdown,
    recentAuditLogs: recentLogsRaw.map(toAuditLogDto),
  });
}

export async function listUsersController(req: Request, res: Response): Promise<void> {
  const { page, limit, search, status, sortBy, sortOrder } = req.validatedQuery as {
    page: number;
    limit: number;
    search: string;
    status: 'all' | 'active' | 'inactive';
    sortBy: 'createdAt' | 'name' | 'username';
    sortOrder: 'asc' | 'desc';
  };

  const filter: Record<string, unknown> = { role: 'USER' };
  if (status === 'active') {
    filter.isActive = true;
  } else if (status === 'inactive') {
    filter.isActive = false;
  }

  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: regex }, { username: regex }, { email: regex }];
  }

  const sortDirection = sortOrder === 'asc' ? 1 : -1;
  const skip = (page - 1) * limit;

  const [users, total] = await Promise.all([
    User.find(filter)
      .sort({ [sortBy]: sortDirection })
      .skip(skip)
      .limit(limit),
    User.countDocuments(filter),
  ]);

  const userIds = users.map((u) => u._id);
  const appCounts = await Application.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
    { $match: { userId: { $in: userIds }, isDeleted: false } },
    { $group: { _id: '$userId', count: { $sum: 1 } } },
  ]);
  const countMap = new Map(appCounts.map((c) => [c._id.toString(), c.count]));

  const items = users.map((user) => toUserDto(user, countMap.get(user._id.toString()) ?? 0));

  sendPaginated(res, items, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function getUserSummaryController(req: Request, res: Response): Promise<void> {
  const { id } = req.validatedParams as { id: string };

  const user = await User.findOne({ _id: id, role: 'USER' });
  if (!user) {
    throw new NotFoundError('User not found');
  }

  const [totalApplications, appliedCount, allottedCount, notAllottedCount, distinctIpos] =
    await Promise.all([
      Application.countDocuments({ userId: user._id, isDeleted: false }),
      Application.countDocuments({ userId: user._id, isDeleted: false, status: 'APPLIED' }),
      Application.countDocuments({ userId: user._id, isDeleted: false, status: 'ALLOTTED' }),
      Application.countDocuments({ userId: user._id, isDeleted: false, status: 'NOT_ALLOTTED' }),
      Application.distinct('ipoId', { userId: user._id, isDeleted: false }),
    ]);

  sendSuccess(res, {
    user: toUserDto(user, totalApplications),
    summary: {
      totalApplications,
      appliedCount,
      allottedCount,
      notAllottedCount,
      iposAppliedCount: distinctIpos.length,
    },
  });
}

export async function createUserController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const payload = req.validatedBody as {
    name: string;
    username: string;
    email?: string;
    password: string;
    mustChangePassword: boolean;
    isActive: boolean;
  };

  const existingUsername = await User.findOne({ username: payload.username });
  if (existingUsername) {
    throw new ConflictError('A user with this username already exists');
  }

  if (payload.email) {
    const existingEmail = await User.findOne({ email: payload.email });
    if (existingEmail) {
      throw new ConflictError('A user with this email already exists');
    }
  }

  const passwordHash = await hashPassword(payload.password);

  const created = await User.create({
    name: payload.name,
    username: payload.username,
    ...(payload.email ? { email: payload.email } : {}),
    passwordHash,
    role: 'USER',
    isActive: payload.isActive,
    mustChangePassword: payload.mustChangePassword,
  });

  await recordAuditLog({
    adminId,
    action: 'CREATE_USER',
    entityType: 'USER',
    entityId: created._id,
    previousValues: null,
    newValues: {
      name: created.name,
      username: created.username,
      email: created.email ?? null,
      role: created.role,
      isActive: created.isActive,
      mustChangePassword: created.mustChangePassword,
    },
  });

  sendSuccess(res, { user: toUserDto(created, 0) }, 201);
}

export async function updateUserController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const payload = req.validatedBody as {
    name?: string;
    username?: string;
    email?: string;
  };

  const user = await User.findOne({ _id: id, role: 'USER' });
  if (!user) {
    throw new NotFoundError('User not found');
  }

  if (payload.username && payload.username !== user.username) {
    const existingUsername = await User.findOne({
      username: payload.username,
      _id: { $ne: user._id },
    });
    if (existingUsername) {
      throw new ConflictError('A user with this username already exists');
    }
  }

  if (payload.email && payload.email !== user.email) {
    const existingEmail = await User.findOne({
      email: payload.email,
      _id: { $ne: user._id },
    });
    if (existingEmail) {
      throw new ConflictError('A user with this email already exists');
    }
  }

  const previousValues = {
    name: user.name,
    username: user.username,
    email: user.email ?? null,
  };

  if (payload.name !== undefined) user.name = payload.name;
  if (payload.username !== undefined) user.username = payload.username;
  if ('email' in req.body) {
    user.email = payload.email;
  }

  await user.save();

  await recordAuditLog({
    adminId,
    action: 'UPDATE_USER',
    entityType: 'USER',
    entityId: user._id,
    previousValues,
    newValues: {
      name: user.name,
      username: user.username,
      email: user.email ?? null,
    },
  });

  const totalApps = await Application.countDocuments({ userId: user._id, isDeleted: false });
  sendSuccess(res, { user: toUserDto(user, totalApps) });
}

export async function updateUserStatusController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const { isActive } = req.validatedBody as { isActive: boolean };

  if (adminId.equals(id)) {
    throw new BadRequestError('Administrators cannot deactivate their own account');
  }

  const user = await User.findOne({ _id: id, role: 'USER' });
  if (!user) {
    throw new NotFoundError('User not found');
  }

  const previousActive = user.isActive;
  user.isActive = isActive;
  await user.save();

  if (!isActive) {
    await revokeUserSessions(user._id);
    await disconnectUserSockets(user._id.toString());
  }

  await recordAuditLog({
    adminId,
    action: isActive ? 'ACTIVATE_USER' : 'DEACTIVATE_USER',
    entityType: 'USER',
    entityId: user._id,
    previousValues: { isActive: previousActive },
    newValues: { isActive },
  });

  const totalApps = await Application.countDocuments({ userId: user._id, isDeleted: false });
  sendSuccess(res, { user: toUserDto(user, totalApps) });
}

export async function resetUserPasswordController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const { newPassword, mustChangePassword } = req.validatedBody as {
    newPassword: string;
    mustChangePassword: boolean;
  };

  const user = await User.findOne({ _id: id, role: 'USER' }).select('+passwordHash');
  if (!user) {
    throw new NotFoundError('User not found');
  }

  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = mustChangePassword;
  await user.save();

  await revokeUserSessions(user._id);
  await disconnectUserSockets(user._id.toString());

  await recordAuditLog({
    adminId,
    action: 'RESET_USER_PASSWORD',
    entityType: 'USER',
    entityId: user._id,
    previousValues: null,
    newValues: {
      username: user.username,
      mustChangePassword: user.mustChangePassword,
    },
  });

  sendSuccess(res, {
    message: `Password reset successfully for ${user.name}.`,
    user: toUserDto(user),
  });
}
