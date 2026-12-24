import React, { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Landmark, Lock } from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { PinInput } from '../../components/common/PinInput';
import { useApp } from '../../context/AppContext';
import { cardBankService } from '../../services/cardBankService';
import type { BankAccount, BankBalanceResponse } from '../../types';
import { formatINR } from '../../utils/formatters';

export const BankAccountsScreen: React.FC = () => {
  const { state, goBack } = useApp();
  const [selectedBank, setSelectedBank] = useState<BankAccount | null>(null);
  const [mpin, setMpin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revealed, setRevealed] = useState<BankBalanceResponse | null>(null);

  // Immediately clear revealed balance & sensitive input state
  const clearSensitiveState = useCallback(() => {
    setRevealed(null);
    setSelectedBank(null);
    setMpin('');
    setError('');
    setBusy(false);
  }, []);

  // Clear revealed balance whenever leaving screen, switching tabs, hiding page, or locking app
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.hidden) clearSensitiveState();
    };
    const onBlur = () => {
      clearSensitiveState();
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('blur', onBlur);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('blur', onBlur);
      clearSensitiveState();
    };
  }, [clearSensitiveState]);

  const handleOpenCheck = (bank: BankAccount) => {
    // Every new balance enquiry requires fresh MPIN verification
    setRevealed(null);
    setMpin('');
    setError('');
    setSelectedBank(bank);
  };

  const handleVerifyAndFetchBalance = async () => {
    if (!selectedBank || busy || mpin.length !== 4) return;
    setBusy(true);
    setError('');
    try {
      const res = await cardBankService.checkBankBalance(selectedBank.id, mpin);
      setRevealed(res);
      setMpin('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect MPIN.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="px-5 pt-4 pb-28 space-y-6">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            clearSensitiveState();
            goBack();
          }}
          aria-label="Back to profile"
          className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div>
          <h1 className="font-editorial text-[26px] leading-tight text-[var(--rupyo-text)]">
            Bank Accounts
          </h1>
          <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">
            Balances require fresh MPIN verification each time
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {state.bankAccounts.map((bank) => {
          const isRevealedHere = revealed?.bankId === bank.id;
          return (
            <div
              key={bank.id}
              className="p-4 rounded-[16px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] space-y-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-[12px] bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
                    <Landmark className="w-4 h-4 text-[var(--rupyo-accent)]" strokeWidth={1.65} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--rupyo-text)] truncate">
                      {bank.bankName}
                    </p>
                    <p className="text-xs text-[var(--rupyo-muted)] truncate">
                      {state.userProfile.fullName}
                    </p>
                    <p className="text-xs text-[var(--rupyo-muted)] tabular-nums mt-0.5">
                      {bank.maskedAccount} · {bank.accountType}
                      {bank.isPrimary ? ' · Primary' : ''}
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--rupyo-border)] flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.06em] text-[var(--rupyo-muted)]">
                    Available Balance
                  </p>
                  <p className="text-lg font-semibold tabular-nums text-[var(--rupyo-text)] mt-0.5">
                    {isRevealedHere ? formatINR(revealed.balance) : '••••••'}
                  </p>
                  {isRevealedHere && (
                    <p className="text-[11px] text-[var(--rupyo-muted)] mt-0.5">
                      {revealed.demoDisclosure}
                    </p>
                  )}
                </div>

                {isRevealedHere ? (
                  <button
                    type="button"
                    onClick={clearSensitiveState}
                    className="min-h-[42px] px-3.5 rounded-[10px] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center gap-1.5 shrink-0 hover:bg-[var(--rupyo-surface-hover)]"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Hide</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleOpenCheck(bank)}
                    className="min-h-[42px] px-3.5 rounded-[10px] bg-[var(--rupyo-inset)] border border-[var(--rupyo-border-strong)] text-xs font-semibold text-[var(--rupyo-text)] flex items-center gap-1.5 shrink-0 hover:bg-[var(--rupyo-surface-hover)]"
                  >
                    <Eye className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
                    <span>Check Balance</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-[var(--rupyo-muted)] leading-relaxed px-1">
        Simulated demonstration balances. Revealed balances clear automatically when you close this view, switch tabs, or lock your device.
      </p>

      {/* Fresh MPIN Verification Sheet */}
      <BottomSheet
        open={Boolean(selectedBank && !revealed)}
        onClose={() => {
          if (!busy) {
            setSelectedBank(null);
            setMpin('');
            setError('');
          }
        }}
        title="Check Balance"
        subtitle={selectedBank ? `${selectedBank.bankName} ${selectedBank.maskedAccount}` : undefined}
      >
        <div className="space-y-5">
          <div className="space-y-2.5">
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
            {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
          </div>

          <button
            type="button"
            disabled={busy || mpin.length !== 4}
            onClick={handleVerifyAndFetchBalance}
            className="w-full btn-primary disabled:opacity-45"
          >
            {busy ? 'Verifying...' : 'View Balance'}
          </button>
        </div>
      </BottomSheet>
    </div>
  );
};
