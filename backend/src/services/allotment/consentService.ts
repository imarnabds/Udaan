import type mongoose from 'mongoose';
import {
  AllotmentConsent,
  type AdminConsentStatus,
  type ConsentProofSource,
  type IAllotmentConsent,
  type UserConsentStatus,
} from '../../models/AllotmentConsent.js';
import { Application, type IApplication } from '../../models/Application.js';
import type { AuditEntityType } from '../../models/AuditLog.js';
import { Ipo } from '../../models/Ipo.js';
import { User } from '../../models/User.js';
import { recordAuditLog } from '../auditService.js';
import { createNotification } from '../notificationService.js';
import {
  emitAdminAllotmentConsentUpdated,
  emitAdminNotificationNew,
  emitAllotmentConsentUpdated,
  emitNotificationNew,
} from '../../sockets/socketServer.js';
import {
  isConsentDualAuthorized,
  toAdminAllotmentConsentDto,
  toUserAllotmentConsentDto,
  type AdminAllotmentConsentDto,
  type UserAllotmentConsentDto,
} from '../../utils/dto.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';

export { isConsentDualAuthorized };

export async function ensureConsentForApplication(params: {
  applicationId: mongoose.Types.ObjectId | string;
  userId: mongoose.Types.ObjectId | string;
  ipoId: mongoose.Types.ObjectId | string;
}): Promise<IAllotmentConsent> {
  return AllotmentConsent.findOneAndUpdate(
    { applicationId: params.applicationId },
    {
      $setOnInsert: {
        applicationId: params.applicationId,
        userId: params.userId,
        ipoId: params.ipoId,
        userGate: {
          status: 'PENDING',
          actorUserId: null,
          updatedAt: null,
          note: '',
        },
        adminGate: {
          status: 'PENDING',
          verifiedByAdminId: null,
          verifiedAt: null,
          consentSource: 'NOT_COLLECTED',
          proofReference: '',
          revokedAt: null,
          revocationReason: '',
        },
        consentVersion: 1,
      },
    },
    { upsert: true, new: true },
  );
}

export async function getConsentMapByApplicationIds(
  applicationIds: Array<mongoose.Types.ObjectId | string>,
): Promise<Map<string, IAllotmentConsent>> {
  if (applicationIds.length === 0) {
    return new Map();
  }
  const records = await AllotmentConsent.find({
    applicationId: { $in: applicationIds },
  });
  return new Map(records.map((rec) => [rec.applicationId.toString(), rec]));
}

async function notifyActiveAdminsOnUserConsent(params: {
  userId: string;
  username: string;
  applicationId: mongoose.Types.ObjectId;
  ipoId: mongoose.Types.ObjectId;
  ipoName: string;
  applicantName: string;
  status: UserConsentStatus;
}): Promise<void> {
  const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id').lean();
  const actionLabel =
    params.status === 'GRANTED' ? 'authorized' : 'revoked automated check consent for';
  for (const admin of admins) {
    const note = await createNotification({
      userId: admin._id,
      applicationId: params.applicationId,
      ipoId: params.ipoId,
      type: 'ALLOTMENT_CONSENT_UPDATED',
      message: `${params.ipoName}: User ${params.username} ${actionLabel} applicant ${params.applicantName}.`,
    });
    emitAdminNotificationNew(admin._id.toString(), note);
  }
}

