import crypto from 'node:crypto';
import type mongoose from 'mongoose';
import { getEnvConfig } from '../../config/env.js';
import {
  AllotmentImportBatch,
  type IAllotmentImportBatch,
  type ImportBatchApplyMode,
} from '../../models/AllotmentImportBatch.js';
import {
  AllotmentVerificationRecord,
  type IAllotmentVerificationRecord,
  type VerificationMatchType,
  type VerificationReviewState,
} from '../../models/AllotmentVerificationRecord.js';
import {
  Application,
  type ApplicationStatus,
  type IApplication,
} from '../../models/Application.js';
import { Ipo, type RegistrarCode } from '../../models/Ipo.js';
import {
  emitAllotmentRunUpdated,
  emitApplicationUpdated,
  emitNotificationNew,
} from '../../sockets/socketServer.js';
import { toUserApplicationDto } from '../../utils/dto.js';
import { BadRequestError, NotFoundError } from '../../utils/errors.js';
import { recordAuditLog } from '../auditService.js';
import { decryptSensitiveField, maskPan } from '../encryptionService.js';
import { createNotification } from '../notificationService.js';
import { getConsentMapByApplicationIds, isConsentDualAuthorized } from './consentService.js';
import { parseAllotmentReportBuffer, type ParsedReportRow } from './reportParser.js';

const STATUS_LABEL: Record<ApplicationStatus, string> = {
  APPLIED: 'Applied',
  ALLOTTED: 'Allotted',
  NOT_ALLOTTED: 'Not Allotted',
};

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

function computePanHmac(pan: string): string {
  const key = getEnvConfig().dataEncryptionKey;
  return crypto.createHmac('sha256', key).update(pan.trim().toUpperCase()).digest('hex');
}

interface CandidateEntry {
  app: IApplication;
  panPlain: string;
  upiPlain: string;
  normalizedName: string;
  dualConsentAuthorized: boolean;
}

async function applyVerifiedApplicationStatus(params: {
  app: IApplication;
  nextStatus: Extract<ApplicationStatus, 'ALLOTTED' | 'NOT_ALLOTTED'>;
  adminId: mongoose.Types.ObjectId | string;
  ipoName: string;
  sourceLabel: string;
}): Promise<{ previousStatus: ApplicationStatus; updated: boolean }> {
  const previousStatus = params.app.status;
  if (previousStatus !== 'APPLIED') {
    return { previousStatus, updated: false };
  }

  params.app.status = params.nextStatus;
  params.app.updatedBy = params.adminId as mongoose.Types.ObjectId;
  await params.app.save();
  await params.app.populate('ipoId', 'ipoName companyName ipoPrice status');

  const userIdStr =
    (params.app.userId as { _id?: mongoose.Types.ObjectId })._id?.toString() ??
    params.app.userId.toString();

  const userSocketDto = toUserApplicationDto(params.app);
  const notification = await createNotification({
    userId: userIdStr,
    applicationId: params.app._id,
    ipoId: (params.app.ipoId as { _id?: mongoose.Types.ObjectId })._id ?? params.app.ipoId,
    type: 'ALLOTMENT_RESULT_VERIFIED',
    message: `${params.ipoName}: Allotment verified (${params.sourceLabel}) for applicant ${params.app.applicantName} — Status updated to "${STATUS_LABEL[params.nextStatus]}".`,
  });

  // Never emits PAN to user room or notifications
  emitApplicationUpdated(userIdStr, userSocketDto);
  emitNotificationNew(userIdStr, notification);

  return { previousStatus, updated: true };
}

export interface ImportAllotmentReportResult {
  batch: IAllotmentImportBatch;
  records: IAllotmentVerificationRecord[];
}

