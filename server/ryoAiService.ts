import { GoogleGenAI } from '@google/genai';
import type Database from 'better-sqlite3';
import { DEFAULT_DEMO_ELIGIBLE_SCORE } from '../shared/demoScore.ts';
import { CREDIT_BUILDER_HABITS } from '../shared/financeCatalog.ts';
import {
  calculateDueStatus,
  computeCashbackOptimiser,
  computeDuesReadiness,
  computeSubscriptionWatchdog,
} from './finance.ts';

export interface RyoAiReply {
  text: string;
  groundedSource: string;
  engine: 'gemini' | 'grounded_fallback';
  category: 'education' | 'factual_summary';
  unavailable?: boolean;
  errorCode?: 'unconfigured' | 'timeout' | 'upstream_error' | 'empty_response';
}

interface GroundedCardRow {
  bank_name: string;
  card_name: string;
  last_four: string;
  current_due: number;
  credit_limit: number;
  due_date: string;
}

interface GroundedUtilityRow {
  category: string;
  biller_name: string;
  bill_amount: number;
  due_date: string;
  status: 'UNPAID' | 'PAID' | 'PENDING';
}

interface GroundedTxnRow {
  title: string;
  kind: string;
  category: string;
  amount: number;
  direction: 'debit' | 'credit';
  status: 'Success' | 'Pending' | 'Failed';
  timestamp: string;
}

interface GroundedAlertRow {
  title: string;
  amount: number;
  category: string;
  resolved: number;
}

interface GroundedLoanRow {
  lender: string;
  category: string;
  monthly_emi: number;
  status: string;
}


