// Authentication & authorization (spec §46, §47): username/password with
// scrypt (Argon2id-equivalent KDF in the Node runtime; the Java build uses
// Argon2PasswordEncoder), secure HTTP-only session cookies, roles
// ADMIN / USER / VIEWER.
import crypto from 'node:crypto';
import { store, uid, now } from './store.js';
import { config } from './config.js';

export const Role = { ADMIN: 'ADMIN', USER: 'USER', VIEWER: 'VIEWER' };
const ROLE_RANK = { VIEWER: 1, USER: 2, ADMIN: 3 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64);
  return `scrypt:${salt.toString('base64')}:${hash.toString('base64')}`;
}
export function verifyPassword(password, stored) {
  try {
    const [scheme, saltB64, hashB64] = String(stored).split(':');
    if (scheme !== 'scrypt') return false;
    const hash = crypto.scryptSync(String(password), Buffer.from(saltB64, 'base64'), 64);
    return crypto.timingSafeEqual(hash, Buffer.from(hashB64, 'base64'));
  } catch { return false; }
}

export function bootstrapAdmin() {
  const existing = store.find('users', u => u.username === config.adminUsername);
  if (!existing) {
    store.insert('users', {
      id: uid('user_'), username: config.adminUsername,
      passwordHash: hashPassword(config.adminPassword),
      role: Role.ADMIN, createdAt: now(),
    });
    console.log(`[auth] Bootstrap admin user "${config.adminUsername}" created (set WEBSITE_CLOSER_ADMIN_PASSWORD in production)`);
  }
}

export function login(username, password) {
  const user = store.find('users', u => u.username === username);
  if (!user || !verifyPassword(password, user.passwordHash)) return null;
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600 * 1000).toISOString();
  store.insert('sessions', { id: uid('sess_'), userId: user.id, tokenHash: crypto.createHash('sha256').update(token).digest('hex'), expiresAt, createdAt: now() });
  return { user, token, expiresAt };
}

export function userFromToken(token) {
  if (!token) return null;
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  const session = store.find('sessions', s => s.tokenHash === hash);
  if (!session || new Date(session.expiresAt).getTime() < Date.now()) return null;
  return store.find('users', u => u.id === session.userId) || null;
}

export function logout(token) {
  const hash = crypto.createHash('sha256').update(token).digest('hex');
  store.remove('sessions', s => s.tokenHash === hash);
}

export function requireRole(user, minRole) {
  return !!user && (ROLE_RANK[user.role] || 0) >= (ROLE_RANK[minRole] || 0);
}

export function publicUser(user) {
  return user ? { id: user.id, username: user.username, role: user.role, createdAt: user.createdAt } : null;
}

export function sessionCookie(token, expiresAt) {
  const parts = [
    `wc_session=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax',
    `Expires=${new Date(expiresAt).toUTCString()}`,
  ];
  if (config.secureCookies) parts.push('Secure');
  return parts.join('; ');
}
export function clearSessionCookie() {
  return 'wc_session=; Path=/; HttpOnly; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT';
}
export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0) out[part.slice(0, eq).trim()] = part.slice(eq + 1).trim();
  }
  return out;
}
