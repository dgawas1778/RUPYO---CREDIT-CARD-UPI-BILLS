import React, { useState } from 'react';
import { AlertCircle, Bot, RefreshCw, Send, Sparkles, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { protectAiService } from '../../services/protectAiService';
import { RyoAiMessage } from '../../types';
import { t } from '../../utils/i18n';
import { BottomSheet } from './BottomSheet';
import { SkeletonBlock } from './SkeletonLoader';

const PROMPTS_EN = [
  'How much do I owe this month?',
  'Which bill is due next?',
  'Show my recent transactions.',
  'What is my credit utilisation?',
  'How can I improve my credit habits?',
];

const PROMPTS_HI = [
  'इस महीने मुझे कितना बकाया देना है?',
  'अगला कौन सा बिल देय है?',
  'मेरे हाल के लेन-देन दिखाएँ।',
  'मेरा क्रेडिट उपयोग कितना है?',
  'मैं अपनी क्रेडिट आदतें कैसे सुधार सकता हूँ?',
];

export const RyoAiWidget: React.FC = () => {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [lastPrompt, setLastPrompt] = useState('');
  const [messages, setMessages] = useState<RyoAiMessage[]>([]);

  const lang = state.language;
  const firstName = (state.userProfile.fullName || 'Member').split(/\s+/)[0] || 'Member';
  const initialGreeting: RyoAiMessage = {
    id: 'ryo-init',
    role: 'assistant',
    text:
      lang === 'hi'
        ? `नमस्ते ${firstName}, मैं Ryo AI हूँ। अपने बकाया, अगले बिल, हाल के लेन-देन, क्रेडिट उपयोग (${state.linkedCards.length} कार्ड) या क्रेडिट आदतों के बारे में पूछें।`
        : `Hi ${firstName}, I'm Ryo AI. Ask about what you owe this month, your next bill due, recent transactions, credit utilisation, or credit habits.`,
    timestamp: 'Now',
    groundedSource: lang === 'hi' ? 'लाइव खाता डेटा' : 'Live Account Context',
    category: 'factual_summary',
  };

  const displayMessages = messages.length > 0 ? messages : [initialGreeting];
  const prompts = lang === 'hi' ? PROMPTS_HI : PROMPTS_EN;

  const sendQuery = async (text: string, isRetry = false) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    setLastPrompt(trimmed);
    if (!isRetry) {
      const userMsg: RyoAiMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: trimmed,
        timestamp: 'Now',
      };
      setMessages((prev) => (prev.length === 0 ? [initialGreeting, userMsg] : [...prev, userMsg]));
      setInput('');
    }
    setLoading(true);

    try {
      const reply = await protectAiService.queryRyoAi(trimmed, lang);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: reply.unavailable ? t(lang, 'ryoAiUnavailable') : reply.text,
          timestamp: 'Now',
          groundedSource: reply.unavailable ? undefined : reply.groundedSource,
          engine: reply.engine,
          category: reply.category,
          unavailable: reply.unavailable,
          errorCode: reply.errorCode,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: t(lang, 'ryoAiUnavailable'),
          timestamp: 'Now',
          unavailable: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t(lang, 'askRyoAi')}
        className="absolute bottom-[calc(82px+env(safe-area-inset-bottom))] right-4 z-30 h-[44px] px-3.5 rounded-full bg-[var(--rupyo-surface)]/95 backdrop-blur-md border border-[var(--rupyo-accent)]/35 text-[var(--rupyo-text)] font-medium text-[12px] tracking-[0.01em] flex items-center gap-2 shadow-[0_8px_24px_rgba(0,0,0,0.28)] hover:border-[var(--rupyo-accent)]/70 active:scale-[0.96] transition-all focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)]"
      >
        <Sparkles className="w-[15px] h-[15px] text-[var(--rupyo-accent)] shrink-0" strokeWidth={1.8} />
        <span>Ryo AI</span>
      </button>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Ryo AI"
        subtitle={t(lang, 'ryoAiSubtitle')}
        footer={
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendQuery(input);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t(lang, 'ryoAiPlaceholder')}
              className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none focus:border-[var(--rupyo-accent)]"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label={t(lang, 'askRyoAi')}
              className="min-w-[48px] min-h-[46px] rounded-xl btn-primary flex items-center justify-center disabled:opacity-45"
            >
              <Send className="w-4 h-4" strokeWidth={1.85} />
            </button>
          </form>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--rupyo-muted)] px-1">
            <span>{t(lang, 'ryoAiDisclaimer')}</span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="text-[var(--rupyo-accent)] flex items-center gap-1 shrink-0 min-h-[28px]"
              >
                <X className="w-3 h-3" />
                <span>{t(lang, 'clear')}</span>
              </button>
            )}
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {prompts.map((q) => (
              <button
                key={q}
                type="button"
                disabled={loading}
                onClick={() => sendQuery(q)}
                className="shrink-0 min-h-[38px] px-3 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs text-[var(--rupyo-text)] hover:border-[var(--rupyo-accent)]/70 active:scale-[0.98] transition-all disabled:opacity-50"
              >
                {q}
              </button>
            ))}
          </div>

          <div className="space-y-3">
            {displayMessages.map((m) => (
              <div
                key={m.id}
                className={`p-3.5 rounded-2xl text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-8 bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-[var(--rupyo-text)]'
                    : m.unavailable
                    ? 'mr-4 bg-[var(--rupyo-inset)] border border-amber-500/30 text-[var(--rupyo-text-secondary)]'
                    : 'mr-4 neo-inset text-[var(--rupyo-text-secondary)]'
                }`}
              >
                {m.role === 'assistant' && (
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--rupyo-accent)]">
                      {m.unavailable ? (
                        <AlertCircle className="w-3.5 h-3.5 text-amber-400" strokeWidth={1.7} />
                      ) : (
                        <Bot className="w-3.5 h-3.5" strokeWidth={1.7} />
                      )}
                      <span>Ryo AI</span>
                    </span>
                    {!m.unavailable && m.category && (
                      <span className="text-[10px] text-[var(--rupyo-muted)]">
                        {m.category === 'education' ? t(lang, 'ryoAiEducation') : t(lang, 'ryoAiSummary')}
                      </span>
                    )}
                  </div>
                )}
                <p>{m.text}</p>
                {m.unavailable && lastPrompt && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => sendQuery(lastPrompt, true)}
                    className="mt-2.5 inline-flex items-center gap-1.5 min-h-[34px] px-3 rounded-lg border border-[var(--rupyo-accent)]/40 text-[11px] font-medium text-[var(--rupyo-accent)] hover:bg-[var(--rupyo-accent)]/10 transition-colors"
                  >
                    <RefreshCw className="w-3 h-3" strokeWidth={1.8} />
                    <span>{t(lang, 'retry')}</span>
                  </button>
                )}
                {m.groundedSource && !m.unavailable && (
                  <p className="text-[10.5px] text-[var(--rupyo-muted)] mt-1.5">{m.groundedSource}</p>
                )}
              </div>
            ))}
            {loading && (
              <div className="mr-4 space-y-2">
                <p className="text-[11px] text-[var(--rupyo-muted)] px-1">{t(lang, 'ryoAiThinking')}</p>
                <SkeletonBlock className="h-14 w-5/6" />
              </div>
            )}
          </div>
        </div>
      </BottomSheet>
    </>
  );
};
