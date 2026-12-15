import { BureauName, BureauReport } from '../types';

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface BureauInquiryResult {
  approved: boolean;
  score: number;
  bureau: BureauName;
  pan: string;
  reason: string;
}

export const bureauService = {
  validatePan(pan: string): boolean {
    return /^[A-Z]{5}[0-9]{4}[A-Z]{1}$/.test(pan.trim().toUpperCase());
  },

  async performSoftInquiry(pan: string, forceLowScore = false): Promise<BureauInquiryResult> {
    await delay(1100);
    const normalizedPan = pan.trim().toUpperCase();
    // Specific test PANs or explicit demo toggle trigger <750 waitlist path
    const isWaitlistPan = forceLowScore || normalizedPan === 'WAITL0712X' || normalizedPan.endsWith('0X');

    if (isWaitlistPan) {
      return {
        approved: false,
        score: 712,
        bureau: 'CIBIL',
        pan: normalizedPan,
        reason: 'Your simulated CIBIL score of 712 is below the 750+ RUPYO member threshold.',
      };
    }

    return {
      approved: true,
      score: 785,
      bureau: 'CIBIL',
      pan: normalizedPan,
      reason: 'Soft inquiry cleared with an Excellent credit profile (785/900).',
    };
  },

  async refreshBureauReport(bureau: BureauName, current: BureauReport): Promise<BureauReport> {
    await delay(700);
    return {
      ...current,
      bureau,
      lastUpdated: 'Just now (Simulated)',
    };
  },
};
