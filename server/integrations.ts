import crypto from 'node:crypto';
import { deriveDemoEligibleScore } from '../shared/demoScore.ts';

export type IntegrationMode = 'live' | 'demo';

export interface BankVerificationProviderStatus {
  mode: IntegrationMode;
  configured: boolean;
}

export interface CreditBureauProviderStatus {
  mode: IntegrationMode;
  configured: boolean;
}

export interface BankVerificationRequest {
  userId: string;
  bankName: string;
  lastFour: string;
  vpa: string;
}

export interface BankVerificationResult {
  mode: IntegrationMode;
  verificationStatus: 'verified' | 'simulated';
  verificationRef: string;
  message: string;
}

export interface CreditScoreResult {
  score: number;
  source: IntegrationMode;
  refreshedAt: string;
  message: string;
}

/**
 * Checks whether an optional server-side bank verification API key is configured.
 * Never exposed to client code; returns false safely when omitted.
 */
export function getBankVerificationProvider(): BankVerificationProviderStatus {
  const apiKey = (process.env.BANK_VERIFICATION_API_KEY || '').trim();
  const configured = apiKey.length > 0;
  return {
    mode: configured ? 'live' : 'demo',
    configured,
  };
}

/**
 * Checks whether an optional server-side credit bureau API key is configured.
 * Never exposed to client code; returns false safely when omitted.
 */
export function getCreditBureauProvider(): CreditBureauProviderStatus {
  const apiKey = (process.env.CREDIT_BUREAU_API_KEY || '').trim();
  const configured = apiKey.length > 0;
  return {
    mode: configured ? 'live' : 'demo',
    configured,
  };
}

/**
 * Controlled bank-account verification adapter.
 *
 * - When `BANK_VERIFICATION_API_KEY` is configured (and optional `BANK_VERIFICATION_BASE_URL`
 *   is reachable), executes the live verification request server-side without exposing secrets.
 * - Otherwise, executes a controlled demonstration verification path that explicitly marks
 *   the account as `simulated` (never falsely claiming actual bank ownership verification).
 */
export async function verifyBankAccountOwnership(
  input: BankVerificationRequest
): Promise<BankVerificationResult> {
  const provider = getBankVerificationProvider();
  const baseUrl = (process.env.BANK_VERIFICATION_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.BANK_VERIFICATION_API_KEY || '').trim();

  if (provider.configured && baseUrl.startsWith('https://')) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(`${baseUrl}/verify-account`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            bankName: input.bankName,
            accountSuffix: input.lastFour,
            vpa: input.vpa,
          }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as { verified?: boolean; referenceId?: string };
          if (data.verified) {
            return {
              mode: 'live',
              verificationStatus: 'verified',
              verificationRef: String(data.referenceId || `VER-${crypto.randomUUID().slice(0, 8).toUpperCase()}`),
              message: 'Bank account linked and verified.',
            };
          }
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      // Fall back gracefully to controlled demo verification without exposing API/config errors.
    }
  }

  const demoHash = crypto
    .createHash('sha256')
    .update(`sim-bank:${input.userId}:${input.bankName.toLowerCase()}:${input.lastFour}:${input.vpa.toLowerCase()}`)
    .digest('hex')
    .slice(0, 8)
    .toUpperCase();

  return {
    mode: 'demo',
    verificationStatus: 'simulated',
    verificationRef: `SIM-${demoHash}`,
    message: 'Added with simulated verification (unverified demo entry).',
  };
}

/**
 * Returns a consistent balance disclosure label distinguishing simulated demo entries
 * from live verified banking connections.
 */
export function getBankBalanceDisclosure(verificationStatus: 'verified' | 'simulated'): string {
  const provider = getBankVerificationProvider();
  if (provider.configured && verificationStatus === 'verified') {
    return 'Verified account balance.';
  }
  return 'Simulated demo balance — not fetched from a live bank.';
}

/**
 * Resolves a consistent credit score for a user across Home, Credit Score Hub,
 * Credit Builder, Loan Eligibility, and all four bureau views.
 *
 * - Preserves an existing valid persisted score (300–900) so scores never drift.
 * - Falls back to a personalised deterministic demo score strictly within [750, 900]
 *   derived solely from the user's non-sensitive internal ID.
 */
export function resolveUserCreditScore(userId: string, storedScore?: number | null): number {
  if (typeof storedScore === 'number' && Number.isFinite(storedScore) && storedScore >= 300 && storedScore <= 900) {
    return Math.round(storedScore);
  }
  return deriveDemoEligibleScore(userId);
}

