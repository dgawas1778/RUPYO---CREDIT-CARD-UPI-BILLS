import { AppState, BillCategory, TransactionStatus } from '../types';
import { apiFetch } from './apiClient';

export interface FetchedBill {
  billId: string | null;
  billerName: string;
  customerName: string;
  consumerNumber: string;
  dueAmount: number;
  dueDate: string;
  dueLabel: string;
  dueLabelHi: string;
  billPeriod: string;
  status: string;
}

export interface PaymentExecutionResult {
  transactionId: string;
  status: TransactionStatus;
  amount: number;
  referenceId: string;
  timestamp: string;
  cashbackEarned: number;
  coinsEarned: number;
  statusReason?: string;
  settleAfter?: number | null;
  message: string;
  state: AppState;
}

export interface PaymentStatusCheckResult {
  ok: boolean;
  status: TransactionStatus;
  reason: string;
  retryAfterSeconds?: number;
  cashbackEarned?: number;
  coinsEarned?: number;
  state: AppState;
}

export interface ResolveRecipientResponse {
  inputType: 'upi' | 'mobile';
  resolved: boolean;
  mode: 'live' | 'demo';
  source?: 'provider' | 'partner_merchant' | 'recent_payee';
  recipientName?: string;
  recipientVpa?: string;
  maskedHandle?: string;
  merchantId?: string | null;
  bankLabel?: string | null;
  isPartner?: boolean;
  message: string;
}

export const paymentService = {
  async resolveRecipient(query: string): Promise<ResolveRecipientResponse> {
    return apiFetch<ResolveRecipientResponse>('/api/payments/resolve-recipient', {
      method: 'POST',
      body: { query },
    });
  },

  async removeRecentPayee(payeeId: string): Promise<{ ok: boolean; state: AppState }> {
    return apiFetch<{ ok: boolean; state: AppState }>(`/api/payees/recent/${encodeURIComponent(payeeId)}`, {
      method: 'DELETE',
    });
  },

  async fetchBill(category: BillCategory, billerName: string, consumerNumber: string): Promise<FetchedBill> {
    return apiFetch<FetchedBill>('/api/bills/fetch', {
      method: 'POST',
      body: { category, billerName, consumerNumber },
    });
  },

  async executeUpiPayment(params: {
    recipientName: string;
    recipientVpa: string;
    merchantId?: string;
    sourceBankId: string;
    amount: string | number;
    note?: string;
    idempotencyKey: string;
    authGrantId: string;
    authMethod?: 'mpin' | 'biometric' | 'debit_otp' | 'netbanking';
  }): Promise<PaymentExecutionResult> {
    try {
      return await apiFetch<PaymentExecutionResult>('/api/payments/upi', {
        method: 'POST',
        headers: { 'Idempotency-Key': params.idempotencyKey },
        body: params,
      });
    } catch (err) {
      const e = err as Error & { payload?: PaymentExecutionResult };
      if (e.payload && e.payload.status) {
        return e.payload;
      }
      throw err;
    }
  },

  async executeBillPayment(params: {
    category: BillCategory;
    billerName: string;
    consumerNumber: string;
    cardId?: string;
    billId?: string | null;
    sourceBankId: string;
    paymentMethod: string;
    amount: string | number;
    idempotencyKey: string;
    authGrantId: string;
    authMethod?: 'mpin' | 'biometric' | 'debit_otp' | 'netbanking';
  }): Promise<PaymentExecutionResult> {
    try {
      return await apiFetch<PaymentExecutionResult>('/api/payments/bill', {
        method: 'POST',
        headers: { 'Idempotency-Key': params.idempotencyKey },
        body: params,
      });
    } catch (err) {
      const e = err as Error & { payload?: PaymentExecutionResult };
      if (e.payload && e.payload.status) {
        return e.payload;
      }
      throw err;
    }
  },

  async checkPaymentStatus(txnId: string): Promise<PaymentStatusCheckResult> {
    return apiFetch<PaymentStatusCheckResult>(`/api/payments/${txnId}/check-status`, {
      method: 'POST',
      body: {},
    });
  },

  async reconcilePending(txnId: string, outcome: 'Success' | 'Failed'): Promise<{ ok: boolean; status: string; state: AppState }> {
    return apiFetch<{ ok: boolean; status: string; state: AppState }>(`/api/payments/${txnId}/reconcile`, {
      method: 'POST',
      body: { outcome },
    });
  },
};
