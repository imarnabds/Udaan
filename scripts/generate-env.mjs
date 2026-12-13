import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function ensureBackendEnv() {
  const envPath = path.join(rootDir, 'backend', '.env');
  if (fs.existsSync(envPath)) {
    console.log('backend/.env already exists (skipping generation).');
    return;
  }

  const sessionSecret = crypto.randomBytes(32).toString('hex');
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  const initialPassword = `Arnab!${crypto.randomBytes(6).toString('base64url')}9@`;

  const content = [
    'PORT=5000',
    'NODE_ENV=development',
    'FRONTEND_URL=http://localhost:5173',
    'MONGODB_URI=mongodb://127.0.0.1:27017/ipo_management',
    `SESSION_SECRET=${sessionSecret}`,
    `DATA_ENCRYPTION_KEY=${encryptionKey}`,
    'ADMIN_USERNAME=arnab',
    'ADMIN_NAME=Arnab',
    `ADMIN_INITIAL_PASSWORD="${initialPassword}"`,
    'SESSION_TTL_HOURS=12',
    '',
  ].join('\n');

  fs.writeFileSync(envPath, content, { encoding: 'utf8', mode: 0o600 });
  console.log('Generated backend/.env with fresh random cryptographic keys.');
}

function ensureFrontendEnv() {
  const envPath = path.join(rootDir, 'frontend', '.env');
  if (fs.existsSync(envPath)) {
    console.log('frontend/.env already exists (skipping generation).');
    return;
  }

  const content = [
    'VITE_API_BASE_URL=http://localhost:5000',
    'VITE_SOCKET_URL=http://localhost:5000',
    '',
  ].join('\n');

  fs.writeFileSync(envPath, content, { encoding: 'utf8' });
  console.log('Generated frontend/.env from defaults.');
}

ensureBackendEnv();
ensureFrontendEnv();