export async function importOfficialAllotmentReport(params: {
  ipoId: string;
  adminId: mongoose.Types.ObjectId | string;
  buffer: Buffer;
  originalName: string;
  sourceRegistrar?: RegistrarCode;
  applyMode: ImportBatchApplyMode;
}): Promise<ImportAllotmentReportResult> {
  const ipo = await Ipo.findById(params.ipoId);
  if (!ipo) {
    throw new NotFoundError('IPO record not found');
  }

  const parsed = await parseAllotmentReportBuffer({
    buffer: params.buffer,
    originalName: params.originalName,
  });

  // Detect conflicting outcomes for identical PAN rows inside the uploaded file
  const outcomesByPan = new Map<string, Set<ParsedReportRow['outcome']>>();
  for (const row of parsed.rows) {
    if (!row.pan) continue;
    const set = outcomesByPan.get(row.pan) ?? new Set<ParsedReportRow['outcome']>();
    set.add(row.outcome);
    outcomesByPan.set(row.pan, set);
  }

  const activeApps = await Application.find({
    ipoId: ipo._id,
    isDeleted: false,
  })
    .populate('userId', 'name username')
    .populate('ipoId', 'ipoName companyName ipoPrice status');

  const consentMap = await getConsentMapByApplicationIds(activeApps.map((a) => a._id));

  const byPan = new Map<string, CandidateEntry[]>();
  const byNameAndUpi = new Map<string, CandidateEntry[]>();
  const byNameOnly = new Map<string, CandidateEntry[]>();

  for (const app of activeApps) {
    const panPlain = decryptSensitiveField(app.panEncrypted).trim().toUpperCase();
    const upiPlain = decryptSensitiveField(app.upiEncrypted).trim().toLowerCase();
    const normalizedName = normalizeName(app.applicantName);
    const consent = consentMap.get(app._id.toString()) ?? null;

    const entry: CandidateEntry = {
      app,
      panPlain,
      upiPlain,
      normalizedName,
      dualConsentAuthorized: isConsentDualAuthorized(consent),
    };

    const panList = byPan.get(panPlain) ?? [];
    panList.push(entry);
    byPan.set(panPlain, panList);

    if (normalizedName && upiPlain) {
      const nuKey = `${normalizedName}::${upiPlain}`;
      const nuList = byNameAndUpi.get(nuKey) ?? [];
      nuList.push(entry);
      byNameAndUpi.set(nuKey, nuList);
    }

    if (normalizedName) {
      const nList = byNameOnly.get(normalizedName) ?? [];
      nList.push(entry);
      byNameOnly.set(normalizedName, nList);
    }
  }

  const sourceRegistrar = params.sourceRegistrar ?? ipo.registrarCode ?? 'NONE';
  const batch = await AllotmentImportBatch.create({
    ipoId: ipo._id,
    uploadedByAdminId: params.adminId,
    sourceRegistrar,
    fileName: params.originalName.trim().slice(0, 200),
    fileType: parsed.fileType,
    fileSha256: parsed.fileSha256,
    applyMode: params.applyMode,
    status: 'PREVIEWED',
  });

  const summary = {
    totalRows: parsed.rows.length,
    exactMatches: 0,
    appliedCount: 0,
    pendingReviewCount: 0,
    unmatchedCount: 0,
    ambiguousCount: 0,
    notPublishedCount: 0,
    skippedAlreadyDecidedCount: 0,
  };

  const createdRecords: IAllotmentVerificationRecord[] = [];
  const appliedAppIdsInBatch = new Set<string>();

  for (const row of parsed.rows) {
    let matchedEntry: CandidateEntry | null = null;
    let matchType: VerificationMatchType = 'UNMATCHED';
    let confidence = 0;
    let remarks = row.rawRemarks;
    let reviewState: VerificationReviewState = 'PENDING_REVIEW';
    let appliedStatus: ApplicationStatus | null = null;
    let previousApplicationStatus: ApplicationStatus | null = null;

    const panMaskedSnapshot = row.pan ? maskPan(row.pan) : '**********';
    const panHmacSnapshot = row.pan ? computePanHmac(row.pan) : '';

    if (row.pan) {
      const conflictingOutcomes = outcomesByPan.get(row.pan);
      if (conflictingOutcomes && conflictingOutcomes.size > 1) {
        matchType = 'AMBIGUOUS';
        confidence = 0.5;
        remarks =
          'Conflicting allotment outcomes found for this PAN across multiple rows in the report.';
        summary.ambiguousCount += 1;
      } else {
        const panMatches = byPan.get(row.pan) ?? [];
        if (panMatches.length === 1) {
          matchedEntry = panMatches[0]!;
          matchType = 'EXACT_PAN';
          confidence = 1.0;
          summary.exactMatches += 1;
        } else if (panMatches.length > 1) {
          matchType = 'AMBIGUOUS';
          confidence = 0.7;
          remarks = 'Multiple active applications match this PAN under the selected IPO.';
          summary.ambiguousCount += 1;
        }
      }
    }

    if (!matchedEntry && matchType === 'UNMATCHED') {
      const normName = normalizeName(row.applicantName);
      if (normName && row.upiId) {
        const nuMatches = byNameAndUpi.get(`${normName}::${row.upiId}`) ?? [];
        if (nuMatches.length === 1) {
          matchedEntry = nuMatches[0]!;
          matchType = 'NAME_AND_UPI';
          confidence = 0.85;
          remarks =
            remarks || 'Matched by normalized name and UPI ID; admin confirmation required.';
        } else if (nuMatches.length > 1) {
          matchType = 'AMBIGUOUS';
          confidence = 0.5;
          remarks = 'Multiple applications match name + UPI ID.';
          summary.ambiguousCount += 1;
        }
      }
      if (!matchedEntry && matchType === 'UNMATCHED' && normName) {
        const nameMatches = byNameOnly.get(normName) ?? [];
        if (nameMatches.length === 1) {
          matchedEntry = nameMatches[0]!;
          matchType = 'NAME_ONLY';
          confidence = 0.65;
          remarks = remarks || 'Matched by applicant name only; admin confirmation required.';
        } else if (nameMatches.length > 1) {
          matchType = 'AMBIGUOUS';
          confidence = 0.4;
          remarks = 'Multiple applications share this applicant name; manual review required.';
          summary.ambiguousCount += 1;
        }
      }
    }

    if (matchType === 'UNMATCHED') {
      summary.unmatchedCount += 1;
      remarks = remarks || 'No matching active applicant found under this IPO.';
    }

    if (row.outcome === 'RESULT_NOT_PUBLISHED') {
      summary.notPublishedCount += 1;
      reviewState = 'RETRY_SCHEDULED';
      remarks = remarks || 'Report indicates result not published yet; Applied status retained.';
    } else if (row.outcome === 'AMBIGUOUS' && matchType !== 'AMBIGUOUS') {
      summary.ambiguousCount += 1;
      remarks =
        remarks || 'Unrecognized or ambiguous status in uploaded report; Applied status retained.';
    }

    if (matchedEntry) {
      previousApplicationStatus = matchedEntry.app.status;
      if (matchedEntry.app.status !== 'APPLIED') {
        reviewState = 'DISMISSED';
        summary.skippedAlreadyDecidedCount += 1;
        remarks =
          remarks ||
          `Application already has status "${STATUS_LABEL[matchedEntry.app.status]}"; skipped automatic update.`;
      } else if (
        params.applyMode === 'APPLY_EXACT_MATCHES' &&
        matchType === 'EXACT_PAN' &&
        (row.outcome === 'ALLOTTED' || row.outcome === 'NOT_ALLOTTED') &&
        !appliedAppIdsInBatch.has(matchedEntry.app._id.toString())
      ) {
        const appliedRes = await applyVerifiedApplicationStatus({
          app: matchedEntry.app,
          nextStatus: row.outcome,
          adminId: params.adminId,
          ipoName: ipo.ipoName,
          sourceLabel: 'Official Report Import',
        });
        if (appliedRes.updated) {
          appliedStatus = row.outcome;
          reviewState = 'AUTO_APPLIED';
          appliedAppIdsInBatch.add(matchedEntry.app._id.toString());
          summary.appliedCount += 1;
        }
      }
    }

    if (reviewState === 'PENDING_REVIEW') {
      summary.pendingReviewCount += 1;
    }

    const record = await AllotmentVerificationRecord.create({
      ipoId: ipo._id,
      applicationId: matchedEntry?.app._id ?? null,
      userId: matchedEntry
        ? ((matchedEntry.app.userId as { _id?: mongoose.Types.ObjectId })._id ??
          matchedEntry.app.userId)
        : null,
      batchId: batch._id,
      sourceType: 'CSV_XLSX_IMPORT',
      providerCode: sourceRegistrar,
      rowNumber: row.rowNumber,
      applicantNameSnapshot: row.applicantName || matchedEntry?.app.applicantName || '',
      panMasked: panMaskedSnapshot,
      panHmac: panHmacSnapshot,
      externalReference: row.externalReference,
      matchType,
      confidence,
      reportedOutcome: row.outcome,
      allottedUnits: row.allottedUnits,
      previousApplicationStatus,
      appliedStatus,
      dualConsentAuthorized: matchedEntry?.dualConsentAuthorized ?? false,
      reviewState,
      remarks,
      resolvedByAdminId: reviewState === 'AUTO_APPLIED' ? params.adminId : null,
      resolvedAt: reviewState === 'AUTO_APPLIED' ? new Date() : null,
    });

    createdRecords.push(record);
  }

  batch.summary = summary;
  batch.status =
    params.applyMode === 'PREVIEW'
      ? 'PREVIEWED'
      : summary.pendingReviewCount > 0
        ? 'PARTIAL_REVIEW'
        : 'APPLIED';
  await batch.save();

  await recordAuditLog({
    adminId: params.adminId,
    action: 'IMPORT_ALLOTMENT_REPORT',
    entityType: 'ALLOTMENT_IMPORT',
    entityId: batch._id,
    previousValues: null,
    newValues: {
      ipoId: ipo._id.toString(),
      ipoName: ipo.ipoName,
      fileName: batch.fileName,
      fileType: batch.fileType,
      fileSha256: batch.fileSha256,
      sourceRegistrar: batch.sourceRegistrar,
      applyMode: batch.applyMode,
      summary,
    },
  });

  emitAllotmentRunUpdated({
    ipoId: ipo._id.toString(),
    trigger: 'CSV_XLSX_IMPORT',
    status: batch.status,
  });

  return { batch, records: createdRecords };
}

