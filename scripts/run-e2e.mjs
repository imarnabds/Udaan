import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const require = createRequire(path.join(rootDir, 'backend', 'package.json'));
const mongoose = require('mongoose');

const E2E_MONGODB_URI = 'mongodb://127.0.0.1:27017/ipo_management_e2e';
const E2E_ADMIN_PASSWORD = 'ArnabE2EInit#2026!';

async function resetE2eDatabase() {
  await mongoose.connect(E2E_MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await mongoose.connection.dropDatabase();
  await mongoose.disconnect();
}

async function waitForHttp(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Wait for server startup
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

function spawnManaged(command, args, cwd, extraEnv = {}) {
  const isWin = process.platform === 'win32';
  const isNpx = command === 'npx';
  const cmd = isWin && isNpx ? process.execPath : command;
  const finalArgs =
    isWin && isNpx
      ? [path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js'), ...args]
      : args;

  return spawn(cmd, finalArgs, {
    cwd,
    env: { ...process.env, ...extraEnv },
    stdio: 'inherit',
    shell: false,
  });
}

async function run() {
  console.log('Preparing isolated E2E MongoDB database...');
  await resetE2eDatabase();

  const sessionSecret = crypto.randomBytes(32).toString('hex');
  const encryptionKey = crypto.randomBytes(32).toString('hex');

  const backendEnv = {
    NODE_ENV: 'development',
    PORT: '5000',
    FRONTEND_URL: 'http://localhost:5173',
    MONGODB_URI: E2E_MONGODB_URI,
    SESSION_SECRET: sessionSecret,
    DATA_ENCRYPTION_KEY: encryptionKey,
    ADMIN_USERNAME: 'arnab',
    ADMIN_NAME: 'Arnab',
    ADMIN_INITIAL_PASSWORD: E2E_ADMIN_PASSWORD,
    SESSION_TTL_HOURS: '12',
  };

  console.log('Starting backend and frontend servers for E2E tests...');
  const backendProc = spawnManaged(
    'npx',
    ['tsx', 'src/server.ts'],
    path.join(rootDir, 'backend'),
    backendEnv,
  );
  const frontendProc = spawnManaged(
    'npx',
    ['vite', '--port', '5173', '--host', 'localhost'],
    path.join(rootDir, 'frontend'),
  );

  const cleanup = async () => {
    if (process.platform === 'win32') {
      if (backendProc.pid) {
        spawn('taskkill', ['/pid', String(backendProc.pid), '/f', '/t'], { stdio: 'ignore' });
      }
      if (frontendProc.pid) {
        spawn('taskkill', ['/pid', String(frontendProc.pid), '/f', '/t'], { stdio: 'ignore' });
      }
    } else {
      if (!backendProc.killed) backendProc.kill('SIGTERM');
      if (!frontendProc.killed) frontendProc.kill('SIGTERM');
    }
  };

  try {
    await waitForHttp('http://127.0.0.1:5000/api/health');
    await waitForHttp('http://localhost:5173');
    console.log('Both servers ready. Running Playwright E2E suite...');

    const exitCode = await new Promise((resolve) => {
      const pw = spawnManaged(
        'npx',
        ['playwright', 'test'],
        path.join(rootDir, 'frontend'),
        { E2E_ADMIN_INITIAL_PASSWORD: E2E_ADMIN_PASSWORD },
      );
      pw.on('exit', (code) => resolve(code ?? 1));
    });

    await cleanup();
    await resetE2eDatabase();
    process.exit(exitCode);
  } catch (err) {
    console.error('E2E runner failed:', err);
    await cleanup();
    process.exit(1);
  }
}

run();
