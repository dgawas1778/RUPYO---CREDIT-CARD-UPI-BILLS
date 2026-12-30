/**
 * Pure, zero-dependency UPI payment amount validation and integer-paise math.
 *
 * Financial precision guarantee:
 * - Never relies on floating-point multiplication (no `Math.round(amount * 100)`).
 * - Parses raw decimal strings directly into integer paise.
 * - Configurable MVP demo transaction ceiling (₹1.00 to ₹1,00,000).
 */

export const MIN_UPI_PAISE = 100; // ₹1.00
export const MAX_UPI_PAISE = 10_000_000; // ₹1,00,000.00
export const MAX_BILL_PAISE = 100_000_000; // ₹10,00,000.00
export const MAX_UPI_AMOUNT_INPUT_LENGTH = 9; // e.g. "100000.00"

export type PaymentKind = 'upi' | 'bill';

const STRICT_DECIMAL_RE = /^\d{1,9}(?:\.(\d{1,2}))?$/;

export interface UpiAmountValidationResult {
  valid: boolean;
  error?: string;
  amountPaise?: number;
  normalizedAmount?: number;
  formatted?: string;
}

/**
 * Parses a strict numeric decimal string directly into integer paise without float math.
 * Returns null for empty, negative, alphabetical, scientific notation, >2 decimal places,
 * or malformed strings.
 */
export function parseDecimalStringToPaise(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.length > 16) return null;
  const match = STRICT_DECIMAL_RE.exec(trimmed);
  if (!match) return null;

  const [wholePart, fracPart = ''] = trimmed.split('.');
  const paddedFrac = fracPart.padEnd(2, '0');

  // Guard against integer overflow on excessively large numeric strings
  const wholeInt = Number.parseInt(wholePart, 10);
  const fracInt = Number.parseInt(paddedFrac, 10);
  if (!Number.isSafeInteger(wholeInt) || !Number.isSafeInteger(fracInt)) return null;
  const paise = wholeInt * 100 + fracInt;
  if (!Number.isSafeInteger(paise)) return null;
  return paise;
}

/**
 * Converts a stored DB numeric rupee value (whole integer or 2-decimal number) into integer paise
 * via string formatting (`toFixed(2)`) rather than floating-point multiplication.
 */
export function storedRupeesToPaise(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const fixed = value.toFixed(2);
  const isNeg = fixed.startsWith('-');
  const unsigned = isNeg ? fixed.slice(1) : fixed;
  const [wholeStr, fracStr = '00'] = unsigned.split('.');
  const paise = Number.parseInt(wholeStr, 10) * 100 + Number.parseInt(fracStr.padEnd(2, '0').slice(0, 2), 10);
  return isNeg ? -paise : paise;
}

/**
 * Converts integer paise back to an exact JS number with up to 2 decimal places using string construction.
 */
export function paiseToRupeesNumber(paise: number): number {
  const isNeg = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  const num = Number(frac === '00' ? `${whole}` : `${whole}.${frac}`);
  return isNeg ? -num : num;
}

/**
 * Formats integer paise in Indian rupee notation (`en-IN`), omitting `.00` for whole rupees.
 */
export function formatPaiseINR(paise: number): string {
  const isNeg = paise < 0;
  const abs = Math.abs(Math.trunc(paise));
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  const wholeFormatted = whole.toLocaleString('en-IN');
  const sign = isNeg ? '-' : '';
  if (frac === 0) return `${sign}₹${wholeFormatted}`;
  return `${sign}₹${wholeFormatted}.${String(frac).padStart(2, '0')}`;
}

function validateAmountWithCap(
  rawInput: string | number | null | undefined,
  maxPaise: number,
  maxErrorMessage: string
): UpiAmountValidationResult {
  if (rawInput === null || rawInput === undefined) {
    return { valid: false, error: 'Please enter a valid payment amount.' };
  }

  const raw = typeof rawInput === 'number' ? (Number.isFinite(rawInput) ? String(rawInput) : '') : String(rawInput);
  const trimmed = raw.trim();

  if (!trimmed) {
    return { valid: false, error: 'Please enter a valid payment amount.' };
  }

  // Explicitly catch negative numbers before regex check
  if (trimmed.startsWith('-')) {
    return { valid: false, error: 'Please enter a valid payment amount.' };
  }

  const parts = trimmed.split('.');
  if (parts.length > 2) {
    return { valid: false, error: 'Please enter a valid payment amount.' };
  }
  if (parts[0].length > 9 || (parts[1] !== undefined && parts[1].length > 2)) {
    return { valid: false, error: 'Please enter a valid payment amount.' };
  }

  const paise = parseDecimalStringToPaise(trimmed);
  if (paise === null) {
    return { valid: false, error: 'Please enter a valid payment amount.' };
  }

  if (paise < MIN_UPI_PAISE) {
    return { valid: false, error: 'Enter an amount of at least ₹1.' };
  }

  if (paise > maxPaise) {
    return { valid: false, error: maxErrorMessage };
  }

  return {
    valid: true,
    amountPaise: paise,
    normalizedAmount: paiseToRupeesNumber(paise),
    formatted: formatPaiseINR(paise),
  };
}

