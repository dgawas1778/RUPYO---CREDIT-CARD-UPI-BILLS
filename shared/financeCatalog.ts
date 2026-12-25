import type { BillCategory } from '../src/types';

export const BIOMETRIC_PAYMENT_LIMIT_RUPEES = 5000;
export const BIOMETRIC_PAYMENT_LIMIT_PAISE = BIOMETRIC_PAYMENT_LIMIT_RUPEES * 100;

export const CORE_BILL_CATEGORIES: BillCategory[] = [
  'Credit Card',
  'Electricity',
  'Mobile Recharge',
  'Broadband',
  'Loans',
  'FASTag',
];

export type DirectoryGroup = 'Utilities' | 'Insurance' | 'Loans';

export interface DirectoryItem {
  id: string;
  group: DirectoryGroup;
  name: string;
  category?: BillCategory;
  availability: 'supported' | 'demo_only' | 'unavailable';
  note: string;
  sampleProviders: string[];
}

export const EXPANDED_DIRECTORY: DirectoryItem[] = [
  // Utilities
  {
    id: 'util-electricity',
    group: 'Utilities',
    name: 'Electricity',
    category: 'Electricity',
    availability: 'supported',
    note: 'Simulated BBPS electricity bill payment',
    sampleProviders: ['BESCOM', 'Tata Power', 'Adani Electricity', 'MSEDCL'],
  },
  {
    id: 'util-water',
    group: 'Utilities',
    name: 'Water',
    category: 'Water',
    availability: 'supported',
    note: 'Simulated municipal water board billing',
    sampleProviders: ['BWSSB', 'BMC Water', 'Delhi Jal Board'],
  },
  {
    id: 'util-gas',
    group: 'Utilities',
    name: 'Gas',
    category: 'Gas',
    availability: 'supported',
    note: 'Simulated piped gas billing',
    sampleProviders: ['Mahanagar Gas', 'Indraprastha Gas', 'Adani Total Gas'],
  },
  {
    id: 'util-broadband',
    group: 'Utilities',
    name: 'Broadband',
    category: 'Broadband',
    availability: 'supported',
    note: 'Simulated fiber & broadband bills',
    sampleProviders: ['Airtel Xstream Fiber', 'JioFiber', 'ACT Fibernet'],
  },
  {
    id: 'util-mobile',
    group: 'Utilities',
    name: 'Mobile Recharge',
    category: 'Mobile Recharge',
    availability: 'supported',
    note: 'Simulated prepaid & postpaid recharge',
    sampleProviders: ['Airtel', 'Jio', 'Vi'],
  },
  {
    id: 'util-dth',
    group: 'Utilities',
    name: 'DTH',
    category: 'DTH',
    availability: 'supported',
    note: 'Simulated DTH subscription renewal',
    sampleProviders: ['Tata Play', 'Airtel Digital TV', 'Dish TV'],
  },
  {
    id: 'util-fastag',
    group: 'Utilities',
    name: 'FASTag',
    category: 'FASTag',
    availability: 'supported',
    note: 'Simulated highway toll wallet recharge',
    sampleProviders: ['ICICI FASTag', 'HDFC FASTag', 'SBI FASTag'],
  },
  {
    id: 'util-rent',
    group: 'Utilities',
    name: 'Rent',
    category: 'Rent',
    availability: 'supported',
    note: 'Simulated landlord rent transfer',
    sampleProviders: ['Direct Bank / UPI Rent'],
  },
  {
    id: 'util-municipal',
    group: 'Utilities',
    name: 'Municipal Payments',
    availability: 'unavailable',
    note: 'Civic tax integration is currently unavailable',
    sampleProviders: ['Property Tax & Civic Fees'],
  },
  {
    id: 'util-education',
    group: 'Utilities',
    name: 'Education Fees',
    availability: 'demo_only',
    note: 'Preview only — direct institute billing not connected',
    sampleProviders: ['School & University Portals'],
  },

  // Insurance
  {
    id: 'ins-health',
    group: 'Insurance',
    name: 'Health Insurance',
    category: 'Insurance',
    availability: 'supported',
    note: 'Simulated renewal premium payment',
    sampleProviders: ['HDFC ERGO', 'Star Health', 'Care Health'],
  },
  {
    id: 'ins-motor',
    group: 'Insurance',
    name: 'Motor Insurance',
    category: 'Insurance',
    availability: 'demo_only',
    note: 'Preview only — insurer API not connected',
    sampleProviders: ['ICICI Lombard', 'Bajaj Allianz', 'Acko'],
  },
  {
    id: 'ins-life',
    group: 'Insurance',
    name: 'Life Insurance',
    category: 'Insurance',
    availability: 'supported',
    note: 'Simulated life policy premium payment',
    sampleProviders: ['LIC', 'HDFC Life', 'SBI Life'],
  },
  {
    id: 'ins-term',
    group: 'Insurance',
    name: 'Term Insurance',
    availability: 'demo_only',
    note: 'Preview only — quote & policy verification unavailable',
    sampleProviders: ['ICICI Prudential', 'Max Life', 'Tata AIA'],
  },
  {
    id: 'ins-travel',
    group: 'Insurance',
    name: 'Travel Insurance',
    availability: 'unavailable',
    note: 'Travel policy issuance is currently unavailable',
    sampleProviders: ['International & Domestic Cover'],
  },
  {
    id: 'ins-home',
    group: 'Insurance',
    name: 'Home Insurance',
    availability: 'unavailable',
    note: 'Home cover underwriting is currently unavailable',
    sampleProviders: ['Property & Contents Cover'],
  },

  // Loans
  {
    id: 'loan-personal',
    group: 'Loans',
    name: 'Personal Loans',
    category: 'Loans',
    availability: 'supported',
    note: 'Simulated EMI & indicative loan applications',
    sampleProviders: ['HDFC Bank', 'ICICI Bank', 'Bajaj Finserv'],
  },
  {
    id: 'loan-home',
    group: 'Loans',
    name: 'Home Loans',
    category: 'Loans',
    availability: 'supported',
    note: 'Simulated housing EMI & calculator',
    sampleProviders: ['SBI', 'IDFC FIRST Bank', 'HDFC Home Loans'],
  },
  {
    id: 'loan-vehicle',
    group: 'Loans',
    name: 'Vehicle Loans',
    category: 'Loans',
    availability: 'demo_only',
    note: 'Indicative EMI calculator & preview offers',
    sampleProviders: ['Axis Bank', 'Kotak Mahindra Bank', 'HDFC Auto'],
  },
  {
    id: 'loan-education',
    group: 'Loans',
    name: 'Education Loans',
    category: 'Loans',
    availability: 'demo_only',
    note: 'Indicative EMI calculator & preview offers',
    sampleProviders: ['SBI Scholar', 'Credila', 'Axis Education'],
  },
  {
    id: 'loan-lap',
    group: 'Loans',
    name: 'Loan Against Property',
    availability: 'unavailable',
    note: 'Collateral valuation is currently unavailable',
    sampleProviders: ['Property-Backed Financing'],
  },
  {
    id: 'loan-lamf',
    group: 'Loans',
    name: 'Loan Against Mutual Funds',
    category: 'Loans',
    availability: 'supported',
    note: 'Simulated indicative application workflow',
    sampleProviders: ['RUPYO Demo Partner Desk'],
  },
];

