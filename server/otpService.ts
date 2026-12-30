import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { generateSecureOtp, hashOtp } from './crypto.ts';
import { isTransactionalEmailConfigured, sendOtpEmail } from './emailService.ts';
import {
  isRedisConfigured,
  isServerlessRuntime,
  redisDel,
  redisGet,
  redisPipeline,
  redisSet,
  redisTtl,
} from './redisClient.ts';

export type OtpPurpose =
  | 'login'
  | 'signup'
  | 'card_control'
  | 'email_verify'
  | 'mpin_change'
  | 'mpin_reset'
  | 'card_remove';
export type OtpAuthMode = 'development' | 'external_adapter';

export interface OtpDispatchResult {
  success: boolean;
  otpSessionId?: string;
  authMode: OtpAuthMode;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  message: string;
  devOtp?: string;
  statusCode?: number;
}

export interface OtpVerificationResult {
  verified: boolean;
  message: string;
  remainingAttempts?: number;
  statusCode?: number;
}

export interface OtpDeliveryAdapter {
  mode: OtpAuthMode;
  deliver(params: {
    mobile: string;
    otp: string;
    purpose: OtpPurpose;
    otpSessionId: string;
  }): Promise<{ ok: boolean; exposeDevOtp: boolean; message: string; statusCode?: number }>;
}

interface StoredOtpRecord {
  id: string;
  mobile: string;
  purpose: OtpPurpose;
  otpHash: string;
  expiresAt: number;
  attempts: number;
  maxAttempts: number;
  consumed: boolean;
  createdAt: number;
}

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_TTL_SECONDS = 300;
const OTP_REDIS_RETENTION_SECONDS = 360; // Keep 60s past expiry so expired check returns exact message
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const RESEND_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;

export function isDemoModeEnabled(): boolean {
  const demoEnv = (process.env.DEMO_MODE || '').trim().toLowerCase();
  if (demoEnv === 'true' || demoEnv === '1') {
    return true;
  }
  if (demoEnv === 'false' || demoEnv === '0') {
    return false;
  }

  const legacyMode = (process.env.OTP_AUTH_MODE || '').trim().toLowerCase();
  if (legacyMode === 'external_adapter' || legacyMode === 'production') {
    return false;
  }

  const isProdRuntime =
    process.env.NODE_ENV === 'production' ||
    process.env.VERCEL === '1' ||
    process.env.VERCEL_ENV === 'production';

  // Never expose OTPs in production unless DEMO_MODE=true is explicitly set
  if (isProdRuntime) {
    return false;
  }

  return true;
}

export function getOtpAuthMode(): OtpAuthMode {
  return isDemoModeEnabled() ? 'development' : 'external_adapter';
}

const developmentOtpAdapter: OtpDeliveryAdapter = {
  mode: 'development',
  async deliver({ mobile, otp, purpose, otpSessionId }) {
    console.info(`[RUPYO DEMO OTP] mobile=${mobile} purpose=${purpose} session=${otpSessionId} otp=${otp}`);
    return {
      ok: true,
      exposeDevOtp: true,
      message: 'Verification code generated on server (valid for 5 minutes).',
    };
  },
};

// Production / external SMS adapter placeholder — never exposes OTP in response
const externalOtpAdapter: OtpDeliveryAdapter = {
  mode: 'external_adapter',
  async deliver() {
    return {
      ok: false,
      exposeDevOtp: false,
      statusCode: 503,
      message:
        'External SMS provider is not configured in production mode. Set DEMO_MODE=true in environment variables to enable academic demo verification.',
    };
  },
};

function resolveOtpAdapter(): OtpDeliveryAdapter {
  return isDemoModeEnabled() ? developmentOtpAdapter : externalOtpAdapter;
}

function redisSessionKey(otpSessionId: string): string {
  return `rupyo:otp:session:${otpSessionId}`;
}

function redisActiveKey(mobile: string, purpose: OtpPurpose): string {
  return `rupyo:otp:active:${mobile}:${purpose}`;
}

function redisCooldownKey(mobile: string, purpose: OtpPurpose): string {
  return `rupyo:otp:cooldown:${mobile}:${purpose}`;
}