/**
 * Validates a raw UPI payment amount input (string or number) against MVP demo limits (₹1 to ₹1,00,000).
 */
export function validateUpiAmountInput(rawInput: string | number | null | undefined): UpiAmountValidationResult {
  return validateAmountWithCap(rawInput, MAX_UPI_PAISE, 'Maximum transaction amount is ₹1,00,000.');
}

/**
 * Live input sanitizer for decimal UPI amount fields. Allows digits and at most one decimal point
 * with up to 2 fractional digits; rejects negative signs, letters, and overly long numbers.
 */
export function sanitizeUpiAmountInput(nextRaw: string): string {
  const cleaned = nextRaw.replace(/[^\d.]/g, '');
  const firstDot = cleaned.indexOf('.');
  if (firstDot === -1) {
    // Allow up to 7 digits so user typing "1000000" immediately sees the max-limit error instead of silent truncation
    return cleaned.slice(0, 7);
  }
  const whole = cleaned.slice(0, firstDot).slice(0, 7);
  const frac = cleaned.slice(firstDot + 1).replace(/\./g, '').slice(0, 2);
  return `${whole}.${frac}`;
}

export interface ConsumerIdentifierValidationResult {
  valid: boolean;
  error?: string;
  normalized?: string;
}

const CONSUMER_ID_RE = /^[A-Za-z0-9][A-Za-z0-9/_ .-]{3,31}$/;

/**
 * Validates a bill payment consumer/account identifier.
 * For Credit Card bill payments, validates that a linked cardId is selected instead.
 */
export function validateConsumerIdentifier(
  category: string,
  consumerNumber: string | null | undefined,
  cardId?: string | null
): ConsumerIdentifierValidationResult {
  if (category === 'Credit Card') {
    const cleanCardId = String(cardId || '').trim();
    if (!cleanCardId) {
      return { valid: false, error: 'Select a valid linked credit card to pay.' };
    }
    return { valid: true, normalized: cleanCardId };
  }

  const trimmed = String(consumerNumber || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Enter a valid consumer or account identifier.' };
  }
  if (trimmed.length < 4 || trimmed.length > 32) {
    return { valid: false, error: 'Consumer or account identifier must be 4 to 32 characters.' };
  }
  if (!CONSUMER_ID_RE.test(trimmed)) {
    return { valid: false, error: 'Consumer or account identifier contains invalid characters.' };
  }
  return { valid: true, normalized: trimmed };
}

/**
 * Validates a bill/card/EMI payment amount using pure string-to-paise integer math.
 * Supports paise precision (up to 2 decimal places) with a separate ₹10,00,000 ceiling.
 */
export function validateBillAmountInput(
  rawInput: string | number | null | undefined,
  outstandingDue?: number,
  options?: { fullPaymentOnly?: boolean }
): UpiAmountValidationResult {
  const base = validateAmountWithCap(
    rawInput,
    MAX_BILL_PAISE,
    'Maximum bill payment amount is ₹10,00,000.'
  );
  if (outstandingDue !== undefined) {
    const duePaise = storedRupeesToPaise(outstandingDue);
    if (duePaise <= 0) {
      return { valid: false, error: 'No outstanding amount due for this bill.' };
    }
    if (!base.valid || base.amountPaise === undefined) {
      return base;
    }
    if (options?.fullPaymentOnly && base.amountPaise !== duePaise) {
      return {
        valid: false,
        error: `Monthly EMI must be paid in full (${formatPaiseINR(duePaise)}) in a single payment.`,
      };
    }
    if (base.amountPaise > duePaise) {
      return {
        valid: false,
        error: `Amount cannot exceed outstanding due of ${formatPaiseINR(duePaise)}.`,
      };
    }
    return base;
  }
  return base;
}

export function maskEmailAddress(email: string): string {
  const clean = email.trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx);
  if (local.length <= 2) return `${local[0] || ''}***${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}${domain}`;
}
