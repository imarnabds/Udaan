import http from 'node:http';
import { createApp } from './app.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { getEnvConfig } from './config/env.js';
import { seedInitialAdmin } from './jobs/seedAdmin.js';
import {
  startAllotmentScheduler,
  stopAllotmentScheduler,
} from './services/allotment/allotmentScheduler.js';
import { initSocketServer } from './sockets/socketServer.js';

async function bootstrap(): Promise<void> {
  const config = getEnvConfig();

  await connectDatabase(config.mongodbUri);
  console.log(`Connected to MongoDB (${config.mongodbUri.replace(/\/\/[^@]+@/, '//***@')})`);

  if (config.adminInitialPassword) {
    const seedResult = await seedInitialAdmin();
    if (seedResult.created) {
      console.log(`Seeded initial administrator account: ${seedResult.username}`);
    }
  }

  const isProd = config.nodeEnv === 'production';
  const listenHost = isProd ? '0.0.0.0' : '127.0.0.1';

  const app = createApp();
  const httpServerV4 = http.createServer(app);
  const io = initSocketServer(httpServerV4);

  httpServerV4.listen(config.port, listenHost, () => {
    const labelHost = isProd ? '0.0.0.0' : 'localhost';
    console.log(`Udaan backend listening on http://${labelHost}:${config.port}`);
    if (config.nodeEnv !== 'test') {
      startAllotmentScheduler();
    }
  });

  let httpServerV6: http.Server | null = null;
  if (!isProd) {
    // Also bind IPv6 loopback (::1) so http://localhost on Windows resolves without delay
    const serverV6 = http.createServer(app);
    httpServerV6 = serverV6;
    serverV6.on('error', () => {
      // Ignore if IPv6 loopback is unavailable on host
    });
    serverV6.listen(config.port, '::1', () => {
      io.attach(serverV6);
    });
  }

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}, shutting down cleanly...`);
    stopAllotmentScheduler();
    httpServerV6?.close();
    httpServerV4.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err: unknown) => {
  console.error('Failed to start backend server:', err instanceof Error ? err.message : err);
  process.exit(1);
});