/**
 * Optional credit bureau refresh adapter.
 *
 * - When `CREDIT_BUREAU_API_KEY` and an HTTPS `CREDIT_BUREAU_BASE_URL` are configured,
 *   attempts a live soft-pull server-side using the stored secret.
 * - Otherwise, returns the user's consistent deterministic illustrative score (750–900)
 *   gracefully with zero API configuration errors.
 */
export async function fetchUserCreditScore(params: {
  userId: string;
  storedScore?: number | null;
}): Promise<CreditScoreResult> {
  const provider = getCreditBureauProvider();
  const baseUrl = (process.env.CREDIT_BUREAU_BASE_URL || '').trim().replace(/\/+$/, '');
  const apiKey = (process.env.CREDIT_BUREAU_API_KEY || '').trim();
  const refreshedAt = new Date().toISOString().slice(0, 10);

  if (provider.configured && baseUrl.startsWith('https://')) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(`${baseUrl}/soft-score`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ memberId: params.userId }),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as { score?: number };
          if (typeof data.score === 'number' && data.score >= 300 && data.score <= 900) {
            return {
              score: Math.round(data.score),
              source: 'live',
              refreshedAt,
              message: 'Credit score refreshed.',
            };
          }
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      // Fall back gracefully without surfacing integration/config errors to users.
    }
  }

  return {
    score: resolveUserCreditScore(params.userId, params.storedScore),
    source: 'demo',
    refreshedAt,
    message: 'Illustrative demo score refreshed.',
  };
}

export interface UpiLookupProviderStatus {
  mode: IntegrationMode;
  configured: boolean;
}

export interface ResolvedUpiRecipient {
  inputType: 'upi' | 'mobile';
  resolved: boolean;
  mode: IntegrationMode;
  source?: 'provider' | 'partner_merchant' | 'recent_payee';
  recipientName?: string;
  recipientVpa?: string;
  maskedHandle?: string;
  merchantId?: string | null;
  bankLabel?: string | null;
  isPartner?: boolean;
  message: string;
}

/**
 * Checks whether an optional server-side authorised UPI lookup API is configured.
 * Never exposed to client code.
 */
export function getUpiLookupProvider(): UpiLookupProviderStatus {
  const apiKey = (process.env.UPI_RESOLUTION_API_KEY || '').trim();
  const baseUrl = (process.env.UPI_RESOLUTION_BASE_URL || '').trim();
  const configured = apiKey.length > 0 && baseUrl.startsWith('https://');
  return {
    mode: configured ? 'live' : 'demo',
    configured,
  };
}

/**
 * Masks mobile-based or longer UPI handles safely for UI display without leaking full phone numbers.
 */
export function maskUpiHandle(vpa: string): string {
  const clean = vpa.trim().toLowerCase();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return clean;
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  if (/^\d{10}$/.test(local)) {
    return `••••••${local.slice(-4)}@${domain}`;
  }
  if (local.length <= 4) return clean;
  return `${local.slice(0, 2)}••${local.slice(-2)}@${domain}`;
}

export function deriveBankLabelFromVpa(vpa: string): string | null {
  const domain = (vpa.split('@')[1] || '').toLowerCase();
  if (!domain) return null;
  if (domain.includes('hdfc')) return 'HDFC Bank';
  if (domain.includes('icici')) return 'ICICI Bank';
  if (domain.includes('axis')) return 'Axis Bank';
  if (domain.includes('sbi')) return 'SBI';
  if (domain.includes('kotak')) return 'Kotak Bank';
  if (domain.includes('rupyo')) return 'RUPYO Handle';
  return domain.replace(/^ok/, '').toUpperCase();
}

/**
 * Privacy-safe UPI ID / mobile number recipient resolution.
 *
 * Security guarantees:
 * - Never queries the global `users` table (prevents account enumeration & PII leaks).
 * - Never fabricates recipient names or treats syntactic validity as proof an account exists.
 * - Uses an authorised server-side UPI lookup provider when configured; otherwise checks ONLY
 *   the public verified partner merchant catalog and the authenticated user's own saved payees.
 */
