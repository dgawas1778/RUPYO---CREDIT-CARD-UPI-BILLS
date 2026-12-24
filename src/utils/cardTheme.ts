import { CreditCard } from '../types';

/**
 * Pure presentation helper mapping linked credit cards to restrained matte-metallic finishes.
 * Preserves all backend card records untouched while replacing legacy vibrant gradients.
 */
export function getCardMetalFinish(card: Pick<CreditCard, 'bankName' | 'network' | 'lastFour'>): string {
  const bank = card.bankName.toLowerCase();
  if (bank.includes('hdfc')) {
    return 'from-[#1F2229] via-[#17191E] to-[#111216] border-[#343844]';
  }
  if (bank.includes('sbi')) {
    return 'from-[#22252A] via-[#1A1C20] to-[#121316] border-[#383B42]';
  }
  if (bank.includes('icici')) {
    return 'from-[#29231E] via-[#1E1A16] to-[#141210] border-[#42382F]';
  }
  if (bank.includes('axis')) {
    return 'from-[#261F23] via-[#1C171A] to-[#131012] border-[#3E3339]';
  }
  if (bank.includes('amex') || bank.includes('american')) {
    return 'from-[#27241B] via-[#1E1C15] to-[#14120E] border-[#453F2E]';
  }
  const digit = Number(card.lastFour.slice(-1)) || 0;
  return digit % 2 === 0
    ? 'from-[#202022] via-[#18181A] to-[#111112] border-[#353538]'
    : 'from-[#25221C] via-[#1C1A16] to-[#13120F] border-[#3C372D]';
}