export async function refreshImportBatchSummary(
  batchId: mongoose.Types.ObjectId | string,
  applyModeOverride?: ImportBatchApplyMode,
): Promise<void> {
  const batch = await AllotmentImportBatch.findById(batchId);
  if (!batch) {
    return;
  }

  const [appliedCount, pendingReviewCount, skippedDecidedCount] = await Promise.all([
    AllotmentVerificationRecord.countDocuments({
      batchId: batch._id,
      reviewState: { $in: ['AUTO_APPLIED', 'APPROVED_AND_APPLIED'] },
    }),
    AllotmentVerificationRecord.countDocuments({
      batchId: batch._id,
      reviewState: 'PENDING_REVIEW',
    }),
    AllotmentVerificationRecord.countDocuments({
      batchId: batch._id,
      reviewState: 'DISMISSED',
      previousApplicationStatus: { $in: ['ALLOTTED', 'NOT_ALLOTTED'] },
    }),
  ]);

  batch.summary.appliedCount = appliedCount;
  batch.summary.pendingReviewCount = pendingReviewCount;
  batch.summary.skippedAlreadyDecidedCount = skippedDecidedCount;
  if (applyModeOverride) {
    batch.applyMode = applyModeOverride;
  }
  batch.status =
    pendingReviewCount > 0
      ? 'PARTIAL_REVIEW'
      : batch.applyMode === 'PREVIEW' && appliedCount === 0
        ? 'PREVIEWED'
        : 'APPLIED';
  await batch.save();
}

