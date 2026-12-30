import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { decryptSensitive, encryptSensitive, hashMpin, maskPanDisplay } from './crypto.ts';
import {
  DEFAULT_DEMO_ELIGIBLE_SCORE,
  DEFAULT_DEMO_INITIAL_COINS,
  deriveDemoEligibleScore,
} from '../shared/demoScore.ts';
import { addDaysIso, getTodayIsoDate } from './finance.ts';
import { buildPersonalizedSeedBundle, generateProfileSeed } from './personalization.ts';
import { isRedisConfigured, isServerlessRuntime, redisCommand, redisPipeline } from './redisClient.ts';

const IS_SERVERLESS = isServerlessRuntime();
const DATA_DIR = IS_SERVERLESS ? '/tmp/.rupyo_data' : path.resolve(process.cwd(), '.rupyo_data');
const DB_PATH = path.join(DATA_DIR, 'rupyo.db');
const REDIS_DB_SNAPSHOT_KEY = 'rupyo:sqlite:snapshot';
const REDIS_DB_VERSION_KEY = 'rupyo:sqlite:version';

let dbInstance: Database.Database | null = null;
let loadedSnapshotVersion = '';

export class PersistentStorageConfigError extends Error {
  readonly code = 'PERSISTENT_STORAGE_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'PersistentStorageConfigError';
  }
}

export function getDb(): Database.Database {
  if (IS_SERVERLESS && !isRedisConfigured()) {
    throw new PersistentStorageConfigError(
      'Persistent database storage is not configured for this serverless deployment. Configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or migrate to a managed PostgreSQL database).'
    );
  }
  if (dbInstance) return dbInstance;
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  }
  const db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  initializeSchema(db);
  seedDefaultUserIfNeeded(db);
  ensureDemoVaultFresh(db);
  dbInstance = db;
  return db;
}

export async function ensureServerlessDbReady(): Promise<Database.Database> {
  if (!IS_SERVERLESS) {
    return getDb();
  }
  if (!isRedisConfigured()) {
    throw new PersistentStorageConfigError(
      'Persistent database storage is not configured for this serverless deployment. Configure UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or migrate to a managed PostgreSQL database).'
    );
  }

  try {
    const [remoteVersion, remoteSnapshot] = (await redisPipeline([
      ['GET', REDIS_DB_VERSION_KEY],
      ['GET', REDIS_DB_SNAPSHOT_KEY],
    ])) as [string | null, string | null];

    if (dbInstance && remoteVersion && remoteVersion === loadedSnapshotVersion) {
      return dbInstance;
    }

    if (remoteSnapshot) {
      const buf = zlib.gunzipSync(Buffer.from(remoteSnapshot, 'base64'));
      const restored = new Database(buf);
      restored.pragma('foreign_keys = ON');
      initializeSchema(restored);
      seedDefaultUserIfNeeded(restored);
      // Do not synchronously close the prior in-memory handle while overlapping async requests
      // on this warm instance may still hold req.db; let GC reclaim it once unreferenced.
      dbInstance = restored;
      loadedSnapshotVersion = remoteVersion || '1';
      return dbInstance;
    }

    // First-ever serverless cold boot with empty Redis: initialize fresh in-memory DB & persist
    const fresh = new Database(':memory:');
    fresh.pragma('foreign_keys = ON');
    initializeSchema(fresh);
    seedDefaultUserIfNeeded(fresh);
    dbInstance = fresh;
    loadedSnapshotVersion = '';
    const persisted = await flushServerlessDbSnapshot();
    if (!persisted.ok) {
      throw new PersistentStorageConfigError(
        `Unable to initialize persistent Redis snapshot storage for serverless deployment (${persisted.message}).`
      );
    }
    return dbInstance;
  } catch (err) {
    if (err instanceof PersistentStorageConfigError) {
      throw err;
    }
    const detail = err instanceof Error ? err.message : String(err);
    throw new PersistentStorageConfigError(
      `Persistent serverless storage is temporarily unavailable (${detail}). Refusing to fall back to ephemeral temporary storage.`
    );
  }
}

const REDIS_DB_LOCK_KEY = 'rupyo:sqlite:lock';
const REDIS_DB_LOCK_TTL_MS = 15_000;
const RELEASE_LOCK_LUA = `
  if redis.call('GET', KEYS[1]) == ARGV[1] then
    return redis.call('DEL', KEYS[1])
  end
  return 0
`;

export function discardInMemoryServerlessDb(): void {
  // Never synchronously close a prior handle while callers might still hold references; GC reclaims it.
  dbInstance = null;
  loadedSnapshotVersion = '';
}

