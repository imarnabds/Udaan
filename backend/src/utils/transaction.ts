import mongoose, { type ClientSession } from 'mongoose';

let cachedSupportsTransactions: boolean | null = null;

async function supportsMultiDocTransactions(): Promise<boolean> {
  if (cachedSupportsTransactions !== null) {
    return cachedSupportsTransactions;
  }

  try {
    const adminDb = mongoose.connection.db?.admin();
    if (!adminDb) return false;
    const info = (await adminDb.command({ hello: 1 })) as {
      setName?: string;
      msg?: string;
    };
    cachedSupportsTransactions = Boolean(info.setName || info.msg === 'isdbgrid');
    return cachedSupportsTransactions;
  } catch {
    cachedSupportsTransactions = false;
    return false;
  }
}

/**
 * Executes work inside a MongoDB multi-document transaction when running on a
 * replica set or mongos, and falls back to direct sequential writes on standalone localhost mongod.
 */
export async function runWithOptionalTransaction<T>(
  work: (session: ClientSession | undefined) => Promise<T>,
): Promise<T> {
  const canTransact = await supportsMultiDocTransactions();
  if (!canTransact) {
    return work(undefined);
  }

  const session = await mongoose.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } finally {
    await session.endSession();
  }
}
