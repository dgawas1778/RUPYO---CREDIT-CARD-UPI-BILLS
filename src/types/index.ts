export type MainTab = 'home' | 'cards' | 'pay' | 'rewards' | 'profile';
export type ThemeMode = 'dark' | 'light';
export type LanguageMode = 'en' | 'hi';

export type SubRoute =
  | { view: 'root' }
  | { view: 'card-detail'; cardId: string }
  | { view: 'bill-pay'; preselectedCategory?: BillCategory; preselectedCardId?: string; preselectedBillId?: string }
  | { view: 'protect' }
  | { view: 'score' }
  | { view: 'notifications' }
  | { view: 'support' }
  | { view: 'support-chat'; ticketId?: string }
  | { view: 'bank-accounts' };

export type OnboardingStep =
  | 'SCR-01' // Splash
  | 'SCR-02' // Welcome
  | 'SCR-03' // Mobile & OTP
  | 'SCR-03B' // User Info
  | 'SCR-04' // Security Setup (MPIN + Biometric)
  | 'SCR-05' // Bureau Check & KYC
  | 'SCR-05-WAITLIST' // Credit Builder Programme (<750 onboarding path)
  | 'SCR-05B' // Granular Permissions
  | 'SCR-05C'; // Onboarding Completion

export type CardNetwork = 'Visa' | 'Mastercard' | 'RuPay' | 'Amex' | 'Diners Club';
export type BillCategory =
  | 'Credit Card'
  | 'Electricity'
  | 'Water'
  | 'Gas'
  | 'Broadband'
  | 'Mobile Recharge'
  | 'DTH'
  | 'Loans'
  | 'Insurance'
  | 'FASTag'
  | 'Rent';

export type TransactionStatus = 'Success' | 'Pending' | 'Failed';
export type TransactionKind = 'UPI' | 'Card Bill' | 'Utility Bill' | 'Loan EMI' | 'Reward' | 'Cashback';
export type BureauName = 'CIBIL' | 'Experian' | 'Equifax' | 'CRIF High Mark';

export interface ConsentPreferences {
  pushNotifications: boolean;
  smsParsing: boolean;
  cameraAccess: boolean;
  bureauSoftInquiry: boolean;
}

export interface UserProfile {
  id?: string;
  fullName: string;
  email: string;
  mobile: string;
  pan: string; // Masked PAN only from backend
  kycVerified: boolean;
  emailVerified?: boolean;
  emailVerificationStatus?: 'Unverified' | 'Verification Pending' | 'Verified';
  memberSince: string;
  avatarUrl: string;
  cibilScore: number;
}

export interface AuthState {
  isAuthenticated: boolean;
  onboardingStep: OnboardingStep;
  authMode: 'signup' | 'signin';
  biometricEnabled: boolean;
  webauthnRegistered: boolean;
  activeSessions: Array<{
    id: string;
    device: string;
    location: string;
    lastActive: string;
    current: boolean;
  }>;
}

export interface CardTransactionItem {
  id: string;
  merchant: string;
  category: string;
  date: string;
  amount: number;
  flagged?: boolean;
}

export interface CreditCard {
  id: string;
  bankName: string;
  cardName: string;
  network: CardNetwork;
  lastFour: string;
  expiryMonth: string;
  expiryYear: string;
  holderName: string;
  creditLimit: number;
  currentDue: number;
  minDue: number;
  dueDate: string;
  dueLabel: string;
  dueLabelHi?: string;
  dueStatus?: 'PAID' | 'OVERDUE' | 'DUE_TODAY' | 'DUE_TOMORROW' | 'UPCOMING';
  urgentDaysLeft: number;
  utilizationPct: number;
  autopayEnabled: boolean;
  cardFrozen: boolean;
  internationalEnabled: boolean;
  gradientClass: string;
  accentHex: string;
  hasStoredCredentials?: boolean;
  recentSpends: CardTransactionItem[];
}

