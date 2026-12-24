import React, { useState } from 'react';
import {
  ArrowLeft,
  Bot,
  CheckCircle2,
  Copy,
  Mail,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { SkeletonBlock } from '../../components/common/SkeletonLoader';
import { useApp } from '../../context/AppContext';
import { protectAiService } from '../../services/protectAiService';
import { ProtectAlert, RyoAiMessage } from '../../types';
import { formatINR } from '../../utils/formatters';

const SPEND_CATEGORIES = [
  { label: 'Housing & Rent', amount: 38000, pct: 39, color: '#D6C28A' },
  { label: 'Electronics & Retail', amount: 24900, pct: 26, color: '#9D844B' },
  { label: 'Insurance & Utilities', amount: 18799, pct: 19, color: '#E5B85C' },
  { label: 'Travel & Dining', amount: 15210, pct: 16, color: '#6B665D' },
];

const SUGGESTED_PROMPTS = [
  'Can I cover all my upcoming dues?',
  'Any hidden fees on my SBI card?',
  'Which subscriptions increased recently?',
  'How can I improve my CIBIL score?',
];

export const ProtectScreen: React.FC = () => {
  const { state, goBack, openRoute, resolveProtectAlert, showToast } = useApp();

  const [selectedAlert, setSelectedAlert] = useState<ProtectAlert | null>(null);
  const [disputeBody, setDisputeBody] = useState('');
  const [disputeLang, setDisputeLang] = useState<'en' | 'hi'>(state.language);

  const [ryoOpen, setRyoOpen] = useState(false);
  const [ryoInput, setRyoInput] = useState('');
  const [ryoLoading, setRyoLoading] = useState(false);
  const [messages, setMessages] = useState<RyoAiMessage[]>([
    {
      id: 'ryo-init',
      role: 'assistant',
      text: `Hi ${state.userProfile.fullName.split(' ')[0]}, I'm Ryo AI. I audited your ${state.linkedCards.length} linked cards and ${state.transactions.length} transactions. Ask me about hidden fees, dues readiness, or subscription hikes.`,
      timestamp: 'Now',
      groundedSource: 'Ryo AI Shield Active',
    },
  ]);

  const activeAlerts = state.protectAlerts.filter((a) => !a.resolved);
  const efficiencyScore = activeAlerts.length === 0 ? 96 : activeAlerts.length === 1 ? 91 : 86;
  const circumference = 2 * Math.PI * 44;

  const sendRyoQuery = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || ryoLoading) return;

    const userMsg: RyoAiMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: 'Now',
    };
    setMessages((prev) => [...prev, userMsg]);
    setRyoInput('');
    setRyoLoading(true);

    try {
      const res = await protectAiService.queryRyoAi(trimmed, state.language);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.text,
          timestamp: 'Now',
          groundedSource: res.groundedSource,
          engine: res.engine,
          category: res.category,
        },
      ]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to reach Ryo AI right now', 'crimson');
    } finally {
      setRyoLoading(false);
    }
  };

  return (
    <div className="px-5 pt-4 pb-28 space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back to dashboard"
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="font-editorial text-[26px] leading-tight text-[var(--rupyo-text)]">Ryo AI Shield</h1>
            <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">
              {state.consentPreferences.smsParsing
                ? 'Statement & Fee Audit Active'
                : 'SMS Parsing Paused · Enable in Profile'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setRyoOpen(true)}
          className="min-h-[40px] px-3.5 rounded-xl btn-primary text-xs font-semibold flex items-center gap-1.5 shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Ask Ryo AI</span>
        </button>
      </div>

      <NeoCard className="p-5 flex items-center gap-5">
        <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
          <svg className="w-28 h-28 -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="44" fill="none" stroke="var(--rupyo-border)" strokeWidth="5.5" />
            <circle
              cx="50"
              cy="50"
              r="44"
              fill="none"
              stroke="var(--rupyo-accent)"
              strokeWidth="5.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - efficiencyScore / 100)}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-semibold font-mono-tabular text-[var(--rupyo-text)]">{efficiencyScore}</span>
            <span className="text-[11px] text-[var(--rupyo-muted)]">/ 100</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="rupyo-label text-[var(--rupyo-accent)]">Financial Efficiency</p>
          <h2 className="text-base font-semibold text-[var(--rupyo-text)]">
            {activeAlerts.length > 0 ? `${activeAlerts.length} Statement Anomalies` : 'Clean Audit Cycle'}
          </h2>
          <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
            Checks hidden bank fees, duplicate charges, subscription hikes, and late-fee exposure across all cards.
          </p>
        </div>
      </NeoCard>

      <section className="space-y-3">
        <h2 className="rupyo-label px-0.5">Flagged Charges &amp; Risk Alerts</h2>
        <div className="space-y-2.5">
          {state.protectAlerts.map((alert) => (
            <button
              key={alert.id}
              type="button"
              onClick={() => {
                setSelectedAlert(alert);
                setDisputeLang(state.language);
                setDisputeBody(
                  state.language === 'hi' && alert.disputeDraftHi ? alert.disputeDraftHi : alert.disputeDraft
                );
              }}
              className={`w-full p-4 rounded-[14px] neo-card text-left space-y-2 transition-colors ${
                alert.resolved
                  ? 'opacity-65'
                  : alert.severity === 'crimson'
                  ? 'border-[var(--rupyo-crimson)]/40'
                  : 'border-[var(--rupyo-amber)]/40'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0">
                  {alert.resolved ? (
                    <CheckCircle2 className="w-5 h-5 text-[var(--rupyo-success)] shrink-0 mt-0.5" />
                  ) : (
                    <ShieldAlert
                      className={`w-5 h-5 shrink-0 mt-0.5 ${
                        alert.severity === 'crimson' ? 'text-[var(--rupyo-crimson)]' : 'text-[var(--rupyo-amber)]'
                      }`}
                    />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--rupyo-text)]">{alert.title}</p>
                    <p className="text-xs text-[var(--rupyo-muted)]">
                      {alert.cardLabel} · {alert.category} · {alert.detectedDate}
                    </p>
                  </div>
                </div>
                <span className="text-sm font-bold font-mono-tabular text-[var(--rupyo-text)] shrink-0">
                  {formatINR(alert.amount)}
                </span>
              </div>
              <p className="text-xs text-[var(--rupyo-text-secondary)] leading-relaxed">{alert.description}</p>
              <p className="text-xs font-medium text-[var(--rupyo-accent)]">
                {alert.resolved ? 'Dispute logged' : 'Tap to inspect & draft dispute →'}
              </p>
            </button>
          ))}
        </div>
      </section>

      <NeoCard className="p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Cycle Spending Breakdown</h2>
          <span className="text-xs font-mono-tabular text-[var(--rupyo-muted)]">Current Cycle</span>
        </div>
        <div className="space-y-3">
          {SPEND_CATEGORIES.map((cat) => (
            <div key={cat.label} className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--rupyo-text-secondary)]">{cat.label}</span>
                <span className="font-mono-tabular text-[var(--rupyo-text)]">
                  {formatINR(cat.amount)} ({cat.pct}%)
                </span>
              </div>
              <div className="h-2 rounded-full bg-[var(--rupyo-inset)] overflow-hidden">
                <div className="h-full rounded-full" style={{ width: `${cat.pct}%`, backgroundColor: cat.color }} />
              </div>
            </div>
          ))}
        </div>
      </NeoCard>

      <BottomSheet
        open={!!selectedAlert}
        onClose={() => setSelectedAlert(null)}
        title={selectedAlert?.title || 'Flagged Charge'}
        subtitle={selectedAlert ? `${selectedAlert.cardLabel} · ${formatINR(selectedAlert.amount)}` : ''}
      >
        {selectedAlert && (
          <div className="space-y-4">
            <div className="p-3.5 rounded-2xl neo-inset space-y-1">
              <p className="text-xs font-medium text-[var(--rupyo-amber)]">Shield Recommendation</p>
              <p className="text-xs text-[var(--rupyo-text-secondary)] leading-relaxed">
                {selectedAlert.recommendation}
              </p>
            </div>

            {selectedAlert.disputeDraft ? (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-[var(--rupyo-muted)] flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5" />
                    <span>Draft Dispute Letter</span>
                  </label>
                  <div className="flex items-center gap-2">
                    {selectedAlert.disputeDraftHi && (
                      <div className="flex rounded-lg bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] p-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={() => {
                            setDisputeLang('en');
                            setDisputeBody(selectedAlert.disputeDraft);
                          }}
                          className={`px-2 py-0.5 rounded ${
                            disputeLang === 'en' ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-muted)]'
                          }`}
                        >
                          EN
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDisputeLang('hi');
                            setDisputeBody(selectedAlert.disputeDraftHi || selectedAlert.disputeDraft);
                          }}
                          className={`px-2 py-0.5 rounded ${
                            disputeLang === 'hi' ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-muted)]'
                          }`}
                        >
                          हिंदी
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(disputeBody);
                        showToast('Dispute email copied to clipboard', 'emerald');
                      }}
                      className="min-h-[36px] px-2 text-xs font-medium text-[var(--rupyo-accent)] flex items-center gap-1"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy</span>
                    </button>
                  </div>
                </div>
                <textarea
                  rows={7}
                  value={disputeBody}
                  onChange={(e) => setDisputeBody(e.target.value)}
                  className="w-full p-3 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs text-[var(--rupyo-text)] leading-relaxed focus:outline-none focus:border-[var(--rupyo-accent)]"
                />
                {!selectedAlert.resolved && (
                  <button
                    type="button"
                    onClick={() => {
                      void resolveProtectAlert(selectedAlert.id);
                      setSelectedAlert(null);
                    }}
                    className="w-full min-h-[48px] rounded-xl btn-primary font-semibold text-sm"
                  >
                    Log Dispute &amp; Mark Resolved
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const id = selectedAlert.cardId;
                  setSelectedAlert(null);
                  openRoute({ view: 'bill-pay', preselectedCategory: 'Credit Card', preselectedCardId: id }, 'cards');
                }}
                className="w-full min-h-[48px] rounded-xl btn-primary font-semibold text-sm"
              >
                Settle Card Bill Now
              </button>
            )}
          </div>
        )}
      </BottomSheet>

      <BottomSheet
        open={ryoOpen}
        onClose={() => setRyoOpen(false)}
        title="Ryo AI Assistant"
        subtitle="Grounded on your live RUPYO accounts, dues & alerts"
        footer={
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendRyoQuery(ryoInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={ryoInput}
              onChange={(e) => setRyoInput(e.target.value)}
              placeholder="Ask about fees, dues, or spends..."
              className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none focus:border-[var(--rupyo-accent)]"
            />
            <button
              type="submit"
              disabled={!ryoInput.trim() || ryoLoading}
              aria-label="Send message to Ryo AI"
              className="min-w-[48px] min-h-[46px] rounded-xl btn-primary flex items-center justify-center disabled:opacity-45"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        }
      >
        <div className="space-y-4">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {SUGGESTED_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendRyoQuery(q)}
                className="shrink-0 min-h-[38px] px-3 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs text-[var(--rupyo-text)] hover:border-[var(--rupyo-accent)]"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`p-3.5 rounded-2xl text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-8 bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-[var(--rupyo-text)]'
                    : 'mr-4 neo-inset text-[var(--rupyo-text-secondary)]'
                }`}
              >
                {m.role === 'assistant' && (
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--rupyo-accent)] mb-1">
                    <Bot className="w-3.5 h-3.5" />
                    <span>Ryo AI</span>
                  </div>
                )}
                <p className="whitespace-pre-line">{m.text}</p>
                {m.groundedSource && (
                  <p className="text-[11px] text-[var(--rupyo-muted)] mt-1.5">Source: {m.groundedSource}</p>
                )}
              </div>
            ))}
            {ryoLoading && <SkeletonBlock className="h-16 w-5/6" />}
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
