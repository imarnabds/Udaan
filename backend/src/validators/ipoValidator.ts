import { z } from 'zod';
import { paginationQuerySchema } from './common.js';

export const ipoStatusSchema = z.enum(['UPCOMING', 'OPEN', 'CLOSED', 'LISTED']);
export const publicationStatusSchema = z.enum(['DRAFT', 'PUBLISHED']);
export const registrarCodeSchema = z.enum([
  'NONE',
  'MOCK_REGISTRAR',
  'KFINTECH',
  'LINKINTIME',
  'BIGSHARE',
  'CAMEO',
  'SKYLINE',
]);

const strictPositivePriceSchema = z.preprocess(
  (val) => {
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return Number.NaN;
      return Number(trimmed);
    }
    if (typeof val === 'number') {
      return val;
    }
    return Number.NaN;
  },
  z
    .number({ message: 'IPO Price must be a valid positive number' })
    .finite('IPO Price must be a finite number')
    .positive('IPO Price must be greater than zero'),
);

const optionalUpdatePriceSchema = z.preprocess(
  (val) => {
    if (val === undefined) return undefined;
    if (typeof val === 'string') {
      const trimmed = val.trim();
      if (!trimmed) return Number.NaN;
      return Number(trimmed);
    }
    if (typeof val === 'number') {
      return val;
    }
    return Number.NaN;
  },
  z
    .number({ message: 'IPO Price must be a valid positive number' })
    .finite('IPO Price must be a finite number')
    .positive('IPO Price must be greater than zero')
    .optional(),
);

const optionalNullableDateSchema = z
  .union([
    z.null(),
    z.literal('').transform(() => null),
    z
      .string()
      .min(1)
      .pipe(z.coerce.date({ message: 'Invalid date format' })),
    z.date(),
  ])
  .optional();

export const createIpoSchema = z
  .object({
    companyName: z.string().trim().min(2, 'Company name is required').max(140),
    ipoName: z.string().trim().min(2, 'IPO name is required').max(140),
    ipoPrice: strictPositivePriceSchema,
    openDate: z.coerce.date({ message: 'Valid opening date is required' }),
    closeDate: z.coerce.date({ message: 'Valid closing date is required' }),
    listingDate: optionalNullableDateSchema,
    status: ipoStatusSchema.optional().default('UPCOMING'),
    publicationStatus: publicationStatusSchema.optional().default('DRAFT'),
    description: z.string().trim().max(1000).optional().default(''),
    registrarCode: registrarCodeSchema.optional().default('NONE'),
    registrarReferenceId: z.string().trim().max(120).optional().default(''),
    autoAllotmentCheckEnabled: z.boolean().optional().default(false),
    isActive: z.boolean().optional().default(true),
  })
  .refine((data) => data.closeDate.getTime() >= data.openDate.getTime(), {
    message: 'Closing date must be on or after the opening date',
    path: ['closeDate'],
  })
  .refine((data) => !data.listingDate || data.listingDate.getTime() >= data.closeDate.getTime(), {
    message: 'Listing date must be on or after the closing date',
    path: ['listingDate'],
  });

export const updateIpoSchema = z
  .object({
    companyName: z.string().trim().min(2).max(140).optional(),
    ipoName: z.string().trim().min(2).max(140).optional(),
    ipoPrice: optionalUpdatePriceSchema,
    openDate: z.coerce.date().optional(),
    closeDate: z.coerce.date().optional(),
    listingDate: optionalNullableDateSchema,
    status: ipoStatusSchema.optional(),
    publicationStatus: publicationStatusSchema.optional(),
    description: z.string().trim().max(1000).optional(),
    registrarCode: registrarCodeSchema.optional(),
    registrarReferenceId: z.string().trim().max(120).optional(),
    autoAllotmentCheckEnabled: z.boolean().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided to update IPO',
  });

export const publishIpoSchema = z.object({
  publicationStatus: publicationStatusSchema,
});

export const listIposQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['ALL', 'UPCOMING', 'OPEN', 'CLOSED', 'LISTED']).optional().default('ALL'),
  publicationStatus: z.enum(['ALL', 'DRAFT', 'PUBLISHED']).optional().default('ALL'),
  active: z.enum(['all', 'true', 'false']).optional().default('all'),
  sortBy: z.enum(['createdAt', 'openDate', 'closeDate', 'ipoName']).optional().default('openDate'),
});