export async function resolveVerificationRecord(params: {
  recordId: string;
  adminId: mongoose.Types.ObjectId | string;
  action: 'APPROVE_AND_APPLY' | 'DISMISS';
  targetStatus?: Extract<ApplicationStatus, 'ALLOTTED' | 'NOT_ALLOTTED'>;
  remarks?: string;
}): Promise<IAllotmentVerificationRecord> {
  const record = await AllotmentVerificationRecord.findById(params.recordId);
  if (!record) {
    throw new NotFoundError('Verification record not found');
  }

  if (record.reviewState !== 'PENDING_REVIEW' && record.reviewState !== 'RETRY_SCHEDULED') {
    throw new BadRequestError('This verification record has already been resolved');
  }

  if (params.action === 'DISMISS') {
    const previousReviewState = record.reviewState;
    record.reviewState = 'DISMISSED';
    record.remarks = params.remarks?.trim() || record.remarks || 'Dismissed by administrator';
    record.resolvedByAdminId = params.adminId as mongoose.Types.ObjectId;
    record.resolvedAt = new Date();
    await record.save();

    if (record.batchId) {
      await refreshImportBatchSummary(record.batchId);
    }

    await recordAuditLog({
      adminId: params.adminId,
      action: 'DISMISS_VERIFICATION_RECORD',
      entityType: 'ALLOTMENT_CHECK',
      entityId: record._id,
      previousValues: { reviewState: previousReviewState },
      newValues: {
        ipoId: record.ipoId.toString(),
        applicationId: record.applicationId?.toString() ?? null,
        reviewState: 'DISMISSED',
        remarks: record.remarks,
      },
    });
    return record;
  }

  if (!record.applicationId) {
    throw new BadRequestError('Cannot apply status without a matched application record');
  }

  const nextStatus =
    params.targetStatus ??
    (record.reportedOutcome === 'ALLOTTED' || record.reportedOutcome === 'NOT_ALLOTTED'
      ? record.reportedOutcome
      : null);

  if (!nextStatus) {
    throw new BadRequestError(
      'Specify targetStatus (ALLOTTED or NOT_ALLOTTED) to apply this review item',
    );
  }

  const [application, ipo] = await Promise.all([
    Application.findOne({ _id: record.applicationId, isDeleted: false }).populate(
      'ipoId',
      'ipoName companyName ipoPrice status',
    ),
    Ipo.findById(record.ipoId).select('ipoName').lean(),
  ]);

  if (!application) {
    throw new NotFoundError('Matched application not found or has been soft-deleted');
  }

  const previousStatus = application.status;
  if (application.status !== nextStatus) {
    application.status = nextStatus;
    application.updatedBy = params.adminId as mongoose.Types.ObjectId;
    await application.save();
    await application.populate('ipoId', 'ipoName companyName ipoPrice status');

    const userIdStr = application.userId.toString();
    const userSocketDto = toUserApplicationDto(application);
    const notification = await createNotification({
      userId: userIdStr,
      applicationId: application._id,
      ipoId: record.ipoId,
      type: 'ALLOTMENT_RESULT_VERIFIED',
      message: `${ipo?.ipoName ?? 'IPO'}: Allotment verified by administrator for applicant ${application.applicantName} — Status updated to "${STATUS_LABEL[nextStatus]}".`,
    });

    emitApplicationUpdated(userIdStr, userSocketDto);
    emitNotificationNew(userIdStr, notification);
  }

  record.previousApplicationStatus = previousStatus;
  record.appliedStatus = nextStatus;
  record.reviewState = 'APPROVED_AND_APPLIED';
  if (params.remarks?.trim()) {
    record.remarks = params.remarks.trim();
  }
  record.resolvedByAdminId = params.adminId as mongoose.Types.ObjectId;
  record.resolvedAt = new Date();
  await record.save();

  if (record.batchId) {
    await refreshImportBatchSummary(record.batchId);
  }

  await recordAuditLog({
    adminId: params.adminId,
    action: 'APPROVE_VERIFICATION_RECORD',
    entityType: 'ALLOTMENT_CHECK',
    entityId: record._id,
    previousValues: { status: previousStatus },
    newValues: {
      ipoId: record.ipoId.toString(),
      applicationId: application._id.toString(),
      applicantName: application.applicantName,
      panMasked: record.panMasked,
      appliedStatus: nextStatus,
      reviewState: record.reviewState,
    },
  });

  emitAllotmentRunUpdated({
    ipoId: record.ipoId.toString(),
    trigger: 'MANUAL_REVIEW',
    status: 'RESOLVED',
  });

  return record;
}
