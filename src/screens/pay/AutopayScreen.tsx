import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  PauseCircle,
  PlayCircle,
  Plus,
  Trash2,
} from 'lucide-react';
import { AUTOPAY_FREQUENCIES, type AutopayFrequency } from '../../../shared/financeCatalog';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../services/apiClient';
import { AppState, AutopayMandate } from '../../types';
import { formatINR } from '../../utils/formatters';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { PinInput } from '../../components/common/PinInput';

export const AutopayScreen: React.FC = () => {
  const { state, goBack, replaceServerState, showToast } = useApp();
  const mandates = state.autopayMandates || [];
  const executions = state.autopayExecutions || [];

  const [createOpen, setCreateOpen] = useState(false);
  const [category, setCategory] = useState('Electricity');
  const [billerName, setBillerName] = useState('');
  const [consumerNumber, setConsumerNumber] = useState('');
  const [bankAccountId, setBankAccountId] = useState(
    state.bankAccounts.find((b) => b.isPrimary)?.id || state.bankAccounts[0]?.id || ''
  );
  const [amount, setAmount] = useState('');
  const [maxAmount, setMaxAmount] = useState('');
  const [frequency, setFrequency] = useState<AutopayFrequency>('Monthly');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [createStep, setCreateStep] = useState<'form' | 'review'>('form');
  const [mpin, setMpin] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');

  // Status update MPIN confirmation
  const [pendingAction, setPendingAction] = useState<{
    mandate: AutopayMandate;
    nextStatus: 'Active' | 'Paused' | 'Cancelled';
  } | null>(null);
  const [actionMpin, setActionMpin] = useState('');
  const [actionError, setActionError] = useState('');

  const activeCount = useMemo(() => mandates.filter((m) => m.status === 'Active').length, [mandates]);

  const handleReview = () => {
    const numAmt = Number(amount);
    if (!billerName.trim() || !bankAccountId || !Number.isFinite(numAmt) || numAmt <= 0) {
      setFormError('Enter biller name, linked account, and a valid amount.');
      return;
    }
    setFormError('');
    setCreateStep('review');
  };

  const handleCreateMandate = async () => {
    if (mpin.length !== 4) {
      setFormError('Enter your 4-digit MPIN to authorize this mandate.');
      return;
    }
    setBusy(true);
    setFormError('');
    try {
      const res = await apiFetch<{ ok: boolean; state: AppState }>('/api/autopay', {
        method: 'POST',
        body: {
          category,
          billerName: billerName.trim(),
          consumerNumber: consumerNumber.trim(),
          bankAccountId,
          amount: Number(amount),
          maxAmount: Number(maxAmount) || Number(amount),
          frequency,
          startDate,
          endDate: endDate || undefined,
          mpin,
        },
      });
      replaceServerState(res.state);
      showToast('Autopay mandate created (simulated).', 'emerald');
      setCreateOpen(false);
      setCreateStep('form');
      setBillerName('');
      setConsumerNumber('');
      setAmount('');
      setMaxAmount('');
      setEndDate('');
      setMpin('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create mandate.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAction = async () => {
    if (!pendingAction) return;
    if (actionMpin.length !== 4) {
      setActionError('Enter your 4-digit MPIN to confirm.');
      return;
    }
    setBusy(true);
    setActionError('');
    try {
      const res = await apiFetch<{ ok: boolean; state: AppState }>(
        `/api/autopay/${pendingAction.mandate.id}/status`,
        {
          method: 'POST',
          body: { status: pendingAction.nextStatus, mpin: actionMpin },
        }
      );
      replaceServerState(res.state);
      showToast(`Mandate marked ${pendingAction.nextStatus}.`, 'emerald');
      setPendingAction(null);
      setActionMpin('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update mandate.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="px-5 pt-4 pb-28 space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back"
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="font-editorial text-[24px] text-[var(--rupyo-text)] leading-tight">Autopay</h1>
            <p className="text-xs text-[var(--rupyo-muted)]">
              {activeCount} active · Simulated recurring mandates
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setCreateStep('form');
            setFormError('');
            setMpin('');
            setCreateOpen(true);
          }}
          className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rupyo-accent)] text-[#111214] text-xs font-semibold flex items-center gap-1.5"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New</span>
        </button>
      </div>

      <p className="text-xs text-[var(--rupyo-muted)] px-3.5 py-2.5 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)]">
        Simulated mandates only — no real money is debited automatically from your bank account.
      </p>

      {/* Mandates List */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Your Mandates</h2>
        {mandates.length === 0 ? (
          <NeoCard className="p-6 text-center space-y-2">
            <CalendarClock className="w-6 h-6 text-[var(--rupyo-muted)] mx-auto" />
            <p className="text-sm font-medium text-[var(--rupyo-text)]">No Autopay mandates yet</p>
            <p className="text-xs text-[var(--rupyo-muted)]">
              Set up a recurring schedule for bills, cards, or EMIs with MPIN confirmation.
            </p>
          </NeoCard>
        ) : (
          <div className="space-y-3">
            {mandates.map((m) => (
              <NeoCard key={m.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--rupyo-text)] truncate">{m.billerName}</p>
                    <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">
                      {m.category} · {m.frequency} · {m.bankLabel}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-semibold font-mono-tabular text-[var(--rupyo-text)]">
                      {formatINR(m.amount)}
                    </p>
                    <p
                      className={`text-[11px] font-medium mt-0.5 ${
                        m.status === 'Active'
                          ? 'text-[var(--rupyo-success)]'
                          : m.status === 'Paused'
                          ? 'text-[var(--rupyo-amber)]'
                          : 'text-[var(--rupyo-crimson)]'
                      }`}
                    >
                      {m.status}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] text-[var(--rupyo-muted)] pt-2 border-t border-[var(--rupyo-border)]">
                  <span>Next: {m.nextRunDate}</span>
                  <div className="flex items-center gap-2">
                    {m.status === 'Active' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionMpin('');
                          setActionError('');
                          setPendingAction({ mandate: m, nextStatus: 'Paused' });
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg border border-[var(--rupyo-border)] text-[var(--rupyo-text)] flex items-center gap-1"
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                        <span>Pause</span>
                      </button>
                    )}
                    {m.status === 'Paused' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionMpin('');
                          setActionError('');
                          setPendingAction({ mandate: m, nextStatus: 'Active' });
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg border border-[var(--rupyo-border)] text-[var(--rupyo-text)] flex items-center gap-1"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                        <span>Resume</span>
                      </button>
                    )}
                    {m.status !== 'Cancelled' && (
                      <button
                        type="button"
                        onClick={() => {
                          setActionMpin('');
                          setActionError('');
                          setPendingAction({ mandate: m, nextStatus: 'Cancelled' });
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg border border-[var(--rupyo-border)] text-[var(--rupyo-crimson)] flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}
                  </div>
                </div>
              </NeoCard>
            ))}
          </div>
        )}
      </div>

      {/* Execution History */}
      {executions.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Mandate Activity</h2>
          <NeoCard className="divide-y divide-[var(--rupyo-border)]">
            {executions.map((ex) => (
              <div key={ex.id} className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[var(--rupyo-text)] truncate">{ex.billerName}</p>
                  <p className="text-[11px] text-[var(--rupyo-muted)] mt-0.5">
                    {ex.status} · {ex.runDate} · {ex.referenceId}
                  </p>
                </div>
                <span className="text-xs font-semibold font-mono-tabular text-[var(--rupyo-text)] shrink-0">
                  {formatINR(ex.amount)}
                </span>
              </div>
            ))}
          </NeoCard>
        </div>
      )}

      {/* Create Mandate Sheet */}
      <BottomSheet
        open={createOpen}
        onClose={() => !busy && setCreateOpen(false)}
        title={createStep === 'form' ? 'Create Autopay Mandate' : 'Review & Authorize'}
        subtitle="MPIN required · Simulated recurring instruction"
      >
        {createStep === 'form' ? (
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-[var(--rupyo-muted)]">Category</label>
                <select value={category} onChange={(e) => setCategory(e.target.value)} className="rupyo-input w-full text-sm">
                  {['Credit Card', 'Electricity', 'Broadband', 'Mobile Recharge', 'Loans', 'Insurance', 'FASTag', 'Rent'].map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--rupyo-muted)]">Frequency</label>
                <select value={frequency} onChange={(e) => setFrequency(e.target.value as AutopayFrequency)} className="rupyo-input w-full text-sm">
                  {AUTOPAY_FREQUENCIES.map((f) => (
                    <option key={f} value={f}>{f}</option>
                  ))}
                </select>
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rupyo-muted)]">Biller Name</label>
              <input value={billerName} onChange={(e) => setBillerName(e.target.value)} placeholder="e.g. BESCOM Electricity" className="rupyo-input w-full text-sm" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rupyo-muted)]">Account / Consumer ID (Optional)</label>
              <input value={consumerNumber} onChange={(e) => setConsumerNumber(e.target.value)} placeholder="e.g. KA-BLR-882914" className="rupyo-input w-full text-sm" />
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rupyo-muted)]">Linked Bank Account</label>
              <select value={bankAccountId} onChange={(e) => setBankAccountId(e.target.value)} className="rupyo-input w-full text-sm">
                {state.bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>{b.bankName} {b.maskedAccount}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-[var(--rupyo-muted)]">Amount (₹)</label>
                <input type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="1500" className="rupyo-input w-full text-sm tabular-nums" />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--rupyo-muted)]">Max Limit (₹)</label>
                <input type="number" min="1" value={maxAmount} onChange={(e) => setMaxAmount(e.target.value)} placeholder={amount || '2000'} className="rupyo-input w-full text-sm tabular-nums" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs text-[var(--rupyo-muted)]">Start Date</label>
                <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="rupyo-input w-full text-sm" />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--rupyo-muted)]">End Date (Optional)</label>
                <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="rupyo-input w-full text-sm" />
              </div>
            </div>
            {formError && <p className="text-xs text-[var(--rupyo-crimson)]">{formError}</p>}
            <button type="button" onClick={handleReview} className="w-full btn-primary">
              Review Mandate
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset space-y-1.5 text-xs">
              <p className="text-sm font-semibold text-[var(--rupyo-text)]">{billerName}</p>
              <p className="text-[var(--rupyo-muted)]">{category} · {frequency}</p>
              <p className="text-[var(--rupyo-text)] font-mono-tabular">
                Amount: {formatINR(Number(amount))} (Max {formatINR(Number(maxAmount) || Number(amount))})
              </p>
              <p className="text-[var(--rupyo-muted)]">Starts {startDate}{endDate ? ` · Ends ${endDate}` : ''}</p>
            </div>
            <div className="space-y-2">
              <label className="text-xs font-medium text-[var(--rupyo-text)] flex justify-between">
                <span>Enter 4-Digit MPIN</span>
                {state.demoVaultActive && <span className="text-[var(--rupyo-muted)]">Demo Vault: 0000</span>}
              </label>
              <PinInput length={4} value={mpin} onChange={setMpin} masked label="4-digit MPIN" />
            </div>
            {formError && <p className="text-xs text-[var(--rupyo-crimson)]">{formError}</p>}
            <div className="flex gap-2.5">
              <button type="button" disabled={busy} onClick={() => setCreateStep('form')} className="btn-secondary px-4">
                Back
              </button>
              <button type="button" disabled={busy || mpin.length !== 4} onClick={handleCreateMandate} className="flex-1 btn-primary disabled:opacity-45">
                {busy ? 'Creating...' : 'Confirm Mandate'}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* Pause/Resume/Cancel MPIN Confirmation Sheet */}
      <BottomSheet
        open={Boolean(pendingAction)}
        onClose={() => !busy && setPendingAction(null)}
        title={pendingAction ? `${pendingAction.nextStatus === 'Active' ? 'Resume' : pendingAction.nextStatus === 'Paused' ? 'Pause' : 'Cancel'} Mandate` : ''}
        subtitle={pendingAction?.mandate.billerName || ''}
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--rupyo-muted)]">
            Enter your 4-digit MPIN to update this simulated Autopay mandate to{' '}
            <strong className="text-[var(--rupyo-text)]">{pendingAction?.nextStatus}</strong>.
          </p>
          <PinInput length={4} value={actionMpin} onChange={setActionMpin} masked label="4-digit MPIN" />
          {actionError && <p className="text-xs text-[var(--rupyo-crimson)]">{actionError}</p>}
          <button
            type="button"
            disabled={busy || actionMpin.length !== 4}
            onClick={handleConfirmAction}
            className="w-full btn-primary disabled:opacity-45"
          >
            {busy ? 'Updating...' : 'Confirm Change'}
          </button>
        </div>
      </BottomSheet>
    </div>
  );
};