export async function resolveUpiRecipient(params: {
  userId: string;
  query: string;
  findPartnerMerchant: (vpa: string) => { id: string; merchant_name: string; exact_vpa: string } | undefined;
  findUserRecentPayeeByVpa: (vpa: string) =>
    | { recipient_name: string; recipient_vpa: string; merchant_id: string | null; bank_label: string | null; is_partner: number }
    | undefined;
  findUserRecentPayeeByMobileSuffix: (lastFour: string) =>
    | { recipient_name: string; recipient_vpa: string; merchant_id: string | null; bank_label: string | null; is_partner: number }
    | undefined;
}): Promise<ResolvedUpiRecipient> {
  const raw = params.query.trim();
  const compactDigits = raw.replace(/[\s\-()]/g, '').replace(/^\+91/, '');
  const isMobile = /^[6-9]\d{9}$/.test(compactDigits);
  const lower = raw.toLowerCase();
  const isUpi = /^[a-z0-9._-]{2,40}@[a-z0-9.-]{2,20}$/.test(lower);

  if (!isMobile && !isUpi) {
    return {
      inputType: raw.includes('@') ? 'upi' : 'mobile',
      resolved: false,
      mode: getUpiLookupProvider().mode,
      message: 'Enter a valid UPI ID (e.g. name@bank) or 10-digit mobile number.',
    };
  }

  const provider = getUpiLookupProvider();
  if (provider.configured) {
    const apiKey = (process.env.UPI_RESOLUTION_API_KEY || '').trim();
    const baseUrl = (process.env.UPI_RESOLUTION_BASE_URL || '').trim().replace(/\/+$/, '');
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 6000);
      try {
        const res = await fetch(`${baseUrl}/resolve`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(
            isMobile ? { type: 'mobile', value: compactDigits } : { type: 'vpa', value: lower }
          ),
          signal: controller.signal,
        });
        if (res.ok) {
          const data = (await res.json()) as {
            verified?: boolean;
            recipientName?: string;
            vpa?: string;
            bankLabel?: string;
          };
          if (data.verified && data.recipientName && data.vpa) {
            const partner = params.findPartnerMerchant(data.vpa.toLowerCase());
            return {
              inputType: isMobile ? 'mobile' : 'upi',
              resolved: true,
              mode: 'live',
              source: 'provider',
              recipientName: data.recipientName.trim(),
              recipientVpa: data.vpa.toLowerCase(),
              maskedHandle: isMobile ? `••••••${compactDigits.slice(-4)}` : maskUpiHandle(data.vpa),
              merchantId: partner?.id || null,
              bankLabel: data.bankLabel || deriveBankLabelFromVpa(data.vpa),
              isPartner: Boolean(partner),
              message: 'Recipient verified by payment provider.',
            };
          }
        }
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      // Fall through cleanly to local verified merchant / own payee check.
    }
  }

  if (isUpi) {
    const partner = params.findPartnerMerchant(lower);
    if (partner) {
      return {
        inputType: 'upi',
        resolved: true,
        mode: 'demo',
        source: 'partner_merchant',
        recipientName: partner.merchant_name,
        recipientVpa: partner.exact_vpa.toLowerCase(),
        maskedHandle: partner.exact_vpa.toLowerCase(),
        merchantId: partner.id,
        bankLabel: deriveBankLabelFromVpa(partner.exact_vpa),
        isPartner: true,
        message: 'Verified partner merchant.',
      };
    }

    const saved = params.findUserRecentPayeeByVpa(lower);
    if (saved) {
      return {
        inputType: 'upi',
        resolved: true,
        mode: 'demo',
        source: 'recent_payee',
        recipientName: saved.recipient_name,
        recipientVpa: saved.recipient_vpa,
        maskedHandle: maskUpiHandle(saved.recipient_vpa),
        merchantId: saved.merchant_id,
        bankLabel: saved.bank_label || deriveBankLabelFromVpa(saved.recipient_vpa),
        isPartner: Boolean(saved.is_partner),
        message: 'Matched from your recent payees.',
      };
    }

    return {
      inputType: 'upi',
      resolved: false,
      mode: 'demo',
      message:
        'Could not verify this UPI ID right now. Select a Partner Merchant, a Recent Payee, or scan a UPI QR code.',
    };
  }

  // Mobile number search: only return a match from this authenticated user's own saved payees
  // unless an authorised UPI lookup provider confirms the mobile mapping.
  const suffix = compactDigits.slice(-4);
  const savedByPhone = params.findUserRecentPayeeByMobileSuffix(suffix);
  if (savedByPhone) {
    return {
      inputType: 'mobile',
      resolved: true,
      mode: 'demo',
      source: 'recent_payee',
      recipientName: savedByPhone.recipient_name,
      recipientVpa: savedByPhone.recipient_vpa,
      maskedHandle: `••••••${suffix}`,
      merchantId: savedByPhone.merchant_id,
      bankLabel: savedByPhone.bank_label || deriveBankLabelFromVpa(savedByPhone.recipient_vpa),
      isPartner: Boolean(savedByPhone.is_partner),
      message: 'Matched from your recent payees.',
    };
  }

  return {
    inputType: 'mobile',
    resolved: false,
    mode: 'demo',
    message:
      'No verified UPI recipient found for this mobile number. Mobile lookup requires an authorised UPI provider.',
  };
}
