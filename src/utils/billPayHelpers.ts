import {
  formatPaiseINR,
  paiseToRupeesNumber,
  parseDecimalStringToPaise,
  storedRupeesToPaise,
} from '../../shared/paymentValidation';
import { BillCategory, CreditCard } from '../types';

export interface CategoryFieldConfig {
  billerLabel: string;
  identifierLabel: string;
  identifierPlaceholder: string;
  fetchButtonLabel: string;
  fetchingLabel: string;
  amountLabel: string;
  inputMode?: 'text' | 'numeric';
}

export const BILL_CATEGORY_FIELDS: Record<BillCategory, CategoryFieldConfig> = {
  'Credit Card': {
    billerLabel: 'Select Credit Card',
    identifierLabel: 'Card Number',
    identifierPlaceholder: '···· 7714',
    fetchButtonLabel: 'Fetch Statement',
    fetchingLabel: 'Fetching statement...',
    amountLabel: 'Payment Amount',
    inputMode: 'numeric',
  },
  Electricity: {
    billerLabel: 'Select Biller',
    identifierLabel: 'Consumer Number',
    identifierPlaceholder: 'e.g. KA-BLR-88291',
    fetchButtonLabel: 'Fetch Latest Bill',
    fetchingLabel: 'Fetching bill...',
    amountLabel: 'Payment Amount',
    inputMode: 'text',
  },
  Water: {
    billerLabel: 'Select Biller',
    identifierLabel: 'Consumer Number',
    identifierPlaceholder: 'e.g. BWSSB-402918',
    fetchButtonLabel: 'Fetch Latest Bill',
    fetchingLabel: 'Fetching bill...',
    amountLabel: 'Payment Amount',
    inputMode: 'text',
  },
  Gas: {
    billerLabel: 'Select Biller',
    identifierLabel: 'Customer ID / BP Number',
    identifierPlaceholder: 'e.g. MGL-771024',
    fetchButtonLabel: 'Fetch Latest Bill',
    fetchingLabel: 'Fetching bill...',
    amountLabel: 'Payment Amount',
    inputMode: 'text',
  },
  Broadband: {
    billerLabel: 'Select Provider',
    identifierLabel: 'Account / Landline Number',
    identifierPlaceholder: 'e.g. AIR-08041299',
    fetchButtonLabel: 'Fetch Latest Bill',
    fetchingLabel: 'Fetching bill...',
    amountLabel: 'Payment Amount',
    inputMode: 'text',
  },
  'Mobile Recharge': {
    billerLabel: 'Select Operator',
    identifierLabel: 'Mobile Number',
    identifierPlaceholder: 'e.g. 9820451930',
    fetchButtonLabel: 'Fetch Latest Bill',
    fetchingLabel: 'Fetching bill...',
    amountLabel: 'Payment Amount',
    inputMode: 'numeric',
  },
  DTH: {
    billerLabel: 'Select Operator',
    identifierLabel: 'Subscriber ID',
    identifierPlaceholder: 'e.g. 1029384756',
    fetchButtonLabel: 'Fetch Latest Bill',
    fetchingLabel: 'Fetching bill...',
    amountLabel: 'Payment Amount',
    inputMode: 'numeric',
  },
  Loans: {
    billerLabel: 'Select Lender',
    identifierLabel: 'Loan Account Number',
    identifierPlaceholder: 'e.g. HL-9920145',
    fetchButtonLabel: 'Fetch Latest EMI',
    fetchingLabel: 'Fetching EMI...',
    amountLabel: 'EMI Amount',
    inputMode: 'text',
  },
  Insurance: {
    billerLabel: 'Select Insurer',
    identifierLabel: 'Policy Number',
    identifierPlaceholder: 'e.g. POL-558201',
    fetchButtonLabel: 'Fetch Renewal Due',
    fetchingLabel: 'Fetching due...',
    amountLabel: 'Renewal Amount',
    inputMode: 'text',
  },
  FASTag: {
    billerLabel: 'Select Issuer',
    identifierLabel: 'Vehicle Number',
    identifierPlaceholder: 'e.g. KA01AB1234',
    fetchButtonLabel: 'Fetch Balance / Due',
    fetchingLabel: 'Fetching due...',
    amountLabel: 'Recharge Amount',
    inputMode: 'text',
  },
  Rent: {
    billerLabel: 'Select Property / Landlord',
    identifierLabel: 'Tenant / Account ID',
    identifierPlaceholder: 'e.g. UNIT-B-402',
    fetchButtonLabel: 'Fetch Rent Due',
    fetchingLabel: 'Fetching due...',
    amountLabel: 'Rent Amount',
    inputMode: 'text',
  },
};

