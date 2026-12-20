import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import express, { type NextFunction, type Request, type Response } from 'express';
import {
  decryptSensitive,
  encryptSensitive,
  formatReadableCardNumber,
  generateSessionToken,
  hashMpin,
  hashSessionToken,
  maskPanDisplay,
  verifyMpinHash,
} from './crypto.ts';
import {
  DEMO_WAITLIST_SCORE,
  deriveDemoEligibleScore,
  deriveInternalMemberId,
} from '../shared/demoScore.ts';
import { ensureServerlessDbReady, flushServerlessDbSnapshot, getDb, seedUserAccount } from './db.ts';
import {
  addDaysIso,
  calculateDueStatus,
  computeDuesReadiness,
  evaluateExactCashback,
  formatReadableDate,
  getTodayIsoDate,
} from './finance.ts';
import {
  formatPaiseINR,
  paiseToRupeesNumber,
  storedRupeesToPaise,
  validateUpiAmountInput,
} from '../shared/paymentValidation.ts';
import {
  invalidateEmailOtpsForUser,
  isDemoModeEnabled,
  requestEmailOtpSession,
  requestOtpSession,
  verifyEmailOtpSession,
  verifyOtpSession,
  type OtpPurpose,
} from './otpService.ts';
import {
  generateSimulatedPaymentOutcome,
  resolvePendingSimulationOutcome,
} from './paymentSimulation.ts';
import { isRedisConfigured, isServerlessRuntime } from './redisClient.ts';
import { generateRyoAiResponse } from './ryoAiService.ts';
import { buildClientState } from './stateSerializer.ts';

