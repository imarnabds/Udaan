import crypto from 'node:crypto';
import { getEnvConfig } from '../config/env.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const VERSION_PREFIX = 'v1';

/**
 * Central AES-256-GCM encryption/decryption and masking service.
 * Never store or log plaintext PAN or UPI outside of memory during request handling.
 */
export function encryptSensitiveField(plaintext: string): string {
  const normalized = plaintext.trim();
  if (!normalized) {
    throw new Error('Cannot encrypt an empty sensitive field');
  }

  const key = getEnvConfig().dataEncryptionKey;
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

  const encrypted = Buffer.concat([cipher.update(normalized, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${VERSION_PREFIX}:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitiveField(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== VERSION_PREFIX) {
    throw new Error('Invalid encrypted payload format');
  }

  const [, ivHex, authTagHex, encryptedHex] = parts;
  if (!ivHex || !authTagHex || !encryptedHex) {
    throw new Error('Malformed encrypted payload components');
  }

  const key = getEnvConfig().dataEncryptionKey;
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');
  const encrypted = Buffer.from(encryptedHex, 'hex');

  if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error('Invalid encryption metadata lengths');
  }

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function isEncryptedPayload(value: string): boolean {
  return /^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/i.test(value);
}

/**
 * Masks an Indian PAN number (10 chars) as ABCDE****F.
 */
export function maskPan(pan: string): string {
  const clean = pan.trim().toUpperCase();
  if (clean.length !== 10) {
    return '**********';
  }
  return `${clean.slice(0, 5)}****${clean.slice(9)}`;
}

/**
 * Masks a UPI ID such as rahul.k@okaxis -> rah***@okaxis.
 */
export function maskUpi(upi: string): string {
  const clean = upi.trim();
  const atIndex = clean.indexOf('@');
  if (atIndex <= 0) {
    return '***';
  }

  const local = clean.slice(0, atIndex);
  const domain = clean.slice(atIndex + 1);
  const visibleCount = local.length > 3 ? 3 : 1;

  return `${local.slice(0, visibleCount)}***@${domain}`;
}
