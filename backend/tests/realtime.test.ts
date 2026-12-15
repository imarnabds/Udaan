import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as ioClient, type Socket as ClientSocket } from 'socket.io-client';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { IpoRequest } from '../src/models/IpoRequest.js';
import { User } from '../src/models/User.js';
import { hashPassword } from '../src/services/passwordService.js';
import { initSocketServer } from '../src/sockets/socketServer.js';
import { closeTestDb, connectTestDb, loginAs, resetTestDatabase } from './helpers/testDb.js';

function connectAuthenticatedSocket(port: number, cookieHeader: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const client = ioClient(`http://127.0.0.1:${port}`, {
      extraHeaders: {
        Cookie: cookieHeader,
      },
      transports: ['websocket'],
      reconnection: false,
    });

    const timeout = setTimeout(() => {
      client.disconnect();
      reject(new Error('Socket connection timed out'));
    }, 5000);

    client.on('connect', () => {
      clearTimeout(timeout);
      resolve(client);
    });
    client.on('connect_error', (err) => {
      clearTimeout(timeout);
      client.disconnect();
      reject(err);
    });
  });
}

function connectSocketWithToken(port: number, token: string): Promise<ClientSocket> {
  return new Promise((resolve, reject) => {
    const client = ioClient(`http://127.0.0.1:${port}`, {
      auth: { token },
      transports: ['websocket'],
      reconnection: false,
    });

    const timeout = setTimeout(() => {
      client.disconnect();
      reject(new Error('Socket token connection timed out'));
    }, 5000);

    client.on('connect', () => {
      clearTimeout(timeout);
      resolve(client);
    });
    client.on('connect_error', (err) => {
      clearTimeout(timeout);
      client.disconnect();
      reject(err);
    });
  });
}

