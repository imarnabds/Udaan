import type mongoose from 'mongoose';
import { getEnvConfig } from '../../config/env.js';
import {
  AllotmentCheckRun,
  type CheckRunTrigger,
  type IAllotmentCheckRun,
} from '../../models/AllotmentCheckRun.js';
import { AllotmentConsent } from '../../models/AllotmentConsent.js';
import {
  AllotmentVerificationRecord,
  type VerificationReviewState,
} from '../../models/AllotmentVerificationRecord.js';
import { Application } from '../../models/Application.js';
import { Ipo } from '../../models/Ipo.js';
import { User } from '../../models/User.js';
import { emitAllotmentRunUpdated } from '../../sockets/socketServer.js';
import { recordAuditLog } from '../auditService.js';
import { maskPan } from '../encryptionService.js';
import { decryptSensitiveField } from '../encryptionService.js';
import { verifyApplicationWithProviderGuard } from './allotmentProviderExecutor.js';
import { assessIpoProviderFeasibility } from './providers/providerFeasibility.js';

const DEFAULT_RETRY_BACKOFF_MS = 15 * 60 * 1000;

let schedulerTimer: NodeJS.Timeout | null = null;
let isSweepRunning = false;
let lastRunSummary: {
  runId: string;
  trigger: CheckRunTrigger;
  status: string;
  finishedAt: string;
} | null = null;

async function resolveFallbackSystemActorId(
  triggeredByAdminId?: mongoose.Types.ObjectId | string | null,
): Promise<mongoose.Types.ObjectId | null> {
  if (triggeredByAdminId) {
    return triggeredByAdminId as mongoose.Types.ObjectId;
  }
  const config = getEnvConfig();
  const admin =
    (await User.findOne({ username: config.adminUsername, role: 'ADMIN' }).select('_id').lean()) ??
    (await User.findOne({ role: 'ADMIN', isActive: true }).select('_id').lean());
  return admin?._id ?? null;
}

