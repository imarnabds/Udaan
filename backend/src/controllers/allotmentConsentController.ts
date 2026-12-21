import type { Request, Response } from 'express';
import { getEnvConfig } from '../config/env.js';
import {
  AllotmentConsent,
  type AdminConsentStatus,
  type ConsentProofSource,
  type UserConsentStatus,
} from '../models/AllotmentConsent.js';
import { Application } from '../models/Application.js';
import { Ipo, type RegistrarCode } from '../models/Ipo.js';
import {
  bulkUpdateUserGateConsentForIpo,
  bulkVerifyAdminGateConsent,
  getConsentMapByApplicationIds,
  updateUserGateConsent,
  verifyAdminGateConsent,
} from '../services/allotment/consentService.js';
import {
  clearMockAllotmentFixtures,
  setMockAllotmentFixtures,
} from '../services/allotment/providers/mockAllotmentProvider.js';
import { assessIpoProviderFeasibility } from '../services/allotment/providers/providerFeasibility.js';
import { listAllRegistrarDescriptors } from '../services/allotment/providers/providerRegistry.js';
import { recordAuditLog } from '../services/auditService.js';
import { toAdminAllotmentConsentDto, toIpoDto, toUserAllotmentConsentDto } from '../utils/dto.js';
import { ForbiddenError, NotFoundError } from '../utils/errors.js';
import { escapeRegex } from '../utils/regex.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';

async function applyConsentFilterConditions(params: {
  baseFilter: Record<string, unknown>;
  userGateStatus: 'ALL' | UserConsentStatus;
  adminGateStatus?: 'ALL' | AdminConsentStatus;
  dualAuthorized?: 'all' | 'true' | 'false';
}): Promise<Record<string, unknown>> {
  const filter = { ...params.baseFilter };
  const andConditions: Array<Record<string, unknown>> = [];

  if (params.userGateStatus !== 'ALL') {
    if (params.userGateStatus === 'PENDING') {
      const nonPending = await AllotmentConsent.find({
        'userGate.status': { $in: ['GRANTED', 'REVOKED'] },
      })
        .select('applicationId')
        .lean();
      if (nonPending.length > 0) {
        andConditions.push({ _id: { $nin: nonPending.map((c) => c.applicationId) } });
      }
    } else {
      const matching = await AllotmentConsent.find({
        'userGate.status': params.userGateStatus,
      })
        .select('applicationId')
        .lean();
      andConditions.push({ _id: { $in: matching.map((c) => c.applicationId) } });
    }
  }

  if (params.adminGateStatus && params.adminGateStatus !== 'ALL') {
    if (params.adminGateStatus === 'PENDING') {
      const nonPending = await AllotmentConsent.find({
        'adminGate.status': { $in: ['VERIFIED', 'REVOKED'] },
      })
        .select('applicationId')
        .lean();
      if (nonPending.length > 0) {
        andConditions.push({ _id: { $nin: nonPending.map((c) => c.applicationId) } });
      }
    } else {
      const matching = await AllotmentConsent.find({
        'adminGate.status': params.adminGateStatus,
      })
        .select('applicationId')
        .lean();
      andConditions.push({ _id: { $in: matching.map((c) => c.applicationId) } });
    }
  }

  if (params.dualAuthorized === 'true') {
    const matching = await AllotmentConsent.find({
      'userGate.status': 'GRANTED',
      'adminGate.status': 'VERIFIED',
    })
      .select('applicationId')
      .lean();
    andConditions.push({ _id: { $in: matching.map((c) => c.applicationId) } });
  } else if (params.dualAuthorized === 'false') {
    const authorized = await AllotmentConsent.find({
      'userGate.status': 'GRANTED',
      'adminGate.status': 'VERIFIED',
    })
      .select('applicationId')
      .lean();
    if (authorized.length > 0) {
      andConditions.push({ _id: { $nin: authorized.map((c) => c.applicationId) } });
    }
  }

  if (andConditions.length > 0) {
    filter.$and = andConditions;
  }
  return filter;
}

