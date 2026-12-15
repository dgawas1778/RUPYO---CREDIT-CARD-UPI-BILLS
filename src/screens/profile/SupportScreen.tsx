import React, { useState } from 'react';
import { ArrowLeft, Mail, MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';

export const SupportScreen: React.FC = () => {
  const { goBack, showToast } = useApp();
  const [ticketText, setTicketText] = useState('');
  const [ticketLog, setTicketLog] = useState<string[]>([
    'RUPYO Support Desk: Describe any billing discrepancy, UPI pending dispute, or consent inquiry below.',
  ]);

  const submitTicket = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ticketText.trim()) return;
    const ref = `TKT-${Math.floor(10000 + Math.random() * 89999)}`;
    setTicketLog((prev) => [
      ...prev,
      `You: ${ticketText.trim()}`,
      `Support Desk (${ref}): Ticket logged with RUPYO Helpdesk. Typical response SLA is under 4 hours.`,
    ]);
    setTicketText('');
    showToast(`Support ticket ${ref} created`, 'emerald');
  };

  return (
    <div className="px-4 pt-4 pb-28 space-y-5">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to profile"
          className="min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="text-lg font-bold text-[var(--rupyo-text)]">Support &amp; Grievance</h1>
          <p className="text-xs text-[var(--rupyo-muted)]">3-tier member resolution framework</p>
        </div>
      </div>

      <NeoCard className="p-4 space-y-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="w-4 h-4 text-[var(--rupyo-accent)]" />
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Tier 1 · In-App Support Desk</h2>
        </div>

        <div className="p-3 rounded-2xl neo-inset space-y-2 max-h-48 overflow-y-auto text-xs text-[var(--rupyo-text-secondary)]">
          {ticketLog.map((line, idx) => (
            <p key={idx} className="leading-relaxed">
              {line}
            </p>
          ))}
        </div>

        <form onSubmit={submitTicket} className="flex gap-2">
          <input
            type="text"
            value={ticketText}
            onChange={(e) => setTicketText(e.target.value)}
            placeholder="Describe your issue..."
            className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)]"
          />
          <button
            type="submit"
            aria-label="Submit support ticket"
            className="min-w-[48px] min-h-[46px] rounded-xl neo-button-volt flex items-center justify-center"
          >
            <Send className="w-4 h-4" />
          </button>
        </form>
      </NeoCard>

      <NeoCard className="p-4 space-y-2">
        <div className="flex items-center gap-2">
          <Mail className="w-4 h-4 text-[var(--rupyo-amber)]" />
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Tier 2 · Dedicated Member Email</h2>
        </div>
        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          For statement attachments or disputed reversals, write to{' '}
          <span className="text-[var(--rupyo-text)] font-mono-tabular">support@rupyo.in</span> (24h SLA).
        </p>
      </NeoCard>

      <NeoCard className="p-4 space-y-2">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[var(--rupyo-crimson)]" />
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Tier 3 · Grievance Redressal Officer</h2>
        </div>
        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          Nodal Officer: Ananya Deshpande ·{' '}
          <span className="text-[var(--rupyo-text)] font-mono-tabular">nodal.grievance@rupyo.in</span> · Bengaluru, KA.
          Unresolved complaints beyond 30 days may be escalated to the RBI Integrated Ombudsman.
        </p>
      </NeoCard>
    </div>
  );
};