export async function updateUserGateConsent(params: {
  authenticatedUserId: mongoose.Types.ObjectId | string;
  applicationId: string;
  status: Extract<UserConsentStatus, 'GRANTED' | 'REVOKED'>;
  note: string;
  skipAdminNotification?: boolean;
}): Promise<UserAllotmentConsentDto> {
  const application = await Application.findOne({
    _id: params.applicationId,
    userId: params.authenticatedUserId,
    isDeleted: false,
  })
    .select('-panEncrypted')
    .populate('userId', 'name username')
    .populate('ipoId', 'ipoName companyName status registrarCode autoAllotmentCheckEnabled');

  if (!application) {
    throw new NotFoundError('Application record not found');
  }

  const consent = await ensureConsentForApplication({
    applicationId: application._id,
    userId: params.authenticatedUserId,
    ipoId: (application.ipoId as { _id?: mongoose.Types.ObjectId })._id ?? application.ipoId,
  });

  const previousState = {
    userGateStatus: consent.userGate.status,
    adminGateStatus: consent.adminGate.status,
    consentVersion: consent.consentVersion,
  };

  const ipoDoc = application.ipoId as unknown as {
    _id?: mongoose.Types.ObjectId;
    ipoName?: string;
  };
  const userDoc = application.userId as unknown as {
    _id?: mongoose.Types.ObjectId;
    username?: string;
  };
  const resolvedUserId = userDoc?._id ? userDoc._id : application.userId;
  const resolvedIpoId = ipoDoc?._id ? ipoDoc._id : application.ipoId;
  const ipoName = ipoDoc?.ipoName ?? 'IPO';
  const username = userDoc?.username ?? 'user';

  consent.userGate = {
    status: params.status,
    actorUserId: resolvedUserId as mongoose.Types.ObjectId,
    updatedAt: new Date(),
    note: params.note,
  };
  consent.consentVersion += 1;
  await consent.save();

  await recordAuditLog({
    adminId: resolvedUserId,
    action: params.status === 'GRANTED' ? 'USER_CONSENT_GRANTED' : 'USER_CONSENT_REVOKED',
    entityType: 'ALLOTMENT_CONSENT',
    entityId: consent._id,
    previousValues: previousState,
    newValues: {
      actorRole: 'USER',
      username,
      applicationId: application._id.toString(),
      ipoId: resolvedIpoId.toString(),
      ipoName,
      applicantName: application.applicantName,
      userGateStatus: consent.userGate.status,
      adminGateStatus: consent.adminGate.status,
      isDualConsentAuthorized: isConsentDualAuthorized(consent),
      consentVersion: consent.consentVersion,
    },
  });

  const userDto = toUserAllotmentConsentDto(application, consent);
  emitAllotmentConsentUpdated(resolvedUserId.toString(), userDto);

  // Also emit updated consent to admin dashboards (re-hydrating masked PAN server-side strictly for ADMIN room)
  const adminApp = await Application.findById(application._id)
    .populate('userId', 'name username')
    .populate('ipoId', 'ipoName companyName status registrarCode autoAllotmentCheckEnabled');
  if (adminApp) {
    emitAdminAllotmentConsentUpdated(toAdminAllotmentConsentDto(adminApp, consent));
  }

  if (!params.skipAdminNotification) {
    await notifyActiveAdminsOnUserConsent({
      userId: resolvedUserId.toString(),
      username,
      applicationId: application._id,
      ipoId: resolvedIpoId,
      ipoName,
      applicantName: application.applicantName,
      status: params.status,
    });
  }

  return userDto;
}

export async function bulkUpdateUserGateConsentForIpo(params: {
  authenticatedUserId: mongoose.Types.ObjectId | string;
  ipoId: string;
  status: Extract<UserConsentStatus, 'GRANTED' | 'REVOKED'>;
  note: string;
}): Promise<{ updatedCount: number; consents: UserAllotmentConsentDto[] }> {
  const applications = await Application.find({
    userId: params.authenticatedUserId,
    ipoId: params.ipoId,
    isDeleted: false,
  })
    .select('-panEncrypted')
    .populate('userId', 'name username')
    .populate('ipoId', 'ipoName companyName status registrarCode autoAllotmentCheckEnabled');

  if (applications.length === 0) {
    throw new NotFoundError('No active applicant records found for your account under this IPO');
  }

  const results: UserAllotmentConsentDto[] = [];
  for (const app of applications) {
    const updated = await updateUserGateConsent({
      authenticatedUserId: params.authenticatedUserId,
      applicationId: app._id.toString(),
      status: params.status,
      note: params.note,
      skipAdminNotification: applications.length > 1,
    });
    results.push(updated);
  }

  // Emit a single consolidated notification per admin when updating multiple applicants in bulk
  if (applications.length > 1) {
    const first = applications[0]!;
    const ipoDoc = first.ipoId as unknown as { _id?: mongoose.Types.ObjectId; ipoName?: string };
    const userDoc = first.userId as unknown as { username?: string };
    const ipoName = ipoDoc?.ipoName ?? 'IPO';
    const resolvedIpoId = ipoDoc?._id ?? first.ipoId;
    const username = userDoc?.username ?? 'user';
    const actionLabel =
      params.status === 'GRANTED' ? 'authorized' : 'revoked automated check consent for';
    const admins = await User.find({ role: 'ADMIN', isActive: true }).select('_id').lean();
    for (const admin of admins) {
      const note = await createNotification({
        userId: admin._id,
        ipoId: resolvedIpoId,
        type: 'ALLOTMENT_CONSENT_UPDATED',
        message: `${ipoName}: User ${username} ${actionLabel} ${results.length} applicant(s) in bulk.`,
      });
      emitAdminNotificationNew(admin._id.toString(), note);
    }
  }

  return {
    updatedCount: results.length,
    consents: results,
  };
}

