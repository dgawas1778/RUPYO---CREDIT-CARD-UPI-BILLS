import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  COIN_REWARD_LIMITS,
  TRANSACTION_REWARD_RULES,
  type RewardActivityType,
  type RewardOutcomeBucket,
} from '../shared/financeCatalog.ts';
import { getTodayIsoDate } from './finance.ts';

export interface ControlledCoinAwardResult {
  coinsAwarded: number;
  outcomeLabel: string;
  outcomeIndex: number;
  cappedReason?: string;
  duplicate?: boolean;
  ledgerId?: string;
  dailyEarned: number;
  monthlyEarned: number;
}

export interface CoinRewardSummary {
  dailyCap: number;
  monthlyCap: number;
  dailyEarned: number;
  monthlyEarned: number;
  dailyRemaining: number;
  monthlyRemaining: number;
  recentLedger: Array<{
    id: string;
    activityType: string;
    coins: number;
    direction: 'credit' | 'debit';
    description: string;
    transactionId: string | null;
    createdAt: number;
  }>;
}

export function rollWeightedBucket(buckets: RewardOutcomeBucket[]): {
  index: number;
  bucket: RewardOutcomeBucket;
} {
  const totalWeight = buckets.reduce((sum, b) => sum + b.weight, 0);
  if (totalWeight <= 0) {
    return { index: 0, bucket: buckets[0] };
  }
  const ticket = crypto.randomInt(0, totalWeight);
  let cursor = 0;
  for (let i = 0; i < buckets.length; i++) {
    cursor += buckets[i].weight;
    if (ticket < cursor) {
      return { index: i, bucket: buckets[i] };
    }
  }
  return { index: 0, bucket: buckets[0] };
}

function getEarnedTotals(db: Database.Database, userId: string, dayKey: string, monthKey: string) {
  const dailyRow = db
    .prepare(
      `SELECT COALESCE(SUM(coins), 0) AS total
       FROM reward_ledger
       WHERE user_id = ? AND direction = 'credit' AND day_key = ?`
    )
    .get(userId, dayKey) as { total: number };
  const monthlyRow = db
    .prepare(
      `SELECT COALESCE(SUM(coins), 0) AS total
       FROM reward_ledger
       WHERE user_id = ? AND direction = 'credit' AND month_key = ?`
    )
    .get(userId, monthKey) as { total: number };
  return {
    dailyEarned: Number(dailyRow?.total || 0),
    monthlyEarned: Number(monthlyRow?.total || 0),
  };
}

/**
 * Awards variable RUPYO Coins strictly server-side with:
 * - Separate rules & minimum amount thresholds per payment activity type
 * - Duplicate prevention via UNIQUE transaction_id in reward_ledger
 * - Per-activity daily count caps against exploit/repeat farming
 * - Global daily & monthly coin caps
 */