function buildGroundedContextSummary(db: Database.Database, userId: string) {
  const user = db
    .prepare(
      `SELECT full_name, cibil_score, cashback_balance, rewards_balance
       FROM users WHERE id = ? AND deleted_at IS NULL`
    )
    .get(userId) as
    | { full_name: string; cibil_score: number; cashback_balance: number; rewards_balance: number }
    | undefined;

  const cards = db
    .prepare(
      `SELECT bank_name, card_name, last_four, current_due, credit_limit, due_date
       FROM credit_cards
       WHERE user_id = ?
       ORDER BY due_date ASC`
    )
    .all(userId) as GroundedCardRow[];

  const utilityBills = db
    .prepare(
      `SELECT category, biller_name, bill_amount, due_date, status
       FROM utility_bills
       WHERE user_id = ?
       ORDER BY due_date ASC`
    )
    .all(userId) as GroundedUtilityRow[];

  const thirtyDaysAgo = Date.now() - 30 * 86_400_000;
  const recentTransactions = db
    .prepare(
      `SELECT title, kind, category, amount, direction, status, timestamp
       FROM transactions
       WHERE user_id = ? AND created_at >= ?
       ORDER BY created_at DESC
       LIMIT 200`
    )
    .all(userId, thirtyDaysAgo) as GroundedTxnRow[];

  const alerts = db
    .prepare(`SELECT title, amount, category, resolved FROM protect_alerts WHERE user_id = ?`)
    .all(userId) as GroundedAlertRow[];

  const loans = db
    .prepare(`SELECT lender, category, monthly_emi, status FROM loan_applications WHERE user_id = ? ORDER BY created_at DESC`)
    .all(userId) as GroundedLoanRow[];

  const savedActions = db
    .prepare(`SELECT action_id, completed FROM credit_builder_actions WHERE user_id = ?`)
    .all(userId) as Array<{ action_id: string; completed: number }>;

  const completedHabitIds = new Set(savedActions.filter((a) => a.completed).map((a) => a.action_id));
  const pendingHabits = CREDIT_BUILDER_HABITS.filter((h) => !completedHabitIds.has(h.id));

  const readiness = computeDuesReadiness(db, userId);
  const optimiser = computeCashbackOptimiser(db, userId);
  const watchdog = computeSubscriptionWatchdog(db, userId);

  const totalCardDue = cards.reduce((s, c) => s + c.current_due, 0);
  const totalCreditLimit = cards.reduce((s, c) => s + c.credit_limit, 0);
  const aggregateUtilizationPct =
    totalCreditLimit > 0 ? Math.round((totalCardDue / totalCreditLimit) * 100) : 0;

  const unpaidUtilities = utilityBills.filter((b) => b.status !== 'PAID');
  const cardsWithUtil = cards.map((c) => {
    const dueInfo = calculateDueStatus(c.due_date, c.current_due === 0);
    const utilizationPct = c.credit_limit > 0 ? Math.round((c.current_due / c.credit_limit) * 100) : 0;
    return {
      name: `${c.bank_name} ${c.card_name} •••• ${c.last_four}`,
      bankName: c.bank_name,
      dueInr: c.current_due,
      creditLimitInr: c.credit_limit,
      utilizationPct,
      dueDate: c.due_date,
      dueLabel: dueInfo.label,
      dueLabelHi: dueInfo.labelHi,
      dueStatus: dueInfo.status,
    };
  });

  const cibilScore = user?.cibil_score ?? DEFAULT_DEMO_ELIGIBLE_SCORE;

  const spendingByCategory: Record<string, number> = {};
  let paidCount = 0;
  let pendingCount = 0;
  let failedCount = 0;
  let totalDebit30d = 0;
  for (const t of recentTransactions) {
    if (t.status === 'Success') paidCount += 1;
    else if (t.status === 'Pending') pendingCount += 1;
    else if (t.status === 'Failed') failedCount += 1;
    if (t.direction === 'debit' && t.status === 'Success') {
      const cat = t.category || t.kind || 'Other';
      spendingByCategory[cat] = (spendingByCategory[cat] || 0) + t.amount;
      totalDebit30d += t.amount;
    }
  }
  const topSpendingCategories = Object.entries(spendingByCategory)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([category, totalInr]) => ({ category, totalInr }));

  const summaryText = JSON.stringify({
    memberName: user?.full_name || 'Member',
    cibilScore,
    cibilScoreNote: 'Simulated educational demo score (not bureau-verified)',
    cashbackWalletInr: user?.cashback_balance ?? 0,
    rupyoCoins: user?.rewards_balance ?? 0,
    totalCardDueInr: totalCardDue,
    totalCreditLimitInr: totalCreditLimit,
    aggregateUtilizationPct,
    duesReadiness: {
      status: readiness.status,
      availableFundsInr: readiness.totalAvailableFunds,
      pendingHoldsInr: readiness.totalPendingDebits + readiness.totalApplicableHolds,
      totalUnpaidObligationsInr: readiness.totalDueObligations,
      cardsDueTotalInr: readiness.cardsDueTotal,
      loansDueTotalInr: readiness.loansDueTotal,
      utilitiesDueTotalInr: readiness.utilitiesDueTotal,
      surplusOrShortfallInr: readiness.surplusOrShortfall,
      overdueCount: readiness.overdueCount,
      dueTodayCount: readiness.dueTodayCount,
      nextObligations: readiness.obligations.slice(0, 5).map((o) => ({
        title: o.title,
        kind: o.kind,
        amountInr: o.amount,
        dueDate: o.dueDate,
        status: o.dueStatus.label,
      })),
    },
    cards: cardsWithUtil,
    unpaidBills: unpaidUtilities.map((b) => {
      const dueInfo = calculateDueStatus(b.due_date, false);
      return {
        biller: b.biller_name,
        category: b.category,
        amountInr: b.bill_amount,
        dueDate: b.due_date,
        status: b.status,
        dueLabel: dueInfo.label,
      };
    }),
    recentTransactions: recentTransactions.slice(0, 10).map((t) => ({
      title: t.title,
      category: t.category || t.kind,
      amountInr: t.amount,
      direction: t.direction,
      status: t.status,
      timestamp: t.timestamp,
    })),
    paymentHistorySummary: {
      windowDays: 30,
      totalDebitInr: totalDebit30d,
      recentSuccessCount: paidCount,
      recentPendingCount: pendingCount,
      recentFailedCount: failedCount,
      topSpendingCategories,
    },
    creditBuilderProgress: {
      completedCount: completedHabitIds.size,
      totalCount: CREDIT_BUILDER_HABITS.length,
      pendingHabits: pendingHabits.slice(0, 3).map((h) => h.title),
    },
    indicativeLoans: loans.slice(0, 3).map((l) => ({
      lender: l.lender,
      category: l.category,
      monthlyEmiInr: l.monthly_emi,
      status: l.status,
    })),
    openShieldAlerts: alerts
      .filter((a) => !a.resolved)
      .map((a) => ({ title: a.title, amountInr: a.amount, category: a.category })),
    cashbackRemainingMonthlyCapInr: optimiser.remainingCap,
    subscriptionsMonthlyRunRateInr: watchdog.monthlyRunRate,
    subscriptionPriceHikes: watchdog.subscriptions
      .filter((s) => s.status === 'PRICE_HIKE')
      .map((s) => `${s.merchant}: ₹${s.previousAmount} -> ₹${s.currentAmount}`),
  });

  return {
    summaryText,
    readiness,
    optimiser,
    watchdog,
    cardsWithUtil,
    unpaidUtilities,
    recentTransactions,
    alerts,
    cibilScore,
    totalCardDue,
    totalCreditLimit,
    aggregateUtilizationPct,
    completedHabitCount: completedHabitIds.size,
    pendingHabits,
  };
}

