import ExcelJS from 'exceljs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { AllotmentVerificationRecord } from '../src/models/AllotmentVerificationRecord.js';
import { Application } from '../src/models/Application.js';
import { AuditLog } from '../src/models/AuditLog.js';
import { Ipo } from '../src/models/Ipo.js';
import { IpoRequest } from '../src/models/IpoRequest.js';
import { Notification } from '../src/models/Notification.js';
import { User } from '../src/models/User.js';
import { runAllotmentVerificationSweep } from '../src/services/allotment/allotmentScheduler.js';
import {
  clearMockAllotmentFixtures,
  setMockAllotmentFixtures,
} from '../src/services/allotment/providers/mockAllotmentProvider.js';
import { hashPassword } from '../src/services/passwordService.js';
import { closeTestDb, connectTestDb, loginAs, resetTestDatabase } from './helpers/testDb.js';

describe('Official CSV/XLSX Report Import, Matching Engine & Scheduler', () => {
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

  async function seedAllotmentScenario() {
    const adminHash = await hashPassword('AdminStrong#1!');
    const userHash = await hashPassword('UserStrong#1!');

    const [admin, ashutosh, raushan] = await User.create([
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
        name: 'Raushan',
        username: 'raushan',
        passwordHash: userHash,
        role: 'USER',
        isActive: true,
        mustChangePassword: false,
      },
    ]);

    const kfinIpo = await Ipo.create({
      companyName: 'HDB Financial Services Ltd',
      ipoName: 'HDB Financial IPO',
      ipoPrice: 820,
      openDate: new Date('2026-12-01'),
      closeDate: new Date('2026-12-03'),
      status: 'CLOSED',
      publicationStatus: 'PUBLISHED',
      isActive: true,
      registrarCode: 'KFINTECH',
      registrarReferenceId: 'KFIN-HDB-01',
      autoAllotmentCheckEnabled: true,
    });

    const mockIpo = await Ipo.create({
      companyName: 'Atomberg Technologies Pvt Ltd',
      ipoName: 'Atomberg IPO',
      ipoPrice: 450,
      openDate: new Date('2026-12-01'),
      closeDate: new Date('2026-12-03'),
      status: 'CLOSED',
      publicationStatus: 'PUBLISHED',
      isActive: true,
      registrarCode: 'MOCK_REGISTRAR',
      registrarReferenceId: 'MOCK-ATOM-99',
      autoAllotmentCheckEnabled: true,
    });

    await IpoRequest.create([
      {
        userId: ashutosh._id,
        ipoId: kfinIpo._id,
        status: 'APPROVED',
        reviewedBy: admin._id,
        reviewedAt: new Date(),
      },
      {
        userId: ashutosh._id,
        ipoId: mockIpo._id,
        status: 'APPROVED',
        reviewedBy: admin._id,
        reviewedAt: new Date(),
      },
      {
        userId: raushan._id,
        ipoId: mockIpo._id,
        status: 'APPROVED',
        reviewedBy: admin._id,
        reviewedAt: new Date(),
      },
    ]);

    const app = createApp();
    const adminSession = await loginAs(app, 'arnab', 'AdminStrong#1!');
    const ashSession = await loginAs(app, 'ashutosh', 'UserStrong#1!');
    const rauSession = await loginAs(app, 'raushan', 'UserStrong#1!');

    const createAppHelper = async (
      userId: string,
      ipoId: string,
      applicantName: string,
      pan: string,
      upiId: string,
    ) => {
      const r = await adminSession.agent
        .post('/api/admin/applications')
        .set('X-CSRF-Token', adminSession.csrfToken)
        .send({ userId, ipoId, applicantName, pan, upiId, status: 'APPLIED' })
        .expect(201);
      return r.body.data.application.id as string;
    };

    const kfinApp1 = await createAppHelper(
      ashutosh._id.toString(),
      kfinIpo._id.toString(),
      'Applicant One',
      'ABCDE1111A',
      'app1@okaxis',
    );
    const kfinApp2 = await createAppHelper(
      ashutosh._id.toString(),
      kfinIpo._id.toString(),
      'Applicant Two',
      'FGHIJ2222B',
      'app2@okhdfcbank',
    );
    const kfinApp3 = await createAppHelper(
      ashutosh._id.toString(),
      kfinIpo._id.toString(),
      'Applicant Three',
      'KLMNO3333C',
      'app3@oksbi',
    );
    const kfinApp4 = await createAppHelper(
      ashutosh._id.toString(),
      kfinIpo._id.toString(),
      'Applicant Four',
      'PQRST4444D',
      'app4@okicici',
    );

    const mockAppConsented = await createAppHelper(
      ashutosh._id.toString(),
      mockIpo._id.toString(),
      'Consented Investor',
      'MOCKA1001A',
      'consented@okaxis',
    );
    const mockAppPendingPublish = await createAppHelper(
      ashutosh._id.toString(),
      mockIpo._id.toString(),
      'Pending Publish Investor',
      'MOCKP2002B',
      'pendingpub@okaxis',
    );
    const mockAppNoConsent = await createAppHelper(
      raushan._id.toString(),
      mockIpo._id.toString(),
      'No Consent Investor',
      'MOCKA3003C',
      'noconsent@oksbi',
    );

    return {
      app,
      admin,
      ashutosh,
      raushan,
      kfinIpo,
      mockIpo,
      adminSession,
      ashSession,
      rauSession,
      kfinApp1,
      kfinApp2,
      kfinApp3,
      kfinApp4,
      mockAppConsented,
      mockAppPendingPublish,
      mockAppNoConsent,
    };
  }

  it('imports official CSV reports with preview/apply, formula neutralization, conflict detection, fallback review, and zero PAN leaks', async () => {
    const {
      adminSession,
      ashSession,
      ashutosh,
      kfinIpo,
      kfinApp1,
      kfinApp2,
      kfinApp3,
      kfinApp4,
    } = await seedAllotmentScenario();

    // CSV includes:
    // - Row 2: Exact PAN match ALLOTTED (ABCDE1111A)
    // - Row 3: Name+UPI fallback match WITHOUT PAN (Applicant Two, app2@okhdfcbank -> NOT_ALLOTTED, staged for review)
    // - Row 4 & 5: Conflicting PAN rows for KLMNO3333C (ALLOTTED vs NOT_ALLOTTED -> AMBIGUOUS!)
    // - Row 6: Pending/Not published status for PQRST4444D -> retains APPLIED!
    // - Row 7: Formula injection attempt in Remarks + unmatched PAN
    const csvContent = [
      'PAN Number,Applicant Name,UPI ID,Allotment Status,Allotted Shares,Remarks',
      'ABCDE1111A,Applicant One,app1@okaxis,Allotted,18,Confirmed via KFintech',
      ',Applicant Two,app2@okhdfcbank,Not Allotted,0,PAN omitted in broker extract',
      'KLMNO3333C,Applicant Three,app3@oksbi,Allotted,15,Duplicate row 1',
      'KLMNO3333C,Applicant Three,app3@oksbi,Not Allotted,0,Duplicate row 2',
      'PQRST4444D,Applicant Four,app4@okicici,Pending,,Under process at registrar',
      'ZZZZZ9999Z,=cmd|calc!A0,ghost@okaxis,Not Allotted,0,+SUM(1+1)',
    ].join('\n');

    // Step 1: Preview mode does NOT mutate any application status
    const previewRes = await adminSession.agent
      .post('/api/admin/allotment/import')
      .set('X-CSRF-Token', adminSession.csrfToken)
      .field('ipoId', kfinIpo._id.toString())
      .field('sourceRegistrar', 'KFINTECH')
      .field('applyMode', 'PREVIEW')
      .attach('reportFile', Buffer.from(csvContent, 'utf8'), 'hdb_allotment.csv')
      .expect(201);

    const batchId = previewRes.body.data.batch.id as string;
    expect(previewRes.body.data.batch.status).toBe('PREVIEWED');
    expect(previewRes.body.data.batch.summary.totalRows).toBe(6);
    expect(previewRes.body.data.batch.summary.exactMatches).toBe(2); // ABCDE1111A + PQRST4444D
    expect(previewRes.body.data.batch.summary.appliedCount).toBe(0);

    // Ensure CSV plaintext PANs are NEVER persisted in AllotmentVerificationRecord or AuditLog
    const rawRecords = await AllotmentVerificationRecord.find({ batchId });
    const rawDump = JSON.stringify(rawRecords);
    expect(rawDump).not.toContain('ABCDE1111A');
    expect(rawDump).not.toContain('KLMNO3333C');
    expect(rawDump).not.toContain('PQRST4444D');
    expect(rawDump).not.toContain('ZZZZZ9999Z');

    // Formula injection neutralized cleanly
    const unmatchedRec = rawRecords.find((r) => r.matchType === 'UNMATCHED');
    expect(unmatchedRec?.applicantNameSnapshot.startsWith("'=cmd")).toBe(true);
    expect(unmatchedRec?.remarks.startsWith("'+SUM")).toBe(true);

    // kfinApp1 still APPLIED after PREVIEW
    expect((await Application.findById(kfinApp1))?.status).toBe('APPLIED');

    // Step 2: Apply exact matches from previewed batch
    const applyBatchRes = await adminSession.agent
      .post(`/api/admin/allotment/batches/${batchId}/apply-exact`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .expect(200);

    expect(applyBatchRes.body.data.appliedCount).toBe(1);
    expect((await Application.findById(kfinApp1))?.status).toBe('ALLOTTED');

    // Conflicting, unpublished, and fallback matches remain APPLIED
    expect((await Application.findById(kfinApp2))?.status).toBe('APPLIED');
    expect((await Application.findById(kfinApp3))?.status).toBe('APPLIED');
    expect((await Application.findById(kfinApp4))?.status).toBe('APPLIED');

    // Step 3: Admin approves the Name+UPI fallback record manually
    const nameUpiRec = await AllotmentVerificationRecord.findOne({
      batchId,
      applicationId: kfinApp2,
      matchType: 'NAME_AND_UPI',
    });
    expect(nameUpiRec?.reviewState).toBe('PENDING_REVIEW');

    await adminSession.agent
      .patch(`/api/admin/allotment/records/${nameUpiRec!._id.toString()}/resolve`)
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({
        action: 'APPROVE_AND_APPLY',
        targetStatus: 'NOT_ALLOTTED',
        remarks: 'Verified Name+UPI offline against registrar sheet',
      })
      .expect(200);

    expect((await Application.findById(kfinApp2))?.status).toBe('NOT_ALLOTTED');

    // Verify user receives result notifications without any PAN exposure
    const userNotesRes = await ashSession.agent.get('/api/user/notifications').expect(200);
    const notesJson = JSON.stringify(userNotesRes.body);
    expect(notesJson).toContain('Allotment verified');
    expect(notesJson).not.toContain('ABCDE1111A');
    expect(notesJson).not.toContain('FGHIJ2222B');
    expect(await Notification.countDocuments({ userId: ashutosh._id, type: 'ALLOTMENT_RESULT_VERIFIED' })).toBe(2);

    // Users cannot access import or verification records
    await ashSession.agent.get('/api/admin/allotment/records').expect(403);
    await ashSession.agent
      .post('/api/admin/allotment/runs')
      .set('X-CSRF-Token', ashSession.csrfToken)
      .send({})
      .expect(403);

    const logsJson = JSON.stringify(await AuditLog.find({}));
    expect(logsJson).not.toContain('ABCDE1111A');
  });

  it('imports official XLSX workbooks via ExcelJS and runs scheduled verification safely with dual consent', async () => {
    const {
      admin,
      adminSession,
      ashSession,
      kfinIpo,
      mockIpo,
      kfinApp1,
      mockAppConsented,
      mockAppPendingPublish,
      mockAppNoConsent,
    } = await seedAllotmentScenario();

    // 1. Real .xlsx import test
    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet('Allotment');
    sheet.addRow(['PAN', 'Name', 'Status', 'Allotted Shares']);
    sheet.addRow(['ABCDE1111A', 'Applicant One', 'ALLOTTED', 25]);
    const xlsxBuffer = Buffer.from(await wb.xlsx.writeBuffer());

    const xlsxImportRes = await adminSession.agent
      .post('/api/admin/allotment/import')
      .set('X-CSRF-Token', adminSession.csrfToken)
      .field('ipoId', kfinIpo._id.toString())
      .field('applyMode', 'APPLY_EXACT_MATCHES')
      .attach('reportFile', xlsxBuffer, 'official_report.xlsx')
      .expect(201);

    expect(xlsxImportRes.body.data.batch.fileType).toBe('XLSX');
    expect(xlsxImportRes.body.data.batch.summary.appliedCount).toBe(1);
    expect((await Application.findById(kfinApp1))?.status).toBe('ALLOTTED');

    // 2. Dual-gate consent for mockAppConsented & mockAppPendingPublish (mockAppNoConsent stays unconsented)
    for (const appId of [mockAppConsented, mockAppPendingPublish]) {
      await ashSession.agent
        .patch(`/api/user/allotment-consents/application/${appId}`)
        .set('X-CSRF-Token', ashSession.csrfToken)
        .send({ status: 'GRANTED' })
        .expect(200);
      await adminSession.agent
        .patch(`/api/admin/allotment/consents/${appId}/verify`)
        .set('X-CSRF-Token', adminSession.csrfToken)
        .send({
          status: 'VERIFIED',
          consentSource: 'DIGITAL_AUTHORIZATION',
          proofReference: `Auth-${appId.slice(-6)}`,
        })
        .expect(200);
    }

    setMockAllotmentFixtures(mockIpo._id.toString(), [
      { pan: 'MOCKA1001A', outcome: 'ALLOTTED', allottedUnits: 30 },
      { pan: 'MOCKP2002B', outcome: 'RESULT_NOT_PUBLISHED' },
      { pan: 'MOCKA3003C', outcome: 'ALLOTTED', allottedUnits: 15 },
    ]);

    // 3. Run automated sweep: updates ONLY mockAppConsented, skips mockAppNoConsent, keeps mockAppPendingPublish APPLIED & sets retry cooldown, blocks kfinIpo feasibility
    const run1 = await runAllotmentVerificationSweep({
      trigger: 'SCHEDULER',
      adminId: admin._id,
      retryBackoffMs: 60_000,
    });

    expect(run1.status).toBe('COMPLETED');
    expect(run1.metrics.allottedUpdates).toBe(1);
    expect(run1.metrics.retainedAppliedForRetry).toBe(1);
    expect(run1.metrics.blockedNoConsent).toBe(1);
    expect(run1.metrics.blockedFeasibility).toBeGreaterThanOrEqual(3); // remaining kfin apps blocked by feasibility

    expect((await Application.findById(mockAppConsented))?.status).toBe('ALLOTTED');
    expect((await Application.findById(mockAppPendingPublish))?.status).toBe('APPLIED');
    expect((await Application.findById(mockAppNoConsent))?.status).toBe('APPLIED');

    // 4. Subsequent sweep honors retry cooldown cleanly without re-calling provider before nextRetryAt
    const run2 = await runAllotmentVerificationSweep({
      trigger: 'SCHEDULER',
      adminId: admin._id,
      targetIpoId: mockIpo._id.toString(),
      forceRetry: false,
    });
    expect(run2.metrics.skippedRetryCooldown).toBe(1);
    expect(run2.metrics.executedProviderLookups).toBe(0);

    // 5. Once mock registrar publishes NOT_ALLOTTED and admin forces retry, status updates cleanly
    setMockAllotmentFixtures(mockIpo._id.toString(), [
      { pan: 'MOCKP2002B', outcome: 'NOT_ALLOTTED', allottedUnits: 0 },
    ]);
    const manualRunRes = await adminSession.agent
      .post('/api/admin/allotment/runs')
      .set('X-CSRF-Token', adminSession.csrfToken)
      .send({ ipoId: mockIpo._id.toString(), forceRetry: true })
      .expect(200);

    expect(manualRunRes.body.data.run.metrics.notAllottedUpdates).toBe(1);
    expect((await Application.findById(mockAppPendingPublish))?.status).toBe('NOT_ALLOTTED');
  });
});
