import { fileURLToPath } from 'node:url';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { getEnvConfig } from '../config/env.js';
import { User } from '../models/User.js';
import { recordAuditLog } from '../services/auditService.js';
import { hashPassword } from '../services/passwordService.js';

export async function seedInitialAdmin(): Promise<{
  created: boolean;
  username: string;
}> {
  const config = getEnvConfig();
  const existing = await User.findOne({ username: config.adminUsername });

  if (existing) {
    if (existing.role !== 'ADMIN') {
      throw new Error(
        `User "${config.adminUsername}" already exists with role "${existing.role}", cannot seed admin.`,
      );
    }
    return { created: false, username: existing.username };
  }

  const initialPassword = config.adminInitialPassword?.trim();
  if (!initialPassword || initialPassword.length < 8) {
    throw new Error(
      'ADMIN_INITIAL_PASSWORD environment variable must be set (minimum 8 characters) to seed the initial administrator account.',
    );
  }

  const passwordHash = await hashPassword(initialPassword);
  const admin = await User.create({
    name: config.adminName,
    username: config.adminUsername,
    role: 'ADMIN',
    passwordHash,
    isActive: true,
    mustChangePassword: true,
  });

  await recordAuditLog({
    adminId: admin._id,
    action: 'ADMIN_SEEDED',
    entityType: 'USER',
    entityId: admin._id,
    previousValues: null,
    newValues: {
      username: admin.username,
      role: admin.role,
      mustChangePassword: true,
    },
  });

  return { created: true, username: admin.username };
}

const isDirectExecution = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isDirectExecution) {
  connectDatabase()
    .then(() => seedInitialAdmin())
    .then(async (result) => {
      if (result.created) {
        console.log(`Initial administrator account "${result.username}" seeded successfully.`);
      } else {
        console.log(`Administrator account "${result.username}" already exists.`);
      }
      await disconnectDatabase();
      process.exit(0);
    })
    .catch(async (err: unknown) => {
      console.error(
        'Failed to seed initial administrator:',
        err instanceof Error ? err.message : err,
      );
      await disconnectDatabase();
      process.exit(1);
    });
}
