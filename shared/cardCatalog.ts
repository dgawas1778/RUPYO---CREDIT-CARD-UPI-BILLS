export type SupportedIssuer =
  | 'HDFC Bank'
  | 'SBI Card'
  | 'ICICI Bank'
  | 'Axis Bank'
  | 'Federal Bank';

export type SupportedNetwork = 'Visa' | 'Mastercard' | 'RuPay' | 'Amex';

export interface SampleTestCard {
  id: string;
  issuer: SupportedIssuer;
  network: SupportedNetwork;
  cardName: string;
  variant: string;
  testNumber: string;
  formattedNumber: string;
  lastFour: string;
  defaultExpiryMonth: number;
  defaultExpiryYear: number;
  creditLimit: number;
  colorTheme: string;
  rewardMultiplier: string;
}

export const SUPPORTED_ISSUERS: SupportedIssuer[] = [
  'HDFC Bank',
  'SBI Card',
  'ICICI Bank',
  'Axis Bank',
  'Federal Bank',
];

export const SUPPORTED_NETWORKS: SupportedNetwork[] = [
  'Visa',
  'Mastercard',
  'RuPay',
  'Amex',
];

/**
 * Controlled sample test-card catalogue for RUPYO's educational MVP.
 * Every number passes the Luhn checksum and represents a synthetic demo test card
 * (never a real live customer card).
 */
export const SAMPLE_TEST_CARD_CATALOG: SampleTestCard[] = [
  {
    id: 'cat-hdfc-infinia-visa',
    issuer: 'HDFC Bank',
    network: 'Visa',
    cardName: 'Regalia Gold',
    variant: 'Metal Edition',
    testNumber: '4111111111112846',
    formattedNumber: '4111 1111 1111 2846',
    lastFour: '2846',
    defaultExpiryMonth: 8,
    defaultExpiryYear: 2029,
    creditLimit: 350000,
    colorTheme: 'obsidian',
    rewardMultiplier: '4x on travel & dining',
  },
  {
    id: 'cat-sbi-elite-rupay',
    issuer: 'SBI Card',
    network: 'RuPay',
    cardName: 'PRIME Select',
    variant: 'RuPay Contactless',
    testNumber: '6070931111117204',
    formattedNumber: '6070 9311 1111 7204',
    lastFour: '7204',
    defaultExpiryMonth: 11,
    defaultExpiryYear: 2028,
    creditLimit: 240000,
    colorTheme: 'graphite',
    rewardMultiplier: '5x on utility & grocery',
  },
  {
    id: 'cat-icici-emeralde-mc',
    issuer: 'ICICI Bank',
    network: 'Mastercard',
    cardName: 'Sapphiro',
    variant: 'World Mastercard',
    testNumber: '5500000000003917',
    formattedNumber: '5500 0000 0000 3917',
    lastFour: '3917',
    defaultExpiryMonth: 5,
    defaultExpiryYear: 2029,
    creditLimit: 400000,
    colorTheme: 'champagne',
    rewardMultiplier: '3x on international spend',
  },
  {
    id: 'cat-axis-atlas-visa',
    issuer: 'Axis Bank',
    network: 'Visa',
    cardName: 'Atlas Reserve',
    variant: 'Signature',
    testNumber: '4242424242426155',
    formattedNumber: '4242 4242 4242 6155',
    lastFour: '6155',
    defaultExpiryMonth: 10,
    defaultExpiryYear: 2029,
    creditLimit: 300000,
    colorTheme: 'espresso',
    rewardMultiplier: '5 EDGE Miles on flights',
  },
  {
    id: 'cat-federal-celesta-amex',
    issuer: 'Federal Bank',
    network: 'Amex',
    cardName: 'Celesta',
    variant: 'Signature Demo',
    testNumber: '378282246310005',
    formattedNumber: '3782 822463 10005',
    lastFour: '0005',
    defaultExpiryMonth: 7,
    defaultExpiryYear: 2028,
    creditLimit: 180000,
    colorTheme: 'bronze',
    rewardMultiplier: '3x on dining & weekends',
  },
];

export function stripCardDigits(input: string): string {
  return String(input || '').replace(/[\s-]/g, '');
}

export function formatCardNumberInput(input: string): string {
  const digits = String(input || '').replace(/\D/g, '').slice(0, 19);
  if (digits.startsWith('34') || digits.startsWith('37')) {
    const p1 = digits.slice(0, 4);
    const p2 = digits.slice(4, 10);
    const p3 = digits.slice(10, 15);
    return [p1, p2, p3].filter(Boolean).join(' ');
  }
  return digits.replace(/(\d{4})(?=\d)/g, '$1 ');
}