async function createOtpInRedis(record: StoredOtpRecord): Promise<{ cooldownWaitSeconds?: number }> {
  const cKey = redisCooldownKey(record.mobile, record.purpose);
  const aKey = redisActiveKey(record.mobile, record.purpose);
  const sKey = redisSessionKey(record.id);

  const [existingCooldown, previousSessionId] = (await redisPipeline([
    ['GET', cKey],
    ['GET', aKey],
  ])) as [string | null, string | null];

  if (existingCooldown) {
    const ttl = await redisTtl(cKey);
    const waitSeconds = ttl > 0 ? ttl : RESEND_COOLDOWN_SECONDS;
    return { cooldownWaitSeconds: waitSeconds };
  }

  // Invalidate previously active OTP for this mobile & purpose
  if (previousSessionId) {
    const prevRaw = await redisGet(redisSessionKey(previousSessionId));
    if (prevRaw) {
      try {
        const prev = JSON.parse(prevRaw) as StoredOtpRecord;
        if (!prev.consumed) {
          prev.consumed = true;
          await redisSet(redisSessionKey(previousSessionId), JSON.stringify(prev), OTP_REDIS_RETENTION_SECONDS);
        }
      } catch {
        await redisDel(redisSessionKey(previousSessionId));
      }
    }
  }

  await redisPipeline([
    ['SET', sKey, JSON.stringify(record), 'EX', OTP_REDIS_RETENTION_SECONDS],
    ['SET', aKey, record.id, 'EX', OTP_TTL_SECONDS],
    ['SET', cKey, String(record.createdAt), 'EX', RESEND_COOLDOWN_SECONDS],
  ]);

  return {};
}

