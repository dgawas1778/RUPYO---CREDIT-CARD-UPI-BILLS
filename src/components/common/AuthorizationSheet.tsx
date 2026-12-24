import React, { useState } from 'react';
import { Fingerprint, Lock, ShieldCheck } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { authService } from '../../services/authService';
import { formatINR } from '../../utils/formatters';
import { BottomSheet } from './BottomSheet';
import { PinInput } from './PinInput';

interface AuthorizationSheetProps {
  open: boolean;
  onClose: () => void;
  amount: number;
  title: string;
  subtitle: string;
  onAuthorized: () => Promise<void> | void;
}

export const AuthorizationSheet: React.FC<AuthorizationSheetProps> = ({
  open,
  onClose,
  amount,
  title,
  subtitle,
  onAuthorized,
}) => {
  const { state } = useApp();
  const [mpin, setMpin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleConfirmMpin = async () => {
    if (busy) return;
    if (mpin.length !== 4) {
      setError('Enter your 4-digit RUPYO MPIN.');
      return;
    }
    setBusy(true);
    setError('');
    const check = await authService.verifyMpin(mpin);
    if (!check.verified) {
      setBusy(false);
      setError(check.message || 'Incorrect 4-digit MPIN.');
      return;
    }
    try {
      await onAuthorized();
    } finally {
      setBusy(false);
      setMpin('');
    }
  };

  const handleBiometric = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    const bioRes = await authService.verifyDeviceBiometric();
    if (!bioRes.ok) {
      setBusy(false);
      setError(bioRes.message);
      return;
    }
    try {
      await onAuthorized();
    } finally {
      setBusy(false);
      setMpin('');
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!busy) {
          setMpin('');
          setError('');
          onClose();
        }
      }}
      title={title}
      subtitle={subtitle}
    >
      <div className="space-y-5">
        <div className="p-4 rounded-2xl neo-inset flex items-center justify-between">
          <div>
            <p className="text-xs text-[var(--rupyo-muted)]">Authorizing Amount</p>
            <p className="text-2xl font-bold font-mono-tabular text-[var(--rupyo-text)] mt-0.5">{formatINR(amount)}</p>
          </div>
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--rupyo-success)]">
            <ShieldCheck className="w-4 h-4" />
            <span>Encrypted Auth</span>
          </div>
        </div>

        <div className="space-y-3">
          <label className="text-sm font-medium text-[var(--rupyo-text)] flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-[var(--rupyo-muted)]" />
              <span>Enter 4-Digit MPIN</span>
            </span>
            {state.demoVaultActive && (
              <span className="text-[11px] font-medium text-[var(--rupyo-muted)] tabular-nums">
                Demo MPIN: 0000
              </span>
            )}
          </label>

          <PinInput
            length={4}
            value={mpin}
            onChange={(next) => {
              setMpin(next);
              if (error) setError('');
            }}
            masked
            label="4-digit MPIN"
          />
          {error && <p className="text-xs text-[var(--rupyo-crimson)] leading-relaxed">{error}</p>}
        </div>

        <div className="space-y-2.5 pt-1">
          <button
            type="button"
            disabled={busy || mpin.length !== 4}
            onClick={handleConfirmMpin}
            className="w-full btn-primary flex items-center justify-center disabled:opacity-45 transition-opacity"
          >
            {busy ? 'Authorizing...' : `Confirm & Pay ${formatINR(amount)}`}
          </button>

          {state.authState.biometricEnabled && (
            <button
              type="button"
              disabled={busy}
              onClick={handleBiometric}
              className="w-full btn-secondary flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Fingerprint className="w-4 h-4 text-[var(--rupyo-accent)]" />
              <span>Biometric Login</span>
            </button>
          )}
        </div>
      </div>
    </BottomSheet>
  );
};