describe('Real-Time Socket.IO Synchronisation & Room Isolation', () => {
  let httpServer: http.Server;
  let ioServer: ReturnType<typeof initSocketServer>;
  let port: number;
  let app: ReturnType<typeof createApp>;

  beforeAll(async () => {
    await connectTestDb();
    app = createApp();
    httpServer = http.createServer(app);
    ioServer = initSocketServer(httpServer);

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => {
        port = (httpServer.address() as AddressInfo).port;
        resolve();
      });
    });
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    if (ioServer) {
      await new Promise<void>((resolve) => {
        ioServer.close(() => resolve());
      });
    } else if (httpServer) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    }
    await closeTestDb();
  });

  it('rejects unauthenticated sockets and forged room join requests', async () => {
    await expect(connectAuthenticatedSocket(port, '')).rejects.toThrow();

    const userHash = await hashPassword('UserStrong#2026!');
    const [abhay, ashutosh] = await User.create([
      {
        name: 'Abhay',
        username: 'abhay',
        passwordHash: userHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
      {
        name: 'Ashutosh',
        username: 'ashutosh',
        passwordHash: userHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
    ]);

    const abhayLogin = await loginAs(app, 'abhay', 'UserStrong#2026!');
    const abhaySocket = await connectAuthenticatedSocket(port, abhayLogin.cookieHeader);

    try {
      const errorPromise = new Promise<{ code: string }>((resolve) => {
        abhaySocket.once('socket:error', resolve);
      });

      const ackPromise = new Promise<{ ok: boolean; error: string }>((resolve) => {
        abhaySocket.emit(
          'join',
          { room: `user:${ashutosh!._id.toString()}` },
          (res: { ok: boolean; error: string }) => resolve(res),
        );
      });

      const [errPayload, ackPayload] = await Promise.all([errorPromise, ackPromise]);
      expect(errPayload.code).toBe('FORBIDDEN_ROOM_ACTION');
      expect(ackPayload.ok).toBe(false);
      expect(ackPayload.error).toBe('FORBIDDEN_ROOM_ACTION');
      expect(abhay!._id).toBeTruthy();
    } finally {
      abhaySocket.disconnect();
    }
  });

  it('synchronises IPO publication, requests, approvals, X/Y/Z entries, offline recovery and strict user isolation', async () => {
    const adminHash = await hashPassword('AdminStrong#2026!');
    const userHash = await hashPassword('UserStrong#2026!');

    const [, abhay, ashutosh, raushan] = await User.create([
      {
        name: 'Arnab',
        username: 'arnab',
        passwordHash: adminHash,
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
      {
        name: 'Abhay',
        username: 'abhay',
        passwordHash: userHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
      {
        name: 'Ashutosh',
        username: 'ashutosh',
        passwordHash: userHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
      {
        name: 'Raushan',
        username: 'raushan',
        passwordHash: userHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
    ]);

    const baseUrl = `http://127.0.0.1:${port}`;
    const adminAgent = request.agent(baseUrl);
    const adminLoginRes = await adminAgent
      .post('/api/auth/login')
      .send({ username: 'arnab', password: 'AdminStrong#2026!' })
      .expect(200);
    const adminCsrf = adminLoginRes.body.data.csrfToken as string;
    const adminCookie = (adminLoginRes.headers['set-cookie'] as string[])
      .map((c) => c.split(';')[0])
      .join('; ');

    const abhayLogin = await loginAs(app, 'abhay', 'UserStrong#2026!');
    const ashutoshLogin = await loginAs(app, 'ashutosh', 'UserStrong#2026!');
    const raushanLogin = await loginAs(app, 'raushan', 'UserStrong#2026!');

    const adminSocket = await connectAuthenticatedSocket(port, adminCookie);
    const abhaySocket = await connectAuthenticatedSocket(port, abhayLogin.cookieHeader);
    const ashutoshSocket = await connectAuthenticatedSocket(port, ashutoshLogin.cookieHeader);
    const raushanSocket = await connectAuthenticatedSocket(port, raushanLogin.cookieHeader);

    let reconnectedSocket: ClientSocket | null = null;

    try {
      // 1. Admin creates and publishes Atomberg IPO -> users receive ipo:published
      const ipoCreateRes = await adminAgent
        .post('/api/admin/ipos')
        .set('X-CSRF-Token', adminCsrf)
        .send({
          companyName: 'Atomberg Technologies Pvt Ltd',
          ipoName: 'Atomberg IPO',
          ipoPrice: 525,
          openDate: '2026-12-01',
          closeDate: '2026-12-04',
          status: 'OPEN',
          publicationStatus: 'DRAFT',
          isActive: true,
        })
        .expect(201);
      const ipoId = ipoCreateRes.body.data.ipo.id as string;

      const publishedPromise = new Promise<{
        ipo: { id: string; ipoName: string; ipoPrice: number | null };
      }>((resolve) => {
        ashutoshSocket.once('ipo:published', resolve);
      });

      await adminAgent
        .patch(`/api/admin/ipos/${ipoId}/publish`)
        .set('X-CSRF-Token', adminCsrf)
        .send({ publicationStatus: 'PUBLISHED' })
        .expect(200);

      const pubEvt = await publishedPromise;
      expect(pubEvt.ipo.ipoName).toBe('Atomberg IPO');
      expect(pubEvt.ipo.ipoPrice).toBe(525);

      // 2. Ashutosh submits IPO request -> Arnab's socket receives ipo:request:created (users do NOT)
      const adminReqCreatedPromise = new Promise<{ id: string; userId: string }>((resolve) => {
        adminSocket.once('ipo:request:created', resolve);
      });
      const userReqLeaks: string[] = [];
      const onLeakReq = () => userReqLeaks.push('leaked');
      abhaySocket.on('ipo:request:created', onLeakReq);
      raushanSocket.on('ipo:request:created', onLeakReq);

      const ashutoshReqRes = await ashutoshLogin.agent
        .post('/api/user/requests')
        .set('X-CSRF-Token', ashutoshLogin.csrfToken)
        .send({ ipoId })
        .expect(201);
      const requestId = ashutoshReqRes.body.data.request.id as string;

      const adminReqEvt = await adminReqCreatedPromise;
      expect(adminReqEvt.userId).toBe(ashutosh!._id.toString());
      await new Promise((r) => setTimeout(r, 80));
      abhaySocket.off('ipo:request:created', onLeakReq);
      raushanSocket.off('ipo:request:created', onLeakReq);
      expect(userReqLeaks).toEqual([]);

      // 3. Arnab approves Ashutosh's request -> Ashutosh receives ipo:request:updated (Abhay & Raushan do NOT)
      const reqApprovedPromise = new Promise<{ status: string }>((resolve) => {
        ashutoshSocket.once('ipo:request:updated', resolve);
      });

      const leakedEvents: string[] = [];
      for (const evt of [
        'ipo:request:updated',
        'application:created',
        'application:updated',
        'application:deleted',
      ]) {
        abhaySocket.on(evt, () => leakedEvents.push(`abhay:${evt}`));
        raushanSocket.on(evt, () => leakedEvents.push(`raushan:${evt}`));
      }

      await adminAgent
        .patch(`/api/admin/requests/${requestId}/approve`)
        .set('X-CSRF-Token', adminCsrf)
        .send({})
        .expect(200);

      const approvedEvt = await reqApprovedPromise;
      expect(approvedEvt.status).toBe('APPROVED');

      // 4. Arnab creates Applicant X and Y for Ashutosh
      const createdPromise = new Promise<Record<string, unknown>>((resolve) => {
        ashutoshSocket.once('application:created', resolve);
      });

      const app1Res = await adminAgent
        .post('/api/admin/applications')
        .set('X-CSRF-Token', adminCsrf)
        .send({
          userId: ashutosh!._id.toString(),
          ipoId,
          applicantName: 'X',
          pan: 'ABCDE1234F',
          upiId: 'x@okaxis',
          status: 'APPLIED',
        })
        .expect(201);
      const app1Id = app1Res.body.data.application.id as string;

      const createdPayload = await createdPromise;
      expect(createdPayload.applicantName).toBe('X');
      expect(createdPayload.upiMasked).toBe('x***@okaxis');
      expect(createdPayload).not.toHaveProperty('pan');
      expect(createdPayload).not.toHaveProperty('panMasked');
      expect(createdPayload).not.toHaveProperty('panEncrypted');
      expect(JSON.stringify(createdPayload)).not.toContain('ABCDE1234F');
      expect(JSON.stringify(createdPayload)).not.toContain('ABCDE****F');

      const app2Res = await adminAgent
        .post('/api/admin/applications')
        .set('X-CSRF-Token', adminCsrf)
        .send({
          userId: ashutosh!._id.toString(),
          ipoId,
          applicantName: 'Y',
          pan: 'FGHIJ5678K',
          upiId: 'y@okhdfcbank',
          status: 'APPLIED',
        })
        .expect(201);
      const app2Id = app2Res.body.data.application.id as string;

      // Concurrent status updates on X & Y
      const updateEvents: Array<Record<string, unknown>> = [];
      ashutoshSocket.on('application:updated', (d) => updateEvents.push(d));

      await Promise.all([
        adminAgent
          .patch(`/api/admin/applications/${app1Id}`)
          .set('X-CSRF-Token', adminCsrf)
          .send({ status: 'ALLOTTED' })
          .expect(200),
        adminAgent
          .patch(`/api/admin/applications/${app2Id}`)
          .set('X-CSRF-Token', adminCsrf)
          .send({ status: 'NOT_ALLOTTED' })
          .expect(200),
      ]);

      await new Promise((r) => setTimeout(r, 150));
      expect(updateEvents).toHaveLength(2);
      for (const evt of updateEvents) {
        expect(evt).not.toHaveProperty('pan');
        expect(evt).not.toHaveProperty('panMasked');
        expect(evt).not.toHaveProperty('panEncrypted');
      }

      // Offline update reliability
      ashutoshSocket.disconnect();

      await adminAgent
        .patch(`/api/admin/applications/${app1Id}`)
        .set('X-CSRF-Token', adminCsrf)
        .send({ status: 'NOT_ALLOTTED' })
        .expect(200);

      reconnectedSocket = await connectAuthenticatedSocket(port, ashutoshLogin.cookieHeader);
      const appsAfterReconnect = await ashutoshLogin.agent.get('/api/user/applications').expect(200);
      const app1Updated = (
        appsAfterReconnect.body.data.items as Array<{ id: string; status: string }>
      ).find((a) => a.id === app1Id);
      expect(app1Updated?.status).toBe('NOT_ALLOTTED');

      const unreadRes = await ashutoshLogin.agent
        .get('/api/user/notifications?unreadOnly=true')
        .expect(200);
      expect(unreadRes.body.data.unreadCount).toBeGreaterThanOrEqual(5);

      // Soft-delete emits application:deleted
      const deletedPromise = new Promise<{ applicationId: string; ipoId: string }>((resolve) => {
        reconnectedSocket!.once('application:deleted', resolve);
      });

      await adminAgent
        .delete(`/api/admin/applications/${app2Id}`)
        .set('X-CSRF-Token', adminCsrf)
        .expect(200);

      const deletedPayload = await deletedPromise;
      expect(deletedPayload.applicationId).toBe(app2Id);

      // Zero leaks to Abhay or Raushan during Ashutosh's flow
      await new Promise((r) => setTimeout(r, 100));
      expect(leakedEvents).toEqual([]);

      // Also verify Abhay & Raushan receive ONLY their own updates
      await IpoRequest.create([
        { userId: abhay!._id, ipoId, status: 'APPROVED' },
        { userId: raushan!._id, ipoId, status: 'APPROVED' },
      ]);

      const abhayOnlyPromise = new Promise<Record<string, unknown>>((resolve) => {
        abhaySocket.once('application:created', resolve);
      });
      await adminAgent
        .post('/api/admin/applications')
        .set('X-CSRF-Token', adminCsrf)
        .send({
          userId: abhay!._id.toString(),
          ipoId,
          applicantName: 'Abhay Only',
          pan: 'ABHAY0001Z',
          upiId: 'abhay@okicici',
          status: 'APPLIED',
        })
        .expect(201);

      const abhayEvt = await abhayOnlyPromise;
      expect(abhayEvt.applicantName).toBe('Abhay Only');

      // Test unpublish event
      const unpublishedPromise = new Promise<{ ipoId: string }>((resolve) => {
        reconnectedSocket!.once('ipo:unpublished', resolve);
      });
      await adminAgent
        .patch(`/api/admin/ipos/${ipoId}/publish`)
        .set('X-CSRF-Token', adminCsrf)
        .send({ publicationStatus: 'DRAFT' })
        .expect(200);
      const unpubEvt = await unpublishedPromise;
      expect(unpubEvt.ipoId).toBe(ipoId);
    } finally {
      adminSocket.disconnect();
      abhaySocket.disconnect();
      ashutoshSocket.disconnect();
      raushanSocket.disconnect();
      reconnectedSocket?.disconnect();
    }
  });

  it('authenticates Socket.IO via short-lived session-bound socketToken without cross-origin cookies and rejects after logout', async () => {
    const userHash = await hashPassword('UserStrong#2026!');
    const { Ipo } = await import('../src/models/Ipo.js');

    const [adminUser, ashutosh] = await User.create([
      {
        name: 'Arnab',
        username: 'arnab',
        passwordHash: userHash,
        role: 'ADMIN',
        isActive: true,
        mustChangePassword: false,
      },
      {
        name: 'Ashutosh',
        username: 'ashutosh',
        passwordHash: userHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
    ]);

    const ipo = await Ipo.create({
      companyName: 'Proxy Co',
      ipoName: 'Proxy Co IPO',
      openDate: new Date('2026-12-01'),
      closeDate: new Date('2026-12-03'),
      status: 'OPEN',
      publicationStatus: 'PUBLISHED',
      isActive: true,
    });
    await IpoRequest.create({
      userId: ashutosh._id,
      ipoId: ipo._id,
      status: 'APPROVED',
      reviewedBy: adminUser._id,
    });

    const adminLogin = await loginAs(app, 'arnab', 'UserStrong#2026!');
    const userLogin = await loginAs(app, 'ashutosh', 'UserStrong#2026!');

    const sockTokenRes = await userLogin.agent.get('/api/auth/socket-token').expect(200);
    const socketToken = sockTokenRes.body.data.socketToken as string;

    const tokenSocket = await connectSocketWithToken(port, socketToken);
    try {
      const appCreatedPromise = new Promise<Record<string, unknown>>((resolve) => {
        tokenSocket.once('application:created', resolve);
      });

      await adminLogin.agent
        .post('/api/admin/applications')
        .set('X-CSRF-Token', adminLogin.csrfToken)
        .send({
          userId: ashutosh._id.toString(),
          ipoId: ipo._id.toString(),
          applicantName: 'Token Socket User',
          pan: 'TOKNS1234Z',
          upiId: 'token@okaxis',
          status: 'APPLIED',
        })
        .expect(201);

      const createdPayload = await appCreatedPromise;
      expect(createdPayload.applicantName).toBe('Token Socket User');
    } finally {
      tokenSocket.disconnect();
    }

    // Revoking session via logout immediately invalidates socketToken handshake
    await userLogin.agent
      .post('/api/auth/logout')
      .set('X-CSRF-Token', userLogin.csrfToken)
      .send({})
      .expect(200);

    await expect(connectSocketWithToken(port, socketToken)).rejects.toThrow();
  });
});
