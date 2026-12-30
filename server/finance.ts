import type Database from 'better-sqlite3';
import { TRANSACTION_REWARD_RULES } from '../shared/financeCatalog.ts';

export type DueLifecycleStatus = 'PAID' | 'OVERDUE' | 'DUE_TODAY' | 'DUE_TOMORROW' | 'UPCOMING';

export interface DueCalculation {
  status: DueLifecycleStatus;
  label: string;
  labelHi: string;
  urgentDaysLeft: number;
  isOverdue: boolean;
}

export function getTodayIsoDate(referenceDate?: Date): string {
  const now = referenceDate ?? new Date();
  // Normalize to Asia/Kolkata calendar date (YYYY-MM-DD)
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return parts;
}

export function addDaysIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function formatReadableDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function calculateDueStatus(dueDateIso: string, isPaid: boolean, referenceDate?: Date): DueCalculation {
  if (isPaid) {
    return {
      status: 'PAID',
      label: 'Paid',
      labelHi: 'भुगतान पूर्ण',
      urgentDaysLeft: 999,
      isOverdue: false,
    };
  }

  const todayIso = getTodayIsoDate(referenceDate);
  const [ty, tm, td] = todayIso.split('-').map(Number);
  const [dy, dm, dd] = dueDateIso.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const dueUtc = Date.UTC(dy, dm - 1, dd);
  const diffDays = Math.round((dueUtc - todayUtc) / 86_400_000);

  if (diffDays < 0) {
    const overdueDays = Math.abs(diffDays);
    return {
      status: 'OVERDUE',
      label: `Overdue by ${overdueDays} ${overdueDays === 1 ? 'day' : 'days'}`,
      labelHi: `${overdueDays} दिन बकाया (अतिदेय)`,
      urgentDaysLeft: diffDays,
      isOverdue: true,
    };
  }
  if (diffDays === 0) {
    return {
      status: 'DUE_TODAY',
      label: 'Due Today',
      labelHi: 'आज देय',
      urgentDaysLeft: 0,
      isOverdue: false,
    };
  }
  if (diffDays === 1) {
    return {
      status: 'DUE_TOMORROW',
      label: 'Due Tomorrow',
      labelHi: 'कल देय',
      urgentDaysLeft: 1,
      isOverdue: false,
    };
  }
  return {
    status: 'UPCOMING',
    label: `Due in ${diffDays} days`,
    labelHi: `${diffDays} दिनों में देय`,
    urgentDaysLeft: diffDays,
    isOverdue: false,
  };
}

export interface ObligationItem {
  id: string;
  kind: 'Credit Card' | 'Loan EMI' | 'Utility Bill';
  title: string;
  subtitle: string;
  amount: number;
  dueDate: string;
  dueStatus: DueCalculation;
  heldAmount: number;
}

export interface DuesReadinessReport {
  status: 'COVERED' | 'TIGHT' | 'SHORTFALL';
  totalLedgerBalance: number;
  totalPendingDebits: number;
  totalApplicableHolds: number;
  totalAvailableFunds: number;
  totalDueObligations: number;
  cardsDueTotal: number;
  loansDueTotal: number;
  utilitiesDueTotal: number;
  surplusOrShortfall: number;
  coverageRatioPct: number;
  overdueCount: number;
  dueTodayCount: number;
  dueSoonCount: number;
  warnings: string[];
  warningsHi: string[];
  obligations: ObligationItem[];
  explanation: string;
  explanationHi: string;
}

