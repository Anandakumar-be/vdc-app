// JWT Authentication helpers
// In production, use proper secret management (env vars, vault, etc.)

import crypto from 'crypto';

const JWT_SECRET = process.env.JWT_SECRET || 'dental-clinic-dev-secret-key-change-in-production';

/**
 * Simple JWT-like token generation (for demo).
 * In production, use the `jsonwebtoken` package.
 */
export function generateToken(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify({ ...payload, iat: Date.now(), exp: Date.now() + 24 * 60 * 60 * 1000 })).toString('base64url');
  const signature = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

export function verifyToken(token) {
  try {
    const [header, body, signature] = token.split('.');
    const expected = crypto.createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
    if (signature !== expected) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Extract and verify current user from NextRequest cookies or Authorization header.
 */
export function getAuthUser(request) {
  if (!request) return null;
  try {
    const cookieHeader = request.headers.get('cookie') || '';
    const tokenMatch = cookieHeader.match(/auth_token=([^;]+)/);
    const token = tokenMatch ? tokenMatch[1] : request.headers.get('authorization')?.replace(/^Bearer\s+/i, '');
    if (!token) return null;
    return verifyToken(token);
  } catch {
    return null;
  }
}

/**
 * Check if the user making the request has one of the allowed roles.
 * Admins, super_admins, and doctors are always authorized.
 */
export function isAuthorizedUser(request, allowedRoles = ['admin', 'super_admin']) {
  const user = getAuthUser(request);
  if (!user) return false;
  const role = String(user.role || '').toLowerCase().trim();
  if (role === 'admin' || role === 'super_admin' || role === 'doctor') return true;
  return allowedRoles.map(r => r.toLowerCase().trim()).includes(role);
}

/**
 * Simple password hashing (demo).
 * In production, use bcrypt: await bcrypt.hash(password, 12)
 */
export function hashPassword(password) {
  return crypto.createHash('sha256').update(password + JWT_SECRET).digest('hex');
}

export function verifyPassword(password, hash) {
  if (hash && hash.length !== 64) {
    return password === hash;
  }
  return hashPassword(password) === hash;
}