export interface BankAccount {
  id: string;
  bankName: string;
  nickname: string;
  maskedAccount: string;
  ifsc: string;
  vpa: string;
  balance: number; // Available = ledger - pendingDebits - applicableHolds
  ledgerBalance: number;
  pendingDebits: number;
  applicableHolds: number;
  isPrimary: boolean;
  upiLiteEnabled: boolean;
  upiLiteBalance: number;
  accountType: 'Savings' | 'RuPay Credit UPI';
}

export interface UtilityBillItem {
  id: string;
  category: BillCategory;
  billerName: string;
  customerName: string;
  consumerNumber: string;
  billAmount: number;
  dueDate: string;
  dueLabel: string;
  dueLabelHi: string;
  dueStatus: 'PAID' | 'OVERDUE' | 'DUE_TODAY' | 'DUE_TOMORROW' | 'UPCOMING';
  billPeriod: string;
  status: 'UNPAID' | 'PAID' | 'PENDING';
}

export interface LoanOffer {
  id: string;
  title: string;
  type: 'Personal Credit Line' | 'Loan Against Mutual Funds';
  maxAmount: number;
  aprRange: string;
  tenureOptions: number[];
  processingFee: string;
  highlight: string;
}

export interface Transaction {
  id: string;
  title: string;
  subtitle: string;
  kind: TransactionKind;
  category: string;
  amount: number;
  direction: 'debit' | 'credit';
  status: TransactionStatus;
  timestamp: string;
  referenceId: string;
  paymentSource: string;
  sourceBankId?: string;
  coinsEarned?: number;
  cashbackEarned?: number;
  failureReason?: string;
  statusReason?: string;
  settleAfter?: number;
}

export interface BureauReport {
  bureau: BureauName;
  score: number;
  rating: 'Excellent' | 'Good' | 'Fair';
  lastUpdated: string;
  history: Array<{ month: string; score: number }>;
  factors: {
    paymentHistory: { label: string; value: string; status: 'emerald' | 'amber' | 'crimson'; impact: string };
    creditUtilization: { label: string; value: string; pct: number; status: 'emerald' | 'amber' | 'crimson'; impact: string };
    creditAge: { label: string; value: string; status: 'emerald' | 'amber' | 'crimson'; impact: string };
    totalAccounts: { label: string; value: string; status: 'emerald' | 'amber' | 'crimson'; impact: string };
    hardInquiries: { label: string; value: string; status: 'emerald' | 'amber' | 'crimson'; impact: string };
  };
}

export interface ProtectAlert {
  id: string;
  title: string;
  cardId: string;
  cardLabel: string;
  amount: number;
  severity: 'crimson' | 'amber';
  category: 'Hidden Fee' | 'Duplicate Charge' | 'Late Fee Risk' | 'Subscription Creep';
  detectedDate: string;
  description: string;
  recommendation: string;
  disputeDraft: string;
  disputeDraftHi?: string;
  resolved: boolean;
}

export interface BrandVoucher {
  id: string;
  brand: string;
  title: string;
  category: 'Shopping' | 'Fitness' | 'Dining' | 'Travel' | 'Entertainment';
  coinCost: number;
  valueLabel: string;
  terms: string;
  accentColor: string;
  promoCode: string;
  redeemed?: boolean;
}

export interface AppNotification {
  id: string;
  tier: 1 | 2 | 3;
  title: string;
  message: string;
  timestamp: string;
  read: boolean;
  targetTab?: MainTab;
  targetRoute?: SubRoute;
}