export function computeDuesReadiness(db: Database.Database, userId: string): DuesReadinessReport {
  const bankRows = db
    .prepare(
      `SELECT id, ledger_balance, pending_debits, applicable_holds, account_type
       FROM bank_accounts WHERE user_id = ?`
    )
    .all(userId) as Array<{
    id: string;
    ledger_balance: number;
    pending_debits: number;
    applicable_holds: number;
    account_type: string;
  }>;

  // Only liquid bank balances (Savings) cover dues; RuPay Credit UPI is a credit line, not cash liquidity
  const liquidBanks = bankRows.filter((b) => b.account_type === 'Savings');
  const totalLedgerBalance = liquidBanks.reduce((s, b) => s + b.ledger_balance, 0);
  const totalPendingDebits = liquidBanks.reduce((s, b) => s + b.pending_debits, 0);
  const totalApplicableHolds = liquidBanks.reduce((s, b) => s + b.applicable_holds, 0);
  const totalAvailableFunds = Math.max(0, totalLedgerBalance - totalPendingDebits - totalApplicableHolds);

  // Track pending payment holds mapped to card_id or bill_id to prevent double counting
  const pendingTxns = db
    .prepare(
      `SELECT card_id, bill_id, amount FROM transactions WHERE user_id = ? AND status = 'Pending' AND direction = 'debit'`
    )
    .all(userId) as Array<{ card_id: string | null; bill_id: string | null; amount: number }>;

  const pendingByCard = new Map<string, number>();
  const pendingByBill = new Map<string, number>();
  for (const pt of pendingTxns) {
    if (pt.card_id) pendingByCard.set(pt.card_id, (pendingByCard.get(pt.card_id) ?? 0) + pt.amount);
    if (pt.bill_id) pendingByBill.set(pt.bill_id, (pendingByBill.get(pt.bill_id) ?? 0) + pt.amount);
  }

  const cardRows = db
    .prepare(
      `SELECT id, bank_name, card_name, last_four, current_due, due_date
       FROM credit_cards WHERE user_id = ?`
    )
    .all(userId) as Array<{
    id: string;
    bank_name: string;
    card_name: string;
    last_four: string;
    current_due: number;
    due_date: string;
  }>;

  const billRows = db
    .prepare(
      `SELECT id, category, biller_name, consumer_number, bill_amount, due_date, status
       FROM utility_bills WHERE user_id = ?`
    )
    .all(userId) as Array<{
    id: string;
    category: string;
    biller_name: string;
    consumer_number: string;
    bill_amount: number;
    due_date: string;
    status: string;
  }>;

  const obligations: ObligationItem[] = [];
  let cardsDueTotal = 0;
  let loansDueTotal = 0;
  let utilitiesDueTotal = 0;

  for (const card of cardRows) {
    if (card.current_due <= 0) continue;
    const held = Math.min(card.current_due, pendingByCard.get(card.id) ?? 0);
    const netDue = Math.max(0, card.current_due - held);
    if (netDue <= 0) continue;
    cardsDueTotal += netDue;
    obligations.push({
      id: card.id,
      kind: 'Credit Card',
      title: `${card.bank_name} ${card.card_name}`,
      subtitle: `•••• ${card.last_four}${held > 0 ? ` (₹${held.toLocaleString('en-IN')} processing)` : ''}`,
      amount: netDue,
      dueDate: card.due_date,
      dueStatus: calculateDueStatus(card.due_date, false),
      heldAmount: held,
    });
  }

  for (const bill of billRows) {
    if (bill.status === 'PAID') continue;
    const held = Math.min(bill.bill_amount, pendingByBill.get(bill.id) ?? 0);
    const netDue = Math.max(0, bill.bill_amount - held);
    if (netDue <= 0) continue;
    const isLoan = bill.category === 'Loans';
    if (isLoan) {
      loansDueTotal += netDue;
    } else {
      utilitiesDueTotal += netDue;
    }
    obligations.push({
      id: bill.id,
      kind: isLoan ? 'Loan EMI' : 'Utility Bill',
      title: bill.biller_name,
      subtitle: `${bill.category} · ${bill.consumer_number}`,
      amount: netDue,
      dueDate: bill.due_date,
      dueStatus: calculateDueStatus(bill.due_date, false),
      heldAmount: held,
    });
  }

  obligations.sort((a, b) => a.dueStatus.urgentDaysLeft - b.dueStatus.urgentDaysLeft);

  const totalDueObligations = cardsDueTotal + loansDueTotal + utilitiesDueTotal;
  const surplusOrShortfall = totalAvailableFunds - totalDueObligations;
  const coverageRatioPct =
    totalDueObligations === 0 ? 100 : Math.min(200, Math.round((totalAvailableFunds / totalDueObligations) * 100));

  const overdueCount = obligations.filter((o) => o.dueStatus.status === 'OVERDUE').length;
  const dueTodayCount = obligations.filter((o) => o.dueStatus.status === 'DUE_TODAY').length;
  const dueSoonCount = obligations.filter(
    (o) => o.dueStatus.urgentDaysLeft >= 0 && o.dueStatus.urgentDaysLeft <= 3
  ).length;

  let status: 'COVERED' | 'TIGHT' | 'SHORTFALL' = 'COVERED';
  const tightThreshold = Math.max(10000, Math.round(totalDueObligations * 0.15));
  if (surplusOrShortfall < 0) {
    status = 'SHORTFALL';
  } else if (totalDueObligations > 0 && surplusOrShortfall < tightThreshold) {
    status = 'TIGHT';
  }

  const warnings: string[] = [];
  const warningsHi: string[] = [];
  if (surplusOrShortfall < 0) {
    const gap = Math.abs(surplusOrShortfall);
    warnings.push(`Shortfall of ₹${gap.toLocaleString('en-IN')} across current bank balances vs upcoming dues.`);
    warningsHi.push(`आपकी वर्तमान बैंक शेष राशि और देय बिलों में ₹${gap.toLocaleString('en-IN')} की कमी है।`);
  }
  if (overdueCount > 0) {
    warnings.push(`${overdueCount} obligation${overdueCount > 1 ? 's are' : ' is'} already overdue — settle immediately to avoid late fees.`);
    warningsHi.push(`${overdueCount} बिल अतिदेय हैं — लेट फीस से बचने के लिए तुरंत भुगतान करें।`);
  }
  if (dueTodayCount > 0) {
    warnings.push(`${dueTodayCount} payment${dueTodayCount > 1 ? 's are' : ' is'} due today.`);
    warningsHi.push(`${dueTodayCount} भुगतान आज देय है।`);
  }
  if (totalPendingDebits > 0) {
    warnings.push(`₹${totalPendingDebits.toLocaleString('en-IN')} is held for pending UPI/BBPS settlement.`);
    warningsHi.push(`₹${totalPendingDebits.toLocaleString('en-IN')} लंबित UPI/BBPS निपटान के लिए होल्ड पर है।`);
  }

  const explanation =
    totalDueObligations === 0
      ? `All tracked card bills, loan EMIs, and utility obligations are paid. You have ₹${totalAvailableFunds.toLocaleString('en-IN')} available.`
      : status === 'COVERED'
      ? `Your available bank funds (₹${totalAvailableFunds.toLocaleString('en-IN')}) comfortably cover all ₹${totalDueObligations.toLocaleString('en-IN')} in unpaid dues with ₹${surplusOrShortfall.toLocaleString('en-IN')} buffer.`
      : status === 'TIGHT'
      ? `Your available bank funds (₹${totalAvailableFunds.toLocaleString('en-IN')}) cover your ₹${totalDueObligations.toLocaleString('en-IN')} dues, leaving a narrow ₹${surplusOrShortfall.toLocaleString('en-IN')} buffer.`
      : `Available bank funds (₹${totalAvailableFunds.toLocaleString('en-IN')}) fall short of ₹${totalDueObligations.toLocaleString('en-IN')} total dues by ₹${Math.abs(surplusOrShortfall).toLocaleString('en-IN')}.`;

  const explanationHi =
    totalDueObligations === 0
      ? `सभी कार्ड बिल, लोन EMI और यूटिलिटी बिल चुकता हैं। आपके पास ₹${totalAvailableFunds.toLocaleString('en-IN')} उपलब्ध हैं।`
      : status === 'COVERED'
      ? `आपका उपलब्ध बैंक बैलेंस (₹${totalAvailableFunds.toLocaleString('en-IN')}) सभी ₹${totalDueObligations.toLocaleString('en-IN')} देय बिलों को ₹${surplusOrShortfall.toLocaleString('en-IN')} के बफर के साथ कवर करता है।`
      : status === 'TIGHT'
      ? `आपका उपलब्ध बैलेंस (₹${totalAvailableFunds.toLocaleString('en-IN')}) ₹${totalDueObligations.toLocaleString('en-IN')} देय राशि को कवर करता है, लेकिन केवल ₹${surplusOrShortfall.toLocaleString('en-IN')} का बफर बचा है।`
      : `उपलब्ध बैंक बैलेंस (₹${totalAvailableFunds.toLocaleString('en-IN')}) कुल देय राशि ₹${totalDueObligations.toLocaleString('en-IN')} से ₹${Math.abs(surplusOrShortfall).toLocaleString('en-IN')} कम है।`;

  return {
    status,
    totalLedgerBalance,
    totalPendingDebits,
    totalApplicableHolds,
    totalAvailableFunds,
    totalDueObligations,
    cardsDueTotal,
    loansDueTotal,
    utilitiesDueTotal,
    surplusOrShortfall,
    coverageRatioPct,
    overdueCount,
    dueTodayCount,
    dueSoonCount,
    warnings,
    warningsHi,
    obligations,
    explanation,
    explanationHi,
  };
}

