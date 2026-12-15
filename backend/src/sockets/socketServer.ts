import type { Server as HttpServer } from 'node:http';
import { parse as parseCookies } from 'cookie';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { getEnvConfig } from '../config/env.js';
import { SESSION_COOKIE_NAME, verifySessionToken } from '../services/sessionService.js';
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
}

const FORBIDDEN_ROOM_EVENTS = new Set([
  'join',
  'join:room',
  'joinRoom',
  'subscribe',
  'room:join',
  'leave',
]);

let ioInstance: SocketIOServer | null = null;

export function getUserRoom(userId: string): string {
  return `user:${userId}`;
}

export function getAdminRoom(adminId: string): string {
  return `admin:${adminId}`;
}

export const USERS_BROADCAST_ROOM = 'users';
export const ADMINS_ROOM = 'admins';

export function initSocketServer(httpServer: HttpServer): SocketIOServer {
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
      if (!cookieHeader) {
        return next(new Error('Unauthorized: missing session cookie'));
      }

      const cookies = parseCookies(cookieHeader);
      const token = cookies[SESSION_COOKIE_NAME];
      if (!token) {
        return next(new Error('Unauthorized: missing session token'));
      }

      const verified = await verifySessionToken(token);
      if (!verified) {
        return next(new Error('Unauthorized: invalid or expired session'));
      }

      if (verified.user.mustChangePassword) {
        return next(new Error('Forbidden: password change required'));
      }

      socket.data.user = {
        id: verified.user._id.toString(),
        role: verified.user.role,
        username: verified.user.username,
        name: verified.user.name,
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
    if (user.role === 'ADMIN') {
      void socket.join(getAdminRoom(user.id));
      void socket.join(ADMINS_ROOM);
    } else {
      void socket.join(getUserRoom(user.id));
      void socket.join(USERS_BROADCAST_ROOM);
    }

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
  return io;
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export function emitIpoPublished(ipo: IpoDto): void {
  ioInstance?.to(USERS_BROADCAST_ROOM).emit('ipo:published', { ipo });
}

export function emitIpoUnpublished(payload: { ipoId: string; ipoName: string }): void {
  ioInstance?.to(USERS_BROADCAST_ROOM).emit('ipo:unpublished', payload);
}

export function emitIpoRequestCreated(request: IpoRequestDto): void {
  ioInstance?.to(ADMINS_ROOM).emit('ipo:request:created', request);
}

export function emitIpoRequestUpdated(userId: string, request: IpoRequestDto): void {
  ioInstance?.to(getUserRoom(userId)).emit('ipo:request:updated', request);
}

function omitPanFromSocketPayload(application: UserApplicationDto): UserApplicationDto {
  const safeCopy = { ...application } as UserApplicationDto & Record<string, unknown>;
  delete safeCopy.pan;
  delete safeCopy.panMasked;
  delete safeCopy.panEncrypted;
  return safeCopy;
}

export function emitApplicationCreated(userId: string, application: UserApplicationDto): void {
  ioInstance?.to(getUserRoom(userId)).emit('application:created', omitPanFromSocketPayload(application));
}

export function emitApplicationUpdated(userId: string, application: UserApplicationDto): void {
  ioInstance?.to(getUserRoom(userId)).emit('application:updated', omitPanFromSocketPayload(application));
}

export function emitApplicationDeleted(
  userId: string,
  payload: { applicationId: string; ipoId: string },
): void {
  ioInstance?.to(getUserRoom(userId)).emit('application:deleted', payload);
}

export function emitNotificationNew(userId: string, notification: NotificationDto): void {
  ioInstance?.to(getUserRoom(userId)).emit('notification:new', notification);
}

export function emitAdminNotificationNew(adminId: string, notification: NotificationDto): void {
  ioInstance?.to(getAdminRoom(adminId)).emit('notification:new', notification);
}

export function emitAllAdminsNotificationNew(notification: NotificationDto): void {
  ioInstance?.to(ADMINS_ROOM).emit('notification:new', notification);
}

export function emitAllotmentConsentUpdated(
  userId: string,
  consent: UserAllotmentConsentDto,
): void {
  const safeCopy = { ...consent } as UserAllotmentConsentDto & Record<string, unknown>;
  delete safeCopy.pan;
  delete safeCopy.panMasked;
  delete safeCopy.panEncrypted;
  ioInstance?.to(getUserRoom(userId)).emit('allotment:consent:updated', safeCopy);
}

export function emitAdminAllotmentConsentUpdated(consent: AdminAllotmentConsentDto): void {
  ioInstance?.to(ADMINS_ROOM).emit('allotment:consent:updated', consent);
}

export function emitAllotmentRunUpdated(payload: {
  ipoId: string;
  trigger: string;
  status: string;
}): void {
  ioInstance?.to(ADMINS_ROOM).emit('allotment:run:updated', payload);
}

export async function disconnectUserSockets(userId: string): Promise<void> {
  if (!ioInstance) return;
  const roomSockets = await ioInstance.in(getUserRoom(userId)).fetchSockets();
  for (const s of roomSockets) {
    s.disconnect(true);
  }
  const adminSockets = await ioInstance.in(getAdminRoom(userId)).fetchSockets();
  for (const s of adminSockets) {
    s.disconnect(true);
  }
}
