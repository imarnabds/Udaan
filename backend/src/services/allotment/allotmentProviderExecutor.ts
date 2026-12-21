import type mongoose from 'mongoose';
import { AllotmentConsent } from '../../models/AllotmentConsent.js';
import { Application, type ApplicationStatus } from '../../models/Application.js';
import { Ipo } from '../../models/Ipo.js';
import { emitApplicationUpdated, emitNotificationNew } from '../../sockets/socketServer.js';
import { toUserApplicationDto } from '../../utils/dto.js';
import { NotFoundError } from '../../utils/errors.js';
import { recordAuditLog } from '../auditService.js';
import { decryptSensitiveField, maskPan } from '../encryptionService.js';
import { createNotification } from '../notificationService.js';
import { assessApplicationVerificationEligibility } from './providers/providerFeasibility.js';
import { getVerificationProvider } from './providers/providerRegistry.js';
import type { AllotmentLookupResult, VerifyApplicationWithGuardResult } from './providers/types.js';

const STATUS_LABEL: Record<ApplicationStatus, string> = {
  APPLIED: 'Applied',
  ALLOTTED: 'Allotted',
  NOT_ALLOTTED: 'Not Allotted',
};

/**
 * Single authoritative choke point for PAN-based automated allotment verification.
 * Strictly refuses to decrypt PAN or invoke any provider unless:
 *  1) Dual-gate consent (User GRANTED + Admin VERIFIED) is active
 *  2) Provider feasibility confirms an authorized local/official mechanism exists
 *  3) Never marks an applicant NOT_ALLOTTED when lookup fails, is unpublished, or is ambiguous.
 */