export function awardControlledCoins(
  db: Database.Database,
  params: {
    userId: string;
    activityType: RewardActivityType;
    amountRupees: number;
    transactionId?: string | null;
    description: string;
  }
): ControlledCoinAwardResult {
  const rule = TRANSACTION_REWARD_RULES[params.activityType];
  const todayIso = getTodayIsoDate();
  const monthKey = todayIso.slice(0, 7);
  const { dailyEarned, monthlyEarned } = getEarnedTotals(db, params.userId, todayIso, monthKey);

  // Prevent duplicate awards for the same transaction
  if (params.transactionId) {
    const existing = db
      .prepare(`SELECT id, coins, description FROM reward_ledger WHERE transaction_id = ?`)
      .get(params.transactionId) as { id: string; coins: number; description: string } | undefined;
    if (existing) {
      return {
        coinsAwarded: existing.coins,
        outcomeLabel: existing.coins > 0 ? `${existing.coins} RUPYO Coins` : 'Already processed',
        outcomeIndex: 0,
        duplicate: true,
        ledgerId: existing.id,
        dailyEarned,
        monthlyEarned,
      };
    }
  }

  // Minimum spend threshold check
  if (params.amountRupees < rule.minAmountRupees) {
    return {
      coinsAwarded: 0,
      outcomeLabel: `Minimum ₹${rule.minAmountRupees} required for coins`,
      outcomeIndex: 0,
      cappedReason: `Payments of ₹${rule.minAmountRupees.toLocaleString('en-IN')} or more qualify for RUPYO Coins.`,
      dailyEarned,
      monthlyEarned,
    };
  }

  // Daily activity frequency limit check
  const activityCountRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM reward_ledger
       WHERE user_id = ? AND activity_type = ? AND day_key = ?`
    )
    .get(params.userId, params.activityType, todayIso) as { cnt: number };
  if (Number(activityCountRow?.cnt || 0) >= rule.dailyMaxCount) {
    return {
      coinsAwarded: 0,
      outcomeLabel: 'Daily activity limit reached',
      outcomeIndex: 0,
      cappedReason: `Daily limit of ${rule.dailyMaxCount} rewarded ${rule.label.toLowerCase()} entries reached.`,
      dailyEarned,
      monthlyEarned,
    };
  }

  // Global daily & monthly coin caps
  const dailyRemaining = Math.max(0, COIN_REWARD_LIMITS.dailyCap - dailyEarned);
  const monthlyRemaining = Math.max(0, COIN_REWARD_LIMITS.monthlyCap - monthlyEarned);
  const allowedMax = Math.min(dailyRemaining, monthlyRemaining);
  if (allowedMax <= 0) {
    const capMsg =
      dailyRemaining <= 0
        ? `Daily coin cap (${COIN_REWARD_LIMITS.dailyCap} coins) reached.`
        : `Monthly coin cap (${COIN_REWARD_LIMITS.monthlyCap} coins) reached.`;
    return {
      coinsAwarded: 0,
      outcomeLabel: 'Reward cap reached',
      outcomeIndex: 0,
      cappedReason: capMsg,
      dailyEarned,
      monthlyEarned,
    };
  }

  const { index, bucket } = rollWeightedBucket(rule.buckets);
  const finalCoins = Math.min(bucket.coins, allowedMax);
  const ledgerId = `rwl-${crypto.randomUUID().slice(0, 10)}`;
  const now = Date.now();

  // Record every eligible evaluation (including 0-coin outcomes) to enforce daily counts & deduplication
  const insertInfo = db.prepare(
    `INSERT OR IGNORE INTO reward_ledger (
      id, user_id, transaction_id, activity_type, coins, direction,
      description, day_key, month_key, created_at
    ) VALUES (?, ?, ?, ?, ?, 'credit', ?, ?, ?, ?)`
  ).run(
    ledgerId,
    params.userId,
    params.transactionId || null,
    params.activityType,
    finalCoins,
    finalCoins > 0 ? `${params.description} (+${finalCoins} Coins)` : `${params.description} (No coins)`,
    todayIso,
    monthKey,
    now
  );

  if (insertInfo.changes !== 1) {
    const existing = params.transactionId
      ? (db
          .prepare(`SELECT id, coins FROM reward_ledger WHERE transaction_id = ?`)
          .get(params.transactionId) as { id: string; coins: number } | undefined)
      : undefined;
    return {
      coinsAwarded: existing?.coins ?? 0,
      outcomeLabel: existing && existing.coins > 0 ? `${existing.coins} RUPYO Coins` : 'Already processed',
      outcomeIndex: 0,
      duplicate: true,
      ledgerId: existing?.id,
      dailyEarned,
      monthlyEarned,
    };
  }

  if (finalCoins > 0) {
    db.prepare(`UPDATE users SET rewards_balance = rewards_balance + ? WHERE id = ?`).run(
      finalCoins,
      params.userId
    );
  }

  const cappedReason =
    bucket.coins > allowedMax
      ? `Adjusted to ${finalCoins} coins due to your ${dailyRemaining <= monthlyRemaining ? 'daily' : 'monthly'} cap.`
      : undefined;

  return {
    coinsAwarded: finalCoins,
    outcomeLabel: finalCoins > 0 ? `${finalCoins} RUPYO Coins` : bucket.label,
    outcomeIndex: index,
    cappedReason,
    ledgerId,
    dailyEarned: dailyEarned + finalCoins,
    monthlyEarned: monthlyEarned + finalCoins,
  };
}

export function recordCoinRedemption(
  db: Database.Database,
  params: { userId: string; coins: number; description: string; transactionId?: string | null }
): void {
  const todayIso = getTodayIsoDate();
  db.prepare(
    `INSERT INTO reward_ledger (
      id, user_id, transaction_id, activity_type, coins, direction,
      description, day_key, month_key, created_at
    ) VALUES (?, ?, ?, 'redemption', ?, 'debit', ?, ?, ?, ?)`
  ).run(
    `rwl-${crypto.randomUUID().slice(0, 10)}`,
    params.userId,
    params.transactionId || null,
    params.coins,
    params.description,
    todayIso,
    todayIso.slice(0, 7),
    Date.now()
  );
}

export function getCoinRewardSummary(db: Database.Database, userId: string): CoinRewardSummary {
  const todayIso = getTodayIsoDate();
  const monthKey = todayIso.slice(0, 7);
  const { dailyEarned, monthlyEarned } = getEarnedTotals(db, userId, todayIso, monthKey);
  const rows = db
    .prepare(
      `SELECT id, activity_type, coins, direction, description, transaction_id, created_at
       FROM reward_ledger
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 25`
    )
    .all(userId) as Array<{
    id: string;
    activity_type: string;
    coins: number;
    direction: 'credit' | 'debit';
    description: string;
    transaction_id: string | null;
    created_at: number;
  }>;

  return {
    dailyCap: COIN_REWARD_LIMITS.dailyCap,
    monthlyCap: COIN_REWARD_LIMITS.monthlyCap,
    dailyEarned,
    monthlyEarned,
    dailyRemaining: Math.max(0, COIN_REWARD_LIMITS.dailyCap - dailyEarned),
    monthlyRemaining: Math.max(0, COIN_REWARD_LIMITS.monthlyCap - monthlyEarned),
    recentLedger: rows.map((r) => ({
      id: r.id,
      activityType: r.activity_type,
      coins: r.coins,
      direction: r.direction,
      description: r.description,
      transactionId: r.transaction_id,
      createdAt: r.created_at,
    })),
  };
}