export function passesLuhnCheck(rawDigits: string): boolean {
  const digits = stripCardDigits(rawDigits);
  if (!/^\d{13,19}$/.test(digits)) return false;

  let sum = 0;
  let shouldDouble = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let digit = Number(digits[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }
  return sum % 10 === 0;
}

export function detectNetworkFromDigits(rawDigits: string): SupportedNetwork | null {
  const digits = stripCardDigits(rawDigits);
  if (/^4/.test(digits)) return 'Visa';
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard';
  if (/^(34|37)/.test(digits)) return 'Amex';
  if (/^(60|65|81|82|508)/.test(digits)) return 'RuPay';
  return null;
}

export interface DemoCardSubmissionInput {
  issuer: string;
  cardholderName: string;
  cardNumber: string;
  expiryMonth: number | string;
  expiryYear: number | string;
  network: string;
}

export interface DemoCardValidationResult {
  valid: boolean;
  errorCode?:
    | 'format'
    | 'cardholder'
    | 'luhn'
    | 'expiry'
    | 'issuer'
    | 'network'
    | 'catalogue';
  error?: string;
  catalogEntry?: SampleTestCard;
  sanitized?: {
    issuer: SupportedIssuer;
    network: SupportedNetwork;
    cardholderName: string;
    lastFour: string;
    expiryMonth: number;
    expiryYear: number;
    expiryDisplay: string;
  };
}

export function validateDemoCardSubmission(
  input: DemoCardSubmissionInput,
  now: Date = new Date()
): DemoCardValidationResult {
  const issuer = String(input.issuer || '').trim();
  const network = String(input.network || '').trim();
  const cardholderName = String(input.cardholderName || '').trim().replace(/\s+/g, ' ');
  const digits = stripCardDigits(input.cardNumber);
  const expMonth = Number(input.expiryMonth);
  let expYear = Number(input.expiryYear);

  if (expYear > 0 && expYear < 100) {
    expYear += 2000;
  }

  if (!SUPPORTED_ISSUERS.includes(issuer as SupportedIssuer)) {
    return {
      valid: false,
      errorCode: 'issuer',
      error: 'Select a supported card issuer.',
    };
  }

  if (!SUPPORTED_NETWORKS.includes(network as SupportedNetwork)) {
    return {
      valid: false,
      errorCode: 'network',
      error: 'Select a supported card network.',
    };
  }

  if (cardholderName.length < 2 || cardholderName.length > 60) {
    return {
      valid: false,
      errorCode: 'cardholder',
      error: 'Enter the cardholder name (2 to 60 characters).',
    };
  }

  if (!/^\d{15,19}$/.test(digits)) {
    return {
      valid: false,
      errorCode: 'format',
      error: 'Enter a valid 15- to 19-digit test card number.',
    };
  }

  if (!passesLuhnCheck(digits)) {
    return {
      valid: false,
      errorCode: 'luhn',
      error: 'Card number failed check-digit validation.',
    };
  }

  if (
    !Number.isInteger(expMonth) ||
    expMonth < 1 ||
    expMonth > 12 ||
    !Number.isInteger(expYear) ||
    expYear < 2000 ||
    expYear > 2099
  ) {
    return {
      valid: false,
      errorCode: 'expiry',
      error: 'Enter a valid expiry month and year.',
    };
  }

  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth() + 1;
  if (expYear < currentYear || (expYear === currentYear && expMonth < currentMonth)) {
    return {
      valid: false,
      errorCode: 'expiry',
      error: 'This card has expired. Use a future expiry date.',
    };
  }

  const detectedNetwork = detectNetworkFromDigits(digits);
  if (detectedNetwork && detectedNetwork !== network) {
    return {
      valid: false,
      errorCode: 'network',
      error: `Card number matches ${detectedNetwork}, not ${network}.`,
    };
  }

  const catalogEntry = SAMPLE_TEST_CARD_CATALOG.find(
    (item) =>
      item.testNumber === digits &&
      item.issuer === issuer &&
      item.network === network
  );

  if (!catalogEntry) {
    return {
      valid: false,
      errorCode: 'catalogue',
      error:
        'Demo mode accepts only cards from the sample test-card catalogue. Choose one below.',
    };
  }

  const mm = String(expMonth).padStart(2, '0');
  const yy = String(expYear).slice(-2);

  return {
    valid: true,
    catalogEntry,
    sanitized: {
      issuer: catalogEntry.issuer,
      network: catalogEntry.network,
      cardholderName,
      lastFour: digits.slice(-4),
      expiryMonth: expMonth,
      expiryYear: expYear,
      expiryDisplay: `${mm}/${yy}`,
    },
  };
}
