import type { NextFunction, Request, Response } from 'express';
import { getEnvConfig, isCrossSiteProduction } from '../config/env.js';
import {
  generateCsrfToken,
  hashCsrfToken,
  safeHexTokenEquals,
  SESSION_COOKIE_NAME,
  verifyPreLoginCsrfToken,
  verifySessionToken,
} from '../services/sessionService.js';
import { ForbiddenError } from '../utils/errors.js';

export const CSRF_COOKIE_NAME = 'XSRF-TOKEN';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const LOGIN_CSRF_EXEMPT_IF_TRUSTED_ORIGIN = new Set(['/api/auth/login']);

export function getCsrfCookieOptions() {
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

export function issueCsrfToken(res: Response, explicitToken?: string): string {
  const token = explicitToken ?? generateCsrfToken();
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

export async function verifyCsrf(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      return next();
    }

    const config = getEnvConfig();
    const originHeader = req.headers.origin;
    const refererHeader = req.headers.referer;
    const hasOrigin = originHeader !== undefined;
    const hasReferer = refererHeader !== undefined;

    if (hasOrigin) {
      if (
        typeof originHeader !== 'string' ||
        originHeader.length === 0 ||
        !isOriginAllowed(originHeader, config.frontendUrl)
      ) {
        return next(new ForbiddenError('Invalid request origin', 'CSRF_ORIGIN_INVALID'));
      }
    }

    if (hasReferer) {
      if (
        typeof refererHeader !== 'string' ||
        refererHeader.length === 0 ||
        !isOriginAllowed(refererHeader, config.frontendUrl)
      ) {
        return next(new ForbiddenError('Invalid request origin', 'CSRF_ORIGIN_INVALID'));
      }
    }

    const rawPath = (req.originalUrl.split('?')[0] ?? '').replace(/\/+$/, '') || '/';
    const requestPath = rawPath.toLowerCase();
    if (
      req.method.toUpperCase() === 'POST' &&
      LOGIN_CSRF_EXEMPT_IF_TRUSTED_ORIGIN.has(requestPath)
    ) {
      // Browsers authenticating from the trusted first-party frontend send a validated Origin/Referer.
      if (hasOrigin || hasReferer) {
        return next();
      }

      // Non-browser login requests omitting both Origin and Referer must complete an explicit
      // JSON + server-signed double-submit CSRF handshake (no blanket omission bypass).
      if (!req.is('application/json')) {
        return next(
          new ForbiddenError(
            'Origin or Referer header required for non-JSON authentication requests',
            'CSRF_ORIGIN_REQUIRED',
          ),
        );
      }

      const preLoginCookie = req.cookies?.[CSRF_COOKIE_NAME];
      const preLoginHeaderRaw = req.headers[CSRF_HEADER_NAME];
      const preLoginHeader = Array.isArray(preLoginHeaderRaw)
        ? preLoginHeaderRaw[0]
        : preLoginHeaderRaw;

      if (
        typeof preLoginCookie !== 'string' ||
        typeof preLoginHeader !== 'string' ||
        preLoginCookie.length === 0 ||
        preLoginHeader.length === 0
      ) {
        return next(
          new ForbiddenError(
            'Origin or Referer header required, or pre-initialized CSRF token for non-browser login',
            'CSRF_ORIGIN_REQUIRED',
          ),
        );
      }

      if (!safeHexTokenEquals(preLoginCookie, preLoginHeader)) {
        return next(new ForbiddenError('Invalid or missing CSRF token', 'CSRF_INVALID'));
      }

      let validLoginToken = verifyPreLoginCsrfToken(preLoginHeader);
      if (!validLoginToken) {
        const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];
        if (typeof sessionToken === 'string' && sessionToken.length > 0) {
          const verified = await verifySessionToken(sessionToken);
          if (verified?.session.csrfTokenHash) {
            validLoginToken = safeHexTokenEquals(
              hashCsrfToken(preLoginHeader),
              verified.session.csrfTokenHash,
            );
          }
        }
      }

      if (!validLoginToken) {
        return next(new ForbiddenError('Invalid or missing CSRF token', 'CSRF_INVALID'));
      }

      return next();
    }

    const cookieToken = req.cookies?.[CSRF_COOKIE_NAME];
    const headerTokenRaw = req.headers[CSRF_HEADER_NAME];
    const headerToken = Array.isArray(headerTokenRaw) ? headerTokenRaw[0] : headerTokenRaw;

    if (
      typeof cookieToken !== 'string' ||
      typeof headerToken !== 'string' ||
      cookieToken.length === 0 ||
      !safeHexTokenEquals(cookieToken, headerToken)
    ) {
      return next(new ForbiddenError('Invalid or missing CSRF token', 'CSRF_INVALID'));
    }

    // Bind CSRF check to the active server-side session token hash when present
    const sessionToken = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof sessionToken === 'string' && sessionToken.length > 0) {
      const verified = await verifySessionToken(sessionToken);
      if (verified?.session.csrfTokenHash) {
        const expectedHash = verified.session.csrfTokenHash;
        const incomingHash = hashCsrfToken(headerToken);
        if (!safeHexTokenEquals(incomingHash, expectedHash)) {
          return next(new ForbiddenError('Invalid or missing CSRF token', 'CSRF_INVALID'));
        }
      }
    }

    next();
  } catch (err) {
    next(err);
  }
}
