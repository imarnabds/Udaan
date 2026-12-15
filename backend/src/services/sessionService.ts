import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import type mongoose from 'mongoose';
import { getEnvConfig, isCrossSiteProduction } from '../config/env.js';
import { Session, type ISession } from '../models/Session.js';
import { User, type IUser, type UserRole } from '../models/User.js';

export const SESSION_COOKIE_NAME = 'ipo_session';

interface JwtSessionPayload {
  sub: string;
  jti: string;
  role: UserRole;
}

interface JwtSocketPayload {
  sub: string;
  sid: string;
  purpose: 'socket';
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hashCsrfToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

const PRE_LOGIN_CSRF_TTL_MS = 2 * 60 * 60 * 1000;

export function generatePreLoginCsrfToken(): string {
  const config = getEnvConfig();
  const nonce = crypto.randomBytes(16).toString('hex');
  const issuedAtMs = Date.now().toString(36);
  const sig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`prelogin:${nonce}.${issuedAtMs}`)
    .digest('hex');
  return `${nonce}.${issuedAtMs}.${sig}`;
}

export function verifyPreLoginCsrfToken(token: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return false;
  }
  const [nonce, issuedAtStr, incomingSig] = parts;
  if (!nonce || !issuedAtStr || !incomingSig || !/^[0-9a-f]{32}$/.test(nonce)) {
    return false;
  }
  const issuedAtMs = Number.parseInt(issuedAtStr, 36);
  if (!Number.isFinite(issuedAtMs)) {
    return false;
  }
  const ageMs = Date.now() - issuedAtMs;
  if (ageMs < -60_000 || ageMs > PRE_LOGIN_CSRF_TTL_MS) {
    return false;
  }
  const config = getEnvConfig();
  const expectedSig = crypto
    .createHmac('sha256', config.sessionSecret)
    .update(`prelogin:${nonce}.${issuedAtStr}`)
    .digest('hex');
  return safeHexTokenEquals(incomingSig, expectedSig);
}

export function safeHexTokenEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) {
    return false;
  }
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function createSession(params: {
  user: IUser;
  userAgent?: string;
  ipAddress?: string;
}): Promise<{ token: string; csrfToken: string; expiresAt: Date; session: ISession }> {
  const config = getEnvConfig();
  const jti = crypto.randomBytes(24).toString('hex');
  const csrfToken = generateCsrfToken();
  const csrfTokenHash = hashCsrfToken(csrfToken);
  const ttlMs = config.sessionTtlHours * 60 * 60 * 1000;
  const expiresAt = new Date(Date.now() + ttlMs);

  const token = jwt.sign(
    {
      sub: params.user._id.toString(),
      jti,
      role: params.user.role,
    } satisfies JwtSessionPayload,
    config.sessionSecret,
    {
      expiresIn: Math.floor(ttlMs / 1000),
    },
  );

  const tokenHash = hashSessionToken(token);
  const session = await Session.create({
    userId: params.user._id,
    tokenHash,
    csrfTokenHash,
    expiresAt,
    userAgent: (params.userAgent ?? '').slice(0, 300),
    ipAddress: (params.ipAddress ?? '').slice(0, 100),
  });

  return { token, csrfToken, expiresAt, session };
}

export async function updateSessionCsrfToken(
  sessionId: mongoose.Types.ObjectId | string,
  csrfToken: string,
): Promise<void> {
  await Session.updateOne(
    { _id: sessionId },
    { $set: { csrfTokenHash: hashCsrfToken(csrfToken) } },
  );
}

export function createSocketAuthToken(params: {
  userId: string;
  sessionId: string;
  ttlSeconds?: number;
}): string {
  const config = getEnvConfig();
  return jwt.sign(
    {
      sub: params.userId,
      sid: params.sessionId,
      purpose: 'socket',
    } satisfies JwtSocketPayload,
    config.sessionSecret,
    {
      expiresIn: params.ttlSeconds ?? 120,
    },
  );
}

export async function verifySocketAuthToken(
  token: string,
): Promise<{ user: IUser; session: ISession } | null> {
  if (!token) {
    return null;
  }

  const config = getEnvConfig();
  let decoded: JwtSocketPayload;
  try {
    const raw = jwt.verify(token, config.sessionSecret);
    if (
      typeof raw !== 'object' ||
      raw === null ||
      typeof raw.sub !== 'string' ||
      typeof raw.sid !== 'string' ||
      (raw as { purpose?: unknown }).purpose !== 'socket'
    ) {
      return null;
    }
    decoded = raw as JwtSocketPayload;
  } catch {
    return null;
  }

  const session = await Session.findOne({
    _id: decoded.sid,
    userId: decoded.sub,
    expiresAt: { $gt: new Date() },
  });
  if (!session) {
    return null;
  }

  const user = await User.findById(session.userId);
  if (!user || !user.isActive || user.mustChangePassword) {
    return null;
  }

  return { user, session };
}

export async function verifySessionToken(
  token: string,
): Promise<{ user: IUser; session: ISession } | null> {
  if (!token) {
    return null;
  }

  const config = getEnvConfig();

  let decoded: JwtSessionPayload;
  try {
    const raw = jwt.verify(token, config.sessionSecret);
    if (
      typeof raw !== 'object' ||
      raw === null ||
      typeof raw.sub !== 'string' ||
      typeof raw.jti !== 'string'
    ) {
      return null;
    }
    decoded = raw as JwtSessionPayload;
  } catch {
    return null;
  }

  const tokenHash = hashSessionToken(token);
  const session = await Session.findOne({
    tokenHash,
    userId: decoded.sub,
    expiresAt: { $gt: new Date() },
  });

  if (!session) {
    return null;
  }

  const user = await User.findById(session.userId);
  if (!user || !user.isActive) {
    return null;
  }

  return { user, session };
}

export async function revokeSessionByToken(token: string): Promise<string | null> {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);
  const deleted = await Session.findOneAndDelete({ tokenHash }).select('_id').lean();
  return deleted?._id ? deleted._id.toString() : null;
}

export async function revokeSessionById(
  sessionId: mongoose.Types.ObjectId | string,
): Promise<boolean> {
  if (!sessionId) return false;
  const deleted = await Session.findByIdAndDelete(sessionId).select('_id').lean();
  return Boolean(deleted);
}

export async function revokeUserSessions(
  userId: mongoose.Types.ObjectId | string,
  exceptSessionId?: mongoose.Types.ObjectId | string,
): Promise<string[]> {
  const filter = exceptSessionId
    ? { userId, _id: { $ne: exceptSessionId } }
    : { userId };
  const sessions = await Session.find(filter).select('_id').lean();
  if (sessions.length === 0) {
    return [];
  }
  const sessionIds = sessions.map((s) => s._id.toString());
  await Session.deleteMany({ _id: { $in: sessions.map((s) => s._id) } });
  return sessionIds;
}

export function getClearSessionCookieOptions(): {
  httpOnly: boolean;
  sameSite: 'lax' | 'none';
  secure: boolean;
  path: string;
} {
  const config = getEnvConfig();
  const crossSite = isCrossSiteProduction(config);
  const isProd = config.nodeEnv === 'production';
  return {
    httpOnly: true,
    sameSite: crossSite ? 'none' : 'lax',
    secure: isProd,
    path: '/',
  };
}

export function getSessionCookieOptions(expiresAt?: Date): {
  httpOnly: boolean;
  sameSite: 'lax' | 'none';
  secure: boolean;
  path: string;
  expires?: Date;
} {
  return {
    ...getClearSessionCookieOptions(),
    ...(expiresAt ? { expires: expiresAt } : {}),
  };
}