export interface CreditCardPaymentStatus {
  canPay: boolean;
  label: string;
  blockedReason?: string;
}

/**
 * Determines whether a linked credit card can initiate bill payment.
 * - Frozen cards: blocked until unfrozen.
 * - Paid cards (due === 0): blocked because there is no outstanding due.
 * - Overdue cards: selectable and payable.
 */
export function getCreditCardPaymentStatus(card: CreditCard): CreditCardPaymentStatus {
  if (card.cardFrozen) {
    return {
      canPay: false,
      label: 'Frozen',
      blockedReason: 'This card is frozen. Unfreeze it in Card Controls to make a payment.',
    };
  }
  const duePaise = storedRupeesToPaise(card.currentDue);
  if (duePaise <= 0) {
    return {
      canPay: false,
      label: 'Paid',
      blockedReason: 'This card has no outstanding due to pay.',
    };
  }
  if (card.dueStatus === 'OVERDUE') {
    return {
      canPay: true,
      label: 'Overdue',
    };
  }
  return {
    canPay: true,
    label: `Due ${formatPaiseINR(duePaise)}`,
  };
}

export interface BillAmountValidationResult {
  valid: boolean;
  error?: string;
  amountPaise?: number;
  normalizedAmount?: number;
}

/**
 * Validates bill/EMI payment amounts using pure string-to-paise integer math.
 * Enforces whole-rupee entry (matching the existing backend `/api/payments/bill` contract)
 * and prevents amounts from exceeding the outstanding bill amount.
 */
export function validateBillPaymentAmount(
  rawAmount: string,
  outstandingDue: number
): BillAmountValidationResult {
  const duePaise = storedRupeesToPaise(outstandingDue);
  if (duePaise <= 0) {
    return { valid: false, error: 'No outstanding amount due for this bill.' };
  }

  const trimmed = rawAmount.trim();
  if (!trimmed) {
    return { valid: false, error: 'Enter a payment amount.' };
  }
  if (trimmed.startsWith('-')) {
    return { valid: false, error: 'Enter a valid payment amount.' };
  }

  const amountPaise = parseDecimalStringToPaise(trimmed);
  if (amountPaise === null) {
    return { valid: false, error: 'Enter a valid payment amount.' };
  }
  if (amountPaise < 100) {
    return { valid: false, error: 'Enter an amount of at least ₹1.' };
  }
  if (amountPaise % 100 !== 0) {
    return {
      valid: false,
      error: `Enter a whole rupee amount up to ${formatPaiseINR(duePaise)}.`,
    };
  }
  if (amountPaise > duePaise) {
    return {
      valid: false,
      error: `Amount cannot exceed outstanding due of ${formatPaiseINR(duePaise)}.`,
    };
  }

  return {
    valid: true,
    amountPaise,
    normalizedAmount: paiseToRupeesNumber(amountPaise),
  };
}

/**
 * Formats ISO dates (`YYYY-MM-DD`) into concise Indian English (e.g. `24 December 2026`).
 * Falls back cleanly if the backend returns an already formatted string.
 */
export function formatBillDueDate(rawDate: string): string {
  const trimmed = rawDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const [y, m, d] = trimmed.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(dt.getTime())) return trimmed;
  return dt.toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
