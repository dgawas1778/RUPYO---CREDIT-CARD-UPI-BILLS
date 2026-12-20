import crypto from 'node:crypto';

export type SimulatedOutcome = 'Success' | 'Pending' | 'Failed';

export interface PaymentSimulationConfig {
  successProbability: number;
  pendingProbability: number;
  failedProbability: number;
  /** Seconds a simulated Pending transaction remains Pending before auto-settle check resolves it */
  pendingAutoSettleDelaySeconds: number;
  /** Probability that a Pending transaction resolves to Success during auto-settle check */
  pendingSettleSuccessProbability: number;
}

function parseProb(envVal: string | undefined, fallback: number): number {
  if (!envVal) return fallback;
  const num = Number(envVal);
  if (!Number.isFinite(num) || num < 0 || num > 1) return fallback;
  return num;
}

/**
 * Centralized payment simulation configuration for the RUPYO educational MVP.
 * Adjust weights here or via environment variables without touching UI components.
 */
export function getPaymentSimulationConfig(): PaymentSimulationConfig {
  const successProbability = parseProb(process.env.PAYMENT_SIM_SUCCESS_PROB, 0.85);
  const pendingProbability = parseProb(process.env.PAYMENT_SIM_PENDING_PROB, 0.10);
  const failedProbability = parseProb(process.env.PAYMENT_SIM_FAILED_PROB, 0.05);
  const total = successProbability + pendingProbability + failedProbability;

  const delayRaw = Number(process.env.PAYMENT_SIM_PENDING_SETTLE_SEC);
  const pendingAutoSettleDelaySeconds =
    Number.isFinite(delayRaw) && delayRaw >= 2 && delayRaw <= 120 ? delayRaw : 8;

  if (total <= 0) {
    return {
      successProbability: 0.85,
      pendingProbability: 0.1,
      failedProbability: 0.05,
      pendingAutoSettleDelaySeconds,
      pendingSettleSuccessProbability: 0.85,
    };
  }

  return {
    successProbability: successProbability / total,
    pendingProbability: pendingProbability / total,
    failedProbability: failedProbability / total,
    pendingAutoSettleDelaySeconds,
    pendingSettleSuccessProbability: 0.85,
  };
}

const SUCCESS_REASONS: readonly string[] = [
  'Payment successfully processed.',
  'Transaction completed.',
  'Payment confirmation received.',
];

const PENDING_REASONS: readonly string[] = [
  'Bank server response delayed.',
  'Transaction awaiting confirmation.',
  'Payment verification in progress.',
  'Temporary network interruption.',
];

const FAILED_REASONS: readonly string[] = [
  'Bank server unavailable.',
  'Transaction declined by issuing bank.',
  'Payment processing timeout.',
  'Transaction rejected due to a processing error.',
];

const PENDING_SETTLED_SUCCESS_REASONS: readonly string[] = [
  'Payment confirmation received after bank reconciliation.',
  'Delayed settlement completed without duplicate debit.',
];

const PENDING_SETTLED_FAILED_REASONS: readonly string[] = [
  'Payment processing timeout. Reserved hold released back to your account.',
  'Bank server could not confirm settlement. Hold released safely.',
];

function pickRandom<T>(list: readonly T[]): T {
  const idx = crypto.randomInt(0, list.length);
  return list[idx];
}

export interface GeneratedPaymentOutcome {
  outcome: SimulatedOutcome;
  reason: string;
  settleAfter: number | null;
}

/**
 * Generates one authoritative simulated payment outcome + contextual reason.
 * Called strictly on the backend once per transaction and persisted to storage.
 */
export function generateSimulatedPaymentOutcome(now = Date.now()): GeneratedPaymentOutcome {
  const config = getPaymentSimulationConfig();
  const roll = crypto.randomInt(0, 10000) / 10000;

  if (roll < config.successProbability) {
    return {
      outcome: 'Success',
      reason: pickRandom(SUCCESS_REASONS),
      settleAfter: null,
    };
  }

  if (roll < config.successProbability + config.pendingProbability) {
    return {
      outcome: 'Pending',
      reason: pickRandom(PENDING_REASONS),
      settleAfter: now + config.pendingAutoSettleDelaySeconds * 1000,
    };
  }

  return {
    outcome: 'Failed',
    reason: pickRandom(FAILED_REASONS),
    settleAfter: null,
  };
}

/**
 * Resolves a Pending simulated transaction once its settle_after window has elapsed.
 */
export function resolvePendingSimulationOutcome(): { outcome: 'Success' | 'Failed'; reason: string } {
  const config = getPaymentSimulationConfig();
  const roll = crypto.randomInt(0, 10000) / 10000;
  if (roll < config.pendingSettleSuccessProbability) {
    return {
      outcome: 'Success',
      reason: pickRandom(PENDING_SETTLED_SUCCESS_REASONS),
    };
  }
  return {
    outcome: 'Failed',
    reason: pickRandom(PENDING_SETTLED_FAILED_REASONS),
  };
}