function createOtpInSqlite(db: Database.Database, record: StoredOtpRecord): { cooldownWaitSeconds?: number } {
  const now = record.createdAt;
  const latest = db
    .prepare(
      `SELECT created_at FROM otp_sessions WHERE mobile = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1`
    )
    .get(record.mobile, record.purpose) as { created_at: number } | undefined;

  if (latest && now - latest.created_at < RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((RESEND_COOLDOWN_MS - (now - latest.created_at)) / 1000);
    return { cooldownWaitSeconds: waitSeconds };
  }

  // Invalidate any previously generated active OTPs for this mobile & purpose
  db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE mobile = ? AND purpose = ? AND consumed = 0`).run(
    record.mobile,
    record.purpose
  );

  db.prepare(
    `INSERT INTO otp_sessions (id, mobile, purpose, otp_hash, expires_at, attempts, max_attempts, consumed, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?)`
  ).run(
    record.id,
    record.mobile,
    record.purpose,
    record.otpHash,
    record.expiresAt,
    record.maxAttempts,
    record.createdAt
  );

  return {};
}

export async function requestOtpSession(
  mobile: string,
  purpose: OtpPurpose,
  db?: Database.Database | null
): Promise<OtpDispatchResult> {
  const authMode = getOtpAuthMode();

  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return {
      success: false,
      authMode,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      statusCode: 400,
      message: 'Enter a valid 10-digit Indian mobile number starting with 6–9.',
    };
  }

  const useRedis = isRedisConfigured();
  if (!useRedis && isServerlessRuntime()) {
    return {
      success: false,
      authMode,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      statusCode: 503,
      message:
        'Persistent OTP storage is not configured for serverless deployment. Add UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN (or Vercel KV_REST_API_URL & KV_REST_API_TOKEN) in Environment Variables.',
    };
  }

  if (!useRedis && !db) {
    return {
      success: false,
      authMode,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      statusCode: 500,
      message: 'Database connection unavailable for OTP storage.',
    };
  }

  const adapter = resolveOtpAdapter();
  const now = Date.now();
  const otpSessionId = `otp_${crypto.randomUUID()}`;
  const otp = generateSecureOtp();
  const otpHash = hashOtp(otp, otpSessionId);

  const delivery = await adapter.deliver({ mobile, otp, purpose, otpSessionId });
  if (!delivery.ok) {
    return {
      success: false,
      authMode,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      statusCode: delivery.statusCode || 503,
      message: delivery.message,
    };
  }

  const record: StoredOtpRecord = {
    id: otpSessionId,
    mobile,
    purpose,
    otpHash,
    expiresAt: now + OTP_TTL_MS,
    attempts: 0,
    maxAttempts: MAX_OTP_ATTEMPTS,
    consumed: false,
    createdAt: now,
  };

  const storeRes = useRedis ? await createOtpInRedis(record) : createOtpInSqlite(db!, record);
  if (storeRes.cooldownWaitSeconds && storeRes.cooldownWaitSeconds > 0) {
    return {
      success: false,
      authMode,
      expiresInSeconds: 0,
      resendAfterSeconds: storeRes.cooldownWaitSeconds,
      statusCode: 429,
      message: `Please wait ${storeRes.cooldownWaitSeconds}s before requesting another OTP.`,
    };
  }

  return {
    success: true,
    otpSessionId,
    authMode,
    expiresInSeconds: OTP_TTL_SECONDS,
    resendAfterSeconds: RESEND_COOLDOWN_SECONDS,
    statusCode: 200,
    message: delivery.message,
    // Strictly controlled by DEMO_MODE — never returned in production mode
    ...(delivery.exposeDevOtp && isDemoModeEnabled() ? { devOtp: otp } : {}),
  };
}

export async function verifyOtpSession(
  params: { otpSessionId: string; mobile: string; purpose: OtpPurpose; otp: string },
  db?: Database.Database | null
): Promise<OtpVerificationResult> {
  const { otpSessionId, mobile, purpose, otp } = params;

  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return {
      verified: false,
      statusCode: 400,
      message: 'Enter a valid 10-digit Indian mobile number starting with 6–9.',
    };
  }

  if (!otpSessionId || !otpSessionId.startsWith('otp_')) {
    return {
      verified: false,
      statusCode: 400,
      message: 'Invalid or missing OTP session. Please request a fresh verification code.',
    };
  }

  if (!/^\d{6}$/.test(otp)) {
    return { verified: false, statusCode: 400, message: 'Enter all 6 numeric digits.' };
  }

  const useRedis = isRedisConfigured();
  if (!useRedis && isServerlessRuntime()) {
    return {
      verified: false,
      statusCode: 503,
      message:
        'Persistent OTP storage is not configured for serverless deployment. Add UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN (or Vercel KV_REST_API_URL & KV_REST_API_TOKEN) in Environment Variables.',
    };
  }

  if (useRedis) {
    const sKey = redisSessionKey(otpSessionId);
    const raw = await redisGet(sKey);
    if (!raw) {
      return { verified: false, statusCode: 400, message: 'No active OTP session found. Request a fresh OTP.' };
    }

    let row: StoredOtpRecord;
    try {
      row = JSON.parse(raw) as StoredOtpRecord;
    } catch {
      return { verified: false, statusCode: 400, message: 'Corrupted OTP session. Please request a fresh OTP.' };
    }

    if (row.mobile !== mobile || row.purpose !== purpose) {
      return {
        verified: false,
        statusCode: 403,
        message: 'OTP session does not match this mobile number or action.',
      };
    }

    if (row.consumed) {
      return {
        verified: false,
        statusCode: 400,
        message: 'This OTP has already been used or invalidated. Request a new code.',
      };
    }

    if (Date.now() > row.expiresAt) {
      row.consumed = true;
      await redisSet(sKey, JSON.stringify(row), 60);
      return { verified: false, statusCode: 400, message: 'OTP expired after 5 minutes. Request a new code.' };
    }

    if (row.attempts >= row.maxAttempts) {
      row.consumed = true;
      await redisSet(sKey, JSON.stringify(row), 60);
      return {
        verified: false,
        statusCode: 400,
        message: 'Maximum 5 verification attempts exceeded. Request a new OTP.',
      };
    }

    const candidateHash = hashOtp(otp, row.id);
    const aBuf = Buffer.from(candidateHash, 'hex');
    const bBuf = Buffer.from(row.otpHash, 'hex');
    const matches = aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);

    if (!matches) {
      row.attempts += 1;
      if (row.attempts >= row.maxAttempts) {
        row.consumed = true;
      }
      const remaining = Math.max(0, row.maxAttempts - row.attempts);
      await redisSet(sKey, JSON.stringify(row), OTP_REDIS_RETENTION_SECONDS);
      return {
        verified: false,
        statusCode: 400,
        remainingAttempts: remaining,
        message:
          remaining === 0
            ? 'Incorrect OTP. Maximum 5 attempts reached — please request a new OTP.'
            : `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
      };
    }

    row.consumed = true;
    await redisPipeline([
      ['SET', sKey, JSON.stringify(row), 'EX', 60],
      ['DEL', redisActiveKey(mobile, purpose)],
    ]);
    return { verified: true, statusCode: 200, message: 'OTP verified successfully.' };
  }

  if (!db) {
    return { verified: false, statusCode: 500, message: 'Database connection unavailable for OTP verification.' };
  }

  const row = db
    .prepare(
      `SELECT id, mobile, purpose, otp_hash, expires_at, attempts, max_attempts, consumed
       FROM otp_sessions
       WHERE id = ?`
    )
    .get(otpSessionId) as
    | {
        id: string;
        mobile: string;
        purpose: string;
        otp_hash: string;
        expires_at: number;
        attempts: number;
        max_attempts: number;
        consumed: number;
      }
    | undefined;

  if (!row) {
    return { verified: false, statusCode: 400, message: 'No active OTP session found. Request a fresh OTP.' };
  }

  if (row.mobile !== mobile || row.purpose !== purpose) {
    return {
      verified: false,
      statusCode: 403,
      message: 'OTP session does not match this mobile number or action.',
    };
  }

  if (row.consumed) {
    return {
      verified: false,
      statusCode: 400,
      message: 'This OTP has already been used or invalidated. Request a new code.',
    };
  }

  if (Date.now() > row.expires_at) {
    db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(row.id);
    return { verified: false, statusCode: 400, message: 'OTP expired after 5 minutes. Request a new code.' };
  }

  if (row.attempts >= row.max_attempts) {
    db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(row.id);
    return {
      verified: false,
      statusCode: 400,
      message: 'Maximum 5 verification attempts exceeded. Request a new OTP.',
    };
  }

  const candidateHash = hashOtp(otp, row.id);
  const aBuf = Buffer.from(candidateHash, 'hex');
  const bBuf = Buffer.from(row.otp_hash, 'hex');
  const matches = aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);

  if (!matches) {
    const nextAttempts = row.attempts + 1;
    const locked = nextAttempts >= row.max_attempts ? 1 : 0;
    db.prepare(`UPDATE otp_sessions SET attempts = ?, consumed = ? WHERE id = ?`).run(nextAttempts, locked, row.id);
    const remaining = Math.max(0, row.max_attempts - nextAttempts);
    return {
      verified: false,
      statusCode: 400,
      remainingAttempts: remaining,
      message:
        remaining === 0
          ? 'Incorrect OTP. Maximum 5 attempts reached — please request a new OTP.'
          : `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
    };
  }

  // Mark consumed immediately to prevent OTP reuse
  db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(row.id);
  return { verified: true, statusCode: 200, message: 'OTP verified successfully.' };
}

// ============================================================================
// ISOLATED EMAIL VERIFICATION OTP (separate purpose & key space from mobile OTP)
// ============================================================================

export interface EmailOtpDispatchResult extends OtpDispatchResult {
  maskedEmail?: string;
  providerConfigured: boolean;
}

function buildEmailSubjectKey(userId: string, email: string): string {
  return `email:${userId}:${email.trim().toLowerCase()}`;
}

function maskEmailServer(email: string): string {
  const clean = email.trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx);
  if (local.length <= 2) return `${local[0] || ''}***${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}${domain}`;
}

function isEmailProviderConfigured(): boolean {
  return isTransactionalEmailConfigured();
}

function emailRedisSessionKey(otpSessionId: string): string {
  return `rupyo:email-otp:session:${otpSessionId}`;
}

function emailRedisActiveKey(subjectKey: string): string {
  return `rupyo:email-otp:active:${subjectKey}`;
}

function emailRedisCooldownKey(subjectKey: string): string {
  return `rupyo:email-otp:cooldown:${subjectKey}`;
}

export async function invalidateEmailOtpsForUser(
  userId: string,
  email: string,
  db?: Database.Database | null
): Promise<void> {
  const subjectKey = buildEmailSubjectKey(userId, email);
  if (isRedisConfigured()) {
    const aKey = emailRedisActiveKey(subjectKey);
    const prevId = await redisGet(aKey);
    if (prevId) {
      await redisDel(emailRedisSessionKey(prevId));
    }
    await redisDel(aKey);
    await redisDel(emailRedisCooldownKey(subjectKey));
    return;
  }
  if (db) {
    db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE mobile = ? AND purpose = 'email_verify' AND consumed = 0`).run(
      subjectKey
    );
  }
}

