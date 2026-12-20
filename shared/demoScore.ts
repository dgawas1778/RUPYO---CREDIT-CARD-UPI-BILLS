/**
 * Pure, zero-dependency deterministic helpers for RUPYO simulated educational demo scores.
 *
 * Security & privacy guarantee:
 * - Never derives scores from PAN numbers or any sensitive KYC credential.
 * - Uses only a non-sensitive internal unique user ID (`usr-...`) so the score stays
 *   stable across renders, refreshes, logins, devices, and all four bureau views.
 * - Always produces simulated educational demonstration values in [750, 900].
 */

export const DEFAULT_DEMO_USER_ID = 'usr-aarav';
export const DEFAULT_DEMO_INITIAL_COINS = 750;
export const DEMO_WAITLIST_SCORE = 712;

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Generates a deterministic internal member ID for non-sensitive demo score preview/persistence.
 * Preserves the pre-seeded member ID (`usr-aarav`) for the default demo mobile number.
 */
export function deriveInternalMemberId(mobile: string): string {
  const digits = mobile.replace(/\D/g, '').slice(-10);
  if (!digits || digits === '9820451930') {
    return DEFAULT_DEMO_USER_ID;
  }
  const hex = fnv1a32(`rupyo-member:${digits}`).toString(16).padStart(8, '0');
  return `usr-${hex}`;
}

/**
 * Returns a stable simulated educational demonstration credit score within [750, 900]
 * derived strictly from the internal non-sensitive user ID.
 */
export function deriveDemoEligibleScore(userId: string): number {
  const key = (userId || DEFAULT_DEMO_USER_ID).trim() || DEFAULT_DEMO_USER_ID;
  return 750 + (fnv1a32(key) % 151);
}

export const DEFAULT_DEMO_ELIGIBLE_SCORE = deriveDemoEligibleScore(DEFAULT_DEMO_USER_ID);
