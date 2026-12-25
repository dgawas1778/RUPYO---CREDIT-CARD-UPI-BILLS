import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, Copy, Mail, Plus, Send, ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { supportService } from '../../services/supportService';
import type { SupportMessage, SupportTicket } from '../../types';

interface SupportChatScreenProps {
  initialTicketId?: string;
}

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const SupportChatScreen: React.FC<SupportChatScreenProps> = ({ initialTicketId }) => {
  const { state, openRoute, showToast } = useApp();
  const [ticket, setTicket] = useState<SupportTicket | null>(null);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [escalating, setEscalating] = useState(false);
  const [showEscalateConfirm, setShowEscalateConfirm] = useState(false);
  const [error, setError] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const loadTicket = async (forceNew = false) => {
    setLoading(true);
    setError('');
    try {
      const res =
        !forceNew && initialTicketId
          ? await supportService.getTicket(initialTicketId)
          : await supportService.createOrGetTicket(forceNew);
      setTicket(res.ticket);
      setMessages(res.messages);
      setShowEscalateConfirm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load support chat.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadTicket(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTicketId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending, showEscalateConfirm]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!ticket || !trimmed || sending) return;

    setSending(true);
    setError('');
    setDraft('');
    try {
      const res = await supportService.sendMessage(ticket.id, trimmed);
      setTicket(res.ticket);
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      if (res.redactedTypes && res.redactedTypes.length > 0) {
        showToast('Sensitive details were redacted before processing.', 'amber');
      }
      if (res.needsEscalation && res.ticket.status !== 'Escalated') {
        setShowEscalateConfirm(true);
      }
    } catch (err) {
      setDraft(trimmed);
      setError(err instanceof Error ? err.message : 'Unable to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleEscalate = async () => {
    if (!ticket || escalating) return;
    setEscalating(true);
    setError('');
    try {
      const res = await supportService.escalateTicket(ticket.id);
      setTicket(res.ticket);
      setMessages(res.messages);
      setShowEscalateConfirm(false);
      showToast('Ticket escalated to Tier-2 support queue.', 'emerald');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to escalate ticket.');
    } finally {
      setEscalating(false);
    }
  };

  const isEscalated = ticket?.status === 'Escalated';

  return (
    <div className="h-full flex flex-col bg-[var(--rupyo-shell)]">
      {/* Header */}
      <header className="px-4 py-3 border-b border-[var(--rupyo-border)] bg-[var(--rupyo-shell)] shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => openRoute({ view: 'support' })}
              aria-label="Back to Customer Support"
              className="min-w-[44px] min-h-[44px] -ml-1 rounded-xl flex items-center justify-center text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)] shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="font-editorial text-[20px] leading-tight text-[var(--rupyo-text)] truncate">
                Tier-1 Support
              </h1>
              {ticket && (
                <p className="text-[11px] text-[var(--rupyo-muted)] tabular-nums truncate">
                  {ticket.id} · {ticket.category} ·{' '}
                  <span
                    className={
                      isEscalated ? 'text-[var(--rupyo-amber)] font-medium' : 'text-[var(--rupyo-success)] font-medium'
                    }
                  >
                    {ticket.status}
                  </span>
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={loading || sending}
            onClick={() => void loadTicket(true)}
            aria-label="Start new ticket"
            className="min-h-[38px] px-2.5 rounded-lg border border-[var(--rupyo-border)] text-[11px] font-medium text-[var(--rupyo-text)] flex items-center gap-1 shrink-0 hover:bg-[var(--rupyo-surface-hover)]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
        </div>

        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[var(--rupyo-muted)]">
          <span className="flex items-center gap-1.5 min-w-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[var(--rupyo-accent)] shrink-0" />
            <span className="truncate">Never share OTPs, MPINs, CVVs, or full card numbers.</span>
          </span>
          {ticket && !isEscalated && (
            <button
              type="button"
              onClick={() => setShowEscalateConfirm(true)}
              className="text-[var(--rupyo-accent)] font-medium shrink-0 hover:underline"
            >
              Escalate
            </button>
          )}
        </div>
      </header>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto no-scrollbar px-4 py-4 space-y-3">
        {loading ? (
          <div className="py-12 text-center text-xs text-[var(--rupyo-muted)]">
            Opening your support ticket...
          </div>
        ) : (
          <>
            {messages.map((msg) => {
              if (msg.sender === 'system') {
                return (
                  <div
                    key={msg.id}
                    className="px-3.5 py-2.5 rounded-[12px] bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs text-[var(--rupyo-text)] leading-relaxed"
                  >
                    <p>{msg.body}</p>
                    <p className="text-[10px] text-[var(--rupyo-muted)] mt-1 tabular-nums">
                      {formatTime(msg.createdAt)}
                    </p>
                  </div>
                );
              }

              const isUser = msg.sender === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[86%] px-3.5 py-2.5 rounded-[14px] text-[13px] leading-relaxed whitespace-pre-line ${
                      isUser
                        ? 'bg-[var(--rupyo-surface-elevated)] border border-[var(--rupyo-border-strong)] text-[var(--rupyo-text)]'
                        : 'bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-[var(--rupyo-text)]'
                    }`}
                  >
                    {msg.body}
                  </div>
                  <div className="mt-1 px-1 flex items-center gap-2 text-[10px] text-[var(--rupyo-muted)] tabular-nums">
                    <span>{formatTime(msg.createdAt)}</span>
                    {!isUser && msg.engine === 'guided_fallback' && (
                      <span>· Guided responder</span>
                    )}
                    {!isUser && msg.engine === 'gemini' && <span>· AI assistant</span>}
                    {isUser && msg.redactedTypes && msg.redactedTypes.length > 0 && (
                      <span className="text-[var(--rupyo-amber)]">
                        · Redacted: {msg.redactedTypes.join(', ')}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex items-start">
                <div className="px-3.5 py-2.5 rounded-[14px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs text-[var(--rupyo-muted)]">
                  Reviewing your message...
                </div>
              </div>
            )}

            {ticket && ticket.transactionRefs.length > 0 && (
              <div className="px-3 py-2 rounded-[10px] border border-[var(--rupyo-border)] text-[11px] text-[var(--rupyo-muted)]">
                Referenced IDs: <span className="text-[var(--rupyo-text)] tabular-nums">{ticket.transactionRefs.join(', ')}</span>
              </div>
            )}

            {showEscalateConfirm && !isEscalated && (
              <div className="p-3.5 rounded-[14px] bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/35 space-y-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[var(--rupyo-amber)] shrink-0 mt-0.5" />
                  <p className="text-xs text-[var(--rupyo-text)] leading-relaxed">
                    This issue requires additional assistance. Would you like us to escalate your ticket to Tier-2 support?
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={escalating}
                    onClick={handleEscalate}
                    className="flex-1 min-h-[40px] rounded-[10px] btn-primary text-xs font-semibold disabled:opacity-45"
                  >
                    {escalating ? 'Escalating...' : 'Escalate to Tier-2'}
                  </button>
                  <button
                    type="button"
                    disabled={escalating}
                    onClick={() => setShowEscalateConfirm(false)}
                    className="min-h-[40px] px-3 rounded-[10px] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-muted)]"
                  >
                    Not now
                  </button>
                </div>
              </div>
            )}

            {isEscalated && (
              <div className="p-3.5 rounded-[12px] bg-[var(--rupyo-success-bg)] border border-[var(--rupyo-success)]/30 space-y-2.5 text-xs text-[var(--rupyo-text)]">
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-[var(--rupyo-success)] shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <p className="font-semibold">Escalated to Tier-2 Support · {ticket?.id}</p>
                    <p className="text-[var(--rupyo-muted)] leading-relaxed">
                      Our AI assistant could not fully resolve your issue. Please contact Tier-2 support using the details below, quoting your ticket ID.
                    </p>
                  </div>
                </div>
                {state.supportEmailConfigured && state.supportEmail ? (
                  <div className="pt-2 border-t border-[var(--rupyo-success)]/20 space-y-2">
                    <p className="font-mono-tabular font-medium text-[var(--rupyo-text)] break-all">
                      {state.supportEmail}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(state.supportEmail || '');
                          showToast('Support email copied', 'emerald');
                        }}
                        className="flex-1 min-h-[38px] px-3 rounded-lg bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center justify-center gap-1.5"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Email</span>
                      </button>
                      <a
                        href={`mailto:${encodeURIComponent(state.supportEmail)}?subject=${encodeURIComponent(
                          `RUPYO Support Escalation - ${ticket?.id || ''}`
                        )}`}
                        className="flex-1 min-h-[38px] px-3 rounded-lg btn-primary text-xs font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Open Email App</span>
                      </a>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-[var(--rupyo-amber)] pt-1 border-t border-[var(--rupyo-success)]/20">
                    Tier-2 support email is currently unavailable. Please keep ticket ID {ticket?.id} for follow-up.
                  </p>
                )}
              </div>
            )}

            {error && (
              <p className="text-xs text-[var(--rupyo-crimson)] px-1">{error}</p>
            )}
            <div ref={bottomRef} />
          </>
        )}
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="px-4 py-3 border-t border-[var(--rupyo-border)] bg-[var(--rupyo-shell)] shrink-0 flex items-end gap-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={loading || sending || !ticket}
          placeholder="Describe your issue..."
          maxLength={1000}
          className="rupyo-input flex-1 min-w-0 min-h-[46px] text-sm"
        />
        <button
          type="submit"
          disabled={loading || sending || !ticket || !draft.trim()}
          aria-label="Send message"
          className="min-w-[46px] min-h-[46px] rounded-[12px] btn-primary flex items-center justify-center shrink-0 disabled:opacity-40"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
