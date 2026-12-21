import { z } from 'zod';
import { objectIdSchema, paginationQuerySchema } from './common.js';

export const PAN_REGEX = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

// Provider-agnostic UPI ID format supporting 1+ char local part (e.g. x@okaxis)
export const UPI_REGEX =
  /^[a-zA-Z0-9](?:[a-zA-Z0-9._-]{0,254}[a-zA-Z0-9])?@[a-zA-Z0-9](?:[a-zA-Z0-9.-]{0,62}[a-zA-Z0-9])?$/;

export const panSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(PAN_REGEX, 'PAN must follow the valid 10-character format (e.g. ABCDE1234F)');

export const upiSchema = z
  .string()
  .trim()
  .regex(UPI_REGEX, 'UPI ID must be a valid handle such as name@bankhandle')
  .refine((val) => !val.includes('..'), {
    message: 'UPI ID cannot contain consecutive dots',
  });

export const applicationStatusSchema = z.enum(['APPLIED', 'ALLOTTED', 'NOT_ALLOTTED']);

export const createApplicationSchema = z.object({
  userId: objectIdSchema,
  ipoId: objectIdSchema,
  applicantName: z.string().trim().min(1, 'Applicant full name is required').max(120),
  pan: panSchema,
  upiId: upiSchema,
  status: applicationStatusSchema.optional().default('APPLIED'),
});

export const updateApplicationSchema = z
  .object({
    userId: objectIdSchema.optional(),
    ipoId: objectIdSchema.optional(),
    applicantName: z.string().trim().min(1).max(120).optional(),
    pan: panSchema.optional(),
    upiId: upiSchema.optional(),
    status: applicationStatusSchema.optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update application',
  });

export const listAdminApplicationsQuerySchema = paginationQuerySchema.extend({
  userId: objectIdSchema.optional(),
  ipoId: objectIdSchema.optional(),
  status: z.enum(['ALL', 'APPLIED', 'ALLOTTED', 'NOT_ALLOTTED']).optional().default('ALL'),
  sortBy: z
    .enum(['updatedAt', 'createdAt', 'applicantName', 'status'])
    .optional()
    .default('updatedAt'),
});

export const listUserApplicationsQuerySchema = paginationQuerySchema.extend({
  ipoId: objectIdSchema.optional(),
  status: z.enum(['ALL', 'APPLIED', 'ALLOTTED', 'NOT_ALLOTTED']).optional().default('ALL'),
  sortBy: z
    .enum(['updatedAt', 'createdAt', 'applicantName', 'status'])
    .optional()
    .default('updatedAt'),
});

export const listAuditLogsQuerySchema = paginationQuerySchema.extend({
  entityType: z
    .enum([
      'ALL',
      'USER',
      'IPO',
      'IPO_REQUEST',
      'APPLICATION',
      'AUTH',
      'ALLOTMENT_CONSENT',
      'ALLOTMENT_PROVIDER',
      'ALLOTMENT_IMPORT',
      'ALLOTMENT_CHECK',
    ])
    .optional()
    .default('ALL'),
  action: z.string().trim().max(80).optional().default(''),
});

export const listNotificationsQuerySchema = paginationQuerySchema.extend({
  unreadOnly: z.enum(['true', 'false']).optional().default('false'),
});
