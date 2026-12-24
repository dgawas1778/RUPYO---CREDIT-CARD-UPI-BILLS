import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Mail, MessageSquare, ShieldAlert } from 'lucide-react';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';
import { supportService } from '../../services/supportService';
import type { SupportTicket } from '../../types';

export const SupportScreen: React.FC = () => {
  const { goBack, openRoute } = useApp();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);

  useEffect(() => {
    let active = true;
    supportService
      .listTickets()
      .then((list) => {
        if (active) setTickets(list);
      })
      .catch(() => {
        // Keep quiet if unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const escalatedTickets = tickets.filter((t) => t.status === 'Escalated');

  return (
    <div className="px-5 pt-4 pb-28 space-y-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to profile"
          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="font-editorial text-[26px] leading-tight text-[var(--rupyo-text)]">
            Customer Support
          </h1>
          <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">
            Get help with payments, cards, and account issues
          </p>
        </div>
      </div>

      {/* Tier 1: Launches dedicated support chat screen */}
      <NeoCard className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[var(--rupyo-accent)]" strokeWidth={1.65} />
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Tier 1 · Support Chat</h2>
        </div>
        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          Open a ticket to chat with our support assistant. Sensitive numbers are redacted automatically.
        </p>
        <button
          type="button"
          onClick={() => openRoute({ view: 'support-chat' })}
          className="w-full btn-primary flex items-center justify-between px-4"
        >
          <span>Open Support Chat</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </NeoCard>

      {/* Active / Recent tickets */}
      {tickets.length > 0 && (
        <div className="space-y-2.5">
          <p className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--rupyo-muted)] px-1">
            Your Tickets
          </p>
          <div className="space-y-2">
            {tickets.slice(0, 5).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => openRoute({ view: 'support-chat', ticketId: t.id })}
                className="w-full px-4 py-3 rounded-[14px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center justify-between gap-3 text-left hover:bg-[var(--rupyo-surface-hover)] transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--rupyo-text)] tabular-nums truncate">
                    {t.id} · {t.category}
                  </p>
                  <p className="text-xs text-[var(--rupyo-muted)] mt-0.5 tabular-nums">
                    {t.status} · {t.messageCount} messages
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Tier 2 */}
      <NeoCard className="p-4 space-y-2.5">
        <div className="flex items-center gap-2">
          <Mail className="w-4 h-4 text-[var(--rupyo-amber)]" />
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Tier 2 · Escalated Support</h2>
        </div>
        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          Unresolved chats can be escalated here with your ticket ID and full history attached. Email:{' '}
          <span className="text-[var(--rupyo-text)] tabular-nums">support@rupyo.in</span>.
        </p>
        {escalatedTickets.length > 0 && (
          <div className="pt-1 border-t border-[var(--rupyo-border)] space-y-1.5">
            {escalatedTickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => openRoute({ view: 'support-chat', ticketId: t.id })}
                className="w-full text-left text-xs text-[var(--rupyo-text)] hover:text-[var(--rupyo-accent)] py-1 flex items-center justify-between"
              >
                <span className="tabular-nums">
                  {t.id} · {t.category} (Escalated)
                </span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--rupyo-muted)]" />
              </button>
            ))}
            <p className="text-[11px] text-[var(--rupyo-muted)]">
              Escalation requests are logged in this demo; no live human agent is connected.
            </p>
          </div>
        )}
      </NeoCard>

      {/* Tier 3 */}
      <NeoCard className="p-4 space-y-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[var(--rupyo-crimson)]" />
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Tier 3 · Grievance Officer</h2>
        </div>
        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          Nodal Officer: Ananya Deshpande ·{' '}
          <span className="text-[var(--rupyo-text)] tabular-nums">nodal.grievance@rupyo.in</span> · Bengaluru, KA.
        </p>
      </NeoCard>
    </div>
  );
};
