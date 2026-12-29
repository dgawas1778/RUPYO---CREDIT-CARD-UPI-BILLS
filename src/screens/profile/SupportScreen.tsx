import React, { useEffect, useState } from 'react';
import { ArrowLeft, ChevronRight, Copy, Mail, MessageSquare } from 'lucide-react';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';
import { supportService } from '../../services/supportService';
import type { SupportTicket } from '../../types';

export const SupportScreen: React.FC = () => {
  const { state, goBack, openRoute, showToast } = useApp();
  const [tickets, setTickets] = useState<SupportTicket[]>([]);

  useEffect(() => {
    let active = true;
    supportService
      .listTickets()
      .then((list) => {
        if (active) setTickets(list);
      })
      .catch(() => {
        // Leave quiet if unavailable
      });
    return () => {
      active = false;
    };
  }, []);

  const escalatedTickets = tickets.filter((t) => t.status === 'Escalated');
  const supportEmail = state.supportEmailConfigured ? state.supportEmail : null;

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
            Tier-1 chat, active tickets, and Tier-2 escalation
          </p>
        </div>
      </div>

      {/* Tier 1: Start New Conversation */}
      <NeoCard className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[var(--rupyo-accent)]" strokeWidth={1.65} />
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Tier-1 · Support Chat</h2>
        </div>
        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          Start a conversation for payment, card, or account issues. Never share OTPs, MPINs, or full card numbers.
        </p>
        <button
          type="button"
          onClick={() => openRoute({ view: 'support-chat' })}
          className="w-full btn-primary flex items-center justify-between px-4"
        >
          <span>Start New Conversation</span>
          <ChevronRight className="w-4 h-4" />
        </button>
      </NeoCard>

      {/* Existing Support Tickets */}
      <section className="space-y-2.5">
        <h2 className="rupyo-label px-0.5">Existing Support Tickets</h2>
        {tickets.length === 0 ? (
          <NeoCard className="p-4 text-xs text-[var(--rupyo-muted)]">
            No open or past support tickets yet.
          </NeoCard>
        ) : (
          <div className="space-y-2">
            {tickets.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => openRoute({ view: 'support-chat', ticketId: t.id })}
                className="w-full px-4 py-3.5 rounded-[14px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] flex items-center justify-between gap-3 text-left hover:bg-[var(--rupyo-surface-hover)] transition-colors"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--rupyo-text)] tabular-nums truncate">
                    {t.id} · {t.category}
                  </p>
                  <p className="text-xs text-[var(--rupyo-muted)] mt-0.5 tabular-nums">
                    <span
                      className={
                        t.status === 'Escalated'
                          ? 'text-[var(--rupyo-amber)] font-medium'
                          : 'text-[var(--rupyo-success)] font-medium'
                      }
                    >
                      {t.status}
                    </span>{' '}
                    · {t.messageCount} messages · Continue →
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Tier 2 Escalation Details (strictly server-configured contact email) */}
      <NeoCard className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <Mail className="w-4 h-4 text-[var(--rupyo-amber)]" strokeWidth={1.65} />
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Tier-2 · Escalation Details</h2>
        </div>
        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          If Tier-1 cannot resolve an issue, escalate it from inside the chat and include your ticket ID when contacting Tier-2 support.
        </p>

        {supportEmail ? (
          <div className="p-3 rounded-xl neo-inset space-y-2.5">
            <p className="text-xs font-mono-tabular text-[var(--rupyo-text)] break-all">{supportEmail}</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(supportEmail);
                  showToast('Support email copied', 'emerald');
                }}
                className="flex-1 min-h-[38px] px-3 rounded-lg bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy Email</span>
              </button>
              <a
                href={`mailto:${encodeURIComponent(supportEmail)}?subject=${encodeURIComponent(
                  escalatedTickets[0]
                    ? `RUPYO Support Escalation - ${escalatedTickets[0].id}`
                    : 'RUPYO Tier-2 Support Request'
                )}`}
                className="flex-1 min-h-[38px] px-3 rounded-lg btn-primary text-xs font-semibold flex items-center justify-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>Email Support</span>
              </a>
            </div>
          </div>
        ) : (
          <p className="text-[11.5px] text-[var(--rupyo-amber)] p-3 rounded-xl bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/30 leading-relaxed">
            No escalation email address is configured on the server yet. Escalated tickets are logged with your ticket ID for follow-up once support email configuration is added.
          </p>
        )}

        {escalatedTickets.length > 0 && (
          <div className="pt-2 border-t border-[var(--rupyo-border)] space-y-1.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-[var(--rupyo-muted)]">
              Escalated Tickets
            </p>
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
          </div>
        )}
      </NeoCard>
    </div>
  );
};
