import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { generateSecureOtp, hashOtp } from './crypto.ts';

export type OtpPurpose = 'login' | 'signup' | 'card_control';
export type OtpAuthMode = 'development' | 'external_adapter';

export interface OtpDispatchResult {
  success: boolean;
  otpSessionId?: string;
  authMode: OtpAuthMode;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  message: string;
  devOtp?: string;
}

export interface OtpVerificationResult {
  verified: boolean;
  message: string;
  remainingAttempts?: number;
}

export interface OtpDeliveryAdapter {
  mode: OtpAuthMode;
  deliver(params: {
    mobile: string;
    otp: string;
    purpose: OtpPurpose;
    otpSessionId: string;
  }): Promise<{ ok: boolean; exposeDevOtp: boolean; message: string }>;
}

const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const MAX_OTP_ATTEMPTS = 5;

export function getOtpAuthMode(): OtpAuthMode {
  const configured = (process.env.OTP_AUTH_MODE || '').trim().toLowerCase();
  if (configured === 'external_adapter' || configured === 'production') {
    return 'external_adapter';
  }
  if (configured === 'development') {
    return 'development';
  }
  return process.env.NODE_ENV === 'production' ? 'external_adapter' : 'development';
}

const developmentOtpAdapter: OtpDeliveryAdapter = {
  mode: 'development',
  async deliver({ mobile, otp, purpose, otpSessionId }) {
    console.info(`[RUPYO DEV OTP] mobile=${mobile} purpose=${purpose} session=${otpSessionId} otp=${otp}`);
    return {
      ok: true,
      exposeDevOtp: true,
      message: 'Development verification code generated on server (valid for 5 minutes).',
    };
  },
};

// Future external SMS/communication gateway integration point
const externalOtpAdapter: OtpDeliveryAdapter = {
  mode: 'external_adapter',
  async deliver() {
    return {
      ok: false,
      exposeDevOtp: false,
      message: 'External SMS delivery adapter is not configured in this environment.',
    };
  },
};

function resolveOtpAdapter(): OtpDeliveryAdapter {
  return getOtpAuthMode() === 'development' ? developmentOtpAdapter : externalOtpAdapter;
}

export async function requestOtpSession(
  db: Database.Database,
  mobile: string,
  purpose: OtpPurpose
): Promise<OtpDispatchResult> {
  const authMode = getOtpAuthMode();

  if (!/^[6-9]\d{9}$/.test(mobile)) {
    return {
      success: false,
      authMode,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      message: 'Enter a valid 10-digit Indian mobile number starting with 6–9.',
    };
  }

  const now = Date.now();
  const latest = db
    .prepare(
      `SELECT created_at FROM otp_sessions WHERE mobile = ? AND purpose = ? ORDER BY created_at DESC LIMIT 1`
    )
    .get(mobile, purpose) as { created_at: number } | undefined;

  if (latest && now - latest.created_at < RESEND_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((RESEND_COOLDOWN_MS - (now - latest.created_at)) / 1000);
    return {
      success: false,
      authMode,
      expiresInSeconds: 0,
      resendAfterSeconds: waitSeconds,
      message: `Please wait ${waitSeconds}s before requesting another OTP.`,
    };
  }

  // Invalidate any previously generated active OTPs for this mobile & purpose
  db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE mobile = ? AND purpose = ? AND consumed = 0`).run(
    mobile,
    purpose
  );

  const otpSessionId = `otp_${crypto.randomUUID()}`;
  const otp = generateSecureOtp();
  const otpHash = hashOtp(otp, otpSessionId);
  const expiresAt = now + OTP_TTL_MS;

  db.prepare(
    `INSERT INTO otp_sessions (id, mobile, purpose, otp_hash, expires_at, attempts, max_attempts, consumed, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?)`
  ).run(otpSessionId, mobile, purpose, otpHash, expiresAt, MAX_OTP_ATTEMPTS, now);

  const adapter = resolveOtpAdapter();
  const delivery = await adapter.deliver({ mobile, otp, purpose, otpSessionId });

  if (!delivery.ok) {
    db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(otpSessionId);
    return {
      success: false,
      authMode,
      expiresInSeconds: 0,
      resendAfterSeconds: 0,
      message: delivery.message,
    };
  }

  return {
    success: true,
    otpSessionId,
    authMode,
    expiresInSeconds: 300,
    resendAfterSeconds: 60,
    message: delivery.message,
    // Strictly only included in development mode; never sent in production/external_adapter mode
    ...(delivery.exposeDevOtp ? { devOtp: otp } : {}),
  };
}

export function verifyOtpSession(
  db: Database.Database,
  params: { otpSessionId: string; mobile: string; purpose: OtpPurpose; otp: string }
): OtpVerificationResult {
  const { otpSessionId, mobile, purpose, otp } = params;
  if (!/^\d{6}$/.test(otp)) {
    return { verified: false, message: 'Enter all 6 numeric digits.' };
  }

  const row = db
    .prepare(
      `SELECT id, otp_hash, expires_at, attempts, max_attempts, consumed
       FROM otp_sessions
       WHERE id = ? AND mobile = ? AND purpose = ?`
    )
    .get(otpSessionId, mobile, purpose) as
    | {
        id: string;
        otp_hash: string;
        expires_at: number;
        attempts: number;
        max_attempts: number;
        consumed: number;
      }
    | undefined;

  if (!row) {
    return { verified: false, message: 'No active OTP session found. Request a fresh OTP.' };
  }

  if (row.consumed) {
    return { verified: false, message: 'This OTP has already been used or invalidated. Request a new code.' };
  }

  if (Date.now() > row.expires_at) {
    db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(row.id);
    return { verified: false, message: 'OTP expired after 5 minutes. Request a new code.' };
  }

  if (row.attempts >= row.max_attempts) {
    db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(row.id);
    return { verified: false, message: 'Maximum 5 verification attempts exceeded. Request a new OTP.' };
  }

  const candidateHash = hashOtp(otp, row.id);
  const matches = crypto.timingSafeEqual(Buffer.from(candidateHash, 'hex'), Buffer.from(row.otp_hash, 'hex'));

  if (!matches) {
    const nextAttempts = row.attempts + 1;
    const locked = nextAttempts >= row.max_attempts ? 1 : 0;
    db.prepare(`UPDATE otp_sessions SET attempts = ?, consumed = ? WHERE id = ?`).run(nextAttempts, locked, row.id);
    const remaining = Math.max(0, row.max_attempts - nextAttempts);
    return {
      verified: false,
      remainingAttempts: remaining,
      message:
        remaining === 0
          ? 'Incorrect OTP. Maximum 5 attempts reached — please request a new OTP.'
          : `Incorrect OTP. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
    };
  }

  // Mark consumed immediately to prevent OTP reuse
  db.prepare(`UPDATE otp_sessions SET consumed = 1 WHERE id = ?`).run(row.id);
  return { verified: true, message: 'OTP verified successfully.' };
}
