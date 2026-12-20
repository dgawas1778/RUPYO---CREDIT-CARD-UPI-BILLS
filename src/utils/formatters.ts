import { formatPaiseINR, maskEmailAddress, storedRupeesToPaise } from '../../shared/paymentValidation';

export function formatINR(amount: number): string {
  return formatPaiseINR(storedRupeesToPaise(amount));
}

export { maskEmailAddress };

export function maskMobile(mobile: string): string {
  const digits = mobile.replace(/\D/g, '');
  if (digits.length < 10) return `+91 ${digits}`;
  return `+91 ${digits.slice(0, 2)}XXX XX${digits.slice(-3)}`;
}

export function maskPan(pan: string): string {
  const clean = pan.trim().toUpperCase();
  if (clean.length !== 10) return clean;
  return `${clean.slice(0, 2)}XXX${clean.slice(5, 9)}${clean.slice(9)}`;
}
