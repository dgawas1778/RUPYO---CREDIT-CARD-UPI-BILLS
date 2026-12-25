import crypto from 'crypto';

/**
 * Deterministic seeded PRNG derived from a persisted per-user account seed.
 * Ensures every newly registered account receives a genuinely distinct,
 * stable financial profile that never changes across page refreshes.
 */
export function createSeededRandom(seed: string): () => number {
  const hash = crypto.createHash('sha256').update(seed).digest();
  let state = hash.readUInt32BE(0) || 1;
  return () => {
    // Mulberry32 deterministic PRNG
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateProfileSeed(userId: string, mobile: string): string {
  return crypto
    .createHash('sha256')
    .update(`rupyo-profile-v2:${userId}:${mobile}:${crypto.randomBytes(8).toString('hex')}`)
    .digest('hex')
    .slice(0, 32);
}

/**
 * Deterministic illustrative credit score strictly within 751–900
 * for eligible demonstration profiles (different across users, stable per user).
 */
export function deriveSeededEligibleScore(seed: string): number {
  const hash = crypto.createHash('sha256').update(`score:${seed}`).digest();
  const value = hash.readUInt32BE(0);
  return 751 + (value % 150); // 751..900 inclusive
}

function pickUnique<T>(arr: T[], count: number, rand: () => number): T[] {
  const copy = [...arr];
  const out: T[] = [];
  const limit = Math.min(count, copy.length);
  for (let i = 0; i < limit; i++) {
    const idx = Math.floor(rand() * copy.length);
    out.push(copy.splice(idx, 1)[0]);
  }
  return out;
}

function randInt(rand: () => number, min: number, max: number): number {
  return Math.floor(rand() * (max - min + 1)) + min;
}

const BANK_POOL = [
  { bank: 'HDFC Bank', ifscPrefix: 'HDFC', nickname: 'Salary Savings' },
  { bank: 'ICICI Bank', ifscPrefix: 'ICIC', nickname: 'Primary Savings' },
  { bank: 'SBI', ifscPrefix: 'SBIN', nickname: 'Family Savings' },
  { bank: 'Axis Bank', ifscPrefix: 'UTIB', nickname: 'Priority Savings' },
  { bank: 'Federal Bank', ifscPrefix: 'FDRL', nickname: 'Everyday Savings' },
  { bank: 'Kotak Mahindra Bank', ifscPrefix: 'KKBK', nickname: '811 Digital' },
  { bank: 'IDFC FIRST Bank', ifscPrefix: 'IDFB', nickname: 'Wealth Savings' },
  { bank: 'Bank of Baroda', ifscPrefix: 'BARB', nickname: 'Advantage Savings' },
  { bank: 'Yes Bank', ifscPrefix: 'YESB', nickname: 'Select Savings' },
];

const CARD_POOL = [
  {
    bank: 'HDFC Bank',
    name: 'Regalia Gold',
    network: 'Visa' as const,
    grad: 'from-[#1a1d24] via-[#12151b] to-[#0a0c10]',
    accent: '#D6C28A',
    limitMin: 200000,
    limitMax: 450000,
  },
  {
    bank: 'HDFC Bank',
    name: 'Infinia Metal',
    network: 'Visa' as const,
    grad: 'from-[#1b1f27] via-[#14171d] to-[#0b0d11]',
    accent: '#D6C28A',
    limitMin: 400000,
    limitMax: 850000,
  },
  {
    bank: 'SBI Card',
    name: 'Cashback Elite',
    network: 'Mastercard' as const,
    grad: 'from-[#1a2029] via-[#12171e] to-[#0a0d12]',
    accent: '#A9B8D0',
    limitMin: 120000,
    limitMax: 300000,
  },
  {
    bank: 'Axis Bank',
    name: 'Atlas Travel',
    network: 'Visa' as const,
    grad: 'from-[#241b20] via-[#181216] to-[#0e0a0c]',
    accent: '#C99AA8',
    limitMin: 180000,
    limitMax: 420000,
  },
  {
    bank: 'ICICI Bank',
    name: 'Amazon Pay ICICI',
    network: 'Visa' as const,
    grad: 'from-[#23201b] via-[#171512] to-[#0d0c0a]',
    accent: '#D6B88A',
    limitMin: 150000,
    limitMax: 350000,
  },
  {
    bank: 'Federal Bank',
    name: 'Celesta RuPay',
    network: 'RuPay' as const,
    grad: 'from-[#1b2220] via-[#121715] to-[#0a0d0c]',
    accent: '#9CC0B0',
    limitMin: 100000,
    limitMax: 240000,
  },
];

const MERCHANT_TXN_POOL = [
  { title: 'BigBasket Fresh', cat: 'Groceries', min: 640, max: 2890 },
  { title: 'Swiggy Checkout', cat: 'Dining', min: 280, max: 1420 },
  { title: 'Uber India', cat: 'Transport', min: 190, max: 960 },
  { title: 'Blue Tokai Coffee', cat: 'Dining', min: 220, max: 780 },
  { title: 'Nykaa Essentials', cat: 'Shopping', min: 850, max: 3900 },
  { title: 'BookMyShow Tickets', cat: 'Entertainment', min: 450, max: 1850 },
  { title: 'Apollo Pharmacy', cat: 'Health', min: 310, max: 1640 },
  { title: 'Zomato Gold Order', cat: 'Dining', min: 320, max: 1550 },
  { title: 'Decathlon Sports', cat: 'Lifestyle', min: 1100, max: 4800 },
  { title: 'Croma Electronics', cat: 'Electronics', min: 1450, max: 7200 },
  { title: 'IndiGo Express', cat: 'Travel', min: 2600, max: 6900 },
  { title: 'Urban Company', cat: 'Services', min: 490, max: 2100 },
];

export interface SeededBankDraft {
  id: string;
  bankName: string;
  nickname: string;
  maskedAccount: string;
  ifsc: string;
  vpa: string;
  ledgerBalance: number;
  pendingDebits: number;
  applicableHolds: number;
  isPrimary: number;
  upiLiteEnabled: number;
  upiLiteBalance: number;
  accountType: 'Savings' | 'RuPay Credit UPI';
}

export interface SeededCardDraft {
  id: string;
  bankName: string;
  cardName: string;
  network: 'Visa' | 'Mastercard' | 'RuPay';
  lastFour: string;
  expiryMonth: string;
  expiryYear: string;
  creditLimit: number;
  currentDue: number;
  minDue: number;
  dueOffsetDays: number;
  autopayEnabled: number;
  gradientClass: string;
  accentHex: string;
  recentSpends: Array<{ id: string; merchant: string; category: string; date: string; amount: number }>;
}

export interface SeededTxnDraft {
  id: string;
  title: string;
  subtitle: string;
  kind: 'UPI' | 'Card Bill' | 'Utility Bill' | 'Loan EMI' | 'Reward' | 'Cashback';
  category: string;
  amount: number;
  direction: 'debit' | 'credit';
  status: 'Success' | 'Pending' | 'Failed';
  timestamp: string;
  daysAgo: number;
  paymentSource: string;
  coinsEarned: number;
  cashbackEarned: number;
}

export interface SeededBillDraft {
  id: string;
  category: string;
  billerName: string;
  consumerNumber: string;
  amount: number;
  dueOffsetDays: number;
  period: string;
}

export interface SeededProfileBundle {
  rewardsBalance: number;
  cashbackBalance: number;
  banks: SeededBankDraft[];
  cards: SeededCardDraft[];
  transactions: SeededTxnDraft[];
  bills: SeededBillDraft[];
}

export function buildPersonalizedSeedBundle(
  userId: string,
  fullName: string,
  seed: string
): SeededProfileBundle {
  const rand = createSeededRandom(seed);
  const firstName = fullName.split(' ')[0].toLowerCase().replace(/[^a-z]/g, '') || 'member';
  const suffixHandle = seed.slice(0, 3);

  const chosenBanks = pickUnique(BANK_POOL, randInt(rand, 2, 3), rand);
  const banks: SeededBankDraft[] = chosenBanks.map((b, idx) => {
    const last4 = String(randInt(rand, 1021, 9876));
    const branchCode = String(randInt(rand, 102, 941)).padStart(4, '0');
    const ledger = randInt(rand, 42, 165) * 1000 + randInt(rand, 120, 890);
    return {
      id: `${userId}-bank-${idx + 1}`,
      bankName: b.bank,
      nickname: idx === 0 ? b.nickname : `${b.bank.split(' ')[0]} Reserve`,
      maskedAccount: `•••• ${last4}`,
      ifsc: `${b.ifscPrefix}000${branchCode}`,
      vpa: idx === 0 ? `${firstName}.${suffixHandle}@rupyo` : `${firstName}${last4.slice(-2)}@ok${b.ifscPrefix.toLowerCase()}`,
      ledgerBalance: ledger,
      pendingDebits: idx === 0 ? randInt(rand, 0, 2) * 450 : 0,
      applicableHolds: 0,
      isPrimary: idx === 0 ? 1 : 0,
      upiLiteEnabled: idx === 0 ? 1 : 0,
      upiLiteBalance: idx === 0 ? randInt(rand, 400, 1800) : 0,
      accountType: 'Savings',
    };
  });

  const chosenCards = pickUnique(CARD_POOL, randInt(rand, 2, 3), rand);
  const cards: SeededCardDraft[] = chosenCards.map((c, idx) => {
    const last4 = String(randInt(rand, 1104, 9892));
    const limit = Math.round(randInt(rand, c.limitMin / 10000, c.limitMax / 10000)) * 10000;
    const utilRatio = 0.08 + rand() * 0.22;
    const currentDue = Math.round((limit * utilRatio) / 10) * 10;
    const minDue = Math.max(500, Math.round((currentDue * 0.05) / 10) * 10);
    const merchantSlice = pickUnique(MERCHANT_TXN_POOL, 3, rand);
    return {
      id: `${userId}-card-${idx + 1}`,
      bankName: c.bank,
      cardName: c.name,
      network: c.network,
      lastFour: last4,
      expiryMonth: String(randInt(rand, 1, 12)).padStart(2, '0'),
      expiryYear: String(randInt(rand, 2028, 2031)),
      creditLimit: limit,
      currentDue,
      minDue,
      dueOffsetDays: randInt(rand, 2, 16),
      autopayEnabled: idx === 0 ? 1 : 0,
      gradientClass: c.grad,
      accentHex: c.accent,
      recentSpends: merchantSlice.map((m, mIdx) => ({
        id: `${userId}-cs-${idx}-${mIdx}`,
        merchant: m.title,
        category: m.cat,
        date: `${randInt(rand, 1, 12)}d ago`,
        amount: randInt(rand, m.min, m.max),
      })),
    };
  });

  const chosenMerchants = pickUnique(MERCHANT_TXN_POOL, 7, rand);
  const primaryBankLabel = `${banks[0].bankName} ${banks[0].maskedAccount}`;
  const transactions: SeededTxnDraft[] = chosenMerchants.map((m, idx) => {
    const amount = randInt(rand, m.min, m.max);
    const daysAgo = idx * 2 + 1;
    const isPending = idx === 4 && rand() > 0.5;
    const isFailed = idx === 5 && rand() > 0.65;
    return {
      id: `${userId}-txn-${idx + 1}`,
      title: m.title,
      subtitle: isFailed ? 'Declined · Bank timeout' : isPending ? 'Pending · Processing' : `${m.cat} · UPI`,
      kind: 'UPI',
      category: m.cat,
      amount,
      direction: 'debit',
      status: isFailed ? 'Failed' : isPending ? 'Pending' : 'Success',
      timestamp: daysAgo === 1 ? 'Yesterday' : `${daysAgo}d ago`,
      daysAgo,
      paymentSource: primaryBankLabel,
      coinsEarned: isFailed || isPending ? 0 : Math.min(25, Math.max(5, Math.round(amount / 150))),
      cashbackEarned: isFailed || isPending ? 0 : rand() > 0.65 ? randInt(rand, 15, 65) : 0,
    };
  });

  const totalCashbackCredit = transactions.reduce((s, t) => s + t.cashbackEarned, 0);
  if (totalCashbackCredit > 0) {
    transactions.push({
      id: `${userId}-txn-cb`,
      title: 'Member Cashback Credit',
      subtitle: 'Cashback Wallet · Settled',
      kind: 'Cashback',
      category: 'Rewards',
      amount: totalCashbackCredit,
      direction: 'credit',
      status: 'Success',
      timestamp: '3d ago',
      daysAgo: 3,
      paymentSource: 'RUPYO Rewards',
      coinsEarned: 0,
      cashbackEarned: totalCashbackCredit,
    });
  }

  const billOptions: SeededBillDraft[] = [
    {
      id: `${userId}-bill-elec`,
      category: 'Electricity',
      billerName: pickUnique(['BESCOM Bangalore', 'Tata Power Mumbai', 'Adani Electricity'], 1, rand)[0],
      consumerNumber: `EL-${randInt(rand, 100450, 998120)}`,
      amount: randInt(rand, 1280, 4650),
      dueOffsetDays: randInt(rand, 3, 12),
      period: 'Current Billing Cycle',
    },
    {
      id: `${userId}-bill-bb`,
      category: 'Broadband',
      billerName: pickUnique(['Airtel Xstream Fiber', 'JioFiber', 'ACT Fibernet'], 1, rand)[0],
      consumerNumber: `BB-${randInt(rand, 204100, 889400)}`,
      amount: randInt(rand, 799, 1499),
      dueOffsetDays: randInt(rand, 4, 15),
      period: 'Monthly Fiber Plan',
    },
    {
      id: `${userId}-bill-mob`,
      category: 'Mobile Recharge',
      billerName: pickUnique(['Airtel Postpaid', 'Jio Postpaid', 'Vi Red'], 1, rand)[0],
      consumerNumber: `MOB-${randInt(rand, 310200, 945600)}`,
      amount: randInt(rand, 499, 999),
      dueOffsetDays: randInt(rand, 2, 10),
      period: 'Monthly Mobile Plan',
    },
    {
      id: `${userId}-bill-fastag`,
      category: 'FASTag',
      billerName: pickUnique(['ICICI FASTag', 'HDFC FASTag', 'SBI FASTag'], 1, rand)[0],
      consumerNumber: `FT-${randInt(rand, 41200, 98100)}`,
      amount: randInt(rand, 500, 1200),
      dueOffsetDays: randInt(rand, 6, 18),
      period: 'Toll Wallet Top-up',
    },
  ];

  if (rand() > 0.35) {
    billOptions.push({
      id: `${userId}-bill-loan`,
      category: 'Loans',
      billerName: pickUnique(['IDFC FIRST Home Loan EMI', 'Bajaj Finserv Consumer EMI', 'HDFC Personal Loan EMI'], 1, rand)[0],
      consumerNumber: `LN-${randInt(rand, 112400, 987500)}`,
      amount: randInt(rand, 3200, 18900),
      dueOffsetDays: randInt(rand, 2, 9),
      period: `EMI #${randInt(rand, 3, 18)} of 36`,
    });
  }

  return {
    rewardsBalance: randInt(rand, 180, 920),
    cashbackBalance: randInt(rand, 120, 640),
    banks,
    cards,
    transactions,
    bills: billOptions,
  };
}
