import { z } from 'zod';
import { objectIdSchema, paginationQuerySchema } from './common.js';
import { registrarCodeSchema } from './ipoValidator.js';

const RAW_PAN_IN_TEXT_REGEX = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/i;

const safeTextWithoutPanSchema = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .refine((val) => !RAW_PAN_IN_TEXT_REGEX.test(val), {
      message: 'Do not include raw PAN numbers in notes or consent proof references',
    });

export const userConsentUpdateSchema = z.object({
  status: z.enum(['GRANTED', 'REVOKED']),
  note: safeTextWithoutPanSchema(300).optional().default(''),
});

export const adminConsentVerifySchema = z
  .object({
    status: z.enum(['VERIFIED', 'REVOKED']),
    consentSource: z
      .enum(['NOT_COLLECTED', 'WRITTEN', 'VERBAL_RECORDED', 'DIGITAL_AUTHORIZATION'])
      .optional(),
    proofReference: safeTextWithoutPanSchema(300).optional().default(''),
    revocationReason: safeTextWithoutPanSchema(300).optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.status === 'VERIFIED') {
      if (!data.consentSource || data.consentSource === 'NOT_COLLECTED') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Select a valid consent proof source when verifying PAN-holder consent',
          path: ['consentSource'],
        });
      }
      if (!data.proofReference || data.proofReference.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Proof reference is required to verify PAN-holder consent',
          path: ['proofReference'],
        });
      }
    }
    if (data.status === 'REVOKED' && !data.revocationReason.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Revocation reason is required when revoking PAN-holder consent',
        path: ['revocationReason'],
      });
    }
  });

export const bulkAdminConsentVerifySchema = z
  .object({
    applicationIds: z.array(objectIdSchema).min(1).max(100),
    status: z.enum(['VERIFIED', 'REVOKED']),
    consentSource: z
      .enum(['NOT_COLLECTED', 'WRITTEN', 'VERBAL_RECORDED', 'DIGITAL_AUTHORIZATION'])
      .optional(),
    proofReference: safeTextWithoutPanSchema(300).optional().default(''),
    revocationReason: safeTextWithoutPanSchema(300).optional().default(''),
  })
  .superRefine((data, ctx) => {
    if (data.status === 'VERIFIED') {
      if (!data.consentSource || data.consentSource === 'NOT_COLLECTED') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Select a valid consent proof source when verifying PAN-holder consent',
          path: ['consentSource'],
        });
      }
      if (!data.proofReference || data.proofReference.trim().length < 2) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Proof reference is required to verify PAN-holder consent',
          path: ['proofReference'],
        });
      }
    }
    if (data.status === 'REVOKED' && !data.revocationReason.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Revocation reason is required when revoking PAN-holder consent',
        path: ['revocationReason'],
      });
    }
  });

export const listUserConsentsQuerySchema = paginationQuerySchema.extend({
  ipoId: objectIdSchema.optional(),
  userGateStatus: z.enum(['ALL', 'PENDING', 'GRANTED', 'REVOKED']).optional().default('ALL'),
});

export const listAdminConsentsQuerySchema = paginationQuerySchema.extend({
  userId: objectIdSchema.optional(),
  ipoId: objectIdSchema.optional(),
  userGateStatus: z.enum(['ALL', 'PENDING', 'GRANTED', 'REVOKED']).optional().default('ALL'),
  adminGateStatus: z.enum(['ALL', 'PENDING', 'VERIFIED', 'REVOKED']).optional().default('ALL'),
  dualAuthorized: z.enum(['all', 'true', 'false']).optional().default('all'),
});

export const updateIpoRegistrarConfigSchema = z.object({
  registrarCode: registrarCodeSchema,
  registrarReferenceId: z.string().trim().max(120).optional().default(''),
  autoAllotmentCheckEnabled: z.boolean(),
});

export const seedMockAllotmentFixturesSchema = z.object({
  ipoId: objectIdSchema,
  entries: z
    .array(
      z.object({
        pan: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z]{5}[0-9]{4}[A-Z]$/, 'Valid synthetic 10-character PAN required'),
        outcome: z.enum([
          'ALLOTTED',
          'NOT_ALLOTTED',
          'RESULT_NOT_PUBLISHED',
          'AMBIGUOUS',
          'NOT_FOUND',
          'PROVIDER_UNAVAILABLE',
        ]),
        allottedUnits: z.number().int().min(0).optional(),
        remarks: safeTextWithoutPanSchema(240).optional().default(''),
      }),
    )
    .min(1)
    .max(200),
});

export const importReportBodySchema = z.object({
  ipoId: objectIdSchema,
  sourceRegistrar: registrarCodeSchema.optional(),
  applyMode: z.enum(['PREVIEW', 'APPLY_EXACT_MATCHES']).optional().default('PREVIEW'),
});

export const listImportBatchesQuerySchema = paginationQuerySchema.extend({
  ipoId: objectIdSchema.optional(),
});

export const listVerificationRecordsQuerySchema = paginationQuerySchema.extend({
  ipoId: objectIdSchema.optional(),
  batchId: objectIdSchema.optional(),
  reviewState: z
    .enum([
      'ALL',
      'AUTO_APPLIED',
      'PENDING_REVIEW',
      'APPROVED_AND_APPLIED',
      'RETRY_SCHEDULED',
      'DISMISSED',
    ])
    .optional()
    .default('ALL'),
  reportedOutcome: z.string().trim().max(60).optional().default('ALL'),
});

export const resolveVerificationRecordSchema = z
  .object({
    action: z.enum(['APPROVE_AND_APPLY', 'DISMISS']),
    targetStatus: z.enum(['ALLOTTED', 'NOT_ALLOTTED']).optional(),
    remarks: safeTextWithoutPanSchema(400).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.action === 'APPROVE_AND_APPLY' && data.targetStatus === undefined) {
      // Optionally inferred from reportedOutcome on the server if ALLOTTED / NOT_ALLOTTED
      return;
    }
    void ctx;
  });

export const triggerCheckSweepSchema = z.object({
  ipoId: objectIdSchema.optional(),
  forceRetry: z.boolean().optional().default(true),
});

export const listCheckRunsQuerySchema = paginationQuerySchema.extend({
  ipoId: objectIdSchema.optional(),
});
