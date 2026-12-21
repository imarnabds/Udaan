import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { getDatabaseStatus } from './config/database.js';
import { getEnvConfig, isCrossSiteProduction } from './config/env.js';
import { noStoreAuthHeaders } from './middleware/cacheHeaders.js';
import { verifyCsrf } from './middleware/csrfMiddleware.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import {
  createTrustProxyPredicate,
  type ProxyTrustConfig,
} from './middleware/proxyTrust.js';
import { createApiRateLimiter, createHealthRateLimiter } from './middleware/rateLimiters.js';
import { createAdminRouter } from './routes/adminRoutes.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createUserRouter } from './routes/userRoutes.js';

export interface CreateAppOptions {
  loginRateLimitMax?: number;
  apiRateLimitMax?: number;
  healthRateLimitMax?: number;
  proxyTrust?: ProxyTrustConfig;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const config = getEnvConfig();
  const crossSite = isCrossSiteProduction(config);
  const proxyConfig: ProxyTrustConfig = options.proxyTrust ?? {
    mode: config.trustProxyMode,
    trustedProxyIps: config.trustedProxyIps,
    edgeProxySecret: config.edgeProxySecret,
  };
  const app = express();

  app.set('trust proxy', createTrustProxyPredicate(proxyConfig));

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: crossSite ? 'cross-origin' : 'same-site' },
    }),
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        // Non-browser requests (e.g., platform /api/health probes) omit Origin;
        // credentialed browser requests must strictly match the configured frontend origin.
        if (!origin) {
          return callback(null, false);
        }
        return callback(null, origin === config.frontendUrl);
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-CSRF-Token'],
    }),
  );

  app.get(
    '/api/health',
    createHealthRateLimiter(options.healthRateLimitMax ?? 120),
    (_req, res) => {
      const dbStatus = getDatabaseStatus();
      const statusCode = dbStatus.connected ? 200 : 503;

      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      res.status(statusCode).json({
        success: dbStatus.connected,
        data: {
          status: dbStatus.connected ? 'ok' : 'degraded',
          service: 'udaan-api',
          database: {
            connected: dbStatus.connected,
          },
          timestamp: new Date().toISOString(),
        },
      });
    },
  );

  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());
  app.use(['/api/auth', '/api/admin', '/api/user'], noStoreAuthHeaders);
  app.use(createApiRateLimiter(options.apiRateLimitMax ?? 600, proxyConfig));

  app.use(verifyCsrf);

  app.use('/api/auth', createAuthRouter(options.loginRateLimitMax ?? 10, proxyConfig));
  app.use('/api/admin', createAdminRouter());
  app.use('/api/user', createUserRouter());

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
