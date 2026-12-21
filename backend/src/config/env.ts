import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { type ProxyTrustMode, validateTrustedProxyEntries } from '../middleware/proxyTrust.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load backend/.env if present (in tests, process.env overrides may already be set)
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const hexOrBase64KeySchema = z
  .string()
  .trim()
  .min(1, 'DATA_ENCRYPTION_KEY is required')
  .transform((val, ctx) => {
    let keyBuffer: Buffer;
    if (/^[0-9a-fA-F]{64}$/.test(val)) {
      keyBuffer = Buffer.from(val, 'hex');
    } else {
      keyBuffer = Buffer.from(val, 'base64');
    }
    if (keyBuffer.length !== 32) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'DATA_ENCRYPTION_KEY must decode to exactly 32 bytes (64 hex chars or 44-char base64)',
      });
      return z.NEVER;
    }
    return keyBuffer;
  });

const booleanEnvSchema = (defaultValue: boolean) =>
  z.preprocess((val) => {
    if (val === undefined || val === null) return defaultValue;
    if (typeof val === 'boolean') return val;
    if (typeof val === 'string') {
      const clean = val.trim().toLowerCase();
      if (clean === '') return defaultValue;
      if (clean === 'true' || clean === '1' || clean === 'yes') return true;
      if (clean === 'false' || clean === '0' || clean === 'no') return false;
    }
    return val;
  }, z.boolean());

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FRONTEND_URL: z
    .string()
    .url()
    .default('http://localhost:5173')
    .transform((val) => new URL(val).origin),
  MONGODB_URI: z.string().trim().min(1, 'MONGODB_URI is required'),
  SESSION_SECRET: z.string().trim().min(32, 'SESSION_SECRET must be at least 32 characters long'),
  DATA_ENCRYPTION_KEY: hexOrBase64KeySchema,
  ADMIN_USERNAME: z.string().trim().toLowerCase().min(2).default('arnab'),
  ADMIN_NAME: z.string().trim().min(2).default('Arnab'),
  ADMIN_INITIAL_PASSWORD: z
    .string()
    .optional()
    .transform((val) => (val && val.trim().length > 0 ? val.trim() : undefined)),
  SESSION_TTL_HOURS: z.coerce.number().positive().max(720).default(12),
  ALLOTMENT_MOCK_PROVIDER_ENABLED: booleanEnvSchema(true),
  ALLOTMENT_EXTERNAL_PROVIDERS_ENABLED: booleanEnvSchema(false),
  ALLOTMENT_SCHEDULER_ENABLED: booleanEnvSchema(false),
  ALLOTMENT_SCHEDULER_INTERVAL_MS: z.coerce
    .number()
    .int()
    .min(5000)
    .max(86_400_000)
    .default(300_000),
  COOKIE_SAME_SITE: z.enum(['lax', 'none']).optional(),
  TRUST_PROXY_MODE: z.enum(['none', 'render', 'trusted_ips']).optional(),
  TRUSTED_PROXY_IPS: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (!val || val.trim().length === 0) return [] as string[];
      const entries = val
        .split(',')
        .map((entry) => entry.trim())
        .filter(Boolean);
      try {
        validateTrustedProxyEntries(entries);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : 'Invalid TRUSTED_PROXY_IPS',
        });
        return z.NEVER;
      }
      return entries;
    }),
  EDGE_PROXY_SECRET: z
    .string()
    .optional()
    .transform((val, ctx) => {
      if (!val || val.trim().length === 0) return undefined;
      const trimmed = val.trim();
      if (trimmed.length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'EDGE_PROXY_SECRET must be at least 32 characters long when configured',
        });
        return z.NEVER;
      }
      return trimmed;
    }),
});

export interface AppConfig {
  port: number;
  nodeEnv: 'development' | 'test' | 'production';
  frontendUrl: string;
  mongodbUri: string;
  sessionSecret: string;
  dataEncryptionKey: Buffer;
  adminUsername: string;
  adminName: string;
  adminInitialPassword?: string;
  sessionTtlHours: number;
  allotmentMockProviderEnabled: boolean;
  allotmentExternalProvidersEnabled: boolean;
  allotmentSchedulerEnabled: boolean;
  allotmentSchedulerIntervalMs: number;
  cookieSameSite?: 'lax' | 'none';
  trustProxyMode: ProxyTrustMode;
  trustedProxyIps: string[];
  edgeProxySecret?: string;
}

let cachedConfig: AppConfig | null = null;

export function getEnvConfig(forceReload = false): AppConfig {
  if (cachedConfig && !forceReload) {
    return cachedConfig;
  }

  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const resolvedProxyMode: ProxyTrustMode =
    parsed.data.TRUST_PROXY_MODE ??
    (parsed.data.TRUSTED_PROXY_IPS.length > 0
      ? 'trusted_ips'
      : parsed.data.NODE_ENV === 'production'
        ? 'render'
        : 'none');

  cachedConfig = {
    port: parsed.data.PORT,
    nodeEnv: parsed.data.NODE_ENV,
    frontendUrl: parsed.data.FRONTEND_URL,
    mongodbUri: parsed.data.MONGODB_URI,
    sessionSecret: parsed.data.SESSION_SECRET,
    dataEncryptionKey: parsed.data.DATA_ENCRYPTION_KEY,
    adminUsername: parsed.data.ADMIN_USERNAME,
    adminName: parsed.data.ADMIN_NAME,
    adminInitialPassword: parsed.data.ADMIN_INITIAL_PASSWORD,
    sessionTtlHours: parsed.data.SESSION_TTL_HOURS,
    // Mock allotment verification is strictly disabled in production environments
    allotmentMockProviderEnabled:
      parsed.data.NODE_ENV === 'production' ? false : parsed.data.ALLOTMENT_MOCK_PROVIDER_ENABLED,
    allotmentExternalProvidersEnabled:
      parsed.data.NODE_ENV === 'development' || parsed.data.NODE_ENV === 'test'
        ? false
        : parsed.data.ALLOTMENT_EXTERNAL_PROVIDERS_ENABLED,
    allotmentSchedulerEnabled: parsed.data.ALLOTMENT_SCHEDULER_ENABLED,
    allotmentSchedulerIntervalMs: parsed.data.ALLOTMENT_SCHEDULER_INTERVAL_MS,
    cookieSameSite: parsed.data.COOKIE_SAME_SITE,
    trustProxyMode: resolvedProxyMode,
    trustedProxyIps: parsed.data.TRUSTED_PROXY_IPS,
    edgeProxySecret: parsed.data.EDGE_PROXY_SECRET,
  };

  return cachedConfig;
}

export function isCrossSiteProduction(config: AppConfig = getEnvConfig()): boolean {
  return config.nodeEnv === 'production' && config.cookieSameSite === 'none';
}