export async function listUserAllotmentConsentsController(
  req: Request,
  res: Response,
): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { page, limit, search, ipoId, userGateStatus } = req.validatedQuery as {
    page: number;
    limit: number;
    search: string;
    ipoId?: string;
    userGateStatus: 'ALL' | UserConsentStatus;
  };

  const baseFilter: Record<string, unknown> = {
    userId: authenticatedUserId,
    isDeleted: false,
  };
  if (ipoId) baseFilter.ipoId = ipoId;
  if (search) baseFilter.applicantName = new RegExp(escapeRegex(search), 'i');

  const filter = await applyConsentFilterConditions({ baseFilter, userGateStatus });
  const skip = (page - 1) * limit;

  // Strictly exclude panEncrypted on user-facing queries
  const [applications, total] = await Promise.all([
    Application.find(filter)
      .select('-panEncrypted')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('ipoId', 'ipoName companyName status registrarCode autoAllotmentCheckEnabled'),
    Application.countDocuments(filter),
  ]);

  const consentMap = await getConsentMapByApplicationIds(applications.map((a) => a._id));
  const items = applications.map((app) =>
    toUserAllotmentConsentDto(app, consentMap.get(app._id.toString()) ?? null),
  );

  sendPaginated(res, items, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function updateUserApplicationConsentController(
  req: Request,
  res: Response,
): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const { status, note } = req.validatedBody as {
    status: 'GRANTED' | 'REVOKED';
    note: string;
  };

  const consent = await updateUserGateConsent({
    authenticatedUserId,
    applicationId: id,
    status,
    note,
  });

  sendSuccess(res, { consent });
}

export async function bulkUpdateUserIpoConsentController(
  req: Request,
  res: Response,
): Promise<void> {
  const authenticatedUserId = req.auth!.user._id;
  const { ipoId } = req.validatedParams as { ipoId: string };
  const { status, note } = req.validatedBody as {
    status: 'GRANTED' | 'REVOKED';
    note: string;
  };

  const result = await bulkUpdateUserGateConsentForIpo({
    authenticatedUserId,
    ipoId,
    status,
    note,
  });

  sendSuccess(res, result);
}

export async function listAdminAllotmentConsentsController(
  req: Request,
  res: Response,
): Promise<void> {
  const { page, limit, search, userId, ipoId, userGateStatus, adminGateStatus, dualAuthorized } =
    req.validatedQuery as {
      page: number;
      limit: number;
      search: string;
      userId?: string;
      ipoId?: string;
      userGateStatus: 'ALL' | UserConsentStatus;
      adminGateStatus: 'ALL' | AdminConsentStatus;
      dualAuthorized: 'all' | 'true' | 'false';
    };

  const baseFilter: Record<string, unknown> = { isDeleted: false };
  if (userId) baseFilter.userId = userId;
  if (ipoId) baseFilter.ipoId = ipoId;
  if (search) baseFilter.applicantName = new RegExp(escapeRegex(search), 'i');

  const filter = await applyConsentFilterConditions({
    baseFilter,
    userGateStatus,
    adminGateStatus,
    dualAuthorized,
  });

  const skip = (page - 1) * limit;
  const [applications, total] = await Promise.all([
    Application.find(filter)
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('userId', 'name username')
      .populate('ipoId', 'ipoName companyName status registrarCode autoAllotmentCheckEnabled'),
    Application.countDocuments(filter),
  ]);

  const consentMap = await getConsentMapByApplicationIds(applications.map((a) => a._id));
  const items = applications.map((app) =>
    toAdminAllotmentConsentDto(app, consentMap.get(app._id.toString()) ?? null),
  );

  sendPaginated(res, items, {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function verifyAdminConsentController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const payload = req.validatedBody as {
    status: 'VERIFIED' | 'REVOKED';
    consentSource?: ConsentProofSource;
    proofReference?: string;
    revocationReason?: string;
  };

  const consent = await verifyAdminGateConsent({
    adminId,
    applicationId: id,
    status: payload.status,
    consentSource: payload.consentSource,
    proofReference: payload.proofReference,
    revocationReason: payload.revocationReason,
  });

  sendSuccess(res, { consent });
}

export async function bulkVerifyAdminConsentController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const payload = req.validatedBody as {
    applicationIds: string[];
    status: 'VERIFIED' | 'REVOKED';
    consentSource?: ConsentProofSource;
    proofReference?: string;
    revocationReason?: string;
  };

  const result = await bulkVerifyAdminGateConsent({
    adminId,
    applicationIds: payload.applicationIds,
    status: payload.status,
    consentSource: payload.consentSource,
    proofReference: payload.proofReference,
    revocationReason: payload.revocationReason,
  });

  sendSuccess(res, result);
}

export async function listAllotmentProvidersController(
  _req: Request,
  res: Response,
): Promise<void> {
  const config = getEnvConfig();
  sendSuccess(res, {
    providers: listAllRegistrarDescriptors(),
    environment: {
      nodeEnv: config.nodeEnv,
      mockProviderEnabled: config.allotmentMockProviderEnabled,
      externalProvidersEnabled: config.allotmentExternalProvidersEnabled,
      schedulerEnabled: config.allotmentSchedulerEnabled,
      schedulerIntervalMs: config.allotmentSchedulerIntervalMs,
    },
  });
}

export async function getIpoFeasibilityController(req: Request, res: Response): Promise<void> {
  const { id } = req.validatedParams as { id: string };
  const ipo = await Ipo.findById(id);
  if (!ipo) {
    throw new NotFoundError('IPO record not found');
  }

  const feasibility = assessIpoProviderFeasibility(ipo);
  const apps = await Application.find({ ipoId: ipo._id, isDeleted: false })
    .select('_id status')
    .lean();
  const consents = await AllotmentConsent.find({
    applicationId: { $in: apps.map((a) => a._id) },
  }).lean();
  const consentMap = new Map(consents.map((c) => [c.applicationId.toString(), c]));

  let totalApplied = 0;
  let dualConsentReady = 0;
  let userGatePending = 0;
  let adminGatePending = 0;
  let revokedCount = 0;
  let decidedCount = 0;

  for (const app of apps) {
    if (app.status !== 'APPLIED') {
      decidedCount += 1;
      continue;
    }
    totalApplied += 1;
    const c = consentMap.get(app._id.toString());
    const uStatus = c?.userGate.status ?? 'PENDING';
    const aStatus = c?.adminGate.status ?? 'PENDING';
    if (uStatus === 'GRANTED' && aStatus === 'VERIFIED') {
      dualConsentReady += 1;
    } else if (uStatus === 'REVOKED' || aStatus === 'REVOKED') {
      revokedCount += 1;
    } else {
      if (uStatus === 'PENDING') userGatePending += 1;
      if (aStatus === 'PENDING') adminGatePending += 1;
    }
  }

  sendSuccess(res, {
    feasibility,
    readiness: {
      totalActiveApplications: apps.length,
      totalApplied,
      decidedCount,
      dualConsentReady,
      userGatePending,
      adminGatePending,
      revokedCount,
    },
  });
}

export async function updateIpoRegistrarConfigController(
  req: Request,
  res: Response,
): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const payload = req.validatedBody as {
    registrarCode: RegistrarCode;
    registrarReferenceId: string;
    autoAllotmentCheckEnabled: boolean;
  };

  const ipo = await Ipo.findById(id);
  if (!ipo) {
    throw new NotFoundError('IPO record not found');
  }

  const prev = {
    registrarCode: ipo.registrarCode ?? 'NONE',
    registrarReferenceId: ipo.registrarReferenceId ?? '',
    autoAllotmentCheckEnabled: Boolean(ipo.autoAllotmentCheckEnabled),
  };

  ipo.registrarCode = payload.registrarCode;
  ipo.registrarReferenceId = payload.registrarReferenceId;
  ipo.autoAllotmentCheckEnabled = payload.autoAllotmentCheckEnabled;
  await ipo.save();

  await recordAuditLog({
    adminId,
    action: 'UPDATE_IPO_REGISTRAR_CONFIG',
    entityType: 'ALLOTMENT_PROVIDER',
    entityId: ipo._id,
    previousValues: prev,
    newValues: {
      ipoId: ipo._id.toString(),
      ipoName: ipo.ipoName,
      registrarCode: ipo.registrarCode,
      registrarReferenceId: ipo.registrarReferenceId,
      autoAllotmentCheckEnabled: ipo.autoAllotmentCheckEnabled,
    },
  });

  sendSuccess(res, {
    ipo: toIpoDto(ipo),
    feasibility: assessIpoProviderFeasibility(ipo),
  });
}