interface AuthedRequest extends Request {
  userId?: string;
  sessionId?: string;
  db?: Database.Database;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

// Best-effort per-instance rate limiter for auth & sensitive routes
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.path}`;
    const now = Date.now();
    const entry = rateBuckets.get(key);
    if (!entry || now > entry.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (entry.count >= maxRequests) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment before trying again.' });
      return;
    }
    entry.count += 1;
    next();
  };
}

function createAuthSession(db: Database.Database, userId: string, req: Request): string {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const sessionId = `sess-${crypto.randomUUID().slice(0, 8)}`;
  const ua = req.get('user-agent') || 'RUPYO Web Client';
  const deviceLabel = ua.includes('Mobile') ? 'Mobile Browser · RUPYO Web' : 'Desktop Browser · RUPYO Web';
  db.prepare(
    `INSERT INTO auth_sessions (id, user_id, token_hash, device, location, last_active, expires_at, revoked)
     VALUES (?, ?, ?, ?, 'Bengaluru, IN', 'Active now', ?, 0)`
  ).run(sessionId, userId, tokenHash, deviceLabel, Date.now() + SESSION_TTL_MS);
  return token;
}

function requireAuth() {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const db = req.db || getDb();
    const authHeader = req.get('authorization') || '';
    if (!authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) {
      res.status(401).json({ error: 'Missing bearer token' });
      return;
    }
    const tokenHash = hashSessionToken(rawToken);
    const session = db
      .prepare(`SELECT id, user_id, expires_at, revoked FROM auth_sessions WHERE token_hash = ?`)
      .get(tokenHash) as { id: string; user_id: string; expires_at: number; revoked: number } | undefined;

    if (!session || session.revoked || Date.now() > session.expires_at) {
      res.status(401).json({ error: 'Session expired or revoked. Please sign in again.' });
      return;
    }

    db.prepare(`UPDATE auth_sessions SET last_active = 'Active now' WHERE id = ?`).run(session.id);
    req.userId = session.user_id;
    req.sessionId = session.id;
    next();
  };
}

export function createApiApp() {
  const app = express();
  const IS_SERVERLESS = isServerlessRuntime();

  // Handle pre-parsed bodies in Vercel @vercel/node serverless functions without hanging body-parser
  app.use((req, _res, next) => {
    const anyReq = req as unknown as { body?: unknown; _body?: boolean };
    if (typeof anyReq.body === 'string' && (req.get('content-type') || '').includes('application/json')) {
      try {
        anyReq.body = JSON.parse(anyReq.body);
      } catch {
        // leave for express.json error handling if needed
      }
    }
    if (anyReq.body !== undefined && typeof anyReq.body === 'object') {
      anyReq._body = true;
    }
    next();
  });
  app.use(express.json({ limit: '4mb' }));

  // Hydrate SQLite from Redis snapshot when running in serverless mode, and flush mutations back before responding
  app.use('/api', async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const skipDbHydration =
      req.path === '/health' || (req.path === '/auth/otp/send' && isRedisConfigured());

    if (!skipDbHydration) {
      try {
        req.db = IS_SERVERLESS && isRedisConfigured() ? await ensureServerlessDbReady() : getDb();
      } catch (err) {
        console.error('[RUPYO API] Database initialization failed:', err);
        res.status(500).json({ error: 'Database initialization failed on server.' });
        return;
      }

      if (IS_SERVERLESS && isRedisConfigured() && req.method !== 'GET' && req.method !== 'HEAD') {
        const origJson = res.json.bind(res);
        res.json = ((body?: unknown) => {
          void flushServerlessDbSnapshot().finally(() => {
            origJson(body);
          });
          return res;
        }) as typeof res.json;
      }
    }
    next();
  });

  const authMiddleware = requireAuth();

  // Healthcheck
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'rupyo-server',
      today: getTodayIsoDate(),
      serverless: IS_SERVERLESS,
      redisConfigured: isRedisConfigured(),
      demoMode: isDemoModeEnabled(),
    });
  });

  // ============================================================================
  // AUTH & OTP ROUTES
  // ============================================================================
  app.post('/api/auth/otp/send', rateLimit(25, 60_000), async (req: AuthedRequest, res) => {
    const mobile = String(req.body?.mobile || '').replace(/\D/g, '');
    const purpose = (req.body?.purpose || 'login') as OtpPurpose;
    if (!['login', 'signup', 'card_control'].includes(purpose)) {
      res.status(400).json({ error: 'Invalid OTP purpose' });
      return;
    }
    const db = isRedisConfigured() ? null : req.db || getDb();
    const result = await requestOtpSession(mobile, purpose, db);
    const status = result.statusCode || (result.success ? 200 : 400);
    if (!result.success) {
      res.status(status).json(result);
      return;
    }
    res.status(200).json(result);
  });

  app.post('/api/auth/otp/verify', rateLimit(30, 60_000), async (req: AuthedRequest, res) => {
    const otpSessionId = String(req.body?.otpSessionId || '');
    const mobile = String(req.body?.mobile || '').replace(/\D/g, '');
    const purpose = (req.body?.purpose || 'login') as OtpPurpose;
    const otp = String(req.body?.otp || '').trim();

    if (!['login', 'signup', 'card_control'].includes(purpose)) {
      res.status(400).json({ verified: false, message: 'Invalid OTP purpose.' });
      return;
    }

    const db = req.db || (isRedisConfigured() ? null : getDb());
    const result = await verifyOtpSession({ otpSessionId, mobile, purpose, otp }, db);
    if (!result.verified) {
      res.status(result.statusCode || 400).json(result);
      return;
    }

    let existingUser: { id: string; full_name: string } | undefined;
    try {
      const activeDb = req.db || getDb();
      existingUser = activeDb.prepare(`SELECT id, full_name FROM users WHERE mobile = ?`).get(mobile) as
        | { id: string; full_name: string }
        | undefined;
    } catch {
      existingUser = undefined;
    }

    res.json({
      ...result,
      accountExists: Boolean(existingUser),
      memberFirstName: existingUser ? existingUser.full_name.split(' ')[0] : null,
    });
  });

  app.post('/api/auth/login-mpin', rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const mobile = String(req.body?.mobile || '').replace(/\D/g, '');
    const mpin = String(req.body?.mpin || '');

    const user = db.prepare(`SELECT id, mpin_hash FROM users WHERE mobile = ?`).get(mobile) as
      | { id: string; mpin_hash: string }
      | undefined;

    if (!user || !verifyMpinHash(mpin, user.mpin_hash)) {
      res.status(401).json({ error: 'Incorrect MPIN or unregistered mobile number.' });
      return;
    }

    const token = createAuthSession(db, user.id, req);
    const state = buildClientState(db, user.id);
    res.json({ token, state });
  });

  app.post('/api/auth/signup-complete', rateLimit(15, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const mobile = String(req.body?.mobile || '').replace(/\D/g, '');
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim();
    const pan = String(req.body?.pan || '').trim().toUpperCase();
    const mpin = String(req.body?.mpin || '');
    const confirmMpin = req.body?.confirmMpin !== undefined ? String(req.body.confirmMpin) : '';
    const biometricEnabled = Boolean(req.body?.biometricEnabled);
    const forceLowScore = Boolean(req.body?.forceLowScore);

    if (!/^[6-9]\d{9}$/.test(mobile)) {
      res.status(400).json({ error: 'Valid 10-digit Indian mobile required.' });
      return;
    }
    if (fullName.length < 3 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Valid full name and email required.' });
      return;
    }
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
      res.status(400).json({ error: 'Valid 10-character PAN required.' });
      return;
    }
    if (!/^\d{4}$/.test(mpin)) {
      res.status(400).json({ error: '4-digit numeric MPIN required.' });
      return;
    }
    if (!/^\d{4}$/.test(confirmMpin) || mpin !== confirmMpin) {
      res.status(400).json({ error: 'MPINs do not match. Please try again.' });
      return;
    }

    const existing = db.prepare(`SELECT id, email FROM users WHERE mobile = ?`).get(mobile) as
      | { id: string; email: string }
      | undefined;
    const isLow = forceLowScore || pan === 'WAITL0712X';
    const userId = existing ? existing.id : deriveInternalMemberId(mobile);
    const cibilScore = isLow ? DEMO_WAITLIST_SCORE : deriveDemoEligibleScore(userId);

    if (existing) {
      const emailChanged = existing.email.trim().toLowerCase() !== email.trim().toLowerCase();
      db.prepare(
        `UPDATE users SET full_name = ?, email = ?, pan_encrypted = ?, pan_masked = ?,
         cibil_score = ?, kyc_verified = ?, mpin_hash = ?, biometric_enabled = ?,
         email_verified = CASE WHEN ? THEN 0 ELSE email_verified END,
         email_verification_pending = CASE WHEN ? THEN 0 ELSE email_verification_pending END
         WHERE id = ?`
      ).run(
        fullName,
        email,
        encryptSensitive(pan),
        maskPanDisplay(pan),
        cibilScore,
        cibilScore >= 750 ? 1 : 0,
        hashMpin(mpin),
        biometricEnabled ? 1 : 0,
        emailChanged ? 1 : 0,
        emailChanged ? 1 : 0,
        userId
      );
    } else {
      seedUserAccount(db, {
        userId,
        mobile,
        fullName,
        email,
        pan,
        mpin,
        cibilScore,
      });
      db.prepare(`UPDATE users SET biometric_enabled = ? WHERE id = ?`).run(biometricEnabled ? 1 : 0, userId);
    }

    const token = createAuthSession(db, userId, req);
    const state = buildClientState(db, userId);
    res.json({ token, state });
  });

  // Dedicated instant sign-in helper for the pre-seeded member account (9820451930)
  app.post('/api/auth/quick-access', rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const mobile = String(req.body?.mobile || '9820451930').replace(/\D/g, '');
    const user = db.prepare(`SELECT id FROM users WHERE mobile = ?`).get(mobile) as { id: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'Default member account not found' });
      return;
    }
    const token = createAuthSession(db, user.id, req);
    const state = buildClientState(db, user.id);
    res.json({ token, state });
  });

  app.post('/api/auth/verify-mpin', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const mpin = String(req.body?.mpin || '');
    const user = db.prepare(`SELECT mpin_hash FROM users WHERE id = ?`).get(req.userId) as
      | { mpin_hash: string }
      | undefined;
    const valid = Boolean(user && verifyMpinHash(mpin, user.mpin_hash));
    if (!valid) {
      res.status(401).json({ verified: false, error: 'Incorrect 4-digit MPIN.' });
      return;
    }
    res.json({ verified: true });
  });

  // WebAuthn registration & biometric assertion verification endpoints
  app.post('/api/auth/webauthn/register', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const credentialId = String(req.body?.credentialId || '').trim();
    if (!credentialId || credentialId.length > 512) {
      res.status(400).json({ error: 'Invalid WebAuthn credential identifier' });
      return;
    }
    db.prepare(`UPDATE users SET webauthn_cred_id = ?, biometric_enabled = 1 WHERE id = ?`).run(
      credentialId,
      req.userId
    );
    res.json({ state: buildClientState(db, req.userId!) });
  });

  app.post('/api/auth/webauthn/login', rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const mobile = String(req.body?.mobile || '').replace(/\D/g, '');
    const credentialId = String(req.body?.credentialId || '').trim();
    const user = db
      .prepare(`SELECT id, webauthn_cred_id, biometric_enabled FROM users WHERE mobile = ?`)
      .get(mobile) as { id: string; webauthn_cred_id: string | null; biometric_enabled: number } | undefined;

    if (!user || !user.biometric_enabled || !user.webauthn_cred_id || user.webauthn_cred_id !== credentialId) {
      res.status(401).json({ error: 'Device biometric credential could not be matched. Please use MPIN.' });
      return;
    }
    const token = createAuthSession(db, user.id, req);
    res.json({ token, state: buildClientState(db, user.id) });
  });

  app.post('/api/auth/logout', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    db.prepare(`UPDATE auth_sessions SET revoked = 1 WHERE id = ?`).run(req.sessionId);
    res.json({ ok: true });
  });

  app.post('/api/auth/sessions/:sessionId/revoke', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    db.prepare(`UPDATE auth_sessions SET revoked = 1 WHERE id = ? AND user_id = ?`).run(
      req.params.sessionId,
      req.userId
    );
    res.json({ state: buildClientState(db, req.userId!) });
  });

  // ============================================================================
  // STATE, PROFILE, PREFERENCES & AVATAR UPLOAD
  // ============================================================================
  app.get('/api/state', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const state = buildClientState(db, req.userId!);
    if (!state) {
      res.status(404).json({ error: 'Account not found' });
      return;
    }
    res.json({ state });
  });

  app.patch('/api/preferences', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const { themeMode, language, consentPreferences, mpin, biometricEnabled } = req.body || {};
    if (themeMode === 'dark' || themeMode === 'light') {
      db.prepare(`UPDATE users SET theme_mode = ? WHERE id = ?`).run(themeMode, req.userId);
    }
    if (language === 'en' || language === 'hi') {
      db.prepare(`UPDATE users SET preferred_language = ? WHERE id = ?`).run(language, req.userId);
    }
    if (consentPreferences && typeof consentPreferences === 'object') {
      db.prepare(`UPDATE users SET consent_json = ? WHERE id = ?`).run(JSON.stringify(consentPreferences), req.userId);
    }
    if (typeof biometricEnabled === 'boolean') {
      db.prepare(`UPDATE users SET biometric_enabled = ? WHERE id = ?`).run(biometricEnabled ? 1 : 0, req.userId);
    }
    if (typeof mpin === 'string' && /^\d{4}$/.test(mpin)) {
      db.prepare(`UPDATE users SET mpin_hash = ? WHERE id = ?`).run(hashMpin(mpin), req.userId);
    }
    res.json({ state: buildClientState(db, req.userId!) });
  });

  app.post('/api/profile/avatar', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const dataUrl = String(req.body?.avatarData || '').trim();
    if (!dataUrl) {
      db.prepare(`UPDATE users SET avatar_data = NULL WHERE id = ?`).run(req.userId);
      res.json({ state: buildClientState(db, req.userId!) });
      return;
    }
    const allowedPrefix = /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/;
    if (!allowedPrefix.test(dataUrl) || dataUrl.length > 2_800_000) {
      res.status(400).json({ error: 'Upload a PNG, JPEG, or WebP image under 2 MB.' });
      return;
    }
    db.prepare(`UPDATE users SET avatar_data = ? WHERE id = ?`).run(dataUrl, req.userId);
    res.json({ state: buildClientState(db, req.userId!) });
  });

  app.delete('/api/profile/avatar', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    db.prepare(`UPDATE users SET avatar_data = NULL WHERE id = ?`).run(req.userId);
    res.json({ state: buildClientState(db, req.userId!) });
  });

  // ============================================================================
  // CREDIT CARDS: REVEAL SYNTHETIC NUMBER/CVV & OTP-GATED SENSITIVE CONTROLS
  // ============================================================================
  app.post('/api/cards/:cardId/reveal', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const card = db
      .prepare(
        `SELECT id, full_number_encrypted, cvv_encrypted, expiry_month, expiry_year, holder_name, network
         FROM credit_cards WHERE id = ? AND user_id = ?`
      )
      .get(req.params.cardId, req.userId) as
      | {
          id: string;
          full_number_encrypted: string;
          cvv_encrypted: string;
          expiry_month: string;
          expiry_year: string;
          holder_name: string;
          network: string;
        }
      | undefined;

    if (!card) {
      res.status(404).json({ error: 'Card not found' });
      return;
    }

    const fullNumber = decryptSensitive(card.full_number_encrypted);
    const cvv = decryptSensitive(card.cvv_encrypted);
    res.json({
      cardId: card.id,
      formattedNumber: formatReadableCardNumber(fullNumber),
      cvv,
      expiry: `${card.expiry_month}/${card.expiry_year}`,
      holderName: card.holder_name,
      network: card.network,
      syntheticNotice: 'Synthetic card credentials generated for safe testing — not valid on live card networks.',
    });
  });

  app.post('/api/cards/:cardId/toggle-setting', authMiddleware, async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const setting = String(req.body?.setting || '');
    const otpSessionId = String(req.body?.otpSessionId || '');
    const otp = String(req.body?.otp || '');

    if (!['autopayEnabled', 'cardFrozen', 'internationalEnabled'].includes(setting)) {
      res.status(400).json({ error: 'Unknown card setting' });
      return;
    }

    const user = db.prepare(`SELECT mobile FROM users WHERE id = ?`).get(req.userId) as { mobile: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }

    // Enforce OTP verification before toggling sensitive card controls
    const otpCheck = await verifyOtpSession(
      {
        otpSessionId,
        mobile: user.mobile,
        purpose: 'card_control',
        otp,
      },
      isRedisConfigured() ? null : db
    );
    if (!otpCheck.verified) {
      res.status(403).json({ error: otpCheck.message, remainingAttempts: otpCheck.remainingAttempts });
      return;
    }

    const col =
      setting === 'autopayEnabled'
        ? 'autopay_enabled'
        : setting === 'cardFrozen'
        ? 'card_frozen'
        : 'international_enabled';

    const card = db.prepare(`SELECT id FROM credit_cards WHERE id = ? AND user_id = ?`).get(
      req.params.cardId,
      req.userId
    );
    if (!card) {
      res.status(404).json({ error: 'Card not found' });
      return;
    }

    db.prepare(`UPDATE credit_cards SET ${col} = CASE WHEN ${col} = 1 THEN 0 ELSE 1 END WHERE id = ? AND user_id = ?`).run(
      req.params.cardId,
      req.userId
    );

    res.json({ state: buildClientState(db, req.userId!) });
  });

  // ============================================================================
  // BANK ACCOUNTS
  // ============================================================================
  app.post('/api/banks/:bankId/primary', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    db.transaction(() => {
      db.prepare(`UPDATE bank_accounts SET is_primary = 0 WHERE user_id = ?`).run(req.userId);
      db.prepare(`UPDATE bank_accounts SET is_primary = 1 WHERE id = ? AND user_id = ?`).run(
        req.params.bankId,
        req.userId
      );
    })();
    res.json({ state: buildClientState(db, req.userId!) });
  });

  app.post('/api/banks/:bankId/upi-lite', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    db.prepare(
      `UPDATE bank_accounts
       SET upi_lite_enabled = CASE WHEN upi_lite_enabled = 1 THEN 0 ELSE 1 END,
           upi_lite_balance = CASE WHEN upi_lite_enabled = 0 AND upi_lite_balance = 0 THEN 1000 ELSE upi_lite_balance END
       WHERE id = ? AND user_id = ?`
    ).run(req.params.bankId, req.userId);
    res.json({ state: buildClientState(db, req.userId!) });
  });

  app.post('/api/banks/:bankId/vpa', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const newVpa = String(req.body?.vpa || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,40}@[a-z0-9.-]{3,20}$/.test(newVpa)) {
      res.status(400).json({ error: 'Enter a valid UPI VPA handle (e.g., name@rupyo).' });
      return;
    }
    db.prepare(`UPDATE bank_accounts SET vpa = ? WHERE id = ? AND user_id = ?`).run(
      newVpa,
      req.params.bankId,
      req.userId
    );
    res.json({ state: buildClientState(db, req.userId!) });
  });

  app.post('/api/banks/link', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const bankName = String(req.body?.bankName || '').trim();
    const lastFour = String(req.body?.lastFour || '').replace(/\D/g, '').slice(0, 4);
    const vpa = String(req.body?.vpa || '').trim().toLowerCase();
    const nickname = String(req.body?.nickname || 'Linked Savings').trim();
    if (!bankName || lastFour.length !== 4 || !vpa.includes('@')) {
      res.status(400).json({ error: 'Bank name, 4-digit suffix, and valid VPA are required.' });
      return;
    }
    const ifscPrefix = bankName.toUpperCase().slice(0, 4).padEnd(4, 'X');
    const id = `${req.userId}-bank-${crypto.randomUUID().slice(0, 6)}`;
    db.prepare(
      `INSERT INTO bank_accounts (
        id, user_id, bank_name, nickname, masked_account, ifsc, vpa,
        ledger_balance, pending_debits, applicable_holds, is_primary,
        upi_lite_enabled, upi_lite_balance, account_type
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 78450, 0, 0, 0, 0, 0, 'Savings')`
    ).run(id, req.userId, bankName, nickname, `•••• ${lastFour}`, `${ifscPrefix}0000412`, vpa);
    res.json({ state: buildClientState(db, req.userId!) });
  });

  // ============================================================================
  // CASHBACK PREVIEW & WALLET REDEMPTION
  // ============================================================================
  app.post('/api/cashback/evaluate', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const kind = req.body?.kind === 'bill' ? 'bill' : 'upi';
    const amount = Number(req.body?.amount || 0);
    const category = req.body?.category ? String(req.body.category) : undefined;
    const merchantId = req.body?.merchantId ? String(req.body.merchantId) : undefined;
    const vpa = req.body?.vpa ? String(req.body.vpa) : undefined;
    const evaluation = evaluateExactCashback(db, req.userId!, { kind, category, merchantId, vpa, amount });
    res.json(evaluation);
  });

  app.post('/api/cashback/redeem', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const result = db.transaction(() => {
      const user = db.prepare(`SELECT cashback_balance FROM users WHERE id = ?`).get(userId) as {
        cashback_balance: number;
      };
      if (!user || user.cashback_balance <= 0) {
        return { ok: false, error: 'No cashback balance available to withdraw.' };
      }
      const primaryBank = db
        .prepare(
          `SELECT id, bank_name, masked_account FROM bank_accounts
           WHERE user_id = ? AND account_type = 'Savings' ORDER BY is_primary DESC LIMIT 1`
        )
        .get(userId) as { id: string; bank_name: string; masked_account: string } | undefined;
      if (!primaryBank) {
        return { ok: false, error: 'No savings bank account found.' };
      }
      const redeemAmt = user.cashback_balance;
      const now = Date.now();
      const ref = `CBW${Math.floor(100000000 + Math.random() * 900000000)}`;
      db.prepare(`UPDATE users SET cashback_balance = 0 WHERE id = ?`).run(userId);
      db.prepare(`UPDATE bank_accounts SET ledger_balance = ledger_balance + ? WHERE id = ?`).run(
        redeemAmt,
        primaryBank.id
      );
      db.prepare(
        `INSERT INTO transactions (
          id, user_id, title, subtitle, kind, category, amount, direction, status,
          timestamp, created_at, reference_id, payment_source, source_bank_id
        ) VALUES (?, ?, 'Cashback Wallet Withdrawal', ?, 'Cashback', 'Cashback', ?, 'credit', 'Success', 'Just now', ?, ?, ?, ?)`
      ).run(
        `txn-${crypto.randomUUID().slice(0, 8)}`,
        userId,
        `Credited to ${primaryBank.bank_name} ${primaryBank.masked_account}`,
        redeemAmt,
        now,
        ref,
        `${primaryBank.bank_name} ${primaryBank.masked_account}`,
        primaryBank.id
      );
      return { ok: true, redeemedAmount: redeemAmt, referenceId: ref };
    })();

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ...result, state: buildClientState(db, userId) });
  });

  // ============================================================================
  // ATOMIC UPI & BBPS PAYMENTS + PENDING RECONCILIATION
  // ============================================================================
  app.post('/api/payments/upi', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const idempotencyKey = String(req.get('idempotency-key') || req.body?.idempotencyKey || '').trim();
    const recipientName = String(req.body?.recipientName || '').trim();
    const recipientVpa = String(req.body?.recipientVpa || '').trim().toLowerCase();
    const merchantId = req.body?.merchantId ? String(req.body.merchantId) : undefined;
    const sourceBankId = String(req.body?.sourceBankId || '');
    const rawAmount = req.body?.amount;
    const amountCheck = validateUpiAmountInput(rawAmount);
    if (!recipientName || !recipientVpa.includes('@')) {
      res.status(400).json({ error: 'Valid recipient VPA required.' });
      return;
    }
    if (!amountCheck.valid || amountCheck.amountPaise === undefined || amountCheck.normalizedAmount === undefined) {
      res.status(400).json({ error: amountCheck.error || 'Please enter a valid payment amount.' });
      return;
    }
    const amountPaise = amountCheck.amountPaise;
    const amount = amountCheck.normalizedAmount;
    const formattedAmount = amountCheck.formatted || formatPaiseINR(amountPaise);
    // Outcomes are strictly generated by the centralized server simulation engine (never client-selected)
    const simulated = generateSimulatedPaymentOutcome();

    if (idempotencyKey) {
      const existing = db
        .prepare(`SELECT response_json FROM idempotency_keys WHERE key = ? AND user_id = ?`)
        .get(idempotencyKey, userId) as { response_json: string } | undefined;
      if (existing) {
        res.json({ ...JSON.parse(existing.response_json), state: buildClientState(db, userId) });
        return;
      }
    }

    const txResult = db.transaction(() => {
      const bank = db
        .prepare(`SELECT * FROM bank_accounts WHERE id = ? AND user_id = ?`)
        .get(sourceBankId, userId) as
        | {
            id: string;
            bank_name: string;
            masked_account: string;
            ledger_balance: number;
            pending_debits: number;
            applicable_holds: number;
          }
        | undefined;

      if (!bank) {
        return { httpStatus: 404, payload: { error: 'Selected payment account not found.' } };
      }

      const ledgerPaise = storedRupeesToPaise(bank.ledger_balance);
      const pendingPaise = storedRupeesToPaise(bank.pending_debits);
      const holdsPaise = storedRupeesToPaise(bank.applicable_holds);
      const availablePaise = Math.max(0, ledgerPaise - pendingPaise - holdsPaise);
      const now = Date.now();
      const refId = `RUP${Math.floor(100000000 + Math.random() * 900000000)}`;
      const tsLabel = `Today, ${new Date(now).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      })}`;
      const txnId = `txn-${crypto.randomUUID().slice(0, 8)}`;
      const sourceLabel = `${bank.bank_name} ${bank.masked_account}`;

      if (amountPaise > availablePaise) {
        const reason = `Insufficient available balance (${formatPaiseINR(availablePaise)} available for ${formattedAmount}).`;
        db.prepare(
          `INSERT INTO transactions (
            id, user_id, title, subtitle, kind, category, amount, direction, status,
            timestamp, created_at, reference_id, payment_source, source_bank_id, failure_reason, idempotency_key
          ) VALUES (?, ?, ?, ?, 'UPI', 'UPI Transfer', ?, 'debit', 'Failed', ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          txnId,
          userId,
          recipientName,
          `UPI Transfer · ${recipientVpa}`,
          amount,
          tsLabel,
          now,
          refId,
          sourceLabel,
          bank.id,
          reason,
          idempotencyKey || null
        );
        const payload = {
          transactionId: txnId,
          status: 'Failed',
          amount,
          referenceId: refId,
          timestamp: tsLabel,
          cashbackEarned: 0,
          coinsEarned: 0,
          message: reason,
        };
        if (idempotencyKey) {
          db.prepare(`INSERT INTO idempotency_keys (key, user_id, response_json, created_at) VALUES (?, ?, ?, ?)`).run(
            idempotencyKey,
            userId,
            JSON.stringify(payload),
            now
          );
        }
        return { httpStatus: 400, payload };
      }

      if (simulated.outcome === 'Failed') {
        const reason = simulated.reason;
        db.prepare(
          `INSERT INTO transactions (
            id, user_id, title, subtitle, kind, category, amount, direction, status,
            timestamp, created_at, reference_id, payment_source, source_bank_id, failure_reason, settle_after, idempotency_key
          ) VALUES (?, ?, ?, ?, 'UPI', 'UPI Transfer', ?, 'debit', 'Failed', ?, ?, ?, ?, ?, ?, NULL, ?)`
        ).run(
          txnId,
          userId,
          recipientName,
          `UPI Transfer · ${recipientVpa}`,
          amount,
          tsLabel,
          now,
          refId,
          sourceLabel,
          bank.id,
          reason,
          idempotencyKey || null
        );
        const payload = {
          transactionId: txnId,
          status: 'Failed',
          amount,
          referenceId: refId,
          timestamp: tsLabel,
          cashbackEarned: 0,
          coinsEarned: 0,
          statusReason: reason,
          message: reason,
        };
        if (idempotencyKey) {
          db.prepare(`INSERT INTO idempotency_keys (key, user_id, response_json, created_at) VALUES (?, ?, ?, ?)`).run(
            idempotencyKey,
            userId,
            JSON.stringify(payload),
            now
          );
        }
        return { httpStatus: 200, payload };
      }

      if (simulated.outcome === 'Pending') {
        const reason = simulated.reason;
        const nextPendingRupees = paiseToRupeesNumber(pendingPaise + amountPaise);
        db.prepare(`UPDATE bank_accounts SET pending_debits = ? WHERE id = ?`).run(nextPendingRupees, bank.id);
        db.prepare(
          `INSERT INTO transactions (
            id, user_id, title, subtitle, kind, category, amount, direction, status,
            timestamp, created_at, reference_id, payment_source, source_bank_id, failure_reason, settle_after, idempotency_key
          ) VALUES (?, ?, ?, ?, 'UPI', 'UPI Transfer', ?, 'debit', 'Pending', ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          txnId,
          userId,
          recipientName,
          `UPI Transfer · ${recipientVpa}`,
          amount,
          tsLabel,
          now,
          refId,
          sourceLabel,
          bank.id,
          reason,
          simulated.settleAfter,
          idempotencyKey || null
        );
        const payload = {
          transactionId: txnId,
          status: 'Pending',
          amount,
          referenceId: refId,
          timestamp: tsLabel,
          cashbackEarned: 0,
          coinsEarned: 0,
          statusReason: reason,
          settleAfter: simulated.settleAfter,
          message: reason,
        };
        if (idempotencyKey) {
          db.prepare(`INSERT INTO idempotency_keys (key, user_id, response_json, created_at) VALUES (?, ?, ?, ?)`).run(
            idempotencyKey,
            userId,
            JSON.stringify(payload),
            now
          );
        }
        return { httpStatus: 200, payload };
      }

      const cbEval = evaluateExactCashback(db, userId, {
        kind: 'upi',
        merchantId,
        vpa: recipientVpa,
        amount,
      });
      const cashbackAmt = cbEval.eligible ? cbEval.amount : 0;

      const nextLedgerRupees = paiseToRupeesNumber(ledgerPaise - amountPaise);
      db.prepare(`UPDATE bank_accounts SET ledger_balance = ? WHERE id = ?`).run(nextLedgerRupees, bank.id);
      db.prepare(
        `INSERT INTO transactions (
          id, user_id, title, subtitle, kind, category, amount, direction, status,
          timestamp, created_at, reference_id, payment_source, source_bank_id, cashback_earned, failure_reason, settle_after, idempotency_key
        ) VALUES (?, ?, ?, ?, 'UPI', 'UPI Transfer', ?, 'debit', 'Success', ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      ).run(
        txnId,
        userId,
        recipientName,
        `UPI Transfer · ${recipientVpa}`,
        amount,
        tsLabel,
        now,
        refId,
        sourceLabel,
        bank.id,
        cashbackAmt,
        simulated.reason,
        idempotencyKey || null
      );

      if (cashbackAmt > 0 && cbEval.campaignId) {
        const todayIso = getTodayIsoDate();
        db.prepare(`UPDATE users SET cashback_balance = cashback_balance + ? WHERE id = ?`).run(cashbackAmt, userId);
        db.prepare(
          `INSERT INTO cashback_ledger (
            id, user_id, campaign_id, transaction_id, merchant_id, amount, month_key, status, expires_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CREDITED', ?, ?)`
        ).run(
          `cbl-${crypto.randomUUID().slice(0, 8)}`,
          userId,
          cbEval.campaignId,
          txnId,
          cbEval.merchantId || cbEval.campaignId,
          cashbackAmt,
          todayIso.slice(0, 7),
          addDaysIso(todayIso, 60),
          now
        );
      }

      const payload = {
        transactionId: txnId,
        status: 'Success',
        amount,
        referenceId: refId,
        timestamp: tsLabel,
        cashbackEarned: cashbackAmt,
        coinsEarned: 0,
        statusReason: simulated.reason,
        message:
          cashbackAmt > 0
            ? `${simulated.reason} ₹${cashbackAmt} cashback credited.`
            : simulated.reason,
      };
      if (idempotencyKey) {
        db.prepare(`INSERT INTO idempotency_keys (key, user_id, response_json, created_at) VALUES (?, ?, ?, ?)`).run(
          idempotencyKey,
          userId,
          JSON.stringify(payload),
          now
        );
      }
      return { httpStatus: 200, payload };
    })();

    if (txResult.httpStatus !== 200) {
      res.status(txResult.httpStatus).json({ ...txResult.payload, state: buildClientState(db, userId) });
      return;
    }
    res.json({ ...txResult.payload, state: buildClientState(db, userId) });
  });

  app.post('/api/payments/bill', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const idempotencyKey = String(req.get('idempotency-key') || req.body?.idempotencyKey || '').trim();
    const category = String(req.body?.category || '');
    const billerName = String(req.body?.billerName || '').trim();
    const consumerNumber = String(req.body?.consumerNumber || '').trim();
    const cardId = req.body?.cardId ? String(req.body.cardId) : null;
    const billId = req.body?.billId ? String(req.body.billId) : null;
    const sourceBankId = String(req.body?.sourceBankId || '');
    const paymentMethod = String(req.body?.paymentMethod || 'UPI');
    const amount = Math.round(Number(req.body?.amount || 0));
    // Outcomes are strictly generated by the centralized server simulation engine (never client-selected)
    const simulated = generateSimulatedPaymentOutcome();

    if (!category || !billerName || !Number.isFinite(amount) || amount <= 0) {
      res.status(400).json({ error: 'Valid biller details and positive payment amount required.' });
      return;
    }

    if (idempotencyKey) {
      const existing = db
        .prepare(`SELECT response_json FROM idempotency_keys WHERE key = ? AND user_id = ?`)
        .get(idempotencyKey, userId) as { response_json: string } | undefined;
      if (existing) {
        res.json({ ...JSON.parse(existing.response_json), state: buildClientState(db, userId) });
        return;
      }
    }

    const txResult = db.transaction(() => {
      const bank = sourceBankId
        ? (db.prepare(`SELECT * FROM bank_accounts WHERE id = ? AND user_id = ?`).get(sourceBankId, userId) as
            | {
                id: string;
                bank_name: string;
                masked_account: string;
                ledger_balance: number;
                pending_debits: number;
                applicable_holds: number;
              }
            | undefined)
        : (db
            .prepare(
              `SELECT * FROM bank_accounts WHERE user_id = ? AND account_type = 'Savings' ORDER BY is_primary DESC LIMIT 1`
            )
            .get(userId) as
            | {
                id: string;
                bank_name: string;
                masked_account: string;
                ledger_balance: number;
                pending_debits: number;
                applicable_holds: number;
              }
            | undefined);

      if (!bank) {
        return { httpStatus: 404, payload: { error: 'Source bank account not found.' } };
      }

      const available = Math.max(0, bank.ledger_balance - bank.pending_debits - bank.applicable_holds);
      const now = Date.now();
      const refId = `BBPS${Math.floor(100000000 + Math.random() * 900000000)}`;
      const tsLabel = `Today, ${new Date(now).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      })}`;
      const txnId = `txn-${crypto.randomUUID().slice(0, 8)}`;
      const sourceLabel = `${paymentMethod} · ${bank.bank_name} ${bank.masked_account}`;
      const kind = category === 'Credit Card' ? 'Card Bill' : category === 'Loans' ? 'Loan EMI' : 'Utility Bill';

      if (amount > available) {
        const reason = `Insufficient available balance (₹${available.toLocaleString('en-IN')} available in ${bank.bank_name}).`;
        db.prepare(
          `INSERT INTO transactions (
            id, user_id, title, subtitle, kind, category, amount, direction, status,
            timestamp, created_at, reference_id, payment_source, source_bank_id, bill_id, card_id, failure_reason, idempotency_key
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'debit', 'Failed', ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          txnId,
          userId,
          billerName,
          `BBPS ${category} · ${consumerNumber}`,
          kind,
          category,
          amount,
          tsLabel,
          now,
          refId,
          sourceLabel,
          bank.id,
          billId,
          cardId,
          reason,
          idempotencyKey || null
        );
        return {
          httpStatus: 400,
          payload: {
            transactionId: txnId,
            status: 'Failed',
            amount,
            referenceId: refId,
            timestamp: tsLabel,
            cashbackEarned: 0,
            coinsEarned: 0,
            message: reason,
          },
        };
      }

      if (simulated.outcome === 'Failed') {
        const reason = simulated.reason;
        db.prepare(
          `INSERT INTO transactions (
            id, user_id, title, subtitle, kind, category, amount, direction, status,
            timestamp, created_at, reference_id, payment_source, source_bank_id, bill_id, card_id, failure_reason, settle_after, idempotency_key
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'debit', 'Failed', ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
        ).run(
          txnId,
          userId,
          billerName,
          `BBPS ${category} · ${consumerNumber}`,
          kind,
          category,
          amount,
          tsLabel,
          now,
          refId,
          sourceLabel,
          bank.id,
          billId,
          cardId,
          reason,
          idempotencyKey || null
        );
        const payload = {
          transactionId: txnId,
          status: 'Failed',
          amount,
          referenceId: refId,
          timestamp: tsLabel,
          cashbackEarned: 0,
          coinsEarned: 0,
          statusReason: reason,
          message: reason,
        };
        if (idempotencyKey) {
          db.prepare(`INSERT INTO idempotency_keys (key, user_id, response_json, created_at) VALUES (?, ?, ?, ?)`).run(
            idempotencyKey,
            userId,
            JSON.stringify(payload),
            now
          );
        }
        return { httpStatus: 200, payload };
      }

      if (simulated.outcome === 'Pending') {
        const reason = simulated.reason;
        db.prepare(`UPDATE bank_accounts SET pending_debits = pending_debits + ? WHERE id = ?`).run(amount, bank.id);
        db.prepare(
          `INSERT INTO transactions (
            id, user_id, title, subtitle, kind, category, amount, direction, status,
            timestamp, created_at, reference_id, payment_source, source_bank_id, bill_id, card_id, failure_reason, settle_after, idempotency_key
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'debit', 'Pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          txnId,
          userId,
          billerName,
          `BBPS ${category} · ${consumerNumber}`,
          kind,
          category,
          amount,
          tsLabel,
          now,
          refId,
          sourceLabel,
          bank.id,
          billId,
          cardId,
          reason,
          simulated.settleAfter,
          idempotencyKey || null
        );
        const payload = {
          transactionId: txnId,
          status: 'Pending',
          amount,
          referenceId: refId,
          timestamp: tsLabel,
          cashbackEarned: 0,
          coinsEarned: 0,
          statusReason: reason,
          settleAfter: simulated.settleAfter,
          message: reason,
        };
        if (idempotencyKey) {
          db.prepare(`INSERT INTO idempotency_keys (key, user_id, response_json, created_at) VALUES (?, ?, ?, ?)`).run(
            idempotencyKey,
            userId,
            JSON.stringify(payload),
            now
          );
        }
        return { httpStatus: 200, payload };
      }

      const cbEval = evaluateExactCashback(db, userId, { kind: 'bill', category, amount });
      const cashbackAmt = cbEval.eligible ? cbEval.amount : 0;
      const coinsEarned = amount;

      db.prepare(`UPDATE bank_accounts SET ledger_balance = ledger_balance - ? WHERE id = ?`).run(amount, bank.id);

      if (cardId) {
        const card = db
          .prepare(`SELECT current_due, min_due FROM credit_cards WHERE id = ? AND user_id = ?`)
          .get(cardId, userId) as { current_due: number; min_due: number } | undefined;
        if (card) {
          const nextDue = Math.max(0, card.current_due - amount);
          const nextMin = nextDue === 0 ? 0 : Math.min(card.min_due, nextDue);
          db.prepare(`UPDATE credit_cards SET current_due = ?, min_due = ? WHERE id = ? AND user_id = ?`).run(
            nextDue,
            nextMin,
            cardId,
            userId
          );
        }
      }

      if (billId) {
        const billRow = db
          .prepare(`SELECT bill_amount FROM utility_bills WHERE id = ? AND user_id = ?`)
          .get(billId, userId) as { bill_amount: number } | undefined;
        if (billRow) {
          const rem = Math.max(0, billRow.bill_amount - amount);
          db.prepare(`UPDATE utility_bills SET bill_amount = ?, status = ?, paid_at = ? WHERE id = ? AND user_id = ?`).run(
            rem === 0 ? billRow.bill_amount : rem,
            rem === 0 ? 'PAID' : 'UNPAID',
            rem === 0 ? now : null,
            billId,
            userId
          );
        }
      }

      db.prepare(
        `INSERT INTO transactions (
          id, user_id, title, subtitle, kind, category, amount, direction, status,
          timestamp, created_at, reference_id, payment_source, source_bank_id, bill_id, card_id,
          coins_earned, cashback_earned, failure_reason, settle_after, idempotency_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'debit', 'Success', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`
      ).run(
        txnId,
        userId,
        billerName,
        `BBPS ${category} · ${consumerNumber}`,
        kind,
        category,
        amount,
        tsLabel,
        now,
        refId,
        sourceLabel,
        bank.id,
        billId,
        cardId,
        coinsEarned,
        cashbackAmt,
        simulated.reason,
        idempotencyKey || null
      );

      db.prepare(`UPDATE users SET rewards_balance = rewards_balance + ?, cashback_balance = cashback_balance + ? WHERE id = ?`).run(
        coinsEarned,
        cashbackAmt,
        userId
      );

      if (cashbackAmt > 0 && cbEval.campaignId) {
        const todayIso = getTodayIsoDate();
        db.prepare(
          `INSERT INTO cashback_ledger (
            id, user_id, campaign_id, transaction_id, merchant_id, amount, month_key, status, expires_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CREDITED', ?, ?)`
        ).run(
          `cbl-${crypto.randomUUID().slice(0, 8)}`,
          userId,
          cbEval.campaignId,
          txnId,
          cbEval.merchantId || cbEval.campaignId,
          cashbackAmt,
          todayIso.slice(0, 7),
          addDaysIso(todayIso, 60),
          now
        );
      }

      const payload = {
        transactionId: txnId,
        status: 'Success',
        amount,
        referenceId: refId,
        timestamp: tsLabel,
        cashbackEarned: cashbackAmt,
        coinsEarned,
        statusReason: simulated.reason,
        message:
          cashbackAmt > 0
            ? `${simulated.reason} +₹${cashbackAmt} cashback & ${coinsEarned.toLocaleString('en-IN')} Coins credited.`
            : `${simulated.reason} +${coinsEarned.toLocaleString('en-IN')} Coins credited.`,
      };
      if (idempotencyKey) {
        db.prepare(`INSERT INTO idempotency_keys (key, user_id, response_json, created_at) VALUES (?, ?, ?, ?)`).run(
          idempotencyKey,
          userId,
          JSON.stringify(payload),
          now
        );
      }
      return { httpStatus: 200, payload };
    })();

    if (txResult.httpStatus !== 200) {
      res.status(txResult.httpStatus).json({ ...txResult.payload, state: buildClientState(db, userId) });
      return;
    }
    res.json({ ...txResult.payload, state: buildClientState(db, userId) });
  });

  // Shared atomic finalizer for Pending transactions
  function finalizePendingTransaction(
    db: Database.Database,
    userId: string,
    txnId: string,
    outcome: 'Success' | 'Failed',
    reason: string
  ) {
    return db.transaction(() => {
      const txn = db
        .prepare(`SELECT * FROM transactions WHERE id = ? AND user_id = ?`)
        .get(txnId, userId) as
        | {
            id: string;
            amount: number;
            status: string;
            kind: string;
            category: string;
            subtitle: string;
            source_bank_id: string | null;
            bill_id: string | null;
            card_id: string | null;
            failure_reason: string | null;
          }
        | undefined;

      if (!txn) return { ok: false, error: 'Transaction not found.' };
      if (txn.status !== 'Pending') {
        return {
          ok: true,
          status: txn.status as 'Success' | 'Failed',
          reason: txn.failure_reason || '',
          alreadyFinalized: true,
        };
      }

      if (txn.source_bank_id) {
        const srcBank = db
          .prepare(`SELECT ledger_balance, pending_debits FROM bank_accounts WHERE id = ?`)
          .get(txn.source_bank_id) as { ledger_balance: number; pending_debits: number } | undefined;
        if (srcBank) {
          const txnPaise = storedRupeesToPaise(txn.amount);
          const nextPending = paiseToRupeesNumber(Math.max(0, storedRupeesToPaise(srcBank.pending_debits) - txnPaise));
          db.prepare(`UPDATE bank_accounts SET pending_debits = ? WHERE id = ?`).run(nextPending, txn.source_bank_id);
        }
      }

      if (outcome === 'Failed') {
        db.prepare(`UPDATE transactions SET status = 'Failed', failure_reason = ?, settle_after = NULL WHERE id = ?`).run(
          reason,
          txn.id
        );
        return { ok: true, status: 'Failed' as const, reason, cashbackEarned: 0, coinsEarned: 0 };
      }

      if (txn.source_bank_id) {
        const srcBank = db
          .prepare(`SELECT ledger_balance FROM bank_accounts WHERE id = ?`)
          .get(txn.source_bank_id) as { ledger_balance: number } | undefined;
        if (srcBank) {
          const txnPaise = storedRupeesToPaise(txn.amount);
          const nextLedger = paiseToRupeesNumber(Math.max(0, storedRupeesToPaise(srcBank.ledger_balance) - txnPaise));
          db.prepare(`UPDATE bank_accounts SET ledger_balance = ? WHERE id = ?`).run(nextLedger, txn.source_bank_id);
        }
      }
      if (txn.bill_id) {
        db.prepare(`UPDATE utility_bills SET status = 'PAID', paid_at = ? WHERE id = ? AND user_id = ?`).run(
          Date.now(),
          txn.bill_id,
          userId
        );
      }
      if (txn.card_id) {
        const card = db
          .prepare(`SELECT current_due, min_due FROM credit_cards WHERE id = ? AND user_id = ?`)
          .get(txn.card_id, userId) as { current_due: number; min_due: number } | undefined;
        if (card) {
          const nextDue = Math.max(0, card.current_due - txn.amount);
          db.prepare(`UPDATE credit_cards SET current_due = ?, min_due = ? WHERE id = ?`).run(
            nextDue,
            nextDue === 0 ? 0 : Math.min(card.min_due, nextDue),
            txn.card_id
          );
        }
      }

      const vpaMatch = txn.subtitle.split('·')[1]?.trim().toLowerCase();
      const cbEval =
        txn.kind === 'UPI'
          ? evaluateExactCashback(db, userId, { kind: 'upi', vpa: vpaMatch, amount: txn.amount })
          : evaluateExactCashback(db, userId, { kind: 'bill', category: txn.category, amount: txn.amount });
      const cashbackAmt = cbEval.eligible ? cbEval.amount : 0;
      const coinsAmt = txn.kind === 'UPI' ? 0 : txn.amount;

      db.prepare(
        `UPDATE transactions SET status = 'Success', coins_earned = ?, cashback_earned = ?, failure_reason = ?, settle_after = NULL WHERE id = ?`
      ).run(coinsAmt, cashbackAmt, reason, txn.id);
      db.prepare(`UPDATE users SET rewards_balance = rewards_balance + ?, cashback_balance = cashback_balance + ? WHERE id = ?`).run(
        coinsAmt,
        cashbackAmt,
        userId
      );
      if (cashbackAmt > 0 && cbEval.campaignId) {
        const todayIso = getTodayIsoDate();
        db.prepare(
          `INSERT OR IGNORE INTO cashback_ledger (
            id, user_id, campaign_id, transaction_id, merchant_id, amount, month_key, status, expires_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CREDITED', ?, ?)`
        ).run(
          `cbl-${crypto.randomUUID().slice(0, 8)}`,
          userId,
          cbEval.campaignId,
          txn.id,
          cbEval.merchantId || cbEval.campaignId,
          cashbackAmt,
          todayIso.slice(0, 7),
          addDaysIso(todayIso, 60),
          Date.now()
        );
      }

      return { ok: true, status: 'Success' as const, reason, cashbackEarned: cashbackAmt, coinsEarned: coinsAmt };
    })();
  }

  // Automatic backend status check for Pending transactions (transitions once settle_after has elapsed)
  app.post('/api/payments/:txnId/check-status', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const txn = db
      .prepare(`SELECT id, status, failure_reason, settle_after, cashback_earned, coins_earned FROM transactions WHERE id = ? AND user_id = ?`)
      .get(req.params.txnId, userId) as
      | {
          id: string;
          status: 'Success' | 'Pending' | 'Failed';
          failure_reason: string | null;
          settle_after: number | null;
          cashback_earned: number;
          coins_earned: number;
        }
      | undefined;

    if (!txn) {
      res.status(404).json({ error: 'Transaction not found.' });
      return;
    }

    if (txn.status !== 'Pending') {
      res.json({
        ok: true,
        status: txn.status,
        reason: txn.failure_reason || (txn.status === 'Success' ? 'Payment confirmation received.' : ''),
        cashbackEarned: txn.cashback_earned || 0,
        coinsEarned: txn.coins_earned || 0,
        state: buildClientState(db, userId),
      });
      return;
    }

    const now = Date.now();
    // Keep Pending until the scheduled settle_after delay elapses so outcomes don't flip prematurely
    if (txn.settle_after && now < txn.settle_after) {
      const waitSeconds = Math.ceil((txn.settle_after - now) / 1000);
      res.json({
        ok: true,
        status: 'Pending',
        reason: txn.failure_reason || 'Transaction awaiting confirmation.',
        retryAfterSeconds: waitSeconds,
        state: buildClientState(db, userId),
      });
      return;
    }

    const resolved = resolvePendingSimulationOutcome();
    const finalized = finalizePendingTransaction(db, userId, txn.id, resolved.outcome, resolved.reason);
    if (!finalized.ok) {
      res.status(400).json({ error: finalized.error });
      return;
    }
    res.json({ ...finalized, state: buildClientState(db, userId) });
  });

  // Legacy manual reconciliation endpoint retained for backward compatibility with existing integrations
  app.post('/api/payments/:txnId/reconcile', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const outcome = req.body?.outcome === 'Failed' ? 'Failed' : 'Success';
    const reason =
      outcome === 'Success'
        ? 'Payment confirmation received after bank reconciliation.'
        : 'Reconciliation timed out at beneficiary bank — reserved hold released to available balance.';
    const result = finalizePendingTransaction(db, userId, req.params.txnId, outcome, reason);
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ...result, state: buildClientState(db, userId) });
  });

  // Fetch / lookup BBPS bill details dynamically
  app.post('/api/bills/fetch', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const category = String(req.body?.category || '');
    const billerName = String(req.body?.billerName || '').trim();
    const consumerNumber = String(req.body?.consumerNumber || '').trim();

    const matched = db
      .prepare(
        `SELECT * FROM utility_bills WHERE user_id = ? AND category = ? AND (biller_name = ? OR consumer_number = ?) LIMIT 1`
      )
      .get(userId, category, billerName, consumerNumber) as
      | {
          id: string;
          biller_name: string;
          customer_name: string;
          consumer_number: string;
          bill_amount: number;
          due_date: string;
          bill_period: string;
          status: string;
        }
      | undefined;

    if (matched) {
      const due = calculateDueStatus(matched.due_date, matched.status === 'PAID');
      res.json({
        billId: matched.id,
        billerName: matched.biller_name,
        customerName: matched.customer_name,
        consumerNumber: matched.consumer_number,
        dueAmount: matched.status === 'PAID' ? 0 : matched.bill_amount,
        dueDate: formatReadableDate(matched.due_date),
        dueLabel: due.label,
        dueLabelHi: due.labelHi,
        billPeriod: matched.bill_period,
        status: matched.status,
      });
      return;
    }

    const user = db.prepare(`SELECT full_name FROM users WHERE id = ?`).get(userId) as { full_name: string };
    const seedVal = (consumerNumber || billerName)
      .split('')
      .reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
    const baseByCat: Record<string, number> = {
      Electricity: 1840 + (seedVal % 950),
      Water: 520 + (seedVal % 390),
      Gas: 910 + (seedVal % 620),
      Broadband: 999 + (seedVal % 350),
      'Mobile Recharge': 649 + (seedVal % 350),
      DTH: 380 + (seedVal % 260),
      Loans: 3125 + (seedVal % 4800),
      Insurance: 11400 + (seedVal % 4500),
      FASTag: 850 + (seedVal % 400),
      Rent: 28500 + (seedVal % 9500),
      'Credit Card': 14280 + (seedVal % 8000),
    };
    const dueIso = addDaysIso(getTodayIsoDate(), 4);
    const due = calculateDueStatus(dueIso, false);

    res.json({
      billId: null,
      billerName,
      customerName: user?.full_name || 'Account Holder',
      consumerNumber: consumerNumber || `IN-${(seedVal % 9000) + 1000}`,
      dueAmount: baseByCat[category] ?? 1247,
      dueDate: formatReadableDate(dueIso),
      dueLabel: due.label,
      dueLabelHi: due.labelHi,
      billPeriod: 'Current Billing Cycle',
      status: 'UNPAID',
    });
  });

  // ============================================================================
  // RYO AI, SHIELD ALERTS, CREDIT BUILDER, REWARDS & NOTIFICATIONS
  // ============================================================================
  app.post('/api/ryo-ai/chat', authMiddleware, async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const query = String(req.body?.query || '').trim();
    const lang = req.body?.language === 'hi' ? 'hi' : 'en';
    if (!query || query.length > 800) {
      res.status(400).json({ error: 'Enter a concise question up to 800 characters.' });
      return;
    }
    const reply = await generateRyoAiResponse(db, req.userId!, query, lang);
    res.json(reply);
  });

  app.post('/api/alerts/:alertId/resolve', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    db.prepare(`UPDATE protect_alerts SET resolved = 1 WHERE id = ? AND user_id = ?`).run(
      req.params.alertId,
      req.userId
    );
    res.json({ state: buildClientState(db, req.userId!) });
  });

  // ============================================================================
  // EMAIL UPDATE & ISOLATED POST-REGISTRATION EMAIL OTP VERIFICATION
  // ============================================================================
  app.put('/api/profile/email', authMiddleware, async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const nextEmail = String(req.body?.email || '').trim().toLowerCase();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) {
      res.status(400).json({ error: 'Enter a valid email address.' });
      return;
    }

    const current = db.prepare(`SELECT email FROM users WHERE id = ?`).get(userId) as { email: string } | undefined;
    if (!current) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    if (current.email.trim().toLowerCase() !== nextEmail) {
      await invalidateEmailOtpsForUser(userId, current.email, db);
      await invalidateEmailOtpsForUser(userId, nextEmail, db);
      db.prepare(
        `UPDATE users SET email = ?, email_verified = 0, email_verification_pending = 0 WHERE id = ?`
      ).run(nextEmail, userId);
      await flushServerlessDbSnapshot();
    }

    res.json({
      ok: true,
      message:
        current.email.trim().toLowerCase() !== nextEmail
          ? 'Email updated. Verification status reset to Unverified.'
          : 'Email address is unchanged.',
      state: buildClientState(db, userId),
    });
  });

  app.post('/api/auth/email-otp/send', authMiddleware, rateLimit(15, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const user = db.prepare(`SELECT email, email_verified FROM users WHERE id = ?`).get(userId) as
      | { email: string; email_verified: number }
      | undefined;

    if (!user) {
      res.status(404).json({ success: false, error: 'User not found.' });
      return;
    }

    const result = await requestEmailOtpSession(userId, user.email, db);
    if (!result.success) {
      res.status(result.statusCode || 400).json({
        success: false,
        authMode: result.authMode,
        providerConfigured: result.providerConfigured,
        maskedEmail: result.maskedEmail,
        expiresInSeconds: result.expiresInSeconds,
        resendAfterSeconds: result.resendAfterSeconds,
        error: result.message,
        message: result.message,
      });
      return;
    }

    db.prepare(`UPDATE users SET email_verification_pending = 1 WHERE id = ? AND email_verified = 0`).run(userId);
    await flushServerlessDbSnapshot();

    res.status(200).json({
      success: true,
      otpSessionId: result.otpSessionId,
      authMode: result.authMode,
      providerConfigured: result.providerConfigured,
      maskedEmail: result.maskedEmail,
      expiresInSeconds: result.expiresInSeconds,
      resendAfterSeconds: result.resendAfterSeconds,
      message: result.message,
      ...(result.devOtp && isDemoModeEnabled() ? { devOtp: result.devOtp } : {}),
      state: buildClientState(db, userId),
    });
  });

  app.post('/api/auth/email-otp/verify', authMiddleware, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const otpSessionId = String(req.body?.otpSessionId || '').trim();
    const otp = String(req.body?.otp || '').replace(/\D/g, '');

    const user = db.prepare(`SELECT email FROM users WHERE id = ?`).get(userId) as { email: string } | undefined;
    if (!user) {
      res.status(404).json({ verified: false, error: 'User not found.' });
      return;
    }

    const result = await verifyEmailOtpSession({ otpSessionId, userId, email: user.email, otp }, db);
    if (!result.verified) {
      res.status(result.statusCode || 400).json({
        verified: false,
        error: result.message,
        message: result.message,
        remainingAttempts: result.remainingAttempts,
      });
      return;
    }

    db.prepare(`UPDATE users SET email_verified = 1, email_verification_pending = 0 WHERE id = ?`).run(userId);
    await flushServerlessDbSnapshot();

    res.json({
      verified: true,
      message: result.message,
      state: buildClientState(db, userId),
    });
  });

  app.post('/api/credit-builder/toggle-goal', authMiddleware, (_req: AuthedRequest, res) => {
    res.status(403).json({
      error: 'Credit Builder checklist items are calculated automatically from account data and cannot be toggled manually.',
    });
  });

  app.post('/api/rewards/spin', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const segments = [
      { label: '500 Coins', coins: 500 },
      { label: '1,500 Coins', coins: 1500 },
      { label: '250 Coins', coins: 250 },
      { label: '2,500 Coins', coins: 2500 },
      { label: '750 Coins', coins: 750 },
      { label: '5,000 Jackpot', coins: 5000 },
    ];
    const result = db.transaction(() => {
      const user = db.prepare(`SELECT spin_remaining FROM users WHERE id = ?`).get(userId) as {
        spin_remaining: number;
      };
      if (!user || user.spin_remaining <= 0) {
        return { ok: false, error: 'No spins remaining.' };
      }
      const chosenIdx = crypto.randomInt(0, segments.length);
      const prize = segments[chosenIdx];
      const now = Date.now();
      db.prepare(
        `UPDATE users SET spin_remaining = spin_remaining - 1, rewards_balance = rewards_balance + ?, last_reward_label = ? WHERE id = ?`
      ).run(prize.coins, prize.label, userId);
      db.prepare(
        `INSERT INTO transactions (
          id, user_id, title, subtitle, kind, category, amount, direction, status,
          timestamp, created_at, reference_id, payment_source, coins_earned
        ) VALUES (?, ?, 'Spin & Win Bonus', ?, 'Reward', 'Rewards', ?, 'credit', 'Success', 'Just now', ?, ?, 'RUPYO Rewards', ?)`
      ).run(
        `txn-${crypto.randomUUID().slice(0, 8)}`,
        userId,
        `Reward Wheel · ${prize.label}`,
        prize.coins,
        now,
        `SPIN-${now.toString().slice(-6)}`,
        prize.coins
      );
      return { ok: true, chosenIdx, prize };
    })();

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ...result, state: buildClientState(db, userId) });
  });

  app.post('/api/rewards/scratch', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const result = db.transaction(() => {
      const user = db.prepare(`SELECT scratch_available FROM users WHERE id = ?`).get(userId) as {
        scratch_available: number;
      };
      if (!user || !user.scratch_available) {
        return { ok: false, error: 'Scratch card already claimed.' };
      }
      const coins = 1000;
      const now = Date.now();
      db.prepare(
        `UPDATE users SET scratch_available = 0, rewards_balance = rewards_balance + ?, last_reward_label = '1,000 Bonus Coins' WHERE id = ?`
      ).run(coins, userId);
      db.prepare(
        `INSERT INTO transactions (
          id, user_id, title, subtitle, kind, category, amount, direction, status,
          timestamp, created_at, reference_id, payment_source, coins_earned
        ) VALUES (?, ?, 'Mystery Scratch Card', 'Claimed · 1,000 Bonus Coins', 'Reward', 'Rewards', ?, 'credit', 'Success', 'Just now', ?, ?, 'RUPYO Rewards', ?)`
      ).run(`txn-${crypto.randomUUID().slice(0, 8)}`, userId, coins, now, `SCR-${now.toString().slice(-6)}`, coins);
      return { ok: true, coins };
    })();

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ...result, state: buildClientState(db, userId) });
  });

  app.post('/api/rewards/vouchers/:voucherId/redeem', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const result = db.transaction(() => {
      const voucher = db
        .prepare(`SELECT * FROM vouchers WHERE id = ? AND user_id = ?`)
        .get(req.params.voucherId, userId) as
        | { id: string; brand: string; category: string; coin_cost: number; promo_code: string; redeemed: number }
        | undefined;
      if (!voucher) return { ok: false, error: 'Voucher not found.' };
      if (voucher.redeemed) return { ok: false, error: 'Voucher already unlocked.' };
      const user = db.prepare(`SELECT rewards_balance FROM users WHERE id = ?`).get(userId) as {
        rewards_balance: number;
      };
      if (user.rewards_balance < voucher.coin_cost) {
        return { ok: false, error: 'Insufficient RUPYO Coins for this voucher.' };
      }
      const now = Date.now();
      db.prepare(`UPDATE users SET rewards_balance = rewards_balance - ? WHERE id = ?`).run(voucher.coin_cost, userId);
      db.prepare(`UPDATE vouchers SET redeemed = 1 WHERE id = ?`).run(voucher.id);
      db.prepare(
        `INSERT INTO transactions (
          id, user_id, title, subtitle, kind, category, amount, direction, status,
          timestamp, created_at, reference_id, payment_source
        ) VALUES (?, ?, ?, ?, 'Reward', ?, ?, 'debit', 'Success', 'Just now', ?, ?, 'RUPYO Coins')`
      ).run(
        `txn-${crypto.randomUUID().slice(0, 8)}`,
        userId,
        `${voucher.brand} Voucher`,
        `Redeemed ${voucher.coin_cost.toLocaleString('en-IN')} Coins`,
        voucher.category,
        voucher.coin_cost,
        now,
        voucher.promo_code
      );
      return { ok: true };
    })();

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ state: buildClientState(db, userId) });
  });

  app.post('/api/notifications/read-all', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    db.prepare(`UPDATE notifications SET read = 1 WHERE user_id = ?`).run(req.userId);
    res.json({ state: buildClientState(db, req.userId!) });
  });

  app.post('/api/notifications/:notifId/read', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    db.prepare(`UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?`).run(req.params.notifId, req.userId);
    res.json({ state: buildClientState(db, req.userId!) });
  });

  app.post('/api/account/reset', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const user = db
      .prepare(`SELECT mobile, full_name, email, pan_encrypted, cibil_score FROM users WHERE id = ?`)
      .get(userId) as
      | { mobile: string; full_name: string; email: string; pan_encrypted: string; cibil_score: number }
      | undefined;

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    let pan = 'ABCPK4821M';
    try {
      pan = decryptSensitive(user.pan_encrypted);
    } catch {
      pan = 'ABCPK4821M';
    }
    db.prepare(`DELETE FROM users WHERE id = ?`).run(userId);
    seedUserAccount(db, {
      userId,
      mobile: user.mobile,
      fullName: user.full_name,
      email: user.email,
      pan,
      mpin: '2580',
      cibilScore:
        user.cibil_score >= 300 && user.cibil_score <= 900
          ? user.cibil_score
          : deriveDemoEligibleScore(userId),
    });
    const newToken = createAuthSession(db, userId, req);
    res.json({ token: newToken, state: buildClientState(db, userId) });
  });

  app.get('/api/readiness', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    res.json(computeDuesReadiness(db, req.userId!));
  });

  return app;
}
