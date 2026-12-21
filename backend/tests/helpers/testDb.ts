import crypto from 'node:crypto';
import type { Express } from 'express';
import mongoose from 'mongoose';
import request from 'supertest';
import { connectDatabase, disconnectDatabase } from '../../src/config/database.js';
import { getEnvConfig } from '../../src/config/env.js';
import { AllotmentCheckRun } from '../../src/models/AllotmentCheckRun.js';
import { AllotmentConsent } from '../../src/models/AllotmentConsent.js';
import { AllotmentImportBatch } from '../../src/models/AllotmentImportBatch.js';
import { AllotmentVerificationRecord } from '../../src/models/AllotmentVerificationRecord.js';
import { Application } from '../../src/models/Application.js';
import { AuditLog } from '../../src/models/AuditLog.js';
import { Ipo } from '../../src/models/Ipo.js';
import { IpoRequest } from '../../src/models/IpoRequest.js';
import { Notification } from '../../src/models/Notification.js';
import { Session } from '../../src/models/Session.js';
import { User } from '../../src/models/User.js';

export function setupTestEnv(): void {
  process.env.NODE_ENV = 'test';
  process.env.PORT = '5001';
  process.env.FRONTEND_URL = 'http://localhost:5173';
  process.env.MONGODB_URI = 'mongodb://127.0.0.1:27017/ipo_management_test';
  process.env.SESSION_SECRET =
    process.env.SESSION_SECRET ?? crypto.randomBytes(32).toString('hex');
  process.env.DATA_ENCRYPTION_KEY =
    process.env.DATA_ENCRYPTION_KEY ?? crypto.randomBytes(32).toString('hex');
  process.env.ADMIN_USERNAME = 'arnab';
  process.env.ADMIN_NAME = 'Arnab';
  process.env.ADMIN_INITIAL_PASSWORD = 'ArnabInit#2026!';
  process.env.SESSION_TTL_HOURS = '12';
  process.env.ALLOTMENT_MOCK_PROVIDER_ENABLED = 'true';
  process.env.ALLOTMENT_EXTERNAL_PROVIDERS_ENABLED = 'false';
  process.env.ALLOTMENT_SCHEDULER_ENABLED = 'false';
  delete process.env.COOKIE_SAME_SITE;
  getEnvConfig(true);
}

export async function connectTestDb(): Promise<void> {
  setupTestEnv();
  await connectDatabase('mongodb://127.0.0.1:27017/ipo_management_test');
}

export async function resetTestDatabase(): Promise<void> {
  await Promise.all([
    AllotmentCheckRun.deleteMany({}),
    AllotmentConsent.deleteMany({}),
    AllotmentImportBatch.deleteMany({}),
    AllotmentVerificationRecord.deleteMany({}),
    Application.deleteMany({}),
    AuditLog.deleteMany({}),
    Ipo.deleteMany({}),
    IpoRequest.deleteMany({}),
    Notification.deleteMany({}),
    Session.deleteMany({}),
    User.deleteMany({}),
  ]);
}

export async function closeTestDb(): Promise<void> {
  if (mongoose.connection.readyState === 1) {
    await resetTestDatabase();
  }
  await disconnectDatabase();
}

export async function loginAs(
  app: Express,
  username: string,
  password: string,
): Promise<{
  agent: ReturnType<typeof request.agent>;
  csrfToken: string;
  cookieHeader: string;
  user: Record<string, unknown>;
}> {
  const agent = request.agent(app);
  const csrfInit = await agent.get('/api/auth/csrf-token').expect(200);
  const csrfInitToken = csrfInit.body.data.csrfToken as string;
  const res = await agent
    .post('/api/auth/login')
    .set('X-CSRF-Token', csrfInitToken)
    .send({ username, password })
    .expect(200);

  const setCookie = res.headers['set-cookie'];
  const cookieHeader = Array.isArray(setCookie)
    ? setCookie.map((c: string) => c.split(';')[0]).join('; ')
    : '';

  return {
    agent,
    csrfToken: res.body.data.csrfToken as string,
    cookieHeader,
    user: res.body.data.user as Record<string, unknown>,
  };
}
