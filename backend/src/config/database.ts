import mongoose from 'mongoose';
import { getEnvConfig } from './env.js';

export async function connectDatabase(uriOverride?: string): Promise<typeof mongoose> {
  const uri = uriOverride ?? getEnvConfig().mongodbUri;

  if (mongoose.connection.readyState === 1) {
    return mongoose;
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
  });

  return mongoose;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

export function getDatabaseStatus(): {
  connected: boolean;
  readyState: number;
  dbName: string | null;
} {
  const readyState = mongoose.connection.readyState;
  return {
    connected: readyState === 1,
    readyState,
    dbName: readyState === 1 ? mongoose.connection.name : null,
  };
}