export async function verifyApplicationWithProviderGuard(params: {
  applicationId: string;
  actorId: mongoose.Types.ObjectId | string;
  trigger: 'MANUAL_ADMIN' | 'SCHEDULER';
}): Promise<VerifyApplicationWithGuardResult> {
  const application = await Application.findOne({
    _id: params.applicationId,
    isDeleted: false,
  })
    .populate('userId', 'name username')
    .populate('ipoId');

  if (!application) {
    throw new NotFoundError('Application record not found or has been deleted');
  }

  const ipoDoc = await Ipo.findById(
    (application.ipoId as { _id?: mongoose.Types.ObjectId })._id ?? application.ipoId,
  );
  if (!ipoDoc) {
    throw new NotFoundError('Associated IPO not found');
  }

  const consent = await AllotmentConsent.findOne({ applicationId: application._id });
  const eligibility = assessApplicationVerificationEligibility({
    ipo: ipoDoc,
    application,
    consent,
  });

  const previousStatus = application.status;

  if (!eligibility.dualConsentAuthorized) {
    const blockedResult: AllotmentLookupResult = {
      outcome: 'CONSENT_REQUIRED',
      verifiedStatus: null,
      retainExistingStatus: true,
      shouldRetry: false,
      requiresAdminReview: true,
      providerCode: ipoDoc.registrarCode ?? 'NONE',
      mechanism: eligibility.ipoFeasibility.descriptor.mechanism,
      allottedUnits: null,
      externalReference: '',
      message:
        'Dual-gate consent is not complete. Both user authorization and admin PAN-holder verification are required before accessing decrypted PAN.',
    };

    await recordAuditLog({
      adminId: params.actorId,
      action: 'ALLOTMENT_CHECK_BLOCKED_NO_CONSENT',
      entityType: 'ALLOTMENT_CHECK',
      entityId: application._id,
      previousValues: { status: previousStatus },
      newValues: {
        trigger: params.trigger,
        ipoId: ipoDoc._id.toString(),
        ipoName: ipoDoc.ipoName,
        applicantName: application.applicantName,
        userGateStatus: eligibility.consentSummary.userGateStatus,
        adminGateStatus: eligibility.consentSummary.adminGateStatus,
        outcome: blockedResult.outcome,
      },
    });

    return {
      executedProvider: false,
      previousStatus,
      nextStatus: previousStatus,
      statusUpdated: false,
      result: blockedResult,
      eligibility,
      application,
    };
  }

  if (
    !eligibility.ipoFeasibility.canExecuteAutomatedPanLookup ||
    application.status !== 'APPLIED'
  ) {
    const blockedResult: AllotmentLookupResult = {
      outcome: 'FEASIBILITY_BLOCKED',
      verifiedStatus: null,
      retainExistingStatus: true,
      shouldRetry: false,
      requiresAdminReview: true,
      providerCode: ipoDoc.registrarCode ?? 'NONE',
      mechanism: eligibility.ipoFeasibility.descriptor.mechanism,
      allottedUnits: null,
      externalReference: '',
      message: eligibility.blockReasons.join(' '),
    };

    await recordAuditLog({
      adminId: params.actorId,
      action: 'ALLOTMENT_CHECK_FEASIBILITY_BLOCKED',
      entityType: 'ALLOTMENT_CHECK',
      entityId: application._id,
      previousValues: { status: previousStatus },
      newValues: {
        trigger: params.trigger,
        ipoId: ipoDoc._id.toString(),
        ipoName: ipoDoc.ipoName,
        applicantName: application.applicantName,
        registrarCode: ipoDoc.registrarCode,
        blockers: eligibility.ipoFeasibility.blockers.map((b) => b.code),
        outcome: blockedResult.outcome,
      },
    });

    return {
      executedProvider: false,
      previousStatus,
      nextStatus: previousStatus,
      statusUpdated: false,
      result: blockedResult,
      eligibility,
      application,
    };
  }

  const provider = getVerificationProvider(ipoDoc.registrarCode);
  if (!provider) {
    throw new NotFoundError(`No verification provider registered for "${ipoDoc.registrarCode}"`);
  }

  // Decrypt PAN solely in-memory right before authorized provider invocation
  const panPlain = decryptSensitiveField(application.panEncrypted).trim().toUpperCase();
  const panMaskedForAudit = maskPan(panPlain);

  const result = await provider.lookupByPan(
    {
      applicationId: application._id.toString(),
      ipoId: ipoDoc._id.toString(),
      registrarReferenceId: ipoDoc.registrarReferenceId ?? '',
      applicantName: application.applicantName,
      pan: panPlain,
    },
    ipoDoc,
  );

  let statusUpdated = false;
  if (
    !result.retainExistingStatus &&
    (result.outcome === 'ALLOTTED' || result.outcome === 'NOT_ALLOTTED') &&
    result.verifiedStatus &&
    result.verifiedStatus !== previousStatus
  ) {
    application.status = result.verifiedStatus;
    application.updatedBy = params.actorId as mongoose.Types.ObjectId;
    await application.save();
    await application.populate('ipoId', 'ipoName companyName ipoPrice status');
    statusUpdated = true;

    const userIdStr =
      (application.userId as { _id?: mongoose.Types.ObjectId })._id?.toString() ??
      application.userId.toString();

    const userSocketDto = toUserApplicationDto(application);
    const notification = await createNotification({
      userId: userIdStr,
      applicationId: application._id,
      ipoId: ipoDoc._id,
      type: 'ALLOTMENT_RESULT_VERIFIED',
      message: `${ipoDoc.ipoName}: Allotment result verified for applicant ${application.applicantName} — Status updated to "${STATUS_LABEL[application.status]}".`,
    });

    emitApplicationUpdated(userIdStr, userSocketDto);
    emitNotificationNew(userIdStr, notification);
  }

  await recordAuditLog({
    adminId: params.actorId,
    action: statusUpdated
      ? 'ALLOTMENT_VERIFIED_STATUS_UPDATED'
      : 'ALLOTMENT_CHECK_RETAINED_APPLIED',
    entityType: 'ALLOTMENT_CHECK',
    entityId: application._id,
    previousValues: { status: previousStatus, panMasked: panMaskedForAudit },
    newValues: {
      trigger: params.trigger,
      ipoId: ipoDoc._id.toString(),
      ipoName: ipoDoc.ipoName,
      applicantName: application.applicantName,
      panMasked: panMaskedForAudit,
      providerCode: result.providerCode,
      mechanism: result.mechanism,
      outcome: result.outcome,
      status: application.status,
      allottedUnits: result.allottedUnits,
      externalReference: result.externalReference,
      statusUpdated,
    },
  });

  return {
    executedProvider: true,
    previousStatus,
    nextStatus: application.status,
    statusUpdated,
    result,
    eligibility,
    application,
  };
}