export async function verifyAdminGateConsent(params: {
  adminId: mongoose.Types.ObjectId | string;
  applicationId: string;
  status: Extract<AdminConsentStatus, 'VERIFIED' | 'REVOKED'>;
  consentSource?: ConsentProofSource;
  proofReference?: string;
  revocationReason?: string;
}): Promise<AdminAllotmentConsentDto> {
  const application = await Application.findOne({
    _id: params.applicationId,
    isDeleted: false,
  })
    .populate('userId', 'name username')
    .populate('ipoId', 'ipoName companyName status registrarCode autoAllotmentCheckEnabled');

  if (!application) {
    throw new NotFoundError('Application record not found or has been deleted');
  }

  const ipoDoc = application.ipoId as unknown as {
    _id?: mongoose.Types.ObjectId;
    ipoName?: string;
  };
  const userDoc = application.userId as unknown as {
    _id?: mongoose.Types.ObjectId;
    username?: string;
  };
  const targetUserId = userDoc?._id ?? application.userId;
  const targetIpoId = ipoDoc?._id ?? application.ipoId;
  const ipoName = ipoDoc?.ipoName ?? 'IPO';

  const consent = await ensureConsentForApplication({
    applicationId: application._id,
    userId: targetUserId,
    ipoId: targetIpoId,
  });

  const previousState = {
    userGateStatus: consent.userGate.status,
    adminGateStatus: consent.adminGate.status,
    consentSource: consent.adminGate.consentSource,
    consentVersion: consent.consentVersion,
  };

  const now = new Date();
  if (params.status === 'VERIFIED') {
    if (
      !params.consentSource ||
      params.consentSource === 'NOT_COLLECTED' ||
      !params.proofReference?.trim()
    ) {
      throw new BadRequestError(
        'Consent proof source and reference are required to verify PAN-holder consent',
      );
    }
    consent.adminGate = {
      status: 'VERIFIED',
      verifiedByAdminId: params.adminId as mongoose.Types.ObjectId,
      verifiedAt: now,
      consentSource: params.consentSource,
      proofReference: params.proofReference.trim(),
      revokedAt: null,
      revocationReason: '',
    };
  } else {
    consent.adminGate = {
      ...consent.adminGate,
      status: 'REVOKED',
      verifiedByAdminId: params.adminId as mongoose.Types.ObjectId,
      revokedAt: now,
      revocationReason: params.revocationReason?.trim() || 'Revoked by administrator',
    };
  }

  consent.consentVersion += 1;
  await consent.save();

  const adminDto = toAdminAllotmentConsentDto(application, consent);
  const userDto = toUserAllotmentConsentDto(application, consent);

  await recordAuditLog({
    adminId: params.adminId,
    action: params.status === 'VERIFIED' ? 'ADMIN_CONSENT_VERIFIED' : 'ADMIN_CONSENT_REVOKED',
    entityType: 'ALLOTMENT_CONSENT',
    entityId: consent._id,
    previousValues: previousState,
    newValues: {
      userId: targetUserId.toString(),
      ipoId: targetIpoId.toString(),
      ipoName,
      applicationId: application._id.toString(),
      applicantName: application.applicantName,
      panMasked: adminDto.panMasked,
      userGateStatus: consent.userGate.status,
      adminGateStatus: consent.adminGate.status,
      consentSource: consent.adminGate.consentSource,
      isDualConsentAuthorized: adminDto.isDualConsentAuthorized,
      consentVersion: consent.consentVersion,
    },
  });

  const statusMsg =
    params.status === 'VERIFIED'
      ? `${ipoName}: Administrator verified PAN-holder consent for applicant ${application.applicantName}.`
      : `${ipoName}: Administrator revoked PAN-holder consent for applicant ${application.applicantName}.`;

  const notification = await createNotification({
    userId: targetUserId,
    applicationId: application._id,
    ipoId: targetIpoId,
    type: 'ALLOTMENT_CONSENT_UPDATED',
    message: statusMsg,
  });

  emitAllotmentConsentUpdated(targetUserId.toString(), userDto);
  emitAdminAllotmentConsentUpdated(adminDto);
  emitNotificationNew(targetUserId.toString(), notification);

  return adminDto;
}