export async function acquireServerlessWriteLock(timeoutMs = 3_500): Promise<string | null> {
  if (!IS_SERVERLESS || !isRedisConfigured()) {
    return null;
  }
  const token = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}`;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const acquired = await redisCommand<string | null>([
      'SET',
      REDIS_DB_LOCK_KEY,
      token,
      'NX',
      'PX',
      REDIS_DB_LOCK_TTL_MS,
    ]);
    if (acquired === 'OK') {
      return token;
    }
    const waitMs = 40 + crypto.randomInt(0, 60);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  return null;
}

export async function releaseServerlessWriteLock(token: string | null): Promise<void> {
  if (!token || !isRedisConfigured()) return;
  try {
    await redisCommand<number>(['EVAL', RELEASE_LOCK_LUA, 1, REDIS_DB_LOCK_KEY, token]);
  } catch (err) {
    console.warn('[RUPYO DB] Failed to release distributed write lock (TTL will expire):', err instanceof Error ? err.message : err);
  }
}

export async function flushServerlessDbSnapshot(): Promise<
  { ok: true; version: string } | { ok: false; reason: 'conflict' | 'error'; message: string }
> {
  if (!IS_SERVERLESS || !isRedisConfigured() || !dbInstance) {
    return { ok: true, version: loadedSnapshotVersion };
  }
  const casScript = `
    local cur = redis.call('GET', KEYS[1])
    if (not cur and ARGV[1] == '') or (cur == ARGV[1]) then
      redis.call('SET', KEYS[2], ARGV[2])
      redis.call('SET', KEYS[1], ARGV[3])
      return 1
    end
    return 0
  `;
  const rawBuf = dbInstance.serialize();
  const compressedB64 = zlib.gzipSync(rawBuf).toString('base64');
  const expectedVersion = loadedSnapshotVersion;
  const nextVersion = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const written = await redisCommand<number>([
        'EVAL',
        casScript,
        2,
        REDIS_DB_VERSION_KEY,
        REDIS_DB_SNAPSHOT_KEY,
        expectedVersion,
        compressedB64,
        nextVersion,
      ]);
      if (written === 1) {
        loadedSnapshotVersion = nextVersion;
        return { ok: true, version: nextVersion };
      }
      // Never retry a CAS conflict with stale SQLite bytes — discard dirty in-memory handle so next request re-hydrates cleanly.
      console.warn('[RUPYO DB] Snapshot flush rejected due to concurrent version conflict; discarding stale handle.');
      discardInMemoryServerlessDb();
      return {
        ok: false,
        reason: 'conflict',
        message: 'A concurrent update modified your account data. Please refresh and retry.',
      };
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      if (attempt === 0) {
        console.warn('[RUPYO DB] Transient Redis flush failure, retrying once with unchanged CAS version:', detail);
        continue;
      }
      console.error('[RUPYO DB] Failed to flush snapshot to Redis after retry:', detail);
      discardInMemoryServerlessDb();
      return {
        ok: false,
        reason: 'error',
        message: 'Could not save this change to durable storage due to a temporary outage. Please refresh and retry.',
      };
    }
  }
  discardInMemoryServerlessDb();
  return {
    ok: false,
    reason: 'error',
    message: 'Could not save this change to durable storage. Please refresh and retry.',
  };
}

function initializeSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      mobile TEXT UNIQUE NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      pan_encrypted TEXT NOT NULL,
      pan_masked TEXT NOT NULL,
      kyc_verified INTEGER NOT NULL DEFAULT 1,
      cibil_score INTEGER NOT NULL DEFAULT ${DEFAULT_DEMO_ELIGIBLE_SCORE},
      member_since TEXT NOT NULL,
      avatar_data TEXT,
      mpin_hash TEXT NOT NULL,
      biometric_enabled INTEGER NOT NULL DEFAULT 0,
      webauthn_cred_id TEXT,
      preferred_language TEXT NOT NULL DEFAULT 'en',
      theme_mode TEXT NOT NULL DEFAULT 'dark',
      rewards_balance INTEGER NOT NULL DEFAULT ${DEFAULT_DEMO_INITIAL_COINS},
      cashback_balance INTEGER NOT NULL DEFAULT 0,
      spin_remaining INTEGER NOT NULL DEFAULT 2,
      scratch_available INTEGER NOT NULL DEFAULT 1,
      last_reward_label TEXT,
      consent_json TEXT NOT NULL,
      credit_builder_json TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS auth_sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      device TEXT NOT NULL,
      location TEXT NOT NULL,
      last_active TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      revoked INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS otp_sessions (
      id TEXT PRIMARY KEY,
      mobile TEXT NOT NULL,
      purpose TEXT NOT NULL,
      otp_hash TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      consumed INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS signup_tickets (
      id TEXT PRIMARY KEY,
      token_hash TEXT UNIQUE NOT NULL,
      mobile TEXT NOT NULL,
      purpose TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      consumed INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS bank_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bank_name TEXT NOT NULL,
      nickname TEXT NOT NULL,
      masked_account TEXT NOT NULL,
      ifsc TEXT NOT NULL,
      vpa TEXT NOT NULL,
      ledger_balance INTEGER NOT NULL,
      pending_debits INTEGER NOT NULL DEFAULT 0,
      applicable_holds INTEGER NOT NULL DEFAULT 0,
      is_primary INTEGER NOT NULL DEFAULT 0,
      upi_lite_enabled INTEGER NOT NULL DEFAULT 0,
      upi_lite_balance INTEGER NOT NULL DEFAULT 0,
      account_type TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS credit_cards (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      bank_name TEXT NOT NULL,
      card_name TEXT NOT NULL,
      network TEXT NOT NULL,
      last_four TEXT NOT NULL,
      full_number_encrypted TEXT NOT NULL,
      cvv_encrypted TEXT NOT NULL,
      expiry_month TEXT NOT NULL,
      expiry_year TEXT NOT NULL,
      holder_name TEXT NOT NULL,
      credit_limit INTEGER NOT NULL,
      current_due INTEGER NOT NULL,
      min_due INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      autopay_enabled INTEGER NOT NULL DEFAULT 0,
      card_frozen INTEGER NOT NULL DEFAULT 0,
      international_enabled INTEGER NOT NULL DEFAULT 1,
      gradient_class TEXT NOT NULL,
      accent_hex TEXT NOT NULL,
      recent_spends_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS utility_bills (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL,
      biller_name TEXT NOT NULL,
      customer_name TEXT NOT NULL,
      consumer_number TEXT NOT NULL,
      bill_amount INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      bill_period TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'UNPAID',
      paid_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS cashback_merchants (
      id TEXT PRIMARY KEY,
      merchant_name TEXT NOT NULL,
      exact_vpa TEXT,
      exact_category TEXT,
      campaign_title TEXT NOT NULL,
      reward_type TEXT NOT NULL,
      reward_value INTEGER NOT NULL,
      max_cashback INTEGER NOT NULL,
      min_spend INTEGER NOT NULL,
      monthly_cap INTEGER NOT NULL,
      valid_from TEXT NOT NULL,
      valid_until TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS cashback_ledger (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campaign_id TEXT NOT NULL,
      transaction_id TEXT UNIQUE NOT NULL,
      merchant_id TEXT NOT NULL,
      amount INTEGER NOT NULL,
      month_key TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'CREDITED',
      expires_at TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      subtitle TEXT NOT NULL,
      kind TEXT NOT NULL,
      category TEXT NOT NULL,
      amount INTEGER NOT NULL,
      direction TEXT NOT NULL,
      status TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      reference_id TEXT NOT NULL,
      payment_source TEXT NOT NULL,
      source_bank_id TEXT,
      bill_id TEXT,
      card_id TEXT,
      coins_earned INTEGER DEFAULT 0,
      cashback_earned INTEGER DEFAULT 0,
      failure_reason TEXT,
      settle_after INTEGER,
      idempotency_key TEXT
    );

    CREATE TABLE IF NOT EXISTS protect_alerts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      card_id TEXT NOT NULL,
      card_label TEXT NOT NULL,
      amount INTEGER NOT NULL,
      severity TEXT NOT NULL,
      category TEXT NOT NULL,
      detected_date TEXT NOT NULL,
      description TEXT NOT NULL,
      recommendation TEXT NOT NULL,
      dispute_draft TEXT NOT NULL,
      dispute_draft_hi TEXT NOT NULL,
      resolved INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS vouchers (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      brand TEXT NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      coin_cost INTEGER NOT NULL,
      value_label TEXT NOT NULL,
      terms TEXT NOT NULL,
      accent_color TEXT NOT NULL,
      promo_code TEXT NOT NULL,
      redeemed INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tier INTEGER NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      timestamp TEXT NOT NULL,
      read INTEGER NOT NULL DEFAULT 0,
      target_tab TEXT,
      target_route_json TEXT
    );

    CREATE TABLE IF NOT EXISTS idempotency_keys (
      key TEXT NOT NULL,
      user_id TEXT NOT NULL,
      response_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (key, user_id)
    );

    CREATE TABLE IF NOT EXISTS mpin_change_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL,
      used INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_tickets (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'General Support',
      status TEXT NOT NULL DEFAULT 'Open',
      transaction_refs_json TEXT NOT NULL DEFAULT '[]',
      escalation_note TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS support_messages (
      id TEXT PRIMARY KEY,
      ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
      sender TEXT NOT NULL,
      body TEXT NOT NULL,
      engine TEXT,
      redacted_types_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS recent_payees (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_name TEXT NOT NULL,
      recipient_vpa TEXT NOT NULL,
      masked_handle TEXT NOT NULL,
      merchant_id TEXT,
      bank_label TEXT,
      is_partner INTEGER NOT NULL DEFAULT 0,
      pay_count INTEGER NOT NULL DEFAULT 1,
      last_paid_at INTEGER NOT NULL,
      UNIQUE(user_id, recipient_vpa)
    );
  `);

  // Safe idempotent column migration for existing SQLite databases
  const txnColumns = db.prepare(`PRAGMA table_info(transactions)`).all() as Array<{ name: string }>;
  if (!txnColumns.some((c) => c.name === 'settle_after')) {
    db.exec(`ALTER TABLE transactions ADD COLUMN settle_after INTEGER`);
  }

  const userColumns = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  if (!userColumns.some((c) => c.name === 'email_verified')) {
    db.exec(`ALTER TABLE users ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userColumns.some((c) => c.name === 'email_verification_pending')) {
    db.exec(`ALTER TABLE users ADD COLUMN email_verification_pending INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userColumns.some((c) => c.name === 'mpin_failed_attempts')) {
    db.exec(`ALTER TABLE users ADD COLUMN mpin_failed_attempts INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userColumns.some((c) => c.name === 'mpin_locked_until')) {
    db.exec(`ALTER TABLE users ADD COLUMN mpin_locked_until INTEGER`);
  }

  // One-time data baseline migration (verified existing DBs start at PRAGMA user_version = 0).
  // Does not alter table structures or overwrite transacted coin balances.
  const currentVersion = db.pragma('user_version', { simple: true }) as number;
  if (currentVersion < 1) {
    const migrateOnce = db.transaction(() => {
      // Lower untouched demo coin balances from 12,500 -> 750 only (preserves spent/earned accounts).
      db.prepare(
        `UPDATE users
         SET rewards_balance = ?
         WHERE rewards_balance = 12500 AND spin_remaining = 2 AND scratch_available = 1`
      ).run(DEFAULT_DEMO_INITIAL_COINS);

      // Replace legacy hardcoded 785 score with deterministic user-ID-based 750–900 demo score.
      const legacyUsers = db
        .prepare(`SELECT id FROM users WHERE cibil_score = 785`)
        .all() as Array<{ id: string }>;
      const updateScore = db.prepare(`UPDATE users SET cibil_score = ? WHERE id = ?`);
      const updateScoreNotif = db.prepare(
        `UPDATE notifications
         SET message = ?
         WHERE user_id = ? AND id = ?`
      );
      for (const u of legacyUsers) {
        const nextScore = deriveDemoEligibleScore(u.id);
        updateScore.run(nextScore, u.id);
        updateScoreNotif.run(
          `Your simulated educational demo score moved from ${nextScore - 6} to ${nextScore} (not bureau-verified).`,
          u.id,
          `${u.id}-n4`
        );
      }
      db.pragma('user_version = 1');
    });
    migrateOnce();
  }

  // Additive v2 migration: strictly non-destructive, wrapped in atomic transaction.
  if (currentVersion < 2) {
    const migrateV2 = db.transaction(() => {
      const cols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
      if (!cols.some((c) => c.name === 'profile_seed')) {
        db.exec(`ALTER TABLE users ADD COLUMN profile_seed TEXT`);
      }
      if (!cols.some((c) => c.name === 'mpin_changed_at')) {
        db.exec(`ALTER TABLE users ADD COLUMN mpin_changed_at INTEGER`);
      }
      if (!cols.some((c) => c.name === 'last_spin_date')) {
        db.exec(`ALTER TABLE users ADD COLUMN last_spin_date TEXT`);
      }
      if (!cols.some((c) => c.name === 'last_scratch_date')) {
        db.exec(`ALTER TABLE users ADD COLUMN last_scratch_date TEXT`);
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS payment_auth_grants (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          method TEXT NOT NULL,
          amount_paise INTEGER NOT NULL,
          purpose TEXT NOT NULL,
          payment_kind TEXT NOT NULL DEFAULT 'upi',
          expires_at INTEGER NOT NULL,
          used INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS autopay_mandates (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          category TEXT NOT NULL,
          biller_name TEXT NOT NULL,
          consumer_number TEXT NOT NULL DEFAULT '',
          bank_account_id TEXT NOT NULL REFERENCES bank_accounts(id) ON DELETE CASCADE,
          amount REAL NOT NULL,
          max_amount REAL NOT NULL,
          frequency TEXT NOT NULL,
          start_date TEXT NOT NULL,
          end_date TEXT,
          next_run_date TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'Active',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS autopay_executions (
          id TEXT PRIMARY KEY,
          mandate_id TEXT NOT NULL REFERENCES autopay_mandates(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          amount REAL NOT NULL,
          status TEXT NOT NULL,
          run_date TEXT NOT NULL,
          reference_id TEXT NOT NULL,
          note TEXT,
          created_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS loan_applications (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          offer_id TEXT NOT NULL,
          lender TEXT NOT NULL,
          category TEXT NOT NULL,
          applicant_name TEXT NOT NULL,
          employment_type TEXT NOT NULL,
          monthly_income REAL NOT NULL,
          requested_amount REAL NOT NULL,
          tenure_months INTEGER NOT NULL,
          indicative_rate REAL NOT NULL,
          monthly_emi REAL NOT NULL,
          total_interest REAL NOT NULL,
          total_repayment REAL NOT NULL,
          outstanding_principal REAL NOT NULL,
          repayment_start_date TEXT NOT NULL,
          next_instalment_date TEXT NOT NULL,
          schedule_json TEXT NOT NULL,
          consent_accepted INTEGER NOT NULL DEFAULT 0,
          enquiry_type TEXT NOT NULL DEFAULT 'simulated_soft',
          status TEXT NOT NULL DEFAULT 'Draft',
          decision_note TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS credit_builder_actions (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          action_id TEXT NOT NULL,
          completed INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (user_id, action_id)
        );

        CREATE TABLE IF NOT EXISTS reward_claims (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          reward_type TEXT NOT NULL,
          claim_date TEXT NOT NULL,
          outcome_label TEXT NOT NULL,
          coins_awarded INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        );
      `);

      // Backfill profile_seed safely for any existing accounts without touching balances/records
      const missingSeeds = db
        .prepare(`SELECT id, mobile FROM users WHERE profile_seed IS NULL OR profile_seed = ''`)
        .all() as Array<{ id: string; mobile: string }>;
      const setSeed = db.prepare(`UPDATE users SET profile_seed = ? WHERE id = ?`);
      for (const u of missingSeeds) {
        setSeed.run(generateProfileSeed(u.id, u.mobile), u.id);
      }

      // Ensure spin_remaining respects daily cap default of 1 for untouched future resets (leave existing users functional)
      db.pragma('user_version = 2');
    });
    migrateV2();
  }

  if (currentVersion < 3) {
    const migrateV3 = db.transaction(() => {
      const userCols = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
      if (!userCols.some((c) => c.name === 'notification_prefs_json')) {
        db.exec(`ALTER TABLE users ADD COLUMN notification_prefs_json TEXT`);
      }
      if (!userCols.some((c) => c.name === 'deleted_at')) {
        db.exec(`ALTER TABLE users ADD COLUMN deleted_at INTEGER`);
      }

      const bankCols = db.prepare(`PRAGMA table_info(bank_accounts)`).all() as Array<{ name: string }>;
      if (!bankCols.some((c) => c.name === 'verification_status')) {
        db.exec(`ALTER TABLE bank_accounts ADD COLUMN verification_status TEXT NOT NULL DEFAULT 'simulated'`);
      }

      db.pragma('user_version = 3');
    });
    migrateV3();
  }

  if (currentVersion < 4) {
    const migrateV4 = db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS recent_payees (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          recipient_name TEXT NOT NULL,
          recipient_vpa TEXT NOT NULL,
          masked_handle TEXT NOT NULL,
          merchant_id TEXT,
          bank_label TEXT,
          is_partner INTEGER NOT NULL DEFAULT 0,
          pay_count INTEGER NOT NULL DEFAULT 1,
          last_paid_at INTEGER NOT NULL,
          UNIQUE(user_id, recipient_vpa)
        );
      `);

      // Backfill recent payees strictly per user from their own prior UPI debit transactions
      // that carry a verified VPA handle in the subtitle. Never seed identical payees across users.
      const priorUpiTxns = db
        .prepare(
          `SELECT user_id, title, subtitle, created_at
           FROM transactions
           WHERE kind = 'UPI' AND direction = 'debit' AND status IN ('Success', 'Pending')
           ORDER BY created_at DESC`
        )
        .all() as Array<{ user_id: string; title: string; subtitle: string; created_at: number }>;

      const merchantRows = db
        .prepare(`SELECT id, exact_vpa FROM cashback_merchants WHERE exact_vpa IS NOT NULL`)
        .all() as Array<{ id: string; exact_vpa: string }>;
      const merchantByVpa = new Map(merchantRows.map((m) => [m.exact_vpa.toLowerCase(), m.id]));

      const upsertPayee = db.prepare(`
        INSERT INTO recent_payees (
          id, user_id, recipient_name, recipient_vpa, masked_handle,
          merchant_id, bank_label, is_partner, pay_count, last_paid_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        ON CONFLICT(user_id, recipient_vpa) DO UPDATE SET
          pay_count = pay_count + 1,
          last_paid_at = MAX(last_paid_at, excluded.last_paid_at)
      `);

      for (const tx of priorUpiTxns) {
        const match = tx.subtitle.match(/([a-z0-9._-]{2,40}@[a-z0-9.-]{2,20})/i);
        if (!match) continue;
        const vpa = match[1].toLowerCase();
        const [localPart, domain] = vpa.split('@');
        const maskedHandle =
          /^\d{10}$/.test(localPart)
            ? `••••••${localPart.slice(-4)}@${domain}`
            : localPart.length > 4
            ? `${localPart.slice(0, 2)}••${localPart.slice(-2)}@${domain}`
            : vpa;
        const merchantId = merchantByVpa.get(vpa) || null;
        upsertPayee.run(
          `payee-${tx.user_id.slice(0, 8)}-${Buffer.from(vpa).toString('hex').slice(0, 10)}`,
          tx.user_id,
          tx.title,
          vpa,
          maskedHandle,
          merchantId,
          domain ? domain.replace(/^ok/, '').toUpperCase() : null,
          merchantId ? 1 : 0,
          tx.created_at
        );
      }

      db.pragma('user_version = 4');
    });
    migrateV4();
  }

  if (currentVersion < 5) {
    const migrateV5 = db.transaction(() => {
      db.exec(`
        CREATE TABLE IF NOT EXISTS app_meta (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS reward_ledger (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          transaction_id TEXT UNIQUE,
          activity_type TEXT NOT NULL,
          coins INTEGER NOT NULL,
          direction TEXT NOT NULL,
          description TEXT NOT NULL,
          day_key TEXT NOT NULL,
          month_key TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_reward_ledger_user_day
          ON reward_ledger(user_id, day_key, activity_type);
        CREATE INDEX IF NOT EXISTS idx_reward_ledger_user_month
          ON reward_ledger(user_id, month_key);

        CREATE TABLE IF NOT EXISTS consent_history (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          permission_key TEXT NOT NULL,
          granted INTEGER NOT NULL,
          changed_at INTEGER NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_consent_history_user_time
          ON consent_history(user_id, changed_at DESC);

        CREATE TABLE IF NOT EXISTS document_exports (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          doc_type TEXT NOT NULL,
          filename TEXT NOT NULL,
          content_type TEXT NOT NULL,
          payload_text TEXT NOT NULL,
          expires_at INTEGER NOT NULL,
          used_at INTEGER,
          created_at INTEGER NOT NULL
        );
      `);

      const now = Date.now();
      const defaultHours = resolveConfiguredDemoResetHours();
      db.prepare(
        `INSERT OR IGNORE INTO app_meta (key, value, updated_at) VALUES ('demo_vault_last_reset_at', ?, ?)`
      ).run(String(now), now);
      db.prepare(
        `INSERT OR IGNORE INTO app_meta (key, value, updated_at) VALUES ('demo_vault_reset_interval_hours', ?, ?)`
      ).run(String(defaultHours), now);

      db.pragma('user_version = 5');
    });
    migrateV5();
  }

  // Ensure payment_auth_grants.payment_kind exists on databases migrated before kind-bound grants
  const grantCols = db
    .prepare(`PRAGMA table_info(payment_auth_grants)`)
    .all() as Array<{ name: string }>;
  if (grantCols.length > 0 && !grantCols.some((c) => c.name === 'payment_kind')) {
    db.exec(`ALTER TABLE payment_auth_grants ADD COLUMN payment_kind TEXT NOT NULL DEFAULT 'upi'`);
  }

  // Reconcile legacy Loan EMI cashback campaign copy (1.5% text vs actual 2% reward_value)
  db.prepare(
    `UPDATE cashback_merchants
     SET campaign_title = '2% Cashback up to ₹175 on Loan EMIs ≥ ₹2,000'
     WHERE id = 'camp-loans' AND reward_value = 2 AND campaign_title LIKE '1.5%%'`
  ).run();
}

export const DEMO_VAULT_MOBILE = '9820451930';
export const DEMO_VAULT_USER_ID = 'usr-aarav';

function resolveConfiguredDemoResetHours(): number {
  const envRaw = Number(process.env.DEMO_VAULT_RESET_HOURS);
  if (Number.isFinite(envRaw) && envRaw >= 1 && envRaw <= 720) {
    return Math.round(envRaw);
  }
  return 24;
}

export function getDemoVaultMeta(db: Database.Database): {
  lastResetAt: number;
  intervalHours: number;
  nextResetAt: number;
} {
  const lastRow = db.prepare(`SELECT value FROM app_meta WHERE key = 'demo_vault_last_reset_at'`).get() as
    | { value: string }
    | undefined;
  const intervalRow = db
    .prepare(`SELECT value FROM app_meta WHERE key = 'demo_vault_reset_interval_hours'`)
    .get() as { value: string } | undefined;
  const envHours = Number(process.env.DEMO_VAULT_RESET_HOURS);
  const intervalHours =
    Number.isFinite(envHours) && envHours >= 1 && envHours <= 720
      ? Math.round(envHours)
      : Number(intervalRow?.value) >= 1
      ? Number(intervalRow?.value)
      : 24;
  const lastResetAt = Number(lastRow?.value) > 0 ? Number(lastRow?.value) : Date.now();
  return {
    lastResetAt,
    intervalHours,
    nextResetAt: lastResetAt + intervalHours * 60 * 60 * 1000,
  };
}

/**
 * Resets strictly the Demo Vault account (9820451930 / usr-aarav).
 * Never alters any registered user accounts, credentials, preferences, or records.
 */
export function resetDemoVaultAccount(
  db: Database.Database,
  options: { preserveSessions?: boolean } = {}
): { resetPerformed: boolean; lastResetAt: number } {
  const now = Date.now();
  const demoUser = db
    .prepare(`SELECT id, mobile, full_name, email, pan_encrypted, cibil_score FROM users WHERE mobile = ?`)
    .get(DEMO_VAULT_MOBILE) as
    | { id: string; mobile: string; full_name: string; email: string; pan_encrypted: string; cibil_score: number }
    | undefined;

  if (!demoUser || demoUser.id !== DEMO_VAULT_USER_ID) {
    return { resetPerformed: false, lastResetAt: getDemoVaultMeta(db).lastResetAt };
  }

  let pan = 'ABCPK4821M';
  try {
    pan = decryptSensitive(demoUser.pan_encrypted);
  } catch {
    pan = 'ABCPK4821M';
  }

  const savedSessions = options.preserveSessions
    ? (db
        .prepare(
          `SELECT id, user_id, token_hash, device, location, last_active, expires_at, revoked
           FROM auth_sessions WHERE user_id = ? AND revoked = 0 AND expires_at > ?`
        )
        .all(DEMO_VAULT_USER_ID, now) as Array<any>)
    : [];

  const doReset = db.transaction(() => {
    db.prepare(`DELETE FROM idempotency_keys WHERE user_id = ?`).run(DEMO_VAULT_USER_ID);
    db.prepare(`DELETE FROM users WHERE id = ? AND mobile = ?`).run(DEMO_VAULT_USER_ID, DEMO_VAULT_MOBILE);
    seedUserAccount(db, {
      userId: DEMO_VAULT_USER_ID,
      mobile: DEMO_VAULT_MOBILE,
      fullName: 'Aarav Kulkarni',
      email: 'aarav.kulkarni@example.in',
      pan,
      mpin: '2580',
      cibilScore:
        demoUser.cibil_score >= 300 && demoUser.cibil_score <= 900
          ? demoUser.cibil_score
          : DEFAULT_DEMO_ELIGIBLE_SCORE,
    });
    if (savedSessions.length > 0) {
      const restore = db.prepare(
        `INSERT OR IGNORE INTO auth_sessions (id, user_id, token_hash, device, location, last_active, expires_at, revoked)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const s of savedSessions) {
        restore.run(s.id, s.user_id, s.token_hash, s.device, s.location, s.last_active, s.expires_at, s.revoked);
      }
    }
    const intervalHours = resolveConfiguredDemoResetHours();
    db.prepare(
      `INSERT INTO app_meta (key, value, updated_at) VALUES ('demo_vault_last_reset_at', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run(String(now), now);
    db.prepare(
      `INSERT INTO app_meta (key, value, updated_at) VALUES ('demo_vault_reset_interval_hours', ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    ).run(String(intervalHours), now);
  });

  doReset();
  return { resetPerformed: true, lastResetAt: now };
}

/**
 * Checks if the Demo Vault reset interval has elapsed and performs an isolated reset if due.
 * Safe to invoke on startup, periodic background timer, and Demo Vault requests.
 */
export function ensureDemoVaultFresh(db: Database.Database): {
  resetPerformed: boolean;
  lastResetAt: number;
  intervalHours: number;
} {
  const meta = getDemoVaultMeta(db);
  if (Date.now() >= meta.nextResetAt) {
    const res = resetDemoVaultAccount(db, { preserveSessions: false });
    return { resetPerformed: res.resetPerformed, lastResetAt: res.lastResetAt, intervalHours: meta.intervalHours };
  }
  return { resetPerformed: false, lastResetAt: meta.lastResetAt, intervalHours: meta.intervalHours };
}

export function seedDefaultUserIfNeeded(db: Database.Database): void {
  const existing = db.prepare(`SELECT id, pan_encrypted FROM users WHERE mobile = ?`).get('9820451930') as
    | { id: string; pan_encrypted: string }
    | undefined;
  if (existing) {
    try {
      decryptSensitive(existing.pan_encrypted);
      return;
    } catch {
      db.prepare(`DELETE FROM users WHERE id = ?`).run(existing.id);
    }
  }

  seedUserAccount(db, {
    userId: 'usr-aarav',
    mobile: '9820451930',
    fullName: 'Aarav Kulkarni',
    email: 'aarav.kulkarni@example.in',
    pan: 'ABCPK4821M',
    mpin: '2580',
    cibilScore: DEFAULT_DEMO_ELIGIBLE_SCORE,
  });
}

export function seedUserAccount(
  db: Database.Database,
  opts: {
    userId: string;
    mobile: string;
    fullName: string;
    email: string;
    pan: string;
    mpin: string;
    cibilScore: number;
  }
): void {
  const todayIso = getTodayIsoDate();
  const monthKey = todayIso.slice(0, 7);
  const now = Date.now();
  const firstName = opts.fullName.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '') || 'member';

  const insertAll = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (
        id, mobile, full_name, email, pan_encrypted, pan_masked, kyc_verified, cibil_score,
        member_since, avatar_data, mpin_hash, biometric_enabled, preferred_language, theme_mode,
        rewards_balance, cashback_balance, spin_remaining, scratch_available,
        consent_json, credit_builder_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, 'en', 'dark', ?, 488, 2, 1, ?, ?, ?)`
    ).run(
      opts.userId,
      opts.mobile,
      opts.fullName,
      opts.email,
      encryptSensitive(opts.pan.toUpperCase()),
      maskPanDisplay(opts.pan),
      opts.cibilScore >= 750 ? 1 : 0,
      opts.cibilScore,
      'March 2025',
      hashMpin(opts.mpin),
      DEFAULT_DEMO_INITIAL_COINS,
      JSON.stringify({
        pushNotifications: true,
        smsParsing: true,
        cameraAccess: true,
        bureauSoftInquiry: true,
      }),
      JSON.stringify({
        targetScore: 760,
        goalsCompleted: ['on_time_streak', 'kyc_pan_verified'],
        utilizationTargetPct: 30,
        monthlyChecklist: [
          { id: 'pay_on_time', title: 'Clear every bill before due date', completed: true },
          { id: 'keep_util_low', title: 'Keep overall card utilization under 30%', completed: opts.cibilScore >= 750 },
          { id: 'avoid_hard_pull', title: 'Zero unverified hard credit inquiries for 90 days', completed: true },
          { id: 'maintain_mix', title: 'Keep oldest credit account active', completed: false },
        ],
      }),
      now
    );

    // Seed diverse Indian bank accounts (Savings + RuPay Credit UPI)
    const banks = [
      {
        id: `${opts.userId}-bank-hdfc`,
        bankName: 'HDFC Bank',
        nickname: 'Salary Primary',
        maskedAccount: '•••• 6184',
        ifsc: 'HDFC0000412',
        vpa: `${firstName}.hdfc@rupyo`,
        ledgerBalance: 148420,
        pendingDebits: 1179, // matches 1 pending Airtel bill txn
        applicableHolds: 2500,
        isPrimary: 1,
        upiLiteEnabled: 1,
        upiLiteBalance: 1450,
        accountType: 'Savings',
      },
      {
        id: `${opts.userId}-bank-icici`,
        bankName: 'ICICI Bank',
        nickname: 'Bill Reserve',
        maskedAccount: '•••• 2940',
        ifsc: 'ICIC0000106',
        vpa: `${firstName}.icici@rupyo`,
        ledgerBalance: 64350,
        pendingDebits: 0,
        applicableHolds: 0,
        isPrimary: 0,
        upiLiteEnabled: 0,
        upiLiteBalance: 0,
        accountType: 'Savings',
      },
      {
        id: `${opts.userId}-bank-kotak`,
        bankName: 'Kotak Mahindra Bank',
        nickname: '811 Savings',
        maskedAccount: '•••• 5412',
        ifsc: 'KKBK0000812',
        vpa: `${firstName}.kotak@rupyo`,
        ledgerBalance: 22180,
        pendingDebits: 0,
        applicableHolds: 0,
        isPrimary: 0,
        upiLiteEnabled: 0,
        upiLiteBalance: 0,
        accountType: 'Savings',
      },
      {
        id: `${opts.userId}-bank-rupay-cc`,
        bankName: 'Federal Bank RuPay Credit',
        nickname: 'RuPay UPI Line',
        maskedAccount: '•••• 3091',
        ifsc: 'FDRL0001420',
        vpa: `${firstName}.rupaycc@rupyo`,
        ledgerBalance: 280000,
        pendingDebits: 0,
        applicableHolds: 0,
        isPrimary: 0,
        upiLiteEnabled: 0,
        upiLiteBalance: 0,
        accountType: 'RuPay Credit UPI',
      },
    ];

    const insertBank = db.prepare(
      `INSERT INTO bank_accounts (
        id, user_id, bank_name, nickname, masked_account, ifsc, vpa,
        ledger_balance, pending_debits, applicable_holds, is_primary,
        upi_lite_enabled, upi_lite_balance, account_type
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const b of banks) {
      insertBank.run(
        b.id,
        opts.userId,
        b.bankName,
        b.nickname,
        b.maskedAccount,
        b.ifsc,
        b.vpa,
        b.ledgerBalance,
        b.pendingDebits,
        b.applicableHolds,
        b.isPrimary,
        b.upiLiteEnabled,
        b.upiLiteBalance,
        b.accountType
      );
    }

    // Seed diverse synthetic credit cards (Visa, Mastercard, RuPay, Amex) with encrypted synthetic numbers & CVV
    const cards = [
      {
        id: `${opts.userId}-card-hdfc`,
        bankName: 'HDFC Bank',
        cardName: 'Infinia Metal',
        network: 'Visa',
        lastFour: '4829',
        fullNumber: '4532884122904829',
        cvv: '418',
        expM: '08',
        expY: '29',
        limit: 850000,
        due: 42650,
        minDue: 2150,
        dueDate: addDaysIso(todayIso, 1), // Due Tomorrow
        autopay: 0,
        frozen: 0,
        intl: 1,
        grad: 'from-[#1D2421] via-[#151A18] to-[#0D100F]',
        hex: '#7BFF00',
        spends: [
          { id: 'cs-1', merchant: 'Apple India Online', category: 'Electronics', date: '05 Dec', amount: 24900 },
          { id: 'cs-2', merchant: 'IndiGo Airlines', category: 'Travel', date: '02 Dec', amount: 11450 },
          { id: 'cs-3', merchant: 'Blue Tokai Coffee', category: 'Dining', date: '30 Nov', amount: 1240 },
          { id: 'cs-4', merchant: 'Taj Hotels Bengaluru', category: 'Hospitality', date: '26 Nov', amount: 5060 },
        ],
      },
      {
        id: `${opts.userId}-card-sbi`,
        bankName: 'SBI Card',
        cardName: 'Cashback Elite',
        network: 'Mastercard',
        lastFour: '7714',
        fullNumber: '5412759011837714',
        cvv: '739',
        expM: '11',
        expY: '28',
        limit: 240000,
        due: 18940,
        minDue: 950,
        dueDate: addDaysIso(todayIso, 4),
        autopay: 1,
        frozen: 0,
        intl: 0,
        grad: 'from-[#182622] via-[#121D1A] to-[#0B100E]',
        hex: '#00E54F',
        spends: [
          { id: 'cs-5', merchant: 'Amazon Pay India', category: 'Shopping', date: '04 Dec', amount: 8990 },
          { id: 'cs-6', merchant: 'Swiggy Instamart', category: 'Groceries', date: '03 Dec', amount: 2140 },
          { id: 'cs-7', merchant: 'SBI Annual Maintenance Fee', category: 'Bank Fee', date: '01 Dec', amount: 299, flagged: true },
          { id: 'cs-8', merchant: 'Zomato Gold Order', category: 'Dining', date: '28 Nov', amount: 1450, flagged: true },
        ],
      },
      {
        id: `${opts.userId}-card-federal`,
        bankName: 'Federal Bank',
        cardName: 'Signet RuPay',
        network: 'RuPay',
        lastFour: '3091',
        fullNumber: '6521940288103091',
        cvv: '604',
        expM: '05',
        expY: '30',
        limit: 320000,
        due: 9420,
        minDue: 480,
        dueDate: todayIso, // Due Today
        autopay: 1,
        frozen: 0,
        intl: 1,
        grad: 'from-[#22241C] via-[#181A14] to-[#10110D]',
        hex: '#A3FF00',
        spends: [
          { id: 'cs-9', merchant: 'BESCOM Electricity', category: 'Utilities', date: '04 Dec', amount: 2386 },
          { id: 'cs-10', merchant: 'Uber India Rides', category: 'Commute', date: '01 Dec', amount: 1180 },
          { id: 'cs-11', merchant: 'BookMyShow IMAX', category: 'Entertainment', date: '25 Nov', amount: 1640 },
        ],
      },
      {
        id: `${opts.userId}-card-axis`,
        bankName: 'Axis Bank',
        cardName: 'Burgundy Reserve',
        network: 'Amex',
        lastFour: '9105',
        fullNumber: '378282246319105',
        cvv: '8294',
        expM: '03',
        expY: '29',
        limit: 600000,
        due: 0,
        minDue: 0,
        dueDate: addDaysIso(todayIso, 14),
        autopay: 1,
        frozen: 0,
        intl: 1,
        grad: 'from-[#221E28] via-[#17151C] to-[#0F0E12]',
        hex: '#F5F5F7',
        spends: [{ id: 'cs-12', merchant: 'Air India Priority Upgrade', category: 'Travel', date: '22 Nov', amount: 4200 }],
      },
    ];

    const insertCard = db.prepare(
      `INSERT INTO credit_cards (
        id, user_id, bank_name, card_name, network, last_four,
        full_number_encrypted, cvv_encrypted, expiry_month, expiry_year,
        holder_name, credit_limit, current_due, min_due, due_date,
        autopay_enabled, card_frozen, international_enabled, gradient_class, accent_hex, recent_spends_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const c of cards) {
      const util = Math.max(2, Math.round((c.due / c.limit) * 100));
      void util;
      insertCard.run(
        c.id,
        opts.userId,
        c.bankName,
        c.cardName,
        c.network,
        c.lastFour,
        encryptSensitive(c.fullNumber),
        encryptSensitive(c.cvv),
        c.expM,
        c.expY,
        opts.fullName.toUpperCase(),
        c.limit,
        c.due,
        c.minDue,
        c.dueDate,
        c.autopay,
        c.frozen,
        c.intl,
        c.grad,
        c.hex,
        JSON.stringify(c.spends)
      );
    }

    // Seed varied realistic BBPS utility & loan obligations (non-round amounts, relative due dates)
    const bills = [
      { id: `${opts.userId}-bill-elec`, cat: 'Electricity', biller: 'BESCOM Bengaluru', num: 'KA-BLR-882914', amt: 2386, due: addDaysIso(todayIso, 2), period: 'Nov–Dec 2026', status: 'UNPAID' },
      { id: `${opts.userId}-bill-water`, cat: 'Water', biller: 'BWSSB Water Board', num: 'WTR-440918', amt: 749, due: todayIso, period: 'Dec 2026', status: 'UNPAID' },
      { id: `${opts.userId}-bill-gas`, cat: 'Gas', biller: 'Mahanagar Gas PNG', num: 'MGL-602914', amt: 1247, due: addDaysIso(todayIso, 5), period: 'Nov–Dec 2026', status: 'UNPAID' },
      { id: `${opts.userId}-bill-bb`, cat: 'Broadband', biller: 'Airtel Xstream Fiber', num: 'BB-08041928', amt: 1179, due: addDaysIso(todayIso, -1), period: 'Dec 2026', status: 'UNPAID' },
      { id: `${opts.userId}-bill-mob`, cat: 'Mobile Recharge', biller: 'Jio Postpaid Plus', num: opts.mobile, amt: 699, due: addDaysIso(todayIso, 6), period: 'Dec Cycle', status: 'UNPAID' },
      { id: `${opts.userId}-bill-dth`, cat: 'DTH', biller: 'Tata Play HD Pack', num: 'DTH-10948271', amt: 468, due: addDaysIso(todayIso, 8), period: 'Dec 2026', status: 'UNPAID' },
      { id: `${opts.userId}-bill-loan`, cat: 'Loans', biller: 'IDFC FIRST Home Loan EMI', num: 'HL-9901824', amt: 24865, due: addDaysIso(todayIso, 3), period: 'EMI #28 of 180', status: 'UNPAID' },
      { id: `${opts.userId}-bill-loan2`, cat: 'Loans', biller: 'Bajaj Finserv Consumer EMI', num: 'BFL-339104', amt: 3125, due: addDaysIso(todayIso, 1), period: 'EMI #5 of 12', status: 'UNPAID' },
      { id: `${opts.userId}-bill-ins`, cat: 'Insurance', biller: 'Tata AIA Life Insurance', num: 'POL-90128412', amt: 14240, due: addDaysIso(todayIso, 11), period: 'Annual Renewal', status: 'UNPAID' },
      { id: `${opts.userId}-bill-fastag`, cat: 'FASTag', biller: 'NHAI IHMCL FASTag', num: 'KA01MN4829', amt: 1050, due: addDaysIso(todayIso, 9), period: 'Auto Top-Up', status: 'PAID' },
      { id: `${opts.userId}-bill-rent`, cat: 'Rent', biller: 'Prestige Shantiniketan Maintenance', num: 'RENT-BLR-402', amt: 38000, due: addDaysIso(todayIso, 18), period: 'Dec 2026', status: 'PAID' },
    ];

    const insertBill = db.prepare(
      `INSERT INTO utility_bills (
        id, user_id, category, biller_name, customer_name, consumer_number,
        bill_amount, due_date, bill_period, status, paid_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const b of bills) {
      insertBill.run(
        b.id,
        opts.userId,
        b.cat,
        b.biller,
        opts.fullName,
        b.num,
        b.amt,
        b.due,
        b.period,
        b.status,
        b.status === 'PAID' ? now - 86_400_000 * 3 : null
      );
    }

    // Seed verified exact cashback merchant campaigns (shared catalog)
    const validFrom = addDaysIso(todayIso, -15);
    const validUntil = addDaysIso(todayIso, 45);
    const campaigns = [
      { id: 'camp-swiggy', name: 'Swiggy Checkout', vpa: 'swiggy@icici', cat: null, title: '₹45 Cashback on Swiggy ≥ ₹499', type: 'flat', val: 45, max: 45, min: 499, cap: 180 },
      { id: 'camp-bluetokai', name: 'Blue Tokai Roasters', vpa: 'bluetokai.blr@okhdfcbank', cat: null, title: '₹30 Cashback on Blue Tokai ≥ ₹350', type: 'flat', val: 30, max: 30, min: 350, cap: 120 },
      { id: 'camp-uber', name: 'Uber India', vpa: 'uber@axisbank', cat: null, title: '₹35 Cashback on Uber ≥ ₹300', type: 'flat', val: 35, max: 35, min: 300, cap: 140 },
      { id: 'camp-cc', name: 'Credit Card Bill', vpa: null, cat: 'Credit Card', title: '1% Cashback up to ₹250 on Card Bills ≥ ₹5,000', type: 'pct', val: 1, max: 250, min: 5000, cap: 350 },
      { id: 'camp-elec', name: 'Electricity Bill', vpa: null, cat: 'Electricity', title: '2% Cashback up to ₹150 on Electricity ≥ ₹1,000', type: 'pct', val: 2, max: 150, min: 1000, cap: 200 },
      { id: 'camp-loans', name: 'Loan EMI Repayment', vpa: null, cat: 'Loans', title: '2% Cashback up to ₹175 on Loan EMIs ≥ ₹2,000', type: 'pct', val: 2, max: 175, min: 2000, cap: 250 },
    ];
    const insertCamp = db.prepare(
      `INSERT OR IGNORE INTO cashback_merchants (
        id, merchant_name, exact_vpa, exact_category, campaign_title,
        reward_type, reward_value, max_cashback, min_spend, monthly_cap,
        valid_from, valid_until, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );
    for (const c of campaigns) {
      insertCamp.run(c.id, c.name, c.vpa, c.cat, c.title, c.type, c.val, c.max, c.min, c.cap, validFrom, validUntil);
    }

    // Seed transactions including realistic subscriptions (Netflix price hike ₹499 -> ₹649), pending bill hold, credits, and cashback
    const txns = [
      {
        id: `${opts.userId}-txn-1`,
        title: 'Swiggy Checkout',
        subtitle: 'UPI Merchant · swiggy@icici',
        kind: 'UPI',
        cat: 'Groceries',
        amt: 842,
        dir: 'debit',
        status: 'Success',
        ts: 'Today, 10:18 AM',
        createdAt: now - 3_600_000 * 3,
        ref: 'UPI634109823411',
        src: 'HDFC Bank •••• 6184',
        bankId: `${opts.userId}-bank-hdfc`,
        billId: null,
        cardId: null,
        coins: 0,
        cb: 45,
      },
      {
        id: `${opts.userId}-txn-2`,
        title: 'Airtel Xstream Fiber',
        subtitle: 'BBPS Broadband · BB-08041928',
        kind: 'Utility Bill',
        cat: 'Broadband',
        amt: 1179,
        dir: 'debit',
        status: 'Pending',
        ts: 'Yesterday, 9:40 PM',
        createdAt: now - 86_400_000,
        ref: 'BBPS7741289012',
        src: 'HDFC Bank •••• 6184',
        bankId: `${opts.userId}-bank-hdfc`,
        billId: `${opts.userId}-bill-bb`,
        cardId: null,
        coins: 0,
        cb: 0,
      },
      {
        id: `${opts.userId}-txn-3`,
        title: 'Netflix India',
        subtitle: 'Recurring Subscription · Card Auto-Debit',
        kind: 'UPI',
        cat: 'Subscription',
        amt: 649,
        dir: 'debit',
        status: 'Success',
        ts: '3 days ago',
        createdAt: now - 86_400_000 * 3,
        ref: 'SUB9928172603',
        src: 'HDFC Bank •••• 6184',
        bankId: `${opts.userId}-bank-hdfc`,
        billId: null,
        cardId: null,
        coins: 0,
        cb: 0,
      },
      {
        id: `${opts.userId}-txn-4`,
        title: 'Axis Burgundy Reserve Pay',
        subtitle: 'Credit Card Settlement · •••• 9105',
        kind: 'Card Bill',
        cat: 'Credit Card',
        amt: 28450,
        dir: 'debit',
        status: 'Success',
        ts: '5 days ago',
        createdAt: now - 86_400_000 * 5,
        ref: 'BBPS9928172635',
        src: 'ICICI Bank •••• 2940',
        bankId: `${opts.userId}-bank-icici`,
        billId: null,
        cardId: `${opts.userId}-card-axis`,
        coins: 28450,
        cb: 250,
      },
      {
        id: `${opts.userId}-txn-5`,
        title: 'Priya Nair',
        subtitle: 'UPI Credit · Split Settlement',
        kind: 'UPI',
        cat: 'P2P Transfer',
        amt: 1950,
        dir: 'credit',
        status: 'Success',
        ts: '6 days ago',
        createdAt: now - 86_400_000 * 6,
        ref: 'UPI633489102211',
        src: 'HDFC Bank •••• 6184',
        bankId: `${opts.userId}-bank-hdfc`,
        billId: null,
        cardId: null,
        coins: 0,
        cb: 0,
      },
      {
        id: `${opts.userId}-txn-6`,
        title: 'Spotify Premium Duo',
        subtitle: 'Recurring Subscription · Monthly Mandate',
        kind: 'UPI',
        cat: 'Subscription',
        amt: 149,
        dir: 'debit',
        status: 'Success',
        ts: '9 days ago',
        createdAt: now - 86_400_000 * 9,
        ref: 'SUB8827162510',
        src: 'Kotak Mahindra •••• 5412',
        bankId: `${opts.userId}-bank-kotak`,
        billId: null,
        cardId: null,
        coins: 0,
        cb: 0,
      },
      {
        id: `${opts.userId}-txn-7`,
        title: 'Apple iCloud+ 200GB',
        subtitle: 'Recurring Subscription · UPI AutoPay',
        kind: 'UPI',
        cat: 'Subscription',
        amt: 219,
        dir: 'debit',
        status: 'Success',
        ts: '12 days ago',
        createdAt: now - 86_400_000 * 12,
        ref: 'SUB7741002918',
        src: 'HDFC Bank •••• 6184',
        bankId: `${opts.userId}-bank-hdfc`,
        billId: null,
        cardId: null,
        coins: 0,
        cb: 0,
      },
      {
        id: `${opts.userId}-txn-8`,
        title: 'Zomato Order #8821',
        subtitle: 'Gateway Timeout · Zero Funds Debited',
        kind: 'UPI',
        cat: 'Dining',
        amt: 1450,
        dir: 'debit',
        status: 'Failed',
        ts: '14 days ago',
        createdAt: now - 86_400_000 * 14,
        ref: 'UPI633671829011',
        src: 'HDFC Bank •••• 6184',
        bankId: `${opts.userId}-bank-hdfc`,
        billId: null,
        cardId: null,
        coins: 0,
        cb: 0,
      },
      // Prior cycle subscription entries so Watchdog computes cadence & detects Netflix price hike (₹499 -> ₹649)
      {
        id: `${opts.userId}-txn-9`,
        title: 'Netflix India',
        subtitle: 'Recurring Subscription · Prior Cycle',
        kind: 'UPI',
        cat: 'Subscription',
        amt: 499,
        dir: 'debit',
        status: 'Success',
        ts: '33 days ago',
        createdAt: now - 86_400_000 * 33,
        ref: 'SUB9928171102',
        src: 'HDFC Bank •••• 6184',
        bankId: `${opts.userId}-bank-hdfc`,
        billId: null,
        cardId: null,
        coins: 0,
        cb: 0,
      },
      {
        id: `${opts.userId}-txn-10`,
        title: 'Spotify Premium Duo',
        subtitle: 'Recurring Subscription · Prior Cycle',
        kind: 'UPI',
        cat: 'Subscription',
        amt: 149,
        dir: 'debit',
        status: 'Success',
        ts: '39 days ago',
        createdAt: now - 86_400_000 * 39,
        ref: 'SUB8827160902',
        src: 'Kotak Mahindra •••• 5412',
        bankId: `${opts.userId}-bank-kotak`,
        billId: null,
        cardId: null,
        coins: 0,
        cb: 0,
      },
      {
        id: `${opts.userId}-txn-11`,
        title: 'Apple iCloud+ 200GB',
        subtitle: 'Recurring Subscription · Prior Cycle',
        kind: 'UPI',
        cat: 'Subscription',
        amt: 219,
        dir: 'debit',
        status: 'Success',
        ts: '42 days ago',
        createdAt: now - 86_400_000 * 42,
        ref: 'SUB7741001105',
        src: 'HDFC Bank •••• 6184',
        bankId: `${opts.userId}-bank-hdfc`,
        billId: null,
        cardId: null,
        coins: 0,
        cb: 0,
      },
    ];

    const insertTxn = db.prepare(
      `INSERT INTO transactions (
        id, user_id, title, subtitle, kind, category, amount, direction, status,
        timestamp, created_at, reference_id, payment_source, source_bank_id, bill_id, card_id,
        coins_earned, cashback_earned
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const t of txns) {
      insertTxn.run(
        t.id,
        opts.userId,
        t.title,
        t.subtitle,
        t.kind,
        t.cat,
        t.amt,
        t.dir,
        t.status,
        t.ts,
        t.createdAt,
        t.ref,
        t.src,
        t.bankId,
        t.billId,
        t.cardId,
        t.coins,
        t.cb
      );
    }

    // Seed initial cashback ledger matching credited transactions above
    const insertCbLedger = db.prepare(
      `INSERT INTO cashback_ledger (
        id, user_id, campaign_id, transaction_id, merchant_id, amount, month_key, status, expires_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'CREDITED', ?, ?)`
    );
    insertCbLedger.run(
      `${opts.userId}-cbl-1`,
      opts.userId,
      'camp-swiggy',
      `${opts.userId}-txn-1`,
      'camp-swiggy',
      45,
      monthKey,
      addDaysIso(todayIso, 60),
      now - 3_600_000 * 3
    );
    insertCbLedger.run(
      `${opts.userId}-cbl-2`,
      opts.userId,
      'camp-cc',
      `${opts.userId}-txn-4`,
      'camp-cc',
      250,
      monthKey,
      addDaysIso(todayIso, 60),
      now - 86_400_000 * 5
    );

    // Seed Ryo AI Shield alerts (with bilingual EN + HI dispute drafts)
    const alerts = [
      {
        id: `${opts.userId}-pa-1`,
        title: 'Hidden Annual Fee Detected on SBI Card',
        cardId: `${opts.userId}-card-sbi`,
        cardLabel: 'SBI Cashback •••• 7714',
        amount: 299,
        severity: 'crimson',
        cat: 'Hidden Fee',
        date: '01 Dec 2026',
        desc: 'An unannounced ₹299 annual maintenance charge was billed despite crossing your ₹2,00,000 annual spend waiver milestone.',
        rec: 'Request immediate fee reversal under cardholder spend-waiver terms.',
        draft: `Subject: Fee Reversal Request — SBI Cashback Card Ending 7714\n\nDear SBI Card Customer Care,\n\nI noticed an Annual Maintenance Fee of ₹299 posted on 01 Dec 2026 on my SBI Cashback Card ending 7714. My cumulative annual spends exceed the ₹2,00,000 waiver threshold.\n\nKindly reverse this ₹299 charge (plus applicable GST) within 5 working days.\n\nRegards,\n${opts.fullName}\nRegistered Mobile: +91 ${opts.mobile}`,
        draftHi: `विषय: वार्षिक शुल्क वापसी अनुरोध — SBI कैशबैक कार्ड (अंतिम अंक 7714)\n\nप्रिय SBI कार्ड ग्राहक सेवा,\n\nमेरे SBI कैशबैक कार्ड (7714) पर 01 दिसम्बर 2026 को ₹299 का वार्षिक शुल्क लगाया गया है, जबकि मेरा वार्षिक खर्च ₹2,00,000 की छूट सीमा को पार कर चुका है।\n\nकृपया ₹299 का यह शुल्क (और लागू GST) 5 कार्यदिवसों के भीतर वापस करने की कृपा करें।\n\nभवदीय,\n${opts.fullName}\nपंजीकृत मोबाइल: +91 ${opts.mobile}`,
      },
      {
        id: `${opts.userId}-pa-2`,
        title: 'Duplicate Merchant Charge — Zomato',
        cardId: `${opts.userId}-card-sbi`,
        cardLabel: 'SBI Cashback •••• 7714',
        amount: 1450,
        severity: 'crimson',
        cat: 'Duplicate Charge',
        date: '28 Nov 2026',
        desc: 'Two identical ₹1,450 authorizations settled within 90 seconds for Order #8821.',
        rec: 'Raise a duplicate chargeback dispute referencing #ZMT-8821.',
        draft: `Subject: Duplicate Charge Dispute (₹1,450) — Card Ending 7714\n\nDear Disputes Team,\n\nI was billed twice for ₹1,450 on 28 Nov 2026 at Zomato Order (#ZMT-8821). Only one order was fulfilled.\n\nPlease initiate a chargeback reversal for the duplicate ₹1,450 debit.\n\nRegards,\n${opts.fullName}`,
        draftHi: `विषय: दोहरे शुल्क का विवाद (₹1,450) — कार्ड समाप्त 7714\n\nप्रिय विवाद निवारण टीम,\n\nदिनांक 28 नवम्बर 2026 को Zomato ऑर्डर (#ZMT-8821) के लिए मेरे कार्ड से ₹1,450 दो बार काटे गए, जबकि केवल एक ही ऑर्डर प्राप्त हुआ।\n\nकृपया अतिरिक्त ₹1,450 की वापसी (चार्जबैक) की प्रक्रिया शुरू करें।\n\nभवदीय,\n${opts.fullName}`,
      },
      {
        id: `${opts.userId}-pa-3`,
        title: 'Urgent Statement Due — HDFC Infinia',
        cardId: `${opts.userId}-card-hdfc`,
        cardLabel: 'HDFC Infinia •••• 4829',
        amount: 42650,
        severity: 'amber',
        cat: 'Late Fee Risk',
        date: 'Today',
        desc: 'Statement due of ₹42,650 is due tomorrow. Missing the deadline triggers an estimated ₹1,300 late fee plus finance charges.',
        rec: 'Settle at least minimum due or full ₹42,650 before the deadline.',
        draft: '',
        draftHi: '',
      },
    ];

    const insertAlert = db.prepare(
      `INSERT INTO protect_alerts (
        id, user_id, title, card_id, card_label, amount, severity, category,
        detected_date, description, recommendation, dispute_draft, dispute_draft_hi, resolved
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    );
    for (const a of alerts) {
      insertAlert.run(
        a.id,
        opts.userId,
        a.title,
        a.cardId,
        a.cardLabel,
        a.amount,
        a.severity,
        a.cat,
        a.date,
        a.desc,
        a.rec,
        a.draft,
        a.draftHi
      );
    }

    // Seed vouchers
    const vouchers = [
      { id: `${opts.userId}-v-myntra`, brand: 'Myntra Luxe', title: '₹500 Instant Gift Voucher', cat: 'Shopping', cost: 2500, val: '₹500 OFF', terms: 'Valid on orders above ₹1,999 across Myntra Luxe & Fashion.', hex: '#FF3F6C', code: 'RUPYO-MYN5-8492' },
      { id: `${opts.userId}-v-cult`, brand: 'Cult.fit Elite', title: '30-Day Pro Pass Extension', cat: 'Fitness', cost: 3500, val: '₹1,499 Value', terms: 'Redeemable on Cult.fit memberships across India for 60 days.', hex: '#00E54F', code: 'RUPYO-CULT-3091' },
      { id: `${opts.userId}-v-swiggy`, brand: 'Swiggy One', title: '₹250 Gourmet Dining Credit', cat: 'Dining', cost: 1250, val: '₹250 Credit', terms: 'Applicable on Swiggy Dineout & Food orders above ₹799.', hex: '#FFB800', code: 'RUPYO-SWIG-250X' },
      { id: `${opts.userId}-v-fly`, brand: 'Air India Priority', title: 'Complimentary Lounge Access', cat: 'Travel', cost: 4200, val: '1 Domestic Pass', terms: 'Valid at domestic airport lounges across Delhi, Mumbai & Bengaluru.', hex: '#A3FF00', code: 'RUPYO-FLY-7740' },
      { id: `${opts.userId}-v-bms`, brand: 'BookMyShow IMAX', title: 'Buy 1 Get 1 IMAX Ticket', cat: 'Entertainment', cost: 1800, val: 'Up to ₹600', terms: 'Applicable on weekend IMAX bookings across metro cities.', hex: '#FFB800', code: 'RUPYO-BMS-4412' },
    ];
    const insertVoucher = db.prepare(
      `INSERT INTO vouchers (
        id, user_id, brand, title, category, coin_cost, value_label, terms, accent_color, promo_code, redeemed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    );
    for (const v of vouchers) {
      insertVoucher.run(v.id, opts.userId, v.brand, v.title, v.cat, v.cost, v.val, v.terms, v.hex, v.code);
    }

    // Seed notifications
    const notifs = [
      {
        id: `${opts.userId}-n1`,
        tier: 1,
        title: 'HDFC Infinia Bill Due Tomorrow',
        msg: '₹42,650 due tomorrow. Pay now to earn 42,650 Coins + ₹250 instant cashback.',
        ts: '14m ago',
        read: 0,
        tab: 'cards',
        route: JSON.stringify({ view: 'bill-pay', preselectedCategory: 'Credit Card', preselectedCardId: `${opts.userId}-card-hdfc` }),
      },
      {
        id: `${opts.userId}-n2`,
        tier: 1,
        title: 'Netflix Subscription Price Hike (+₹150)',
        msg: 'Subscription Watchdog detected Netflix India increased from ₹499 to ₹649/month.',
        ts: '1h ago',
        read: 0,
        tab: 'home',
        route: JSON.stringify({ view: 'notifications' }),
      },
      {
        id: `${opts.userId}-n3`,
        tier: 1,
        title: 'Duplicate Charge Flagged (₹1,450)',
        msg: 'Ryo AI Shield detected a duplicate Zomato charge on SBI Cashback •••• 7714.',
        ts: '2h ago',
        read: 0,
        tab: 'home',
        route: JSON.stringify({ view: 'protect' }),
      },
      {
        id: `${opts.userId}-n4`,
        tier: 2,
        title: 'Demo Score Rose +6 Points',
        msg: `Your simulated educational demo score moved from ${opts.cibilScore - 6} to ${opts.cibilScore} (not bureau-verified).`,
        ts: 'Yesterday',
        read: 0,
        tab: 'home',
        route: JSON.stringify({ view: 'score' }),
      },
    ];
    const insertNotif = db.prepare(
      `INSERT INTO notifications (
        id, user_id, tier, title, message, timestamp, read, target_tab, target_route_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const n of notifs) {
      insertNotif.run(n.id, opts.userId, n.tier, n.title, n.msg, n.ts, n.read, n.tab, n.route);
    }
  });

  insertAll();
}

/**
 * Seeds a genuinely distinct, deterministic financial profile for every newly registered user.
 * Never mutates Demo Vault or other users' records.
 */
export function seedPersonalizedUserAccount(
  db: Database.Database,
  opts: {
    userId: string;
    mobile: string;
    fullName: string;
    email: string;
    pan: string;
    mpin: string;
    cibilScore: number;
    profileSeed: string;
  }
): void {
  const todayIso = getTodayIsoDate();
  const now = Date.now();
  const bundle = buildPersonalizedSeedBundle(opts.userId, opts.fullName, opts.profileSeed);
  const validFrom = addDaysIso(todayIso, -15);
  const validUntil = addDaysIso(todayIso, 45);
  const memberMonth = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const insertAll = db.transaction(() => {
    db.prepare(
      `INSERT INTO users (
        id, mobile, full_name, email, pan_encrypted, pan_masked, kyc_verified, cibil_score,
        member_since, avatar_data, mpin_hash, biometric_enabled, preferred_language, theme_mode,
        rewards_balance, cashback_balance, spin_remaining, scratch_available,
        consent_json, credit_builder_json, created_at, profile_seed, mpin_changed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, 'en', 'dark', ?, ?, 1, 1, ?, ?, ?, ?, ?)`
    ).run(
      opts.userId,
      opts.mobile,
      opts.fullName,
      opts.email,
      encryptSensitive(opts.pan.toUpperCase()),
      maskPanDisplay(opts.pan),
      opts.cibilScore >= 750 ? 1 : 0,
      opts.cibilScore,
      memberMonth,
      hashMpin(opts.mpin),
      bundle.rewardsBalance,
      bundle.cashbackBalance,
      JSON.stringify({
        pushNotifications: true,
        smsParsing: true,
        cameraAccess: true,
        bureauSoftInquiry: true,
      }),
      JSON.stringify({
        targetScore: Math.min(900, Math.max(760, opts.cibilScore + 25)),
        goalsCompleted: [],
        utilizationTargetPct: 30,
        monthlyChecklist: [],
      }),
      now,
      opts.profileSeed,
      now
    );

    const insertBank = db.prepare(
      `INSERT INTO bank_accounts (
        id, user_id, bank_name, nickname, masked_account, ifsc, vpa,
        ledger_balance, pending_debits, applicable_holds, is_primary,
        upi_lite_enabled, upi_lite_balance, account_type
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    for (const b of bundle.banks) {
      insertBank.run(
        b.id,
        opts.userId,
        b.bankName,
        b.nickname,
        b.maskedAccount,
        b.ifsc,
        b.vpa,
        b.ledgerBalance,
        b.pendingDebits,
        b.applicableHolds,
        b.isPrimary,
        b.upiLiteEnabled,
        b.upiLiteBalance,
        b.accountType
      );
    }

    const insertCard = db.prepare(
      `INSERT INTO credit_cards (
        id, user_id, bank_name, card_name, network, last_four, expiry_month, expiry_year,
        holder_name, full_number_encrypted, cvv_encrypted, credit_limit, current_due, min_due,
        due_date, autopay_enabled, card_frozen, international_enabled, gradient_class, accent_hex, recent_spends_json
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?, ?)`
    );
    for (const c of bundle.cards) {
      insertCard.run(
        c.id,
        opts.userId,
        c.bankName,
        c.cardName,
        c.network,
        c.lastFour,
        c.expiryMonth,
        c.expiryYear,
        opts.fullName.toUpperCase(),
        encryptSensitive(`XXXX-XXXX-XXXX-${c.lastFour}`),
        encryptSensitive(''), // CVV is never stored for new cards
        c.creditLimit,
        c.currentDue,
        c.minDue,
        addDaysIso(todayIso, c.dueOffsetDays),
        c.autopayEnabled,
        c.gradientClass,
        c.accentHex,
        JSON.stringify(c.recentSpends)
      );
    }

    const insertBill = db.prepare(
      `INSERT INTO utility_bills (
        id, user_id, category, biller_name, customer_name, consumer_number,
        bill_amount, due_date, bill_period, status, paid_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNPAID', NULL)`
    );
    for (const b of bundle.bills) {
      insertBill.run(
        b.id,
        opts.userId,
        b.category,
        b.billerName,
        opts.fullName,
        b.consumerNumber,
        b.amount,
        addDaysIso(todayIso, b.dueOffsetDays),
        b.period
      );
    }

    // Ensure shared cashback campaigns exist
    const campaigns = [
      { id: 'camp-swiggy', name: 'Swiggy Checkout', vpa: 'swiggy@icici', cat: null, title: '₹45 Cashback on Swiggy ≥ ₹499', type: 'flat', val: 45, max: 45, min: 499, cap: 180 },
      { id: 'camp-bluetokai', name: 'Blue Tokai Roasters', vpa: 'bluetokai.blr@okhdfcbank', cat: null, title: '₹30 Cashback on Blue Tokai ≥ ₹350', type: 'flat', val: 30, max: 30, min: 350, cap: 120 },
      { id: 'camp-uber', name: 'Uber India', vpa: 'uber@axisbank', cat: null, title: '₹35 Cashback on Uber ≥ ₹300', type: 'flat', val: 35, max: 35, min: 300, cap: 140 },
      { id: 'camp-cc', name: 'Credit Card Bill', vpa: null, cat: 'Credit Card', title: '1% Cashback up to ₹250 on Card Bills ≥ ₹5,000', type: 'pct', val: 1, max: 250, min: 5000, cap: 350 },
      { id: 'camp-elec', name: 'Electricity Bill', vpa: null, cat: 'Electricity', title: '2% Cashback up to ₹150 on Electricity ≥ ₹1,000', type: 'pct', val: 2, max: 150, min: 1000, cap: 200 },
      { id: 'camp-loans', name: 'Loan EMI Repayment', vpa: null, cat: 'Loans', title: '2% Cashback up to ₹175 on Loan EMIs ≥ ₹2,000', type: 'pct', val: 2, max: 175, min: 2000, cap: 250 },
    ];
    const insertCamp = db.prepare(
      `INSERT OR IGNORE INTO cashback_merchants (
        id, merchant_name, exact_vpa, exact_category, campaign_title,
        reward_type, reward_value, max_cashback, min_spend, monthly_cap,
        valid_from, valid_until, active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    );
    for (const c of campaigns) {
      insertCamp.run(c.id, c.name, c.vpa, c.cat, c.title, c.type, c.val, c.max, c.min, c.cap, validFrom, validUntil);
    }

    const insertTxn = db.prepare(
      `INSERT INTO transactions (
        id, user_id, title, subtitle, kind, category, amount, direction, status,
        timestamp, created_at, reference_id, payment_source, source_bank_id, coins_earned, cashback_earned
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    bundle.transactions.forEach((t, idx) => {
      insertTxn.run(
        t.id,
        opts.userId,
        t.title,
        t.subtitle,
        t.kind,
        t.category,
        t.amount,
        t.direction,
        t.status,
        t.timestamp,
        now - t.daysAgo * 86_400_000,
        `TXN${opts.profileSeed.slice(0, 6).toUpperCase()}${String(idx + 1).padStart(3, '0')}`,
        t.paymentSource,
        bundle.banks[0]?.id || null,
        t.coinsEarned,
        t.cashbackEarned
      );
    });

    const vouchers = [
      { id: `${opts.userId}-v-myntra`, brand: 'Myntra Luxe', title: '₹500 Gift Voucher', cat: 'Shopping', cost: 2500, val: '₹500 OFF', terms: 'Valid on orders above ₹1,999.', hex: '#D6C28A', code: `RUPYO-${opts.profileSeed.slice(0, 4).toUpperCase()}-MYN` },
      { id: `${opts.userId}-v-swiggy`, brand: 'Swiggy One', title: '₹250 Dining Credit', cat: 'Dining', cost: 1250, val: '₹250 Credit', terms: 'Applicable on orders above ₹799.', hex: '#D6C28A', code: `RUPYO-${opts.profileSeed.slice(0, 4).toUpperCase()}-SWG` },
      { id: `${opts.userId}-v-bms`, brand: 'BookMyShow', title: 'Movie Pass Voucher', cat: 'Entertainment', cost: 1800, val: 'Up to ₹600', terms: 'Valid on weekend bookings.', hex: '#D6C28A', code: `RUPYO-${opts.profileSeed.slice(0, 4).toUpperCase()}-BMS` },
    ];
    const insertVoucher = db.prepare(
      `INSERT INTO vouchers (
        id, user_id, brand, title, category, coin_cost, value_label, terms, accent_color, promo_code, redeemed
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
    );
    for (const v of vouchers) {
      insertVoucher.run(v.id, opts.userId, v.brand, v.title, v.cat, v.cost, v.val, v.terms, v.hex, v.code);
    }

    const insertNotif = db.prepare(
      `INSERT INTO notifications (
        id, user_id, tier, title, message, timestamp, read, target_tab, target_route_json
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`
    );
    const firstCard = bundle.cards[0];
    if (firstCard) {
      insertNotif.run(
        `${opts.userId}-n1`,
        opts.userId,
        1,
        `${firstCard.bankName} Bill Upcoming`,
        `₹${firstCard.currentDue.toLocaleString('en-IN')} due in ${firstCard.dueOffsetDays} days on card ending ${firstCard.lastFour}.`,
        'Just now',
        'cards',
        JSON.stringify({ view: 'bill-pay', preselectedCategory: 'Credit Card', preselectedCardId: firstCard.id })
      );
    }
    insertNotif.run(
      `${opts.userId}-n2`,
      opts.userId,
      2,
      'Indicative Score Ready',
      `Your illustrative profile score is ${opts.cibilScore} (simulated, not bureau-verified).`,
      'Just now',
      'home',
      JSON.stringify({ view: 'score' })
    );
  });

  insertAll();
}

