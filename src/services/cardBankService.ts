import type { AppState, BankBalanceResponse, CardRemovalCheck } from '../types';
import { apiFetch } from './apiClient';

export const cardBankService = {
  async addCard(params: {
    issuer: string;
    cardholderName: string;
    cardNumber: string;
    expiryMonth: number;
    expiryYear: number;
    network: string;
  }): Promise<{ ok: boolean; cardId: string; message: string; state: AppState }> {
    return apiFetch('/api/cards', {
      method: 'POST',
      body: params,
    });
  },

  async checkCardRemoval(cardId: string): Promise<CardRemovalCheck> {
    return apiFetch<CardRemovalCheck>(`/api/cards/${encodeURIComponent(cardId)}/removal-check`);
  },

  async removeCard(
    cardId: string,
    params: { otpSessionId: string; otp: string }
  ): Promise<{ ok: boolean; message: string; state: AppState }> {
    return apiFetch(`/api/cards/${encodeURIComponent(cardId)}`, {
      method: 'DELETE',
      body: params,
    });
  },

  async checkBankBalance(bankId: string, mpin: string): Promise<BankBalanceResponse> {
    return apiFetch<BankBalanceResponse>(`/api/banks/${encodeURIComponent(bankId)}/balance`, {
      method: 'POST',
      body: { mpin },
    });
  },

  async linkBankAccount(params: {
    bankName: string;
    lastFour: string;
    vpa: string;
    nickname?: string;
  }): Promise<{
    ok: boolean;
    verificationStatus: 'verified' | 'simulated';
    verificationMode?: 'live' | 'demo';
    verificationRef?: string;
    message: string;
    state: AppState;
  }> {
    return apiFetch('/api/banks/link', {
      method: 'POST',
      body: params,
    });
  },

  async removeBankAccount(bankId: string): Promise<{ ok: boolean; message: string; state: AppState }> {
    return apiFetch(`/api/banks/${encodeURIComponent(bankId)}`, {
      method: 'DELETE',
    });
  },
};
