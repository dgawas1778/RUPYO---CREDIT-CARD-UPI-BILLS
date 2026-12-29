import React, { useState } from 'react';
import { Bot, Send, Sparkles, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { protectAiService } from '../../services/protectAiService';
import { RyoAiMessage } from '../../types';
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
    groundedSource: 'Live Account Context',
    category: 'factual_summary',
  };

  const displayMessages = messages.length > 0 ? messages : [initialGreeting];
  const prompts = lang === 'hi' ? PROMPTS_HI : PROMPTS_EN;

  const sendQuery = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || loading) return;

    const userMsg: RyoAiMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: 'Now',
    };
    setMessages((prev) => (prev.length === 0 ? [initialGreeting, userMsg] : [...prev, userMsg]));
    setInput('');
    setLoading(true);

    try {
      const reply = await protectAiService.queryRyoAi(trimmed, lang);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: reply.text,
          timestamp: 'Now',
          groundedSource: reply.groundedSource,
          engine: reply.engine,
          category: reply.category,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text:
            lang === 'hi'
              ? 'क्षमा करें, अभी Ryo AI से उत्तर प्राप्त नहीं हो सका। कृपया पुनः प्रयास करें।'
              : 'Unable to reach Ryo AI right now. Please try again in a moment.',
          timestamp: 'Now',
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* Refined floating Ryo AI launcher with clear spacing above BottomNav */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open Ryo AI financial assistant"
        className="absolute bottom-[calc(82px+env(safe-area-inset-bottom))] right-4 z-30 h-[44px] px-3.5 rounded-full bg-[var(--rupyo-surface)]/95 backdrop-blur-md border border-[var(--rupyo-accent)]/35 text-[var(--rupyo-text)] font-medium text-[12px] tracking-[0.01em] flex items-center gap-2 shadow-[0_8px_24px_rgba(0,0,0,0.28)] hover:border-[var(--rupyo-accent)]/70 active:scale-[0.96] transition-all focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)]"
      >
        <Sparkles className="w-[15px] h-[15px] text-[var(--rupyo-accent)] shrink-0" strokeWidth={1.8} />
        <span>Ryo AI</span>
      </button>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Ryo AI"
        subtitle={
          lang === 'hi'
            ? 'आपके वास्तविक खाता डेटा पर आधारित · शैक्षिक जानकारी'
            : 'Grounded on your live balances, bills & transactions'
        }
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
              placeholder={
                lang === 'hi'
                  ? 'बकाया, लेन-देन या क्रेडिट उपयोग पूछें...'
                  : 'Ask about dues, bills, or utilisation...'
              }
              className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none focus:border-[var(--rupyo-accent)]"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Send message to Ryo AI"
              className="min-w-[48px] min-h-[46px] rounded-xl btn-primary flex items-center justify-center disabled:opacity-45"
            >
              <Send className="w-4 h-4" strokeWidth={1.85} />
            </button>
          </form>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--rupyo-muted)] px-1">
            <span>Educational summaries &amp; account facts — not formal financial advice.</span>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                className="text-[var(--rupyo-accent)] flex items-center gap-1 shrink-0 min-h-[28px]"
              >
                <X className="w-3 h-3" />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            {prompts.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendQuery(q)}
                className="shrink-0 min-h-[38px] px-3 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs text-[var(--rupyo-text)] hover:border-[var(--rupyo-accent)]/70 active:scale-[0.98] transition-all"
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
                    : 'mr-4 neo-inset text-[var(--rupyo-text-secondary)]'
                }`}
              >
                {m.role === 'assistant' && (
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--rupyo-accent)]">
                      <Bot className="w-3.5 h-3.5" strokeWidth={1.7} />
                      <span>Ryo AI</span>
                    </span>
                    {m.category && (
                      <span className="text-[10px] text-[var(--rupyo-muted)]">
                        {m.category === 'education' ? 'Educational Info' : 'Account Summary'}
                      </span>
                    )}
                  </div>
                )}
                <p>{m.text}</p>
                {m.groundedSource && (
                  <p className="text-[10.5px] text-[var(--rupyo-muted)] mt-1.5">Source: {m.groundedSource}</p>
                )}
              </div>
            ))}
            {loading && <SkeletonBlock className="h-16 w-5/6" />}
          </div>
        </div>
      </BottomSheet>
    </>
  );
};
