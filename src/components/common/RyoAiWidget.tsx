import React, { useState } from 'react';
import { Bot, Send, Sparkles, X } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { protectAiService } from '../../services/protectAiService';
import { RyoAiMessage } from '../../types';
import { BottomSheet } from './BottomSheet';
import { SkeletonBlock } from './SkeletonLoader';

const PROMPTS_EN = [
  'Can I cover my upcoming dues?',
  'Any hidden fees or duplicate charges?',
  'How can I optimise cashback safely?',
  'Which subscriptions increased in price?',
];

const PROMPTS_HI = [
  'क्या मैं अपने बकाया बिल चुका सकता हूँ?',
  'क्या कोई छिपा हुआ शुल्क या डुप्लीकेट चार्ज है?',
  'मैं सुरक्षित रूप से कैशबैक कैसे बढ़ा सकता हूँ?',
  'किन सब्सक्रिप्शन की कीमत बढ़ी है?',
];

export const RyoAiWidget: React.FC = () => {
  const { state } = useApp();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<RyoAiMessage[]>([]);

  const lang = state.language;
  const firstName = (state.userProfile.fullName || 'Member').split(' ')[0];
  const initialGreeting: RyoAiMessage = {
    id: 'ryo-init',
    role: 'assistant',
    text:
      lang === 'hi'
        ? `नमस्ते ${firstName}, मैं Ryo AI हूँ। आपके बैंक बैलेंस, ${state.linkedCards.length} कार्ड, बिल देय तिथियों और सब्सक्रिप्शन के आधार पर पूछें।`
        : `Hi ${firstName}, I'm Ryo AI. Ask about your dues coverage, upcoming deadlines, safe cashback options, hidden card fees, or subscriptions.`,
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
      {/* Compact unobtrusive Ryo AI launcher */}
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open Ryo AI financial assistant"
        className="absolute bottom-[78px] right-4 z-30 min-h-[40px] px-3.5 rounded-full bg-[var(--rupyo-surface)] border border-[var(--rupyo-border-strong)] text-[var(--rupyo-text)] font-medium text-xs flex items-center gap-1.5 shadow-lg hover:border-[var(--rupyo-accent)] active:scale-95 transition-all"
      >
        <Sparkles className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
        <span>Ryo AI</span>
      </button>

      <BottomSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Ryo AI Financial Assistant"
        subtitle={
          lang === 'hi'
            ? 'आपके वास्तविक खाता डेटा पर आधारित · शैक्षिक जानकारी'
            : 'Grounded on your live balances & bills · Informational only'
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
              placeholder={lang === 'hi' ? 'अपने बिल, बैलेंस या शुल्क के बारे में पूछें...' : 'Ask about dues, fees, or cashback...'}
              className="flex-1 min-h-[46px] px-3.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none focus:border-[var(--rupyo-accent)]"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              aria-label="Send message to Ryo AI"
              className="min-w-[48px] min-h-[46px] rounded-xl neo-button-volt flex items-center justify-center disabled:opacity-45"
            >
              <Send className="w-4 h-4" />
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
                className="text-[var(--rupyo-accent)] flex items-center gap-1 shrink-0"
              >
                <X className="w-3 h-3" />
                <span>Clear</span>
              </button>
            )}
          </div>

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {prompts.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => sendQuery(q)}
                className="shrink-0 min-h-[38px] px-3 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs text-[var(--rupyo-text)] hover:border-[var(--rupyo-accent)]"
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
                      <Bot className="w-3.5 h-3.5" />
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
                  <p className="text-[11px] text-[var(--rupyo-muted)] mt-1.5">Source: {m.groundedSource}</p>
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
