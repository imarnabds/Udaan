import rateLimit from 'express-rate-limit';

export function createLoginRateLimiter(maxAttempts = 10) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: maxAttempts,
    skipSuccessfulRequests: true,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many failed login attempts. Please wait 15 minutes and try again.',
      },
    },
  });
}

export function createHealthRateLimiter(maxRequests = 120) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many health check requests. Please slow down and try again shortly.',
      },
    },
  });
}

export function createApiRateLimiter(maxRequests = 600) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: maxRequests,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'RATE_LIMITED',
        message: 'Too many requests. Please slow down and try again shortly.',
      },
    },
  });
}
