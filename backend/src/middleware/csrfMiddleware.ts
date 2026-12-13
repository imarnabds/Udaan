import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getEnvConfig, isCrossSiteProduction } from '../config/env.js';
import { ForbiddenError } from '../utils/errors.js';

export const CSRF_COOKIE_NAME = 'XSRF-TOKEN';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PATHS = new Set(['/api/auth/login']);

function getCsrfCookieOptions() {
  const config = getEnvConfig();
  const crossSite = isCrossSiteProduction(config);
  const isProd = config.nodeEnv === 'production';
  return {
    httpOnly: false,
    sameSite: (crossSite ? 'none' : 'lax') as 'lax' | 'none',
    secure: isProd,
    path: '/',
  };
}

export function issueCsrfToken(res: Response): string {
  const token = crypto.randomBytes(32).toString('hex');
  res.cookie(CSRF_COOKIE_NAME, token, getCsrfCookieOptions());
  return token;
}

export function clearCsrfToken(res: Response): void {
  res.clearCookie(CSRF_COOKIE_NAME, getCsrfCookieOptions());
}

function isOriginAllowed(originHeader: string, allowedOrigin: string): boolean {
  try {
    const incoming = new URL(originHeader);
    const allowed = new URL(allowedOrigin);
    return incoming.origin === allowed.origin;
  } catch {
    return false;
  }
}

export function verifyCsrf(req: Request, _res: Response, next: NextFunction): void {
  if (SAFE_METHODS.has(req.method.toUpperCase())) {
    return next();
  }

  const config = getEnvConfig();
  const originHeader = req.headers.origin;
  if (typeof originHeader === 'string' && originHeader.length > 0) {
    if (!isOriginAllowed(originHeader, config.frontendUrl)) {
      return next(new ForbiddenError('Invalid request origin', 'CSRF_ORIGIN_INVALID'));
    }
  }

  if (CSRF_EXEMPT_PATHS.has(req.originalUrl.split('?')[0] ?? '')) {
    return next();
  }

  const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
  const headerTokenRaw = req.headers[CSRF_HEADER_NAME];
  const headerToken = Array.isArray(headerTokenRaw) ? headerTokenRaw[0] : headerTokenRaw;

  if (
    typeof cookieToken !== 'string' ||
    typeof headerToken !== 'string' ||
    cookieToken.length === 0 ||
    cookieToken.length !== headerToken.length
  ) {
    return next(new ForbiddenError('Invalid or missing CSRF token', 'CSRF_INVALID'));
  }

  const cookieBuf = Buffer.from(cookieToken, 'utf8');
  const headerBuf = Buffer.from(headerToken, 'utf8');

  if (!crypto.timingSafeEqual(cookieBuf, headerBuf)) {
    return next(new ForbiddenError('Invalid or missing CSRF token', 'CSRF_INVALID'));
  }

  next();
}
