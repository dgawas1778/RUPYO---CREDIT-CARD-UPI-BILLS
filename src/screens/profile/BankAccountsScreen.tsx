import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, Eye, EyeOff, Landmark, Lock, Plus, Trash2 } from 'lucide-react';
import { AcademicDemoNotice } from '../../components/common/AcademicDemoNotice';
import { BottomSheet } from '../../components/common/BottomSheet';
import { PinInput } from '../../components/common/PinInput';
import { useApp } from '../../context/AppContext';
import { cardBankService } from '../../services/cardBankService';
import type { BankAccount, BankBalanceResponse } from '../../types';
import { formatINR } from '../../utils/formatters';

export const BankAccountsScreen: React.FC = () => {
  const { state, goBack, replaceServerState, showToast } = useApp();
  const [selectedBank, setSelectedBank] = useState<BankAccount | null>(null);
  const [mpin, setMpin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [revealed, setRevealed] = useState<BankBalanceResponse | null>(null);

  // Add Bank Account state
  const [addOpen, setAddOpen] = useState(false);
  const [bankName, setBankName] = useState('');
  const [lastFour, setLastFour] = useState('');
  const [nickname, setNickname] = useState('');
  const [vpa, setVpa] = useState('');
  const [addBusy, setAddBusy] = useState(false);
  const [addError, setAddError] = useState('');

  // Remove Bank Account state
  const [removeTarget, setRemoveTarget] = useState<BankAccount | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState('');

  const clearSensitiveState = useCallback(() => {
    setRevealed(null);
    setSelectedBank(null);
    setMpin('');
    setError('');
    setBusy(false);
  }, []);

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

  const handleAddAccount = async () => {
    const cleanBank = bankName.trim();
    const cleanLast4 = lastFour.replace(/\D/g, '').slice(0, 4);
    const cleanVpa = vpa.trim().toLowerCase();

    if (cleanBank.length < 2) {
      setAddError('Enter a bank name.');
      return;
    }
    if (cleanLast4.length !== 4) {
      setAddError('Enter the last 4 digits of the account.');
      return;
    }
    if (!/^[a-z0-9._-]{3,40}@[a-z0-9.-]{3,20}$/.test(cleanVpa)) {
      setAddError('Enter a valid UPI VPA handle.');
      return;
    }

    setAddBusy(true);
    setAddError('');
    try {
      const res = await cardBankService.linkBankAccount({
        bankName: cleanBank,
        lastFour: cleanLast4,
        vpa: cleanVpa,
        nickname: nickname.trim() || undefined,
      });
      replaceServerState(res.state);
      setAddOpen(false);
      setBankName('');
      setLastFour('');
      setNickname('');
      setVpa('');
      showToast(res.message, res.verificationStatus === 'verified' ? 'emerald' : 'amber');
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Unable to add bank account.');
    } finally {
      setAddBusy(false);
    }
  };

  const handleRemoveAccount = async () => {
    if (!removeTarget || removeBusy) return;
    setRemoveBusy(true);
    setRemoveError('');
    try {
      const res = await cardBankService.removeBankAccount(removeTarget.id);
      replaceServerState(res.state);
      if (revealed?.bankId === removeTarget.id) {
        clearSensitiveState();
      }
      setRemoveTarget(null);
      showToast(res.message, 'amber');
    } catch (err) {
      setRemoveError(err instanceof Error ? err.message : 'Unable to remove bank account.');
    } finally {
      setRemoveBusy(false);
    }
  };

  return (
    <div className="px-5 pt-4 pb-28 space-y-6">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => {
              clearSensitiveState();
              goBack();
            }}
            aria-label="Back to profile"
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)] shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0">
            <h1 className="font-editorial text-[26px] leading-tight text-[var(--rupyo-text)]">
              Bank Accounts
            </h1>
            <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">
              Balances require fresh MPIN verification each time
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            setAddError('');
            setAddOpen(true);
          }}
          className="min-h-[40px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-accent)]/40 text-xs font-semibold text-[var(--rupyo-accent)] flex items-center gap-1 shrink-0 hover:border-[var(--rupyo-accent)]"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add</span>
        </button>
      </div>

      <AcademicDemoNotice compact />

      {!state.bankVerificationConfigured && (
        <div className="px-3.5 py-3 rounded-[14px] bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-[11.5px] text-[var(--rupyo-muted)] leading-relaxed">
          Accounts added in demo mode use simulated verification and are marked as <span className="text-[var(--rupyo-text)] font-medium">Simulated · Unverified</span>. Displayed balances are illustrative demo figures.
        </div>
      )}

      <div className="space-y-3">
        <AnimatePresence initial={false}>
        {state.bankAccounts.map((bank) => {
          const isRevealedHere = revealed?.bankId === bank.id;
          const isVerified = bank.verificationStatus === 'verified';
          return (
            <motion.div
              key={bank.id}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: -6 }}
              transition={{ duration: 0.22, ease: 'easeOut' }}
              className="p-4 rounded-[16px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] space-y-3.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-[12px] bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] flex items-center justify-center shrink-0">
                    <Landmark className="w-4 h-4 text-[var(--rupyo-accent)]" strokeWidth={1.65} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--rupyo-text)] truncate">
                      {bank.bankName}
                    </p>
                    <p className="text-xs text-[var(--rupyo-muted)] tabular-nums mt-0.5 truncate">
                      {bank.maskedAccount} · {bank.accountType}
                      {bank.isPrimary ? ' · Primary' : ''}
                    </p>
                    <p
                      className={`text-[11px] font-medium mt-0.5 ${
                        isVerified ? 'text-[var(--rupyo-success)]' : 'text-[var(--rupyo-amber)]'
                      }`}
                    >
                      {isVerified ? 'Verified Account' : 'Simulated · Unverified'}
                    </p>
                  </div>
                </div>

                {state.bankAccounts.length > 1 && (
                  <button
                    type="button"
                    aria-label={`Remove ${bank.bankName}`}
                    onClick={() => {
                      setRemoveError('');
                      setRemoveTarget(bank);
                    }}
                    className="min-w-[36px] min-h-[36px] rounded-lg flex items-center justify-center text-[var(--rupyo-muted)] hover:text-[var(--rupyo-crimson)] hover:bg-[var(--rupyo-crimson-bg)] transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" strokeWidth={1.65} />
                  </button>
                )}
              </div>

              <div className="pt-3 border-t border-[var(--rupyo-border)] flex items-center justify-between gap-3">
                <div className="min-w-0">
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
            </motion.div>
          );
        })}
        </AnimatePresence>
      </div>

      <p className="text-[11px] text-[var(--rupyo-muted)] leading-relaxed px-1">
        Sensitive banking credentials are never displayed. Revealed balances clear automatically when you leave this screen, switch tabs, or lock your device.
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

      {/* Add Bank Account Sheet (Simulated / Unverified disclosure) */}
      <BottomSheet
        open={addOpen}
        onClose={() => {
          if (!addBusy) {
            setAddOpen(false);
            setAddError('');
          }
        }}
        title="Add Bank Account"
        subtitle={
          state.bankVerificationConfigured
            ? 'Enter account details for verification'
            : 'Uses simulated verification (demo entry)'
        }
      >
        <div className="space-y-4">
          {!state.bankVerificationConfigured && (
            <p className="p-3 rounded-xl bg-[var(--rupyo-amber-bg)] border border-[var(--rupyo-amber)]/30 text-[11.5px] text-[var(--rupyo-text)] leading-relaxed">
              Entering a bank name, last four digits, and UPI handle uses simulated verification and does not confirm real account ownership. This entry is labelled <span className="font-semibold">Simulated · Unverified</span>.
            </p>
          )}

          <div className="space-y-1.5">
            <label htmlFor="add-bank-name" className="block text-xs font-medium text-[var(--rupyo-muted)]">
              Bank Name
            </label>
            <input
              id="add-bank-name"
              type="text"
              value={bankName}
              onChange={(e) => {
                setBankName(e.target.value);
                setAddError('');
              }}
              placeholder="Enter bank name"
              className="rupyo-input text-sm"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label htmlFor="add-bank-last4" className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Last 4 Digits
              </label>
              <input
                id="add-bank-last4"
                type="text"
                inputMode="numeric"
                maxLength={4}
                value={lastFour}
                onChange={(e) => {
                  setLastFour(e.target.value.replace(/\D/g, '').slice(0, 4));
                  setAddError('');
                }}
                placeholder="4 digits"
                className="rupyo-input text-sm tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="add-bank-nickname" className="block text-xs font-medium text-[var(--rupyo-muted)]">
                Nickname (optional)
              </label>
              <input
                id="add-bank-nickname"
                type="text"
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="e.g. Savings"
                className="rupyo-input text-sm"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="add-bank-vpa" className="block text-xs font-medium text-[var(--rupyo-muted)]">
              UPI VPA Handle
            </label>
            <input
              id="add-bank-vpa"
              type="text"
              value={vpa}
              onChange={(e) => {
                setVpa(e.target.value);
                setAddError('');
              }}
              placeholder="handle@provider"
              className="rupyo-input text-sm"
            />
          </div>

          {addError && <p className="text-xs text-[var(--rupyo-crimson)]">{addError}</p>}

          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              disabled={addBusy}
              onClick={() => setAddOpen(false)}
              className="flex-1 min-h-[48px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-sm font-medium text-[var(--rupyo-text)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={addBusy}
              onClick={() => void handleAddAccount()}
              className="flex-1 min-h-[48px] rounded-xl btn-primary text-sm font-semibold disabled:opacity-45"
            >
              {addBusy ? 'Adding...' : 'Add Account'}
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Remove Bank Account Confirmation Sheet */}
      <BottomSheet
        open={Boolean(removeTarget)}
        onClose={() => {
          if (!removeBusy) {
            setRemoveTarget(null);
            setRemoveError('');
          }
        }}
        title="Remove Bank Account"
        subtitle={removeTarget ? `${removeTarget.bankName} ${removeTarget.maskedAccount}` : undefined}
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
            This removes the account entry from your profile. Active autopay mandates linked to this account must be paused or cancelled first.
          </p>
          {removeError && <p className="text-xs text-[var(--rupyo-crimson)]">{removeError}</p>}
          <div className="flex gap-2.5">
            <button
              type="button"
              disabled={removeBusy}
              onClick={() => setRemoveTarget(null)}
              className="flex-1 min-h-[48px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-sm font-medium text-[var(--rupyo-text)]"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={removeBusy}
              onClick={() => void handleRemoveAccount()}
              className="flex-1 min-h-[48px] rounded-xl bg-[var(--rupyo-crimson-bg)] border border-[var(--rupyo-crimson)]/40 text-sm font-semibold text-[var(--rupyo-crimson)] disabled:opacity-45"
            >
              {removeBusy ? 'Removing...' : 'Remove Account'}
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
};
