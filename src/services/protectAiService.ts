import { LanguageMode, RyoAiMessage } from '../types';
import { apiFetch } from './apiClient';

export const protectAiService = {
  async queryRyoAi(
    query: string,
    language: LanguageMode = 'en'
  ): Promise<Pick<RyoAiMessage, 'text' | 'groundedSource' | 'engine' | 'category'>> {
    return apiFetch<Pick<RyoAiMessage, 'text' | 'groundedSource' | 'engine' | 'category'>>('/api/ryo-ai/chat', {
      method: 'POST',
      body: { query, language },
    });
  },
};
