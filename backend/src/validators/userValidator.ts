import { z } from 'zod';
import { paginationQuerySchema, strongPasswordSchema } from './common.js';

const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Username must be at least 2 characters')
  .max(50, 'Username must not exceed 50 characters')
  .regex(
    /^[a-z0-9._-]+$/,
    'Username may only contain lowercase letters, numbers, dots, underscores, and hyphens',
  );

const optionalEmailSchema = z
  .union([
    z.string().trim().toLowerCase().email('Invalid email address').max(160),
    z.literal(''),
    z.null(),
  ])
  .optional()
  .transform((val) => {
    if (!val) return undefined;
    return val;
  });

export const createUserSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  username: usernameSchema,
  email: optionalEmailSchema,
  password: strongPasswordSchema,
  mustChangePassword: z.boolean().optional().default(true),
  isActive: z.boolean().optional().default(true),
});

export const updateUserSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100).optional(),
    username: usernameSchema.optional(),
    email: optionalEmailSchema,
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update user',
  });

export const updateUserStatusSchema = z.object({
  isActive: z.boolean(),
});

export const resetUserPasswordSchema = z.object({
  newPassword: strongPasswordSchema,
  mustChangePassword: z.boolean().optional().default(true),
});

export const listUsersQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['all', 'active', 'inactive']).optional().default('all'),
  sortBy: z.enum(['createdAt', 'name', 'username']).optional().default('createdAt'),
});
