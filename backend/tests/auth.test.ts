import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { getEnvConfig } from '../src/config/env.js';
import { seedInitialAdmin } from '../src/jobs/seedAdmin.js';
import { Session } from '../src/models/Session.js';
import { User } from '../src/models/User.js';
import { hashPassword } from '../src/services/passwordService.js';
import {
  closeTestDb,
  connectTestDb,
  loginAs,
  resetTestDatabase,
  setupTestEnv,
} from './helpers/testDb.js';

describe('Authentication & Session Security', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('seeds admin with Argon2id hash (never plaintext) and forces password change on first login', async () => {
    const app = createApp();
    const seed = await seedInitialAdmin();
    expect(seed.created).toBe(true);
    expect(seed.username).toBe('arnab');

    const rawAdmin = await User.findOne({ username: 'arnab' }).select('+passwordHash').lean();
    expect(rawAdmin).toBeTruthy();
    expect(rawAdmin?.passwordHash).toMatch(/^\$argon2id\$/);
    expect(rawAdmin?.passwordHash).not.toContain('ArnabInit#2026!');
    expect(rawAdmin?.mustChangePassword).toBe(true);

    // Login as seeded admin
    const { agent, csrfToken, user } = await loginAs(app, 'arnab', 'ArnabInit#2026!');
    expect(user.role).toBe('ADMIN');
    expect(user.mustChangePassword).toBe(true);

    // Blocked from admin resources until password changed
    const blockedRes = await agent.get('/api/admin/dashboard');
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    // Change password
    const changeRes = await agent
      .post('/api/auth/change-password')
      .set('X-CSRF-Token', csrfToken)
      .send({
        currentPassword: 'ArnabInit#2026!',
        newPassword: 'ArnabStrong#2026!',
        confirmPassword: 'ArnabStrong#2026!',
      });
    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.user.mustChangePassword).toBe(false);

    // Now admin dashboard succeeds
    const okRes = await agent.get('/api/admin/dashboard');
    expect(okRes.status).toBe(200);
  });

  it('rejects invalid credentials with generic error and blocks deactivated users', async () => {
    const app = createApp();
    const passwordHash = await hashPassword('AbhayPass#123!');
    await User.create({
      name: 'Abhay',
      username: 'abhay',
      passwordHash,
      role: 'USER',
      isActive: true,
      mustChangePassword: false,
    });

    const badPassRes = await (await import('supertest')).default(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'abhay', password: 'WrongPassword1!' });
    expect(badPassRes.status).toBe(401);
    expect(badPassRes.body.error.message).toBe('Invalid username or password');

    const unknownUserRes = await (await import('supertest')).default(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'nonexistent', password: 'WrongPassword1!' });
    expect(unknownUserRes.status).toBe(401);
    expect(unknownUserRes.body.error.message).toBe('Invalid username or password');

    // Deactivate user and verify login is blocked
    await User.updateOne({ username: 'abhay' }, { $set: { isActive: false } });
    const inactiveRes = await (await import('supertest')).default(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'abhay', password: 'AbhayPass#123!' });
    expect(inactiveRes.status).toBe(403);
    expect(inactiveRes.body.error.code).toBe('ACCOUNT_DEACTIVATED');
  });

  it('rejects expired sessions and revoked logout sessions', async () => {
    const app = createApp();
    const passwordHash = await hashPassword('UserPass#123!');
    const user = await User.create({
      name: 'Ashutosh',
      username: 'ashutosh',
      passwordHash,
      role: 'USER',
      isActive: true,
      mustChangePassword: false,
    });

    const { agent, csrfToken } = await loginAs(app, 'ashutosh', 'UserPass#123!');
    await agent.get('/api/auth/me').expect(200);

    // Force session expiration in DB
    await Session.updateMany(
      { userId: user._id },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );

    const expiredRes = await agent.get('/api/auth/me');
    expect(expiredRes.status).toBe(401);

    // Log in again and test explicit logout invalidates session
    const second = await loginAs(app, 'ashutosh', 'UserPass#123!');
    await second.agent
      .post('/api/auth/logout')
      .set('X-CSRF-Token', second.csrfToken)
      .send({})
      .expect(200);

    await second.agent.get('/api/auth/me').expect(401);
    expect(csrfToken).toBeTruthy();
  });

  it('enforces CSRF protection on state-changing requests and rate-limits failed logins', async () => {
    const app = createApp({ loginRateLimitMax: 3 });
    const passwordHash = await hashPassword('AdminStrong#2026!');
    await User.create({
      name: 'Arnab',
      username: 'arnab',
      passwordHash,
      role: 'ADMIN',
      isActive: true,
      mustChangePassword: false,
    });

    const { agent } = await loginAs(app, 'arnab', 'AdminStrong#2026!');

    // Missing CSRF token should be rejected with 403
    const noCsrfRes = await agent.post('/api/admin/ipos').send({
      companyName: 'Test Co',
      ipoName: 'Test IPO',
      openDate: '2026-12-01',
      closeDate: '2026-12-03',
      status: 'OPEN',
    });
    expect(noCsrfRes.status).toBe(403);
    expect(noCsrfRes.body.error.code).toBe('CSRF_INVALID');

    // Rate limit test after 3 failed attempts
    const supertest = (await import('supertest')).default;
    for (let i = 0; i < 3; i++) {
      await supertest(app)
        .post('/api/auth/login')
        .set('Origin', 'http://localhost:5173')
        .send({ username: 'arnab', password: 'BadPassword1!' })
        .expect(401);
    }

    const rateLimitedRes = await supertest(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'arnab', password: 'BadPassword1!' });
    expect(rateLimitedRes.status).toBe(429);
  });

  it('keeps initial admin seeding idempotent across restarts, defaults production cookies to SameSite=Lax; Secure for Option B proxy, and supports COOKIE_SAME_SITE=none', async () => {
    const seedFirst = await seedInitialAdmin();
    expect(seedFirst.created).toBe(true);

    // Rotate password, then run seed again (simulating restart before removing bootstrap var)
    const adminDoc = await User.findOne({ username: 'arnab' }).select('+passwordHash');
    expect(adminDoc).toBeTruthy();
    const rotatedHash = await hashPassword('RotatedProd#2026!');
    adminDoc!.passwordHash = rotatedHash;
    adminDoc!.mustChangePassword = false;
    await adminDoc!.save();

    const seedSecond = await seedInitialAdmin();
    expect(seedSecond.created).toBe(false);
    const adminAfter = await User.findOne({ username: 'arnab' }).select('+passwordHash');
    expect(adminAfter?.passwordHash).toBe(rotatedHash);

    // 1. Default Option B production deployment behind Vercel /api/* rewrite against https://udaan-ipo.vercel.app
    process.env.NODE_ENV = 'production';
    process.env.FRONTEND_URL = 'https://udaan-ipo.vercel.app/';
    delete process.env.COOKIE_SAME_SITE;
    delete process.env.ADMIN_INITIAL_PASSWORD;
    const prodConfig = getEnvConfig(true);
    expect(prodConfig.frontendUrl).toBe('https://udaan-ipo.vercel.app');
    expect(prodConfig.adminInitialPassword).toBeUndefined();

    try {
      const app = createApp();
      const supertest = (await import('supertest')).default;

      // Disallowed origin must not receive CORS allow header and mutations must fail CSRF origin check
      const badOriginRes = await supertest(app)
        .post('/api/auth/login')
        .set('Origin', 'https://evil.example')
        .send({ username: 'arnab', password: 'RotatedProd#2026!' });
      expect(badOriginRes.status).toBe(403);
      expect(badOriginRes.body.error.code).toBe('CSRF_ORIGIN_INVALID');
      expect(badOriginRes.headers['access-control-allow-origin']).toBeUndefined();

      // Allowed exact Vercel origin receives credentialed CORS + HttpOnly Secure SameSite=Lax cookies
      const loginRes = await supertest(app)
        .post('/api/auth/login')
        .set('Origin', 'https://udaan-ipo.vercel.app')
        .send({ username: 'arnab', password: 'RotatedProd#2026!' })
        .expect(200);

      expect(loginRes.headers['access-control-allow-origin']).toBe('https://udaan-ipo.vercel.app');
      expect(loginRes.headers['access-control-allow-credentials']).toBe('true');

      const setCookies = loginRes.headers['set-cookie'] as unknown as string[];
      const sessionCookie = setCookies.find((c) => c.startsWith('ipo_session='));
      const csrfCookie = setCookies.find((c) => c.startsWith('XSRF-TOKEN='));
      expect(sessionCookie).toContain('HttpOnly');
      expect(sessionCookie).toContain('Secure');
      expect(sessionCookie).toContain('SameSite=Lax');
      expect(csrfCookie).toContain('Secure');
      expect(csrfCookie).toContain('SameSite=Lax');
      expect(csrfCookie).not.toContain('HttpOnly');

      const cookiePairs = setCookies.map((c) => c.split(';')[0]).join('; ');
      const csrfToken = loginRes.body.data.csrfToken as string;

      // Authenticated /api/auth/me succeeds and preserves matching cookie attributes
      await supertest(app)
        .get('/api/auth/me')
        .set('Origin', 'https://udaan-ipo.vercel.app')
        .set('Cookie', cookiePairs)
        .expect(200);

      // Logout clears cookies with matching SameSite=Lax; Secure attributes
      const logoutRes = await supertest(app)
        .post('/api/auth/logout')
        .set('Origin', 'https://udaan-ipo.vercel.app')
        .set('Cookie', cookiePairs)
        .set('X-CSRF-Token', csrfToken)
        .send({})
        .expect(200);

      const clearCookies = logoutRes.headers['set-cookie'] as unknown as string[];
      const clearedSession = clearCookies.find((c) => c.startsWith('ipo_session='));
      const clearedCsrf = clearCookies.find((c) => c.startsWith('XSRF-TOKEN='));
      expect(clearedSession).toContain('SameSite=Lax');
      expect(clearedSession).toContain('Secure');
      expect(clearedCsrf).toContain('SameSite=Lax');
      expect(clearedCsrf).toContain('Secure');

      // 2. Explicit cross-site override emits SameSite=None; Secure when COOKIE_SAME_SITE=none
      process.env.COOKIE_SAME_SITE = 'none';
      getEnvConfig(true);
      const crossSiteApp = createApp();
      const crossSiteLogin = await supertest(crossSiteApp)
        .post('/api/auth/login')
        .set('Origin', 'https://udaan-ipo.vercel.app')
        .send({ username: 'arnab', password: 'RotatedProd#2026!' })
        .expect(200);
      const crossSiteCookies = crossSiteLogin.headers['set-cookie'] as unknown as string[];
      expect(crossSiteCookies.find((c) => c.startsWith('ipo_session='))).toContain('SameSite=None');
      expect(crossSiteCookies.find((c) => c.startsWith('XSRF-TOKEN='))).toContain('SameSite=None');
    } finally {
      setupTestEnv();
    }
  });

  it('validates first-login password change, session-bound CSRF rotation, multi-tab stability, socket-token safety, and zero auth bypasses', async () => {
    const app = createApp();
    const supertest = (await import('supertest')).default;
    const { Application } = await import('../src/models/Application.js');
    const { Ipo } = await import('../src/models/Ipo.js');
    const { encryptSensitiveField } = await import('../src/services/encryptionService.js');

    const initHash = await hashPassword('UserInit#2026!');
    const otherHash = await hashPassword('OtherStrong#2026!');

    const [ashutosh, abhay] = await User.create([
      {
        name: 'Ashutosh',
        username: 'ashutosh',
        passwordHash: initHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: true,
      },
      {
        name: 'Abhay',
        username: 'abhay',
        passwordHash: otherHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
    ]);

    const ipo = await Ipo.create({
      companyName: 'Test Tech Ltd',
      ipoName: 'Test Tech IPO',
      ipoPrice: 300,
      openDate: new Date('2026-12-01'),
      closeDate: new Date('2026-12-03'),
      status: 'OPEN',
      publicationStatus: 'PUBLISHED',
      isActive: true,
    });

    const abhayApp = await Application.create({
      userId: abhay._id,
      ipoId: ipo._id,
      applicantName: 'Abhay Only Applicant',
      panEncrypted: encryptSensitiveField('ABCDE1234F'),
      upiEncrypted: encryptSensitiveField('abhay.app@okaxis'),
      status: 'APPLIED',
      createdBy: abhay._id,
      updatedBy: abhay._id,
    });

    // 1. New user logs in with initial password -> forced to change password
    const agent = supertest.agent(app);
    const loginRes = await agent
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'ashutosh', password: 'UserInit#2026!' })
      .expect(200);

    const token1 = loginRes.body.data.csrfToken as string;
    expect(token1).toBeTruthy();
    expect(loginRes.body.data.user.mustChangePassword).toBe(true);

    // Socket token cannot be obtained before first-login password change completes
    await agent.get('/api/auth/socket-token').expect(403);

    // 2. Concurrent /api/auth/me keeps existing session-bound CSRF token stable across tabs
    const meBeforeRes = await agent.get('/api/auth/me').expect(200);
    expect(meBeforeRes.body.data.csrfToken).toBe(token1);

    // 3. Invalid CSRF header, mismatched Referer, and CSRF recovery without session cookie cannot bypass auth
    const badCsrfRes = await agent
      .post('/api/auth/change-password')
      .set('X-CSRF-Token', 'invalid-csrf-token-value-1234')
      .send({
        currentPassword: 'UserInit#2026!',
        newPassword: 'AshutoshNew#2026!',
        confirmPassword: 'AshutoshNew#2026!',
      });
    expect(badCsrfRes.status).toBe(403);
    expect(badCsrfRes.body.error.code).toBe('CSRF_INVALID');

    const badRefererRes = await agent
      .post('/api/auth/change-password')
      .set('Referer', 'https://evil.example/phish')
      .set('X-CSRF-Token', token1)
      .send({
        currentPassword: 'UserInit#2026!',
        newPassword: 'AshutoshNew#2026!',
        confirmPassword: 'AshutoshNew#2026!',
      });
    expect(badRefererRes.status).toBe(403);
    expect(badRefererRes.body.error.code).toBe('CSRF_ORIGIN_INVALID');

    // Recovery endpoint without session cookie cannot authorize mutations
    const anonCsrfRes = await supertest(app).get('/api/auth/csrf-token?rotate=false').expect(200);
    const anonCookie = (anonCsrfRes.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
    await supertest(app)
      .post('/api/auth/change-password')
      .set('Cookie', anonCookie)
      .set('X-CSRF-Token', anonCsrfRes.body.data.csrfToken)
      .send({
        currentPassword: 'UserInit#2026!',
        newPassword: 'AshutoshNew#2026!',
        confirmPassword: 'AshutoshNew#2026!',
      })
      .expect(401);
    // 4. First-login password creation with valid CSRF succeeds, rotates CSRF token, and keeps session active
    const changeRes = await agent
      .post('/api/auth/change-password')
      .set('X-CSRF-Token', token1)
      .send({
        currentPassword: 'UserInit#2026!',
        newPassword: 'AshutoshNew#2026!',
        confirmPassword: 'AshutoshNew#2026!',
      })
      .expect(200);

    const token2 = changeRes.body.data.csrfToken as string;
    expect(changeRes.body.data.user.mustChangePassword).toBe(false);
    expect(token2).toBeTruthy();
    expect(token2).not.toBe(token1);

    await agent.get('/api/user/dashboard').expect(200);

    // Short-lived socketToken works for WS, NOT as a REST ipo_session cookie
    const sockTokenRes = await agent.get('/api/auth/socket-token').expect(200);
    const socketToken = sockTokenRes.body.data.socketToken as string;
    expect(socketToken).toBeTruthy();
    await supertest(app)
      .get('/api/user/dashboard')
      .set('Cookie', `ipo_session=${socketToken}`)
      .expect(401);

    // 5. Explicit rotation binds server Session.csrfTokenHash and rejects pre-rotation token
    const rotateRes = await agent.get('/api/auth/csrf-token?rotate=true').expect(200);
    const token3 = rotateRes.body.data.csrfToken as string;
    expect(token3).toBeTruthy();
    expect(token3).not.toBe(token2);

    // Replaying pre-rotation cookie + pre-rotation header fails server-side Session.csrfTokenHash binding check
    const rawSessionCookie = (loginRes.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('ipo_session='))!
      .split(';')[0]!;
    const stalePairRes = await supertest(app)
      .post('/api/user/requests')
      .set('Cookie', `${rawSessionCookie}; XSRF-TOKEN=${token2}`)
      .set('X-CSRF-Token', token2)
      .send({ ipoId: ipo._id.toString() });
    expect(stalePairRes.status).toBe(403);
    expect(stalePairRes.body.error.code).toBe('CSRF_INVALID');

    // Valid rotated token succeeds
    await agent
      .post('/api/user/requests')
      .set('X-CSRF-Token', token3)
      .send({ ipoId: ipo._id.toString() })
      .expect(201);

    // 6. Cross-user access denied
    await agent.get(`/api/user/applications/${abhayApp._id.toString()}`).expect(404);
    expect(ashutosh._id).not.toEqual(abhay._id);

    // 7. Logout + old password rejected + existing user logs in with updated password
    await agent.post('/api/auth/logout').set('X-CSRF-Token', token3).send({}).expect(200);
    await supertest(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'ashutosh', password: 'UserInit#2026!' })
      .expect(401);

    const reLogin = await loginAs(app, 'ashutosh', 'AshutoshNew#2026!');
    expect(reLogin.user.mustChangePassword).toBe(false);
    expect(reLogin.csrfToken).not.toBe(token3);
  });
  it('enforces Finding 4 explicit Origin, Referer, and non-browser CSRF login policy', async () => {
    const app = createApp({ loginRateLimitMax: 50 });
    const supertest = (await import('supertest')).default;
    const passwordHash = await hashPassword('PolicyUser#2026!');
    await User.create({
      name: 'Abhay',
      username: 'abhay',
      passwordHash,
      role: 'USER',
      isActive: true,
      mustChangePassword: false,
    });

    // 1. Trusted Origin -> 200
    await supertest(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'abhay', password: 'PolicyUser#2026!' })
      .expect(200);

    // 2. Untrusted, null, empty, and malformed Origin -> 403 CSRF_ORIGIN_INVALID
    for (const badOrigin of ['https://evil.example', 'null', 'not-a-valid-url', '']) {
      const res = await supertest(app)
        .post('/api/auth/login')
        .set('Origin', badOrigin)
        .send({ username: 'abhay', password: 'PolicyUser#2026!' });
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('CSRF_ORIGIN_INVALID');
    }

    // 3. Trusted Origin cannot be paired with untrusted Referer
    const mixedHeaderRes = await supertest(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('Referer', 'https://evil.example/login')
      .send({ username: 'abhay', password: 'PolicyUser#2026!' });
    expect(mixedHeaderRes.status).toBe(403);
    expect(mixedHeaderRes.body.error.code).toBe('CSRF_ORIGIN_INVALID');

    // 4. Missing Origin with trusted Referer -> 200; missing Origin with untrusted/malformed Referer -> 403
    await supertest(app)
      .post('/api/auth/login')
      .set('Referer', 'http://localhost:5173/login')
      .send({ username: 'abhay', password: 'PolicyUser#2026!' })
      .expect(200);

    for (const badReferer of ['https://evil.example/phish', 'null', 'bad-url', '']) {
      const refRes = await supertest(app)
        .post('/api/auth/login')
        .set('Referer', badReferer)
        .send({ username: 'abhay', password: 'PolicyUser#2026!' });
      expect(refRes.status).toBe(403);
      expect(refRes.body.error.code).toBe('CSRF_ORIGIN_INVALID');
    }

    // 5. Missing BOTH Origin and Referer without CSRF handshake -> 403 CSRF_ORIGIN_REQUIRED (no blanket bypass)
    const noHeadersRes = await supertest(app)
      .post('/api/auth/login')
      .send({ username: 'abhay', password: 'PolicyUser#2026!' });
    expect(noHeadersRes.status).toBe(403);
    expect(noHeadersRes.body.error.code).toBe('CSRF_ORIGIN_REQUIRED');

    // Self-minted double-submit values not signed by the server are rejected
    const forgedDoubleSubmit = await supertest(app)
      .post('/api/auth/login')
      .set('Cookie', 'XSRF-TOKEN=forgedtoken1234')
      .set('X-CSRF-Token', 'forgedtoken1234')
      .send({ username: 'abhay', password: 'PolicyUser#2026!' });
    expect(forgedDoubleSubmit.status).toBe(403);
    expect(forgedDoubleSubmit.body.error.code).toBe('CSRF_INVALID');

    // 6. Legitimate non-browser client omitting Origin+Referer using server-issued pre-login CSRF handshake -> 200
    const nonBrowserAgent = supertest.agent(app);
    const csrfRes = await nonBrowserAgent.get('/api/auth/csrf-token').expect(200);
    const preLoginToken = csrfRes.body.data.csrfToken as string;

    // Wrong CSRF header still fails
    await nonBrowserAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', 'wrong-token-value')
      .send({ username: 'abhay', password: 'PolicyUser#2026!' })
      .expect(403);

    // Non-JSON payload fails even with valid pre-login token
    await nonBrowserAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', preLoginToken)
      .type('form')
      .send('username=abhay&password=PolicyUser#2026!')
      .expect(403);

    // Valid JSON + double-submit pre-login CSRF token succeeds
    await nonBrowserAgent
      .post('/api/auth/login')
      .set('X-CSRF-Token', preLoginToken)
      .send({ username: 'abhay', password: 'PolicyUser#2026!' })
      .expect(200);

    // Untrusted Origin still fails EVEN WITH valid server-signed pre-login CSRF token
    const csrfRes2 = await supertest(app).get('/api/auth/csrf-token').expect(200);
    const cookie2 = (csrfRes2.headers['set-cookie'] as unknown as string[])[0]!.split(';')[0]!;
    await supertest(app)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .set('Cookie', cookie2)
      .set('X-CSRF-Token', csrfRes2.body.data.csrfToken)
      .send({ username: 'abhay', password: 'PolicyUser#2026!' })
      .expect(403);
  });

  it('sets Finding 3 non-caching and Vary headers on sensitive auth endpoints', async () => {
    const app = createApp();
    const supertest = (await import('supertest')).default;
    const passwordHash = await hashPassword('CacheUser#2026!');
    await User.create({
      name: 'Ashutosh',
      username: 'ashutosh',
      passwordHash,
      role: 'USER',
      isActive: true,
      mustChangePassword: false,
    });

    const assertNoStoreHeaders = (headers: Record<string, string | string[] | undefined>) => {
      expect(headers['cache-control']).toBe('private, no-store, max-age=0');
      expect(headers['pragma']).toBe('no-cache');
      const varyValues = String(headers['vary'] ?? '')
        .toLowerCase()
        .split(',')
        .map((v) => v.trim());
      expect(varyValues).toContain('cookie');
      expect(varyValues).toContain('origin');
    };

    const csrfInit = await supertest(app)
      .get('/api/auth/csrf-token')
      .set('Origin', 'http://localhost:5173')
      .expect(200);
    assertNoStoreHeaders(csrfInit.headers);

    const unauthMe = await supertest(app)
      .get('/api/auth/me')
      .set('Origin', 'http://localhost:5173')
      .expect(401);
    assertNoStoreHeaders(unauthMe.headers);

    const { agent } = await loginAs(app, 'ashutosh', 'CacheUser#2026!');
    const meRes = await agent.get('/api/auth/me').set('Origin', 'http://localhost:5173').expect(200);
    assertNoStoreHeaders(meRes.headers);

    const socketTokRes = await agent
      .get('/api/auth/socket-token')
      .set('Origin', 'http://localhost:5173')
      .expect(200);
    assertNoStoreHeaders(socketTokRes.headers);
  });

  it('enforces Finding 2 safe proxy trust, rejects forged X-Forwarded-For chains, and isolates shared edge POP clients', async () => {
    const supertest = (await import('supertest')).default;
    const passwordHash = await hashPassword('ProxyUser#2026!');
    await User.create([
      {
        name: 'Abhay',
        username: 'abhay',
        passwordHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
      {
        name: 'Ashutosh',
        username: 'ashutosh',
        passwordHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
    ]);

    // 1. Direct requests (mode: none) completely ignore forged X-Forwarded-For headers
    const directApp = createApp({
      loginRateLimitMax: 2,
      proxyTrust: { mode: 'none', trustedProxyIps: [] },
    });
    for (let i = 0; i < 2; i++) {
      await supertest(directApp)
        .post('/api/auth/login')
        .set('Origin', 'http://localhost:5173')
        .set('X-Forwarded-For', `203.0.113.${i + 1}`)
        .send({ username: 'abhay', password: 'WrongPassword1!' })
        .expect(401);
    }
    await supertest(directApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '203.0.113.99')
      .send({ username: 'abhay', password: 'WrongPassword1!' })
      .expect(429);

    // 2. Render LB mode (1 ingress hop) rejects forged earlier hops and isolates shared edge POP users
    const renderApp = createApp({
      loginRateLimitMax: 2,
      apiRateLimitMax: 50,
      proxyTrust: { mode: 'render', trustedProxyIps: [] },
    });

    // Forged chain: client claims 1.1.1.1 / 2.2.2.2 ahead of Render's rightmost peer 198.51.100.10
    await supertest(renderApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '1.1.1.1, 198.51.100.10')
      .send({ username: 'abhay', password: 'WrongPassword1!' })
      .expect(401);
    await supertest(renderApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '2.2.2.2, 198.51.100.10')
      .send({ username: 'abhay', password: 'WrongPassword1!' })
      .expect(401);
    await supertest(renderApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '3.3.3.3, 198.51.100.10')
      .send({ username: 'abhay', password: 'WrongPassword1!' })
      .expect(429);

    // Separate user (ashutosh) behind the SAME shared edge POP (198.51.100.10) is NOT locked out!
    const ashLoginBehindSharedPop = await supertest(renderApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '198.51.100.10')
      .send({ username: 'ashutosh', password: 'ProxyUser#2026!' })
      .expect(200);

    // Log abhay in from a clean IP bucket, then prove authenticated API rate limits isolate abhay vs ashutosh behind SAME shared POP
    const abhayLogin = await supertest(renderApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '198.51.100.20')
      .send({ username: 'abhay', password: 'ProxyUser#2026!' })
      .expect(200);
    const abhayCookie = (abhayLogin.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('ipo_session='))!
      .split(';')[0]!;
    const ashCookie = (ashLoginBehindSharedPop.headers['set-cookie'] as unknown as string[])
      .find((c) => c.startsWith('ipo_session='))!
      .split(';')[0]!;

    const apiIsolationApp = createApp({
      loginRateLimitMax: 20,
      apiRateLimitMax: 3,
      proxyTrust: { mode: 'render', trustedProxyIps: [] },
    });

    for (let i = 0; i < 3; i++) {
      await supertest(apiIsolationApp)
        .get('/api/user/dashboard')
        .set('X-Forwarded-For', '76.76.21.5')
        .set('Cookie', abhayCookie)
        .expect(200);
    }
    await supertest(apiIsolationApp)
      .get('/api/user/dashboard')
      .set('X-Forwarded-For', '76.76.21.5')
      .set('Cookie', abhayCookie)
      .expect(429);

    // Ashutosh behind the exact same Vercel Edge POP (76.76.21.5) still succeeds!
    await supertest(apiIsolationApp)
      .get('/api/user/dashboard')
      .set('X-Forwarded-For', '76.76.21.5')
      .set('Cookie', ashCookie)
      .expect(200);

    // Forged cookies behind the shared POP fall back to the shared IP bucket and still hit 429
    for (let i = 0; i < 3; i++) {
      await supertest(apiIsolationApp)
        .get('/api/auth/csrf-token')
        .set('X-Forwarded-For', '76.76.21.88')
        .set('Cookie', `ipo_session=forged-jwt-${i}`)
        .expect(200);
    }
    await supertest(apiIsolationApp)
      .get('/api/auth/csrf-token')
      .set('X-Forwarded-For', '76.76.21.88')
      .set('Cookie', 'ipo_session=forged-jwt-final')
      .expect(429);

    // Authenticated edge secret extracts verified client IP only when matching secret is present
    const secretEdgeApp = createApp({
      loginRateLimitMax: 2,
      apiRateLimitMax: 50,
      proxyTrust: {
        mode: 'render',
        trustedProxyIps: [],
        edgeProxySecret: 'edge-shared-secret-at-least-32-chars!!',
      },
    });
    for (let i = 0; i < 2; i++) {
      await supertest(secretEdgeApp)
        .post('/api/auth/login')
        .set('Origin', 'http://localhost:5173')
        .set('X-Forwarded-For', '76.76.21.5')
        .set('X-Vercel-Forwarded-For', '203.0.113.71')
        .set('X-Udaan-Proxy-Secret', 'edge-shared-secret-at-least-32-chars!!')
        .send({ username: 'abhay', password: 'WrongPassword1!' })
        .expect(401);
    }
    await supertest(secretEdgeApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '76.76.21.5')
      .set('X-Vercel-Forwarded-For', '203.0.113.71')
      .set('X-Udaan-Proxy-Secret', 'edge-shared-secret-at-least-32-chars!!')
      .send({ username: 'abhay', password: 'WrongPassword1!' })
      .expect(429);
    // Spoofed x-vercel-forwarded-for WITHOUT valid secret is ignored (stays on separate peer IP or fails spoofing)
    await supertest(secretEdgeApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '198.51.100.77')
      .set('X-Vercel-Forwarded-For', '203.0.113.71')
      .send({ username: 'abhay', password: 'ProxyUser#2026!' })
      .expect(200);

    // 3. Trusted CIDR chain strips only verified proxy hops (ignores forged left entries, separates real clients)
    const trustedChainApp = createApp({
      loginRateLimitMax: 2,
      proxyTrust: {
        mode: 'trusted_ips',
        trustedProxyIps: ['127.0.0.1', '76.76.21.0/24'],
      },
    });
    // Legit chain: client spoofed 9.9.9.9, real client 203.0.113.44 -> verified Vercel 76.76.21.5 -> loopback 127.0.0.1
    for (let i = 0; i < 2; i++) {
      await supertest(trustedChainApp)
        .post('/api/auth/login')
        .set('Origin', 'http://localhost:5173')
        .set('X-Forwarded-For', `9.9.9.${i}, 203.0.113.44, 76.76.21.5`)
        .send({ username: 'abhay', password: 'WrongPassword1!' })
        .expect(401);
    }
    await supertest(trustedChainApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '8.8.8.8, 203.0.113.44, 76.76.21.5')
      .send({ username: 'abhay', password: 'WrongPassword1!' })
      .expect(429);

    // Distinct real client (203.0.113.45) via same verified Vercel proxy (76.76.21.5) uses its own bucket
    await supertest(trustedChainApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '203.0.113.45, 76.76.21.5')
      .send({ username: 'abhay', password: 'ProxyUser#2026!' })
      .expect(200);
  });

  it('closes adversarial gaps across proxy CIDR validation, peer secret bypass, socketToken rate-limit spoofing, reveal cache headers, and Origin/CSRF edge cases', async () => {
    const http = await import('node:http');
    const crypto = await import('node:crypto');
    const jwt = (await import('jsonwebtoken')).default;
    const supertest = (await import('supertest')).default;
    const {
      createTrustProxyPredicate,
      validateTrustedProxyEntries,
    } = await import('../src/middleware/proxyTrust.js');
    const { Application } = await import('../src/models/Application.js');
    const { Ipo } = await import('../src/models/Ipo.js');
    const { encryptSensitiveField } = await import('../src/services/encryptionService.js');

    // 1. Proxy CIDR validation rejects malformed/suffix strings while permitting overlapping CIDRs
    expect(() => validateTrustedProxyEntries(['10.0.0.0/24abc'])).toThrow();
    expect(() => validateTrustedProxyEntries(['10.0.0.0/33'])).toThrow();
    expect(() => validateTrustedProxyEntries(['2001:db8::/129'])).toThrow();
    expect(() => validateTrustedProxyEntries(['not-an-ip'])).toThrow();
    expect(() =>
      validateTrustedProxyEntries(['10.0.0.0/8', '10.1.0.0/16', '10.1.0.5', '10.0.0.0/8']),
    ).not.toThrow();

    // Render mode rejects arbitrary public IPs at hop 0 (no blind fixed-position trust)
    const renderPredicate = createTrustProxyPredicate({ mode: 'render', trustedProxyIps: [] });
    expect(renderPredicate('203.0.113.55', 0)).toBe(false);
    expect(renderPredicate('10.10.1.5', 0)).toBe(true);
    expect(renderPredicate('10.10.1.5', 1)).toBe(false);

    // Direct mode ignores X-Udaan-Proxy-Secret / X-Real-IP / X-Vercel-Forwarded-For when peer is untrusted
    const peerCheckApp = createApp({
      loginRateLimitMax: 2,
      apiRateLimitMax: 50,
      proxyTrust: {
        mode: 'none',
        trustedProxyIps: [],
        edgeProxySecret: 'edge-shared-secret-at-least-32-chars!!',
      },
    });
    const adminHash = await hashPassword('AdminStrong#2026!');
    const userHash = await hashPassword('AbhayEdge#2026!');
    const [adminDoc, abhayDoc] = await User.create([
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
    ]);

    for (let i = 0; i < 2; i++) {
      await supertest(peerCheckApp)
        .post('/api/auth/login')
        .set('Origin', 'http://localhost:5173')
        .set('X-Forwarded-For', `198.51.100.${i + 1}`)
        .set('X-Real-IP', `203.0.113.${i + 1}`)
        .set('X-Vercel-Forwarded-For', `203.0.113.${i + 10}`)
        .set('X-Udaan-Proxy-Secret', 'edge-shared-secret-at-least-32-chars!!')
        .send({ username: 'abhay', password: 'WrongPassword1!' })
        .expect(401);
    }
    await supertest(peerCheckApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .set('X-Forwarded-For', '198.51.100.99')
      .set('X-Real-IP', '203.0.113.99')
      .set('X-Vercel-Forwarded-For', '203.0.113.99')
      .set('X-Udaan-Proxy-Secret', 'edge-shared-secret-at-least-32-chars!!')
      .send({ username: 'abhay', password: 'WrongPassword1!' })
      .expect(429);

    // 2. socketToken & expired JWT inside ipo_session cookie cannot evade IP API rate-limit bucket
    const tokenMintApp = createApp({ loginRateLimitMax: 20, apiRateLimitMax: 50 });
    const { agent: abhayAgent } = await loginAs(tokenMintApp, 'abhay', 'AbhayEdge#2026!');
    const socketTok = (await abhayAgent.get('/api/auth/socket-token').expect(200)).body.data
      .socketToken as string;
    const expiredJwt = jwt.sign(
      { sub: abhayDoc!._id.toString(), jti: 'expired-jti', role: 'USER', exp: Math.floor(Date.now() / 1000) - 60 },
      getEnvConfig().sessionSecret,
    );

    const tokenImpersonateApp = createApp({
      apiRateLimitMax: 2,
      proxyTrust: { mode: 'render', trustedProxyIps: [] },
    });
    await supertest(tokenImpersonateApp)
      .get('/api/auth/csrf-token')
      .set('X-Forwarded-For', '76.76.21.55')
      .set('Cookie', `ipo_session=${socketTok}`)
      .expect(200);
    await supertest(tokenImpersonateApp)
      .get('/api/auth/csrf-token')
      .set('X-Forwarded-For', '76.76.21.55')
      .set('Cookie', `ipo_session=${expiredJwt}`)
      .expect(200);
    await supertest(tokenImpersonateApp)
      .get('/api/auth/csrf-token')
      .set('X-Forwarded-For', '76.76.21.55')
      .set('Cookie', `ipo_session=${socketTok}`)
      .expect(429);

    // 3. Cache-Control: private, no-store, max-age=0 + Pragma + Vary preserved across login, logout, change-password, and sensitive reveals
    const assertStrictNoStore = (headers: Record<string, string | string[] | undefined>) => {
      expect(headers['cache-control']).toBe('private, no-store, max-age=0');
      expect(headers['pragma']).toBe('no-cache');
      const vary = String(headers['vary'] ?? '')
        .toLowerCase()
        .split(',')
        .map((v) => v.trim());
      expect(vary).toContain('cookie');
      expect(vary).toContain('origin');
    };

    const ipo = await Ipo.create({
      companyName: 'Header Audit Co',
      ipoName: 'Header Audit IPO',
      ipoPrice: 120,
      openDate: new Date('2026-12-01'),
      closeDate: new Date('2026-12-03'),
      status: 'OPEN',
      publicationStatus: 'PUBLISHED',
      isActive: true,
    });
    const appDoc = await Application.create({
      userId: abhayDoc!._id,
      ipoId: ipo._id,
      applicantName: 'Header Applicant',
      panEncrypted: encryptSensitiveField('HEADR1234A'),
      upiEncrypted: encryptSensitiveField('header@okaxis'),
      status: 'APPLIED',
      createdBy: adminDoc!._id,
      updatedBy: adminDoc!._id,
    });

    const headerApp = createApp({ loginRateLimitMax: 50, apiRateLimitMax: 50 });
    const badLoginHeaders = await supertest(headerApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'abhay', password: 'WrongPassword1!' })
      .expect(401);
    assertStrictNoStore(badLoginHeaders.headers);

    const adminHdrLogin = await loginAs(headerApp, 'arnab', 'AdminStrong#2026!');
    const adminRevealHdr = await adminHdrLogin.agent
      .get(`/api/admin/applications/${appDoc._id.toString()}/sensitive`)
      .set('Origin', 'http://localhost:5173')
      .expect(200);
    assertStrictNoStore(adminRevealHdr.headers);

    const userHdrAgent = supertest.agent(headerApp);
    const userLoginHdr = await userHdrAgent
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'abhay', password: 'AbhayEdge#2026!' })
      .expect(200);
    assertStrictNoStore(userLoginHdr.headers);
    const hdrCsrf = userLoginHdr.body.data.csrfToken as string;

    const userRevealHdr = await userHdrAgent
      .get(`/api/user/applications/${appDoc._id.toString()}/sensitive`)
      .set('Origin', 'http://localhost:5173')
      .expect(200);
    assertStrictNoStore(userRevealHdr.headers);

    const pwChangeHdr = await userHdrAgent
      .post('/api/auth/change-password')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', hdrCsrf)
      .send({
        currentPassword: 'AbhayEdge#2026!',
        newPassword: 'AbhayEdgeNew#2026!',
        confirmPassword: 'AbhayEdgeNew#2026!',
      })
      .expect(200);
    assertStrictNoStore(pwChangeHdr.headers);

    const logoutHdr = await userHdrAgent
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('X-CSRF-Token', pwChangeHdr.body.data.csrfToken as string)
      .send({})
      .expect(200);
    assertStrictNoStore(logoutHdr.headers);

    // 4. Adversarial Origin/CSRF cases: trailing slash, duplicated Origin header array, expired pre-login token, logged-out token replay, failed login session check, wrong methods
    const sessionsBefore = await Session.countDocuments({});
    await supertest(headerApp)
      .post('/api/auth/login/')
      .send({ username: 'abhay', password: 'AbhayEdgeNew#2026!' })
      .expect(403);
    expect(await Session.countDocuments({})).toBe(sessionsBefore);

    await supertest(headerApp)
      .post('/api/auth/login/')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'abhay', password: 'AbhayEdgeNew#2026!' })
      .expect(200);

    // Duplicated Origin headers (sent via raw HTTP client so Node sends an Origin array)
    const srv = http.createServer(headerApp);
    await new Promise<void>((resolve) => srv.listen(0, '127.0.0.1', () => resolve()));
    try {
      const port = (srv.address() as { port: number }).port;
      const dupStatus = await new Promise<number>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port,
            path: '/api/auth/login',
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: ['http://localhost:5173', 'https://evil.example'] as unknown as string,
            },
          },
          (res) => {
            res.resume();
            resolve(res.statusCode ?? 0);
          },
        );
        req.on('error', reject);
        req.write(JSON.stringify({ username: 'abhay', password: 'AbhayEdgeNew#2026!' }));
        req.end();
      });
      expect(dupStatus).toBe(403);
    } finally {
      await new Promise<void>((resolve) => srv.close(() => resolve()));
    }

    // Expired server-signed pre-login CSRF token (> 2 hours old) is rejected
    const expiredNonce = crypto.randomBytes(16).toString('hex');
    const expiredTs = (Date.now() - 3 * 60 * 60 * 1000).toString(36);
    const expiredSig = crypto
      .createHmac('sha256', getEnvConfig().sessionSecret)
      .update(`prelogin:${expiredNonce}.${expiredTs}`)
      .digest('hex');
    const expiredPreToken = `${expiredNonce}.${expiredTs}.${expiredSig}`;
    await supertest(headerApp)
      .post('/api/auth/login')
      .set('Cookie', `XSRF-TOKEN=${expiredPreToken}`)
      .set('X-CSRF-Token', expiredPreToken)
      .send({ username: 'abhay', password: 'AbhayEdgeNew#2026!' })
      .expect(403);

    // Logged-out session cookie + CSRF token cannot be replayed for non-browser login
    const tempLogin = await supertest(headerApp)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'abhay', password: 'AbhayEdgeNew#2026!' })
      .expect(200);
    const tempCookies = tempLogin.headers['set-cookie'] as unknown as string[];
    const tempSessionCookie = tempCookies.find((c) => c.startsWith('ipo_session='))!.split(';')[0]!;
    const tempCsrf = tempLogin.body.data.csrfToken as string;
    await supertest(headerApp)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', `${tempSessionCookie}; XSRF-TOKEN=${tempCsrf}`)
      .set('X-CSRF-Token', tempCsrf)
      .send({})
      .expect(200);
    await supertest(headerApp)
      .post('/api/auth/login')
      .set('Cookie', `${tempSessionCookie}; XSRF-TOKEN=${tempCsrf}`)
      .set('X-CSRF-Token', tempCsrf)
      .send({ username: 'abhay', password: 'AbhayEdgeNew#2026!' })
      .expect(403);

    // State-changing operations via GET or wrong methods are rejected without mutating state
    await supertest(headerApp).get('/api/auth/login').expect(404);
    await supertest(headerApp).put('/api/auth/login').set('Origin', 'http://localhost:5173').expect(403);
    await supertest(headerApp).get('/api/auth/logout').expect(404);
    await supertest(headerApp).get('/api/auth/change-password').expect(404);
  });

  it('exempts GET /api/health from global API rate limits, enforces no-store headers, and omits internal DB metadata across 200 and 503 states', async () => {
    const supertest = (await import('supertest')).default;
    const { disconnectDatabase } = await import('../src/config/database.js');

    const healthApp = createApp({
      apiRateLimitMax: 2,
      proxyTrust: { mode: 'render', trustedProxyIps: [] },
    });

    // Exhaust the global API rate limit on ordinary API endpoints from a single IP
    for (let i = 0; i < 2; i++) {
      await supertest(healthApp)
        .get('/api/auth/csrf-token')
        .set('X-Forwarded-For', '198.51.100.88')
        .expect(200);
    }
    const apiBlocked = await supertest(healthApp)
      .get('/api/auth/csrf-token')
      .set('X-Forwarded-For', '198.51.100.88')
      .expect(429);
    expect(apiBlocked.body.error.code).toBe('RATE_LIMITED');

    await supertest(healthApp)
      .get('/api/user/dashboard')
      .set('X-Forwarded-For', '198.51.100.88')
      .expect(429);

    // Health probes from the exact same exhausted IP continue returning 200 with strict no-store headers and minimal metadata
    for (let i = 0; i < 5; i++) {
      const okHealth = await supertest(healthApp)
        .get('/api/health')
        .set('X-Forwarded-For', '198.51.100.88')
        .expect(200);

      expect(okHealth.headers['cache-control']).toBe('private, no-store, max-age=0');
      expect(okHealth.headers['pragma']).toBe('no-cache');
      expect(okHealth.body.success).toBe(true);
      expect(okHealth.body.data.status).toBe('ok');
      expect(okHealth.body.data.service).toBe('udaan-api');
      expect(okHealth.body.data.database).toEqual({ connected: true });
      expect(okHealth.body.data.database).not.toHaveProperty('dbName');
      expect(okHealth.body.data.database).not.toHaveProperty('readyState');
      expect(JSON.stringify(okHealth.body)).not.toContain('dbName');
      expect(JSON.stringify(okHealth.body)).not.toContain('readyState');
    }

    // Disconnecting MongoDB switches readiness cleanly to 503 degraded without exposing dbName/readyState or caching
    await disconnectDatabase();
    try {
      const degradedHealth = await supertest(healthApp)
        .get('/api/health')
        .set('X-Forwarded-For', '198.51.100.88')
        .expect(503);

      expect(degradedHealth.headers['cache-control']).toBe('private, no-store, max-age=0');
      expect(degradedHealth.headers['pragma']).toBe('no-cache');
      expect(degradedHealth.body.success).toBe(false);
      expect(degradedHealth.body.data.status).toBe('degraded');
      expect(degradedHealth.body.data.service).toBe('udaan-api');
      expect(degradedHealth.body.data.database).toEqual({ connected: false });
      expect(degradedHealth.body.data.database).not.toHaveProperty('dbName');
      expect(degradedHealth.body.data.database).not.toHaveProperty('readyState');
      expect(JSON.stringify(degradedHealth.body)).not.toContain('dbName');
      expect(JSON.stringify(degradedHealth.body)).not.toContain('readyState');
    } finally {
      await connectTestDb();
    }

    // Readiness recovers back to 200 after MongoDB reconnects
    const recoveredHealth = await supertest(healthApp)
      .get('/api/health')
      .set('X-Forwarded-For', '198.51.100.88')
      .expect(200);
    expect(recoveredHealth.body.data.database).toEqual({ connected: true });
  });
});
