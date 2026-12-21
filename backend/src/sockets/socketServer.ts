import type { Server as HttpServer } from 'node:http';
import { parse as parseCookies } from 'cookie';
import mongoose from 'mongoose';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { getEnvConfig } from '../config/env.js';
import { Session } from '../models/Session.js';
import { User } from '../models/User.js';
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  verifySocketAuthToken,
} from '../services/sessionService.js';
import type {
  AdminAllotmentConsentDto,
  IpoDto,
  IpoRequestDto,
  NotificationDto,
  UserAllotmentConsentDto,
  UserApplicationDto,
} from '../utils/dto.js';

export interface SocketUserData {
  id: string;
  role: 'ADMIN' | 'USER';
  username: string;
  name: string;
  sessionId: string;
  sessionExpiresAt: number;
}

export interface InitSocketServerOptions {
  /**
   * Periodic MongoDB session revalidation cadence (ms). Ensures sockets connected on
   * another instance or past session expiry are evicted even without in-memory notifications.
   */
  revalidationIntervalMs?: number;
}

const FORBIDDEN_ROOM_EVENTS = new Set([
  'join',
  'join:room',
  'joinRoom',
  'subscribe',
  'room:join',
  'leave',
]);

const MAX_SET_TIMEOUT_MS = 2_147_483_647;
const DEFAULT_REVALIDATION_INTERVAL_MS = 5_000;

let ioInstance: SocketIOServer | null = null;
let revalidationTimer: NodeJS.Timeout | null = null;

type FetchedSocket = Awaited<ReturnType<SocketIOServer['fetchSockets']>>[number];

export function getUserRoom(userId: string): string {
  return `user:${userId}`;
}

export function getAdminRoom(adminId: string): string {
  return `admin:${adminId}`;
}

export function getSessionRoom(sessionId: string): string {
  return `session:${sessionId}`;
}

export const USERS_BROADCAST_ROOM = 'users';
export const ADMINS_ROOM = 'admins';

function evictSocket(
  socket: Pick<Socket, 'emit' | 'disconnect'>,
  reason: 'SESSION_REVOKED' | 'SESSION_EXPIRED' | 'USER_REVOKED',
): void {
  try {
    socket.emit('session:revoked', { reason });
  } catch {
    // Socket may already be closing
  }
  socket.disconnect(true);
}

function scheduleSocketExpiryTimer(socket: Socket, expiresAtMs: number): () => void {
  let timer: NodeJS.Timeout | null = null;

  const arm = () => {
    const remaining = expiresAtMs - Date.now();
    if (remaining <= 0) {
      evictSocket(socket, 'SESSION_EXPIRED');
      return;
    }
    const delay = Math.min(remaining, MAX_SET_TIMEOUT_MS);
    timer = setTimeout(() => {
      if (Date.now() >= expiresAtMs) {
        evictSocket(socket, 'SESSION_EXPIRED');
      } else {
        arm();
      }
    }, delay);
    timer.unref();
  };

  arm();

  return () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };
}

/**
 * Validates all currently connected sockets against authoritative MongoDB Session & User state.
 * Evicts sockets whose sessions were revoked (locally or by another instance), expired,
 * or whose accounts were deactivated / flagged for password change.
 */
export async function revalidateConnectedSockets(
  targetSockets?: Array<Socket | FetchedSocket>,
): Promise<{ checked: number; evictedIds: Set<string>; verified: boolean }> {
  const evictedIds = new Set<string>();
  if (!ioInstance) {
    return { checked: 0, evictedIds, verified: true };
  }

  const sockets = targetSockets ?? (await ioInstance.fetchSockets());
  if (sockets.length === 0) {
    return { checked: 0, evictedIds, verified: true };
  }

  const now = Date.now();
  const candidateSockets: Array<{
    socket: Socket | FetchedSocket;
    userData: SocketUserData;
  }> = [];
  const sessionObjectIds: mongoose.Types.ObjectId[] = [];
  const userObjectIds: mongoose.Types.ObjectId[] = [];
  const seenSessions = new Set<string>();
  const seenUsers = new Set<string>();

  for (const s of sockets) {
    const userData = s.data?.user as SocketUserData | undefined;
    if (
      !userData?.id ||
      !userData.sessionId ||
      !mongoose.isValidObjectId(userData.sessionId) ||
      !mongoose.isValidObjectId(userData.id) ||
      userData.sessionExpiresAt <= now
    ) {
      evictedIds.add(s.id);
      evictSocket(s as unknown as Socket, 'SESSION_EXPIRED');
      continue;
    }

    candidateSockets.push({ socket: s, userData });
    if (!seenSessions.has(userData.sessionId)) {
      seenSessions.add(userData.sessionId);
      sessionObjectIds.push(new mongoose.Types.ObjectId(userData.sessionId));
    }
    if (!seenUsers.has(userData.id)) {
      seenUsers.add(userData.id);
      userObjectIds.push(new mongoose.Types.ObjectId(userData.id));
    }
  }

  if (candidateSockets.length === 0) {
    return { checked: sockets.length, evictedIds, verified: true };
  }

  // Fail closed when database connectivity or verification fails so revoked sockets
  // never continue receiving private real-time events during DB interruptions.
  if (mongoose.connection.readyState !== 1) {
    return { checked: sockets.length, evictedIds, verified: false };
  }

  try {
    const [activeSessions, eligibleUsers] = await Promise.all([
      Session.find({
        _id: { $in: sessionObjectIds },
        expiresAt: { $gt: new Date(now) },
      })
        .select('_id userId')
        .lean(),
      User.find({
        _id: { $in: userObjectIds },
        isActive: true,
        mustChangePassword: false,
      })
        .select('_id role')
        .lean(),
    ]);

    const activeSessionMap = new Map(
      activeSessions.map((sess) => [sess._id.toString(), sess.userId.toString()]),
    );
    const eligibleUserRoleMap = new Map(eligibleUsers.map((u) => [u._id.toString(), u.role]));

    for (const { socket: s, userData } of candidateSockets) {
      const sessionOwner = activeSessionMap.get(userData.sessionId);
      const userRole = eligibleUserRoleMap.get(userData.id);
      const isSessionValid = sessionOwner === userData.id;
      const isUserEligible = userRole === userData.role;

      if (!isSessionValid || !isUserEligible) {
        evictedIds.add(s.id);
        evictSocket(s as unknown as Socket, isUserEligible ? 'SESSION_REVOKED' : 'USER_REVOKED');
      }
    }

    return { checked: sockets.length, evictedIds, verified: true };
  } catch {
    return { checked: sockets.length, evictedIds, verified: false };
  }
}

