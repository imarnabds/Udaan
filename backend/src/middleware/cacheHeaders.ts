import type { NextFunction, Request, Response } from 'express';

/**
 * Prevents browsers, proxies, and CDNs (including Vercel Edge rewrites) from caching
 * sensitive authentication, CSRF, session, or investor financial API responses.
 */
export function noStoreAuthHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.vary('Cookie');
  res.vary('Origin');
  next();
}