export interface ExactCashbackResult {
  eligible: boolean;
  amount: number;
  campaignId: string | null;
  merchantId: string | null;
  campaignTitle: string | null;
  remainingMonthlyCap: number;
  ruleLabel: string;
  ruleLabelHi: string;
}

export const GLOBAL_MONTHLY_CASHBACK_CAP = 750;

export function getMonthlyCashbackUsed(db: Database.Database, userId: string, monthKey?: string): number {
  const key = monthKey || getTodayIsoDate().slice(0, 7);
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM cashback_ledger WHERE user_id = ? AND month_key = ? AND status != 'EXPIRED'`
    )
    .get(userId, key) as { total: number };
  return row?.total ?? 0;
}

export function evaluateExactCashback(
  db: Database.Database,
  userId: string,
  params: {
    kind: 'upi' | 'bill';
    category?: string;
    merchantId?: string;
    vpa?: string;
    amount: number;
  }
): ExactCashbackResult {
  const todayIso = getTodayIsoDate();
  const monthKey = todayIso.slice(0, 7);
  const usedThisMonth = getMonthlyCashbackUsed(db, userId, monthKey);
  const remainingGlobalCap = Math.max(0, GLOBAL_MONTHLY_CASHBACK_CAP - usedThisMonth);

  if (!Number.isFinite(params.amount) || params.amount <= 0) {
    return {
      eligible: false,
      amount: 0,
      campaignId: null,
      merchantId: null,
      campaignTitle: null,
      remainingMonthlyCap: remainingGlobalCap,
      ruleLabel: 'Enter a valid payment amount to check cashback eligibility.',
      ruleLabelHi: 'कैशबैक पात्रता जांचने के लिए वैध राशि दर्ज करें।',
    };
  }

  if (remainingGlobalCap <= 0) {
    return {
      eligible: false,
      amount: 0,
      campaignId: null,
      merchantId: null,
      campaignTitle: null,
      remainingMonthlyCap: 0,
      ruleLabel: `Monthly cashback limit of ₹${GLOBAL_MONTHLY_CASHBACK_CAP} reached for ${monthKey}.`,
      ruleLabelHi: `${monthKey} के लिए ₹${GLOBAL_MONTHLY_CASHBACK_CAP} की मासिक कैशबैक सीमा पूरी हो चुकी है।`,
    };
  }

  type CampaignRow = {
    id: string;
    merchant_name: string;
    exact_vpa: string | null;
    exact_category: string | null;
    campaign_title: string;
    reward_type: 'flat' | 'pct';
    reward_value: number;
    max_cashback: number;
    min_spend: number;
    monthly_cap: number;
    valid_from: string;
    valid_until: string;
    active: number;
  };

  let campaign: CampaignRow | undefined;

  if (params.kind === 'upi') {
    const cleanVpa = (params.vpa || '').trim().toLowerCase();
    // STRICT EXACT MATCH ONLY: exact merchant ID or exact verified VPA. Never substring matching!
    if (params.merchantId) {
      campaign = db
        .prepare(
          `SELECT * FROM cashback_merchants
           WHERE id = ? AND active = 1 AND valid_from <= ? AND valid_until >= ?`
        )
        .get(params.merchantId, todayIso, todayIso) as CampaignRow | undefined;
    } else if (cleanVpa) {
      campaign = db
        .prepare(
          `SELECT * FROM cashback_merchants
           WHERE LOWER(exact_vpa) = ? AND active = 1 AND valid_from <= ? AND valid_until >= ?`
        )
        .get(cleanVpa, todayIso, todayIso) as CampaignRow | undefined;
    }
  } else if (params.kind === 'bill' && params.category) {
    campaign = db
      .prepare(
        `SELECT * FROM cashback_merchants
         WHERE exact_category = ? AND active = 1 AND valid_from <= ? AND valid_until >= ?`
      )
      .get(params.category, todayIso, todayIso) as CampaignRow | undefined;
  }

  if (!campaign) {
    const ruleKey =
      params.category === 'Credit Card'
        ? 'card_bill'
        : params.category === 'Loans'
        ? 'loan_emi'
        : 'utility_bill';
    const rewardRule = TRANSACTION_REWARD_RULES[ruleKey];
    const maxCoins = Math.max(...rewardRule.buckets.map((b) => b.coins));
    return {
      eligible: false,
      amount: 0,
      campaignId: null,
      merchantId: null,
      campaignTitle: null,
      remainingMonthlyCap: remainingGlobalCap,
      ruleLabel:
        params.kind === 'upi'
          ? 'Standard UPI transfer · Only verified partner merchants qualify for instant cashback.'
          : `Standard BBPS · ${params.category || 'This category'} qualifies for up to ${maxCoins} RUPYO Coins on ₹${rewardRule.minAmountRupees.toLocaleString('en-IN')}+ (no instant cashback).`,
      ruleLabelHi:
        params.kind === 'upi'
          ? 'मानक UPI ट्रांसफर · केवल सत्यापित पार्टनर मर्चेंट पर कैशबैक लागू है।'
          : `मानक BBPS · ₹${rewardRule.minAmountRupees.toLocaleString('en-IN')}+ के ${params.category || 'बिल'} पर अधिकतम ${maxCoins} RUPYO कॉइन (तुरंत कैशबैक नहीं)।`,
    };
  }

  const usedInCampaignRow = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total FROM cashback_ledger
       WHERE user_id = ? AND campaign_id = ? AND month_key = ? AND status != 'EXPIRED'`
    )
    .get(userId, campaign.id, monthKey) as { total: number };
  const remainingCampaignCap = Math.max(0, campaign.monthly_cap - (usedInCampaignRow?.total ?? 0));
  const effectiveCap = Math.min(remainingGlobalCap, remainingCampaignCap);

  if (effectiveCap <= 0) {
    return {
      eligible: false,
      amount: 0,
      campaignId: campaign.id,
      merchantId: campaign.id,
      campaignTitle: campaign.campaign_title,
      remainingMonthlyCap: 0,
      ruleLabel: `${campaign.merchant_name} monthly cashback cap reached.`,
      ruleLabelHi: `${campaign.merchant_name} की मासिक कैशबैक सीमा पूरी हो चुकी है।`,
    };
  }

  if (params.amount < campaign.min_spend) {
    return {
      eligible: false,
      amount: 0,
      campaignId: campaign.id,
      merchantId: campaign.id,
      campaignTitle: campaign.campaign_title,
      remainingMonthlyCap: effectiveCap,
      ruleLabel: `No Cashback · Spend ₹${campaign.min_spend.toLocaleString('en-IN')}+ on ${campaign.merchant_name} to unlock cashback.`,
      ruleLabelHi: `कैशबैक नहीं · कैशबैक के लिए ${campaign.merchant_name} पर कम से कम ₹${campaign.min_spend.toLocaleString('en-IN')} खर्च करें।`,
    };
  }

  const rawReward =
    campaign.reward_type === 'flat'
      ? campaign.reward_value
      : Math.min(campaign.max_cashback, Math.round((params.amount * campaign.reward_value) / 100));
  const finalReward = Math.min(effectiveCap, rawReward);

  return {
    eligible: finalReward > 0,
    amount: finalReward,
    campaignId: campaign.id,
    merchantId: campaign.id,
    campaignTitle: campaign.campaign_title,
    remainingMonthlyCap: effectiveCap,
    ruleLabel: `Cashback Eligible · ${campaign.campaign_title} (Cap left ₹${effectiveCap})`,
    ruleLabelHi: `कैशबैक पात्र · ${campaign.campaign_title} (शेष सीमा ₹${effectiveCap})`,
  };
}

