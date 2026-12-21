import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/database.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Session } from '../src/models/Session.js';
import { closeTestDb, connectTestDb, resetTestDatabase } from './helpers/testDb.js';

describe('Health Endpoint (/api/health)', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('responds quickly with 200 to unauthenticated GET and HEAD probes without exposing secrets or DB internals', async () => {
    const app = createApp();
    const connectSpy = vi.spyOn(mongoose, 'connect');

    const start = Date.now();
    const res = await request(app).get('/api/health');
    const elapsedMs = Date.now() - start;

    expect(res.status).toBe(200);
    expect(elapsedMs).toBeLessThan(1000);
    expect(res.headers['cache-control']).toBe('private, no-store, max-age=0');
    expect(res.headers['pragma']).toBe('no-cache');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();

    expect(res.body).toEqual({
      success: true,
      data: {
        status: 'ok',
        service: 'udaan-api',
        database: {
          connected: true,
        },
        timestamp: expect.any(String),
      },
    });
    expect(Number.isNaN(Date.parse(res.body.data.timestamp))).toBe(false);

    // Explicitly verify internal DB names, driver codes, and env secrets never leak
    const rawJson = JSON.stringify(res.body);
    expect(rawJson).not.toContain('dbName');
    expect(rawJson).not.toContain('readyState');
    expect(rawJson).not.toContain('ipo_management');
    expect(rawJson).not.toContain('udaan_development');
    expect(rawJson).not.toContain('mongodb://');
    expect(rawJson).not.toContain(process.env.SESSION_SECRET ?? '');

    // HEAD probe (commonly sent by uptime monitors) succeeds with 200
    await request(app).head('/api/health').expect(200);

    // Zero new DB connections or writes performed
    expect(connectSpy).not.toHaveBeenCalled();
    expect(await Session.countDocuments()).toBe(0);
    expect(await AuditLog.countDocuments()).toBe(0);
    connectSpy.mockRestore();
  });

  it('returns 503 degraded cleanly without leaking URI or stack trace when MongoDB is disconnected', async () => {
    const app = createApp();

    await disconnectDatabase();
    try {
      const res = await request(app).get('/api/health');
      expect(res.status).toBe(503);
      expect(res.headers['cache-control']).toBe('private, no-store, max-age=0');
    expect(res.headers['pragma']).toBe('no-cache');
      expect(res.body).toEqual({
        success: false,
        data: {
          status: 'degraded',
          service: 'udaan-api',
          database: {
            connected: false,
          },
          timestamp: expect.any(String),
        },
      });
    } finally {
      await connectDatabase('mongodb://127.0.0.1:27017/ipo_management_test');
    }
  });

  it('isolates health checks from general API rate limits, rejects state changes, and rate-limits floods', async () => {
    const cleanApp = createApp();
    const postRes = await request(cleanApp).post('/api/health').send({});
    expect(postRes.status).toBe(403);
    expect(postRes.body.error.code).toBe('CSRF_INVALID');

    const app = createApp({ apiRateLimitMax: 2, healthRateLimitMax: 4 });

    // Exhaust general API rate limit
    await request(app).get('/api/auth/me').expect(401);
    await request(app).get('/api/auth/me').expect(401);
    await request(app).get('/api/auth/me').expect(429);

    // Health endpoint remains unaffected for monitor checks on the separate bucket
    await request(app).get('/api/health').expect(200);
    await request(app).get('/api/health').expect(200);
    await request(app).get('/api/health').expect(200);
    await request(app).get('/api/health').expect(200);

    // Excessive health-check flood triggers dedicated limiter
    const floodRes = await request(app).get('/api/health');
    expect(floodRes.status).toBe(429);
    expect(floodRes.body.error.code).toBe('RATE_LIMITED');
  });
});