export async function runAllotmentVerificationSweep(params?: {
  trigger?: CheckRunTrigger;
  adminId?: mongoose.Types.ObjectId | string | null;
  targetIpoId?: string;
  forceRetry?: boolean;
  retryBackoffMs?: number;
}): Promise<IAllotmentCheckRun> {
  const trigger: CheckRunTrigger = params?.trigger ?? 'MANUAL_ADMIN';
  const startedAt = new Date();
  const actorId = await resolveFallbackSystemActorId(params?.adminId);

  if (isSweepRunning) {
    return AllotmentCheckRun.create({
      ipoId: params?.targetIpoId ?? null,
      triggeredByAdminId: actorId,
      trigger,
      status: 'SKIPPED_LOCKED',
      metrics: {},
      errorSummary: 'Previous allotment verification sweep is still running.',
      startedAt,
      finishedAt: new Date(),
    });
  }

  isSweepRunning = true;
  const metrics = {
    iposEvaluated: 0,
    applicationsEvaluated: 0,
    executedProviderLookups: 0,
    allottedUpdates: 0,
    notAllottedUpdates: 0,
    retainedAppliedForRetry: 0,
    flaggedForAdminReview: 0,
    blockedNoConsent: 0,
    blockedFeasibility: 0,
    skippedRetryCooldown: 0,
  };

  let errorSummary = '';
  let status: IAllotmentCheckRun['status'] = 'COMPLETED';
  let runDoc: IAllotmentCheckRun | null = null;

  try {
    if (!actorId) {
      throw new Error('No active administrator account found to attribute audit log.');
    }

    const ipoFilter: Record<string, unknown> = params?.targetIpoId
      ? { _id: params.targetIpoId }
      : {
          isActive: true,
          status: { $in: ['CLOSED', 'LISTED'] },
          autoAllotmentCheckEnabled: true,
        };

    const targetIpos = await Ipo.find(ipoFilter);
    runDoc = await AllotmentCheckRun.create({
      ipoId: params?.targetIpoId ?? null,
      triggeredByAdminId: actorId,
      trigger,
      status: 'COMPLETED',
      metrics,
      startedAt,
      finishedAt: startedAt,
    });

    const retryBackoffMs = params?.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;
    const now = new Date();

    for (const ipo of targetIpos) {
      metrics.iposEvaluated += 1;
      const feasibility = assessIpoProviderFeasibility(ipo);

      const appliedApps = await Application.find({
        ipoId: ipo._id,
        status: 'APPLIED',
        isDeleted: false,
      });

      if (!feasibility.canExecuteAutomatedPanLookup) {
        metrics.blockedFeasibility += appliedApps.length;
        continue;
      }

      const consents = await AllotmentConsent.find({
        applicationId: { $in: appliedApps.map((a) => a._id) },
      });
      const consentMap = new Map(consents.map((c) => [c.applicationId.toString(), c]));

      for (const app of appliedApps) {
        metrics.applicationsEvaluated += 1;
        const consent = consentMap.get(app._id.toString());

        if (
          !consent ||
          consent.userGate.status !== 'GRANTED' ||
          consent.adminGate.status !== 'VERIFIED'
        ) {
          metrics.blockedNoConsent += 1;
          continue;
        }

        if (!params?.forceRetry) {
          const cooldownRecord = await AllotmentVerificationRecord.findOne({
            applicationId: app._id,
            reviewState: 'RETRY_SCHEDULED',
            nextRetryAt: { $gt: now },
          })
            .select('_id')
            .lean();

          if (cooldownRecord) {
            metrics.skippedRetryCooldown += 1;
            continue;
          }
        }

        const execRes = await verifyApplicationWithProviderGuard({
          applicationId: app._id.toString(),
          actorId,
          trigger,
        });

        if (execRes.executedProvider) {
          metrics.executedProviderLookups += 1;
        } else if (execRes.result.outcome === 'CONSENT_REQUIRED') {
          metrics.blockedNoConsent += 1;
          continue;
        } else {
          metrics.blockedFeasibility += 1;
          continue;
        }

        let reviewState: VerificationReviewState = 'PENDING_REVIEW';
        let nextRetryAt: Date | null = null;

        if (execRes.statusUpdated && execRes.nextStatus === 'ALLOTTED') {
          metrics.allottedUpdates += 1;
          reviewState = 'AUTO_APPLIED';
        } else if (execRes.statusUpdated && execRes.nextStatus === 'NOT_ALLOTTED') {
          metrics.notAllottedUpdates += 1;
          reviewState = 'AUTO_APPLIED';
        } else if (execRes.result.shouldRetry && !execRes.result.requiresAdminReview) {
          metrics.retainedAppliedForRetry += 1;
          reviewState = 'RETRY_SCHEDULED';
          nextRetryAt = new Date(Date.now() + retryBackoffMs);
        } else if (execRes.result.requiresAdminReview) {
          metrics.flaggedForAdminReview += 1;
          if (execRes.result.shouldRetry) {
            metrics.retainedAppliedForRetry += 1;
            nextRetryAt = new Date(Date.now() + retryBackoffMs);
          }
          reviewState = 'PENDING_REVIEW';
        }

        const panMasked = maskPan(decryptSensitiveField(app.panEncrypted));

        await AllotmentVerificationRecord.create({
          ipoId: ipo._id,
          applicationId: app._id,
          userId: app.userId,
          runId: runDoc._id,
          sourceType:
            execRes.result.mechanism === 'MOCK_SYNTHETIC' ? 'MOCK_PROVIDER' : 'OFFICIAL_API',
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
          resolvedByAdminId: reviewState === 'AUTO_APPLIED' ? actorId : null,
          resolvedAt: reviewState === 'AUTO_APPLIED' ? new Date() : null,
        });
      }
    }

    runDoc.status = status;
    runDoc.metrics = metrics;
    runDoc.finishedAt = new Date();
    await runDoc.save();

    await recordAuditLog({
      adminId: actorId,
      action:
        trigger === 'SCHEDULER'
          ? 'SCHEDULER_ALLOTMENT_SWEEP_COMPLETED'
          : 'MANUAL_ALLOTMENT_SWEEP_COMPLETED',
      entityType: 'ALLOTMENT_CHECK',
      entityId: runDoc._id,
      previousValues: null,
      newValues: {
        trigger,
        ipoId: params?.targetIpoId ?? 'ALL_ELIGIBLE',
        metrics,
      },
    });

    lastRunSummary = {
      runId: runDoc._id.toString(),
      trigger,
      status: runDoc.status,
      finishedAt: runDoc.finishedAt.toISOString(),
    };

    emitAllotmentRunUpdated({
      ipoId: params?.targetIpoId ?? 'ALL',
      trigger,
      status: runDoc.status,
    });

    return runDoc;
  } catch (err) {
    status = 'COMPLETED_WITH_ERRORS';
    errorSummary = err instanceof Error ? err.message : 'Unknown scheduler error';
    const finishedAt = new Date();
    if (runDoc) {
      runDoc.status = status;
      runDoc.metrics = metrics;
      runDoc.errorSummary = errorSummary;
      runDoc.finishedAt = finishedAt;
      await runDoc.save();
      return runDoc;
    }
    return AllotmentCheckRun.create({
      ipoId: params?.targetIpoId ?? null,
      triggeredByAdminId: actorId,
      trigger,
      status,
      metrics,
      errorSummary,
      startedAt,
      finishedAt,
    });
  } finally {
    isSweepRunning = false;
  }
}

export function startAllotmentScheduler(): void {
  const config = getEnvConfig();
  if (!config.allotmentSchedulerEnabled || schedulerTimer) {
    return;
  }

  schedulerTimer = setInterval(() => {
    void runAllotmentVerificationSweep({ trigger: 'SCHEDULER' });
  }, config.allotmentSchedulerIntervalMs);

  schedulerTimer.unref();
  console.log(
    `Allotment verification scheduler started (interval=${config.allotmentSchedulerIntervalMs}ms)`,
  );
}

export function stopAllotmentScheduler(): void {
  if (schedulerTimer) {
    clearInterval(schedulerTimer);
    schedulerTimer = null;
  }
}

export function getAllotmentSchedulerStatus() {
  const config = getEnvConfig();
  return {
    enabledByConfig: config.allotmentSchedulerEnabled,
    timerActive: Boolean(schedulerTimer),
    isSweepRunning,
    intervalMs: config.allotmentSchedulerIntervalMs,
    lastRunSummary,
  };
}
