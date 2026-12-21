import type { Request, Response } from 'express';
import multer from 'multer';
import { AllotmentCheckRun } from '../models/AllotmentCheckRun.js';
import { AllotmentImportBatch, type ImportBatchApplyMode } from '../models/AllotmentImportBatch.js';
import {
  AllotmentVerificationRecord,
  type VerificationReviewState,
} from '../models/AllotmentVerificationRecord.js';
import { Application, type ApplicationStatus } from '../models/Application.js';
import type { RegistrarCode } from '../models/Ipo.js';
import { verifyApplicationWithProviderGuard } from '../services/allotment/allotmentProviderExecutor.js';
import {
  getAllotmentSchedulerStatus,
  runAllotmentVerificationSweep,
} from '../services/allotment/allotmentScheduler.js';
import {
  importOfficialAllotmentReport,
  refreshImportBatchSummary,
  resolveVerificationRecord,
} from '../services/allotment/matchingEngine.js';
import { recordAuditLog } from '../services/auditService.js';
import { decryptSensitiveField, maskPan } from '../services/encryptionService.js';
import {
  toAllotmentCheckRunDto,
  toAllotmentImportBatchDto,
  toAllotmentVerificationRecordDto,
} from '../utils/dto.js';
import { BadRequestError, NotFoundError } from '../utils/errors.js';
import { escapeRegex } from '../utils/regex.js';
import { sendPaginated, sendSuccess } from '../utils/response.js';
import { importReportBodySchema } from '../validators/allotmentValidator.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 2 * 1024 * 1024,
    files: 1,
  },
  fileFilter: (_req, file, cb) => {
    const lower = file.originalname.trim().toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.xlsx')) {
      cb(
        new BadRequestError(
          'Only .csv and .xlsx files are accepted',
          undefined,
          'UNSUPPORTED_FILE_TYPE',
        ),
      );
      return;
    }
    cb(null, true);
  },
});

export const uploadReportMiddleware = upload.single('reportFile');

export async function importAllotmentReportController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  if (!req.file) {
    throw new BadRequestError(
      'Please upload a .csv or .xlsx allotment report file',
      undefined,
      'MISSING_FILE',
    );
  }

  const parsedBody = importReportBodySchema.safeParse(req.body);
  if (!parsedBody.success) {
    throw new BadRequestError(
      'Invalid report import parameters',
      parsedBody.error.issues,
      'VALIDATION_ERROR',
    );
  }

  const { ipoId, sourceRegistrar, applyMode } = parsedBody.data as {
    ipoId: string;
    sourceRegistrar?: RegistrarCode;
    applyMode: ImportBatchApplyMode;
  };

  const result = await importOfficialAllotmentReport({
    ipoId,
    adminId,
    buffer: req.file.buffer,
    originalName: req.file.originalname,
    sourceRegistrar,
    applyMode,
  });

  await result.batch.populate('ipoId', 'ipoName companyName');

  sendSuccess(
    res,
    {
      batch: toAllotmentImportBatchDto(result.batch),
      records: result.records.map(toAllotmentVerificationRecordDto),
    },
    201,
  );
}

