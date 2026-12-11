import crypto from 'node:crypto';
import { config } from './config.js';

// ---------- Contraseñas (scrypt con sal aleatoria) ----------
export function hashPassword(plain) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(plain, stored) {
  const [salt, key] = String(stored || '').split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(String(plain), salt, 64);
  const expected = Buffer.from(key, 'hex');
  return expected.length === derived.length && crypto.timingSafeEqual(expected, derived);
}

// ---------- JWT HS256 con expiración ----------
const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');
const hmac = (secret, data) => crypto.createHmac('sha256', secret).update(data).digest('base64url');

export function signJwt(payload) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64url({ alg: 'HS256', typ: 'JWT' });
  const body = b64url({ ...payload, iat: now, exp: now + config.jwtTtlHours * 3600 });
  return `${header}.${body}.${hmac(config.jwtSecret, `${header}.${body}`)}`;
}

export function verifyJwt(token) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const [header, body, sig] = parts;
  const expected = hmac(config.jwtSecret, `${header}.${body}`);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return null;
  }
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;
  return payload;
}

// ---------- TOTP (RFC 6238), compatible con Google Authenticator ----------
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret() {
  const bytes = crypto.randomBytes(20);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += B32[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function base32Decode(secret) {
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) {
    const v = B32.indexOf(c);
    if (v >= 0) bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function totpCode(secret, timeMs = Date.now()) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timeMs / 30000)));
  const h = crypto.createHmac('sha1', base32Decode(secret)).update(counter).digest();
  const offset = h[h.length - 1] & 0x0f;
  return String((h.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

export function verifyTotp(secret, code) {
  const clean = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  return [-1, 0, 1].some((w) => totpCode(secret, Date.now() + w * 30000) === clean);
}

export function totpUri(secret, email) {
  return `otpauth://totp/CanCha%20Smart:${encodeURIComponent(email)}?secret=${secret}&issuer=CanCha%20Smart`;
}

// ---------- Ticket QR firmado ----------
// Formato: CS1.<codigo>.<firma>. La firma (HMAC-SHA256) impide falsificar un
// código; la vigencia (horario) y el estado se validan contra la base de datos.
export function signQrToken(codigo) {
  return `CS1.${codigo}.${hmac(config.qrSecret, `CS1.${codigo}`).slice(0, 22)}`;
}

export function parseQrToken(token) {
  const match = /^CS1\.([A-Z0-9-]{6,20})\.([A-Za-z0-9_-]{22})$/.exec(String(token || '').trim());
  if (!match) return null;
  const [, codigo, sig] = match;
  const expected = hmac(config.qrSecret, `CS1.${codigo}`).slice(0, 22);
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  return { codigo };
}