export async function seedMockFixturesController(req: Request, res: Response): Promise<void> {
  const config = getEnvConfig();
  if (config.nodeEnv === 'production' || !config.allotmentMockProviderEnabled) {
    throw new ForbiddenError(
      'Mock allotment fixtures can only be configured in local development/test mode',
      'MOCK_PROVIDER_DISABLED',
    );
  }

  const adminId = req.auth!.user._id;
  const { ipoId, entries } = req.validatedBody as {
    ipoId: string;
    entries: Array<{
      pan: string;
      outcome:
        | 'ALLOTTED'
        | 'NOT_ALLOTTED'
        | 'RESULT_NOT_PUBLISHED'
        | 'AMBIGUOUS'
        | 'NOT_FOUND'
        | 'PROVIDER_UNAVAILABLE';
      allottedUnits?: number;
      remarks?: string;
    }>;
  };

  const ipo = await Ipo.findById(ipoId).select('_id ipoName').lean();
  if (!ipo) {
    throw new NotFoundError('IPO record not found');
  }

  clearMockAllotmentFixtures(ipoId);
  setMockAllotmentFixtures(ipoId, entries);

  // Never log plaintext PANs from fixture payload in audit logs
  await recordAuditLog({
    adminId,
    action: 'SEED_LOCAL_MOCK_ALLOTMENT_FIXTURES',
    entityType: 'ALLOTMENT_PROVIDER',
    entityId: ipo._id,
    previousValues: null,
    newValues: {
      ipoId,
      ipoName: ipo.ipoName,
      entryCount: entries.length,
    },
  });

  sendSuccess(res, {
    seeded: true,
    ipoId,
    entryCount: entries.length,
  });
}
