import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '../models/User.js';
import { SESSION_COOKIE_NAME, verifySessionToken } from '../services/sessionService.js';
import { ForbiddenError, UnauthorizedError } from '../utils/errors.js';

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof token !== 'string' || !token) {
      throw new UnauthorizedError('Authentication required');
    }

    const verified = await verifySessionToken(token);
    if (!verified) {
      throw new UnauthorizedError('Session is invalid or has expired');
    }

    req.auth = {
      user: verified.user,
      session: verified.session,
      token,
    };

    next();
  } catch (err) {
    next(err);
  }
}

export function requirePasswordChanged(req: Request, _res: Response, next: NextFunction): void {
  if (!req.auth) {
    return next(new UnauthorizedError('Authentication required'));
  }

  if (req.auth.user.mustChangePassword) {
    return next(
      new ForbiddenError(
        'Password change required before accessing this resource',
        'PASSWORD_CHANGE_REQUIRED',
      ),
    );
  }

  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      return next(new UnauthorizedError('Authentication required'));
    }

    if (!allowedRoles.includes(req.auth.user.role)) {
      return next(new ForbiddenError('You do not have permission to perform this action'));
    }

    next();
  };
}