export interface CashbackOptimiserItem {
  campaignId: string;
  merchantName: string;
  category: string;
  minSpend: number;
  estimatedReward: number;
  remainingCap: number;
  validUntil: string;
  actionable: boolean;
  suppressionReason?: string;
  suggestion: string;
  suggestionHi: string;
}

export interface CashbackOptimiserSummary {
  monthlyCap: number;
  usedThisMonth: number;
  remainingCap: number;
  readinessStatus: 'COVERED' | 'TIGHT' | 'SHORTFALL';
  liquidityGuardActive: boolean;
  guardMessage: string;
  guardMessageHi: string;
  opportunities: CashbackOptimiserItem[];
}

export function computeCashbackOptimiser(db: Database.Database, userId: string): CashbackOptimiserSummary {
  const todayIso = getTodayIsoDate();
  const monthKey = todayIso.slice(0, 7);
  const usedThisMonth = getMonthlyCashbackUsed(db, userId, monthKey);
  const remainingCap = Math.max(0, GLOBAL_MONTHLY_CASHBACK_CAP - usedThisMonth);
  const readiness = computeDuesReadiness(db, userId);

  const campaigns = db
    .prepare(
      `SELECT * FROM cashback_merchants
       WHERE active = 1 AND valid_from <= ? AND valid_until >= ?
       ORDER BY max_cashback DESC`
    )
    .all(todayIso, todayIso) as Array<{
    id: string;
    merchant_name: string;
    exact_vpa: string | null;
    exact_category: string | null;
    campaign_title: string;
    reward_type: 'flat' | 'pct';
    reward_value: number;
    max_cashback: number;
    min_spend: number;
    monthly_cap: number;
    valid_until: string;
  }>;

  const liquidityGuardActive = readiness.status === 'SHORTFALL' || readiness.surplusOrShortfall < 3000;
  const guardMessage =
    readiness.status === 'SHORTFALL'
      ? `Extra-spend suggestions paused: you currently have a ₹${Math.abs(readiness.surplusOrShortfall).toLocaleString('en-IN')} dues shortfall.`
      : liquidityGuardActive
      ? `Conservative mode: only ₹${readiness.surplusOrShortfall.toLocaleString('en-IN')} buffer remains after dues — avoid extra discretionary spend.`
      : `Your dues are covered with ₹${readiness.surplusOrShortfall.toLocaleString('en-IN')} buffer. Prioritize required bills that unlock remaining ₹${remainingCap} cashback.`;

  const guardMessageHi =
    readiness.status === 'SHORTFALL'
      ? `अतिरिक्त खर्च सुझाव रोके गए हैं: देय बिलों की तुलना में ₹${Math.abs(readiness.surplusOrShortfall).toLocaleString('en-IN')} की कमी है।`
      : liquidityGuardActive
      ? `सुरक्षित मोड: बिलों के बाद केवल ₹${readiness.surplusOrShortfall.toLocaleString('en-IN')} बफर बचा है — अतिरिक्त खर्च टालें।`
      : `आपके सभी बिल कवर हैं और ₹${readiness.surplusOrShortfall.toLocaleString('en-IN')} का बफर है। आवश्यक बिलों से ₹${remainingCap} तक कैशबैक पाएं।`;

  const opportunities: CashbackOptimiserItem[] = [];

  for (const camp of campaigns) {
    const usedRow = db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total FROM cashback_ledger
         WHERE user_id = ? AND campaign_id = ? AND month_key = ? AND status != 'EXPIRED'`
      )
      .get(userId, camp.id, monthKey) as { total: number };
    const campCapLeft = Math.min(remainingCap, Math.max(0, camp.monthly_cap - (usedRow?.total ?? 0)));
    if (campCapLeft <= 0) continue;

    const estReward = Math.min(
      campCapLeft,
      camp.reward_type === 'flat' ? camp.reward_value : camp.max_cashback
    );
    const isObligationCategory = camp.exact_category === 'Credit Card' || camp.exact_category === 'Electricity' || camp.exact_category === 'Loans';
    const wouldBreachBuffer = !isObligationCategory && (readiness.status === 'SHORTFALL' || readiness.surplusOrShortfall - camp.min_spend < 2500);

    opportunities.push({
      campaignId: camp.id,
      merchantName: camp.merchant_name,
      category: camp.exact_category || 'Partner UPI',
      minSpend: camp.min_spend,
      estimatedReward: estReward,
      remainingCap: campCapLeft,
      validUntil: camp.valid_until,
      actionable: !wouldBreachBuffer,
      suppressionReason: wouldBreachBuffer
        ? 'Paused by Dues Readiness Guard — keep funds reserved for upcoming dues.'
        : undefined,
      suggestion: isObligationCategory
        ? `Pay an existing ${camp.merchant_name} obligation (≥ ₹${camp.min_spend.toLocaleString('en-IN')}) to earn up to ₹${estReward}.`
        : wouldBreachBuffer
        ? `Requires ₹${camp.min_spend.toLocaleString('en-IN')} spend — skipped to protect bill coverage.`
        : `Spend ₹${camp.min_spend.toLocaleString('en-IN')}+ at ${camp.merchant_name} before ${formatReadableDate(camp.valid_until)} for ₹${estReward} cashback.`,
      suggestionHi: isObligationCategory
        ? `${camp.merchant_name} के ₹${camp.min_spend.toLocaleString('en-IN')}+ देय बिल के भुगतान पर ₹${estReward} तक कैशबैक पाएं।`
        : wouldBreachBuffer
        ? `₹${camp.min_spend.toLocaleString('en-IN')} खर्च की आवश्यकता — बिल कवरेज सुरक्षित रखने के लिए रोका गया।`
        : `${formatReadableDate(camp.valid_until)} से पहले ${camp.merchant_name} पर ₹${camp.min_spend.toLocaleString('en-IN')}+ खर्च पर ₹${estReward} कैशबैक।`,
    });
  }

  return {
    monthlyCap: GLOBAL_MONTHLY_CASHBACK_CAP,
    usedThisMonth,
    remainingCap,
    readinessStatus: readiness.status,
    liquidityGuardActive,
    guardMessage,
    guardMessageHi,
    opportunities: opportunities.slice(0, 5),
  };
}

export interface DetectedSubscription {
  id: string;
  merchant: string;
  cadence: 'Monthly' | 'Quarterly';
  currentAmount: number;
  previousAmount: number;
  priceIncrease: number;
  priceIncreasePct: number;
  lastChargedDate: string;
  nextRenewalDate: string;
  paymentSource: string;
  occurrences: number;
  status: 'PRICE_HIKE' | 'ACTIVE';
}

export function computeSubscriptionWatchdog(db: Database.Database, userId: string): {
  subscriptions: DetectedSubscription[];
  monthlyRunRate: number;
  priceHikeCount: number;
} {
  const rows = db
    .prepare(
      `SELECT id, title, category, amount, payment_source, created_at
       FROM transactions
       WHERE user_id = ? AND category = 'Subscription' AND status = 'Success'
       ORDER BY created_at ASC`
    )
    .all(userId) as Array<{
    id: string;
    title: string;
    category: string;
    amount: number;
    payment_source: string;
    created_at: number;
  }>;

  const grouped = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = r.title.trim();
    const list = grouped.get(key) || [];
    list.push(r);
    grouped.set(key, list);
  }

  const subscriptions: DetectedSubscription[] = [];

  for (const [merchant, txns] of grouped.entries()) {
    if (txns.length < 2) continue;
    const latest = txns[txns.length - 1];
    const prior = txns[txns.length - 2];
    const avgGapDays =
      txns.length >= 2
        ? Math.round((latest.created_at - txns[0].created_at) / ((txns.length - 1) * 86_400_000))
        : 30;
    const cadence: 'Monthly' | 'Quarterly' = avgGapDays > 60 ? 'Quarterly' : 'Monthly';
    const nextRenewalMs = latest.created_at + (cadence === 'Quarterly' ? 90 : 30) * 86_400_000;
    const priceIncrease = latest.amount - prior.amount;
    const priceIncreasePct = prior.amount > 0 ? Math.round((priceIncrease / prior.amount) * 100) : 0;

    subscriptions.push({
      id: `sub-${merchant.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      merchant,
      cadence,
      currentAmount: latest.amount,
      previousAmount: prior.amount,
      priceIncrease: Math.max(0, priceIncrease),
      priceIncreasePct: Math.max(0, priceIncreasePct),
      lastChargedDate: formatReadableDate(new Date(latest.created_at).toISOString().slice(0, 10)),
      nextRenewalDate: formatReadableDate(new Date(nextRenewalMs).toISOString().slice(0, 10)),
      paymentSource: latest.payment_source,
      occurrences: txns.length,
      status: priceIncrease > 0 ? 'PRICE_HIKE' : 'ACTIVE',
    });
  }

  subscriptions.sort((a, b) => b.priceIncrease - a.priceIncrease || b.currentAmount - a.currentAmount);

  const monthlyRunRate = Math.round(
    subscriptions.reduce(
      (sum, s) => sum + (s.cadence === 'Quarterly' ? s.currentAmount / 3 : s.currentAmount),
      0
    )
  );

  return {
    subscriptions,
    monthlyRunRate,
    priceHikeCount: subscriptions.filter((s) => s.status === 'PRICE_HIKE').length,
  };
}