export async function applyImportBatchExactMatchesController(
  req: Request,
  res: Response,
): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };

  const batch = await AllotmentImportBatch.findById(id).populate('ipoId', 'ipoName companyName');
  if (!batch) {
    throw new NotFoundError('Import batch not found');
  }

  const pendingExactRecords = await AllotmentVerificationRecord.find({
    batchId: batch._id,
    matchType: 'EXACT_PAN',
    reviewState: 'PENDING_REVIEW',
    reportedOutcome: { $in: ['ALLOTTED', 'NOT_ALLOTTED'] },
  }).sort({ rowNumber: 1, createdAt: 1 });

  let appliedCount = 0;
  let skippedCount = 0;
  const processedAppIds = new Set<string>();

  try {
    for (const record of pendingExactRecords) {
      const appIdStr = record.applicationId?.toString();
      if (!appIdStr) {
        await resolveVerificationRecord({
          recordId: record._id.toString(),
          adminId,
          action: 'DISMISS',
          remarks: 'Skipped during batch exact-match apply: missing linked application',
        });
        skippedCount += 1;
        continue;
      }

      if (processedAppIds.has(appIdStr)) {
        await resolveVerificationRecord({
          recordId: record._id.toString(),
          adminId,
          action: 'DISMISS',
          remarks: 'Skipped duplicate exact-PAN row in same import batch',
        });
        skippedCount += 1;
        continue;
      }

      const app = await Application.findById(appIdStr).select('status isDeleted').lean();
      if (!app || app.isDeleted) {
        await resolveVerificationRecord({
          recordId: record._id.toString(),
          adminId,
          action: 'DISMISS',
          remarks: 'Skipped during batch apply: application was deleted',
        });
        skippedCount += 1;
        continue;
      }

      if (app.status !== 'APPLIED') {
        await resolveVerificationRecord({
          recordId: record._id.toString(),
          adminId,
          action: 'DISMISS',
          remarks: `Skipped during batch apply: application already has status "${app.status}"`,
        });
        skippedCount += 1;
        continue;
      }

      await resolveVerificationRecord({
        recordId: record._id.toString(),
        adminId,
        action: 'APPROVE_AND_APPLY',
        targetStatus: record.reportedOutcome as Extract<
          ApplicationStatus,
          'ALLOTTED' | 'NOT_ALLOTTED'
        >,
        remarks: 'Approved via batch exact-match apply',
      });
      processedAppIds.add(appIdStr);
      appliedCount += 1;
    }
  } finally {
    await refreshImportBatchSummary(batch._id, 'APPLY_EXACT_MATCHES');
  }

  const refreshedBatch =
    (await AllotmentImportBatch.findById(batch._id).populate('ipoId', 'ipoName companyName')) ??
    batch;

  await recordAuditLog({
    adminId,
    action: 'APPLY_IMPORT_BATCH_EXACT_MATCHES',
    entityType: 'ALLOTMENT_IMPORT',
    entityId: refreshedBatch._id,
    previousValues: null,
    newValues: {
      batchId: refreshedBatch._id.toString(),
      appliedCount,
      skippedCount,
      status: refreshedBatch.status,
      summary: refreshedBatch.summary,
    },
  });

  sendSuccess(res, {
    batch: toAllotmentImportBatchDto(refreshedBatch),
    appliedCount,
    skippedCount,
  });
}

export async function listImportBatchesController(req: Request, res: Response): Promise<void> {
  const { page, limit, ipoId, search } = req.validatedQuery as {
    page: number;
    limit: number;
    ipoId?: string;
    search: string;
  };

  const filter: Record<string, unknown> = {};
  if (ipoId) filter.ipoId = ipoId;
  if (search) filter.fileName = new RegExp(escapeRegex(search), 'i');

  const skip = (page - 1) * limit;
  const [batches, total] = await Promise.all([
    AllotmentImportBatch.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('ipoId', 'ipoName companyName'),
    AllotmentImportBatch.countDocuments(filter),
  ]);

  sendPaginated(res, batches.map(toAllotmentImportBatchDto), {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function listVerificationRecordsController(
  req: Request,
  res: Response,
): Promise<void> {
  const { page, limit, search, ipoId, batchId, reviewState, reportedOutcome } =
    req.validatedQuery as {
      page: number;
      limit: number;
      search: string;
      ipoId?: string;
      batchId?: string;
      reviewState: 'ALL' | VerificationReviewState;
      reportedOutcome: string;
    };

  const filter: Record<string, unknown> = {};
  if (ipoId) filter.ipoId = ipoId;
  if (batchId) filter.batchId = batchId;
  if (reviewState !== 'ALL') filter.reviewState = reviewState;
  if (reportedOutcome && reportedOutcome !== 'ALL') {
    filter.reportedOutcome = reportedOutcome;
  }
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    filter.$or = [
      { applicantNameSnapshot: regex },
      { remarks: regex },
      { externalReference: regex },
    ];
  }

  const skip = (page - 1) * limit;
  const [records, total] = await Promise.all([
    AllotmentVerificationRecord.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('ipoId', 'ipoName')
      .populate('userId', 'name username'),
    AllotmentVerificationRecord.countDocuments(filter),
  ]);

  sendPaginated(res, records.map(toAllotmentVerificationRecordDto), {
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  });
}

export async function resolveVerificationRecordController(
  req: Request,
  res: Response,
): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };
  const payload = req.validatedBody as {
    action: 'APPROVE_AND_APPLY' | 'DISMISS';
    targetStatus?: Extract<ApplicationStatus, 'ALLOTTED' | 'NOT_ALLOTTED'>;
    remarks?: string;
  };

  const updated = await resolveVerificationRecord({
    recordId: id,
    adminId,
    action: payload.action,
    targetStatus: payload.targetStatus,
    remarks: payload.remarks,
  });

  await updated.populate('ipoId', 'ipoName');
  await updated.populate('userId', 'name username');

  sendSuccess(res, { record: toAllotmentVerificationRecordDto(updated) });
}

