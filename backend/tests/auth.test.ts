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
      .send({ username: 'abhay', password: 'WrongPassword1!' });
    expect(badPassRes.status).toBe(401);
    expect(badPassRes.body.error.message).toBe('Invalid username or password');

    const unknownUserRes = await (await import('supertest')).default(app)
      .post('/api/auth/login')
      .send({ username: 'nonexistent', password: 'WrongPassword1!' });
    expect(unknownUserRes.status).toBe(401);
    expect(unknownUserRes.body.error.message).toBe('Invalid username or password');

    // Deactivate user and verify login is blocked
    await User.updateOne({ username: 'abhay' }, { $set: { isActive: false } });
    const inactiveRes = await (await import('supertest')).default(app)
      .post('/api/auth/login')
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
        .send({ username: 'arnab', password: 'BadPassword1!' })
        .expect(401);
    }

    const rateLimitedRes = await supertest(app)
      .post('/api/auth/login')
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
      .send({ username: 'ashutosh', password: 'UserInit#2026!' })
      .expect(401);

    const reLogin = await loginAs(app, 'ashutosh', 'AshutoshNew#2026!');
    expect(reLogin.user.mustChangePassword).toBe(false);
    expect(reLogin.csrfToken).not.toBe(token3);
  });
});
