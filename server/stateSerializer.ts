import type Database from 'better-sqlite3';
import {
  calculateDueStatus,
  computeCashbackOptimiser,
  computeDuesReadiness,
  computeSubscriptionWatchdog,
  getTodayIsoDate,
} from './finance.ts';

export function buildClientState(db: Database.Database, userId: string) {
  const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId) as {
    id: string;
    mobile: string;
    full_name: string;
    email: string;
    pan_masked: string;
    kyc_verified: number;
    cibil_score: number;
    member_since: string;
    avatar_data: string | null;
    biometric_enabled: number;
    webauthn_cred_id: string | null;
    preferred_language: 'en' | 'hi';
    theme_mode: 'dark' | 'light';
    rewards_balance: number;
    cashback_balance: number;
    spin_remaining: number;
    scratch_available: number;
    last_reward_label: string | null;
    consent_json: string;
    credit_builder_json: string;
  };

  if (!user) return null;

  const sessions = db
    .prepare(
      `SELECT id, device, location, last_active FROM auth_sessions WHERE user_id = ? AND revoked = 0 ORDER BY expires_at DESC`
    )
    .all(userId) as Array<{ id: string; device: string; location: string; last_active: string }>;

  const bankRows = db
    .prepare(`SELECT * FROM bank_accounts WHERE user_id = ? ORDER BY is_primary DESC, bank_name ASC`)
    .all(userId) as Array<{
    id: string;
    bank_name: string;
    nickname: string;
    masked_account: string;
    ifsc: string;
    vpa: string;
    ledger_balance: number;
    pending_debits: number;
    applicable_holds: number;
    is_primary: number;
    upi_lite_enabled: number;
    upi_lite_balance: number;
    account_type: 'Savings' | 'RuPay Credit UPI';
  }>;

  const cardRows = db
    .prepare(`SELECT * FROM credit_cards WHERE user_id = ?`)
    .all(userId) as Array<{
    id: string;
    bank_name: string;
    card_name: string;
    network: 'Visa' | 'Mastercard' | 'RuPay' | 'Amex' | 'Diners Club';
    last_four: string;
    expiry_month: string;
    expiry_year: string;
    holder_name: string;
    credit_limit: number;
    current_due: number;
    min_due: number;
    due_date: string;
    autopay_enabled: number;
    card_frozen: number;
    international_enabled: number;
    gradient_class: string;
    accent_hex: string;
    recent_spends_json: string;
  }>;

  const utilityRows = db
    .prepare(`SELECT * FROM utility_bills WHERE user_id = ? ORDER BY due_date ASC`)
    .all(userId) as Array<{
    id: string;
    category: string;
    biller_name: string;
    customer_name: string;
    consumer_number: string;
    bill_amount: number;
    due_date: string;
    bill_period: string;
    status: 'UNPAID' | 'PAID' | 'PENDING';
    paid_at: number | null;
  }>;

  const txnRows = db
    .prepare(`SELECT * FROM transactions WHERE user_id = ? ORDER BY created_at DESC LIMIT 80`)
    .all(userId) as Array<{
    id: string;
    title: string;
    subtitle: string;
    kind: string;
    category: string;
    amount: number;
    direction: 'debit' | 'credit';
    status: 'Success' | 'Pending' | 'Failed';
    timestamp: string;
    reference_id: string;
    payment_source: string;
    source_bank_id: string | null;
    coins_earned: number;
    cashback_earned: number;
    failure_reason: string | null;
  }>;

  const alertRows = db
    .prepare(`SELECT * FROM protect_alerts WHERE user_id = ?`)
    .all(userId) as Array<{
    id: string;
    title: string;
    card_id: string;
    card_label: string;
    amount: number;
    severity: 'crimson' | 'amber';
    category: string;
    detected_date: string;
    description: string;
    recommendation: string;
    dispute_draft: string;
    dispute_draft_hi: string;
    resolved: number;
  }>;

  const voucherRows = db.prepare(`SELECT * FROM vouchers WHERE user_id = ?`).all(userId) as Array<{
    id: string;
    brand: string;
    title: string;
    category: string;
    coin_cost: number;
    value_label: string;
    terms: string;
    accent_color: string;
    promo_code: string;
    redeemed: number;
  }>;

  const notifRows = db.prepare(`SELECT * FROM notifications WHERE user_id = ?`).all(userId) as Array<{
    id: string;
    tier: 1 | 2 | 3;
    title: string;
    message: string;
    timestamp: string;
    read: number;
    target_tab: string | null;
    target_route_json: string | null;
  }>;

  const cashbackMerchants = db
    .prepare(`SELECT * FROM cashback_merchants WHERE active = 1 ORDER BY min_spend ASC`)
    .all() as Array<{
    id: string;
    merchant_name: string;
    exact_vpa: string | null;
    exact_category: string | null;
    campaign_title: string;
    reward_type: string;
    reward_value: number;
    max_cashback: number;
    min_spend: number;
    monthly_cap: number;
    valid_from: string;
    valid_until: string;
  }>;

  const cashbackLedger = db
    .prepare(`SELECT * FROM cashback_ledger WHERE user_id = ? ORDER BY created_at DESC LIMIT 30`)
    .all(userId) as Array<{
    id: string;
    campaign_id: string;
    transaction_id: string;
    merchant_id: string;
    amount: number;
    month_key: string;
    status: string;
    expires_at: string;
  }>;

  const readiness = computeDuesReadiness(db, userId);
  const cashbackOptimiser = computeCashbackOptimiser(db, userId);
  const subscriptionWatchdog = computeSubscriptionWatchdog(db, userId);

  const score = user.cibil_score;
  const totalCardDue = cardRows.reduce((s, c) => s + c.current_due, 0);
  const totalCardLimit = cardRows.reduce((s, c) => s + c.credit_limit, 0);
  const aggUtil = totalCardLimit > 0 ? Math.max(1, Math.round((totalCardDue / totalCardLimit) * 100)) : 0;

  return {
    themeMode: user.theme_mode,
    language: user.preferred_language,
    authState: {
      isAuthenticated: true,
      onboardingStep: 'SCR-05C',
      authMode: 'signin',
      biometricEnabled: Boolean(user.biometric_enabled),
      webauthnRegistered: Boolean(user.webauthn_cred_id),
      activeSessions: sessions.map((s, idx) => ({
        id: s.id,
        device: s.device,
        location: s.location,
        lastActive: s.last_active,
        current: idx === 0,
      })),
    },
    userProfile: {
      id: user.id,
      fullName: user.full_name,
      email: user.email,
      mobile: user.mobile,
      pan: user.pan_masked,
      kycVerified: Boolean(user.kyc_verified),
      memberSince: user.member_since,
      avatarUrl: user.avatar_data || '',
      cibilScore: score,
    },
    consentPreferences: JSON.parse(user.consent_json),
    creditBuilder: JSON.parse(user.credit_builder_json),
    bankAccounts: bankRows.map((b) => ({
      id: b.id,
      bankName: b.bank_name,
      nickname: b.nickname,
      maskedAccount: b.masked_account,
      ifsc: b.ifsc,
      vpa: b.vpa,
      balance: Math.max(0, b.ledger_balance - b.pending_debits - b.applicable_holds),
      ledgerBalance: b.ledger_balance,
      pendingDebits: b.pending_debits,
      applicableHolds: b.applicable_holds,
      isPrimary: Boolean(b.is_primary),
      upiLiteEnabled: Boolean(b.upi_lite_enabled),
      upiLiteBalance: b.upi_lite_balance,
      accountType: b.account_type,
    })),
    linkedCards: cardRows.map((c) => {
      const dueCalc = calculateDueStatus(c.due_date, c.current_due === 0);
      const utilPct = c.credit_limit > 0 ? Math.max(1, Math.round((c.current_due / c.credit_limit) * 100)) : 0;
      return {
        id: c.id,
        bankName: c.bank_name,
        cardName: c.card_name,
        network: c.network,
        lastFour: c.last_four,
        expiryMonth: c.expiry_month,
        expiryYear: c.expiry_year,
        holderName: c.holder_name,
        creditLimit: c.credit_limit,
        currentDue: c.current_due,
        minDue: c.min_due,
        dueDate: c.due_date,
        dueLabel: dueCalc.label,
        dueLabelHi: dueCalc.labelHi,
        dueStatus: dueCalc.status,
        urgentDaysLeft: dueCalc.urgentDaysLeft,
        utilizationPct: c.current_due === 0 ? 1 : utilPct,
        autopayEnabled: Boolean(c.autopay_enabled),
        cardFrozen: Boolean(c.card_frozen),
        internationalEnabled: Boolean(c.international_enabled),
        gradientClass: c.gradient_class,
        accentHex: c.accent_hex,
        recentSpends: JSON.parse(c.recent_spends_json),
      };
    }),
    utilityBills: utilityRows.map((u) => {
      const isPaid = u.status === 'PAID';
      const dueCalc = calculateDueStatus(u.due_date, isPaid);
      return {
        id: u.id,
        category: u.category,
        billerName: u.biller_name,
        customerName: u.customer_name,
        consumerNumber: u.consumer_number,
        billAmount: u.bill_amount,
        dueDate: u.due_date,
        dueLabel: dueCalc.label,
        dueLabelHi: dueCalc.labelHi,
        dueStatus: dueCalc.status,
        billPeriod: u.bill_period,
        status: u.status,
      };
    }),
    loanOffers: [
      {
        id: 'loan-rupyo-cash',
        title: 'RUPYO Instant Credit Line',
        type: 'Personal Credit Line',
        maxAmount: 500000,
        aprRange: '11.99% p.a.',
        tenureOptions: [6, 12, 24, 36],
        processingFee: 'Zero foreclosure penalty',
        highlight: score >= 750 ? 'Eligible for 750+ Credit Members' : 'Available once score reaches 750+',
      },
      {
        id: 'loan-lamf',
        title: 'Loan Against Mutual Funds',
        type: 'Loan Against Mutual Funds',
        maxAmount: 1000000,
        aprRange: '9.90% p.a.',
        tenureOptions: [12, 24, 36],
        processingFee: 'Pay interest only on utilized amount',
        highlight: 'Keep mutual fund units invested',
      },
    ],
    transactions: txnRows.map((t) => ({
      id: t.id,
      title: t.title,
      subtitle: t.subtitle,
      kind: t.kind,
      category: t.category,
      amount: t.amount,
      direction: t.direction,
      status: t.status,
      timestamp: t.timestamp,
      referenceId: t.reference_id,
      paymentSource: t.payment_source,
      sourceBankId: t.source_bank_id || undefined,
      coinsEarned: t.coins_earned || undefined,
      cashbackEarned: t.cashback_earned || undefined,
      failureReason: t.failure_reason || undefined,
    })),
    selectedBureau: 'CIBIL',
    bureauReports: {
      CIBIL: {
        bureau: 'CIBIL',
        score,
        rating: score >= 750 ? 'Excellent' : score >= 700 ? 'Good' : 'Fair',
        lastUpdated: getTodayIsoDate(),
        history: [
          { month: 'Jul', score: Math.max(300, score - 25) },
          { month: 'Aug', score: Math.max(300, score - 21) },
          { month: 'Sep', score: Math.max(300, score - 16) },
          { month: 'Oct', score: Math.max(300, score - 11) },
          { month: 'Nov', score: Math.max(300, score - 6) },
          { month: 'Dec', score },
        ],
        factors: {
          paymentHistory: { label: 'Payment History', value: '100% On-Time', status: 'emerald', impact: 'High Impact' },
          creditUtilization: { label: 'Credit Utilization', value: `${aggUtil}% Used`, pct: aggUtil, status: aggUtil > 30 ? 'amber' : 'emerald', impact: 'High Impact' },
          creditAge: { label: 'Credit Age', value: '5 yrs 4 mos', status: 'emerald', impact: 'Medium Impact' },
          totalAccounts: { label: 'Active Accounts', value: '6 Accounts', status: 'emerald', impact: 'Low Impact' },
          hardInquiries: { label: 'Hard Inquiries', value: '1 in 12 mos', status: 'amber', impact: 'Low Impact' },
        },
      },
      Experian: {
        bureau: 'Experian',
        score: Math.min(900, score + 9),
        rating: 'Excellent',
        lastUpdated: getTodayIsoDate(),
        history: [
          { month: 'Jul', score: Math.max(300, score - 13) },
          { month: 'Aug', score: Math.max(300, score - 9) },
          { month: 'Sep', score: Math.max(300, score - 4) },
          { month: 'Oct', score: Math.min(900, score + 1) },
          { month: 'Nov', score: Math.min(900, score + 5) },
          { month: 'Dec', score: Math.min(900, score + 9) },
        ],
        factors: {
          paymentHistory: { label: 'Payment History', value: '100% On-Time', status: 'emerald', impact: 'High Impact' },
          creditUtilization: { label: 'Credit Utilization', value: `${aggUtil}% Used`, pct: aggUtil, status: aggUtil > 30 ? 'amber' : 'emerald', impact: 'High Impact' },
          creditAge: { label: 'Credit Age', value: '5 yrs 4 mos', status: 'emerald', impact: 'Medium Impact' },
          totalAccounts: { label: 'Active Accounts', value: '6 Accounts', status: 'emerald', impact: 'Low Impact' },
          hardInquiries: { label: 'Hard Inquiries', value: '0 Recent', status: 'emerald', impact: 'Low Impact' },
        },
      },
      Equifax: {
        bureau: 'Equifax',
        score: Math.max(300, score - 7),
        rating: score - 7 >= 750 ? 'Excellent' : 'Good',
        lastUpdated: getTodayIsoDate(),
        history: [
          { month: 'Jul', score: Math.max(300, score - 30) },
          { month: 'Aug', score: Math.max(300, score - 27) },
          { month: 'Sep', score: Math.max(300, score - 22) },
          { month: 'Oct', score: Math.max(300, score - 16) },
          { month: 'Nov', score: Math.max(300, score - 12) },
          { month: 'Dec', score: Math.max(300, score - 7) },
        ],
        factors: {
          paymentHistory: { label: 'Payment History', value: '100% On-Time', status: 'emerald', impact: 'High Impact' },
          creditUtilization: { label: 'Credit Utilization', value: `${Math.min(99, aggUtil + 2)}% Used`, pct: aggUtil + 2, status: aggUtil > 28 ? 'amber' : 'emerald', impact: 'High Impact' },
          creditAge: { label: 'Credit Age', value: '5 yrs 2 mos', status: 'emerald', impact: 'Medium Impact' },
          totalAccounts: { label: 'Active Accounts', value: '6 Accounts', status: 'emerald', impact: 'Low Impact' },
          hardInquiries: { label: 'Hard Inquiries', value: '2 in 12 mos', status: 'amber', impact: 'Low Impact' },
        },
      },
      'CRIF High Mark': {
        bureau: 'CRIF High Mark',
        score: Math.max(300, score - 4),
        rating: score - 4 >= 750 ? 'Excellent' : 'Good',
        lastUpdated: getTodayIsoDate(),
        history: [
          { month: 'Jul', score: Math.max(300, score - 27) },
          { month: 'Aug', score: Math.max(300, score - 23) },
          { month: 'Sep', score: Math.max(300, score - 18) },
          { month: 'Oct', score: Math.max(300, score - 14) },
          { month: 'Nov', score: Math.max(300, score - 9) },
          { month: 'Dec', score: Math.max(300, score - 4) },
        ],
        factors: {
          paymentHistory: { label: 'Payment History', value: '100% On-Time', status: 'emerald', impact: 'High Impact' },
          creditUtilization: { label: 'Credit Utilization', value: `${aggUtil}% Used`, pct: aggUtil, status: aggUtil > 30 ? 'amber' : 'emerald', impact: 'High Impact' },
          creditAge: { label: 'Credit Age', value: '5 yrs 4 mos', status: 'emerald', impact: 'Medium Impact' },
          totalAccounts: { label: 'Active Accounts', value: '6 Accounts', status: 'emerald', impact: 'Low Impact' },
          hardInquiries: { label: 'Hard Inquiries', value: '1 in 12 mos', status: 'amber', impact: 'Low Impact' },
        },
      },
    },
    protectAlerts: alertRows.map((a) => ({
      id: a.id,
      title: a.title,
      cardId: a.card_id,
      cardLabel: a.card_label,
      amount: a.amount,
      severity: a.severity,
      category: a.category,
      detectedDate: a.detected_date,
      description: a.description,
      recommendation: a.recommendation,
      disputeDraft: a.dispute_draft,
      disputeDraftHi: a.dispute_draft_hi,
      resolved: Boolean(a.resolved),
    })),
    rewardsBalance: user.rewards_balance,
    cashbackBalance: user.cashback_balance,
    vouchers: voucherRows.map((v) => ({
      id: v.id,
      brand: v.brand,
      title: v.title,
      category: v.category,
      coinCost: v.coin_cost,
      valueLabel: v.value_label,
      terms: v.terms,
      accentColor: v.accent_color,
      promoCode: v.promo_code,
      redeemed: Boolean(v.redeemed),
    })),
    notifications: notifRows.map((n) => ({
      id: n.id,
      tier: n.tier,
      title: n.title,
      message: n.message,
      timestamp: n.timestamp,
      read: Boolean(n.read),
      targetTab: n.target_tab || undefined,
      targetRoute: n.target_route_json ? JSON.parse(n.target_route_json) : undefined,
    })),
    spinRemaining: user.spin_remaining,
    scratchAvailable: Boolean(user.scratch_available),
    lastRewardClaimedLabel: user.last_reward_label,
    duesReadiness: readiness,
    cashbackOptimiser,
    cashbackMerchants: cashbackMerchants.map((m) => ({
      id: m.id,
      merchantName: m.merchant_name,
      exactVpa: m.exact_vpa,
      exactCategory: m.exact_category,
      campaignTitle: m.campaign_title,
      minSpend: m.min_spend,
      maxCashback: m.max_cashback,
      monthlyCap: m.monthly_cap,
      validUntil: m.valid_until,
    })),
    cashbackLedger: cashbackLedger.map((l) => ({
      id: l.id,
      campaignId: l.campaign_id,
      transactionId: l.transaction_id,
      merchantId: l.merchant_id,
      amount: l.amount,
      monthKey: l.month_key,
      status: l.status,
      expiresAt: l.expires_at,
    })),
    subscriptionWatchdog,
  };
}
