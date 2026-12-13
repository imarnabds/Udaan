import { z } from 'zod';
import { objectIdSchema, paginationQuerySchema } from './common.js';

export const createIpoRequestSchema = z.object({
  ipoId: objectIdSchema,
});

export const rejectIpoRequestSchema = z.object({
  rejectionReason: z.string().trim().max(500).optional().default(''),
});

export const listAdminRequestsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['ALL', 'PENDING', 'APPROVED', 'REJECTED']).optional().default('ALL'),
  userId: objectIdSchema.optional(),
  ipoId: objectIdSchema.optional(),
});

export const listUserRequestsQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['ALL', 'PENDING', 'APPROVED', 'REJECTED']).optional().default('ALL'),
});
