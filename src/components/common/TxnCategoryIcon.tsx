import React from 'react';
import {
  BadgePercent,
  CreditCard,
  Gift,
  Landmark,
  ReceiptText,
  Smartphone,
} from 'lucide-react';
import { TransactionKind } from '../../types';

interface TxnCategoryIconProps {
  kind: TransactionKind;
  className?: string;
}

/**
 * Neutral monochrome category icon for transaction rows.
 * Replaces colorful directional arrows consistently across Home and Payments views.
 */
export const TxnCategoryIcon: React.FC<TxnCategoryIconProps> = ({
  kind,
  className = 'w-4 h-4 text-[var(--rupyo-muted)]',
}) => {
  switch (kind) {
    case 'UPI':
      return <Smartphone className={className} aria-hidden="true" />;
    case 'Card Bill':
      return <CreditCard className={className} aria-hidden="true" />;
    case 'Utility Bill':
      return <ReceiptText className={className} aria-hidden="true" />;
    case 'Loan EMI':
      return <Landmark className={className} aria-hidden="true" />;
    case 'Cashback':
      return <BadgePercent className={className} aria-hidden="true" />;
    case 'Reward':
      return <Gift className={className} aria-hidden="true" />;
    default:
      return <ReceiptText className={className} aria-hidden="true" />;
  }
};