export function stopSocketRevalidation(): void {
  if (revalidationTimer) {
    clearInterval(revalidationTimer);
    revalidationTimer = null;
  }
}

export function initSocketServer(
  httpServer: HttpServer,
  options: InitSocketServerOptions = {},
): SocketIOServer {
  stopSocketRevalidation();

  const config = getEnvConfig();

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: config.frontendUrl,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers.cookie;
      const cookies = cookieHeader ? parseCookies(cookieHeader) : {};
      const cookieToken = cookies[SESSION_COOKIE_NAME];
      const authToken =
        typeof socket.handshake.auth?.token === 'string'
          ? socket.handshake.auth.token.trim()
          : '';

      const verified = cookieToken
        ? await verifySessionToken(cookieToken)
        : authToken
          ? await verifySocketAuthToken(authToken)
          : null;

      if (!verified) {
        return next(new Error('Unauthorized: invalid or missing session'));
      }

      if (verified.user.mustChangePassword) {
        return next(new Error('Forbidden: password change required'));
      }

      socket.data.user = {
        id: verified.user._id.toString(),
        role: verified.user.role,
        username: verified.user.username,
        name: verified.user.name,
        sessionId: verified.session._id.toString(),
        sessionExpiresAt: verified.session.expiresAt.getTime(),
      } satisfies SocketUserData;

      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as SocketUserData | undefined;
    if (!user) {
      socket.disconnect(true);
      return;
    }

    // Derive room membership strictly from the authenticated server session
    void socket.join(getSessionRoom(user.sessionId));
    if (user.role === 'ADMIN') {
      void socket.join(getAdminRoom(user.id));
      void socket.join(ADMINS_ROOM);
    } else {
      void socket.join(getUserRoom(user.id));
      void socket.join(USERS_BROADCAST_ROOM);
    }

    const cancelExpiryTimer = scheduleSocketExpiryTimer(socket, user.sessionExpiresAt);
    socket.on('disconnect', () => {
      cancelExpiryTimer();
    });

    // Explicitly reject any client-initiated room join/subscribe attempts
    socket.onAny((eventName: string, ...args: unknown[]) => {
      if (FORBIDDEN_ROOM_EVENTS.has(eventName)) {
        const lastArg = args[args.length - 1];
        if (typeof lastArg === 'function') {
          (lastArg as (res: { ok: boolean; error: string }) => void)({
            ok: false,
            error: 'FORBIDDEN_ROOM_ACTION',
          });
        }
        socket.emit('socket:error', {
          code: 'FORBIDDEN_ROOM_ACTION',
          message: 'Room membership cannot be modified by the client.',
        });
      }
    });
  });

  ioInstance = io;

  const intervalMs = options.revalidationIntervalMs ?? DEFAULT_REVALIDATION_INTERVAL_MS;
  if (intervalMs > 0) {
    revalidationTimer = setInterval(() => {
      void revalidateConnectedSockets().catch(() => {
        // Ignore transient cleanup sweep errors
      });
    }, intervalMs);
    revalidationTimer.unref();
  }

  httpServer.once('close', () => {
    stopSocketRevalidation();
    if (ioInstance === io) {
      ioInstance = null;
    }
  });

  const originalClose = io.close.bind(io);
  io.close = ((cb?: (err?: Error) => void) => {
    stopSocketRevalidation();
    if (ioInstance === io) {
      ioInstance = null;
    }
    return originalClose(cb);
  }) as typeof io.close;

  return io;
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

