import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Application } from '../src/models/Application.js';
import { Ipo } from '../src/models/Ipo.js';
import { IpoRequest } from '../src/models/IpoRequest.js';
import { User } from '../src/models/User.js';
import { encryptSensitiveField } from '../src/services/encryptionService.js';
import { hashPassword } from '../src/services/passwordService.js';
import { closeTestDb, connectTestDb, loginAs, resetTestDatabase } from './helpers/testDb.js';

describe('Role-Based Access Control & User Data Isolation', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  async function seedFixture() {
    const adminHash = await hashPassword('AdminStrong#1!');
    const userHash = await hashPassword('UserStrong#1!');

    const [admin, abhay, ashutosh, raushan] = await User.create([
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

    const [atombergIpo, bajajIpo] = await Ipo.create([
      {
        companyName: 'Atomberg Technologies Pvt Ltd',
        ipoName: 'Atomberg IPO',
        ipoPrice: 450,
        openDate: new Date('2026-12-01'),
        closeDate: new Date('2026-12-03'),
        status: 'OPEN',
        publicationStatus: 'PUBLISHED',
        isActive: true,
      },
      {
        companyName: 'Bajaj Housing Finance Ltd',
        ipoName: 'Bajaj Housing IPO',
        ipoPrice: 1200,
        openDate: new Date('2026-12-05'),
        closeDate: new Date('2026-12-08'),
        status: 'UPCOMING',
        publicationStatus: 'PUBLISHED',
        isActive: true,
      },
    ]);

    const [abhayReq, ashutoshReq, raushanReq] = await IpoRequest.create([
      { userId: abhay!._id, ipoId: atombergIpo!._id, status: 'APPROVED', reviewedBy: admin!._id },
      { userId: ashutosh!._id, ipoId: atombergIpo!._id, status: 'APPROVED', reviewedBy: admin!._id },
      { userId: raushan!._id, ipoId: bajajIpo!._id, status: 'APPROVED', reviewedBy: admin!._id },
    ]);

    const [abhayApp, ashutoshApp, raushanApp] = await Application.create([
      {
        userId: abhay!._id,
        ipoId: atombergIpo!._id,
        applicantName: 'Abhay Applicant',
        panEncrypted: encryptSensitiveField('ABHAY1234A'),
        upiEncrypted: encryptSensitiveField('abhay@okaxis'),
        status: 'APPLIED',
        isDeleted: false,
        createdBy: admin!._id,
        updatedBy: admin!._id,
      },
      {
        userId: ashutosh!._id,
        ipoId: atombergIpo!._id,
        applicantName: 'Ashutosh Applicant X',
        panEncrypted: encryptSensitiveField('ASHUT5678B'),
        upiEncrypted: encryptSensitiveField('x@okaxis'),
        status: 'ALLOTTED',
        isDeleted: false,
        createdBy: admin!._id,
        updatedBy: admin!._id,
      },
      {
        userId: raushan!._id,
        ipoId: bajajIpo!._id,
        applicantName: 'Raushan Applicant',
        panEncrypted: encryptSensitiveField('RAUSH9012C'),
        upiEncrypted: encryptSensitiveField('raushan@okicici'),
        status: 'NOT_ALLOTTED',
        isDeleted: false,
        createdBy: admin!._id,
        updatedBy: admin!._id,
      },
    ]);

    return {
      admin: admin!,
      abhay: abhay!,
      ashutosh: ashutosh!,
      raushan: raushan!,
      atombergIpo: atombergIpo!,
      bajajIpo: bajajIpo!,
      abhayReq: abhayReq!,
      ashutoshReq: ashutoshReq!,
      raushanReq: raushanReq!,
      abhayApp: abhayApp!,
      ashutoshApp: ashutoshApp!,
      raushanApp: raushanApp!,
    };
  }

  it('strictly isolates applications, requests, and sensitive reveal across Abhay, Ashutosh, and Raushan', async () => {
    const app = createApp();
    const {
      abhay,
      ashutosh,
      raushan,
      abhayApp,
      ashutoshApp,
      raushanApp,
    } = await seedFixture();

    const abhaySession = await loginAs(app, 'abhay', 'UserStrong#1!');
    const ashutoshSession = await loginAs(app, 'ashutosh', 'UserStrong#1!');
    const raushanSession = await loginAs(app, 'raushan', 'UserStrong#1!');

    // Abhay sees only Abhay's records with masked UPI, and zero PAN properties anywhere
    const abhayAppsRes = await abhaySession.agent.get('/api/user/applications').expect(200);
    expect(abhayAppsRes.body.data.items).toHaveLength(1);
    expect(abhayAppsRes.body.data.items[0].applicantName).toBe('Abhay Applicant');
    expect(abhayAppsRes.body.data.items[0].upiMasked).toBe('abh***@okaxis');
    expect(abhayAppsRes.body.data.items[0]).not.toHaveProperty('pan');
    expect(abhayAppsRes.body.data.items[0]).not.toHaveProperty('panMasked');
    expect(abhayAppsRes.body.data.items[0]).not.toHaveProperty('panEncrypted');
    expect(abhayAppsRes.body.data.items[0]).not.toHaveProperty('upiEncrypted');
    expect(JSON.stringify(abhayAppsRes.body)).not.toContain('ABHAY1234A');
    expect(JSON.stringify(abhayAppsRes.body)).not.toContain('ABHAY****A');

    // Single application lookup also omits PAN completely
    const singleUserAppRes = await abhaySession.agent
      .get(`/api/user/applications/${abhayApp._id.toString()}`)
      .expect(200);
    expect(singleUserAppRes.body.data.application).not.toHaveProperty('pan');
    expect(singleUserAppRes.body.data.application).not.toHaveProperty('panMasked');
    expect(singleUserAppRes.body.data.application).not.toHaveProperty('panEncrypted');

    // Passing another userId in query parameter does NOT bypass isolation
    const forgedQueryRes = await abhaySession.agent
      .get(`/api/user/applications?userId=${ashutosh._id.toString()}`)
      .expect(200);
    expect(forgedQueryRes.body.data.items).toHaveLength(1);
    expect(forgedQueryRes.body.data.items[0].userId).toBe(abhay._id.toString());

    // Abhay only sees Atomberg IPO (with price), NOT Bajaj Housing IPO
    const abhayIposRes = await abhaySession.agent.get('/api/user/ipos').expect(200);
    expect(abhayIposRes.body.data.ipos).toHaveLength(1);
    expect(abhayIposRes.body.data.ipos[0].ipoName).toBe('Atomberg IPO');
    expect(abhayIposRes.body.data.ipos[0].ipoPrice).toBe(450);

    // Cross-user direct URL ID access and sensitive reveal are blocked (404)
    await abhaySession.agent.get(`/api/user/applications/${ashutoshApp._id.toString()}`).expect(404);
    await abhaySession.agent
      .get(`/api/user/applications/${ashutoshApp._id.toString()}/sensitive`)
      .expect(404);
    await ashutoshSession.agent
      .get(`/api/user/applications/${raushanApp._id.toString()}`)
      .expect(404);
    await raushanSession.agent.get(`/api/user/applications/${abhayApp._id.toString()}`).expect(404);

    // Authorized user reveal returns ONLY UPI ID and NEVER exposes PAN
    const ashutoshRevealRes = await ashutoshSession.agent
      .get(`/api/user/applications/${ashutoshApp._id.toString()}/sensitive`)
      .expect(200);
    expect(ashutoshRevealRes.body.data).not.toHaveProperty('pan');
    expect(ashutoshRevealRes.body.data.upiId).toBe('x@okaxis');
    expect(JSON.stringify(ashutoshRevealRes.body)).not.toContain('ASHUT5678B');

    // User cannot access admin sensitive PAN reveal or admin application endpoints (403)
    await ashutoshSession.agent
      .get(`/api/admin/applications/${ashutoshApp._id.toString()}/sensitive`)
      .expect(403);

    // Requests list is isolated per user
    const abhayReqs = await abhaySession.agent.get('/api/user/requests').expect(200);
    expect(abhayReqs.body.data.items).toHaveLength(1);
    expect(abhayReqs.body.data.items[0].userId).toBe(abhay._id.toString());

    const raushanReqs = await raushanSession.agent.get('/api/user/requests').expect(200);
    expect(raushanReqs.body.data.items).toHaveLength(1);
    expect(raushanReqs.body.data.items[0].userId).toBe(raushan._id.toString());
  });

  it('blocks regular users from all administrative, publish, request-review, and applicant write operations', async () => {
    const app = createApp();
    const { ashutosh, ashutoshApp, ashutoshReq, atombergIpo } = await seedFixture();
    const abhaySession = await loginAs(app, 'abhay', 'UserStrong#1!');

    await abhaySession.agent.get('/api/admin/dashboard').expect(403);
    await abhaySession.agent.get('/api/admin/users').expect(403);
    await abhaySession.agent.get('/api/admin/ipos').expect(403);
    await abhaySession.agent.get('/api/admin/requests').expect(403);
    await abhaySession.agent.get('/api/admin/applications').expect(403);
    await abhaySession.agent.get('/api/admin/audit-logs').expect(403);

    await abhaySession.agent
      .patch(`/api/admin/ipos/${atombergIpo._id.toString()}/publish`)
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .send({ publicationStatus: 'DRAFT' })
      .expect(403);

    await abhaySession.agent
      .patch(`/api/admin/requests/${ashutoshReq._id.toString()}/approve`)
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .send({})
      .expect(403);

    await abhaySession.agent
      .patch(`/api/admin/requests/${ashutoshReq._id.toString()}/reject`)
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .send({ rejectionReason: 'Attempted bypass' })
      .expect(403);

    await abhaySession.agent
      .post('/api/admin/users')
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .send({
        name: 'Rogue',
        username: 'rogue',
        password: 'RoguePass#123!',
      })
      .expect(403);

    await abhaySession.agent
      .post('/api/admin/ipos')
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .send({
        companyName: 'Fake Co',
        ipoName: 'Fake IPO',
        ipoPrice: 500,
        openDate: '2026-12-01',
        closeDate: '2026-12-03',
        status: 'OPEN',
      })
      .expect(403);

    await abhaySession.agent
      .patch(`/api/admin/ipos/${atombergIpo._id.toString()}`)
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .send({ ipoPrice: 999 })
      .expect(403);

    await abhaySession.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .send({
        userId: ashutosh._id.toString(),
        ipoId: atombergIpo._id.toString(),
        applicantName: 'Injected Applicant',
        pan: 'ABCDE1234F',
        upiId: 'test@okaxis',
        status: 'ALLOTTED',
      })
      .expect(403);

    await abhaySession.agent
      .patch(`/api/admin/applications/${ashutoshApp._id.toString()}`)
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .send({ status: 'NOT_ALLOTTED' })
      .expect(403);

    await abhaySession.agent
      .delete(`/api/admin/applications/${ashutoshApp._id.toString()}`)
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .expect(403);
  });
});