export type EmiLoanCategory = 'Personal Loan' | 'Home Loan' | 'Vehicle Loan' | 'Education Loan';

export interface EmiCategoryConfig {
  id: EmiLoanCategory;
  minAmount: number;
  maxAmount: number;
  stepAmount: number;
  defaultAmount: number;
  minRate: number;
  maxRate: number;
  defaultRate: number;
  tenuresMonths: number[];
  defaultTenureMonths: number;
  rateRangeLabel: string;
}

export const EMI_CATEGORY_CONFIGS: Record<EmiLoanCategory, EmiCategoryConfig> = {
  'Personal Loan': {
    id: 'Personal Loan',
    minAmount: 25000,
    maxAmount: 1500000,
    stepAmount: 25000,
    defaultAmount: 250000,
    minRate: 10.5,
    maxRate: 24,
    defaultRate: 12.9,
    tenuresMonths: [6, 12, 24, 36, 48, 60],
    defaultTenureMonths: 24,
    rateRangeLabel: '10.5% – 24.0% p.a. (indicative)',
  },
  'Home Loan': {
    id: 'Home Loan',
    minAmount: 500000,
    maxAmount: 15000000,
    stepAmount: 100000,
    defaultAmount: 3500000,
    minRate: 8.2,
    maxRate: 11.5,
    defaultRate: 8.75,
    tenuresMonths: [60, 120, 180, 240, 300, 360],
    defaultTenureMonths: 240,
    rateRangeLabel: '8.2% – 11.5% p.a. (indicative)',
  },
  'Vehicle Loan': {
    id: 'Vehicle Loan',
    minAmount: 100000,
    maxAmount: 4000000,
    stepAmount: 25000,
    defaultAmount: 750000,
    minRate: 8.5,
    maxRate: 14.5,
    defaultRate: 9.4,
    tenuresMonths: [12, 24, 36, 48, 60, 84],
    defaultTenureMonths: 60,
    rateRangeLabel: '8.5% – 14.5% p.a. (indicative)',
  },
  'Education Loan': {
    id: 'Education Loan',
    minAmount: 100000,
    maxAmount: 6000000,
    stepAmount: 50000,
    defaultAmount: 1200000,
    minRate: 8.9,
    maxRate: 13.8,
    defaultRate: 10.2,
    tenuresMonths: [12, 36, 60, 84, 120, 180],
    defaultTenureMonths: 84,
    rateRangeLabel: '8.9% – 13.8% p.a. (indicative)',
  },
};

