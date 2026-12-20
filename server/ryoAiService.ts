import { GoogleGenAI } from '@google/genai';
import type Database from 'better-sqlite3';
import { DEFAULT_DEMO_ELIGIBLE_SCORE } from '../shared/demoScore.ts';
import {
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

function buildGroundedContextSummary(db: Database.Database, userId: string): {
  summaryText: string;
  readiness: ReturnType<typeof computeDuesReadiness>;
  optimiser: ReturnType<typeof computeCashbackOptimiser>;
  watchdog: ReturnType<typeof computeSubscriptionWatchdog>;
  cards: Array<{ bank_name: string; card_name: string; last_four: string; current_due: number; due_date: string }>;
  alerts: Array<{ title: string; amount: number; category: string; resolved: number }>;
  cibilScore: number;
} {
  const user = db.prepare(`SELECT full_name, cibil_score, cashback_balance, rewards_balance FROM users WHERE id = ?`).get(
    userId
  ) as { full_name: string; cibil_score: number; cashback_balance: number; rewards_balance: number };

  const cards = db
    .prepare(`SELECT bank_name, card_name, last_four, current_due, due_date FROM credit_cards WHERE user_id = ?`)
    .all(userId) as Array<{ bank_name: string; card_name: string; last_four: string; current_due: number; due_date: string }>;

  const alerts = db
    .prepare(`SELECT title, amount, category, resolved FROM protect_alerts WHERE user_id = ?`)
    .all(userId) as Array<{ title: string; amount: number; category: string; resolved: number }>;

  const readiness = computeDuesReadiness(db, userId);
  const optimiser = computeCashbackOptimiser(db, userId);
  const watchdog = computeSubscriptionWatchdog(db, userId);

  const summaryText = JSON.stringify({
    memberName: user?.full_name || 'Member',
    cibilScore: user?.cibil_score ?? DEFAULT_DEMO_ELIGIBLE_SCORE,
    cashbackWalletInr: user?.cashback_balance ?? 0,
    rupyoCoins: user?.rewards_balance ?? 0,
    duesReadiness: {
      status: readiness.status,
      availableFundsInr: readiness.totalAvailableFunds,
      pendingHoldsInr: readiness.totalPendingDebits + readiness.totalApplicableHolds,
      totalUnpaidObligationsInr: readiness.totalDueObligations,
      surplusOrShortfallInr: readiness.surplusOrShortfall,
      overdueCount: readiness.overdueCount,
      dueTodayCount: readiness.dueTodayCount,
    },
    cards: cards.map((c) => ({
      name: `${c.bank_name} ${c.card_name} •••• ${c.last_four}`,
      dueInr: c.current_due,
      dueDate: c.due_date,
    })),
    openShieldAlerts: alerts.filter((a) => !a.resolved).map((a) => ({ title: a.title, amountInr: a.amount, category: a.category })),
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
    cards,
    alerts,
    cibilScore: user?.cibil_score ?? DEFAULT_DEMO_ELIGIBLE_SCORE,
  };
}

function buildFallbackReply(
  query: string,
  lang: 'en' | 'hi',
  ctx: ReturnType<typeof buildGroundedContextSummary>
): RyoAiReply {
  const q = query.toLowerCase();
  const { readiness, optimiser, watchdog, cards, alerts, cibilScore } = ctx;
  const openAlerts = alerts.filter((a) => !a.resolved);

  if (q.includes('cover') || q.includes('dues') || q.includes('enough') || q.includes('balance') || q.includes('बकाया') || q.includes('कवर')) {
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

  if (q.includes('subscription') || q.includes('netflix') || q.includes('hike') || q.includes('सब्स्क्रिप्शन')) {
    const hike = watchdog.subscriptions.find((s) => s.status === 'PRICE_HIKE');
    const text = hike
      ? lang === 'hi'
        ? `आपके लेन-देन इतिहास में ${watchdog.subscriptions.length} आवर्ती सब्सक्रिप्शन मिले हैं (मासिक कुल ₹${watchdog.monthlyRunRate})। ${hike.merchant} में ₹${hike.previousAmount} से ₹${hike.currentAmount} (+₹${hike.priceIncrease}) की मूल्य वृद्धि मिली है।`
        : `Subscription Watchdog tracks ${watchdog.subscriptions.length} recurring plans (₹${watchdog.monthlyRunRate.toLocaleString('en-IN')}/mo). Price increase flagged on ${hike.merchant}: ₹${hike.previousAmount} → ₹${hike.currentAmount} (+₹${hike.priceIncrease}).`
      : lang === 'hi'
      ? `वर्तमान में ${watchdog.subscriptions.length} सक्रिय सब्सक्रिप्शन हैं जिनका मासिक खर्च ₹${watchdog.monthlyRunRate} है।`
      : `You have ${watchdog.subscriptions.length} active recurring subscriptions totaling ₹${watchdog.monthlyRunRate.toLocaleString('en-IN')}/mo with no recent price hikes.`;
    return {
      text,
      groundedSource: 'Subscription Watchdog · Transaction History',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  if (q.includes('cashback') || q.includes('optim') || q.includes('reward') || q.includes('कैशबैक')) {
    const topOpp = optimiser.opportunities.find((o) => o.actionable);
    const text =
      optimiser.liquidityGuardActive || !topOpp
        ? lang === 'hi'
          ? optimiser.guardMessageHi
          : optimiser.guardMessage
        : lang === 'hi'
        ? `इस महीने आपकी ₹${optimiser.remainingCap} कैशबैक सीमा शेष है। ${topOpp.suggestionHi}`
        : `You have ₹${optimiser.remainingCap} monthly cashback cap left. ${topOpp.suggestion}`;
    return {
      text,
      groundedSource: 'Cashback Optimiser · Campaign Rules',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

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
          ? `Ryo AI Shield ने ${openAlerts.length} अलर्ट चिह्नित किए हैं, जिनमें "${first.title}" (₹${first.amount.toLocaleString('en-IN')}) शामिल है। आप ऐप में हिंदी या अंग्रेजी विवाद ड्राफ्ट खोल सकते हैं।`
          : `Ryo AI Shield flagged ${openAlerts.length} open item(s), including "${first.title}" (₹${first.amount.toLocaleString('en-IN')}). Open Ryo AI Shield to inspect or copy the dispute draft.`,
      groundedSource: 'Ryo AI Shield · Active Alerts',
      engine: 'grounded_fallback',
      category: 'factual_summary',
    };
  }

  if (q.includes('score') || q.includes('cibil') || q.includes('utilization') || q.includes('स्कोर')) {
    return {
      text:
        lang === 'hi'
          ? `आपका सिमुलेटेड शैक्षिक डेमो स्कोर ${cibilScore} है (ब्यूरो-सत्यापित नहीं)। शैक्षिक नियम: कार्ड उपयोग 30% से कम रखने और समय पर भुगतान करने से क्रेडिट स्वास्थ्य बेहतर रहता है।`
          : `Your simulated educational demo score is ${cibilScore} (not bureau-verified). Educational note: keeping aggregate credit utilization below 30% and maintaining 100% on-time payments are standard factors credit bureaus weigh positively (educational guidance, not credit advice).`,
      groundedSource: 'Credit Score Hub & Credit Builder',
      engine: 'grounded_fallback',
      category: 'education',
    };
  }

  const nextDue = readiness.obligations[0];
  return {
    text:
      lang === 'hi'
        ? `आपकी उपलब्ध बैंक राशि ₹${readiness.totalAvailableFunds.toLocaleString('en-IN')} है और कुल बकाया ₹${readiness.totalDueObligations.toLocaleString('en-IN')} है। ${nextDue ? `अगला देय भुगतान: ${nextDue.title} (₹${nextDue.amount.toLocaleString('en-IN')}, ${nextDue.dueStatus.labelHi})।` : 'कोई बकाया बिल शेष नहीं है।'}`
        : `You have ₹${readiness.totalAvailableFunds.toLocaleString('en-IN')} available across linked savings accounts against ₹${readiness.totalDueObligations.toLocaleString('en-IN')} in unpaid dues across ${cards.length} cards and bills. ${nextDue ? `Next upcoming due: ${nextDue.title} for ₹${nextDue.amount.toLocaleString('en-IN')} (${nextDue.dueStatus.label}).` : 'All dues are settled.'}`,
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
      'Answer strictly using the authenticated member snapshot provided in JSON. Never invent transactions, fees, balances, or scores.',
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
      category: query.toLowerCase().includes('how') || query.toLowerCase().includes('improve') ? 'education' : 'factual_summary',
    };
  } catch (err) {
    console.warn('[Ryo AI] Gemini call failed, using grounded local fallback:', err instanceof Error ? err.message : err);
    return buildFallbackReply(query, lang, ctx);
  }
}
