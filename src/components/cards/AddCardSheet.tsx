import React, { useState } from 'react';
import { ChevronDown, ChevronUp, CreditCard as CardIcon, Info } from 'lucide-react';
import {
  formatCardNumberInput,
  SAMPLE_TEST_CARD_CATALOG,
  SUPPORTED_ISSUERS,
  SUPPORTED_NETWORKS,
  validateDemoCardSubmission,
  type SampleTestCard,
} from '../../../shared/cardCatalog';
import { useApp } from '../../context/AppContext';
import { cardBankService } from '../../services/cardBankService';
import { BottomSheet } from '../common/BottomSheet';

interface AddCardSheetProps {
  open: boolean;
  onClose: () => void;
}

export const AddCardSheet: React.FC<AddCardSheetProps> = ({ open, onClose }) => {
  const { state, replaceServerState, showToast } = useApp();
  const [issuer, setIssuer] = useState<string>(SUPPORTED_ISSUERS[0]);
  const [network, setNetwork] = useState<string>(SUPPORTED_NETWORKS[0]);
  const [cardholderName, setCardholderName] = useState<string>(state.userProfile.fullName || '');
  const [cardNumber, setCardNumber] = useState('');
  const [expiryMonth, setExpiryMonth] = useState('08');
  const [expiryYear, setExpiryYear] = useState('2029');
  const [showCatalog, setShowCatalog] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const applySampleCard = (sample: SampleTestCard) => {
    setIssuer(sample.issuer);
    setNetwork(sample.network);
    setCardNumber(sample.formattedNumber);
    setExpiryMonth(String(sample.defaultExpiryMonth).padStart(2, '0'));
    setExpiryYear(String(sample.defaultExpiryYear));
    if (!cardholderName.trim()) {
      setCardholderName(state.userProfile.fullName || 'Aarav Kulkarni');
    }
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setError('');

    const localCheck = validateDemoCardSubmission({
      issuer,
      cardholderName,
      cardNumber,
      expiryMonth: Number(expiryMonth),
      expiryYear: Number(expiryYear),
      network,
    });
    if (!localCheck.valid) {
      setError(localCheck.error || 'Check card details.');
      return;
    }

    setBusy(true);
    try {
      const res = await cardBankService.addCard({
        issuer,
        cardholderName,
        cardNumber,
        expiryMonth: Number(expiryMonth),
        expiryYear: Number(expiryYear),
        network,
      });
      replaceServerState(res.state);
      showToast(res.message, 'emerald');
      setCardNumber('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add card.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!busy) {
          setError('');
          onClose();
        }
      }}
      title="Add Credit Card"
      subtitle="Demo validator · CVV is never requested or stored."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="px-3 py-2.5 rounded-[12px] bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] flex items-start gap-2 text-[11px] text-[var(--rupyo-muted)]">
          <Info className="w-3.5 h-3.5 text-[var(--rupyo-accent)] shrink-0 mt-0.5" />
          <span>Educational MVP: choose from the sample test cards below. Live customer cards are not accepted.</span>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="add-card-issuer">
              Issuer
            </label>
            <select
              id="add-card-issuer"
              value={issuer}
              onChange={(e) => {
                setIssuer(e.target.value);
                setError('');
              }}
              className="rupyo-input w-full text-sm px-3"
            >
              {SUPPORTED_ISSUERS.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="add-card-network">
              Network
            </label>
            <select
              id="add-card-network"
              value={network}
              onChange={(e) => {
                setNetwork(e.target.value);
                setError('');
              }}
              className="rupyo-input w-full text-sm px-3"
            >
              {SUPPORTED_NETWORKS.map((net) => (
                <option key={net} value={net}>
                  {net}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="add-card-holder">
            Cardholder Name
          </label>
          <input
            id="add-card-holder"
            type="text"
            value={cardholderName}
            onChange={(e) => {
              setCardholderName(e.target.value);
              setError('');
            }}
            placeholder="Aarav Kulkarni"
            className="rupyo-input w-full text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="add-card-number">
            Test Card Number
          </label>
          <input
            id="add-card-number"
            type="text"
            inputMode="numeric"
            value={cardNumber}
            onChange={(e) => {
              setCardNumber(formatCardNumberInput(e.target.value));
              setError('');
            }}
            placeholder="4111 1111 1111 2846"
            className="rupyo-input w-full text-sm tabular-nums tracking-[0.06em]"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="add-card-month">
              Expiry Month
            </label>
            <select
              id="add-card-month"
              value={expiryMonth}
              onChange={(e) => setExpiryMonth(e.target.value)}
              className="rupyo-input w-full text-sm px-3 tabular-nums"
            >
              {Array.from({ length: 12 }, (_, idx) => String(idx + 1).padStart(2, '0')).map((mm) => (
                <option key={mm} value={mm}>
                  {mm}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="add-card-year">
              Expiry Year
            </label>
            <select
              id="add-card-year"
              value={expiryYear}
              onChange={(e) => setExpiryYear(e.target.value)}
              className="rupyo-input w-full text-sm px-3 tabular-nums"
            >
              {[2026, 2027, 2028, 2029, 2030, 2031].map((yr) => (
                <option key={yr} value={String(yr)}>
                  {yr}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Collapsible controlled sample test-card catalogue */}
        <div className="rounded-[12px] border border-[var(--rupyo-border)] overflow-hidden">
          <button
            type="button"
            onClick={() => setShowCatalog((v) => !v)}
            className="w-full px-3.5 py-2.5 flex items-center justify-between text-xs font-medium text-[var(--rupyo-text)] bg-[var(--rupyo-surface)]"
          >
            <span>Sample Test Cards ({SAMPLE_TEST_CARD_CATALOG.length})</span>
            {showCatalog ? <ChevronUp className="w-4 h-4 text-[var(--rupyo-muted)]" /> : <ChevronDown className="w-4 h-4 text-[var(--rupyo-muted)]" />}
          </button>
          {showCatalog && (
            <div className="divide-y divide-[var(--rupyo-border)] bg-[var(--rupyo-shell)]">
              {SAMPLE_TEST_CARD_CATALOG.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => applySampleCard(item)}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--rupyo-surface-hover)] transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <CardIcon className="w-4 h-4 text-[var(--rupyo-accent)] shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[var(--rupyo-text)] truncate">
                        {item.issuer} · {item.cardName}
                      </p>
                      <p className="text-[11px] text-[var(--rupyo-muted)] tabular-nums truncate">
                        {item.network} · •••• {item.lastFour}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--rupyo-accent)] shrink-0">Use</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {error && <p className="text-xs text-[var(--rupyo-crimson)] leading-relaxed">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="w-full btn-primary disabled:opacity-45"
        >
          {busy ? 'Validating & Adding...' : 'Add Card'}
        </button>
      </form>
    </BottomSheet>
  );
};