export interface AmortizationResult {
  monthlyEmi: number;
  totalInterest: number;
  totalRepayment: number;
  principal: number;
  annualRatePct: number;
  tenureMonths: number;
}

export function calculateAmortization(
  principal: number,
  annualRatePct: number,
  tenureMonths: number
): AmortizationResult {
  const P = Math.max(0, Math.round(principal));
  const n = Math.max(1, Math.round(tenureMonths));
  const r = annualRatePct / 12 / 100;
  if (P === 0) {
    return { monthlyEmi: 0, totalInterest: 0, totalRepayment: 0, principal: 0, annualRatePct, tenureMonths: n };
  }
  const emiRaw = r === 0 ? P / n : (P * r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
  const monthlyEmi = Math.round(emiRaw);
  const totalRepayment = monthlyEmi * n;
  const totalInterest = Math.max(0, totalRepayment - P);
  return {
    monthlyEmi,
    totalInterest,
    totalRepayment,
    principal: P,
    annualRatePct,
    tenureMonths: n,
  };
}

export interface RepaymentScheduleRow {
  instalment: number;
  dueDate: string;
  emi: number;
  principalComponent: number;
  interestComponent: number;
  balanceAfter: number;
}

export function buildRepaymentSchedule(
  principal: number,
  annualRatePct: number,
  tenureMonths: number,
  startIsoDate: string,
  maxPreviewRows = 12
): RepaymentScheduleRow[] {
  const calc = calculateAmortization(principal, annualRatePct, tenureMonths);
  const monthlyRate = annualRatePct / 12 / 100;
  let balance = calc.principal;
  const rows: RepaymentScheduleRow[] = [];
  const start = new Date(`${startIsoDate}T00:00:00Z`);

  for (let i = 1; i <= Math.min(tenureMonths, maxPreviewRows); i++) {
    const interest = Math.round(balance * monthlyRate);
    let princ = Math.min(balance, calc.monthlyEmi - interest);
    if (i === tenureMonths) {
      princ = balance;
    }
    const emi = princ + interest;
    balance = Math.max(0, balance - princ);

    const d = new Date(start);
    d.setUTCMonth(d.getUTCMonth() + (i - 1));
    rows.push({
      instalment: i,
      dueDate: d.toISOString().slice(0, 10),
      emi,
      principalComponent: princ,
      interestComponent: interest,
      balanceAfter: balance,
    });
  }
  return rows;
}

export interface CreditBuilderHabitDefinition {
  id: string;
  title: string;
  description: string;
  impactLabel: string;
}

export const CREDIT_BUILDER_HABITS: CreditBuilderHabitDefinition[] = [
  {
    id: 'pay_before_due',
    title: 'Pay bills before due dates',
    description: 'Settle card bills and EMIs ahead of each statement deadline.',
    impactLabel: 'High impact factor',
  },
  {
    id: 'low_utilization',
    title: 'Maintain low credit utilisation',
    description: 'Keep total revolving card spend under 30% of combined limits.',
    impactLabel: 'High impact factor',
  },
  {
    id: 'avoid_extra_apps',
    title: 'Avoid unnecessary credit applications',
    description: 'Limit new card and loan applications to essential needs.',
    impactLabel: 'Moderate impact factor',
  },
  {
    id: 'credit_history_age',
    title: 'Maintain a healthy credit history',
    description: 'Keep older, well-managed credit accounts active in good standing.',
    impactLabel: 'Moderate impact factor',
  },
  {
    id: 'payment_consistency',
    title: 'Monitor payment consistency',
    description: 'Review monthly payment confirmations to prevent missed settlements.',
    impactLabel: 'High impact factor',
  },
  {
    id: 'review_report',
    title: 'Review credit report periodically',
    description: 'Check listed accounts and balances for discrepancies every quarter.',
    impactLabel: 'Low impact factor',
  },
];

export type AutopayFrequency = 'Weekly' | 'Monthly' | 'Quarterly' | 'Half-yearly' | 'Yearly';

export const AUTOPAY_FREQUENCIES: AutopayFrequency[] = [
  'Weekly',
  'Monthly',
  'Quarterly',
  'Half-yearly',
  'Yearly',
];

export function computeNextAutopayDate(startIso: string, frequency: AutopayFrequency): string {
  const date = new Date(`${startIso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  switch (frequency) {
    case 'Weekly':
      date.setUTCDate(date.getUTCDate() + 7);
      break;
    case 'Monthly':
      date.setUTCMonth(date.getUTCMonth() + 1);
      break;
    case 'Quarterly':
      date.setUTCMonth(date.getUTCMonth() + 3);
      break;
    case 'Half-yearly':
      date.setUTCMonth(date.getUTCMonth() + 6);
      break;
    case 'Yearly':
      date.setUTCFullYear(date.getUTCFullYear() + 1);
      break;
  }
  return date.toISOString().slice(0, 10);
}

export interface RewardSegmentConfig {
  id: string;
  label: string;
  coins: number;
  weight: number; // Out of 1000 (supports 0.2% = 2)
}

/**
 * Configurable server-side weighted distribution (sum = 1000):
 * - Better Luck Next Time: 45% (450)
 * - 5 Coins: 20% (200)
 * - 10 Coins: 15% (150)
 * - 20 Coins: 9% (90)
 * - 50 Coins: 6% (60)
 * - 100 Coins: 3% (30)
 * - 250 Coins: 1.8% (18)
 * - 500 Coins: 0.2% (2)
 */
export const REWARD_PROBABILITY_TABLE: RewardSegmentConfig[] = [
  { id: 'none', label: 'Better Luck Next Time', coins: 0, weight: 450 },
  { id: 'c5', label: '5 Coins', coins: 5, weight: 200 },
  { id: 'c10', label: '10 Coins', coins: 10, weight: 150 },
  { id: 'c20', label: '20 Coins', coins: 20, weight: 90 },
  { id: 'c50', label: '50 Coins', coins: 50, weight: 60 },
  { id: 'c100', label: '100 Coins', coins: 100, weight: 30 },
  { id: 'c250', label: '250 Coins', coins: 250, weight: 18 },
  { id: 'c500', label: '500 Coins', coins: 500, weight: 2 },
];

export interface ExpandedLoanOfferTemplate {
  id: string;
  title: string;
  lender: string;
  category: EmiLoanCategory | 'Loan Against Mutual Funds';
  type: 'Personal Credit Line' | 'Loan Against Mutual Funds' | 'Home Loan' | 'Vehicle Loan' | 'Education Loan';
  minAmount: number;
  maxAmount: number;
  indicativeRate: number;
  aprRange: string;
  tenureOptions: number[];
  processingFee: string;
  minScore: number;
  eligibilitySummary: string;
  highlight: string;
}

export const LOAN_OFFER_TEMPLATES: ExpandedLoanOfferTemplate[] = [
  {
    id: 'loan-rupyo-personal',
    title: 'Personal Credit Line',
    lender: 'HDFC Partner Desk (Indicative)',
    category: 'Personal Loan',
    type: 'Personal Credit Line',
    minAmount: 50000,
    maxAmount: 500000,
    indicativeRate: 11.99,
    aprRange: '11.99% p.a.',
    tenureOptions: [6, 12, 24, 36, 48],
    processingFee: '1.0% indicative (no foreclosure fee)',
    minScore: 750,
    eligibilitySummary: 'Score 750+ · Salaried or self-employed',
    highlight: 'Flexible withdrawal with monthly EMI',
  },
  {
    id: 'loan-lamf',
    title: 'Loan Against Mutual Funds',
    lender: 'ICICI Partner Desk (Indicative)',
    category: 'Loan Against Mutual Funds',
    type: 'Loan Against Mutual Funds',
    minAmount: 100000,
    maxAmount: 1000000,
    indicativeRate: 9.9,
    aprRange: '9.90% p.a.',
    tenureOptions: [12, 24, 36],
    processingFee: '₹999 flat indicative fee',
    minScore: 700,
    eligibilitySummary: 'Active mutual fund portfolio · Score 700+',
    highlight: 'Keep mutual fund units invested',
  },
  {
    id: 'loan-home-indicative',
    title: 'Home Loan Transfer',
    lender: 'SBI Home Finance (Indicative)',
    category: 'Home Loan',
    type: 'Home Loan',
    minAmount: 500000,
    maxAmount: 7500000,
    indicativeRate: 8.75,
    aprRange: '8.75% p.a.',
    tenureOptions: [60, 120, 180, 240, 300],
    processingFee: '0.35% indicative processing fee',
    minScore: 750,
    eligibilitySummary: 'Score 750+ · Existing or new home purchase',
    highlight: 'Long-tenure housing finance estimate',
  },
  {
    id: 'loan-vehicle-indicative',
    title: 'Drive Vehicle Loan',
    lender: 'Axis Auto Desk (Indicative)',
    category: 'Vehicle Loan',
    type: 'Vehicle Loan',
    minAmount: 150000,
    maxAmount: 2500000,
    indicativeRate: 9.4,
    aprRange: '9.40% p.a.',
    tenureOptions: [12, 24, 36, 48, 60, 84],
    processingFee: '0.5% indicative processing fee',
    minScore: 720,
    eligibilitySummary: 'Score 720+ · New four-wheeler purchase',
    highlight: 'Fixed monthly EMI over 1–7 years',
  },
  {
    id: 'loan-education-indicative',
    title: 'Scholar Education Loan',
    lender: 'IDFC FIRST Desk (Indicative)',
    category: 'Education Loan',
    type: 'Education Loan',
    minAmount: 200000,
    maxAmount: 4000000,
    indicativeRate: 10.2,
    aprRange: '10.20% p.a.',
    tenureOptions: [36, 60, 84, 120, 180],
    processingFee: '₹1,500 indicative documentation fee',
    minScore: 700,
    eligibilitySummary: 'Admission letter · Co-applicant required',
    highlight: 'Designed for higher education funding',
  },
];

export const ISSUER_BRAND_STYLES: Record<
  string,
  { short: string; wordmark: string; color: string; bg: string }
> = {
  'HDFC Bank': { short: 'HDFC', wordmark: 'HDFC BANK', color: '#004C8F', bg: '#E8F0F8' },
  'SBI Card': { short: 'SBI', wordmark: 'SBI Card', color: '#1A4FA3', bg: '#E9F0FB' },
  'Axis Bank': { short: 'AXIS', wordmark: 'AXIS BANK', color: '#861F41', bg: '#F6E8ED' },
  'ICICI Bank': { short: 'ICICI', wordmark: 'ICICI Bank', color: '#F37E20', bg: '#FDF0E4' },
  'Federal Bank': { short: 'FED', wordmark: 'FEDERAL BANK', color: '#00478F', bg: '#E8EFF8' },
};

export const NETWORK_BRAND_STYLES: Record<string, { wordmark: string; color: string }> = {
  Visa: { wordmark: 'VISA', color: '#1A1F71' },
  Mastercard: { wordmark: 'mastercard', color: '#EB001B' },
  RuPay: { wordmark: 'RuPay', color: '#097939' },
  Amex: { wordmark: 'AMEX', color: '#006FCF' },
  'Diners Club': { wordmark: 'Diners', color: '#0079BE' },
};
