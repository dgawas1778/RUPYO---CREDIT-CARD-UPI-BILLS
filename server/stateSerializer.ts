import type Database from 'better-sqlite3';
import { paiseToRupeesNumber, storedRupeesToPaise } from '../shared/paymentValidation.ts';
import { decryptSensitive } from './crypto.ts';
import {
  calculateDueStatus,
  computeCashbackOptimiser,
  computeDuesReadiness,
  computeSubscriptionWatchdog,
  getTodayIsoDate,
} from './finance.ts';
import {
  BIOMETRIC_PAYMENT_LIMIT_RUPEES,
  CREDIT_BUILDER_HABITS,
  LOAN_OFFER_TEMPLATES,
  REWARD_PROBABILITY_TABLE,
} from '../shared/financeCatalog.ts';
import { isDemoModeEnabled } from './otpService.ts';
import {
  getBankVerificationProvider,
  getCreditBureauProvider,
  getUpiLookupProvider,
  resolveUserCreditScore,
} from './integrations.ts';
import { DEMO_VAULT_MOBILE, getDemoVaultMeta } from './db.ts';
import { isTransactionalEmailConfigured } from './emailService.ts';
import { getCoinRewardSummary } from './rewardService.ts';

export function buildClientState(db: Database.Database, userId: string) {
  const user = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId) as {
    id: string;
    mobile: string;
    full_name: string;
    email: string;
    pan_masked: string;
    kyc_verified: number;
    email_verified?: number;
    email_verification_pending?: number;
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
    last_spin_date?: string | null;
    last_scratch_date?: string | null;
    mpin_changed_at?: number | null;
    consent_json: string;
    notification_prefs_json?: string | null;
    credit_builder_json: string;
    deleted_at?: number | null;
  };

  if (!user || user.deleted_at) return null;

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
    verification_status?: 'verified' | 'simulated';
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
    full_number_encrypted: string;
    cvv_encrypted: string;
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
    settle_after: number | null;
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

  const bankProvider = getBankVerificationProvider();
  const bureauProvider = getCreditBureauProvider();
  const upiLookupProvider = getUpiLookupProvider();
  const score = resolveUserCreditScore(user.id, user.cibil_score);
  const recentPayeeRows = db
    .prepare(
      `SELECT id, recipient_name, recipient_vpa, masked_handle, merchant_id, bank_label, is_partner, pay_count, last_paid_at
       FROM recent_payees
       WHERE user_id = ?
       ORDER BY last_paid_at DESC
       LIMIT 20`
    )
    .all(userId) as Array<{
    id: string;
    recipient_name: string;
    recipient_vpa: string;
    masked_handle: string;
    merchant_id: string | null;
    bank_label: string | null;
    is_partner: number;
    pay_count: number;
    last_paid_at: number;
  }>;
  const totalCardDue = cardRows.reduce((s, c) => s + c.current_due, 0);
  const totalCardLimit = cardRows.reduce((s, c) => s + c.credit_limit, 0);
  const aggUtil = totalCardLimit > 0 ? Math.max(1, Math.round((totalCardDue / totalCardLimit) * 100)) : 0;

  const isDemoVaultUser = isDemoModeEnabled() && user.mobile === DEMO_VAULT_MOBILE;
  const demoMeta = isDemoVaultUser ? getDemoVaultMeta(db) : null;
  const consentHistoryRows = db
    .prepare(
      `SELECT id, permission_key, granted, changed_at
       FROM consent_history
       WHERE user_id = ?
       ORDER BY changed_at DESC
       LIMIT 30`
    )
    .all(userId) as Array<{ id: string; permission_key: string; granted: number; changed_at: number }>;

  return {
    themeMode: user.theme_mode,
    language: user.preferred_language,
    demoVaultActive: isDemoVaultUser,
    ...(demoMeta
      ? {
          demoVaultLastResetAt: demoMeta.lastResetAt,
          demoVaultResetIntervalHours: demoMeta.intervalHours,
          demoVaultNextResetAt: demoMeta.nextResetAt,
        }
      : {}),
    emailDeliveryConfigured: isTransactionalEmailConfigured(),
    coinRewardSummary: getCoinRewardSummary(db, userId),
    consentHistory: consentHistoryRows.map((c) => ({
      id: c.id,
      permissionKey: c.permission_key,
      granted: Boolean(c.granted),
      changedAt: c.changed_at,
    })),
    biometricPaymentLimit: BIOMETRIC_PAYMENT_LIMIT_RUPEES,
    mpinChangedAt: user.mpin_changed_at ?? null,
    supportEmailConfigured: Boolean((process.env.SUPPORT_EMAIL || '').trim()),
    supportEmail: (process.env.SUPPORT_EMAIL || '').trim() || null,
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
      emailVerified: Boolean(user.email_verified),
      emailVerificationStatus: user.email_verified
        ? 'Verified'
        : user.email_verification_pending
        ? 'Verification Pending'
        : 'Unverified',
      memberSince: user.member_since,
      avatarUrl: user.avatar_data || '',
      cibilScore: score,
    },
    consentPreferences: JSON.parse(user.consent_json),
    notificationPreferences: (() => {
      const defaults = {
        billReminders: true,
        paymentAlerts: true,
        securityAlerts: true,
        rewardsOffers: true,
        scoreUpdates: true,
      };
      try {
        const parsed = user.notification_prefs_json ? JSON.parse(user.notification_prefs_json) : {};
        return {
          billReminders: typeof parsed.billReminders === 'boolean' ? parsed.billReminders : defaults.billReminders,
          paymentAlerts: typeof parsed.paymentAlerts === 'boolean' ? parsed.paymentAlerts : defaults.paymentAlerts,
          securityAlerts: typeof parsed.securityAlerts === 'boolean' ? parsed.securityAlerts : defaults.securityAlerts,
          rewardsOffers: typeof parsed.rewardsOffers === 'boolean' ? parsed.rewardsOffers : defaults.rewardsOffers,
          scoreUpdates: typeof parsed.scoreUpdates === 'boolean' ? parsed.scoreUpdates : defaults.scoreUpdates,
        };
      } catch {
        return defaults;
      }
    })(),
    bankVerificationConfigured: bankProvider.configured,
    bankVerificationMode: bankProvider.mode,
    bureauIntegrationConfigured: bureauProvider.configured,
    creditScoreSource: bureauProvider.mode,
    upiLookupConfigured: upiLookupProvider.configured,
    recentPayees: recentPayeeRows.map((p) => ({
      id: p.id,
      name: p.recipient_name,
      vpa: p.recipient_vpa,
      maskedHandle: p.masked_handle,
      merchantId: p.merchant_id || undefined,
      bankLabel: p.bank_label || undefined,
      isPartner: Boolean(p.is_partner),
      payCount: p.pay_count,
      lastPaidAt: p.last_paid_at,
    })),
    creditBuilder: (() => {
      const savedCb = JSON.parse(user.credit_builder_json || '{}');
      const hasBillPayments = txnRows.some(
        (t) => t.kind === 'Card Bill' || t.kind === 'Utility Bill' || t.kind === 'Loan EMI'
      );
      const hasObligations = cardRows.length > 0 || utilityRows.length > 0;
      const hasOverdueBill = utilityRows.some((b) => calculateDueStatus(b.due_date, b.status === 'PAID').isOverdue);
      const hasOverdueCard = cardRows.some((c) => calculateDueStatus(c.due_date, c.current_due === 0).isOverdue);
      const hasFailedBillTxn = txnRows.some(
        (t) =>
          (t.kind === 'Card Bill' || t.kind === 'Utility Bill' || t.kind === 'Loan EMI') && t.status === 'Failed'
      );
      const canTrackPayments = hasBillPayments || hasObligations;
      const payOnTimeDone = canTrackPayments && !hasOverdueBill && !hasOverdueCard && !hasFailedBillTxn;

      const canTrackUtilization = cardRows.length > 0 && totalCardLimit > 0;
      const utilTarget = typeof savedCb.utilizationTargetPct === 'number' ? savedCb.utilizationTargetPct : 30;
      const utilLowDone = canTrackUtilization && aggUtil < utilTarget;

      // Simulated inquiry feed (no live bureau pull in MVP); clearly labeled as simulated data
      const hasSimulatedInquiryFeed = Boolean(user.kyc_verified) || score >= 300;
      const avoidHardPullDone = hasSimulatedInquiryFeed ? true : false;

      const canTrackOldestAccount = cardRows.length > 0;
      const hasActiveCard = cardRows.some((c) => c.card_frozen === 0);

      const savedActionRows = db
        .prepare(`SELECT action_id, completed, updated_at FROM credit_builder_actions WHERE user_id = ?`)
        .all(userId) as Array<{ action_id: string; completed: number; updated_at: number }>;
      const actionMap = new Map(savedActionRows.map((r) => [r.action_id, r]));
      const manualActions = CREDIT_BUILDER_HABITS.map((h) => {
        const saved = actionMap.get(h.id);
        return {
          id: h.id,
          title: h.title,
          description: h.description,
          impactLabel: h.impactLabel,
          completed: Boolean(saved?.completed),
          updatedAt: saved?.updated_at ?? null,
        };
      });

      const monthlyChecklist = [
        {
          id: 'pay_on_time',
          title: 'Pay your bills on time',
          completed: payOnTimeDone,
          trackingUnavailable: !canTrackPayments,
          dataSource: canTrackPayments ? ('recorded' as const) : ('unavailable' as const),
          statusNote: !canTrackPayments
            ? 'Tracking unavailable'
            : payOnTimeDone
            ? 'No overdue or failed bill payments'
            : 'Overdue or failed payment recorded',
        },
        {
          id: 'keep_util_low',
          title: `Keep card usage below ${utilTarget}%`,
          completed: utilLowDone,
          trackingUnavailable: !canTrackUtilization,
          dataSource: canTrackUtilization ? ('recorded' as const) : ('unavailable' as const),
          statusNote: !canTrackUtilization
            ? 'Tracking unavailable'
            : `${aggUtil}% utilization across linked cards`,
        },
        {
          id: 'avoid_hard_pull',
          title: 'Avoid unnecessary credit applications',
          completed: avoidHardPullDone,
          trackingUnavailable: !hasSimulatedInquiryFeed,
          dataSource: hasSimulatedInquiryFeed ? ('simulated' as const) : ('unavailable' as const),
          statusNote: !hasSimulatedInquiryFeed
            ? 'Tracking unavailable'
            : 'Simulated data · 1 inquiry in 12 mos',
        },
        {
          id: 'maintain_mix',
          title: 'Keep oldest credit account active',
          completed: canTrackOldestAccount && hasActiveCard,
          trackingUnavailable: !canTrackOldestAccount,
          dataSource: canTrackOldestAccount ? ('simulated' as const) : ('unavailable' as const),
          statusNote: !canTrackOldestAccount
            ? 'Tracking unavailable'
            : hasActiveCard
            ? 'Simulated data · Oldest linked card active'
            : 'No active linked credit card',
        },
      ];

      return {
        targetScore: typeof savedCb.targetScore === 'number' ? savedCb.targetScore : 760,
        goalsCompleted: manualActions.filter((g) => g.completed).map((g) => g.id),
        utilizationTargetPct: utilTarget,
        monthlyChecklist,
        manualActions,
      };
    })(),
    bankAccounts: bankRows.map((b) => ({
      id: b.id,
      bankName: b.bank_name,
      nickname: b.nickname,
      maskedAccount: b.masked_account,
      ifsc: b.ifsc,
      vpa: b.vpa,
      balance: paiseToRupeesNumber(
        Math.max(
          0,
          storedRupeesToPaise(b.ledger_balance) -
            storedRupeesToPaise(b.pending_debits) -
            storedRupeesToPaise(b.applicable_holds)
        )
      ),
      ledgerBalance: b.ledger_balance,
      pendingDebits: b.pending_debits,
      applicableHolds: b.applicable_holds,
      isPrimary: Boolean(b.is_primary),
      upiLiteEnabled: Boolean(b.upi_lite_enabled),
      upiLiteBalance: b.upi_lite_balance,
      accountType: b.account_type,
      verificationStatus: b.verification_status === 'verified' ? 'verified' : 'simulated',
      verificationMode: b.verification_status === 'verified' && bankProvider.configured ? 'live' : 'demo',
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
        hasStoredCredentials: (() => {
          try {
            const rawNum = decryptSensitive(c.full_number_encrypted);
            const rawCvv = decryptSensitive(c.cvv_encrypted);
            return Boolean(rawCvv && rawNum && !rawNum.startsWith('MASKED-'));
          } catch {
            return false;
          }
        })(),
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
    loanOffers: LOAN_OFFER_TEMPLATES.map((tpl) => ({
      id: tpl.id,
      title: tpl.title,
      lender: tpl.lender,
      category: tpl.category,
      type: tpl.type,
      minAmount: tpl.minAmount,
      maxAmount: tpl.maxAmount,
      indicativeRate: tpl.indicativeRate,
      aprRange: tpl.aprRange,
      tenureOptions: tpl.tenureOptions,
      processingFee: tpl.processingFee,
      minScore: tpl.minScore,
      eligibilitySummary: tpl.eligibilitySummary,
      highlight: score >= tpl.minScore ? `Eligible based on indicative score ${score}` : `Typical guideline: score ${tpl.minScore}+`,
    })),
    loanApplications: (
      db
        .prepare(`SELECT * FROM loan_applications WHERE user_id = ? ORDER BY created_at DESC`)
        .all(userId) as Array<any>
    ).map((row) => ({
      id: row.id,
      offerId: row.offer_id,
      lender: row.lender,
      category: row.category,
      applicantName: row.applicant_name,
      employmentType: row.employment_type,
      monthlyIncome: row.monthly_income,
      requestedAmount: row.requested_amount,
      tenureMonths: row.tenure_months,
      indicativeRate: row.indicative_rate,
      monthlyEmi: row.monthly_emi,
      totalInterest: row.total_interest,
      totalRepayment: row.total_repayment,
      outstandingPrincipal: row.outstanding_principal,
      repaymentStartDate: row.repayment_start_date,
      nextInstalmentDate: row.next_instalment_date,
      schedule: (() => {
        try {
          return JSON.parse(row.schedule_json || '[]');
        } catch {
          return [];
        }
      })(),
      consentAccepted: Boolean(row.consent_accepted),
      enquiryType: 'simulated_soft' as const,
      status: row.status,
      decisionNote: row.decision_note || undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    })),
    autopayMandates: (
      db
        .prepare(`SELECT * FROM autopay_mandates WHERE user_id = ? ORDER BY created_at DESC`)
        .all(userId) as Array<any>
    ).map((m) => {
      const bank = bankRows.find((b) => b.id === m.bank_account_id);
      return {
        id: m.id,
        category: m.category,
        billerName: m.biller_name,
        consumerNumber: m.consumer_number || '',
        bankAccountId: m.bank_account_id,
        bankLabel: bank ? `${bank.bank_name} ${bank.masked_account}` : 'Linked account',
        amount: m.amount,
        maxAmount: m.max_amount,
        frequency: m.frequency,
        startDate: m.start_date,
        endDate: m.end_date || undefined,
        nextRunDate: m.next_run_date,
        status: m.status,
        createdAt: m.created_at,
        updatedAt: m.updated_at,
      };
    }),
    autopayExecutions: (
      db
        .prepare(
          `SELECT e.*, m.biller_name
           FROM autopay_executions e
           LEFT JOIN autopay_mandates m ON m.id = e.mandate_id
           WHERE e.user_id = ?
           ORDER BY e.created_at DESC
           LIMIT 25`
        )
        .all(userId) as Array<any>
    ).map((e) => ({
      id: e.id,
      mandateId: e.mandate_id,
      billerName: e.biller_name || 'Autopay Mandate',
      amount: e.amount,
      status: e.status,
      runDate: e.run_date,
      referenceId: e.reference_id,
      note: e.note || undefined,
      createdAt: e.created_at,
    })),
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
      statusReason: t.failure_reason || undefined,
      settleAfter: t.settle_after || undefined,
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
          hardInquiries: { label: 'Hard Inquiries', value: '0 Recent', status: 'emerald', impact: 'Low Impact' },
        },
      },
      Equifax: {
        bureau: 'Equifax',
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
          creditUtilization: { label: 'Credit Utilization', value: `${Math.min(99, aggUtil + 2)}% Used`, pct: aggUtil + 2, status: aggUtil > 28 ? 'amber' : 'emerald', impact: 'High Impact' },
          creditAge: { label: 'Credit Age', value: '5 yrs 2 mos', status: 'emerald', impact: 'Medium Impact' },
          totalAccounts: { label: 'Active Accounts', value: '6 Accounts', status: 'emerald', impact: 'Low Impact' },
          hardInquiries: { label: 'Hard Inquiries', value: '2 in 12 mos', status: 'amber', impact: 'Low Impact' },
        },
      },
      'CRIF High Mark': {
        bureau: 'CRIF High Mark',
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
    spinRemaining: user.last_spin_date === getTodayIsoDate() ? 0 : 1,
    scratchAvailable: user.last_scratch_date !== getTodayIsoDate(),
    lastRewardClaimedLabel: user.last_reward_label,
    wheelSegments: REWARD_PROBABILITY_TABLE.map((s) => ({ id: s.id, label: s.label, coins: s.coins })),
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
