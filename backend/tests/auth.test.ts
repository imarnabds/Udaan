import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { seedInitialAdmin } from '../src/jobs/seedAdmin.js';
import { Session } from '../src/models/Session.js';
import { User } from '../src/models/User.js';
import { hashPassword } from '../src/services/passwordService.js';
import { closeTestDb, connectTestDb, loginAs, resetTestDatabase } from './helpers/testDb.js';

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
});