export async function requestEmailOtpSession(
  userId: string,
  email: string,
  db?: Database.Database | null
): Promise<EmailOtpDispatchResult> {
  const normalizedEmail = email.trim().toLowerCase();
  const maskedEmail = maskEmailServer(normalizedEmail);
  const authMode = getOtpAuthMode();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
    return {
      success: false,
      authMode,
      providerConfigured: isEmailProviderConfigured(),
      maskedEmail,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      statusCode: 400,
      message: 'Enter a valid email address before requesting verification.',
    };
  }

  const providerConfigured = isEmailProviderConfigured();
  const demoMode = isDemoModeEnabled();

  // Production / non-demo mode: refuse fake success and never expose OTPs when no email provider is configured
  if (!demoMode && !providerConfigured) {
    return {
      success: false,
      authMode: 'external_adapter',
      providerConfigured: false,
      maskedEmail,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      statusCode: 503,
      message:
        'Production email delivery provider is not configured. Email OTP cannot be sent in production mode (no OTP was exposed or logged). Configure RESEND_API_KEY (or EMAIL_PROVIDER_API_KEY) and EMAIL_FROM, or enable DEMO_MODE=true for local academic testing.',
    };
  }

  const useRedis = isRedisConfigured();
  if (!useRedis && isServerlessRuntime()) {
    return {
      success: false,
      authMode,
      providerConfigured: false,
      maskedEmail,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      statusCode: 503,
      message:
        'Persistent OTP storage is not configured for serverless deployment. Add Redis environment variables to enable email verification.',
    };
  }

  if (!useRedis && !db) {
    return {
      success: false,
      authMode,
      providerConfigured: false,
      maskedEmail,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      statusCode: 500,
      message: 'Database connection unavailable for email OTP storage.',
    };
  }

  const subjectKey = buildEmailSubjectKey(userId, normalizedEmail);
  const now = Date.now();
  const otpSessionId = `eotp_${crypto.randomUUID()}`;
  const otp = generateSecureOtp();
  const otpHash = hashOtp(otp, otpSessionId);

  if (useRedis) {
    const cKey = emailRedisCooldownKey(subjectKey);
    const aKey = emailRedisActiveKey(subjectKey);
    const sKey = emailRedisSessionKey(otpSessionId);

    const [existingCooldown, prevSessionId] = (await redisPipeline([
      ['GET', cKey],
      ['GET', aKey],
    ])) as [string | null, string | null];

    if (existingCooldown) {
      const ttl = await redisTtl(cKey);
      const waitSeconds = ttl > 0 ? ttl : RESEND_COOLDOWN_SECONDS;
      return {
        success: false,
        authMode,
        providerConfigured: false,
        maskedEmail,
        expiresInSeconds: 0,
        resendAfterSeconds: waitSeconds,
        statusCode: 429,
        message: `Please wait ${waitSeconds}s before requesting another email OTP.`,
      };
    }

    if (prevSessionId) {
      const prevRaw = await redisGet(emailRedisSessionKey(prevSessionId));
      if (prevRaw) {
        try {
          const prev = JSON.parse(prevRaw) as StoredOtpRecord;
          prev.consumed = true;
          await redisSet(emailRedisSessionKey(prevSessionId), JSON.stringify(prev), OTP_REDIS_RETENTION_SECONDS);
        } catch {
          await redisDel(emailRedisSessionKey(prevSessionId));
        }
      }
    }

    const record: StoredOtpRecord = {
      id: otpSessionId,
      mobile: subjectKey,
      purpose: 'email_verify',
      otpHash,
      expiresAt: now + OTP_TTL_MS,
      attempts: 0,
      maxAttempts: MAX_OTP_ATTEMPTS,
      consumed: false,
      createdAt: now,
    };

    await redisPipeline([
      ['SET', sKey, JSON.stringify(record), 'EX', OTP_REDIS_RETENTION_SECONDS],
      ['SET', aKey, otpSessionId, 'EX', OTP_TTL_SECONDS],
      ['SET', cKey, String(now), 'EX', RESEND_COOLDOWN_SECONDS],
    ]);
  } else {
    const latest = db!
      .prepare(
        `SELECT created_at FROM otp_sessions WHERE mobile = ? AND purpose = 'email_verify' ORDER BY created_at DESC LIMIT 1`
      )
      .get(subjectKey) as { created_at: number } | undefined;

    if (latest && now - latest.created_at < RESEND_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((RESEND_COOLDOWN_MS - (now - latest.created_at)) / 1000);
      return {
        success: false,
        authMode,
        providerConfigured: false,
        maskedEmail,
        expiresInSeconds: 0,
        resendAfterSeconds: waitSeconds,
        statusCode: 429,
        message: `Please wait ${waitSeconds}s before requesting another email OTP.`,
      };
    }

    db!
      .prepare(`UPDATE otp_sessions SET consumed = 1 WHERE mobile = ? AND purpose = 'email_verify' AND consumed = 0`)
      .run(subjectKey);

    db!
      .prepare(
        `INSERT INTO otp_sessions (id, mobile, purpose, otp_hash, expires_at, attempts, max_attempts, consumed, created_at)
         VALUES (?, ?, 'email_verify', ?, ?, 0, ?, 0, ?)`
      )
      .run(otpSessionId, subjectKey, otpHash, now + OTP_TTL_MS, MAX_OTP_ATTEMPTS, now);
  }

  if (!demoMode) {
    const sentRes = await sendOtpEmail({
      toEmail: normalizedEmail,
      otp,
      expiresMinutes: Math.round(OTP_TTL_SECONDS / 60),
    });
    if (!sentRes.sent) {
      // Invalidate unsent OTP and clear cooldown so the user can retry cleanly
      if (useRedis) {
        await redisDel(
          emailRedisSessionKey(otpSessionId),
          emailRedisActiveKey(subjectKey),
          emailRedisCooldownKey(subjectKey)
        );
      } else if (db) {
        db.prepare(`DELETE FROM otp_sessions WHERE id = ?`).run(otpSessionId);
      }
      return {
        success: false,
        authMode: 'external_adapter',
        providerConfigured: sentRes.providerConfigured,
        maskedEmail,
        expiresInSeconds: 0,
        resendAfterSeconds: 0,
        statusCode: sentRes.statusCode,
        message: sentRes.message,
      };
    }
    return {
      success: true,
      otpSessionId,
      authMode: 'external_adapter',
      providerConfigured: true,
      maskedEmail,
      expiresInSeconds: OTP_TTL_SECONDS,
      resendAfterSeconds: RESEND_COOLDOWN_SECONDS,
      statusCode: 200,
      message: `Verification code sent to ${maskedEmail} (valid for 5 minutes).`,
    };
  }

  console.info(`[RUPYO DEMO EMAIL OTP] user=${userId} email=${maskedEmail} session=${otpSessionId} otp=${otp}`);

  return {
    success: true,
    otpSessionId,
    authMode: 'development',
    providerConfigured,
    maskedEmail,
    expiresInSeconds: OTP_TTL_SECONDS,
    resendAfterSeconds: RESEND_COOLDOWN_SECONDS,
    statusCode: 200,
    message: 'Development email verification code generated (valid for 5 minutes).',
    devOtp: otp,
  };
}

