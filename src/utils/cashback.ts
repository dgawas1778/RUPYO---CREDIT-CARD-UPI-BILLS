import { BillCategory, CashbackMerchantCampaign } from '../types';

export interface CashbackEvaluation {
  eligible: boolean;
  amount: number;
  ruleLabel: string;
  ruleLabelHi?: string;
}

/**
 * Exact client-side preview synchronized with backend campaign catalog.
 * STRICT EXACT MATCHING: uses exact merchant ID or exact verified VPA equality (never substring includes).
 */
export function evaluateBillCashback(
  category: BillCategory,
  amount: number,
  campaigns?: CashbackMerchantCampaign[],
  remainingGlobalCap = 750
): CashbackEvaluation {
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      eligible: false,
      amount: 0,
      ruleLabel: 'Enter a valid amount to check eligibility',
      ruleLabelHi: 'पात्रता जांचने के लिए वैध राशि दर्ज करें',
    };
  }

  if (campaigns && campaigns.length > 0) {
    const match = campaigns.find((c) => c.exactCategory === category);
    if (!match) {
      return {
        eligible: false,
        amount: 0,
        ruleLabel: `Standard BBPS · ${category} earns 1:1 Coins (No instant cashback)`,
        ruleLabelHi: `मानक BBPS · ${category} पर 1:1 कॉइन मिलते हैं (तुरंत कैशबैक नहीं)`,
      };
    }
    if (remainingGlobalCap <= 0) {
      return {
        eligible: false,
        amount: 0,
        ruleLabel: 'Monthly cashback cap reached for this cycle.',
        ruleLabelHi: 'इस महीने की कैशबैक सीमा पूरी हो चुकी है।',
      };
    }
    if (amount >= match.minSpend) {
      const pct = category === 'Credit Card' ? 0.01 : 0.02;
      const amt = Math.min(remainingGlobalCap, match.maxCashback, Math.round(amount * pct));
      return {
        eligible: amt > 0,
        amount: amt,
        ruleLabel: `Cashback Eligible · ${match.campaignTitle}`,
        ruleLabelHi: `कैशबैक पात्र · ${match.campaignTitle}`,
      };
    }
    return {
      eligible: false,
      amount: 0,
      ruleLabel: `No Cashback · Spend ₹${match.minSpend.toLocaleString('en-IN')}+ on ${category} for cashback`,
      ruleLabelHi: `कैशबैक नहीं · ${category} पर ₹${match.minSpend.toLocaleString('en-IN')}+ भुगतान पर कैशबैक`,
    };
  }

  if (category === 'Credit Card') {
    if (amount >= 5000) {
      const cb = Math.min(remainingGlobalCap, 250, Math.round(amount * 0.01));
      return {
        eligible: cb > 0,
        amount: cb,
        ruleLabel: 'Cashback Eligible · 1% up to ₹250 on Card Bills ≥ ₹5,000',
        ruleLabelHi: 'कैशबैक पात्र · ₹5,000+ कार्ड बिल पर 1% (अधिकतम ₹250)',
      };
    }
    return {
      eligible: false,
      amount: 0,
      ruleLabel: 'No Cashback · Card bills ≥ ₹5,000 unlock 1% cashback (1:1 Coins still earned)',
      ruleLabelHi: 'कैशबैक नहीं · ₹5,000+ कार्ड बिल पर 1% कैशबैक अनलॉक होता है',
    };
  }

  if (category === 'Electricity' || category === 'Loans') {
    const min = category === 'Loans' ? 2000 : 1000;
    const maxCb = category === 'Loans' ? 175 : 150;
    if (amount >= min) {
      const cb = Math.min(remainingGlobalCap, maxCb, Math.round(amount * 0.02));
      return {
        eligible: cb > 0,
        amount: cb,
        ruleLabel: `Cashback Eligible · 2% up to ₹${maxCb} on ${category} ≥ ₹${min.toLocaleString('en-IN')}`,
        ruleLabelHi: `कैशबैक पात्र · ₹${min.toLocaleString('en-IN')}+ पर 2% कैशबैक (अधिकतम ₹${maxCb})`,
      };
    }
    return {
      eligible: false,
      amount: 0,
      ruleLabel: `No Cashback · ${category} bills ≥ ₹${min.toLocaleString('en-IN')} unlock cashback`,
      ruleLabelHi: `कैशबैक नहीं · ₹${min.toLocaleString('en-IN')}+ भुगतान पर कैशबैक मिलेगा`,
    };
  }

  return {
    eligible: false,
    amount: 0,
    ruleLabel: `Standard BBPS · ${category} earns 1:1 Coins (No instant cashback)`,
    ruleLabelHi: `मानक BBPS · ${category} पर 1:1 कॉइन मिलते हैं`,
  };
}

export function evaluateUpiCashback(
  _recipientName: string,
  recipientVpa: string,
  amount: number,
  campaigns?: CashbackMerchantCampaign[],
  remainingGlobalCap = 750
): CashbackEvaluation {
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      eligible: false,
      amount: 0,
      ruleLabel: 'Enter amount to check partner cashback',
      ruleLabelHi: 'कैशबैक जांचने के लिए राशि दर्ज करें',
    };
  }

  const normalizedVpa = recipientVpa.trim().toLowerCase();
  const list = campaigns && campaigns.length > 0 ? campaigns : [];
  // STRICT EXACT VPA EQUALITY ONLY — "kuber.stores@okaxis" will NEVER match "uber@axisbank"!
  const exactCampaign = list.find((c) => c.exactVpa && c.exactVpa.toLowerCase() === normalizedVpa);

  if (!exactCampaign) {
    return {
      eligible: false,
      amount: 0,
      ruleLabel: 'Standard UPI Transfer · Exact verified partner merchant VPA required for cashback',
      ruleLabelHi: 'मानक UPI ट्रांसफर · कैशबैक केवल सत्यापित पार्टनर मर्चेंट VPA पर लागू है',
    };
  }

  if (remainingGlobalCap <= 0) {
    return {
      eligible: false,
      amount: 0,
      ruleLabel: 'Monthly cashback cap reached for this month.',
      ruleLabelHi: 'इस महीने की कैशबैक सीमा पूरी हो चुकी है।',
    };
  }

  if (amount >= exactCampaign.minSpend) {
    const reward = Math.min(remainingGlobalCap, exactCampaign.maxCashback);
    return {
      eligible: reward > 0,
      amount: reward,
      ruleLabel: `Cashback Eligible · ${exactCampaign.campaignTitle}`,
      ruleLabelHi: `कैशबैक पात्र · ${exactCampaign.campaignTitle}`,
    };
  }

  return {
    eligible: false,
    amount: 0,
    ruleLabel: `No Cashback · Spend ₹${exactCampaign.minSpend}+ at ${exactCampaign.merchantName} for ₹${exactCampaign.maxCashback} cashback`,
    ruleLabelHi: `कैशबैक नहीं · ₹${exactCampaign.maxCashback} कैशबैक के लिए ${exactCampaign.merchantName} पर ₹${exactCampaign.minSpend}+ खर्च करें`,
  };
}