const RYO_AI_UNAVAILABLE_EN = 'Ryo AI is temporarily unavailable. Please try again shortly.';
const RYO_AI_UNAVAILABLE_HI = 'Ryo AI अभी अस्थायी रूप से अनुपलब्ध है। कृपया थोड़ी देर बाद पुनः प्रयास करें।';
const RYO_AI_TIMEOUT_MS = 12_000;
const RYO_AI_MAX_RETRIES = 1;

function isTransientAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('rate limit') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('econnreset') ||
    msg.includes('fetch failed')
  );
}

function buildUnavailableReply(
  lang: 'en' | 'hi',
  errorCode: 'unconfigured' | 'timeout' | 'upstream_error' | 'empty_response'
): RyoAiReply {
  return {
    text: lang === 'hi' ? RYO_AI_UNAVAILABLE_HI : RYO_AI_UNAVAILABLE_EN,
    groundedSource: 'Ryo AI Service Status',
    engine: 'grounded_fallback',
    category: 'factual_summary',
    unavailable: true,
    errorCode,
  };
}

export async function generateRyoAiResponse(
  db: Database.Database,
  userId: string,
  query: string,
  lang: 'en' | 'hi'
): Promise<RyoAiReply> {
  const ctx = buildGroundedContextSummary(db, userId);
  const apiKey = process.env.GEMINI_API_KEY?.trim();

  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return buildUnavailableReply(lang, 'unconfigured');
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });

  const systemInstruction = [
    'You are Ryo AI, the intelligent read-only financial assistant inside RUPYO.',
    'Answer strictly using the authenticated member snapshot provided in JSON. Never invent transactions, fees, balances, credit limits, utilisation percentages, bills, loan EMIs, or scores.',
    'When listing recent transactions, only quote exact entries from recentTransactions.',
    'When asked about spending patterns or payment history, cite paymentHistorySummary accurately.',
    'When asked about credit utilisation, cite aggregateUtilizationPct, totalCardDueInr, and totalCreditLimitInr exactly.',
    'Security rules: NEVER reveal or ask for MPINs, OTPs, full card numbers, CVVs, banking passwords, or session tokens. NEVER execute, schedule, or claim to execute payments or transfers.',
    'Clearly distinguish factual account data / educational guidance from formal financial, legal, or investment advice.',
    'Keep responses concise (2-4 crisp sentences), clear, and formatted in Indian Rupees (₹).',
    lang === 'hi'
      ? 'Respond primarily in natural, clear Hindi (Devanagari) with ₹ numbers and keep brand/bank/merchant names unchanged.'
      : 'Respond in clear English with ₹ numbers.',
  ].join(' ');

  const model = (process.env.GEMINI_RYO_MODEL || 'gemini-helium').trim() || 'gemini-helium';
  const promptInput = `Authenticated Member Snapshot:\n${ctx.summaryText}\n\nMember Question: ${query}`;

  const supportsThinking = /^gemini-(helium|3|2\.5)/i.test(model);
  let lastErr: unknown = null;
  for (let attempt = 0; attempt <= RYO_AI_MAX_RETRIES; attempt++) {
    try {
      const interaction = await ai.interactions.create(
        {
          model,
          input: promptInput,
          system_instruction: systemInstruction,
          ...(supportsThinking ? { generation_config: { thinking_level: 'low' as const } } : {}),
          store: false,
        },
        { timeout_ms: RYO_AI_TIMEOUT_MS }
      );

      const text = (interaction.output_text || '').trim();
      if (!text) {
        return buildUnavailableReply(lang, 'empty_response');
      }

      return {
        text,
        groundedSource: 'Ryo AI · Grounded on Live Account Records',
        engine: 'gemini',
        category:
          query.toLowerCase().includes('how') ||
          query.toLowerCase().includes('improve') ||
          query.toLowerCase().includes('habit') ||
          query.includes('कैसे')
            ? 'education'
            : 'factual_summary',
      };
    } catch (err) {
      lastErr = err;
      if (attempt < RYO_AI_MAX_RETRIES && isTransientAiError(err)) {
        await new Promise((r) => setTimeout(r, 500));
        continue;
      }
      break;
    }
  }

  const msg = lastErr instanceof Error ? lastErr.message.toLowerCase() : '';
  console.warn('[Ryo AI] Gemini call unavailable:', lastErr instanceof Error ? lastErr.message : lastErr);
  return buildUnavailableReply(lang, msg.includes('timeout') ? 'timeout' : 'upstream_error');
}
