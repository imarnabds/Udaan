import type { Request, RequestHandler } from 'express';
import rateLimit from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { getEnvConfig } from '../config/env.js';
import { SESSION_COOKIE_NAME } from '../services/sessionService.js';
import { type ProxyTrustConfig, resolveEffectiveClientIp } from './proxyTrust.js';

function extractVerifiedSessionUserKey(req: Request): string | null {
  const token = req.cookies?.[SESSION_COOKIE_NAME];
  if (typeof token !== 'string' || token.length === 0) {
    return null;
  }

  try {
    const config = getEnvConfig();
    const raw = jwt.verify(token, config.sessionSecret);
    if (
      typeof raw === 'object' &&
      raw !== null &&
      typeof raw.sub === 'string' &&
      typeof (raw as { jti?: unknown }).jti === 'string' &&
      (raw as { purpose?: unknown }).purpose !== 'socket'
    ) {
      return `usr:${raw.sub}`;
    }
  } catch {
    return null;
  }

  return null;
}

function extractNormalizedLoginUsername(req: Request): string {
  const body = req.body as { username?: unknown } | undefined;
  if (typeof body?.username === 'string') {
    const trimmed = body.username.trim().toLowerCase().slice(0, 64);
    if (trimmed.length > 0) {
      return trimmed;
    }
  }
  return '_anonymous_';
}

export function createLoginRateLimiter(
  maxAttempts = 10,
  proxyConfig?: ProxyTrustConfig,
): RequestHandler[] {
  const getProxyConfig = (): ProxyTrustConfig => {
    if (proxyConfig) return proxyConfig;
    const config = getEnvConfig();
    return {
      mode: config.trustProxyMode,
      trustedProxyIps: config.trustedProxyIps,
      edgeProxySecret: config.edgeProxySecret,
    };
  };

  // Account-scoped per client IP so one user's typos behind a shared Vercel Edge POP
  // never lock out unrelated users behind the same edge POP.
  const perIpAndUserLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: maxAttempts,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const clientIp = resolveEffectiveClientIp(req, getProxyConfig());
      const username = extractNormalizedLoginUsername(req);
      return `${clientIp}:user:${username}`;
    },
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many failed login attempts. Please wait 15 minutes and try again.',
      },
    },
  });

  // Aggregate per-IP ceiling guards against broad password-spraying across many usernames.
  const perIpCeilingLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: Math.max(maxAttempts * 10, 100),
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      const clientIp = resolveEffectiveClientIp(req, getProxyConfig());
      return `login-ip:${clientIp}`;
    },
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many failed login attempts. Please wait 15 minutes and try again.',
      },
    },
  });

  return [perIpAndUserLimiter, perIpCeilingLimiter];
}

export function createHealthRateLimiter(
  maxRequests = 120,
  proxyConfig?: ProxyTrustConfig,
): RequestHandler {
  const getProxyConfig = (): ProxyTrustConfig => {
    if (proxyConfig) return proxyConfig;
    const config = getEnvConfig();
    return {
      mode: config.trustProxyMode,
      trustedProxyIps: config.trustedProxyIps,
      edgeProxySecret: config.edgeProxySecret,
    };
  };

  return rateLimit({
    // Per-minute window so platform health probes (e.g. Render every ~5s) never exhaust the bucket
    // while still rate-limiting abusive floods.
    windowMs: 60 * 1000,
    max: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `health:${resolveEffectiveClientIp(req, getProxyConfig())}`,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many health check requests. Please slow down and try again shortly.',
      },
    },
  });
}

export function createApiRateLimiter(
  maxRequests = 600,
  proxyConfig?: ProxyTrustConfig,
): RequestHandler {
  const getProxyConfig = (): ProxyTrustConfig => {
    if (proxyConfig) return proxyConfig;
    const config = getEnvConfig();
    return {
      mode: config.trustProxyMode,
      trustedProxyIps: config.trustedProxyIps,
      edgeProxySecret: config.edgeProxySecret,
    };
  };
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => {
      // Isolate authenticated users behind shared edge proxies using signed session JWT identity;
      // unauthenticated or forged-cookie traffic remains strictly constrained by client IP.
      const verifiedUserKey = extractVerifiedSessionUserKey(req);
      if (verifiedUserKey) {
        return verifiedUserKey;
      }
      return `ip:${resolveEffectiveClientIp(req, getProxyConfig())}`;
    },
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please slow down and try again shortly.',
      },
    },
  });
}
