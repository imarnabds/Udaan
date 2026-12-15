import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { getEnvConfig } from '../src/config/env.js';
import { AllotmentConsent } from '../src/models/AllotmentConsent.js';
import { Application } from '../src/models/Application.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Ipo } from '../src/models/Ipo.js';
import { IpoRequest } from '../src/models/IpoRequest.js';
import { Notification } from '../src/models/Notification.js';
import { User } from '../src/models/User.js';
import { verifyApplicationWithProviderGuard } from '../src/services/allotment/allotmentProviderExecutor.js';
import {
  clearMockAllotmentFixtures,
  setMockAllotmentFixtures,
} from '../src/services/allotment/providers/mockAllotmentProvider.js';
import * as encryptionService from '../src/services/encryptionService.js';
import { hashPassword } from '../src/services/passwordService.js';
import { closeTestDb, connectTestDb, loginAs, resetTestDatabase } from './helpers/testDb.js';

describe('Dual-Gate Applicant Consent Workflow & Hybrid Provider Feasibility', () => {
  beforeAll(async () => {
    await connectTestDb();
  });

  beforeEach(async () => {
    clearMockAllotmentFixtures();
    await resetTestDatabase();
  });

  afterAll(async () => {
    clearMockAllotmentFixtures();
    await closeTestDb();
  });

  async function seedConsentScenario() {
    const adminHash = await hashPassword('AdminStrong#1!');
    const userHash = await hashPassword('UserStrong#1!');

    const [admin, ashutosh, abhay] = await User.create([
      {
        name: 'Arnab',
        username: 'arnab',
        passwordHash: adminHash,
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
      {
        name: 'Abhay',
        username: 'abhay',
        passwordHash: userHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
    ]);

    const closedMockIpo = await Ipo.create({
      companyName: 'Atomberg Technologies Pvt Ltd',
      ipoName: 'Atomberg IPO',
      ipoPrice: 450,
      openDate: new Date('2026-12-01'),
      closeDate: new Date('2026-12-03'),
      status: 'CLOSED',
      publicationStatus: 'PUBLISHED',
      isActive: true,
      registrarCode: 'MOCK_REGISTRAR',
      registrarReferenceId: 'MOCK-ATOM-001',
      autoAllotmentCheckEnabled: true,
    });

    const kfintechIpo = await Ipo.create({
      companyName: 'Tata Capital Financial Services Ltd',
      ipoName: 'Tata Capital IPO',
      ipoPrice: 720,
      openDate: new Date('2026-12-01'),
      closeDate: new Date('2026-12-04'),
      status: 'CLOSED',
      publicationStatus: 'PUBLISHED',
      isActive: true,
      registrarCode: 'KFINTECH',
      registrarReferenceId: 'KFIN-TATA-99',
      autoAllotmentCheckEnabled: true,
    });

    await IpoRequest.create([
      {
        userId: ashutosh._id,
        ipoId: closedMockIpo._id,
        status: 'APPROVED',
        reviewedBy: admin._id,
        reviewedAt: new Date(),
      },
      {
        userId: abhay._id,
        ipoId: closedMockIpo._id,
        status: 'APPROVED',
        reviewedBy: admin._id,
        reviewedAt: new Date(),
      },
    ]);

    const app = createApp();
    const adminSession = await loginAs(app, 'arnab', 'AdminStrong#1!');
    const ashutoshSession = await loginAs(app, 'ashutosh', 'UserStrong#1!');
    const abhaySession = await loginAs(app, 'abhay', 'UserStrong#1!');

    const createRes = await adminSession.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        userId: ashutosh._id.toString(),
        ipoId: closedMockIpo._id.toString(),
        applicantName: 'Synthetic Applicant X',
        pan: 'MOCKA1111A',
        upiId: 'x.synth@okaxis',
        status: 'APPLIED',
      })
      .expect(201);

    const ashAppId = createRes.body.data.application.id as string;

    const abhayCreateRes = await adminSession.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        userId: abhay._id.toString(),
        ipoId: closedMockIpo._id.toString(),
        applicantName: 'Synthetic Applicant Y',
        pan: 'MOCKN2222B',
        upiId: 'y.synth@oksbi',
        status: 'APPLIED',
      })
      .expect(201);

    const abhayAppId = abhayCreateRes.body.data.application.id as string;

    return {
      app,
      admin,
      ashutosh,
      abhay,
      closedMockIpo,
      kfintechIpo,
      adminSession,
      ashutoshSession,
      abhaySession,
      ashAppId,
      abhayAppId,
    };
  }

  it('enforces dual-gate consent, user isolation, strict PAN omission, and admin PAN-update reset', async () => {
    const {
      app,
      admin,
      ashutoshSession,
      abhaySession,
      adminSession,
      closedMockIpo,
      ashAppId,
      abhayAppId,
    } = await seedConsentScenario();

    // 1. User sees only their own consent rows and NEVER sees PAN
    const userListRes = await ashutoshSession.agent
      .get('/api/user/allotment-consents')
      .expect(200);
    expect(userListRes.body.data.items).toHaveLength(1);
    const consentRow = userListRes.body.data.items[0];
    expect(consentRow.applicationId).toBe(ashAppId);
    expect(consentRow.userGate.status).toBe('PENDING');
    expect(consentRow.adminGate.status).toBe('PENDING');
    expect(consentRow.isDualConsentAuthorized).toBe(false);
    expect(JSON.stringify(userListRes.body)).not.toContain('MOCKA1111A');
    expect(consentRow.pan).toBeUndefined();
    expect(consentRow.panMasked).toBeUndefined();
    expect(consentRow.panEncrypted).toBeUndefined();

    // 2. Abhay cannot grant or revoke Ashutosh's application
    await abhaySession.agent
      .patch(`/api/user/allotment-consents/application/${ashAppId}`)
      .set('X-CSRF-Token', abhaySession.csrfToken)
      .send({ status: 'GRANTED' })
      .expect(404);

    // 3. Regular users cannot access admin consent verification or provider endpoints
    await ashutoshSession.agent.get('/api/admin/allotment/consents').expect(403);
    await ashutoshSession.agent
      .patch(`/api/admin/allotment/consents/${ashAppId}/verify`)
      .set('X-CSRF-Token', ashutoshSession.csrfToken)
      .send({
        status: 'VERIFIED',
        consentSource: 'WRITTEN',
        proofReference: 'REF-1',
      })
      .expect(403);

    // 4. Reject raw PAN in consent notes/proofReference
    await ashutoshSession.agent
      .patch(`/api/user/allotment-consents/application/${ashAppId}`)
      .set('X-CSRF-Token', ashutoshSession.csrfToken)
      .send({ status: 'GRANTED', note: 'For PAN ABCDE1234F' })
      .expect(400);

    // 5. Gate 1 alone does NOT permit PAN decryption or provider verification
    const grantRes = await ashutoshSession.agent
      .patch(`/api/user/allotment-consents/application/${ashAppId}`)
      .set('X-CSRF-Token', ashutoshSession.csrfToken)
      .send({ status: 'GRANTED', note: 'Approved automated check' })
      .expect(200);
    expect(grantRes.body.data.consent.userGate.status).toBe('GRANTED');
    expect(grantRes.body.data.consent.isDualConsentAuthorized).toBe(false);

    const decryptSpy = vi.spyOn(encryptionService, 'decryptSensitiveField');
    const blockedNoAdmin = await verifyApplicationWithProviderGuard({
      applicationId: ashAppId,
      actorId: admin._id,
      trigger: 'MANUAL_ADMIN',
    });
    expect(blockedNoAdmin.executedProvider).toBe(false);
    expect(blockedNoAdmin.result.outcome).toBe('CONSENT_REQUIRED');
    expect(blockedNoAdmin.nextStatus).toBe('APPLIED');
    expect(decryptSpy).not.toHaveBeenCalled();

    // 6. Gate 2 alone (on Abhay's app) does NOT permit PAN decryption or provider verification
    await adminSession.agent
      .patch(`/api/admin/allotment/consents/${abhayAppId}/verify`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        status: 'VERIFIED',
        consentSource: 'WRITTEN',
        proofReference: 'Consent-Form-Y-2026',
      })
      .expect(200);

    decryptSpy.mockClear();
    const blockedNoUser = await verifyApplicationWithProviderGuard({
      applicationId: abhayAppId,
      actorId: admin._id,
      trigger: 'MANUAL_ADMIN',
    });
    expect(blockedNoUser.executedProvider).toBe(false);
    expect(blockedNoUser.result.outcome).toBe('CONSENT_REQUIRED');
    expect(blockedNoUser.nextStatus).toBe('APPLIED');
    expect(decryptSpy).not.toHaveBeenCalled();

    // 7. Complete Gate 2 for Ashutosh's app -> dual-gate active
    const verifyRes = await adminSession.agent
      .patch(`/api/admin/allotment/consents/${ashAppId}/verify`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        status: 'VERIFIED',
        consentSource: 'DIGITAL_AUTHORIZATION',
        proofReference: 'Signed-Auth-X-001',
      })
      .expect(200);
    expect(verifyRes.body.data.consent.isDualConsentAuthorized).toBe(true);
    expect(verifyRes.body.data.consent.panMasked).toBe('MOCKA****A');

    // 8. Updating applicant PAN automatically resets adminGate verification back to PENDING
    await adminSession.agent
      .patch(`/api/admin/applications/${ashAppId}`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({ pan: 'MOCKA9999Z' })
      .expect(200);

    const consentDoc = await AllotmentConsent.findOne({ applicationId: ashAppId });
    expect(consentDoc?.userGate.status).toBe('GRANTED');
    expect(consentDoc?.adminGate.status).toBe('PENDING');

    const blockedAfterPanChange = await verifyApplicationWithProviderGuard({
      applicationId: ashAppId,
      actorId: admin._id,
      trigger: 'MANUAL_ADMIN',
    });
    expect(blockedAfterPanChange.executedProvider).toBe(false);
    expect(blockedAfterPanChange.result.outcome).toBe('CONSENT_REQUIRED');

    // 9. Bulk user consent toggle per IPO works without exposing PAN
    const bulkUserRes = await ashutoshSession.agent
      .patch(`/api/user/allotment-consents/ipo/${closedMockIpo._id.toString()}`)
      .set('X-CSRF-Token', ashutoshSession.csrfToken)
      .send({ status: 'REVOKED', note: 'Pause automated checks' })
      .expect(200);
    expect(bulkUserRes.body.data.updatedCount).toBe(1);
    expect(bulkUserRes.body.data.consents[0].userGate.status).toBe('REVOKED');

    expect(app).toBeDefined();
    decryptSpy.mockRestore();
  });

  it('evaluates provider feasibility barriers and strictly retains APPLIED on failed/unpublished/ambiguous checks', async () => {
    const {
      admin,
      ashutosh,
      ashutoshSession,
      adminSession,
      closedMockIpo,
      kfintechIpo,
      ashAppId,
    } = await seedConsentScenario();

    // 1. Real external registrar (KFintech) is flagged as CAPTCHA-protected & blocked for external PAN API
    const kfinFeasRes = await adminSession.agent
      .get(`/api/admin/allotment/ipos/${kfintechIpo._id.toString()}/feasibility`)
      .expect(200);
    expect(kfinFeasRes.body.data.feasibility.canExecuteAutomatedPanLookup).toBe(false);
    expect(kfinFeasRes.body.data.feasibility.fallbackMechanism).toBe('OFFICIAL_CSV_XLSX_IMPORT');
    const blockerCodes = kfinFeasRes.body.data.feasibility.blockers.map(
      (b: { code: string }) => b.code,
    );
    expect(blockerCodes).toContain('CAPTCHA_PROTECTED_PORTAL');
    expect(blockerCodes).toContain('EXTERNAL_API_NOT_AUTHORIZED');

    // Also verify executor never decrypts PAN if an application belongs to KFintech
    await IpoRequest.create({
      userId: ashutosh._id,
      ipoId: kfintechIpo._id,
      status: 'APPROVED',
      reviewedBy: admin._id,
      reviewedAt: new Date(),
    });
    const kfinAppRes = await adminSession.agent
      .post('/api/admin/applications')
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        userId: ashutosh._id.toString(),
        ipoId: kfintechIpo._id.toString(),
        applicantName: 'KFintech Test Applicant',
        pan: 'ABCDE1234F',
        upiId: 'kfin@okaxis',
        status: 'APPLIED',
      })
      .expect(201);
    const kfinAppId = kfinAppRes.body.data.application.id as string;

    await ashutoshSession.agent
      .patch(`/api/user/allotment-consents/application/${kfinAppId}`)
      .set('X-CSRF-Token', ashutoshSession.csrfToken)
      .send({ status: 'GRANTED' })
      .expect(200);
    await adminSession.agent
      .patch(`/api/admin/allotment/consents/${kfinAppId}/verify`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        status: 'VERIFIED',
        consentSource: 'WRITTEN',
        proofReference: 'Signed-Kfin-01',
      })
      .expect(200);

    const decryptSpy = vi.spyOn(encryptionService, 'decryptSensitiveField');
    const kfinBlocked = await verifyApplicationWithProviderGuard({
      applicationId: kfinAppId,
      actorId: admin._id,
      trigger: 'SCHEDULER',
    });
    expect(kfinBlocked.executedProvider).toBe(false);
    expect(kfinBlocked.result.outcome).toBe('FEASIBILITY_BLOCKED');
    expect(kfinBlocked.nextStatus).toBe('APPLIED');
    expect(decryptSpy).not.toHaveBeenCalled();

    // 2. Complete dual-gate consent for MOCK_REGISTRAR application
    await ashutoshSession.agent
      .patch(`/api/user/allotment-consents/application/${ashAppId}`)
      .set('X-CSRF-Token', ashutoshSession.csrfToken)
      .send({ status: 'GRANTED' })
      .expect(200);
    await adminSession.agent
      .patch(`/api/admin/allotment/consents/${ashAppId}/verify`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        status: 'VERIFIED',
        consentSource: 'WRITTEN',
        proofReference: 'Signed-Mock-01',
      })
      .expect(200);

    // 3. Conservative rule: RESULT_NOT_PUBLISHED / AMBIGUOUS / NOT_FOUND / PROVIDER_UNAVAILABLE keep APPLIED
    for (const outcome of [
      'RESULT_NOT_PUBLISHED',
      'AMBIGUOUS',
      'NOT_FOUND',
      'PROVIDER_UNAVAILABLE',
    ] as const) {
      setMockAllotmentFixtures(closedMockIpo._id.toString(), [
        { pan: 'MOCKA1111A', outcome },
      ]);
      const checkRes = await verifyApplicationWithProviderGuard({
        applicationId: ashAppId,
        actorId: admin._id,
        trigger: 'MANUAL_ADMIN',
      });
      expect(checkRes.executedProvider).toBe(true);
      expect(checkRes.result.outcome).toBe(outcome);
      expect(checkRes.statusUpdated).toBe(false);
      expect(checkRes.nextStatus).toBe('APPLIED');
    }

    // 4. Official ALLOTTED result from mock provider updates status, notifies user cleanly without PAN, logs masked PAN
    setMockAllotmentFixtures(closedMockIpo._id.toString(), [
      { pan: 'MOCKA1111A', outcome: 'ALLOTTED', allottedUnits: 30 },
    ]);
    const allottedRes = await verifyApplicationWithProviderGuard({
      applicationId: ashAppId,
      actorId: admin._id,
      trigger: 'SCHEDULER',
    });
    expect(allottedRes.executedProvider).toBe(true);
    expect(allottedRes.result.outcome).toBe('ALLOTTED');
    expect(allottedRes.statusUpdated).toBe(true);
    expect(allottedRes.nextStatus).toBe('ALLOTTED');

    const storedApp = await Application.findById(ashAppId);
    expect(storedApp?.status).toBe('ALLOTTED');

    const notes = await Notification.find({
      userId: ashutosh._id,
      type: 'ALLOTMENT_RESULT_VERIFIED',
    });
    expect(notes).toHaveLength(1);
    expect(notes[0]!.message).toContain('Allotted');
    expect(notes[0]!.message).not.toContain('MOCKA1111A');

    const logs = await AuditLog.find({ entityId: ashAppId });
    expect(JSON.stringify(logs)).not.toContain('MOCKA1111A');

    // 5. Production env strictly disables mock provider execution
    process.env.NODE_ENV = 'production';
    getEnvConfig(true);
    const prodMockFeasRes = await adminSession.agent
      .get(`/api/admin/allotment/ipos/${closedMockIpo._id.toString()}/feasibility`)
      .expect(200);
    expect(prodMockFeasRes.body.data.feasibility.canExecuteAutomatedPanLookup).toBe(false);
    expect(
      prodMockFeasRes.body.data.feasibility.blockers.map((b: { code: string }) => b.code),
    ).toContain('MOCK_PROVIDER_DISABLED');

    process.env.NODE_ENV = 'test';
    getEnvConfig(true);
    decryptSpy.mockRestore();
  });
});
