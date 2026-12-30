import { LanguageMode, RyoAiMessage } from '../types';
import { apiFetch } from './apiClient';

export interface EmailReportResponse {
  sent: boolean;
  providerConfigured?: boolean;
  needsEmailVerification?: boolean;
  maskedEmail?: string;
  docType?: 'credit-report' | 'data-export';
  expiresAt?: number;
  message?: string;
  error?: string;
}

export const protectAiService = {
  async queryRyoAi(
    query: string,
    language: LanguageMode = 'en'
  ): Promise<Pick<RyoAiMessage, 'text' | 'groundedSource' | 'engine' | 'category' | 'unavailable' | 'errorCode'>> {
    return apiFetch<Pick<RyoAiMessage, 'text' | 'groundedSource' | 'engine' | 'category' | 'unavailable' | 'errorCode'>>(
      '/api/ryo-ai/chat',
      {
        method: 'POST',
        body: { query, language },
      }
    );
  },

  async requestReportEmail(docType: 'credit-report' | 'data-export', bureau?: string): Promise<EmailReportResponse> {
    return apiFetch<EmailReportResponse>('/api/reports/email', {
      method: 'POST',
      body: { docType, bureau },
    });
  },
};
