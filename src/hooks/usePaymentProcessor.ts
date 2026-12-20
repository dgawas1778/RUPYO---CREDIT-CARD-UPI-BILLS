import { useCallback, useRef, useState } from 'react';
import { PaymentResultData } from '../components/common/PaymentResultView';
import { PaymentExecutionResult } from '../services/paymentService';
import { AppState } from '../types';

export interface RunPaymentParams {
  title: string;
  subtitle: string;
  amount: number;
  paymentMethod: 'UPI' | 'NetBanking' | 'Debit Card' | 'Autopay';
  paymentSource: string;
  fallbackErrorMessage?: string;
  execute: () => Promise<PaymentExecutionResult>;
  onStateUpdate?: (state: AppState) => void;
}

const INITIATED_DWELL_MS = 550;
const PROCESSING_MIN_DWELL_MS = 1150;

const sleep = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

/**
 * Shared payment execution & animation lifecycle hook reused across UPI, NetBanking,
 * Debit Card, and Autopay payment executions so all rails show a consistent
 * Initiated -> Processing -> Success / Pending / Failed transition and prevent duplicate submits.
 */
export function usePaymentProcessor() {
  const submittingRef = useRef(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [paymentResult, setPaymentResult] = useState<PaymentResultData | null>(null);

  const runPayment = useCallback(async (params: RunPaymentParams): Promise<boolean> => {
    if (submittingRef.current) return false;
    submittingRef.current = true;
    setIsProcessing(true);

    // Stage 1: Payment Request Initiated (renders immediately after confirmation/auth)
    setPaymentResult({
      phase: 'INITIATED',
      status: 'Pending',
      title: params.title,
      subtitle: params.subtitle,
      amount: params.amount,
      paymentMethod: params.paymentMethod,
      referenceId: 'Initiating...',
      timestamp: 'Now',
      paymentSource: params.paymentSource,
      cashbackEarned: 0,
      message: 'Payment request initiated securely.',
    });

    const paymentPromise = params
      .execute()
      .then((data) => ({ ok: true as const, data }))
      .catch((error: unknown) => ({ ok: false as const, error }));

    await sleep(INITIATED_DWELL_MS);

    // Stage 2: Processing (guaranteed minimum dwell so fast responses never cut off animation)
    setPaymentResult((prev) =>
      prev
        ? {
            ...prev,
            phase: 'PROCESSING',
            referenceId: 'Processing...',
            message: 'Processing your payment...',
          }
        : prev
    );

    const [outcome] = await Promise.all([paymentPromise, sleep(PROCESSING_MIN_DWELL_MS)]);

    try {
      if (!outcome.ok) {
        const msg =
          outcome.error instanceof Error
            ? outcome.error.message
            : params.fallbackErrorMessage || 'Unable to reach payment gateway. Please try again.';
        setPaymentResult({
          phase: 'DONE',
          status: 'Failed',
          title: params.title,
          subtitle: params.subtitle,
          amount: params.amount,
          paymentMethod: params.paymentMethod,
          referenceId: `ERR-${Date.now().toString().slice(-8)}`,
          timestamp: 'Just now',
          paymentSource: params.paymentSource,
          cashbackEarned: 0,
          statusReason: msg,
          message: msg,
        });
        return false;
      }

      const res = outcome.data;
      if (res.state && params.onStateUpdate) {
        params.onStateUpdate(res.state);
      }

      // Stage 3: Final Result (Success, Pending, or Failed)
      setPaymentResult({
        transactionId: res.transactionId,
        phase: 'DONE',
        status: res.status,
        title: params.title,
        subtitle: params.subtitle,
        amount: res.amount || params.amount,
        paymentMethod: params.paymentMethod,
        referenceId: res.referenceId,
        timestamp: res.timestamp,
        paymentSource: params.paymentSource,
        cashbackEarned: res.cashbackEarned || 0,
        coinsEarned: res.coinsEarned || 0,
        statusReason: res.statusReason || res.message,
        settleAfter: res.settleAfter ?? null,
        message: res.message,
      });
      return true;
    } finally {
      submittingRef.current = false;
      setIsProcessing(false);
    }
  }, []);

  const clearPaymentResult = useCallback(() => {
    if (submittingRef.current) return;
    setPaymentResult(null);
  }, []);

  return {
    paymentResult,
    setPaymentResult,
    clearPaymentResult,
    isProcessing,
    submittingRef,
    runPayment,
  };
}
