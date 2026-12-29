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

function formatInr(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

function buildGroundedContextSummary(db: Database.Database, userId: string) {
  const user = db
    .prepare(`SELECT full_name, cibil_score, cashback_balance, rewards_balance FROM users WHERE id = ?`)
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

  const recentTransactions = db
    .prepare(
      `SELECT title, kind, category, amount, direction, status, timestamp
       FROM transactions
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 12`
    )
    .all(userId) as GroundedTxnRow[];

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
    recentTransactions: recentTransactions.slice(0, 8).map((t) => ({
      title: t.title,
      category: t.category || t.kind,
      amountInr: t.amount,
      direction: t.direction,
      status: t.status,
      timestamp: t.timestamp,
    })),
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

function buildFallbackReply(
  query: string,
  lang: 'en' | 'hi',
  ctx: ReturnType<typeof buildGroundedContextSummary>
): RyoAiReply {
  const q = query.toLowerCase();
  const {
    readiness,
    optimiser,
    watchdog,
    cardsWithUtil,
    recentTransactions,
    alerts,
    cibilScore,
    totalCardDue,
    totalCreditLimit,
    aggregateUtilizationPct,
    completedHabitCount,
    pendingHabits,
  } = ctx;
  const openAlerts = alerts.filter((a) => !a.resolved);

  // 1. "How much do I owe this month?" / total dues breakdown
  if (
    q.includes('how much') ||
    q.includes('owe') ||
    q.includes('this month') ||
    q.includes('total due') ||
    q.includes('कितना बकाया') ||
    q.includes('इस महीने')
  ) {
    const parts: string[] = [];
    if (readiness.cardsDueTotal > 0) {
      parts.push(
        lang === 'hi'
          ? `क्रेडिट कार्ड बकाया ${formatInr(readiness.cardsDueTotal)}`
          : `credit cards ${formatInr(readiness.cardsDueTotal)}`
      );
    }
    if (readiness.loansDueTotal > 0) {
      parts.push(
        lang === 'hi'
          ? `लोन EMI ${formatInr(readiness.loansDueTotal)}`
          : `loan EMIs ${formatInr(readiness.loansDueTotal)}`
      );
    }
    if (readiness.utilitiesDueTotal > 0) {
      parts.push(
        lang === 'hi'
          ? `यूटिलिटी बिल ${formatInr(readiness.utilitiesDueTotal)}`
          : `utility bills ${formatInr(readiness.utilitiesDueTotal)}`
      );
    }
    const breakdown = parts.length > 0 ? parts.join(', ') : lang === 'hi' ? 'कोई बकाया नहीं' : 'no unpaid balances';
    const text =
      readiness.totalDueObligations === 0
        ? lang === 'hi'
          ? 'इस समय आपका कोई बकाया बिल या क्रेडिट कार्ड भुगतान शेष नहीं है।'
          : 'You currently have ₹0 in unpaid credit card dues, loan EMIs, or bills.'
        : lang === 'hi'
        ? `आपका कुल बकाया ${formatInr(readiness.totalDueObligations)} है (${breakdown})। उपलब्ध बैंक बैलेंस ${formatInr(readiness.totalAvailableFunds)} है।`
        : `You owe ${formatInr(readiness.totalDueObligations)} in unpaid obligations right now (${breakdown}). Your linked savings accounts hold ${formatInr(readiness.totalAvailableFunds)} available.`;

    return {
      text,
      groundedSource: 'Live Cards, Bills & Account Ledger',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  // 2. "Which bill is due next?"
  if (
    q.includes('which bill') ||
    q.includes('due next') ||
    q.includes('next bill') ||
    q.includes('next due') ||
    q.includes('upcoming') ||
    q.includes('अगला बिल') ||
    q.includes('कौन सा बिल')
  ) {
    const nextDue = readiness.obligations[0];
    if (!nextDue) {
      return {
        text:
          lang === 'hi'
            ? 'आपके सभी मौजूदा कार्ड और बिल चुकता हैं। कोई आगामी भुगतान लंबित नहीं है।'
            : 'All your recorded cards and bills are settled — no upcoming payments are currently due.',
        groundedSource: 'Upcoming Payments · Live Records',
        engine: 'grounded_fallback',
        category: 'factual_summary',
      };
    }
    const text =
      lang === 'hi'
        ? `अगला देय भुगतान "${nextDue.title}" (${nextDue.kind}) है: राशि ${formatInr(nextDue.amount)}, स्थिति: ${nextDue.dueStatus.labelHi} (तिथि ${nextDue.dueDate})।`
        : `Your next due payment is ${nextDue.title} (${nextDue.kind}) for ${formatInr(nextDue.amount)}, currently ${nextDue.dueStatus.label} (due ${nextDue.dueDate}).`;
    return {
      text,
      groundedSource: 'Upcoming Payments · Live Records',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  // 3. "Show my recent transactions"
  if (
    q.includes('transaction') ||
    q.includes('recent') ||
    q.includes('activity') ||
    q.includes('spend') ||
    q.includes('लेन-देन') ||
    q.includes('ट्रांजेक्शन')
  ) {
    if (recentTransactions.length === 0) {
      return {
        text:
          lang === 'hi'
            ? 'अभी आपके खाते में कोई दर्ज लेन-देन नहीं है।'
            : 'No transactions have been recorded in your account yet.',
        groundedSource: 'Transaction History · Live Ledger',
        engine: 'grounded_fallback',
        category: 'factual_summary',
      };
    }
    const topTxns = recentTransactions.slice(0, 4).map((t) => {
      const sign = t.status === 'Pending' || t.status === 'Failed' ? '' : t.direction === 'credit' ? '+' : '-';
      const statusSuffix = t.status === 'Success' ? '' : ` [${t.status}]`;
      return `${t.title}: ${sign}${formatInr(t.amount)}${statusSuffix} (${t.timestamp})`;
    });
    const text =
      lang === 'hi'
        ? `आपके हाल के ${Math.min(4, recentTransactions.length)} लेन-देन: ${topTxns.join('; ')}।`
        : `Your latest ${Math.min(4, recentTransactions.length)} recorded transactions: ${topTxns.join('; ')}.`;
    return {
      text,
      groundedSource: 'Transaction History · Live Ledger',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  // 4. "What is my credit utilisation?"
  if (
    q.includes('utilis') ||
    q.includes('utiliz') ||
    q.includes('limit') ||
    q.includes('उपयोग')
  ) {
    if (cardsWithUtil.length === 0 || totalCreditLimit === 0) {
      return {
        text:
          lang === 'hi'
            ? 'क्रेडिट उपयोग की गणना के लिए अभी कोई सक्रिय क्रेडिट कार्ड सीमा लिंक नहीं है।'
            : 'Link a credit card with an active credit limit to track your credit utilisation.',
        groundedSource: 'Linked Credit Cards · Live Records',
        engine: 'grounded_fallback',
        category: 'factual_summary',
      };
    }
    const highestCard = [...cardsWithUtil].sort((a, b) => b.utilizationPct - a.utilizationPct)[0];
    const healthNoteEn =
      aggregateUtilizationPct > 30
        ? 'This is above the commonly recommended 30% guideline.'
        : 'This is within the commonly recommended under-30% guideline.';
    const healthNoteHi =
      aggregateUtilizationPct > 30
        ? 'यह सामान्य 30% सुझाव सीमा से ऊपर है।'
        : 'यह सामान्य 30% सुझाव सीमा के भीतर है।';
    return {
      text:
        lang === 'hi'
          ? `आपका कुल क्रेडिट उपयोग ${aggregateUtilizationPct}% है (${formatInr(totalCardDue)} / ${formatInr(totalCreditLimit)})। सबसे अधिक उपयोग: ${highestCard.bankName} (${highestCard.utilizationPct}%)। ${healthNoteHi}`
          : `Your aggregate credit utilisation is ${aggregateUtilizationPct}% (${formatInr(totalCardDue)} used of ${formatInr(totalCreditLimit)} total limit). Highest card: ${highestCard.bankName} at ${highestCard.utilizationPct}%. ${healthNoteEn}`,
      groundedSource: 'Linked Credit Cards · Live Records',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  // 5. "How can I improve my credit habits?"
  if (
    q.includes('habit') ||
    q.includes('improve') ||
    q.includes('credit score') ||
    q.includes('build credit') ||
    q.includes('सुधार') ||
    q.includes('आदत')
  ) {
    const tipsEn: string[] = [];
    const tipsHi: string[] = [];

    if (readiness.overdueCount > 0 || readiness.dueTodayCount > 0) {
      tipsEn.push(`clear ${readiness.overdueCount + readiness.dueTodayCount} urgent bill(s) first to protect payment history`);
      tipsHi.push(`भुगतान इतिहास सुरक्षित रखने के लिए पहले ${readiness.overdueCount + readiness.dueTodayCount} तत्काल बिल चुकाएँ`);
    } else {
      tipsEn.push('keep paying all dues on time');
      tipsHi.push('सभी बिल समय पर चुकाना जारी रखें');
    }

    if (totalCreditLimit > 0 && aggregateUtilizationPct > 30) {
      tipsEn.push(`bring card utilisation from ${aggregateUtilizationPct}% below 30%`);
      tipsHi.push(`कार्ड उपयोग को ${aggregateUtilizationPct}% से घटाकर 30% से कम करें`);
    } else if (totalCreditLimit > 0) {
      tipsEn.push(`maintain card utilisation below 30% (currently ${aggregateUtilizationPct}%)`);
      tipsHi.push(`कार्ड उपयोग 30% से कम बनाए रखें (अभी ${aggregateUtilizationPct}%)`);
    }

    if (pendingHabits.length > 0) {
      tipsEn.push(`complete "${pendingHabits[0].title}" in Credit Builder`);
      tipsHi.push(`Credit Builder में "${pendingHabits[0].title}" पूरा करें`);
    }

    return {
      text:
        lang === 'hi'
          ? `आपका सिमुलेटेड स्कोर ${cibilScore} है और आपने ${completedHabitCount}/${CREDIT_BUILDER_HABITS.length} क्रेडिट आदतें पूरी की हैं। मुख्य कदम: ${tipsHi.join('; ')}। (केवल शैक्षिक जानकारी — औपचारिक वित्तीय सलाह नहीं।)`
          : `Based on your simulated score of ${cibilScore} (${completedHabitCount}/${CREDIT_BUILDER_HABITS.length} Credit Builder habits completed), focus on: ${tipsEn.join('; ')}. (Educational guidance only — not personalized financial advice.)`,
      groundedSource: 'Credit Score Hub & Credit Builder',
      engine: 'grounded_fallback',
      category: 'education',
    };
  }

  // 6. Existing dues coverage intent
  if (
    q.includes('cover') ||
    q.includes('dues') ||
    q.includes('enough') ||
    q.includes('balance') ||
    q.includes('बकाया') ||
    q.includes('कवर')
  ) {
    return {
      text:
        lang === 'hi'
          ? `${readiness.explanationHi} (केवल शैक्षिक जानकारी — कोई निवेश सलाह नहीं।)`
          : `${readiness.explanation} (Factual account summary · Not personalized financial advice.)`,
      groundedSource: 'Can I Cover My Dues? · Live Account Ledger',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  // 7. Subscriptions intent
  if (q.includes('subscription') || q.includes('netflix') || q.includes('hike') || q.includes('सब्स्क्रिप्शन')) {
    const hike = watchdog.subscriptions.find((s) => s.status === 'PRICE_HIKE');
    const text = hike
      ? lang === 'hi'
        ? `आपके लेन-देन इतिहास में ${watchdog.subscriptions.length} आवर्ती सब्सक्रिप्शन मिले हैं (मासिक कुल ₹${watchdog.monthlyRunRate})। ${hike.merchant} में ₹${hike.previousAmount} से ₹${hike.currentAmount} (+₹${hike.priceIncrease}) की मूल्य वृद्धि मिली है।`
        : `Subscription Watchdog tracks ${watchdog.subscriptions.length} recurring plans (${formatInr(watchdog.monthlyRunRate)}/mo). Price increase flagged on ${hike.merchant}: ${formatInr(hike.previousAmount)} → ${formatInr(hike.currentAmount)} (+${formatInr(hike.priceIncrease)}).`
      : lang === 'hi'
      ? `वर्तमान में ${watchdog.subscriptions.length} सक्रिय सब्सक्रिप्शन हैं जिनका मासिक खर्च ₹${watchdog.monthlyRunRate} है।`
      : `You have ${watchdog.subscriptions.length} active recurring subscriptions totaling ${formatInr(watchdog.monthlyRunRate)}/mo with no recent price hikes.`;
    return {
      text,
      groundedSource: 'Subscription Watchdog · Transaction History',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  // 8. Cashback intent
  if (q.includes('cashback') || q.includes('optim') || q.includes('reward') || q.includes('कैशबैक')) {
    const topOpp = optimiser.opportunities.find((o) => o.actionable);
    const text =
      optimiser.liquidityGuardActive || !topOpp
        ? lang === 'hi'
          ? optimiser.guardMessageHi
          : optimiser.guardMessage
        : lang === 'hi'
        ? `इस महीने आपकी ₹${optimiser.remainingCap} कैशबैक सीमा शेष है। ${topOpp.suggestionHi}`
        : `You have ${formatInr(optimiser.remainingCap)} monthly cashback cap left. ${topOpp.suggestion}`;
    return {
      text,
      groundedSource: 'Cashback Optimiser · Campaign Rules',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  // 9. Shield alerts intent
  if (q.includes('hidden') || q.includes('fee') || q.includes('duplicate') || q.includes('alert') || q.includes('शुल्क')) {
    if (openAlerts.length === 0) {
      return {
        text:
          lang === 'hi'
            ? 'Ryo AI Shield में सभी चिह्नित शुल्क विवाद सुलझाए जा चुके हैं।'
            : 'All Ryo AI Shield fee and duplicate alerts are currently resolved.',
        groundedSource: 'Ryo AI Shield · Statement Audit',
        engine: 'grounded_fallback',
        category: 'factual_summary',
      };
    }
    const first = openAlerts[0];
    return {
      text:
        lang === 'hi'
          ? `Ryo AI Shield ने ${openAlerts.length} अलर्ट चिह्नित किए हैं, जिनमें "${first.title}" (${formatInr(first.amount)}) शामिल है। आप ऐप में हिंदी या अंग्रेजी विवाद ड्राफ्ट खोल सकते हैं।`
          : `Ryo AI Shield flagged ${openAlerts.length} open item(s), including "${first.title}" (${formatInr(first.amount)}). Open Ryo AI Shield to inspect or copy the dispute draft.`,
      groundedSource: 'Ryo AI Shield · Active Alerts',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  // 10. Score fallback
  if (q.includes('score') || q.includes('cibil') || q.includes('स्कोर')) {
    return {
      text:
        lang === 'hi'
          ? `आपका सिमुलेटेड शैक्षिक डेमो स्कोर ${cibilScore} है (ब्यूरो-सत्यापित नहीं)। शैक्षिक नियम: कार्ड उपयोग 30% से कम रखने (अभी ${aggregateUtilizationPct}%) और समय पर भुगतान करने से क्रेडिट स्वास्थ्य बेहतर रहता है।`
          : `Your simulated educational demo score is ${cibilScore} (not bureau-verified). Keeping aggregate credit utilisation below 30% (currently ${aggregateUtilizationPct}%) and paying on time are standard factors credit bureaus weigh positively.`,
      groundedSource: 'Credit Score Hub & Credit Builder',
      engine: 'grounded_fallback',
      category: 'education',
    };
  }

  const nextDue = readiness.obligations[0];
  return {
    text:
      lang === 'hi'
        ? `आपकी उपलब्ध बैंक राशि ${formatInr(readiness.totalAvailableFunds)} है और कुल बकाया ${formatInr(readiness.totalDueObligations)} है। ${nextDue ? `अगला देय भुगतान: ${nextDue.title} (${formatInr(nextDue.amount)}, ${nextDue.dueStatus.labelHi})।` : 'कोई बकाया बिल शेष नहीं है।'}`
        : `You have ${formatInr(readiness.totalAvailableFunds)} available across linked savings accounts against ${formatInr(readiness.totalDueObligations)} in unpaid dues across ${cardsWithUtil.length} card(s) and bills. ${nextDue ? `Next upcoming due: ${nextDue.title} for ${formatInr(nextDue.amount)} (${nextDue.dueStatus.label}).` : 'All dues are settled.'}`,
    groundedSource: 'Ryo AI · Live Account Context',
    engine: 'grounded_fallback',
    category: 'factual_summary',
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
    return buildFallbackReply(query, lang, ctx);
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const systemInstruction = [
      'You are Ryo AI, the intelligent financial assistant inside RUPYO.',
      'Answer strictly using the authenticated member snapshot provided in JSON. Never invent transactions, fees, balances, credit limits, utilisation percentages, bills, or scores.',
      'When listing recent transactions, only quote exact entries from recentTransactions.',
      'When asked about credit utilisation, cite aggregateUtilizationPct, totalCardDueInr, and totalCreditLimitInr exactly.',
      'Clearly distinguish factual account data / educational explanations from personalized financial, legal, or investment advice.',
      'Keep answers concise (2-4 crisp sentences), clear, and numeric in Indian Rupees (₹).',
      lang === 'hi'
        ? 'Respond primarily in natural, clear Hindi (Devanagari) with ₹ numbers.'
        : 'Respond in clear English with ₹ numbers.',
    ].join(' ');

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Authenticated Member Snapshot:\n${ctx.summaryText}\n\nMember Question: ${query}`,
      config: {
        systemInstruction,
        temperature: 0.2,
      },
    });

    const text = (response.text || '').trim();
    if (!text) {
      return buildFallbackReply(query, lang, ctx);
    }

    return {
      text,
      groundedSource: 'Ryo AI · Grounded on Verified Account Records',
      engine: 'gemini',
      category:
        query.toLowerCase().includes('how') || query.toLowerCase().includes('improve') || query.toLowerCase().includes('habit')
          ? 'education'
          : 'factual_summary',
    };
  } catch (err) {
    console.warn('[Ryo AI] Gemini call failed, using grounded local fallback:', err instanceof Error ? err.message : err);
    return buildFallbackReply(query, lang, ctx);
  }
}