export async function bulkVerifyAdminGateConsent(params: {
  adminId: mongoose.Types.ObjectId | string;
  applicationIds: string[];
  status: Extract<AdminConsentStatus, 'VERIFIED' | 'REVOKED'>;
  consentSource?: ConsentProofSource;
  proofReference?: string;
  revocationReason?: string;
}): Promise<{ updatedCount: number; consents: AdminAllotmentConsentDto[] }> {
  const uniqueIds = Array.from(new Set(params.applicationIds));
  const results: AdminAllotmentConsentDto[] = [];
  for (const applicationId of uniqueIds) {
    const updated = await verifyAdminGateConsent({
      adminId: params.adminId,
      applicationId,
      status: params.status,
      consentSource: params.consentSource,
      proofReference: params.proofReference,
      revocationReason: params.revocationReason,
    });
    results.push(updated);
  }
  return { updatedCount: results.length, consents: results };
}

export async function resetConsentOnApplicationMutation(params: {
  adminId: mongoose.Types.ObjectId | string;
  application: IApplication;
  previousUserId: string;
  previousIpoId: string;
  panChanged: boolean;
}): Promise<void> {
  const consent = await AllotmentConsent.findOne({ applicationId: params.application._id });
  if (!consent) {
    return;
  }

  const nextUserId = params.application.userId.toString();
  const nextIpoId = params.application.ipoId.toString();
  const ownershipChanged =
    nextUserId !== params.previousUserId || nextIpoId !== params.previousIpoId;

  if (!ownershipChanged && !params.panChanged) {
    return;
  }

  const previousSnapshot = {
    userGateStatus: consent.userGate.status,
    adminGateStatus: consent.adminGate.status,
    consentVersion: consent.consentVersion,
  };

  if (ownershipChanged) {
    consent.userId = params.application.userId;
    consent.ipoId = params.application.ipoId;
    consent.userGate = {
      status: 'PENDING',
      actorUserId: null,
      updatedAt: null,
      note: '',
    };
  }

  if (ownershipChanged || params.panChanged) {
    consent.adminGate = {
      status: 'PENDING',
      verifiedByAdminId: null,
      verifiedAt: null,
      consentSource: 'NOT_COLLECTED',
      proofReference: '',
      revokedAt: null,
      revocationReason: params.panChanged
        ? 'PAN updated by administrator; PAN-holder re-verification required'
        : 'Application reassigned; fresh dual-gate consent required',
    };
  }

  consent.consentVersion += 1;
  await consent.save();

  const ipoDoc = await Ipo.findById(params.application.ipoId).select('ipoName').lean();
  const entityType: AuditEntityType = 'ALLOTMENT_CONSENT';

  await recordAuditLog({
    adminId: params.adminId,
    action: ownershipChanged
      ? 'CONSENT_RESET_ON_REASSIGNMENT'
      : 'ADMIN_CONSENT_RESET_ON_PAN_CHANGE',
    entityType,
    entityId: consent._id,
    previousValues: previousSnapshot,
    newValues: {
      applicationId: params.application._id.toString(),
      applicantName: params.application.applicantName,
      ipoId: nextIpoId,
      ipoName: ipoDoc?.ipoName ?? 'IPO',
      userGateStatus: consent.userGate.status,
      adminGateStatus: consent.adminGate.status,
      consentVersion: consent.consentVersion,
    },
  });

  const notice = await createNotification({
    userId: params.application.userId,
    applicationId: params.application._id,
    ipoId: params.application.ipoId,
    type: 'ALLOTMENT_CONSENT_UPDATED',
    message: `${ipoDoc?.ipoName ?? 'IPO'}: Automated verification consent for ${params.application.applicantName} was reset after record updates and requires fresh verification.`,
  });
  emitNotificationNew(nextUserId, notice);
}
