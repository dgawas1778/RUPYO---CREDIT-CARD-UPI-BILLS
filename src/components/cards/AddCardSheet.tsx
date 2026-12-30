import React, { useState } from 'react';
import { Info } from 'lucide-react';
import {
  formatCardNumberInput,
  SUPPORTED_ISSUERS,
  SUPPORTED_NETWORKS,
  validateDemoCardSubmission,
} from '../../../shared/cardCatalog';
import { ISSUER_BRAND_STYLES, NETWORK_BRAND_STYLES } from '../../../shared/financeCatalog';
import { useApp } from '../../context/AppContext';
import { cardBankService } from '../../services/cardBankService';
import { AcademicDemoNotice } from '../common/AcademicDemoNotice';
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
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const issuerStyle = ISSUER_BRAND_STYLES[issuer] || {
    short: issuer.slice(0, 4).toUpperCase(),
    wordmark: issuer.toUpperCase(),
    color: '#D6C28A',
    bg: '#1F1E1C',
  };
  const networkStyle = NETWORK_BRAND_STYLES[network] || {
    wordmark: network.toUpperCase(),
    color: '#C9C5BD',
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
      subtitle="Validated securely · CVV is never requested or stored."
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Typographic Issuer & Network Preview */}
        <div
          className="p-4 rounded-2xl border border-[var(--rupyo-border)] flex items-center justify-between gap-3"
          style={{ backgroundColor: issuerStyle.bg }}
        >
          <div>
            <p className="text-[10px] uppercase tracking-[0.12em] font-medium" style={{ color: issuerStyle.color, opacity: 0.75 }}>
              Selected Issuer
            </p>
            <p className="text-base font-extrabold tracking-[0.04em] mt-0.5" style={{ color: issuerStyle.color }}>
              {issuerStyle.wordmark}
            </p>
          </div>
          <span className="text-sm font-black italic tracking-[0.06em]" style={{ color: networkStyle.color }}>
            {networkStyle.wordmark}
          </span>
        </div>

        <AcademicDemoNotice compact />

        <div className="px-3 py-2.5 rounded-[12px] bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] flex items-start gap-2 text-[11px] text-[var(--rupyo-muted)]">
          <Info className="w-3.5 h-3.5 text-[var(--rupyo-accent)] shrink-0 mt-0.5" />
          <span>Enter a valid supported-issuer card number. Only the masked last four digits are stored.</span>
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
            placeholder="Cardholder full name"
            className="rupyo-input w-full text-sm"
          />
        </div>

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-[var(--rupyo-muted)]" htmlFor="add-card-number">
            Card Number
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
            placeholder="Enter card number"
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
