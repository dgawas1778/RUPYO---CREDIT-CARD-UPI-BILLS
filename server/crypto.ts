import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const IS_SERVERLESS = Boolean(
  process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV ||
    process.env.AWS_LAMBDA_FUNCTION_NAME
);
const DATA_DIR = IS_SERVERLESS ? '/tmp/.rupyo_data' : path.resolve(process.cwd(), '.rupyo_data');
const KEY_FILE = path.join(DATA_DIR, '.master.key');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
}

function loadOrCreateMasterSecret(): Buffer {
  const envKey = process.env.DATA_ENCRYPTION_KEY?.trim();
  if (envKey && envKey !== 'REPLACE_WITH_32_BYTE_HEX_OR_SECRET') {
    return crypto.createHash('sha256').update(envKey).digest();
  }
  const sessionSecret = process.env.SESSION_SECRET?.trim();
  if (IS_SERVERLESS && sessionSecret && sessionSecret !== 'REPLACE_WITH_LONG_RANDOM_SECRET') {
    return crypto.createHash('sha256').update(`rupyo-master:${sessionSecret}`).digest();
  }
  try {
    ensureDataDir();
    if (fs.existsSync(KEY_FILE)) {
      const raw = fs.readFileSync(KEY_FILE, 'utf8').trim();
      if (raw.length >= 32) {
        return crypto.createHash('sha256').update(raw).digest();
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(KEY_FILE, generated, { mode: 0o600 });
    return crypto.createHash('sha256').update(generated).digest();
  } catch {
    if (sessionSecret && sessionSecret !== 'REPLACE_WITH_LONG_RANDOM_SECRET') {
      return crypto.createHash('sha256').update(`rupyo-master:${sessionSecret}`).digest();
    }
    return crypto.randomBytes(32);
  }
}

const MASTER_KEY = loadOrCreateMasterSecret();

export function hashMpin(mpin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(mpin, salt, 64, { N: 16384, r: 8, p: 1 });
  return `${salt}:${derived.toString('hex')}`;
}

export function verifyMpinHash(mpin: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const expected = Buffer.from(hexHash, 'hex');
  const derived = crypto.scryptSync(mpin, salt, 64, { N: 16384, r: 8, p: 1 });
  if (expected.length !== derived.length) return false;
  return crypto.timingSafeEqual(expected, derived);
}

export function encryptSensitive(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSensitive(ciphertext: string): string {
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted payload format');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', MASTER_KEY, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
  return decrypted.toString('utf8');
}

export function generateSecureOtp(): string {
  return crypto.randomInt(100000, 999999).toString();
}

export function hashOtp(otp: string, otpId: string): string {
  return crypto.createHmac('sha256', MASTER_KEY).update(`${otpId}:${otp}`).digest('hex');
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashSessionToken(token: string): string {
  const sessionSecret = process.env.SESSION_SECRET?.trim() || MASTER_KEY.toString('hex');
  return crypto.createHmac('sha256', sessionSecret).update(token).digest('hex');
}

export function maskPanDisplay(pan: string): string {
  const clean = pan.trim().toUpperCase();
  if (clean.length !== 10) return clean;
  return `${clean.slice(0, 2)}XXX${clean.slice(5, 9)}${clean.slice(9)}`;
}

export function formatMaskedCardNumber(fullNumber: string): string {
  const digits = fullNumber.replace(/\D/g, '');
  if (digits.length === 15) {
    return `•••• •••••• •${digits.slice(-4)}`;
  }
  return `•••• •••• •••• ${digits.slice(-4)}`;
}

export function formatReadableCardNumber(fullNumber: string): string {
  const digits = fullNumber.replace(/\D/g, '');
  if (digits.length === 15) {
    return `${digits.slice(0, 4)} ${digits.slice(4, 10)} ${digits.slice(10, 15)}`;
  }
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ').trim();
}
