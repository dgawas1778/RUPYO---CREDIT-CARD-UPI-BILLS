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
import {
  acquireServerlessWriteLock,
  DEMO_VAULT_MOBILE,
  ensureDemoVaultFresh,
  ensureServerlessDbReady,
  flushServerlessDbSnapshot,
  getDb,
  PersistentStorageConfigError,
  releaseServerlessWriteLock,
  resetDemoVaultAccount,
  seedPersonalizedUserAccount,
  seedUserAccount,
} from './db.ts';
import {
  buildCreditReportHtml,
  consumeTemporaryDocumentExport,
  createTemporaryDocumentExport,
  maskEmailForDisplay,
  sendDocumentEmail,
  type ExportDocType,
} from './emailService.ts';
import { awardControlledCoins, recordCoinRedemption } from './rewardService.ts';
import {
  AUTOPAY_FREQUENCIES,
  BIOMETRIC_PAYMENT_LIMIT_PAISE,
  BIOMETRIC_PAYMENT_LIMIT_RUPEES,
  buildRepaymentSchedule,
  calculateAmortization,
  computeNextAutopayDate,
  CREDIT_BUILDER_HABITS,
  LOAN_OFFER_TEMPLATES,
  REWARD_PROBABILITY_TABLE,
  type AutopayFrequency,
} from '../shared/financeCatalog.ts';
import {
  deriveSeededEligibleScore,
  generateProfileSeed,
} from './personalization.ts';
import {
  deriveBankLabelFromVpa,
  fetchUserCreditScore,
  getBankBalanceDisclosure,
  getCreditBureauProvider,
  maskUpiHandle,
  resolveUpiRecipient,
  resolveUserCreditScore,
  verifyBankAccountOwnership,
} from './integrations.ts';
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
  validateBillAmountInput,
  validateConsumerIdentifier,
  validateUpiAmountInput,
} from '../shared/paymentValidation.ts';
import {
  consumeSignupTicket,
  invalidateEmailOtpsForUser,
  isDemoModeEnabled,
  issueSignupTicket,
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
import {
  isProductionOrServerlessRuntime,
  isRedisConfigured,
  isServerlessRuntime,
  redisCommand,
} from './redisClient.ts';
import { generateRyoAiResponse } from './ryoAiService.ts';
import { buildClientState } from './stateSerializer.ts';
import { validateDemoCardSubmission } from '../shared/cardCatalog.ts';
import { redactSensitiveText } from '../shared/sensitiveRedaction.ts';
import {
  generateSupportReply,
  SUPPORT_ESCALATION_PROMPT,
  SUPPORT_WELCOME_MESSAGE,
  type SupportMessageRecord,
} from './supportAiService.ts';

interface AuthedRequest extends Request {
  userId?: string;
  sessionId?: string;
  db?: Database.Database;
}

const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const MPIN_MAX_ATTEMPTS = 5;
const MPIN_LOCKOUT_MS = 15 * 60 * 1000; // 15 minutes
const MPIN_CHANGE_TICKET_TTL_MS = 10 * 60 * 1000; // 10 minutes

function isDemoVaultAccount(mobile: string): boolean {
  return isDemoModeEnabled() && mobile === DEMO_VAULT_MOBILE;
}

function verifyUserMpinWithLockout(
  db: Database.Database,
  userId: string,
  mpin: string,
  options: { allowDemoVaultPin?: boolean } = {}
): { ok: boolean; statusCode: number; error?: string; demoVaultAuthorized?: boolean } {
  if (!/^\d{4}$/.test(mpin)) {
    return { ok: false, statusCode: 400, error: 'Enter a 4-digit numeric MPIN.' };
  }
  const user = db
    .prepare(`SELECT id, mobile, mpin_hash, mpin_failed_attempts, mpin_locked_until FROM users WHERE id = ?`)
    .get(userId) as
    | {
        id: string;
        mobile: string;
        mpin_hash: string;
        mpin_failed_attempts: number;
        mpin_locked_until: number | null;
      }
    | undefined;

  if (!user) {
    return { ok: false, statusCode: 404, error: 'Account not found.' };
  }

  const now = Date.now();
  if (user.mpin_locked_until && user.mpin_locked_until > now) {
    const minsLeft = Math.max(1, Math.ceil((user.mpin_locked_until - now) / 60_000));
    return {
      ok: false,
      statusCode: 429,
      error: `MPIN locked after ${MPIN_MAX_ATTEMPTS} failed attempts. Try again in ${minsLeft} min or use Forgot MPIN.`,
    };
  }

  const demoVaultPinMatch = Boolean(options.allowDemoVaultPin && isDemoVaultAccount(user.mobile) && mpin === '0000');
  const hashMatch = verifyMpinHash(mpin, user.mpin_hash);

  if (demoVaultPinMatch || hashMatch) {
    if (user.mpin_failed_attempts > 0 || user.mpin_locked_until) {
      db.prepare(`UPDATE users SET mpin_failed_attempts = 0, mpin_locked_until = NULL WHERE id = ?`).run(user.id);
    }
    return { ok: true, statusCode: 200, demoVaultAuthorized: demoVaultPinMatch && !hashMatch };
  }

  const nextAttempts = (user.mpin_failed_attempts || 0) + 1;
  if (nextAttempts >= MPIN_MAX_ATTEMPTS) {
    db.prepare(`UPDATE users SET mpin_failed_attempts = ?, mpin_locked_until = ? WHERE id = ?`).run(
      nextAttempts,
      now + MPIN_LOCKOUT_MS,
      user.id
    );
    return {
      ok: false,
      statusCode: 429,
      error: `MPIN locked for 15 minutes after ${MPIN_MAX_ATTEMPTS} failed attempts. Use Forgot MPIN to reset.`,
    };
  }

  db.prepare(`UPDATE users SET mpin_failed_attempts = ? WHERE id = ?`).run(nextAttempts, user.id);
  const remaining = MPIN_MAX_ATTEMPTS - nextAttempts;
  return {
    ok: false,
    statusCode: 401,
    error: `Incorrect MPIN. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
  };
}

// Distributed Redis-backed fixed-window rate limiter for auth, OTP, MPIN & payment routes.
// Falls back cleanly to per-instance memory only when Redis is not configured (local dev) or transiently unreachable.
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT_LUA = `
  local current = redis.call('INCR', KEYS[1])
  if current == 1 then
    redis.call('PEXPIRE', KEYS[1], ARGV[1])
  end
  local ttl = redis.call('PTTL', KEYS[1])
  return { current, ttl }
`;

function checkMemoryRateLimit(key: string, maxRequests: number, windowMs: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxRequests) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  entry.count += 1;
  return { allowed: true, retryAfterSec: 0 };
}

function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const clientIp = (req.ip || req.socket?.remoteAddress || 'local').replace(/[^a-zA-Z0-9.:_-]/g, '').slice(0, 64) || 'local';
    const routeKey = (req.path || '/').slice(0, 120);
    const bucketKey = `${clientIp}:${routeKey}`;

    if (!isRedisConfigured()) {
      if (isProductionOrServerlessRuntime()) {
        res.status(503).json({
          error: 'Security rate-limiting service is not configured for this deployment. Please try again later.',
          code: 'RATE_LIMIT_UNAVAILABLE',
        });
        return;
      }
      const local = checkMemoryRateLimit(bucketKey, maxRequests, windowMs);
      if (!local.allowed) {
        res.setHeader('Retry-After', String(local.retryAfterSec));
        res.status(429).json({ error: 'Too many requests. Please wait a moment before trying again.' });
        return;
      }
      next();
      return;
    }

    const redisKey = `rupyo:rl:${bucketKey}`;
    redisCommand<[number, number]>(['EVAL', RATE_LIMIT_LUA, 1, redisKey, String(windowMs)])
      .then((result) => {
        const count = Number(result?.[0] ?? 0);
        const pttl = Number(result?.[1] ?? windowMs);
        if (count > maxRequests) {
          const retryAfterSec = Math.max(1, Math.ceil(Math.max(pttl, 1000) / 1000));
          res.setHeader('Retry-After', String(retryAfterSec));
          res.status(429).json({ error: 'Too many requests. Please wait a moment before trying again.' });
          return;
        }
        next();
      })
      .catch((err) => {
        if (isProductionOrServerlessRuntime()) {
          console.error('[RUPYO RL] Production Redis rate limiter unavailable — failing closed:', err instanceof Error ? err.message : err);
          if (!res.headersSent) {
            res.status(503).json({
              error: 'Security rate-limiting service is temporarily unavailable. Please try again shortly.',
              code: 'RATE_LIMIT_UNAVAILABLE',
            });
          }
          return;
        }
        console.warn('[RUPYO RL] Redis rate limiter unavailable in local dev mode, using per-instance fallback:', err instanceof Error ? err.message : err);
        const local = checkMemoryRateLimit(bucketKey, maxRequests, windowMs);
        if (!local.allowed) {
          res.setHeader('Retry-After', String(local.retryAfterSec));
          res.status(429).json({ error: 'Too many requests. Please wait a moment before trying again.' });
          return;
        }
        next();
      });
  };
}

function parseDeviceLabel(uaRaw: string): string {
  const ua = uaRaw || '';
  const browser = /Edg\//i.test(ua)
    ? 'Edge'
    : /Chrome\//i.test(ua) && !/Chromium\//i.test(ua)
    ? 'Chrome'
    : /Firefox\//i.test(ua)
    ? 'Firefox'
    : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
    ? 'Safari'
    : 'Browser';
  const os = /iPhone|iPad|iPod/i.test(ua)
    ? 'iOS'
    : /Android/i.test(ua)
    ? 'Android'
    : /Windows/i.test(ua)
    ? 'Windows'
    : /Macintosh|Mac OS X/i.test(ua)
    ? 'macOS'
    : /Linux/i.test(ua)
    ? 'Linux'
    : 'Web';
  const form = /Mobile|Android|iPhone|iPod/i.test(ua) ? 'Mobile' : /iPad|Tablet/i.test(ua) ? 'Tablet' : 'Desktop';
  return `${form} · ${browser} on ${os}`;
}

function createAuthSession(db: Database.Database, userId: string, req: Request): string {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const sessionId = `sess-${crypto.randomUUID().slice(0, 8)}`;
  const deviceLabel = parseDeviceLabel(req.get('user-agent') || '');
  const city = (req.get('x-vercel-ip-city') || req.get('cf-ipcity') || '').trim();
  const country = (req.get('x-vercel-ip-country') || req.get('cf-ipcountry') || '').trim();
  const location = city ? `${decodeURIComponent(city)}${country ? `, ${country}` : ''}` : 'Location unavailable';
  db.prepare(
    `INSERT INTO auth_sessions (id, user_id, token_hash, device, location, last_active, expires_at, revoked)
     VALUES (?, ?, ?, ?, ?, 'Active now', ?, 0)`
  ).run(sessionId, userId, tokenHash, deviceLabel, location, Date.now() + SESSION_TTL_MS);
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

    const activeUser = db
      .prepare(`SELECT id, mobile, deleted_at FROM users WHERE id = ?`)
      .get(session.user_id) as { id: string; mobile: string; deleted_at: number | null } | undefined;
    if (!activeUser || activeUser.deleted_at) {
      res.status(401).json({ error: 'Account is deactivated. Please sign in with an active account.' });
      return;
    }

    if (isDemoVaultAccount(activeUser.mobile)) {
      ensureDemoVaultFresh(db);
    }

    db.prepare(`UPDATE auth_sessions SET last_active = 'Active now' WHERE id = ?`).run(session.id);
    req.userId = session.user_id;
    req.sessionId = session.id;
    next();
  };
}

export function createApiApp() {
  const app = express();
  app.set('trust proxy', 1);
  const IS_SERVERLESS = isServerlessRuntime();
  // CORS configuration for RUPYO Web and Android
  const allowedOrigins = new Set([
    'https://rupyo-credit-card-upi-bills.vercel.app',
    'https://localhost',
  ]);

  app.use((req, res, next) => {
    const origin = req.headers.origin;

    if (origin && allowedOrigins.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader(
        'Access-Control-Allow-Methods',
        'GET, POST, PUT, PATCH, DELETE, OPTIONS'
      );
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, Idempotency-Key'
      );
    }

    if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }

    next();
  });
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
    if (anyReq.body !== undefined && anyReq.body !== null && typeof anyReq.body === 'object' && !Buffer.isBuffer(anyReq.body)) {
      anyReq._body = true;
    }
    next();
  });
  app.use(express.json({ limit: '4mb' }));

  // In-process async mutex queue to serialize mutating SQLite requests on a warm serverless instance
  let mutationChain: Promise<void> = Promise.resolve();
  const acquireLocalMutex = async (): Promise<() => void> => {
    let release!: () => void;
    const prev = mutationChain;
    mutationChain = new Promise<void>((resolve) => {
      release = resolve;
    });
    await prev;
    return release;
  };

  // Hydrate SQLite from Redis snapshot when running in serverless mode, serialize writes with Redis lock + CAS flush
  app.use('/api', async (req: AuthedRequest, res: Response, next: NextFunction) => {
    const skipDbHydration =
      req.path === '/health' || (req.path === '/auth/otp/send' && isRedisConfigured());
    const isMutation =
      !skipDbHydration && req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'OPTIONS';

    if (!skipDbHydration) {
      let releaseMutex: (() => void) | null = null;
      let lockToken: string | null = null;
      let cleanupDone = false;

      const releaseResources = async () => {
        if (cleanupDone) return;
        cleanupDone = true;
        try {
          if (lockToken) {
            const t = lockToken;
            lockToken = null;
            await releaseServerlessWriteLock(t);
          }
        } finally {
          if (releaseMutex) {
            const r = releaseMutex;
            releaseMutex = null;
            r();
          }
        }
      };

      if (IS_SERVERLESS && isRedisConfigured() && isMutation) {
        releaseMutex = await acquireLocalMutex();
        try {
          lockToken = await acquireServerlessWriteLock();
          if (!lockToken) {
            await releaseResources();
            res.setHeader('Retry-After', '1');
            res.status(503).json({
              error: 'Another update is currently being saved. Please retry in a moment.',
              code: 'CONCURRENT_WRITE_BUSY',
            });
            return;
          }
        } catch (err) {
          console.error('[RUPYO API] Failed to acquire distributed write lock:', err);
          await releaseResources();
          res.status(503).json({
            error: 'Durable storage lock service is temporarily unavailable. Please try again shortly.',
            code: 'PERSISTENCE_UNAVAILABLE',
          });
          return;
        }
      }

      try {
        req.db = IS_SERVERLESS ? await ensureServerlessDbReady() : getDb();
      } catch (err) {
        await releaseResources();
        if (err instanceof PersistentStorageConfigError) {
          console.error('[RUPYO API] Persistent storage unavailable:', err.message);
          res.status(503).json({ error: err.message, code: err.code });
          return;
        }
        console.error('[RUPYO API] Database initialization failed:', err);
        res.status(500).json({ error: 'Database initialization failed on server.' });
        return;
      }

      if (IS_SERVERLESS && isRedisConfigured() && isMutation) {
        let flushedOnce = false;
        const origJson = res.json.bind(res);
        res.once('finish', () => {
          void releaseResources();
        });
        res.once('close', () => {
          void releaseResources();
        });

        res.json = ((body?: unknown) => {
          if (res.headersSent) {
            void releaseResources();
            return res;
          }
          if (flushedOnce) {
            origJson(body);
            return res;
          }
          flushedOnce = true;

          flushServerlessDbSnapshot()
            .then(async (flushResult) => {
              await releaseResources();
              if (res.headersSent) return;
              if (!flushResult.ok && res.statusCode < 400) {
                res.setHeader('Retry-After', '1');
                res.status(503);
                origJson({
                  error: flushResult.message,
                  code: flushResult.reason === 'conflict' ? 'PERSISTENCE_CONFLICT' : 'PERSISTENCE_UNAVAILABLE',
                });
                return;
              }
              origJson(body);
            })
            .catch(async () => {
              await releaseResources();
              if (res.headersSent) return;
              if (res.statusCode < 400) {
                res.setHeader('Retry-After', '1');
                res.status(503);
                origJson({
                  error: 'Could not save this change to durable storage due to a temporary outage. Please refresh and retry.',
                  code: 'PERSISTENCE_UNAVAILABLE',
                });
                return;
              }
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
    const persistentStorageConfigured = !IS_SERVERLESS || isRedisConfigured();
    res.json({
      ok: true,
      service: 'rupyo-server',
      today: getTodayIsoDate(),
      serverless: IS_SERVERLESS,
      redisConfigured: isRedisConfigured(),
      persistentStorageConfigured,
      demoMode: isDemoModeEnabled(),
    });
  });

  // ============================================================================
  // AUTH & OTP ROUTES
  // ============================================================================
  const ALLOWED_OTP_PURPOSES: OtpPurpose[] = [
    'login',
    'signup',
    'card_control',
    'mpin_change',
    'mpin_reset',
    'card_remove',
  ];

  app.post('/api/auth/otp/send', rateLimit(25, 60_000), async (req: AuthedRequest, res) => {
    const mobile = String(req.body?.mobile || '').replace(/\D/g, '');
    const purpose = (req.body?.purpose || 'login') as OtpPurpose;
    if (!ALLOWED_OTP_PURPOSES.includes(purpose)) {
      res.status(400).json({ error: 'Invalid OTP purpose' });
      return;
    }

    if (purpose === 'signup' && /^[6-9]\d{9}$/.test(mobile)) {
      const checkDb = req.db || getDb();
      const activeExisting = checkDb
        .prepare(`SELECT id FROM users WHERE mobile = ? AND deleted_at IS NULL`)
        .get(mobile) as { id: string } | undefined;
      if (activeExisting) {
        const message = 'Account already exists. Please sign in.';
        res.status(409).json({
          success: false,
          statusCode: 409,
          code: 'ACCOUNT_EXISTS',
          authMode: isDemoModeEnabled() ? 'development' : 'external_adapter',
          expiresInSeconds: 0,
          resendAfterSeconds: 0,
          error: message,
          message,
        });
        return;
      }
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

    if (!ALLOWED_OTP_PURPOSES.includes(purpose)) {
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
      existingUser = activeDb
        .prepare(`SELECT id, full_name FROM users WHERE mobile = ? AND deleted_at IS NULL`)
        .get(mobile) as { id: string; full_name: string } | undefined;
    } catch {
      existingUser = undefined;
    }

    let signupTicket: string | undefined;
    let signupTicketExpiresInSeconds: number | undefined;
    if (purpose === 'signup') {
      try {
        const ticketDb = isRedisConfigured() ? null : req.db || getDb();
        const issued = await issueSignupTicket(mobile, ticketDb);
        signupTicket = issued.signupTicket;
        signupTicketExpiresInSeconds = issued.expiresInSeconds;
      } catch (err) {
        res.status(503).json({
          verified: false,
          message: err instanceof Error ? err.message : 'Unable to issue verification ticket.',
        });
        return;
      }
    }

    res.json({
      ...result,
      accountExists: Boolean(existingUser),
      memberFirstName: existingUser ? existingUser.full_name.split(' ')[0] : null,
      ...(signupTicket ? { signupTicket, signupTicketExpiresInSeconds } : {}),
    });
  });

  app.post('/api/auth/login-mpin', rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const mobile = String(req.body?.mobile || '').replace(/\D/g, '');
    const mpin = String(req.body?.mpin || '');

    const user = db.prepare(`SELECT id FROM users WHERE mobile = ? AND deleted_at IS NULL`).get(mobile) as
      | { id: string }
      | undefined;
    if (!user) {
      res.status(401).json({ error: 'Incorrect MPIN or unregistered mobile number.' });
      return;
    }

    const check = verifyUserMpinWithLockout(db, user.id, mpin, { allowDemoVaultPin: false });
    if (!check.ok) {
      res.status(check.statusCode).json({ error: check.error || 'Incorrect MPIN.' });
      return;
    }

    const token = createAuthSession(db, user.id, req);
    const state = buildClientState(db, user.id);
    res.json({ token, state });
  });

  app.post('/api/auth/signup-complete', rateLimit(15, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const mobile = String(req.body?.mobile || '').replace(/\D/g, '');
    const fullName = String(req.body?.fullName || '').trim();
    const email = String(req.body?.email || '').trim();
    const pan = String(req.body?.pan || '').trim().toUpperCase();
    const mpin = String(req.body?.mpin || '');
    const confirmMpin = req.body?.confirmMpin !== undefined ? String(req.body.confirmMpin) : '';
    const biometricEnabled = Boolean(req.body?.biometricEnabled);
    const forceLowScore = Boolean(req.body?.forceLowScore);
    const signupTicket = String(req.body?.signupTicket || '').trim();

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

    const activeExisting = db
      .prepare(`SELECT id FROM users WHERE mobile = ? AND deleted_at IS NULL`)
      .get(mobile) as { id: string } | undefined;
    if (activeExisting) {
      res.status(409).json({ error: 'Account already exists. Please log in.' });
      return;
    }

    const ticketDb = isRedisConfigured() ? null : db;
    const ticketCheck = await consumeSignupTicket(signupTicket, mobile, ticketDb);
    if (!ticketCheck.ok) {
      res.status(403).json({ error: ticketCheck.error || 'Valid OTP verification ticket is required.' });
      return;
    }

    const isLow = forceLowScore || pan === 'WAITL0712X';
    const candidateId = deriveInternalMemberId(mobile);
    const idCollision = db.prepare(`SELECT id FROM users WHERE id = ?`).get(candidateId) as { id: string } | undefined;
    const userId = idCollision ? `usr_${crypto.randomUUID()}` : candidateId;
    const profileSeed = generateProfileSeed(userId, mobile);
    const cibilScore = isLow ? DEMO_WAITLIST_SCORE : deriveSeededEligibleScore(profileSeed);

    seedPersonalizedUserAccount(db, {
      userId,
      mobile,
      fullName,
      email,
      pan,
      mpin,
      cibilScore,
      profileSeed,
    });
    db.prepare(`UPDATE users SET biometric_enabled = ? WHERE id = ?`).run(biometricEnabled ? 1 : 0, userId);

    const token = createAuthSession(db, userId, req);
    const state = buildClientState(db, userId);
    res.json({ token, state });
  });

  // Dedicated instant sign-in helper restricted strictly to the pre-seeded Demo Vault account (9820451930)
  app.post('/api/auth/quick-access', rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    if (!isDemoModeEnabled()) {
      res.status(403).json({ error: 'Demo quick access is disabled in production mode.' });
      return;
    }
    const db = req.db || getDb();
    // Always ignore req.body.mobile and restrict quick access exclusively to DEMO_VAULT_MOBILE
    const user = db
      .prepare(`SELECT id FROM users WHERE mobile = ? AND deleted_at IS NULL`)
      .get(DEMO_VAULT_MOBILE) as { id: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'Demo account not found' });
      return;
    }
    const token = createAuthSession(db, user.id, req);
    const state = buildClientState(db, user.id);
    res.json({ token, state });
  });

  app.post('/api/auth/verify-mpin', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const mpin = String(req.body?.mpin || '');
    const check = verifyUserMpinWithLockout(db, req.userId!, mpin, { allowDemoVaultPin: true });
    if (!check.ok) {
      res.status(check.statusCode).json({ verified: false, error: check.error || 'Incorrect 4-digit MPIN.' });
      return;
    }
    res.json({ verified: true, demoVaultAuthorized: Boolean(check.demoVaultAuthorized) });
  });

  // Authoritative payment authorization grant endpoint (enforces ₹5,000 biometric cap, MPIN lockout, and paymentKind limits)
  app.post('/api/auth/authorize-payment', authMiddleware, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const method = String(req.body?.method || 'mpin');
    const purpose = String(req.body?.purpose || 'payment').slice(0, 40);
    const paymentKindRaw = String(req.body?.paymentKind || '').trim();
    if (paymentKindRaw !== 'upi' && paymentKindRaw !== 'bill') {
      res.status(400).json({ error: 'Valid paymentKind ("upi" or "bill") is required.' });
      return;
    }
    const paymentKind: 'upi' | 'bill' = paymentKindRaw;

    const amountCheck =
      paymentKind === 'bill'
        ? validateBillAmountInput(req.body?.amount)
        : validateUpiAmountInput(req.body?.amount);
    if (!amountCheck.valid || amountCheck.amountPaise === undefined) {
      res.status(400).json({ error: amountCheck.error || 'Valid positive transaction amount is required.' });
      return;
    }
    const amountPaise = amountCheck.amountPaise;

    if (!['mpin', 'biometric', 'debit_otp', 'netbanking'].includes(method)) {
      res.status(400).json({ error: 'Unsupported authorization method.' });
      return;
    }

    if (method === 'biometric') {
      if (amountPaise > BIOMETRIC_PAYMENT_LIMIT_PAISE) {
        res.status(403).json({
          error: `Biometric authorization is available only for payments up to ₹${BIOMETRIC_PAYMENT_LIMIT_RUPEES.toLocaleString('en-IN')}. Please use your 4-digit MPIN.`,
          code: 'BIOMETRIC_LIMIT_EXCEEDED',
          limit: BIOMETRIC_PAYMENT_LIMIT_RUPEES,
        });
        return;
      }
      const user = db
        .prepare(`SELECT biometric_enabled FROM users WHERE id = ?`)
        .get(userId) as { biometric_enabled: number } | undefined;
      if (!user || !user.biometric_enabled) {
        res.status(403).json({ error: 'Biometric authorization is not enabled for this account. Please use MPIN.' });
        return;
      }
    } else if (method === 'mpin') {
      const mpin = String(req.body?.mpin || '');
      const check = verifyUserMpinWithLockout(db, userId, mpin, { allowDemoVaultPin: true });
      if (!check.ok) {
        res.status(check.statusCode).json({ error: check.error || 'Incorrect 4-digit MPIN.' });
        return;
      }
    } else if (method === 'debit_otp') {
      const simOtp = String(req.body?.simulatedOtp || '').replace(/\D/g, '');
      const cardLast4 = String(req.body?.cardLast4 || '').replace(/\D/g, '');
      if (cardLast4.length !== 4) {
        res.status(400).json({ error: 'Enter valid debit card details.' });
        return;
      }
      if (simOtp.length !== 6) {
        res.status(400).json({ error: 'Enter the 6-digit simulated verification code.' });
        return;
      }
      const mpin = String(req.body?.mpin || '');
      const check = verifyUserMpinWithLockout(db, userId, mpin, { allowDemoVaultPin: true });
      if (!check.ok) {
        res.status(check.statusCode).json({ error: check.error || 'Incorrect 4-digit MPIN.' });
        return;
      }
    } else if (method === 'netbanking') {
      const bankName = String(req.body?.bankName || '').trim();
      const confirmed = Boolean(req.body?.confirmed);
      if (!bankName || !confirmed) {
        res.status(400).json({ error: 'Select a bank and confirm the simulated net banking request.' });
        return;
      }
      const mpin = String(req.body?.mpin || '');
      const check = verifyUserMpinWithLockout(db, userId, mpin, { allowDemoVaultPin: true });
      if (!check.ok) {
        res.status(check.statusCode).json({ error: check.error || 'Incorrect 4-digit MPIN.' });
        return;
      }
    }

    const now = Date.now();
    const grantId = `pag_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO payment_auth_grants (id, user_id, method, amount_paise, purpose, payment_kind, expires_at, used, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(grantId, userId, method, amountPaise, purpose, paymentKind, now + 120_000, now);

    res.json({
      authorized: true,
      authGrantId: grantId,
      method,
      paymentKind,
      amountPaise,
      expiresInSeconds: 120,
    });
  });

  // ============================================================================
  // MPIN MANAGEMENT: VERIFIED CHANGE & OTP-GATED RECOVERY
  // ============================================================================
  app.post('/api/auth/mpin/change/verify-current', authMiddleware, rateLimit(15, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const currentMpin = String(req.body?.currentMpin || '');
    const check = verifyUserMpinWithLockout(db, req.userId!, currentMpin, { allowDemoVaultPin: false });
    if (!check.ok) {
      res.status(check.statusCode).json({ verified: false, error: check.error || 'Incorrect current MPIN.' });
      return;
    }

    const now = Date.now();
    // Invalidate any prior unused ticket for this user
    db.prepare(`UPDATE mpin_change_tickets SET used = 1 WHERE user_id = ? AND used = 0`).run(req.userId);
    const ticketId = `mpct_${crypto.randomUUID()}`;
    db.prepare(
      `INSERT INTO mpin_change_tickets (id, user_id, expires_at, used, created_at) VALUES (?, ?, ?, 0, ?)`
    ).run(ticketId, req.userId, now + MPIN_CHANGE_TICKET_TTL_MS, now);

    res.json({ verified: true, changeTicket: ticketId, expiresInSeconds: Math.floor(MPIN_CHANGE_TICKET_TTL_MS / 1000) });
  });

  app.post('/api/auth/mpin/change/complete', authMiddleware, rateLimit(15, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const changeTicket = String(req.body?.changeTicket || '').trim();
    const newMpin = String(req.body?.newMpin || '').trim();
    const confirmMpin = String(req.body?.confirmMpin || '').trim();
    const otpSessionId = String(req.body?.otpSessionId || '').trim();
    const otp = String(req.body?.otp || '').replace(/\D/g, '');

    if (!/^\d{4}$/.test(newMpin)) {
      res.status(400).json({ error: 'New MPIN must be 4 digits.' });
      return;
    }
    if (newMpin !== confirmMpin) {
      res.status(400).json({ error: 'New MPIN and confirmation do not match.' });
      return;
    }

    const ticket = db
      .prepare(`SELECT id, user_id, expires_at, used FROM mpin_change_tickets WHERE id = ?`)
      .get(changeTicket) as { id: string; user_id: string; expires_at: number; used: number } | undefined;

    if (!ticket || ticket.user_id !== userId || ticket.used || Date.now() > ticket.expires_at) {
      res.status(403).json({ error: 'Current MPIN verification expired. Please restart Change MPIN.' });
      return;
    }

    const user = db.prepare(`SELECT mobile, mpin_hash FROM users WHERE id = ?`).get(userId) as
      | { mobile: string; mpin_hash: string }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    if (verifyMpinHash(newMpin, user.mpin_hash)) {
      res.status(400).json({ error: 'Choose a new MPIN different from your current MPIN.' });
      return;
    }

    const otpCheck = await verifyOtpSession(
      { otpSessionId, mobile: user.mobile, purpose: 'mpin_change', otp },
      db
    );
    if (!otpCheck.verified) {
      res.status(otpCheck.statusCode || 400).json({ error: otpCheck.message });
      return;
    }

    const now = Date.now();
    db.transaction(() => {
      db.prepare(`UPDATE mpin_change_tickets SET used = 1 WHERE id = ?`).run(ticket.id);
      db.prepare(`UPDATE mpin_change_tickets SET used = 1 WHERE user_id = ? AND used = 0`).run(userId);
      db.prepare(`UPDATE payment_auth_grants SET used = 1 WHERE user_id = ? AND used = 0`).run(userId);
      db.prepare(
        `UPDATE users SET mpin_hash = ?, mpin_changed_at = ?, mpin_failed_attempts = 0, mpin_locked_until = NULL WHERE id = ?`
      ).run(hashMpin(newMpin), now, userId);
    })();

    res.json({
      ok: true,
      message: 'Your MPIN has been updated. Your previous MPIN is now invalid.',
      state: buildClientState(db, userId),
    });
  });

  app.post('/api/auth/mpin/forgot/complete', rateLimit(15, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const newMpin = String(req.body?.newMpin || '').trim();
    const confirmMpin = String(req.body?.confirmMpin || '').trim();
    const otpSessionId = String(req.body?.otpSessionId || '').trim();
    const otp = String(req.body?.otp || '').replace(/\D/g, '');

    if (!/^\d{4}$/.test(newMpin)) {
      res.status(400).json({ error: 'New MPIN must be 4 digits.' });
      return;
    }
    if (newMpin !== confirmMpin) {
      res.status(400).json({ error: 'New MPIN and confirmation do not match.' });
      return;
    }

    // Check optional bearer auth so in-app Forgot MPIN keeps current session active
    let authedUserId: string | undefined;
    let currentSessionId: string | undefined;
    const authHeader = req.get('authorization') || '';
    if (authHeader.startsWith('Bearer ')) {
      const rawToken = authHeader.slice(7).trim();
      if (rawToken) {
        const tokenHash = hashSessionToken(rawToken);
        const sess = db
          .prepare(`SELECT id, user_id, expires_at, revoked FROM auth_sessions WHERE token_hash = ?`)
          .get(tokenHash) as { id: string; user_id: string; expires_at: number; revoked: number } | undefined;
        if (sess && !sess.revoked && Date.now() <= sess.expires_at) {
          authedUserId = sess.user_id;
          currentSessionId = sess.id;
        }
      }
    }

    let targetUser: { id: string; mobile: string } | undefined;
    if (authedUserId) {
      targetUser = db.prepare(`SELECT id, mobile FROM users WHERE id = ?`).get(authedUserId) as
        | { id: string; mobile: string }
        | undefined;
    } else {
      const mobile = String(req.body?.mobile || '').replace(/\D/g, '');
      if (!/^[6-9]\d{9}$/.test(mobile)) {
        res.status(400).json({ error: 'Enter a valid 10-digit registered mobile number.' });
        return;
      }
      targetUser = db.prepare(`SELECT id, mobile FROM users WHERE mobile = ?`).get(mobile) as
        | { id: string; mobile: string }
        | undefined;
    }

    if (!targetUser) {
      res.status(404).json({ error: 'No account found for this mobile number.' });
      return;
    }

    const otpCheck = await verifyOtpSession(
      { otpSessionId, mobile: targetUser.mobile, purpose: 'mpin_reset', otp },
      db
    );
    if (!otpCheck.verified) {
      res.status(otpCheck.statusCode || 400).json({ error: otpCheck.message });
      return;
    }

    const now = Date.now();
    db.transaction(() => {
      db.prepare(
        `UPDATE users SET mpin_hash = ?, mpin_changed_at = ?, mpin_failed_attempts = 0, mpin_locked_until = NULL WHERE id = ?`
      ).run(hashMpin(newMpin), now, targetUser!.id);
      db.prepare(`UPDATE mpin_change_tickets SET used = 1 WHERE user_id = ? AND used = 0`).run(targetUser!.id);
      db.prepare(`UPDATE payment_auth_grants SET used = 1 WHERE user_id = ? AND used = 0`).run(targetUser!.id);
      if (currentSessionId) {
        db.prepare(`UPDATE auth_sessions SET revoked = 1 WHERE user_id = ? AND id != ?`).run(
          targetUser!.id,
          currentSessionId
        );
      } else {
        db.prepare(`UPDATE auth_sessions SET revoked = 1 WHERE user_id = ?`).run(targetUser!.id);
      }
    })();

    const freshToken = authedUserId ? undefined : createAuthSession(db, targetUser.id, req);
    res.json({
      ok: true,
      message: 'Your MPIN has been updated successfully.',
      ...(freshToken ? { token: freshToken } : {}),
      state: buildClientState(db, targetUser.id),
    });
  });

  // Device-local biometric preference registration (no unverified passwordless credential storage)
  app.post('/api/auth/webauthn/register', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    db.prepare(`UPDATE users SET webauthn_cred_id = NULL, biometric_enabled = 1 WHERE id = ?`).run(
      req.userId
    );
    res.json({
      state: buildClientState(db, req.userId!),
      mode: 'device_local',
      note: 'Biometric preference saved for device-local payment confirmation only.',
    });
  });

  app.post('/api/auth/webauthn/login', rateLimit(20, 60_000), (_req: AuthedRequest, res) => {
    res.status(403).json({
      error: 'Biometric passwordless sign-in is disabled because server-side passkey verification is not enabled. Please sign in with your 4-digit MPIN.',
    });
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

  app.post('/api/auth/sessions/revoke-others', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const info = db
      .prepare(`UPDATE auth_sessions SET revoked = 1 WHERE user_id = ? AND id != ? AND revoked = 0`)
      .run(req.userId, req.sessionId);
    res.json({ ok: true, revokedCount: info.changes, state: buildClientState(db, req.userId!) });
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
    const { themeMode, language, consentPreferences, notificationPreferences, biometricEnabled, mpin } = req.body || {};
    if (mpin !== undefined) {
      res.status(400).json({
        error: 'Direct MPIN updates are disabled. Use Change MPIN or Forgot MPIN with verification.',
      });
      return;
    }
    if (themeMode === 'dark' || themeMode === 'light') {
      db.prepare(`UPDATE users SET theme_mode = ? WHERE id = ?`).run(themeMode, req.userId);
    }
    if (language === 'en' || language === 'hi') {
      db.prepare(`UPDATE users SET preferred_language = ? WHERE id = ?`).run(language, req.userId);
    }
    if (consentPreferences && typeof consentPreferences === 'object') {
      const prevRow = db
        .prepare(`SELECT consent_json FROM users WHERE id = ?`)
        .get(req.userId) as { consent_json: string } | undefined;
      let prevConsent: Record<string, boolean> = {};
      try {
        prevConsent = prevRow?.consent_json ? JSON.parse(prevRow.consent_json) : {};
      } catch {
        prevConsent = {};
      }
      const safeConsent = {
        pushNotifications: Boolean(consentPreferences.pushNotifications),
        smsParsing: Boolean(consentPreferences.smsParsing),
        cameraAccess: Boolean(consentPreferences.cameraAccess),
        bureauSoftInquiry: Boolean(consentPreferences.bureauSoftInquiry),
      };
      const now = Date.now();
      const insertHist = db.prepare(
        `INSERT INTO consent_history (id, user_id, permission_key, granted, changed_at)
         VALUES (?, ?, ?, ?, ?)`
      );
      (Object.keys(safeConsent) as Array<keyof typeof safeConsent>).forEach((key) => {
        if (Boolean(prevConsent[key]) !== safeConsent[key]) {
          insertHist.run(`ch-${crypto.randomUUID().slice(0, 8)}`, req.userId, key, safeConsent[key] ? 1 : 0, now);
        }
      });
      db.prepare(`UPDATE users SET consent_json = ? WHERE id = ?`).run(JSON.stringify(safeConsent), req.userId);
    }
    if (notificationPreferences && typeof notificationPreferences === 'object') {
      const row = db
        .prepare(`SELECT notification_prefs_json FROM users WHERE id = ?`)
        .get(req.userId) as { notification_prefs_json: string | null } | undefined;
      let existing: Record<string, boolean> = {
        billReminders: true,
        paymentAlerts: true,
        securityAlerts: true,
        rewardsOffers: true,
        scoreUpdates: true,
      };
      try {
        if (row?.notification_prefs_json) {
          existing = { ...existing, ...JSON.parse(row.notification_prefs_json) };
        }
      } catch {
        // Keep safe defaults
      }
      const nextPrefs = {
        billReminders:
          typeof notificationPreferences.billReminders === 'boolean'
            ? notificationPreferences.billReminders
            : existing.billReminders,
        paymentAlerts:
          typeof notificationPreferences.paymentAlerts === 'boolean'
            ? notificationPreferences.paymentAlerts
            : existing.paymentAlerts,
        securityAlerts:
          typeof notificationPreferences.securityAlerts === 'boolean'
            ? notificationPreferences.securityAlerts
            : existing.securityAlerts,
        rewardsOffers:
          typeof notificationPreferences.rewardsOffers === 'boolean'
            ? notificationPreferences.rewardsOffers
            : existing.rewardsOffers,
        scoreUpdates:
          typeof notificationPreferences.scoreUpdates === 'boolean'
            ? notificationPreferences.scoreUpdates
            : existing.scoreUpdates,
      };
      db.prepare(`UPDATE users SET notification_prefs_json = ? WHERE id = ?`).run(
        JSON.stringify(nextPrefs),
        req.userId
      );
    }
    if (typeof biometricEnabled === 'boolean') {
      db.prepare(`UPDATE users SET biometric_enabled = ? WHERE id = ?`).run(biometricEnabled ? 1 : 0, req.userId);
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

  app.put('/api/profile/name', authMiddleware, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const cleaned = String(req.body?.fullName || '')
      .replace(/[\u0000-\u001F\u007F<>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 2 || cleaned.length > 80) {
      res.status(400).json({ error: 'Enter a valid full name between 2 and 80 characters.' });
      return;
    }
    db.prepare(`UPDATE users SET full_name = ? WHERE id = ? AND deleted_at IS NULL`).run(cleaned, req.userId);
    res.json({
      ok: true,
      message: 'Personal information updated.',
      state: buildClientState(db, req.userId!),
    });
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
    if (!cvv || fullNumber.startsWith('MASKED-')) {
      res.status(403).json({
        error: 'Card credentials are not stored for added cards. Only the masked last 4 digits are kept.',
      });
      return;
    }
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

  // Add a controlled sample test card (never requests or stores CVV or full PAN)
  app.post('/api/cards', authMiddleware, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const validation = validateDemoCardSubmission({
      issuer: String(req.body?.issuer || ''),
      cardholderName: String(req.body?.cardholderName || ''),
      cardNumber: String(req.body?.cardNumber || ''),
      expiryMonth: req.body?.expiryMonth,
      expiryYear: req.body?.expiryYear,
      network: String(req.body?.network || ''),
    });

    if (!validation.valid || !validation.catalogEntry || !validation.sanitized) {
      res.status(400).json({ error: validation.error || 'Invalid card details.', errorCode: validation.errorCode });
      return;
    }

    const { catalogEntry, sanitized } = validation;
    const duplicate = db
      .prepare(`SELECT id FROM credit_cards WHERE user_id = ? AND bank_name = ? AND last_four = ?`)
      .get(userId, sanitized.issuer, sanitized.lastFour) as { id: string } | undefined;

    if (duplicate) {
      res.status(409).json({
        error: `${sanitized.issuer} card ending •••• ${sanitized.lastFour} is already linked.`,
      });
      return;
    }

    const newCardId = `${userId}-card-${crypto.randomUUID().slice(0, 8)}`;
    const dueDate = addDaysIso(getTodayIsoDate(), 12);
    const mm = String(sanitized.expiryMonth).padStart(2, '0');
    const yy = String(sanitized.expiryYear).slice(-2);

    db.prepare(
      `INSERT INTO credit_cards (
        id, user_id, bank_name, card_name, network, last_four,
        full_number_encrypted, cvv_encrypted, expiry_month, expiry_year,
        holder_name, credit_limit, current_due, min_due, due_date,
        autopay_enabled, card_frozen, international_enabled, gradient_class, accent_hex, recent_spends_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, 0, 0, 1, ?, '#D6C28A', '[]')`
    ).run(
      newCardId,
      userId,
      sanitized.issuer,
      catalogEntry.cardName,
      sanitized.network,
      sanitized.lastFour,
      encryptSensitive(`MASKED-${sanitized.lastFour}`),
      encryptSensitive(''),
      mm,
      yy,
      sanitized.cardholderName.toUpperCase(),
      catalogEntry.creditLimit,
      dueDate,
      'from-[#1C1A16] via-[#141310] to-[#0E0D0B]'
    );

    res.status(201).json({
      ok: true,
      cardId: newCardId,
      message: `${sanitized.issuer} ${catalogEntry.cardName} (•••• ${sanitized.lastFour}) added.`,
      state: buildClientState(db, userId),
    });
  });

  app.get('/api/cards/:cardId/removal-check', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const card = db
      .prepare(`SELECT id, bank_name, card_name, last_four, current_due FROM credit_cards WHERE id = ? AND user_id = ?`)
      .get(req.params.cardId, userId) as
      | { id: string; bank_name: string; card_name: string; last_four: string; current_due: number }
      | undefined;

    if (!card) {
      res.status(404).json({ error: 'Card not found.' });
      return;
    }

    const pendingTxns = db
      .prepare(
        `SELECT id, title, amount, reference_id, timestamp
         FROM transactions
         WHERE user_id = ? AND status = 'Pending' AND (card_id = ? OR subtitle LIKE ?)`
      )
      .all(userId, card.id, `%${card.last_four}%`) as Array<{
      id: string;
      title: string;
      amount: number;
      reference_id: string;
      timestamp: string;
    }>;

    const hasPending = pendingTxns.length > 0;
    const hasDues = card.current_due > 0;

    res.json({
      cardId: card.id,
      cardLabel: `${card.bank_name} ${card.card_name} •••• ${card.last_four}`,
      canRemove: !hasPending,
      duesAmount: card.current_due,
      pendingTxnCount: pendingTxns.length,
      pendingTxns,
      warning: hasPending
        ? `Cannot remove this card while ${pendingTxns.length} pending transaction${pendingTxns.length === 1 ? '' : 's'} remain unsettled.`
        : hasDues
        ? `Outstanding due of ₹${card.current_due.toLocaleString('en-IN')} will remain payable directly with ${card.bank_name}. Historical transactions will be kept.`
        : 'Historical transactions for this card will be preserved.',
    });
  });

  app.delete('/api/cards/:cardId', authMiddleware, async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const otpSessionId = String(req.body?.otpSessionId || '').trim();
    const otp = String(req.body?.otp || '').replace(/\D/g, '');

    const card = db
      .prepare(`SELECT id, bank_name, card_name, last_four, current_due FROM credit_cards WHERE id = ? AND user_id = ?`)
      .get(req.params.cardId, userId) as
      | { id: string; bank_name: string; card_name: string; last_four: string; current_due: number }
      | undefined;

    if (!card) {
      res.status(404).json({ error: 'Card not found.' });
      return;
    }

    const pendingCount = (
      db
        .prepare(
          `SELECT COUNT(*) AS cnt
           FROM transactions
           WHERE user_id = ? AND status = 'Pending' AND (card_id = ? OR subtitle LIKE ?)`
        )
        .get(userId, card.id, `%${card.last_four}%`) as { cnt: number }
    ).cnt;

    if (pendingCount > 0) {
      res.status(409).json({
        error: 'Card cannot be removed while pending transactions are unsettled. Wait until they settle.',
      });
      return;
    }

    const user = db.prepare(`SELECT mobile FROM users WHERE id = ?`).get(userId) as { mobile: string } | undefined;
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }

    const otpCheck = await verifyOtpSession(
      { otpSessionId, mobile: user.mobile, purpose: 'card_remove', otp },
      db
    );
    if (!otpCheck.verified) {
      res.status(otpCheck.statusCode || 400).json({ error: otpCheck.message });
      return;
    }

    // Only delete the card row — historical transactions are never deleted
    db.prepare(`DELETE FROM credit_cards WHERE id = ? AND user_id = ?`).run(card.id, userId);

    res.json({
      ok: true,
      message: `${card.bank_name} •••• ${card.last_four} removed. Historical transactions remain saved.`,
      state: buildClientState(db, userId),
    });
  });

  // ============================================================================
  // BANK ACCOUNTS: FRESH MPIN-GATED BALANCE ENQUIRY
  // ============================================================================
  app.post('/api/banks/:bankId/balance', authMiddleware, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const mpin = String(req.body?.mpin || '');

    const bank = db
      .prepare(
        `SELECT id, bank_name, nickname, masked_account, account_type, ledger_balance, pending_debits, applicable_holds, verification_status
         FROM bank_accounts
         WHERE id = ? AND user_id = ?`
      )
      .get(req.params.bankId, userId) as
      | {
          id: string;
          bank_name: string;
          nickname: string;
          masked_account: string;
          account_type: string;
          ledger_balance: number;
          pending_debits: number;
          applicable_holds: number;
          verification_status?: 'verified' | 'simulated';
        }
      | undefined;

    if (!bank) {
      res.status(404).json({ error: 'Linked bank account not found.' });
      return;
    }

    const check = verifyUserMpinWithLockout(db, userId, mpin, { allowDemoVaultPin: true });
    if (!check.ok) {
      res.status(check.statusCode).json({ error: check.error || 'Incorrect 4-digit MPIN.' });
      return;
    }

    const availableBalance = paiseToRupeesNumber(
      Math.max(
        0,
        storedRupeesToPaise(bank.ledger_balance) -
          storedRupeesToPaise(bank.pending_debits) -
          storedRupeesToPaise(bank.applicable_holds)
      )
    );

    res.json({
      bankId: bank.id,
      bankName: bank.bank_name,
      nickname: bank.nickname,
      maskedAccount: bank.masked_account,
      accountType: bank.account_type,
      balance: availableBalance,
      ledgerBalance: bank.ledger_balance,
      pendingDebits: bank.pending_debits,
      applicableHolds: bank.applicable_holds,
      checkedAt: Date.now(),
      demoDisclosure: getBankBalanceDisclosure(bank.verification_status === 'verified' ? 'verified' : 'simulated'),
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

  app.post('/api/banks/link', authMiddleware, rateLimit(20, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const bankName = String(req.body?.bankName || '')
      .replace(/[\u0000-\u001F\u007F<>]/g, '')
      .trim()
      .slice(0, 60);
    const lastFour = String(req.body?.lastFour || '').replace(/\D/g, '').slice(0, 4);
    const vpa = String(req.body?.vpa || '').trim().toLowerCase();
    const nickname = String(req.body?.nickname || 'Linked Savings')
      .replace(/[\u0000-\u001F\u007F<>]/g, '')
      .trim()
      .slice(0, 40) || 'Linked Savings';
    if (!bankName || lastFour.length !== 4 || !/^[a-z0-9._-]{3,40}@[a-z0-9.-]{3,20}$/.test(vpa)) {
      res.status(400).json({ error: 'Bank name, 4-digit account suffix, and valid UPI VPA are required.' });
      return;
    }
    const verification = await verifyBankAccountOwnership({
      userId: req.userId!,
      bankName,
      lastFour,
      vpa,
    });
    const ifscPrefix = bankName.replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 4).padEnd(4, 'X');
    const id = `${req.userId}-bank-${crypto.randomUUID().slice(0, 6)}`;
    db.prepare(
      `INSERT INTO bank_accounts (
        id, user_id, bank_name, nickname, masked_account, ifsc, vpa,
        ledger_balance, pending_debits, applicable_holds, is_primary,
        upi_lite_enabled, upi_lite_balance, account_type, verification_status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, 0, 0, 'Savings', ?)`
    ).run(id, req.userId, bankName, nickname, `•••• ${lastFour}`, `${ifscPrefix}0000000`, vpa, verification.verificationStatus);
    res.json({
      ok: true,
      verificationStatus: verification.verificationStatus,
      verificationMode: verification.mode,
      verificationRef: verification.verificationRef,
      message: verification.message,
      state: buildClientState(db, req.userId!),
    });
  });

  app.delete('/api/banks/:bankId', authMiddleware, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const bankId = req.params.bankId;

    const bank = db
      .prepare(`SELECT id, is_primary FROM bank_accounts WHERE id = ? AND user_id = ?`)
      .get(bankId, userId) as { id: string; is_primary: number } | undefined;
    if (!bank) {
      res.status(404).json({ error: 'Bank account not found.' });
      return;
    }

    const totalCount = db
      .prepare(`SELECT COUNT(*) AS cnt FROM bank_accounts WHERE user_id = ?`)
      .get(userId) as { cnt: number };
    if (totalCount.cnt <= 1) {
      res.status(400).json({ error: 'At least one bank account must remain linked to your account.' });
      return;
    }

    const activeMandates = db
      .prepare(`SELECT COUNT(*) AS cnt FROM autopay_mandates WHERE user_id = ? AND bank_account_id = ? AND status = 'Active'`)
      .get(userId, bankId) as { cnt: number };
    if (activeMandates.cnt > 0) {
      res.status(409).json({
        error: 'Pause or cancel active autopay mandates linked to this bank account before removing it.',
      });
      return;
    }

    db.transaction(() => {
      db.prepare(`DELETE FROM bank_accounts WHERE id = ? AND user_id = ?`).run(bankId, userId);
      if (bank.is_primary) {
        const nextBank = db
          .prepare(`SELECT id FROM bank_accounts WHERE user_id = ? ORDER BY bank_name ASC LIMIT 1`)
          .get(userId) as { id: string } | undefined;
        if (nextBank) {
          db.prepare(`UPDATE bank_accounts SET is_primary = 1 WHERE id = ? AND user_id = ?`).run(nextBank.id, userId);
        }
      }
    })();

    res.json({
      ok: true,
      message: 'Bank account removed.',
      state: buildClientState(db, userId),
    });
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
      const ref = `CBW${crypto.randomInt(100_000_000, 1_000_000_000)}`;
      const redeemUpd = db
        .prepare(`UPDATE users SET cashback_balance = 0 WHERE id = ? AND cashback_balance > 0`)
        .run(userId);
      if (redeemUpd.changes !== 1) {
        return { ok: false, error: 'No cashback balance available to withdraw.' };
      }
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
  app.post('/api/payments/resolve-recipient', authMiddleware, rateLimit(30, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const query = String(req.body?.query || '')
      .replace(/[\u0000-\u001F\u007F<>]/g, '')
      .trim()
      .slice(0, 80);
    if (!query) {
      res.status(400).json({ error: 'Enter a UPI ID or 10-digit mobile number.' });
      return;
    }

    const result = await resolveUpiRecipient({
      userId,
      query,
      findPartnerMerchant: (vpa) =>
        db
          .prepare(
            `SELECT id, merchant_name, exact_vpa
             FROM cashback_merchants
             WHERE active = 1 AND LOWER(exact_vpa) = ?
             LIMIT 1`
          )
          .get(vpa) as { id: string; merchant_name: string; exact_vpa: string } | undefined,
      findUserRecentPayeeByVpa: (vpa) =>
        db
          .prepare(
            `SELECT recipient_name, recipient_vpa, merchant_id, bank_label, is_partner
             FROM recent_payees
             WHERE user_id = ? AND LOWER(recipient_vpa) = ?
             LIMIT 1`
          )
          .get(userId, vpa) as
          | { recipient_name: string; recipient_vpa: string; merchant_id: string | null; bank_label: string | null; is_partner: number }
          | undefined,
      findUserRecentPayeeByMobileSuffix: (lastFour) =>
        db
          .prepare(
            `SELECT recipient_name, recipient_vpa, merchant_id, bank_label, is_partner
             FROM recent_payees
             WHERE user_id = ? AND recipient_vpa LIKE ?
             ORDER BY last_paid_at DESC
             LIMIT 1`
          )
          .get(userId, `%${lastFour}@%`) as
          | { recipient_name: string; recipient_vpa: string; merchant_id: string | null; bank_label: string | null; is_partner: number }
          | undefined,
    });

    res.json(result);
  });

  app.delete('/api/payees/recent/:id', authMiddleware, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const info = db.prepare(`DELETE FROM recent_payees WHERE id = ? AND user_id = ?`).run(req.params.id, userId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Recent payee not found.' });
      return;
    }
    res.json({ ok: true, state: buildClientState(db, userId) });
  });

  app.post('/api/payments/upi', authMiddleware, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const idempotencyKey = String(req.get('idempotency-key') || req.body?.idempotencyKey || '').trim();
    const recipientName = String(req.body?.recipientName || '').replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 80);
    const recipientVpa = String(req.body?.recipientVpa || '').trim().toLowerCase();
    const merchantId = req.body?.merchantId ? String(req.body.merchantId) : undefined;
    const sourceBankId = String(req.body?.sourceBankId || '');
    const note = String(req.body?.note || '').replace(/[\u0000-\u001F\u007F<>]/g, '').trim().slice(0, 80);
    const txnSubtitle = note ? `UPI Transfer · ${recipientVpa} · ${note}` : `UPI Transfer · ${recipientVpa}`;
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
    const authMethod = req.body?.authMethod ? String(req.body.authMethod) : undefined;
    const authGrantId = req.body?.authGrantId ? String(req.body.authGrantId).trim() : '';

    // Check idempotency key FIRST so retries return the original result before checking/consuming authGrantId
    if (idempotencyKey) {
      const existing = db
        .prepare(`SELECT response_json FROM idempotency_keys WHERE key = ? AND user_id = ?`)
        .get(idempotencyKey, userId) as { response_json: string } | undefined;
      if (existing) {
        res.json({ ...JSON.parse(existing.response_json), state: buildClientState(db, userId) });
        return;
      }
    }

    // Server-side biometric threshold enforcement
    if (authMethod === 'biometric' && amountPaise > BIOMETRIC_PAYMENT_LIMIT_PAISE) {
      res.status(403).json({
        error: `Biometric authorization is available only for payments up to ₹${BIOMETRIC_PAYMENT_LIMIT_RUPEES.toLocaleString('en-IN')}. Please use your 4-digit MPIN.`,
        code: 'BIOMETRIC_LIMIT_EXCEEDED',
      });
      return;
    }

    if (!authGrantId) {
      res.status(403).json({ error: 'Payment authorization is required. Please authorize this payment to continue.' });
      return;
    }

    // Outcomes are strictly generated by the centralized server simulation engine (never client-selected)
    const simulated = generateSimulatedPaymentOutcome();

    const txResult = db.transaction(() => {
      const grant = db
        .prepare(`SELECT id, user_id, method, payment_kind, amount_paise, expires_at, used FROM payment_auth_grants WHERE id = ?`)
        .get(authGrantId) as
        | {
            id: string;
            user_id: string;
            method: string;
            payment_kind: string;
            amount_paise: number;
            expires_at: number;
            used: number;
          }
        | undefined;
      if (!grant || grant.user_id !== userId || grant.used || Date.now() > grant.expires_at) {
        return {
          httpStatus: 403,
          payload: { error: 'Payment authorization expired or invalid. Please re-authorize.' },
        };
      }
      if (grant.payment_kind !== 'upi') {
        return {
          httpStatus: 403,
          payload: { error: 'Payment authorization is not valid for UPI transfers.' },
        };
      }
      if (grant.amount_paise !== amountPaise) {
        return {
          httpStatus: 403,
          payload: { error: 'Payment amount does not match the authorized amount.' },
        };
      }
      if (grant.method === 'biometric' && amountPaise > BIOMETRIC_PAYMENT_LIMIT_PAISE) {
        return {
          httpStatus: 403,
          payload: { error: 'Biometric authorization cannot exceed ₹5,000.' },
        };
      }
      const consumed = db
        .prepare(`UPDATE payment_auth_grants SET used = 1 WHERE id = ? AND user_id = ? AND used = 0`)
        .run(grant.id, userId);
      if (consumed.changes !== 1) {
        return {
          httpStatus: 403,
          payload: { error: 'Payment authorization has already been used. Please re-authorize.' },
        };
      }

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
      const refId = `RUP${crypto.randomInt(100_000_000, 1_000_000_000)}`;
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
          simulated: true,
          demoTransaction: true,
          demoLabel: 'Demo transaction — simulated settlement, no real money moved.',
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
          txnSubtitle,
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
        const isPartnerPending = Boolean(
          merchantId ||
            db
              .prepare(`SELECT 1 FROM cashback_merchants WHERE active = 1 AND LOWER(exact_vpa) = ?`)
              .get(recipientVpa)
        );
        db.prepare(
          `INSERT INTO recent_payees (
            id, user_id, recipient_name, recipient_vpa, masked_handle,
            merchant_id, bank_label, is_partner, pay_count, last_paid_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
          ON CONFLICT(user_id, recipient_vpa) DO UPDATE SET
            recipient_name = excluded.recipient_name,
            pay_count = pay_count + 1,
            last_paid_at = excluded.last_paid_at`
        ).run(
          `payee-${crypto.createHash('sha256').update(`${userId}:${recipientVpa}`).digest('hex').slice(0, 12)}`,
          userId,
          recipientName,
          recipientVpa,
          maskUpiHandle(recipientVpa),
          merchantId || null,
          deriveBankLabelFromVpa(recipientVpa),
          isPartnerPending ? 1 : 0,
          now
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
          simulated: true,
          demoTransaction: true,
          demoLabel: 'Demo transaction — simulated settlement, no real money moved.',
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
        txnSubtitle,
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
      const isPartnerSuccess = Boolean(
        merchantId ||
          cbEval.merchantId ||
          db
            .prepare(`SELECT 1 FROM cashback_merchants WHERE active = 1 AND LOWER(exact_vpa) = ?`)
            .get(recipientVpa)
      );
      db.prepare(
        `INSERT INTO recent_payees (
          id, user_id, recipient_name, recipient_vpa, masked_handle,
          merchant_id, bank_label, is_partner, pay_count, last_paid_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        ON CONFLICT(user_id, recipient_vpa) DO UPDATE SET
          recipient_name = excluded.recipient_name,
          merchant_id = COALESCE(excluded.merchant_id, merchant_id),
          is_partner = MAX(is_partner, excluded.is_partner),
          pay_count = pay_count + 1,
          last_paid_at = excluded.last_paid_at`
      ).run(
        `payee-${crypto.createHash('sha256').update(`${userId}:${recipientVpa}`).digest('hex').slice(0, 12)}`,
        userId,
        recipientName,
        recipientVpa,
        maskUpiHandle(recipientVpa),
        merchantId || cbEval.merchantId || null,
        deriveBankLabelFromVpa(recipientVpa),
        isPartnerSuccess ? 1 : 0,
        now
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

      const coinResult = isPartnerSuccess
        ? awardControlledCoins(db, {
            userId,
            activityType: 'partner_merchant',
            amountRupees: amount,
            transactionId: txnId,
            description: `Partner UPI payment to ${recipientName}`,
          })
        : null;
      const upiCoinsEarned = coinResult?.coinsAwarded ?? 0;
      if (upiCoinsEarned > 0) {
        db.prepare(`UPDATE transactions SET coins_earned = ? WHERE id = ?`).run(upiCoinsEarned, txnId);
      }

      const payload = {
        transactionId: txnId,
        status: 'Success',
        amount,
        referenceId: refId,
        timestamp: tsLabel,
        cashbackEarned: cashbackAmt,
        coinsEarned: upiCoinsEarned,
        rewardNote: coinResult?.cappedReason,
        statusReason: simulated.reason,
        simulated: true,
        demoTransaction: true,
        demoLabel: 'Demo transaction — simulated settlement, no real money moved.',
        message:
          cashbackAmt > 0 && upiCoinsEarned > 0
            ? `${simulated.reason} ₹${cashbackAmt} cashback & ${upiCoinsEarned} Coins credited.`
            : cashbackAmt > 0
            ? `${simulated.reason} ₹${cashbackAmt} cashback credited.`
            : upiCoinsEarned > 0
            ? `${simulated.reason} +${upiCoinsEarned} Coins credited.`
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

  app.post('/api/payments/bill', authMiddleware, rateLimit(30, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const idempotencyKey = String(req.get('idempotency-key') || req.body?.idempotencyKey || '').trim();
    const category = String(req.body?.category || '').trim();
    const billerName = String(req.body?.billerName || '').trim();
    const rawConsumerNumber = String(req.body?.consumerNumber || '').trim();
    const cardId = req.body?.cardId ? String(req.body.cardId).trim() : null;
    const billId = req.body?.billId ? String(req.body.billId) : null;
    const sourceBankId = String(req.body?.sourceBankId || '');
    const paymentMethod = String(req.body?.paymentMethod || 'UPI');
    const authMethod = req.body?.authMethod ? String(req.body.authMethod) : undefined;
    const authGrantId = req.body?.authGrantId ? String(req.body.authGrantId).trim() : '';

    // Check idempotency key FIRST so retries return the original result before checking/consuming authGrantId
    if (idempotencyKey) {
      const existing = db
        .prepare(`SELECT response_json FROM idempotency_keys WHERE key = ? AND user_id = ?`)
        .get(idempotencyKey, userId) as { response_json: string } | undefined;
      if (existing) {
        res.json({ ...JSON.parse(existing.response_json), state: buildClientState(db, userId) });
        return;
      }
    }

    const amountCheck = validateBillAmountInput(req.body?.amount);
    if (!category || !billerName || !amountCheck.valid || amountCheck.amountPaise === undefined || amountCheck.normalizedAmount === undefined) {
      res.status(400).json({
        error: amountCheck.error || 'Valid biller details and positive payment amount required.',
      });
      return;
    }

    const consumerCheck = validateConsumerIdentifier(category, rawConsumerNumber, cardId);
    if (!consumerCheck.valid) {
      res.status(400).json({ error: consumerCheck.error || 'Valid consumer or account identifier required.' });
      return;
    }

    let consumerNumber = rawConsumerNumber;
    if (category === 'Credit Card' && cardId) {
      const ownedCard = db
        .prepare(`SELECT last_four FROM credit_cards WHERE id = ? AND user_id = ?`)
        .get(cardId, userId) as { last_four: string } | undefined;
      if (!ownedCard) {
        res.status(404).json({ error: 'Selected linked credit card not found.' });
        return;
      }
      consumerNumber = `•••• ${ownedCard.last_four}`;
    }

    const billAmountPaise = amountCheck.amountPaise;
    const amount = amountCheck.normalizedAmount;
    const formattedBillAmount = amountCheck.formatted || formatPaiseINR(billAmountPaise);

    // Monthly Loan EMIs must be paid in full as a single payment (no partial payments)
    if (category === 'Loans') {
      const loanRow = (
        billId
          ? db
              .prepare(`SELECT id, bill_amount, status FROM utility_bills WHERE id = ? AND user_id = ?`)
              .get(billId, userId)
          : db
              .prepare(
                `SELECT id, bill_amount, status FROM utility_bills WHERE user_id = ? AND category = 'Loans' AND consumer_number = ? LIMIT 1`
              )
              .get(userId, consumerNumber)
      ) as { id: string; bill_amount: number; status: string } | undefined;

      if (loanRow) {
        if (loanRow.status === 'PAID') {
          res.status(400).json({ error: 'This EMI is already paid.' });
          return;
        }
        const expectedEmiPaise = storedRupeesToPaise(loanRow.bill_amount);
        if (billAmountPaise !== expectedEmiPaise) {
          res.status(400).json({
            error: `Monthly EMI must be paid in full (${formatPaiseINR(expectedEmiPaise)}) as a single payment.`,
          });
          return;
        }
      }
    }

    if (authMethod === 'biometric' && billAmountPaise > BIOMETRIC_PAYMENT_LIMIT_PAISE) {
      res.status(403).json({
        error: `Biometric authorization is available only for payments up to ₹${BIOMETRIC_PAYMENT_LIMIT_RUPEES.toLocaleString('en-IN')}. Please use your 4-digit MPIN.`,
        code: 'BIOMETRIC_LIMIT_EXCEEDED',
      });
      return;
    }

    if (!authGrantId) {
      res.status(403).json({ error: 'Payment authorization is required. Please authorize this payment to continue.' });
      return;
    }

    // Outcomes are strictly generated by the centralized server simulation engine (never client-selected)
    const simulated = generateSimulatedPaymentOutcome();

    const txResult = db.transaction(() => {
      const grant = db
        .prepare(`SELECT id, user_id, method, payment_kind, amount_paise, expires_at, used FROM payment_auth_grants WHERE id = ?`)
        .get(authGrantId) as
        | {
            id: string;
            user_id: string;
            method: string;
            payment_kind: string;
            amount_paise: number;
            expires_at: number;
            used: number;
          }
        | undefined;
      if (!grant || grant.user_id !== userId || grant.used || Date.now() > grant.expires_at) {
        return {
          httpStatus: 403,
          payload: { error: 'Payment authorization expired or invalid. Please re-authorize.' },
        };
      }
      if (grant.payment_kind !== 'bill') {
        return {
          httpStatus: 403,
          payload: { error: 'Payment authorization is not valid for bill, card, or loan payments.' },
        };
      }
      if (grant.amount_paise !== billAmountPaise) {
        return {
          httpStatus: 403,
          payload: { error: 'Payment amount does not match the authorized amount.' },
        };
      }
      if (grant.method === 'biometric' && billAmountPaise > BIOMETRIC_PAYMENT_LIMIT_PAISE) {
        return {
          httpStatus: 403,
          payload: { error: 'Biometric authorization cannot exceed ₹5,000.' },
        };
      }
      const consumed = db
        .prepare(`UPDATE payment_auth_grants SET used = 1 WHERE id = ? AND user_id = ? AND used = 0`)
        .run(grant.id, userId);
      if (consumed.changes !== 1) {
        return {
          httpStatus: 403,
          payload: { error: 'Payment authorization has already been used. Please re-authorize.' },
        };
      }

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

      const ledgerPaise = storedRupeesToPaise(bank.ledger_balance);
      const pendingPaise = storedRupeesToPaise(bank.pending_debits);
      const holdsPaise = storedRupeesToPaise(bank.applicable_holds);
      const availablePaise = Math.max(0, ledgerPaise - pendingPaise - holdsPaise);
      const now = Date.now();
      const refId = `BBPS${crypto.randomInt(100_000_000, 1_000_000_000)}`;
      const tsLabel = `Today, ${new Date(now).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Kolkata',
      })}`;
      const txnId = `txn-${crypto.randomUUID().slice(0, 8)}`;
      const sourceLabel = `${paymentMethod} · ${bank.bank_name} ${bank.masked_account}`;
      const kind = category === 'Credit Card' ? 'Card Bill' : category === 'Loans' ? 'Loan EMI' : 'Utility Bill';

      if (billAmountPaise > availablePaise) {
        const reason = `Insufficient available balance (${formatPaiseINR(availablePaise)} available for ${formattedBillAmount} in ${bank.bank_name}).`;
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
          simulated: true,
          demoTransaction: true,
          demoLabel: 'Demo transaction — simulated settlement, no real money moved.',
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
        const nextPendingRupees = paiseToRupeesNumber(pendingPaise + billAmountPaise);
        db.prepare(`UPDATE bank_accounts SET pending_debits = ? WHERE id = ?`).run(nextPendingRupees, bank.id);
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
          simulated: true,
          demoTransaction: true,
          demoLabel: 'Demo transaction — simulated settlement, no real money moved.',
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
      const rewardActivityType =
        category === 'Credit Card' ? 'card_bill' : category === 'Loans' ? 'loan_emi' : 'utility_bill';
      const coinResult = awardControlledCoins(db, {
        userId,
        activityType: rewardActivityType,
        amountRupees: amount,
        transactionId: txnId,
        description: `${category} payment · ${billerName}`,
      });
      const coinsEarned = coinResult.coinsAwarded;

      const nextLedgerRupees = paiseToRupeesNumber(ledgerPaise - billAmountPaise);
      db.prepare(`UPDATE bank_accounts SET ledger_balance = ? WHERE id = ?`).run(nextLedgerRupees, bank.id);

      if (cardId) {
        const card = db
          .prepare(`SELECT current_due, min_due FROM credit_cards WHERE id = ? AND user_id = ?`)
          .get(cardId, userId) as { current_due: number; min_due: number } | undefined;
        if (card) {
          const nextDuePaise = Math.max(0, storedRupeesToPaise(card.current_due) - billAmountPaise);
          const nextMinPaise = nextDuePaise === 0 ? 0 : Math.min(storedRupeesToPaise(card.min_due), nextDuePaise);
          db.prepare(`UPDATE credit_cards SET current_due = ?, min_due = ? WHERE id = ? AND user_id = ?`).run(
            paiseToRupeesNumber(nextDuePaise),
            paiseToRupeesNumber(nextMinPaise),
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
          const remPaise = Math.max(0, storedRupeesToPaise(billRow.bill_amount) - billAmountPaise);
          db.prepare(`UPDATE utility_bills SET bill_amount = ?, status = ?, paid_at = ? WHERE id = ? AND user_id = ?`).run(
            remPaise === 0 ? billRow.bill_amount : paiseToRupeesNumber(remPaise),
            remPaise === 0 ? 'PAID' : 'UNPAID',
            remPaise === 0 ? now : null,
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

      if (cashbackAmt > 0) {
        db.prepare(`UPDATE users SET cashback_balance = cashback_balance + ? WHERE id = ?`).run(cashbackAmt, userId);
      }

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
        rewardNote: coinResult.cappedReason,
        statusReason: simulated.reason,
        simulated: true,
        demoTransaction: true,
        demoLabel: 'Demo transaction — simulated settlement, no real money moved.',
        message:
          cashbackAmt > 0 && coinsEarned > 0
            ? `${simulated.reason} +₹${cashbackAmt} cashback & ${coinsEarned.toLocaleString('en-IN')} Coins credited.`
            : cashbackAmt > 0
            ? `${simulated.reason} +₹${cashbackAmt} cashback credited.`
            : coinsEarned > 0
            ? `${simulated.reason} +${coinsEarned.toLocaleString('en-IN')} Coins credited.`
            : coinResult.cappedReason
            ? `${simulated.reason} ${coinResult.cappedReason}`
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
          const txnPaise = storedRupeesToPaise(txn.amount);
          const nextDuePaise = Math.max(0, storedRupeesToPaise(card.current_due) - txnPaise);
          const nextMinPaise = nextDuePaise === 0 ? 0 : Math.min(storedRupeesToPaise(card.min_due), nextDuePaise);
          db.prepare(`UPDATE credit_cards SET current_due = ?, min_due = ? WHERE id = ?`).run(
            paiseToRupeesNumber(nextDuePaise),
            paiseToRupeesNumber(nextMinPaise),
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
      const pendingRewardActivity =
        txn.kind === 'Card Bill'
          ? 'card_bill'
          : txn.kind === 'Loan EMI'
          ? 'loan_emi'
          : txn.kind === 'Utility Bill'
          ? 'utility_bill'
          : cbEval.merchantId
          ? 'partner_merchant'
          : null;
      const coinResult = pendingRewardActivity
        ? awardControlledCoins(db, {
            userId,
            activityType: pendingRewardActivity,
            amountRupees: txn.amount,
            transactionId: txn.id,
            description: `Settled ${txn.kind} · ${txn.category}`,
          })
        : null;
      const coinsAmt = coinResult?.coinsAwarded ?? 0;

      db.prepare(
        `UPDATE transactions SET status = 'Success', coins_earned = ?, cashback_earned = ?, failure_reason = ?, settle_after = NULL WHERE id = ?`
      ).run(coinsAmt, cashbackAmt, reason, txn.id);
      if (cashbackAmt > 0) {
        db.prepare(`UPDATE users SET cashback_balance = cashback_balance + ? WHERE id = ?`).run(cashbackAmt, userId);
      }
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
  app.post('/api/payments/:txnId/check-status', authMiddleware, rateLimit(40, 60_000), (req: AuthedRequest, res) => {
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
        simulated: true,
        demoTransaction: true,
        demoLabel: 'Demo transaction — simulated settlement, no real money moved.',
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
        simulated: true,
        demoTransaction: true,
        demoLabel: 'Demo transaction — simulated settlement, no real money moved.',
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
    res.json({
      ...finalized,
      simulated: true,
      demoTransaction: true,
      demoLabel: 'Demo transaction — simulated settlement, no real money moved.',
      state: buildClientState(db, userId),
    });
  });

  // Fetch / lookup BBPS bill details dynamically
  app.post('/api/bills/fetch', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const category = String(req.body?.category || '').trim();
    const billerName = String(req.body?.billerName || '').trim();
    const consumerNumber = String(req.body?.consumerNumber || '').trim();

    if (category !== 'Credit Card') {
      const consumerCheck = validateConsumerIdentifier(category, consumerNumber);
      if (!consumerCheck.valid) {
        res.status(400).json({ error: consumerCheck.error || 'Enter a valid consumer or account identifier.' });
        return;
      }
    }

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

  app.post('/api/credit-score/refresh', authMiddleware, rateLimit(15, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const user = db.prepare(`SELECT cibil_score FROM users WHERE id = ? AND deleted_at IS NULL`).get(userId) as
      | { cibil_score: number }
      | undefined;
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const result = await fetchUserCreditScore({ userId, storedScore: user.cibil_score });
    if (result.source === 'live' && result.score !== user.cibil_score) {
      db.prepare(`UPDATE users SET cibil_score = ?, kyc_verified = ? WHERE id = ?`).run(
        result.score,
        result.score >= 750 ? 1 : 0,
        userId
      );
    }

    res.json({
      ok: true,
      score: result.score,
      source: result.source,
      refreshedAt: result.refreshedAt,
      message: result.message,
      state: buildClientState(db, userId),
    });
  });

  app.post('/api/credit-builder/toggle-goal', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const actionId = String(req.body?.goalId || req.body?.actionId || '').trim();
    const validHabit = CREDIT_BUILDER_HABITS.find((h) => h.id === actionId);
    if (!validHabit) {
      res.status(400).json({ error: 'Invalid Credit Builder activity.' });
      return;
    }
    const existing = db
      .prepare(`SELECT completed FROM credit_builder_actions WHERE user_id = ? AND action_id = ?`)
      .get(userId, actionId) as { completed: number } | undefined;
    const nextCompleted = existing ? (existing.completed ? 0 : 1) : 1;
    db.prepare(
      `INSERT INTO credit_builder_actions (user_id, action_id, completed, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(user_id, action_id) DO UPDATE SET completed = excluded.completed, updated_at = excluded.updated_at`
    ).run(userId, actionId, nextCompleted, Date.now());
    res.json({ ok: true, actionId, completed: Boolean(nextCompleted), state: buildClientState(db, userId) });
  });

  app.post('/api/rewards/spin', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const todayIso = getTodayIsoDate();

    const result = db.transaction(() => {
      const user = db
        .prepare(`SELECT last_spin_date FROM users WHERE id = ?`)
        .get(userId) as { last_spin_date: string | null } | undefined;
      if (!user) {
        return { ok: false, error: 'Account not found.' };
      }
      if (user.last_spin_date === todayIso) {
        return { ok: false, error: 'Daily spin already used. Come back tomorrow.' };
      }
      const now = Date.now();
      const spinRef = `spin:${userId}:${todayIso}`;
      const awarded = awardControlledCoins(db, {
        userId,
        activityType: 'promo_spin',
        amountRupees: 0,
        transactionId: spinRef,
        description: 'Daily Spin Wheel',
      });
      const chosenIdx = Math.min(awarded.outcomeIndex, REWARD_PROBABILITY_TABLE.length - 1);
      const label = awarded.coinsAwarded > 0 ? `${awarded.coinsAwarded} RUPYO Coins` : awarded.outcomeLabel;
      db.prepare(
        `UPDATE users SET spin_remaining = 0, last_spin_date = ?, last_reward_label = ? WHERE id = ?`
      ).run(todayIso, label, userId);
      db.prepare(
        `INSERT INTO reward_claims (id, user_id, reward_type, claim_date, outcome_label, coins_awarded, created_at)
         VALUES (?, ?, 'spin', ?, ?, ?, ?)`
      ).run(`rc-${crypto.randomUUID().slice(0, 8)}`, userId, todayIso, label, awarded.coinsAwarded, now);
      if (awarded.coinsAwarded > 0) {
        db.prepare(
          `INSERT INTO transactions (
            id, user_id, title, subtitle, kind, category, amount, direction, status,
            timestamp, created_at, reference_id, payment_source, coins_earned
          ) VALUES (?, ?, 'Spin Wheel Reward', ?, 'Reward', 'Rewards', ?, 'credit', 'Success', 'Just now', ?, ?, 'RUPYO Rewards', ?)`
        ).run(
          `txn-${crypto.randomUUID().slice(0, 8)}`,
          userId,
          `Daily Spin · ${label}`,
          awarded.coinsAwarded,
          now,
          `SPIN-${now.toString().slice(-6)}`,
          awarded.coinsAwarded
        );
      }
      return {
        ok: true,
        chosenIdx,
        rewardNote: awarded.cappedReason,
        prize: { id: REWARD_PROBABILITY_TABLE[chosenIdx]?.id || 'seg-0', label, coins: awarded.coinsAwarded },
      };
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
    const todayIso = getTodayIsoDate();

    const result = db.transaction(() => {
      const user = db
        .prepare(`SELECT last_scratch_date FROM users WHERE id = ?`)
        .get(userId) as { last_scratch_date: string | null } | undefined;
      if (!user) {
        return { ok: false, error: 'Account not found.' };
      }
      if (user.last_scratch_date === todayIso) {
        return { ok: false, error: 'Daily scratch card already claimed. Come back tomorrow.' };
      }
      const now = Date.now();
      const scratchRef = `scratch:${userId}:${todayIso}`;
      const awarded = awardControlledCoins(db, {
        userId,
        activityType: 'promo_scratch',
        amountRupees: 0,
        transactionId: scratchRef,
        description: 'Daily Scratch Card',
      });
      const label = awarded.coinsAwarded > 0 ? `${awarded.coinsAwarded} RUPYO Coins` : awarded.outcomeLabel;
      db.prepare(
        `UPDATE users SET scratch_available = 0, last_scratch_date = ?, last_reward_label = ? WHERE id = ?`
      ).run(todayIso, label, userId);
      db.prepare(
        `INSERT INTO reward_claims (id, user_id, reward_type, claim_date, outcome_label, coins_awarded, created_at)
         VALUES (?, ?, 'scratch', ?, ?, ?, ?)`
      ).run(`rc-${crypto.randomUUID().slice(0, 8)}`, userId, todayIso, label, awarded.coinsAwarded, now);
      if (awarded.coinsAwarded > 0) {
        db.prepare(
          `INSERT INTO transactions (
            id, user_id, title, subtitle, kind, category, amount, direction, status,
            timestamp, created_at, reference_id, payment_source, coins_earned
          ) VALUES (?, ?, 'Scratch Card Reward', ?, 'Reward', 'Rewards', ?, 'credit', 'Success', 'Just now', ?, ?, 'RUPYO Rewards', ?)`
        ).run(
          `txn-${crypto.randomUUID().slice(0, 8)}`,
          userId,
          `Daily Scratch · ${label}`,
          awarded.coinsAwarded,
          now,
          `SCR-${now.toString().slice(-6)}`,
          awarded.coinsAwarded
        );
      }
      return { ok: true, coins: awarded.coinsAwarded, label, rewardNote: awarded.cappedReason };
    })();

    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json({ ...result, state: buildClientState(db, userId) });
  });

  // ============================================================================
  // AUTOPAY MANDATES (MPIN-GATED, SIMULATED RECURRING MANAGEMENT)
  // ============================================================================
  app.get('/api/autopay', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const state = buildClientState(db, userId);
    res.json({
      mandates: state?.autopayMandates || [],
      executions: state?.autopayExecutions || [],
    });
  });

  app.post('/api/autopay', authMiddleware, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const mpin = String(req.body?.mpin || '');
    const check = verifyUserMpinWithLockout(db, userId, mpin, { allowDemoVaultPin: true });
    if (!check.ok) {
      res.status(check.statusCode).json({ error: check.error || 'Incorrect 4-digit MPIN.' });
      return;
    }

    const category = String(req.body?.category || '').trim();
    const billerName = String(req.body?.billerName || '').trim();
    const consumerNumber = String(req.body?.consumerNumber || '').trim();
    const bankAccountId = String(req.body?.bankAccountId || '').trim();
    const amount = Math.round(Number(req.body?.amount || 0));
    const maxAmount = Math.max(amount, Math.round(Number(req.body?.maxAmount || amount)));
    const frequency = String(req.body?.frequency || 'Monthly') as AutopayFrequency;
    const startDate = String(req.body?.startDate || getTodayIsoDate());
    const endDate = req.body?.endDate ? String(req.body.endDate) : null;

    if (!category || !billerName || !bankAccountId || amount <= 0) {
      res.status(400).json({ error: 'Complete all required Autopay mandate fields.' });
      return;
    }
    if (!AUTOPAY_FREQUENCIES.includes(frequency)) {
      res.status(400).json({ error: 'Select a valid payment frequency.' });
      return;
    }
    const bank = db
      .prepare(`SELECT id FROM bank_accounts WHERE id = ? AND user_id = ?`)
      .get(bankAccountId, userId);
    if (!bank) {
      res.status(404).json({ error: 'Selected linked bank account not found.' });
      return;
    }

    const now = Date.now();
    const mandateId = `ap-${crypto.randomUUID().slice(0, 8)}`;
    const nextRunDate = computeNextAutopayDate(startDate, frequency);
    db.transaction(() => {
      db.prepare(
        `INSERT INTO autopay_mandates (
          id, user_id, category, biller_name, consumer_number, bank_account_id,
          amount, max_amount, frequency, start_date, end_date, next_run_date,
          status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?)`
      ).run(
        mandateId,
        userId,
        category,
        billerName,
        consumerNumber,
        bankAccountId,
        amount,
        maxAmount,
        frequency,
        startDate,
        endDate,
        nextRunDate,
        now,
        now
      );
      db.prepare(
        `INSERT INTO autopay_executions (
          id, mandate_id, user_id, amount, status, run_date, reference_id, note, created_at
        ) VALUES (?, ?, ?, ?, 'Scheduled', ?, ?, 'Simulated mandate created — no live auto-debit enabled.', ?)`
      ).run(
        `apex-${crypto.randomUUID().slice(0, 8)}`,
        mandateId,
        userId,
        amount,
        nextRunDate,
        `MND-${now.toString().slice(-6)}`,
        now
      );
    })();

    res.json({ ok: true, mandateId, state: buildClientState(db, userId) });
  });

  app.post('/api/autopay/:id/status', authMiddleware, rateLimit(20, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const status = String(req.body?.status || '');
    const mpin = String(req.body?.mpin || '');

    if (!['Active', 'Paused', 'Cancelled'].includes(status)) {
      res.status(400).json({ error: 'Invalid mandate status.' });
      return;
    }
    const check = verifyUserMpinWithLockout(db, userId, mpin, { allowDemoVaultPin: true });
    if (!check.ok) {
      res.status(check.statusCode).json({ error: check.error || 'Incorrect 4-digit MPIN.' });
      return;
    }

    const mandate = db
      .prepare(`SELECT id, amount, next_run_date FROM autopay_mandates WHERE id = ? AND user_id = ?`)
      .get(req.params.id, userId) as { id: string; amount: number; next_run_date: string } | undefined;
    if (!mandate) {
      res.status(404).json({ error: 'Autopay mandate not found.' });
      return;
    }

    const now = Date.now();
    db.transaction(() => {
      db.prepare(`UPDATE autopay_mandates SET status = ?, updated_at = ? WHERE id = ? AND user_id = ?`).run(
        status,
        now,
        mandate.id,
        userId
      );
      db.prepare(
        `INSERT INTO autopay_executions (
          id, mandate_id, user_id, amount, status, run_date, reference_id, note, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        `apex-${crypto.randomUUID().slice(0, 8)}`,
        mandate.id,
        userId,
        mandate.amount,
        status,
        mandate.next_run_date,
        `MND-${now.toString().slice(-6)}`,
        `Mandate updated to ${status} (simulated).`,
        now
      );
    })();

    res.json({ ok: true, state: buildClientState(db, userId) });
  });

  // ============================================================================
  // LOAN APPLICATIONS (INDICATIVE WORKFLOW WITH EXACT AMORTISATION)
  // ============================================================================
  app.get('/api/loans/applications', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const state = buildClientState(db, req.userId!);
    res.json({ applications: state?.loanApplications || [] });
  });

  app.post('/api/loans/applications', authMiddleware, rateLimit(15, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const offerId = String(req.body?.offerId || '');
    const applicantName = String(req.body?.applicantName || '').trim();
    const employmentType = String(req.body?.employmentType || 'Salaried').trim();
    const monthlyIncome = Math.round(Number(req.body?.monthlyIncome || 0));
    const requestedAmount = Math.round(Number(req.body?.requestedAmount || 0));
    const tenureMonths = Math.round(Number(req.body?.tenureMonths || 0));
    const consentAccepted = Boolean(req.body?.consentAccepted);

    const offer = LOAN_OFFER_TEMPLATES.find((o) => o.id === offerId);
    if (!offer) {
      res.status(404).json({ error: 'Selected loan offer not found.' });
      return;
    }
    if (applicantName.length < 2 || monthlyIncome < 10000) {
      res.status(400).json({ error: 'Enter applicant name and monthly income (minimum ₹10,000).' });
      return;
    }
    if (requestedAmount < offer.minAmount || requestedAmount > offer.maxAmount) {
      res.status(400).json({
        error: `Requested amount must be between ₹${offer.minAmount.toLocaleString('en-IN')} and ₹${offer.maxAmount.toLocaleString('en-IN')}.`,
      });
      return;
    }
    if (!offer.tenureOptions.includes(tenureMonths)) {
      res.status(400).json({ error: 'Select one of the available loan tenures.' });
      return;
    }
    if (!consentAccepted) {
      res.status(400).json({ error: 'Please accept the simulated soft-eligibility enquiry consent.' });
      return;
    }

    const user = db.prepare(`SELECT cibil_score FROM users WHERE id = ?`).get(userId) as
      | { cibil_score: number }
      | undefined;
    const score = user?.cibil_score ?? 750;
    const calc = calculateAmortization(requestedAmount, offer.indicativeRate, tenureMonths);
    const startIso = addDaysIso(getTodayIsoDate(), 30);
    const schedule = buildRepaymentSchedule(requestedAmount, offer.indicativeRate, tenureMonths, startIso, 12);
    const now = Date.now();
    const id = `loanapp-${crypto.randomUUID().slice(0, 8)}`;

    db.prepare(
      `INSERT INTO loan_applications (
        id, user_id, offer_id, lender, category, applicant_name, employment_type, monthly_income,
        requested_amount, tenure_months, indicative_rate, monthly_emi, total_interest, total_repayment,
        outstanding_principal, repayment_start_date, next_instalment_date, schedule_json,
        consent_accepted, enquiry_type, status, decision_note, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'simulated_soft', 'Submitted', ?, ?, ?)`
    ).run(
      id,
      userId,
      offer.id,
      offer.lender,
      offer.category,
      applicantName,
      employmentType,
      monthlyIncome,
      requestedAmount,
      tenureMonths,
      offer.indicativeRate,
      calc.monthlyEmi,
      calc.totalInterest,
      calc.totalRepayment,
      requestedAmount,
      startIso,
      startIso,
      JSON.stringify(schedule),
      `Simulated soft enquiry recorded against indicative score ${score}. No real bureau hard enquiry performed.`,
      now,
      now
    );

    res.json({ ok: true, applicationId: id, status: 'Submitted', state: buildClientState(db, userId) });
  });

  app.post('/api/loans/applications/:id/advance', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const row = db
      .prepare(`SELECT * FROM loan_applications WHERE id = ? AND user_id = ?`)
      .get(req.params.id, userId) as any;
    if (!row) {
      res.status(404).json({ error: 'Loan application not found.' });
      return;
    }

    const user = db.prepare(`SELECT cibil_score FROM users WHERE id = ?`).get(userId) as { cibil_score: number } | undefined;
    const score = user?.cibil_score ?? 750;
    const offer = LOAN_OFFER_TEMPLATES.find((o) => o.id === row.offer_id);
    const minScore = offer?.minScore ?? 700;
    const emiAffordable = row.monthly_emi <= row.monthly_income * 0.55;
    const now = Date.now();

    let nextStatus = row.status;
    let note = row.decision_note;

    if (row.status === 'Submitted') {
      nextStatus = 'Under Review';
      note = 'Indicative eligibility review in progress (simulated).';
    } else if (row.status === 'Under Review') {
      if (score >= minScore && emiAffordable) {
        nextStatus = 'Approved – Indicative';
        note = `Approved – Indicative based on score ${score} and income profile. Not an actual lender sanction.`;
      } else {
        nextStatus = 'Rejected – Indicative';
        note =
          score < minScore
            ? `Indicative threshold requires score ${minScore}+ (current indicative score: ${score}).`
            : 'Estimated monthly EMI exceeds 55% of stated monthly income.';
      }
    }

    db.prepare(`UPDATE loan_applications SET status = ?, decision_note = ?, updated_at = ? WHERE id = ? AND user_id = ?`).run(
      nextStatus,
      note,
      now,
      row.id,
      userId
    );
    res.json({ ok: true, status: nextStatus, decisionNote: note, state: buildClientState(db, userId) });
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
      const redeemTxnId = `txn-${crypto.randomUUID().slice(0, 8)}`;
      db.prepare(`UPDATE users SET rewards_balance = rewards_balance - ? WHERE id = ?`).run(voucher.coin_cost, userId);
      db.prepare(`UPDATE vouchers SET redeemed = 1 WHERE id = ?`).run(voucher.id);
      recordCoinRedemption(db, {
        userId,
        coins: voucher.coin_cost,
        description: `Redeemed ${voucher.brand} Voucher`,
        transactionId: redeemTxnId,
      });
      db.prepare(
        `INSERT INTO transactions (
          id, user_id, title, subtitle, kind, category, amount, direction, status,
          timestamp, created_at, reference_id, payment_source
        ) VALUES (?, ?, ?, ?, 'Reward', ?, ?, 'debit', 'Success', 'Just now', ?, ?, 'RUPYO Coins')`
      ).run(
        redeemTxnId,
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
      .prepare(`SELECT mobile FROM users WHERE id = ? AND deleted_at IS NULL`)
      .get(userId) as { mobile: string } | undefined;

    if (!user) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    if (!isDemoVaultAccount(user.mobile)) {
      res.status(403).json({ error: 'Account reset is available only for the Demo Vault sandbox account.' });
      return;
    }

    resetDemoVaultAccount(db, { preserveSessions: false });
    const newToken = createAuthSession(db, userId, req);
    res.json({ token: newToken, state: buildClientState(db, userId) });
  });

  // ============================================================================
  // SERVER-SIDE EMAIL DELIVERY FOR CREDIT REPORTS & DATA EXPORTS
  // ============================================================================
  app.post('/api/reports/email', authMiddleware, rateLimit(8, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const docType: ExportDocType = req.body?.docType === 'data-export' ? 'data-export' : 'credit-report';
    const bureauInput = String(req.body?.bureau || 'CIBIL');
    const allowedBureaus = ['CIBIL', 'Experian', 'Equifax', 'CRIF High Mark'];
    const selectedBureau = allowedBureaus.includes(bureauInput) ? bureauInput : 'CIBIL';

    const user = db
      .prepare(
        `SELECT id, email, email_verified, full_name, mobile, pan_masked, kyc_verified, member_since, cibil_score
         FROM users WHERE id = ? AND deleted_at IS NULL`
      )
      .get(userId) as
      | {
          id: string;
          email: string;
          email_verified: number;
          full_name: string;
          mobile: string;
          pan_masked: string;
          kyc_verified: number;
          member_since: string;
          cibil_score: number;
        }
      | undefined;

    if (!user) {
      res.status(404).json({ sent: false, error: 'Account not found.' });
      return;
    }

    if (!user.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user.email) || !user.email_verified) {
      res.status(400).json({
        sent: false,
        needsEmailVerification: true,
        maskedEmail: user.email ? maskEmailForDisplay(user.email) : '',
        error: 'Please add and verify your email address before requesting this report.',
      });
      return;
    }

    const state = buildClientState(db, userId);
    if (!state) {
      res.status(404).json({ sent: false, error: 'Account state unavailable.' });
      return;
    }

    const generatedAt = new Date().toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'Asia/Kolkata',
    });
    const baseUrl = (process.env.APP_URL || `${req.protocol}://${req.get('host') || 'localhost:3000'}`).replace(/\/$/, '');

    if (docType === 'credit-report') {
      const score = resolveUserCreditScore(user.id, user.cibil_score);
      const bureauProvider = getCreditBureauProvider();
      const report = state.bureauReports[selectedBureau as keyof typeof state.bureauReports] || state.bureauReports.CIBIL;
      const htmlBodyWithoutUrl = buildCreditReportHtml({
        fullName: user.full_name,
        bureau: selectedBureau,
        score,
        rating: report.rating,
        utilizationPct: report.factors.creditUtilization.pct,
        onTimeStatus: report.factors.paymentHistory.value,
        sourceMode: bureauProvider.mode,
        generatedAt,
      });

      const { rawToken, expiresAt } = createTemporaryDocumentExport(db, {
        userId,
        docType,
        filename: `rupyo-${selectedBureau.toLowerCase().replace(/\s+/g, '-')}-summary.html`,
        contentType: 'text/html; charset=utf-8',
        payloadText: htmlBodyWithoutUrl,
      });
      const downloadUrl = `${baseUrl}/api/reports/download/${rawToken}`;
      const htmlBody = buildCreditReportHtml({
        fullName: user.full_name,
        bureau: selectedBureau,
        score,
        rating: report.rating,
        utilizationPct: report.factors.creditUtilization.pct,
        onTimeStatus: report.factors.paymentHistory.value,
        sourceMode: bureauProvider.mode,
        generatedAt,
        downloadUrl,
      });
      const textBody = [
        `RUPYO ${selectedBureau} Credit Summary`,
        `Prepared for: ${user.full_name} (${generatedAt})`,
        `${bureauProvider.mode === 'live' ? 'Credit Score' : 'Indicative Demo Score'}: ${score} / 900 (${report.rating})`,
        `Utilization: ${report.factors.creditUtilization.pct}%`,
        `Single-use link (expires in 15 min): ${downloadUrl}`,
      ].join('\n');

      const result = await sendDocumentEmail({
        toEmail: user.email,
        subject: `Your RUPYO ${selectedBureau} Credit Summary`,
        htmlBody,
        textBody,
        attachmentFilename: `rupyo-${selectedBureau.toLowerCase().replace(/\s+/g, '-')}-summary.html`,
        attachmentContent: htmlBodyWithoutUrl,
        attachmentMimeType: 'text/html',
      });
      res.status(result.statusCode).json({
        sent: result.sent,
        providerConfigured: result.providerConfigured,
        maskedEmail: result.maskedEmail,
        docType,
        expiresAt: result.sent ? expiresAt : undefined,
        message: result.message,
      });
      return;
    }

    // Safe JSON personal data archive (never includes raw PAN, CVV, full card number, MPIN hash, OTP, or tokens)
    const maskedMobile = user.mobile.length >= 4 ? `••••••${user.mobile.slice(-4)}` : '••••';
    const supportTickets = db
      .prepare(
        `SELECT id, category, status, created_at, updated_at
         FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC`
      )
      .all(userId) as Array<any>;

    const archiveJson = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        disclosure:
          'Safe member data archive. Full PAN, full card numbers, CVVs, MPIN hashes, OTPs, and session tokens are never included.',
        account: {
          id: state.userProfile.id,
          fullName: state.userProfile.fullName,
          email: state.userProfile.email,
          emailVerificationStatus: state.userProfile.emailVerificationStatus,
          maskedMobile,
          maskedPan: state.userProfile.pan,
          kycVerified: state.userProfile.kycVerified,
          memberSince: state.userProfile.memberSince,
          cibilScoreSource: state.creditScoreSource,
          cibilScore: state.userProfile.cibilScore,
          preferredLanguage: state.language,
          themeMode: state.themeMode,
        },
        consentPreferences: state.consentPreferences,
        consentHistory: state.consentHistory || [],
        notificationPreferences: state.notificationPreferences,
        linkedCards: state.linkedCards.map((c) => ({
          bankName: c.bankName,
          cardName: c.cardName,
          network: c.network,
          lastFour: c.lastFour,
          creditLimit: c.creditLimit,
          currentDue: c.currentDue,
          dueDate: c.dueDate,
          autopayEnabled: c.autopayEnabled,
          cardFrozen: c.cardFrozen,
        })),
        bankAccounts: state.bankAccounts.map((b) => ({
          bankName: b.bankName,
          nickname: b.nickname,
          maskedAccount: b.maskedAccount,
          ifsc: b.ifsc,
          vpa: b.vpa,
          accountType: b.accountType,
          isPrimary: b.isPrimary,
          verificationStatus: b.verificationStatus,
        })),
        utilityBills: state.utilityBills,
        transactions: state.transactions,
        rewardLedger: state.coinRewardSummary?.recentLedger || [],
        autopayMandates: state.autopayMandates,
        loanApplications: state.loanApplications,
        supportTickets: supportTickets.map((t) => ({
          id: t.id,
          category: t.category,
          status: t.status,
          createdAt: t.created_at,
          updatedAt: t.updated_at,
        })),
      },
      null,
      2
    );

    const { rawToken, expiresAt } = createTemporaryDocumentExport(db, {
      userId,
      docType: 'data-export',
      filename: 'rupyo-my-data.json',
      contentType: 'application/json; charset=utf-8',
      payloadText: archiveJson,
    });
    const downloadUrl = `${baseUrl}/api/reports/download/${rawToken}`;
    const htmlBody = `<!DOCTYPE html><html lang="en"><body style="margin:0;padding:24px;background:#0f0f10;color:#f5f3ef;font-family:Inter,Arial,sans-serif;"><div style="max-width:560px;margin:0 auto;background:#19191b;border:1px solid #2e2a21;border-radius:16px;padding:28px;"><p style="margin:0 0 6px;font-size:11px;letter-spacing:0.14em;color:#d6c28a;text-transform:uppercase;">RUPYO</p><h1 style="margin:0 0 8px;font-size:22px;">Your RUPYO Data Export</h1><p style="margin:0 0 18px;font-size:13px;color:#a5a097;">Generated on ${generatedAt}. Your safe JSON archive is attached to this email.</p><p style="margin:0 0 18px;"><a href="${downloadUrl}" style="display:inline-block;padding:12px 20px;background:#d6c28a;color:#121213;text-decoration:none;border-radius:10px;font-weight:600;font-size:13px;">Download Copy (Single-use · 15 min)</a></p><p style="margin:0;font-size:11px;color:#8c877f;">Full PAN, card numbers, CVVs, MPIN hashes, OTPs, and session tokens are never included.</p></div></body></html>`;
    const textBody = `Your RUPYO Data Export (${generatedAt}) is attached. Single-use link (expires in 15 min): ${downloadUrl}`;

    const result = await sendDocumentEmail({
      toEmail: user.email,
      subject: 'Your RUPYO Account Data Export',
      htmlBody,
      textBody,
      attachmentFilename: 'rupyo-my-data.json',
      attachmentContent: archiveJson,
      attachmentMimeType: 'application/json',
    });
    res.status(result.statusCode).json({
      sent: result.sent,
      providerConfigured: result.providerConfigured,
      maskedEmail: result.maskedEmail,
      docType,
      expiresAt: result.sent ? expiresAt : undefined,
      message: result.message,
    });
  });

  app.get('/api/reports/download/:token', (req, res) => {
    const db = (req as AuthedRequest).db || getDb();
    const out = consumeTemporaryDocumentExport(db, String(req.params.token || ''));
    if (!out.ok) {
      res.status(410).json({ error: out.error });
      return;
    }
    res.setHeader('Content-Type', out.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${out.filename}"`);
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(out.payloadText);
  });

  // ============================================================================
  // ACCOUNT DATA EXPORT & RETENTION-SAFE ACCOUNT DELETION
  // ============================================================================
  app.get('/api/account/export', authMiddleware, rateLimit(10, 60_000), (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const state = buildClientState(db, userId);
    if (!state) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }

    const supportTickets = db
      .prepare(
        `SELECT id, category, status, transaction_refs_json, escalation_note, created_at, updated_at
         FROM support_tickets
         WHERE user_id = ?
         ORDER BY created_at DESC`
      )
      .all(userId) as Array<any>;

    const maskedMobile =
      state.userProfile.mobile.length >= 4
        ? `••••••${state.userProfile.mobile.slice(-4)}`
        : '••••';

    const payload = {
      exportedAt: new Date().toISOString(),
      disclosure:
        'Safe member data archive. Full PAN, full card numbers, CVVs, MPIN hashes, OTPs, and session tokens are never included.',
      account: {
        id: state.userProfile.id,
        fullName: state.userProfile.fullName,
        email: state.userProfile.email,
        emailVerificationStatus: state.userProfile.emailVerificationStatus,
        maskedMobile,
        maskedPan: state.userProfile.pan,
        kycVerified: state.userProfile.kycVerified,
        memberSince: state.userProfile.memberSince,
        cibilScoreSimulated: state.userProfile.cibilScore,
        preferredLanguage: state.language,
        themeMode: state.themeMode,
      },
      consentPreferences: state.consentPreferences,
      notificationPreferences: state.notificationPreferences,
      linkedCards: state.linkedCards.map((c) => ({
        bankName: c.bankName,
        cardName: c.cardName,
        network: c.network,
        lastFour: c.lastFour,
        creditLimit: c.creditLimit,
        currentDue: c.currentDue,
        dueDate: c.dueDate,
        autopayEnabled: c.autopayEnabled,
        cardFrozen: c.cardFrozen,
      })),
      bankAccounts: state.bankAccounts.map((b) => ({
        bankName: b.bankName,
        nickname: b.nickname,
        maskedAccount: b.maskedAccount,
        ifsc: b.ifsc,
        vpa: b.vpa,
        accountType: b.accountType,
        isPrimary: b.isPrimary,
        verificationStatus: b.verificationStatus,
      })),
      utilityBills: state.utilityBills,
      transactions: state.transactions,
      autopayMandates: state.autopayMandates,
      loanApplications: state.loanApplications,
      supportTickets: supportTickets.map((t) => ({
        id: t.id,
        category: t.category,
        status: t.status,
        createdAt: t.created_at,
        updatedAt: t.updated_at,
      })),
    };

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', 'attachment; filename="rupyo-my-data.json"');
    res.json(payload);
  });

  app.delete('/api/account', authMiddleware, rateLimit(10, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const mpin = String(req.body?.mpin || '');
    const confirmation = String(req.body?.confirmation || '').trim();

    if (confirmation !== 'DELETE') {
      res.status(400).json({ error: 'Type DELETE in uppercase to confirm account deletion.' });
      return;
    }

    const user = db
      .prepare(`SELECT id, mobile, deleted_at FROM users WHERE id = ?`)
      .get(userId) as { id: string; mobile: string; deleted_at: number | null } | undefined;

    if (!user || user.deleted_at) {
      res.status(404).json({ error: 'Account not found or already deleted.' });
      return;
    }

    if (isDemoModeEnabled() && user.mobile === '9820451930') {
      res.status(403).json({
        error: 'The shared Demo Vault account cannot be deleted. Test deletion with a newly registered account.',
      });
      return;
    }

    const mpinCheck = verifyUserMpinWithLockout(db, userId, mpin, { allowDemoVaultPin: false });
    if (!mpinCheck.ok) {
      res.status(mpinCheck.statusCode).json({ error: mpinCheck.error || 'Incorrect 4-digit MPIN.' });
      return;
    }

    const now = Date.now();
    const anonTag = crypto.randomBytes(6).toString('hex');
    const realMobile = user.mobile;

    const result = db.transaction(() => {
      // 1. Revoke all active sessions & clear session tokens
      db.prepare(
        `UPDATE auth_sessions SET revoked = 1, token_hash = ? || '-' || id WHERE user_id = ?`
      ).run(`revoked-${anonTag}`, userId);

      // 2. Invalidate any outstanding payment authorisation grants and MPIN tickets
      db.prepare(`UPDATE payment_auth_grants SET used = 1 WHERE user_id = ?`).run(userId);
      db.prepare(`UPDATE mpin_change_tickets SET used = 1 WHERE user_id = ?`).run(userId);

      // 3. Delete any pending OTP sessions for this mobile number
      db.prepare(`DELETE FROM otp_sessions WHERE mobile = ?`).run(realMobile);

      // 4. Cancel active or paused autopay mandates cleanly
      const mandateRes = db
        .prepare(
          `UPDATE autopay_mandates
           SET status = 'Cancelled', consumer_number = '', updated_at = ?
           WHERE user_id = ? AND status != 'Cancelled'`
        )
        .run(now, userId);

      // 5. Anonymise personal fields in retained records while keeping ledger/audit rows intact
      db.prepare(
        `UPDATE users
         SET mobile = ?,
             full_name = 'Deleted Member',
             email = ?,
             pan_encrypted = 'ANONYMISED',
             pan_masked = '••••••',
             avatar_data = NULL,
             mpin_hash = ?,
             biometric_enabled = 0,
             webauthn_cred_id = NULL,
             email_verified = 0,
             email_verification_pending = 0,
             consent_json = '{}',
             notification_prefs_json = '{}',
             deleted_at = ?
         WHERE id = ?`
      ).run(
        `deleted_${anonTag}`,
        `deleted+${anonTag}@anonymised.invalid`,
        `DELETED:${crypto.randomBytes(16).toString('hex')}`,
        now,
        userId
      );

      db.prepare(`UPDATE credit_cards SET holder_name = 'Deleted Member', full_number_encrypted = 'ANONYMISED', cvv_encrypted = 'ANONYMISED' WHERE user_id = ?`).run(userId);
      db.prepare(`UPDATE utility_bills SET customer_name = 'Deleted Member' WHERE user_id = ?`).run(userId);
      db.prepare(`UPDATE loan_applications SET applicant_name = 'Deleted Member' WHERE user_id = ?`).run(userId);
      db.prepare(`DELETE FROM notifications WHERE user_id = ?`).run(userId);
      db.prepare(`DELETE FROM recent_payees WHERE user_id = ?`).run(userId);

      // Redact user free-text message bodies while keeping support ticket metadata for grievance audit trail
      db.prepare(
        `UPDATE support_messages
         SET body = '[Redacted upon account deletion]'
         WHERE sender = 'user' AND ticket_id IN (SELECT id FROM support_tickets WHERE user_id = ?)`
      ).run(userId);

      return { mandatesCancelledCount: mandateRes.changes };
    })();

    await flushServerlessDbSnapshot();

    res.json({
      ok: true,
      summary: {
        personalDataRemoved: true,
        sessionsRevoked: true,
        mandatesCancelledCount: result.mandatesCancelledCount,
        retainedRecordsNote:
          'Personal details, sessions, and active mandates have been removed or cancelled. Anonymised transaction, payment, loan, and grievance records are retained where required for legal and audit purposes.',
      },
    });
  });

  // ============================================================================
  // TIER-1 CUSTOMER SUPPORT TICKETS, REDACTED CHAT & TIER-2 ESCALATION
  // ============================================================================
  function formatSupportTicketRow(
    db: Database.Database,
    row: {
      id: string;
      category: string;
      status: string;
      transaction_refs_json: string;
      escalation_note: string | null;
      created_at: number;
      updated_at: number;
    }
  ) {
    const countRow = db
      .prepare(`SELECT COUNT(*) AS cnt FROM support_messages WHERE ticket_id = ?`)
      .get(row.id) as { cnt: number };
    let transactionRefs: string[] = [];
    try {
      transactionRefs = JSON.parse(row.transaction_refs_json || '[]');
    } catch {
      transactionRefs = [];
    }
    return {
      id: row.id,
      category: row.category,
      status: row.status as 'Open' | 'Escalated' | 'Resolved',
      transactionRefs,
      escalationNote: row.escalation_note || undefined,
      messageCount: countRow.cnt,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function loadSupportMessages(db: Database.Database, ticketId: string): SupportMessageRecord[] {
    const rows = db
      .prepare(
        `SELECT id, sender, body, engine, redacted_types_json, created_at
         FROM support_messages
         WHERE ticket_id = ?
         ORDER BY created_at ASC, rowid ASC`
      )
      .all(ticketId) as Array<{
      id: string;
      sender: 'user' | 'assistant' | 'system';
      body: string;
      engine: 'gemini' | 'guided_fallback' | null;
      redacted_types_json: string;
      created_at: number;
    }>;

    return rows.map((m) => {
      let redactedTypes: string[] = [];
      try {
        redactedTypes = JSON.parse(m.redacted_types_json || '[]');
      } catch {
        redactedTypes = [];
      }
      return {
        id: m.id,
        sender: m.sender,
        body: m.body,
        engine: m.engine,
        redactedTypes,
        createdAt: m.created_at,
      };
    });
  }

  app.get('/api/support/tickets', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const rows = db
      .prepare(
        `SELECT id, category, status, transaction_refs_json, escalation_note, created_at, updated_at
         FROM support_tickets
         WHERE user_id = ?
         ORDER BY updated_at DESC`
      )
      .all(req.userId) as Array<{
      id: string;
      category: string;
      status: string;
      transaction_refs_json: string;
      escalation_note: string | null;
      created_at: number;
      updated_at: number;
    }>;

    res.json({ tickets: rows.map((r) => formatSupportTicketRow(db, r)) });
  });

  app.post('/api/support/tickets', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const forceNew = Boolean(req.body?.forceNew);

    if (!forceNew) {
      const existing = db
        .prepare(
          `SELECT id, category, status, transaction_refs_json, escalation_note, created_at, updated_at
           FROM support_tickets
           WHERE user_id = ? AND status = 'Open'
           ORDER BY updated_at DESC
           LIMIT 1`
        )
        .get(userId) as
        | {
            id: string;
            category: string;
            status: string;
            transaction_refs_json: string;
            escalation_note: string | null;
            created_at: number;
            updated_at: number;
          }
        | undefined;
      if (existing) {
        res.json({
          ticket: formatSupportTicketRow(db, existing),
          messages: loadSupportMessages(db, existing.id),
        });
        return;
      }
    }

    const ticketId = `SUP-${crypto.randomInt(100000, 999999)}`;
    const now = Date.now();
    const welcomeId = `msg-${crypto.randomUUID().slice(0, 8)}`;

    db.transaction(() => {
      db.prepare(
        `INSERT INTO support_tickets (id, user_id, category, status, transaction_refs_json, created_at, updated_at)
         VALUES (?, ?, 'General Support', 'Open', '[]', ?, ?)`
      ).run(ticketId, userId, now, now);
      db.prepare(
        `INSERT INTO support_messages (id, ticket_id, sender, body, engine, redacted_types_json, created_at)
         VALUES (?, ?, 'system', ?, NULL, '[]', ?)`
      ).run(welcomeId, ticketId, SUPPORT_WELCOME_MESSAGE, now);
    })();

    const created = db
      .prepare(
        `SELECT id, category, status, transaction_refs_json, escalation_note, created_at, updated_at
         FROM support_tickets WHERE id = ?`
      )
      .get(ticketId) as {
      id: string;
      category: string;
      status: string;
      transaction_refs_json: string;
      escalation_note: string | null;
      created_at: number;
      updated_at: number;
    };

    res.status(201).json({
      ticket: formatSupportTicketRow(db, created),
      messages: loadSupportMessages(db, ticketId),
    });
  });

  app.get('/api/support/tickets/:ticketId', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const ticket = db
      .prepare(
        `SELECT id, category, status, transaction_refs_json, escalation_note, created_at, updated_at
         FROM support_tickets WHERE id = ? AND user_id = ?`
      )
      .get(req.params.ticketId, req.userId) as
      | {
          id: string;
          category: string;
          status: string;
          transaction_refs_json: string;
          escalation_note: string | null;
          created_at: number;
          updated_at: number;
        }
      | undefined;

    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }

    res.json({
      ticket: formatSupportTicketRow(db, ticket),
      messages: loadSupportMessages(db, ticket.id),
    });
  });

  app.post('/api/support/tickets/:ticketId/messages', authMiddleware, rateLimit(30, 60_000), async (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const rawBody = String(req.body?.message || '').trim();

    if (!rawBody || rawBody.length > 1000) {
      res.status(400).json({ error: 'Enter a message between 1 and 1000 characters.' });
      return;
    }

    const ticket = db
      .prepare(
        `SELECT id, category, status, transaction_refs_json, escalation_note, created_at, updated_at
         FROM support_tickets WHERE id = ? AND user_id = ?`
      )
      .get(req.params.ticketId, userId) as
      | {
          id: string;
          category: string;
          status: string;
          transaction_refs_json: string;
          escalation_note: string | null;
          created_at: number;
          updated_at: number;
        }
      | undefined;

    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }

    // Automatic server-side redaction BEFORE storing or forwarding to Gemini
    const { redactedText, redactedTypes } = redactSensitiveText(rawBody);
    const history = loadSupportMessages(db, ticket.id);
    const now = Date.now();
    const userMsgId = `msg-${crypto.randomUUID().slice(0, 8)}`;

    db.prepare(
      `INSERT INTO support_messages (id, ticket_id, sender, body, engine, redacted_types_json, created_at)
       VALUES (?, ?, 'user', ?, NULL, ?, ?)`
    ).run(userMsgId, ticket.id, redactedText, JSON.stringify(redactedTypes), now);

    const aiReply = await generateSupportReply({
      db,
      userId,
      ticketId: ticket.id,
      previousCategory: ticket.category,
      history,
      redactedUserMessage: redactedText,
    });

    const assistantMsgId = `msg-${crypto.randomUUID().slice(0, 8)}`;
    const replyTime = Date.now();

    let existingRefs: string[] = [];
    try {
      existingRefs = JSON.parse(ticket.transaction_refs_json || '[]');
    } catch {
      existingRefs = [];
    }
    const mergedRefs = Array.from(new Set([...existingRefs, ...aiReply.referencedTxnIds])).slice(0, 10);

    db.transaction(() => {
      db.prepare(
        `INSERT INTO support_messages (id, ticket_id, sender, body, engine, redacted_types_json, created_at)
         VALUES (?, ?, 'assistant', ?, ?, '[]', ?)`
      ).run(assistantMsgId, ticket.id, aiReply.reply, aiReply.engine, replyTime);

      db.prepare(
        `UPDATE support_tickets SET category = ?, transaction_refs_json = ?, updated_at = ? WHERE id = ?`
      ).run(aiReply.category, JSON.stringify(mergedRefs), replyTime, ticket.id);
    })();

    const updatedTicket = db
      .prepare(
        `SELECT id, category, status, transaction_refs_json, escalation_note, created_at, updated_at
         FROM support_tickets WHERE id = ?`
      )
      .get(ticket.id) as {
      id: string;
      category: string;
      status: string;
      transaction_refs_json: string;
      escalation_note: string | null;
      created_at: number;
      updated_at: number;
    };

    res.json({
      ticket: formatSupportTicketRow(db, updatedTicket),
      userMessage: {
        id: userMsgId,
        sender: 'user',
        body: redactedText,
        redactedTypes,
        createdAt: now,
      },
      assistantMessage: {
        id: assistantMsgId,
        sender: 'assistant',
        body: aiReply.reply,
        engine: aiReply.engine,
        redactedTypes: [],
        createdAt: replyTime,
      },
      needsEscalation: aiReply.needsEscalation,
      escalationPrompt: aiReply.needsEscalation ? SUPPORT_ESCALATION_PROMPT : undefined,
      redactedTypes,
    });
  });

  app.get('/api/support/config', authMiddleware, (_req: AuthedRequest, res) => {
    const supportEmail = (process.env.SUPPORT_EMAIL || '').trim();
    res.json({
      supportEmailConfigured: Boolean(supportEmail),
      supportEmail: supportEmail || null,
    });
  });

  app.post('/api/support/tickets/:ticketId/escalate', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    const userId = req.userId!;
    const ticket = db
      .prepare(
        `SELECT id, category, status, transaction_refs_json, escalation_note, created_at, updated_at
         FROM support_tickets WHERE id = ? AND user_id = ?`
      )
      .get(req.params.ticketId, userId) as
      | {
          id: string;
          category: string;
          status: string;
          transaction_refs_json: string;
          escalation_note: string | null;
          created_at: number;
          updated_at: number;
        }
      | undefined;

    if (!ticket) {
      res.status(404).json({ error: 'Support ticket not found.' });
      return;
    }

    const supportEmail = (process.env.SUPPORT_EMAIL || '').trim();
    const now = Date.now();
    const note = supportEmail
      ? 'Your issue has been forwarded for Tier-2 assistance. You can also contact our support team at the email address below using your ticket ID.'
      : 'Your issue has been forwarded for Tier-2 assistance. Direct support email contact details are currently unavailable.';

    if (ticket.status !== 'Escalated') {
      db.transaction(() => {
        db.prepare(
          `UPDATE support_tickets SET status = 'Escalated', escalation_note = ?, updated_at = ? WHERE id = ?`
        ).run(note, now, ticket.id);
        db.prepare(
          `INSERT INTO support_messages (id, ticket_id, sender, body, engine, redacted_types_json, created_at)
           VALUES (?, ?, 'system', ?, NULL, '[]', ?)`
        ).run(`msg-${crypto.randomUUID().slice(0, 8)}`, ticket.id, note, now);
      })();
    }

    const updated = db
      .prepare(
        `SELECT id, category, status, transaction_refs_json, escalation_note, created_at, updated_at
         FROM support_tickets WHERE id = ?`
      )
      .get(ticket.id) as {
      id: string;
      category: string;
      status: string;
      transaction_refs_json: string;
      escalation_note: string | null;
      created_at: number;
      updated_at: number;
    };

    res.json({
      ticket: formatSupportTicketRow(db, updated),
      messages: loadSupportMessages(db, ticket.id),
      supportEmailConfigured: Boolean(supportEmail),
      supportEmail: supportEmail || null,
    });
  });

  app.get('/api/readiness', authMiddleware, (req: AuthedRequest, res) => {
    const db = req.db || getDb();
    res.json(computeDuesReadiness(db, req.userId!));
  });

  // Explicit JSON 404 for unknown /api/* paths so Express never falls through to SPA index.html
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // JSON error handler for malformed JSON payloads and unexpected route errors
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const anyErr = err as { status?: number; type?: string };
    if (anyErr?.type === 'entity.parse.failed' || (err instanceof SyntaxError && anyErr?.status === 400)) {
      res.status(400).json({ error: 'Invalid JSON request body.' });
      return;
    }
    console.error('[RUPYO API] Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