export async function triggerAllotmentRunController(req: Request, res: Response): Promise<void> {
  const adminId = req.auth!.user._id;
  const { ipoId, forceRetry } = req.validatedBody as {
    ipoId?: string;
    forceRetry: boolean;
  };

  const runDoc = await runAllotmentVerificationSweep({
    trigger: 'MANUAL_ADMIN',
    adminId,
    targetIpoId: ipoId,
    forceRetry,
  });

  sendSuccess(res, {
    run: toAllotmentCheckRunDto(runDoc),
    scheduler: getAllotmentSchedulerStatus(),
  });
}

export async function listAllotmentRunsController(req: Request, res: Response): Promise<void> {
  const { page, limit, ipoId } = req.validatedQuery as {
    page: number;
    limit: number;
    ipoId?: string;
  };

  const filter: Record<string, unknown> = {};
  if (ipoId) filter.ipoId = ipoId;

  const skip = (page - 1) * limit;
  const [runs, total] = await Promise.all([
    AllotmentCheckRun.find(filter).sort({ startedAt: -1 }).skip(skip).limit(limit),
    AllotmentCheckRun.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: {
      items: runs.map(toAllotmentCheckRunDto),
      scheduler: getAllotmentSchedulerStatus(),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    },
  });
}

export async function triggerSingleApplicationCheckController(
  req: Request,
  res: Response,
): Promise<void> {
  const adminId = req.auth!.user._id;
  const { id } = req.validatedParams as { id: string };

  const execRes = await verifyApplicationWithProviderGuard({
    applicationId: id,
    actorId: adminId,
    trigger: 'MANUAL_ADMIN',
  });

  let verificationRecord = null;
  if (execRes.executedProvider) {
    let reviewState: VerificationReviewState = 'PENDING_REVIEW';
    let nextRetryAt: Date | null = null;
    if (
      execRes.statusUpdated &&
      (execRes.nextStatus === 'ALLOTTED' || execRes.nextStatus === 'NOT_ALLOTTED')
    ) {
      reviewState = 'AUTO_APPLIED';
    } else if (execRes.result.shouldRetry && !execRes.result.requiresAdminReview) {
      reviewState = 'RETRY_SCHEDULED';
      nextRetryAt = new Date(Date.now() + 15 * 60 * 1000);
    }

    const app = execRes.application;
    const ipoId = (app.ipoId as { _id?: typeof app.ipoId })._id ?? app.ipoId;
    const userId = (app.userId as { _id?: typeof app.userId })._id ?? app.userId;
    const panMasked = maskPan(decryptSensitiveField(app.panEncrypted));

    const createdRecord = await AllotmentVerificationRecord.create({
      ipoId,
      applicationId: app._id,
      userId,
      sourceType: execRes.result.mechanism === 'MOCK_SYNTHETIC' ? 'MOCK_PROVIDER' : 'OFFICIAL_API',
      providerCode: execRes.result.providerCode,
      applicantNameSnapshot: app.applicantName,
      panMasked,
      externalReference: execRes.result.externalReference,
      matchType: 'PROVIDER_LOOKUP',
      confidence: execRes.statusUpdated ? 1.0 : 0.5,
      reportedOutcome: execRes.result.outcome,
      allottedUnits: execRes.result.allottedUnits,
      previousApplicationStatus: execRes.previousStatus,
      appliedStatus: execRes.statusUpdated ? execRes.nextStatus : null,
      dualConsentAuthorized: true,
      reviewState,
      retryCount: execRes.result.shouldRetry ? 1 : 0,
      nextRetryAt,
      remarks: execRes.result.message,
      resolvedByAdminId: reviewState === 'AUTO_APPLIED' ? adminId : null,
      resolvedAt: reviewState === 'AUTO_APPLIED' ? new Date() : null,
    });
    verificationRecord = toAllotmentVerificationRecordDto(createdRecord);
  }

  sendSuccess(res, {
    executedProvider: execRes.executedProvider,
    previousStatus: execRes.previousStatus,
    nextStatus: execRes.nextStatus,
    statusUpdated: execRes.statusUpdated,
    result: execRes.result,
    eligibility: execRes.eligibility,
    ...(verificationRecord ? { record: verificationRecord } : {}),
  });
}
