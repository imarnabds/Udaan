import type { Request, Response } from 'express';
import {
  clearCsrfToken,
  CSRF_COOKIE_NAME,
  issueCsrfToken,
} from '../middleware/csrfMiddleware.js';
import { User } from '../models/User.js';
import { recordAuditLog } from '../services/auditService.js';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../services/passwordService.js';
import {
  createSession,
  createSocketAuthToken,
  generateCsrfToken,
  generatePreLoginCsrfToken,
  getClearSessionCookieOptions,
  getSessionCookieOptions,
  hashCsrfToken,
  revokeSessionByToken,
  revokeUserSessions,
  safeHexTokenEquals,
  SESSION_COOKIE_NAME,
  updateSessionCsrfToken,
  verifySessionToken,
} from '../services/sessionService.js';
import { disconnectSessionSockets } from '../sockets/socketServer.js';
import { toUserDto } from '../utils/dto.js';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors.js';
import { sendSuccess } from '../utils/response.js';

export async function getCsrfTokenController(req: Request, res: Response): Promise<void> {
  const rotateRequested = req.query.rotate === 'true';
  const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];
  const existingCookieCsrf = req.cookies?.[CSRF_COOKIE_NAME];

  if (typeof sessionToken === 'string' && sessionToken.length > 0) {
    const verified = await verifySessionToken(sessionToken);
    if (verified) {
      if (
        !rotateRequested &&
        typeof existingCookieCsrf === 'string' &&
        existingCookieCsrf.length > 0 &&
        verified.session.csrfTokenHash &&
        safeHexTokenEquals(hashCsrfToken(existingCookieCsrf), verified.session.csrfTokenHash)
      ) {
        // Re-affirm matching cookie without invalidating concurrent tabs on the same session
        const csrfToken = issueCsrfToken(res, existingCookieCsrf);
        sendSuccess(res, { csrfToken });
        return;
      }

      const freshToken = generateCsrfToken();
      await updateSessionCsrfToken(verified.session._id, freshToken);
      const csrfToken = issueCsrfToken(res, freshToken);
      sendSuccess(res, { csrfToken });
      return;
    }
  }

  const csrfToken = issueCsrfToken(res, generatePreLoginCsrfToken());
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

  const { token, csrfToken, expiresAt } = await createSession({
    user,
    userAgent: req.headers['user-agent'],
    ipAddress: req.ip,
  });

  res.cookie(SESSION_COOKIE_NAME, token, getSessionCookieOptions(expiresAt));
  issueCsrfToken(res, csrfToken);

  sendSuccess(res, {
    user: toUserDto(user),
    csrfToken,
    sessionExpiresAt: expiresAt.toISOString(),
  });
}

export async function logoutController(req: Request, res: Response): Promise<void> {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof token === 'string' && token) {
    const revokedSessionId = await revokeSessionByToken(token);
    if (revokedSessionId) {
      await disconnectSessionSockets(revokedSessionId);
    }
  }

  res.clearCookie(SESSION_COOKIE_NAME, getClearSessionCookieOptions());
  clearCsrfToken(res);

  sendSuccess(res, { loggedOut: true });
}

export async function meController(req: Request, res: Response): Promise<void> {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const existingCookieCsrf = req.cookies?.[CSRF_COOKIE_NAME];
  let csrfToken: string;

  if (
    typeof existingCookieCsrf === 'string' &&
    existingCookieCsrf.length > 0 &&
    req.auth.session.csrfTokenHash &&
    safeHexTokenEquals(hashCsrfToken(existingCookieCsrf), req.auth.session.csrfTokenHash)
  ) {
    // Keep existing session-bound CSRF token stable so concurrent tabs do not desynchronize
    csrfToken = existingCookieCsrf;
  } else {
    csrfToken = generateCsrfToken();
    await updateSessionCsrfToken(req.auth.session._id, csrfToken);
    issueCsrfToken(res, csrfToken);
  }

  sendSuccess(res, {
    user: toUserDto(req.auth.user),
    csrfToken,
  });
}

export function socketTokenController(req: Request, res: Response): void {
  if (!req.auth) {
    throw new UnauthorizedError('Authentication required');
  }

  const ttlSeconds = 120;
  const socketToken = createSocketAuthToken({
    userId: req.auth.user._id.toString(),
    sessionId: req.auth.session._id.toString(),
    ttlSeconds,
  });

  sendSuccess(res, {
    socketToken,
    expiresInSeconds: ttlSeconds,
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

  // Revoke all other active sessions and disconnect any active sockets bound to them
  const revokedSessionIds = await revokeUserSessions(user._id, req.auth.session._id);
  await disconnectSessionSockets(revokedSessionIds);

  // Rotate CSRF token cleanly for the active session on privilege/password change
  const nextCsrfToken = generateCsrfToken();
  await updateSessionCsrfToken(req.auth.session._id, nextCsrfToken);
  issueCsrfToken(res, nextCsrfToken);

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
    csrfToken: nextCsrfToken,
    message: 'Password updated successfully.',
  });
}