export interface RyoAiMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
  groundedSource?: string;
  engine?: 'gemini' | 'grounded_fallback';
  category?: 'education' | 'factual_summary';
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
  obligations: Array<{
    id: string;
    kind: 'Credit Card' | 'Loan EMI' | 'Utility Bill';
    title: string;
    subtitle: string;
    amount: number;
    dueDate: string;
    dueStatus: {
      status: 'PAID' | 'OVERDUE' | 'DUE_TODAY' | 'DUE_TOMORROW' | 'UPCOMING';
      label: string;
      labelHi: string;
      urgentDaysLeft: number;
      isOverdue: boolean;
    };
    heldAmount: number;
  }>;
  explanation: string;
  explanationHi: string;
}

export interface CashbackOptimiserSummary {
  monthlyCap: number;
  usedThisMonth: number;
  remainingCap: number;
  readinessStatus: 'COVERED' | 'TIGHT' | 'SHORTFALL';
  liquidityGuardActive: boolean;
  guardMessage: string;
  guardMessageHi: string;
  opportunities: Array<{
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
  }>;
}

export interface CashbackMerchantCampaign {
  id: string;
  merchantName: string;
  exactVpa: string | null;
  exactCategory: string | null;
  campaignTitle: string;
  minSpend: number;
  maxCashback: number;
  monthlyCap: number;
  validUntil: string;
}

export interface CashbackLedgerEntry {
  id: string;
  campaignId: string;
  transactionId: string;
  merchantId: string;
  amount: number;
  monthKey: string;
  status: string;
  expiresAt: string;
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

export interface CreditBuilderState {
  targetScore: number;
  goalsCompleted: string[];
  utilizationTargetPct: number;
  monthlyChecklist: Array<{
    id: string;
    title: string;
    completed: boolean;
    trackingUnavailable?: boolean;
    dataSource?: 'recorded' | 'simulated' | 'unavailable';
    statusNote?: string;
  }>;
}

export interface SupportTicket {
  id: string;
  category: string;
  status: 'Open' | 'Escalated' | 'Resolved';
  transactionRefs: string[];
  escalationNote?: string;
  messageCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface SupportMessage {
  id: string;
  sender: 'user' | 'assistant' | 'system';
  body: string;
  engine?: 'gemini' | 'guided_fallback' | null;
  redactedTypes?: string[];
  createdAt: number;
}

export interface CardRemovalCheck {
  cardId: string;
  cardLabel: string;
  canRemove: boolean;
  duesAmount: number;
  pendingTxnCount: number;
  pendingTxns: Array<{
    id: string;
    title: string;
    amount: number;
    reference_id: string;
    timestamp: string;
  }>;
  warning: string;
}

export interface BankBalanceResponse {
  bankId: string;
  bankName: string;
  nickname: string;
  maskedAccount: string;
  accountType: string;
  balance: number;
  ledgerBalance: number;
  pendingDebits: number;
  applicableHolds: number;
  checkedAt: number;
  demoDisclosure: string;
}

export interface AppState {
  themeMode: ThemeMode;
  language: LanguageMode;
  demoVaultActive?: boolean;
  authState: AuthState;
  userProfile: UserProfile;
  consentPreferences: ConsentPreferences;
  creditBuilder: CreditBuilderState;
  linkedCards: CreditCard[];
  bankAccounts: BankAccount[];
  utilityBills: UtilityBillItem[];
  loanOffers: LoanOffer[];
  transactions: Transaction[];
  bureauReports: Record<BureauName, BureauReport>;
  selectedBureau: BureauName;
  protectAlerts: ProtectAlert[];
  rewardsBalance: number;
  cashbackBalance: number;
  vouchers: BrandVoucher[];
  notifications: AppNotification[];
  spinRemaining: number;
  scratchAvailable: boolean;
  lastRewardClaimedLabel: string | null;
  duesReadiness: DuesReadinessReport;
  cashbackOptimiser: CashbackOptimiserSummary;
  cashbackMerchants: CashbackMerchantCampaign[];
  cashbackLedger: CashbackLedgerEntry[];
  subscriptionWatchdog: {
    subscriptions: DetectedSubscription[];
    monthlyRunRate: number;
    priceHikeCount: number;
  };
}
