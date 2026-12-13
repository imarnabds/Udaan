import type { Request, Response } from 'express';
import { getEnvConfig } from '../config/env.js';
import { issueCsrfToken, clearCsrfToken } from '../middleware/csrfMiddleware.js';
import { User } from '../models/User.js';
import { recordAuditLog } from '../services/auditService.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../services/passwordService.js';
import {
  createSession,
  getSessionCookieOptions,
  revokeSessionByToken,
  revokeUserSessions,
  SESSION_COOKIE_NAME,
} from '../services/sessionService.js';
import { toUserDto } from '../utils/dto.js';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

export function getCsrfTokenController(_req: Request, res: Response): void {
  const csrfToken = issueCsrfToken(res);
  sendSuccess(res, { csrfToken });
}

export async function loginController(req: Request, res: Response): Promise<void> {
  const { username, password } = req.validatedBody as { username: string; password: string };

  const user = await User.findOne({ username }).select('+passwordHash');
  if (!user) {
    await verifyDummyPassword(password);
    throw new UnauthorizedError('Invalid username or password', 'INVALID_CREDENTIALS');
  }

  const isPasswordValid = await verifyPassword(user.passwordHash, password);
  if (!isPasswordValid) {
    throw new UnauthorizedError('Invalid username or password', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw new ForbiddenError(
      'Your account has been deactivated. Please contact an administrator.',
      'ACCOUNT_DEACTIVATED',
    );
  }

  const { token, expiresAt } = await createSession({
    user,
    userAgent: req.headers['user-agent'],
    ipAddress: req.ip,
  });

  res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions(expiresAt));
  const csrfToken = issueCsrfToken(res);

  sendSuccess(res, {
    user: toUserDto(user),
    csrfToken,
    sessionExpiresAt: expiresAt.toISOString(),
  });
}

export async function logoutController(req: Request, res: Response): Promise<void> {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof token === 'string' && token) {
    await revokeSessionByToken(token);
  }

  const isProd = getEnvConfig().nodeEnv === 'production';
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
  });
  clearCsrfToken(res);

  sendSuccess(res, { loggedOut: true });
}

export function meController(req: Request, res: Response): void {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const csrfToken = issueCsrfToken(res);
  sendSuccess(res, {
    user: toUserDto(req.auth.user),
    csrfToken,
  });
}

export async function changePasswordController(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const { currentPassword, newPassword } = req.validatedBody as {
    currentPassword: string;
    newPassword: string;
    confirmPassword: string;
  };

  const user = await User.findById(req.auth.user._id).select('+passwordHash');
  if (!user) {
    throw new NotFoundError('User account not found');
  }

  const isCurrentValid = await verifyPassword(user.passwordHash, currentPassword);
  if (!isCurrentValid) {
    throw new UnauthorizedError('Current password is incorrect', 'INVALID_CURRENT_PASSWORD');
  }

  user.passwordHash = await hashPassword(newPassword);
  user.mustChangePassword = false;
  await user.save();

  // Revoke all other active sessions so compromised sessions cannot persist
  await revokeUserSessions(user._id, req.auth.session._id);

  await recordAuditLog({
    adminId: user._id,
    action: 'CHANGE_PASSWORD',
    entityType: 'AUTH',
    entityId: user._id,
    previousValues: { mustChangePassword: req.auth.user.mustChangePassword },
    newValues: { mustChangePassword: false },
  });

  sendSuccess(res, {
    user: toUserDto(user),
    message: 'Password updated successfully.',
  });
}
