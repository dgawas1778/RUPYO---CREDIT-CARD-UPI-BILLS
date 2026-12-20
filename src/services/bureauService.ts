import {
  DEMO_WAITLIST_SCORE,
  deriveDemoEligibleScore,
  deriveInternalMemberId,
} from '../../shared/demoScore';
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

  async performSoftInquiry(pan: string, forceLowScore = false, mobile = ''): Promise<BureauInquiryResult> {
    await delay(1100);
    const normalizedPan = pan.trim().toUpperCase();
    // Specific test PAN or explicit demo toggle triggers <750 Credit Builder educational path
    const isWaitlistPan = forceLowScore || normalizedPan === 'WAITL0712X' || normalizedPan.endsWith('0X');

    if (isWaitlistPan) {
      return {
        approved: false,
        score: DEMO_WAITLIST_SCORE,
        bureau: 'CIBIL',
        pan: normalizedPan,
        reason: `Simulated educational demo score of ${DEMO_WAITLIST_SCORE} is below the 750+ threshold (not bureau-verified).`,
      };
    }

    const demoUserId = deriveInternalMemberId(mobile);
    const demoScore = deriveDemoEligibleScore(demoUserId);

    return {
      approved: true,
      score: demoScore,
      bureau: 'CIBIL',
      pan: normalizedPan,
      reason: `Simulated educational demo profile (${demoScore}/900) cleared the 750+ threshold (not bureau-verified).`,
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
