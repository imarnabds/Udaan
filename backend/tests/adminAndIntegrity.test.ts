import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { Application } from '../src/models/Application.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Ipo } from '../src/models/Ipo.js';
import { IpoRequest } from '../src/models/IpoRequest.js';
import { User } from '../src/models/User.js';
import { decryptSensitiveField, isEncryptedPayload } from '../src/services/encryptionService.js';
import { hashPassword } from '../src/services/passwordService.js';
import { closeTestDb, connectTestDb, loginAs, resetTestDatabase } from './helpers/testDb.js';

describe('Admin Workflows, IPO Publication, Request Approval, Encryption & Integrity', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    await resetTestDatabase();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it('enforces draft vs published IPO visibility, request approval lifecycle, X/Y/Z entry, encryption, soft delete & audit sanitization', async () => {
    const app = createApp();
    const adminHash = await hashPassword('AdminStrong#2026!');
    await User.create({
      name: 'Arnab',
      username: 'arnab',
      passwordHash: adminHash,
      role: 'ADMIN',
      isActive: true,
      mustChangePassword: false,
    });

    const admin = await loginAs(app, 'arnab', 'AdminStrong#2026!');

    // 1. Create User Ashutosh
    const userRes = await admin.agent
      .post('/api/admin/users')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        name: 'Ashutosh',
        username: 'ashutosh',
        email: 'ashutosh@example.com',
        password: 'AshutoshPass#2026!',
        mustChangePassword: false,
      })
      .expect(201);
    const ashutoshId = userRes.body.data.user.id as string;

    const ashutosh = await loginAs(app, 'ashutosh', 'AshutoshPass#2026!');

    // 2. Reject invalid IPO prices (0, negative, strings)
    for (const invalidPrice of [0, -150, 'invalid', '', null]) {
      await admin.agent
        .post('/api/admin/ipos')
        .set('X-CSRF-Token', admin.csrfToken)
        .send({
          companyName: 'Bad Price Corp',
          ipoName: 'Bad Price IPO',
          ipoPrice: invalidPrice,
          openDate: '2026-12-01',
          closeDate: '2026-12-05',
          status: 'OPEN',
        })
        .expect(400);
    }

    // Create Draft IPO with numeric ipoPrice -> must NOT be visible to users yet
    const ipoRes = await admin.agent
      .post('/api/admin/ipos')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        companyName: 'Atomberg Technologies Pvt Ltd',
        ipoName: 'Atomberg IPO',
        ipoPrice: 450,
        openDate: '2026-12-01',
        closeDate: '2026-12-05',
        listingDate: '2026-12-10',
        status: 'OPEN',
        publicationStatus: 'DRAFT',
        isActive: true,
      })
      .expect(201);
    const ipoId = ipoRes.body.data.ipo.id as string;
    expect(ipoRes.body.data.ipo.publicationStatus).toBe('DRAFT');
    expect(ipoRes.body.data.ipo.ipoPrice).toBe(450);

    // Edit IPO price validation & persistence check
    await admin.agent
      .patch(`/api/admin/ipos/${ipoId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ ipoPrice: -25 })
      .expect(400);

    const updatedPriceRes = await admin.agent
      .patch(`/api/admin/ipos/${ipoId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ ipoPrice: 485.5 })
      .expect(200);
    expect(updatedPriceRes.body.data.ipo.ipoPrice).toBe(485.5);

    const rawIpoDoc = await Ipo.findById(ipoId).lean();
    expect(rawIpoDoc?.ipoPrice).toBe(485.5);

    // Draft IPO (including its price) is NOT exposed to users
    const draftAvail = await ashutosh.agent.get('/api/user/available-ipos').expect(200);
    expect(draftAvail.body.data.ipos).toHaveLength(0);
    expect(JSON.stringify(draftAvail.body)).not.toContain('485.5');

    // User cannot request unpublished IPO
    await ashutosh.agent
      .post('/api/user/requests')
      .set('X-CSRF-Token', ashutosh.csrfToken)
      .send({ ipoId })
      .expect(404);

    // 3. Admin publishes IPO -> now visible to users
    const pubRes = await admin.agent
      .patch(`/api/admin/ipos/${ipoId}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ publicationStatus: 'PUBLISHED' })
      .expect(200);
    expect(pubRes.body.data.ipo.publicationStatus).toBe('PUBLISHED');

    const pubAvail = await ashutosh.agent.get('/api/user/available-ipos').expect(200);
    expect(pubAvail.body.data.ipos).toHaveLength(1);
    expect(pubAvail.body.data.ipos[0].ipoName).toBe('Atomberg IPO');
    expect(pubAvail.body.data.ipos[0].ipoPrice).toBe(485.5);

    // 4. Cannot add applicants before IPO request is approved
    const unapprovedErr = await admin.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        userId: ashutoshId,
        ipoId,
        applicantName: 'X',
        pan: 'ABCDE1234F',
        upiId: 'x@okaxis',
        status: 'APPLIED',
      })
      .expect(400);
    expect(unapprovedErr.body.error.code).toBe('IPO_REQUEST_NOT_APPROVED');

    // 5. Ashutosh requests Atomberg IPO (even if forged userId in body, derives from session)
    const reqCreateRes = await ashutosh.agent
      .post('/api/user/requests')
      .set('X-CSRF-Token', ashutosh.csrfToken)
      .send({ ipoId, userId: '000000000000000000000000' })
      .expect(201);
    const requestId = reqCreateRes.body.data.request.id as string;
    expect(reqCreateRes.body.data.request.userId).toBe(ashutoshId);
    expect(reqCreateRes.body.data.request.status).toBe('PENDING');

    // Duplicate PENDING request prevented
    const dupReqRes = await ashutosh.agent
      .post('/api/user/requests')
      .set('X-CSRF-Token', ashutosh.csrfToken)
      .send({ ipoId })
      .expect(409);
    expect(dupReqRes.body.error.code).toBe('DUPLICATE_REQUEST');

    // 6. Admin rejects first request with reason -> Ashutosh sees REJECTED & can re-request once
    const rejectRes = await admin.agent
      .patch(`/api/admin/requests/${requestId}/reject`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ rejectionReason: 'Incomplete KYC verification' })
      .expect(200);
    expect(rejectRes.body.data.request.status).toBe('REJECTED');
    expect(rejectRes.body.data.request.rejectionReason).toBe('Incomplete KYC verification');

    const req2Res = await ashutosh.agent
      .post('/api/user/requests')
      .set('X-CSRF-Token', ashutosh.csrfToken)
      .send({ ipoId })
      .expect(201);
    const request2Id = req2Res.body.data.request.id as string;

    // 7. Admin approves Ashutosh's request
    const approveRes = await admin.agent
      .patch(`/api/admin/requests/${request2Id}/approve`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({})
      .expect(200);
    expect(approveRes.body.data.request.status).toBe('APPROVED');

    // Approved IPO appears in /api/admin/users/:id/approved-ipos
    const approvedIposRes = await admin.agent
      .get(`/api/admin/users/${ashutoshId}/approved-ipos`)
      .expect(200);
    expect(approvedIposRes.body.data.ipos).toHaveLength(1);
    expect(approvedIposRes.body.data.ipos[0].ipoName).toBe('Atomberg IPO');

    // 8. Admin enters X, Y, Z separately under Ashutosh & Atomberg IPO
    const xRes = await admin.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        userId: ashutoshId,
        ipoId,
        applicantName: 'X',
        pan: 'ABCDE1234F',
        upiId: 'x@okaxis',
        status: 'APPLIED',
      })
      .expect(201);
    const yRes = await admin.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        userId: ashutoshId,
        ipoId,
        applicantName: 'Y',
        pan: 'FGHIJ5678K',
        upiId: 'y@okhdfcbank',
        status: 'ALLOTTED',
      })
      .expect(201);
    const zRes = await admin.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        userId: ashutoshId,
        ipoId,
        applicantName: 'Z',
        pan: 'LMNOP1234Q',
        upiId: 'z@oksbi',
        status: 'NOT_ALLOTTED',
      })
      .expect(201);

    const xId = xRes.body.data.application.id as string;
    const yId = yRes.body.data.application.id as string;
    const zId = zRes.body.data.application.id as string;

    expect(xRes.body.data.application.panMasked).toBe('ABCDE****F');
    expect(xRes.body.data.application.upiMasked).toBe('x***@okaxis');

    // Verify encrypted at rest in MongoDB & stored independently
    const rawDocs = await Application.find({ userId: ashutoshId, ipoId }).lean();
    expect(rawDocs).toHaveLength(3);
    for (const raw of rawDocs) {
      expect(isEncryptedPayload(raw.panEncrypted)).toBe(true);
      expect(isEncryptedPayload(raw.upiEncrypted)).toBe(true);
    }
    const rawX = rawDocs.find((d) => d._id.toString() === xId)!;
    expect(decryptSensitiveField(rawX.panEncrypted)).toBe('ABCDE1234F');
    expect(decryptSensitiveField(rawX.upiEncrypted)).toBe('x@okaxis');

    // Admin reveals sensitive data (both full PAN and full UPI with sanitized audit log)
    const adminRevealRes = await admin.agent
      .get(`/api/admin/applications/${xId}/sensitive`)
      .expect(200);
    expect(adminRevealRes.body.data.pan).toBe('ABCDE1234F');
    expect(adminRevealRes.body.data.upiId).toBe('x@okaxis');

    // User cannot access PAN in applications list or sensitive endpoint
    const userAppsCheck = await ashutosh.agent.get('/api/user/applications').expect(200);
    expect(JSON.stringify(userAppsCheck.body)).not.toContain('panMasked');
    expect(JSON.stringify(userAppsCheck.body)).not.toContain('ABCDE');
    const userRevealCheck = await ashutosh.agent
      .get(`/api/user/applications/${xId}/sensitive`)
      .expect(200);
    expect(userRevealCheck.body.data).toEqual({ id: xId, upiId: 'x@okaxis' });
    expect(JSON.stringify(userRevealCheck.body)).not.toContain('ABCDE1234F');

    // 9. Update X status to ALLOTTED and edit name
    const patchRes = await admin.agent
      .patch(`/api/admin/applications/${xId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ status: 'ALLOTTED', applicantName: 'X Updated' })
      .expect(200);
    expect(patchRes.body.data.application.status).toBe('ALLOTTED');

    // 10. Unpublishing IPO hides it from Available IPOs while retaining requests & applications
    await admin.agent
      .patch(`/api/admin/ipos/${ipoId}/publish`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ publicationStatus: 'DRAFT' })
      .expect(200);

    const afterUnpubAvail = await ashutosh.agent.get('/api/user/available-ipos').expect(200);
    expect(afterUnpubAvail.body.data.ipos).toHaveLength(0);

    const retainedReqs = await ashutosh.agent.get('/api/user/requests').expect(200);
    expect(retainedReqs.body.data.items).toHaveLength(2);

    const retainedApps = await ashutosh.agent.get('/api/user/applications').expect(200);
    expect(retainedApps.body.data.items).toHaveLength(3);

    // Legacy IPO record without ipoPrice remains compatible cleanly and can be updated later
    const legacyIpo = await Ipo.create({
      companyName: 'Legacy Holdings Ltd',
      ipoName: 'Legacy IPO',
      openDate: new Date('2026-12-02'),
      closeDate: new Date('2026-12-06'),
      status: 'OPEN',
      publicationStatus: 'PUBLISHED',
      isActive: true,
    });
    const availWithLegacy = await ashutosh.agent.get('/api/user/available-ipos').expect(200);
    const foundLegacy = (
      availWithLegacy.body.data.ipos as Array<{ id: string; ipoPrice: number | null }>
    ).find((i) => i.id === legacyIpo._id.toString());
    expect(foundLegacy?.ipoPrice).toBeNull();

    const patchedLegacy = await admin.agent
      .patch(`/api/admin/ipos/${legacyIpo._id.toString()}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ ipoPrice: 299 })
      .expect(200);
    expect(patchedLegacy.body.data.ipo.ipoPrice).toBe(299);

    // 11. Soft delete Z
    await admin.agent
      .delete(`/api/admin/applications/${zId}`)
      .set('X-CSRF-Token', admin.csrfToken)
      .expect(200);

    const afterDeleteApps = await ashutosh.agent.get('/api/user/applications').expect(200);
    expect(afterDeleteApps.body.data.items).toHaveLength(2);
    expect(yId).toBeTruthy();

    // Audit logs retained & exclude plaintext sensitive fields
    const auditRes = await admin.agent.get('/api/admin/audit-logs?limit=30').expect(200);
    const actions = (auditRes.body.data.items as Array<{ action: string }>).map((l) => l.action);
    expect(actions).toContain('PUBLISH_IPO');
    expect(actions).toContain('UNPUBLISH_IPO');
    expect(actions).toContain('APPROVE_IPO_REQUEST');
    expect(actions).toContain('REJECT_IPO_REQUEST');
    expect(actions).toContain('CREATE_APPLICATION');
    expect(actions).toContain('UPDATE_APPLICATION_STATUS');
    expect(actions).toContain('REVEAL_APPLICATION_SENSITIVE');
    expect(actions).toContain('SOFT_DELETE_APPLICATION');

    const rawAuditText = JSON.stringify(await AuditLog.find({}).lean());
    expect(rawAuditText).not.toContain('ABCDE1234F');
    expect(rawAuditText).not.toContain('x@okaxis');
    expect(rawAuditText).not.toContain('y@okhdfcbank');
    expect(rawAuditText).not.toContain('AshutoshPass#2026!');
  });

  it('supports multiple applicants per user/IPO, detects accidental duplicates, allows same PAN across different IPOs, and enforces re-request limits', async () => {
    const app = createApp();
    const adminHash = await hashPassword('AdminStrong#2026!');
    await User.create({
      name: 'Arnab',
      username: 'arnab',
      passwordHash: adminHash,
      role: 'ADMIN',
      isActive: true,
      mustChangePassword: false,
    });

    const admin = await loginAs(app, 'arnab', 'AdminStrong#2026!');

    const [abhayRes, ashutoshRes, raushanRes] = await Promise.all([
      admin.agent.post('/api/admin/users').set('X-CSRF-Token', admin.csrfToken).send({
        name: 'Abhay',
        username: 'abhay',
        password: 'UserStrong#2026!',
        mustChangePassword: false,
      }),
      admin.agent.post('/api/admin/users').set('X-CSRF-Token', admin.csrfToken).send({
        name: 'Ashutosh',
        username: 'ashutosh',
        password: 'UserStrong#2026!',
        mustChangePassword: false,
      }),
      admin.agent.post('/api/admin/users').set('X-CSRF-Token', admin.csrfToken).send({
        name: 'Raushan',
        username: 'raushan',
        password: 'UserStrong#2026!',
        mustChangePassword: false,
        isActive: false,
      }),
    ]);

    const abhayId = abhayRes.body.data.user.id as string;
    const ashutoshId = ashutoshRes.body.data.user.id as string;
    const raushanId = raushanRes.body.data.user.id as string;

    const [tataIpoRes, lgIpoRes, inactiveIpoRes] = await Promise.all([
      admin.agent.post('/api/admin/ipos').set('X-CSRF-Token', admin.csrfToken).send({
        companyName: 'Tata Capital Ltd',
        ipoName: 'Tata Capital IPO',
        ipoPrice: 750,
        openDate: '2026-12-01',
        closeDate: '2026-12-04',
        status: 'OPEN',
        publicationStatus: 'PUBLISHED',
        isActive: true,
      }),
      admin.agent.post('/api/admin/ipos').set('X-CSRF-Token', admin.csrfToken).send({
        companyName: 'LG Electronics India Ltd',
        ipoName: 'LG Electronics IPO',
        ipoPrice: 1120,
        openDate: '2026-12-05',
        closeDate: '2026-12-08',
        status: 'UPCOMING',
        publicationStatus: 'PUBLISHED',
        isActive: true,
      }),
      admin.agent.post('/api/admin/ipos').set('X-CSRF-Token', admin.csrfToken).send({
        companyName: 'Old Corp Ltd',
        ipoName: 'Old Corp IPO',
        ipoPrice: 300,
        openDate: '2026-11-01',
        closeDate: '2026-11-03',
        status: 'CLOSED',
        publicationStatus: 'DRAFT',
        isActive: false,
      }),
    ]);

    const tataIpoId = tataIpoRes.body.data.ipo.id as string;
    const lgIpoId = lgIpoRes.body.data.ipo.id as string;
    const inactiveIpoId = inactiveIpoRes.body.data.ipo.id as string;

    // Seed approved requests for Tata Capital and LG Electronics
    await IpoRequest.create([
      { userId: ashutoshId, ipoId: tataIpoId, status: 'APPROVED' },
      { userId: ashutoshId, ipoId: lgIpoId, status: 'APPROVED' },
      { userId: abhayId, ipoId: tataIpoId, status: 'APPROVED' },
    ]);

    // Reject inactive IPO and inactive user
    const inactiveIpoErr = await admin.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        userId: ashutoshId,
        ipoId: inactiveIpoId,
        applicantName: 'Blocked Inactive IPO',
        pan: 'ABCDE1234F',
        upiId: 'rahul@okaxis',
        status: 'APPLIED',
      })
      .expect(400);
    expect(inactiveIpoErr.body.error.code).toBe('INACTIVE_IPO');

    const inactiveUserErr = await admin.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        userId: raushanId,
        ipoId: tataIpoId,
        applicantName: 'Blocked Inactive User',
        pan: 'ABCDE1234F',
        upiId: 'rahul@okaxis',
        status: 'APPLIED',
      })
      .expect(400);
    expect(inactiveUserErr.body.error.code).toBe('INACTIVE_USER');

    // Add 12 applicants under (Ashutosh, Tata Capital IPO)
    const statuses = ['APPLIED', 'ALLOTTED', 'NOT_ALLOTTED'] as const;
    const createdIds: string[] = [];
    for (let i = 0; i < 12; i++) {
      const letter = String.fromCharCode(65 + i);
      const pan = `ABCDE12${String(i).padStart(2, '0')}${letter}`;
      const res = await admin.agent
        .post('/api/admin/applications')
        .set('X-CSRF-Token', admin.csrfToken)
        .send({
          userId: ashutoshId,
          ipoId: tataIpoId,
          applicantName: `Applicant ${i + 1}`,
          pan,
          upiId: `applicant${i + 1}@okaxis`,
          status: statuses[i % 3],
        })
        .expect(201);
      createdIds.push(res.body.data.application.id as string);
    }

    const page1 = await admin.agent
      .get(`/api/admin/applications?userId=${ashutoshId}&ipoId=${tataIpoId}&page=1&limit=10`)
      .expect(200);
    expect(page1.body.data.items).toHaveLength(10);
    expect(page1.body.data.pagination.total).toBe(12);

    // Duplicate PAN in same (user, IPO) rejected
    const dupRes = await admin.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        userId: ashutoshId,
        ipoId: tataIpoId,
        applicantName: 'Duplicate Applicant',
        pan: 'ABCDE1200A',
        upiId: 'dup@okaxis',
        status: 'APPLIED',
      })
      .expect(409);
    expect(dupRes.body.error.code).toBe('DUPLICATE_APPLICANT');

    // Same PAN allowed under different IPO (LG Electronics)
    await admin.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', admin.csrfToken)
      .send({
        userId: ashutoshId,
        ipoId: lgIpoId,
        applicantName: 'Applicant 1',
        pan: 'ABCDE1200A',
        upiId: 'applicant1@okaxis',
        status: 'APPLIED',
      })
      .expect(201);

    // Controlled re-request limit check: after 2 rejections for Abhay on LG IPO, 3rd request blocked
    const abhayLogin = await loginAs(app, 'abhay', 'UserStrong#2026!');
    const r1 = await abhayLogin.agent
      .post('/api/user/requests')
      .set('X-CSRF-Token', abhayLogin.csrfToken)
      .send({ ipoId: lgIpoId })
      .expect(201);
    await admin.agent
      .patch(`/api/admin/requests/${r1.body.data.request.id as string}/reject`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ rejectionReason: 'First reject' })
      .expect(200);

    const r2 = await abhayLogin.agent
      .post('/api/user/requests')
      .set('X-CSRF-Token', abhayLogin.csrfToken)
      .send({ ipoId: lgIpoId })
      .expect(201);
    await admin.agent
      .patch(`/api/admin/requests/${r2.body.data.request.id as string}/reject`)
      .set('X-CSRF-Token', admin.csrfToken)
      .send({ rejectionReason: 'Second reject' })
      .expect(200);

    const r3Err = await abhayLogin.agent
      .post('/api/user/requests')
      .set('X-CSRF-Token', abhayLogin.csrfToken)
      .send({ ipoId: lgIpoId })
      .expect(409);
    expect(r3Err.body.error.code).toBe('REREQUEST_LIMIT_REACHED');
  });
});