async function emitToVerifiedRoom(room: string, event: string, payload: unknown): Promise<void> {
  if (!ioInstance) return;
  const roomSockets = await ioInstance.in(room).fetchSockets();
  if (roomSockets.length === 0) return;

  const { evictedIds, verified } = await revalidateConnectedSockets(roomSockets);
  if (!verified) {
    // Fail closed: do not send sensitive payloads when DB state cannot be verified
    return;
  }
  for (const socket of roomSockets) {
    if (!evictedIds.has(socket.id) && (!('connected' in socket) || socket.connected)) {
      socket.emit(event, payload);
    }
  }
}

export function emitIpoPublished(ipo: IpoDto): Promise<void> {
  return emitToVerifiedRoom(USERS_BROADCAST_ROOM, 'ipo:published', { ipo });
}

export function emitIpoUnpublished(payload: { ipoId: string; ipoName: string }): Promise<void> {
  return emitToVerifiedRoom(USERS_BROADCAST_ROOM, 'ipo:unpublished', payload);
}

export function emitIpoRequestCreated(request: IpoRequestDto): Promise<void> {
  return emitToVerifiedRoom(ADMINS_ROOM, 'ipo:request:created', request);
}

export function emitIpoRequestUpdated(userId: string, request: IpoRequestDto): Promise<void> {
  return emitToVerifiedRoom(getUserRoom(userId), 'ipo:request:updated', request);
}

function omitPanFromSocketPayload(application: UserApplicationDto): UserApplicationDto {
  const safeCopy = { ...application } as UserApplicationDto & Record<string, unknown>;
  delete safeCopy.pan;
  delete safeCopy.panMasked;
  delete safeCopy.panEncrypted;
  return safeCopy;
}

export function emitApplicationCreated(
  userId: string,
  application: UserApplicationDto,
): Promise<void> {
  return emitToVerifiedRoom(
    getUserRoom(userId),
    'application:created',
    omitPanFromSocketPayload(application),
  );
}

export function emitApplicationUpdated(
  userId: string,
  application: UserApplicationDto,
): Promise<void> {
  return emitToVerifiedRoom(
    getUserRoom(userId),
    'application:updated',
    omitPanFromSocketPayload(application),
  );
}

export function emitApplicationDeleted(
  userId: string,
  payload: { applicationId: string; ipoId: string },
): Promise<void> {
  return emitToVerifiedRoom(getUserRoom(userId), 'application:deleted', payload);
}

export function emitNotificationNew(userId: string, notification: NotificationDto): Promise<void> {
  return emitToVerifiedRoom(getUserRoom(userId), 'notification:new', notification);
}

export function emitAdminNotificationNew(
  adminId: string,
  notification: NotificationDto,
): Promise<void> {
  return emitToVerifiedRoom(getAdminRoom(adminId), 'notification:new', notification);
}

export async function disconnectSessionSockets(sessionIds: string | string[]): Promise<void> {
  if (!ioInstance) return;
  const ids = Array.isArray(sessionIds) ? sessionIds : [sessionIds];
  const uniqueIds = [...new Set(ids.filter((id) => Boolean(id)))];
  if (uniqueIds.length === 0) return;

  for (const sessionId of uniqueIds) {
    const sockets = await ioInstance.in(getSessionRoom(sessionId)).fetchSockets();
    for (const s of sockets) {
      evictSocket(s as unknown as Socket, 'SESSION_REVOKED');
    }
  }
}

export function emitAllAdminsNotificationNew(notification: NotificationDto): Promise<void> {
  return emitToVerifiedRoom(ADMINS_ROOM, 'notification:new', notification);
}

export function emitAllotmentConsentUpdated(
  userId: string,
  consent: UserAllotmentConsentDto,
): Promise<void> {
  const safeCopy = { ...consent } as UserAllotmentConsentDto & Record<string, unknown>;
  delete safeCopy.pan;
  delete safeCopy.panMasked;
  delete safeCopy.panEncrypted;
  return emitToVerifiedRoom(getUserRoom(userId), 'allotment:consent:updated', safeCopy);
}

export function emitAdminAllotmentConsentUpdated(consent: AdminAllotmentConsentDto): Promise<void> {
  return emitToVerifiedRoom(ADMINS_ROOM, 'allotment:consent:updated', consent);
}

export function emitAllotmentRunUpdated(payload: {
  ipoId: string;
  trigger: string;
  status: string;
}): Promise<void> {
  return emitToVerifiedRoom(ADMINS_ROOM, 'allotment:run:updated', payload);
}

export async function disconnectUserSockets(userId: string): Promise<void> {
  if (!ioInstance) return;
  const roomSockets = await ioInstance.in(getUserRoom(userId)).fetchSockets();
  for (const s of roomSockets) {
    evictSocket(s as unknown as Socket, 'USER_REVOKED');
  }
  const adminSockets = await ioInstance.in(getAdminRoom(userId)).fetchSockets();
  for (const s of adminSockets) {
    evictSocket(s as unknown as Socket, 'USER_REVOKED');
  }
}
