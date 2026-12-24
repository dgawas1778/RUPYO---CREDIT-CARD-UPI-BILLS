import type { SupportMessage, SupportTicket } from '../types';
import { apiFetch } from './apiClient';

export const supportService = {
  async listTickets(): Promise<SupportTicket[]> {
    const res = await apiFetch<{ tickets: SupportTicket[] }>('/api/support/tickets');
    return res.tickets;
  },

  async createOrGetTicket(forceNew = false): Promise<{ ticket: SupportTicket; messages: SupportMessage[] }> {
    return apiFetch<{ ticket: SupportTicket; messages: SupportMessage[] }>('/api/support/tickets', {
      method: 'POST',
      body: { forceNew },
    });
  },

  async getTicket(ticketId: string): Promise<{ ticket: SupportTicket; messages: SupportMessage[] }> {
    return apiFetch<{ ticket: SupportTicket; messages: SupportMessage[] }>(
      `/api/support/tickets/${encodeURIComponent(ticketId)}`
    );
  },

  async sendMessage(
    ticketId: string,
    message: string
  ): Promise<{
    ticket: SupportTicket;
    userMessage: SupportMessage;
    assistantMessage: SupportMessage;
    needsEscalation: boolean;
    escalationPrompt?: string;
    redactedTypes: string[];
  }> {
    return apiFetch(`/api/support/tickets/${encodeURIComponent(ticketId)}/messages`, {
      method: 'POST',
      body: { message },
    });
  },

  async escalateTicket(ticketId: string): Promise<{ ticket: SupportTicket; messages: SupportMessage[] }> {
    return apiFetch<{ ticket: SupportTicket; messages: SupportMessage[] }>(
      `/api/support/tickets/${encodeURIComponent(ticketId)}/escalate`,
      { method: 'POST' }
    );
  },
};
