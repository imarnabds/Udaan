import type mongoose from 'mongoose';
import type { ClientSession } from 'mongoose';
import { type AuditEntityType, AuditLog } from '../models/AuditLog.js';

const FORBIDDEN_AUDIT_KEYS = new Set([
  'pan',
  'upiid',
  'upi',
  'panencrypted',
  'upiencrypted',
  'password',
  'passwordhash',
  'currentpassword',
  'newpassword',
  'token',
  'tokenhash',
]);

function stripSensitiveKeys(
  value: Record<string, unknown> | null | undefined,
): Record<string, unknown> | null {
  if (!value) {
    return null;
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value)) {
    if (FORBIDDEN_AUDIT_KEYS.has(key.toLowerCase())) {
      sanitized[key] = '[REDACTED]';
      continue;
    }

    if (val && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date)) {
      sanitized[key] = stripSensitiveKeys(val as Record<string, unknown>);
    } else {
      sanitized[key] = val;
    }
  }
  return sanitized;
}

export interface RecordAuditParams {
  adminId: mongoose.Types.ObjectId | string;
  action: string;
  entityType: AuditEntityType;
  entityId: mongoose.Types.ObjectId | string;
  previousValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  session?: ClientSession;
}

export async function recordAuditLog(params: RecordAuditParams): Promise<void> {
  await AuditLog.create(
    [
      {
        adminId: params.adminId,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        previousValues: stripSensitiveKeys(params.previousValues),
        newValues: stripSensitiveKeys(params.newValues),
        timestamp: new Date(),
      },
    ],
    params.session ? { session: params.session } : undefined,
  );
}
