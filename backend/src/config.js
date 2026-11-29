// Environment configuration (spec §66). Secrets are never committed; see .env.example.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = process.env.WEBSITE_CLOSER_DATA_PATH
  ? path.resolve(process.env.WEBSITE_CLOSER_DATA_PATH)
  : path.resolve(process.cwd(), 'data');

function bool(v, dflt) {
  if (v === undefined || v === '') return dflt;
  return ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase());
}
function int(v, dflt) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : dflt;
}

export const config = {
  port: int(process.env.PORT || process.env.WEBSITE_CLOSER_PORT, 8080),
  host: process.env.WEBSITE_CLOSER_HOST || '0.0.0.0',
  dataPath: root,
  dbPath: path.join(root, 'db.json'),
  storagePath: process.env.WEBSITE_CLOSER_STORAGE_PATH || path.join(root, 'storage'),
  databaseUrl: process.env.WEBSITE_CLOSER_DATABASE_URL || process.env.DATABASE_URL || '',
  redisUrl: process.env.WEBSITE_CLOSER_REDIS_URL || process.env.REDIS_URL || '',
  browserWorkerUrl: process.env.WEBSITE_CLOSER_BROWSER_WORKER_URL || 'http://127.0.0.1:8091',
  encryptionKey: process.env.WEBSITE_CLOSER_ENCRYPTION_KEY || '',
  adminUsername: process.env.WEBSITE_CLOSER_ADMIN_USERNAME || 'admin',
  adminPassword: process.env.WEBSITE_CLOSER_ADMIN_PASSWORD || 'admin123',
  // SSRF (spec §44/§76): private networks blocked unless an administrator opts in.
  allowPrivateNetworks: bool(process.env.WEBSITE_CLOSER_ALLOW_PRIVATE, false),
  ssrfAllowlist: (process.env.WEBSITE_CLOSER_SSRF_ALLOWLIST || '')
    .split(',').map(s => s.trim()).filter(Boolean),
  maxWorkers: int(process.env.WEBSITE_CLOSER_MAX_WORKERS, 8),
  maxMemoryMb: int(process.env.WEBSITE_CLOSER_MAX_MEMORY, 2048),
  previewPort: int(process.env.WEBSITE_CLOSER_PREVIEW_PORT, 8090),
  sessionTtlHours: int(process.env.WEBSITE_CLOSER_SESSION_TTL_HOURS, 12),
  secureCookies: bool(process.env.WEBSITE_CLOSER_SECURE_COOKIES, false),
  logLevel: process.env.WEBSITE_CLOSER_LOG_LEVEL || 'INFO',
};

// Resolve / generate the master encryption key (spec §45). In production supply
// WEBSITE_CLOSER_ENCRYPTION_KEY (32-byte base64) via env / Docker secret / KMS.
export function encryptionKey() {
  if (config.encryptionKey) {
    const k = Buffer.from(config.encryptionKey, 'base64');
    if (k.length === 32) return k;
    return crypto.createHash('sha256').update(config.encryptionKey).digest();
  }
  const keyFile = path.join(config.dataPath, '.encryption-key');
  fs.mkdirSync(config.dataPath, { recursive: true });
  if (fs.existsSync(keyFile)) return Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'base64');
  const k = crypto.randomBytes(32);
  fs.writeFileSync(keyFile, k.toString('base64'), { mode: 0o600 });
  console.warn('[security] Generated development encryption key at', keyFile,
    '— set WEBSITE_CLOSER_ENCRYPTION_KEY in production.');
  return k;
}
