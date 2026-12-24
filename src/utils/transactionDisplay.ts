import { Transaction } from '../types';
import { formatINR } from './formatters';

/**
 * Shared transaction amount color rule (identical across Dark Mode & Light Mode via semantic tokens):
 * - Pending: warm amber
 * - Failed: coral/crimson
 * - Credited (Success credit): semantic emerald green (--rupyo-success)
 * - Debited (Success debit): normal primary text color (alabaster in Dark Mode, charcoal in Light Mode)
 */
export function getTxnAmountColorClass(txn: Pick<Transaction, 'status' | 'direction'>): string {
  if (txn.status === 'Pending') return 'text-[var(--rupyo-amber)]';
  if (txn.status === 'Failed') return 'text-[var(--rupyo-crimson)]';
  if (txn.direction === 'credit') return 'text-[var(--rupyo-success)]';
  return 'text-[var(--rupyo-text)]';
}

export function getTxnAmountPrefix(txn: Pick<Transaction, 'status' | 'direction'>): string {
  if (txn.status === 'Pending' || txn.status === 'Failed') return '';
  return txn.direction === 'credit' ? '+' : '-';
}

export function formatTxnAmountDisplay(
  txn: Pick<Transaction, 'status' | 'direction' | 'kind' | 'amount'>,
  rewardUnit: 'C' | 'Coins' = 'Coins'
): string {
  const prefix = getTxnAmountPrefix(txn);
  if (txn.kind === 'Reward' && txn.direction === 'debit') {
    return `${prefix}${txn.amount.toLocaleString('en-IN')} ${rewardUnit}`;
  }
  return `${prefix}${formatINR(txn.amount)}`;
}

export function shouldShowTxnRowStatus(txn: Pick<Transaction, 'status'>): boolean {
  return txn.status === 'Pending' || txn.status === 'Failed';
}

export function getTxnStatusTextClass(txn: Pick<Transaction, 'status'>): string {
  if (txn.status === 'Pending') return 'text-[var(--rupyo-amber)] font-medium';
  if (txn.status === 'Failed') return 'text-[var(--rupyo-crimson)] font-medium';
  return 'text-[var(--rupyo-muted)]';
}

export function getTxnReceiptHeaderClass(txn: Pick<Transaction, 'status' | 'direction'>): string {
  if (txn.status === 'Pending') return 'text-[var(--rupyo-amber)]';
  if (txn.status === 'Failed') return 'text-[var(--rupyo-crimson)]';
  if (txn.direction === 'credit') return 'text-[var(--rupyo-success)]';
  return 'text-[var(--rupyo-muted)]';
}