export async function verifyEmailOtpSession(
  params: { otpSessionId: string; userId: string; email: string; otp: string },
  db?: Database.Database | null
): Promise<OtpVerificationResult> {
  const { otpSessionId, userId, email, otp } = params;
  const subjectKey = buildEmailSubjectKey(userId, email);

  if (!otpSessionId || !otpSessionId.startsWith('eotp_')) {
    return {
      verified: false,
      statusCode: 400,
      message: 'Invalid or missing email verification session. Request a fresh OTP.',
    };
  }

  if (!/^\d{6}$/.test(otp)) {
    return { verified: false, statusCode: 400, message: 'Enter all 6 numeric digits.' };
  }

  const useRedis = isRedisConfigured();
  if (!useRedis && isServerlessRuntime()) {
    return {
      verified: false,
      statusCode: 503,
      message: 'Persistent OTP storage is not configured for serverless deployment.',
    };
  }

  if (useRedis) {
    const sKey = emailRedisSessionKey(otpSessionId);
    const raw = await redisGet(sKey);
    if (!raw) {
      return { verified: false, statusCode: 400, message: 'No active email OTP session found. Request a new code.' };
    }
    let row: StoredOtpRecord;
    try {
      row = JSON.parse(raw) as StoredOtpRecord;
    } catch {
      return { verified: false, statusCode: 400, message: 'Corrupted email OTP session. Request a new code.' };
    }
    if (row.mobile !== subjectKey || row.purpose !== 'email_verify') {
      return {
        verified: false,
        statusCode: 403,
        message: 'Email OTP does not match this account or email address.',
      };
    }
    if (row.consumed) {
      return {
        verified: false,
        statusCode: 400,
        message: 'This OTP has already been used or invalidated. Request a new code.',
      };
    }
    if (Date.now() > row.expiresAt) {
      row.consumed = true;
      await redisSet(sKey, JSON.stringify(row), 60);
      return { verified: false, statusCode: 400, message: 'OTP expired after 5 minutes. Request a new code.' };
    }
    if (row.attempts >= row.maxAttempts) {
      row.consumed = true;
      await redisSet(sKey, JSON.stringify(row), 60);
      return {
        verified: false,
        statusCode: 400,
        message: 'Maximum 5 verification attempts exceeded. Request a new OTP.',
      };
    }
    const candidateHash = hashOtp(otp, row.id);
    const aBuf = Buffer.from(candidateHash, 'hex');
    const bBuf = Buffer.from(row.otpHash, 'hex');
    const matches = aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
    if (!matches) {
      row.attempts += 1;
      if (row.attempts >= row.maxAttempts) row.consumed = true;
      const remaining = Math.max(0, row.maxAttempts - row.attempts);
      await redisSet(sKey, JSON.stringify(row), OTP_REDIS_RETENTION_SECONDS);
      return {
        verified: false,
        statusCode: 400,
        remainingAttempts: remaining,
        message:
          remaining === 0
            ? 'Incorrect OTP. Maximum 5 attempts reached — please request a new OTP.'
            : `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
      };
    }
    row.consumed = true;
    await redisPipeline([
      ['SET', sKey, JSON.stringify(row), 'EX', 60],
      ['DEL', emailRedisActiveKey(subjectKey)],
    ]);
    return { verified: true, statusCode: 200, message: 'Email verified successfully.' };
  }

  if (!db) {
    return { verified: false, statusCode: 500, message: 'Database connection unavailable for email OTP verification.' };
  }

  const row = db
    .prepare(
      `SELECT id, mobile, purpose, otp_hash, expires_at, attempts, max_attempts, consumed
       FROM otp_sessions
       WHERE id = ?`
    )
    .get(otpSessionId) as
    | {
        id: string;
        mobile: string;
        purpose: string;
        otp_hash: string;
        expires_at: number;
        attempts: number;
        max_attempts: number;
        consumed: number;
      }
    | undefined;

  if (!row) {
    return { verified: false, statusCode: 400, message: 'No active email OTP session found. Request a new code.' };
  }
  if (row.mobile !== subjectKey || row.purpose !== 'email_verify') {
    return {
      verified: false,
      statusCode: 403,
      message: 'Email OTP does not match this account or email address.',
    };
  }
  if (row.consumed) {
    return {
      verified: false,
      statusCode: 400,
      message: 'This OTP has already been used or invalidated. Request a new code.',
    };
  }
  if (Date.now() > row.expires_at) {
    db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(row.id);
    return { verified: false, statusCode: 400, message: 'OTP expired after 5 minutes. Request a new code.' };
  }
  if (row.attempts >= row.max_attempts) {
    db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(row.id);
    return {
      verified: false,
      statusCode: 400,
      message: 'Maximum 5 verification attempts exceeded. Request a new OTP.',
    };
  }

  const candidateHash = hashOtp(otp, row.id);
  const aBuf = Buffer.from(candidateHash, 'hex');
  const bBuf = Buffer.from(row.otp_hash, 'hex');
  const matches = aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);

  if (!matches) {
    const nextAttempts = row.attempts + 1;
    const locked = nextAttempts >= row.max_attempts ? 1 : 0;
    db.prepare(`UPDATE otp_sessions SET attempts = ?, consumed = ? WHERE id = ?`).run(nextAttempts, locked, row.id);
    const remaining = Math.max(0, row.max_attempts - nextAttempts);
    return {
      verified: false,
      statusCode: 400,
      remainingAttempts: remaining,
      message:
        remaining === 0
          ? 'Incorrect OTP. Maximum 5 attempts reached — please request a new OTP.'
          : `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
    };
  }

  db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(row.id);
  return { verified: true, statusCode: 200, message: 'Email verified successfully.' };
}

// ============================================================================
// SINGLE-USE SIGNUP VERIFICATION TICKETS (bound to mobile + purpose='signup')
// ============================================================================

const SIGNUP_TICKET_TTL_MS = 15 * 60 * 1000; // 15 minutes
const SIGNUP_TICKET_TTL_SECONDS = 900;

interface StoredSignupTicket {
  id: string;
  tokenHash: string;
  mobile: string;
  purpose: 'signup';
  expiresAt: number;
  createdAt: number;
}

function hashSignupTicket(ticket: string): string {
  return crypto.createHash('sha256').update(ticket).digest('hex');
}

function redisSignupTicketKey(tokenHash: string): string {
  return `rupyo:signup-ticket:${tokenHash}`;
}

export async function issueSignupTicket(
  mobile: string,
  db?: Database.Database | null
): Promise<{ signupTicket: string; expiresInSeconds: number }> {
  const useRedis = isRedisConfigured();
  if (!useRedis && isServerlessRuntime()) {
    throw new Error('Persistent ticket storage is not configured for serverless deployment.');
  }
  if (!useRedis && !db) {
    throw new Error('Database connection unavailable for signup ticket storage.');
  }

  const now = Date.now();
  const ticketId = `st_${crypto.randomUUID()}`;
  const rawToken = `sgt_${crypto.randomBytes(32).toString('base64url')}`;
  const tokenHash = hashSignupTicket(rawToken);
  const record: StoredSignupTicket = {
    id: ticketId,
    tokenHash,
    mobile,
    purpose: 'signup',
    expiresAt: now + SIGNUP_TICKET_TTL_MS,
    createdAt: now,
  };

  if (useRedis) {
    await redisSet(redisSignupTicketKey(tokenHash), JSON.stringify(record), SIGNUP_TICKET_TTL_SECONDS);
  } else {
    db!
      .prepare(
        `INSERT INTO signup_tickets (id, token_hash, mobile, purpose, expires_at, consumed, created_at)
         VALUES (?, ?, ?, 'signup', ?, 0, ?)`
      )
      .run(ticketId, tokenHash, mobile, record.expiresAt, now);
  }

  return { signupTicket: rawToken, expiresInSeconds: SIGNUP_TICKET_TTL_SECONDS };
}

export async function consumeSignupTicket(
  ticket: string,
  mobile: string,
  db?: Database.Database | null
): Promise<{ ok: boolean; error?: string }> {
  const cleanTicket = String(ticket || '').trim();
  if (!cleanTicket || !cleanTicket.startsWith('sgt_') || cleanTicket.length < 24) {
    return { ok: false, error: 'Valid OTP verification ticket is required to complete signup.' };
  }

  const tokenHash = hashSignupTicket(cleanTicket);
  const now = Date.now();
  const useRedis = isRedisConfigured();

  if (!useRedis && isServerlessRuntime()) {
    return { ok: false, error: 'Persistent ticket storage is not configured for serverless deployment.' };
  }

  if (useRedis) {
    const key = redisSignupTicketKey(tokenHash);
    const [raw, deletedCount] = (await redisPipeline([
      ['GET', key],
      ['DEL', key],
    ])) as [string | null, number];
    if (!raw || deletedCount !== 1) {
      return { ok: false, error: 'OTP verification ticket is invalid, expired, or already used. Please verify OTP again.' };
    }
    let parsed: StoredSignupTicket;
    try {
      parsed = JSON.parse(raw) as StoredSignupTicket;
    } catch {
      return { ok: false, error: 'Invalid OTP verification ticket.' };
    }
    if (parsed.purpose !== 'signup' || parsed.mobile !== mobile || now > parsed.expiresAt) {
      return { ok: false, error: 'OTP verification ticket does not match this mobile number or has expired.' };
    }
    return { ok: true };
  }

  if (!db) {
    return { ok: false, error: 'Database connection unavailable for signup ticket verification.' };
  }

  const info = db
    .prepare(
      `UPDATE signup_tickets
       SET consumed = 1
       WHERE token_hash = ? AND mobile = ? AND purpose = 'signup' AND consumed = 0 AND expires_at >= ?`
    )
    .run(tokenHash, mobile, now);

  if (info.changes !== 1) {
    return {
      ok: false,
      error: 'OTP verification ticket is invalid, expired, or already used. Please verify OTP again.',
    };
  }
  return { ok: true };
}
