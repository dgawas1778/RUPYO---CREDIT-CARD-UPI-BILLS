import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Info, ShieldCheck } from 'lucide-react';
import {
  buildRepaymentSchedule,
  calculateAmortization,
  ExpandedLoanOfferTemplate,
} from '../../../shared/financeCatalog';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../services/apiClient';
import { AppState, LoanApplicationRecord } from '../../types';
import { formatINR } from '../../utils/formatters';
import { BottomSheet } from '../common/BottomSheet';

interface LoanApplicationSheetProps {
  open: boolean;
  offer: ExpandedLoanOfferTemplate | null;
  onClose: () => void;
}

type Step = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const LoanApplicationSheet: React.FC<LoanApplicationSheetProps> = ({
  open,
  offer,
  onClose,
}) => {
  const { state, replaceServerState, showToast } = useApp();
  const [step, setStep] = useState<Step>(1);
  const [applicantName, setApplicantName] = useState(state.userProfile.fullName || '');
  const [employmentType, setEmploymentType] = useState<'Salaried' | 'Self-Employed' | 'Student'>('Salaried');
  const [monthlyIncome, setMonthlyIncome] = useState('75000');
  const [requestedAmount, setRequestedAmount] = useState(250000);
  const [tenureMonths, setTenureMonths] = useState(24);
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [activeApp, setActiveApp] = useState<LoanApplicationRecord | null>(null);
  const [reviewing, setReviewing] = useState(false);

  useEffect(() => {
    if (open && offer) {
      setStep(1);
      setApplicantName(state.userProfile.fullName || '');
      setEmploymentType('Salaried');
      setMonthlyIncome('75000');
      const initialAmt = Math.min(offer.maxAmount, Math.max(offer.minAmount, Math.round((offer.minAmount + offer.maxAmount) / 4 / 25000) * 25000));
      setRequestedAmount(initialAmt);
      setTenureMonths(offer.tenureOptions[Math.min(1, offer.tenureOptions.length - 1)] || offer.tenureOptions[0]);
      setConsentAccepted(false);
      setError('');
      setBusy(false);
      setActiveApp(null);
      setReviewing(false);
    }
  }, [open, offer, state.userProfile.fullName]);

  if (!offer) return null;

  const score = state.userProfile.cibilScore;
  const calc = calculateAmortization(requestedAmount, offer.indicativeRate, tenureMonths);
  const startIso = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const previewSchedule = buildRepaymentSchedule(requestedAmount, offer.indicativeRate, tenureMonths, startIso, 6);
  const incomeNum = Math.round(Number(monthlyIncome) || 0);

  const handleSubmitApplication = async () => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const created = await apiFetch<{
        ok: boolean;
        applicationId: string;
        status: string;
        state: AppState;
      }>('/api/loans/applications', {
        method: 'POST',
        body: {
          offerId: offer.id,
          applicantName: applicantName.trim(),
          employmentType,
          monthlyIncome: incomeNum,
          requestedAmount,
          tenureMonths,
          consentAccepted,
        },
      });
      replaceServerState(created.state);
      const initialRecord = created.state.loanApplications?.find((a) => a.id === created.applicationId) || null;
      setActiveApp(initialRecord);
      setStep(7);
      setReviewing(true);

      // Advance Submitted -> Under Review -> Indicative Decision
      window.setTimeout(async () => {
        try {
          const rev = await apiFetch<{ state: AppState }>(`/api/loans/applications/${created.applicationId}/advance`, {
            method: 'POST',
          });
          replaceServerState(rev.state);
          setActiveApp(rev.state.loanApplications?.find((a) => a.id === created.applicationId) || null);

          window.setTimeout(async () => {
            try {
              const fin = await apiFetch<{ status: string; state: AppState }>(
                `/api/loans/applications/${created.applicationId}/advance`,
                { method: 'POST' }
              );
              replaceServerState(fin.state);
              setActiveApp(fin.state.loanApplications?.find((a) => a.id === created.applicationId) || null);
              showToast(`Application updated: ${fin.status}`, fin.status.startsWith('Approved') ? 'emerald' : 'amber');
            } finally {
              setReviewing(false);
            }
          }, 1200);
        } catch {
          setReviewing(false);
        }
      }, 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not submit loan application.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      title={offer.title}
      subtitle={`${offer.lender} · Step ${step} of 7`}
    >
      <div className="space-y-4">
        {/* Progress bar */}
        <div className="grid grid-cols-7 gap-1">
          {[1, 2, 3, 4, 5, 6, 7].map((s) => (
            <div
              key={s}
              className={`h-1 rounded-full transition-colors ${
                s <= step ? 'bg-[var(--rupyo-accent)]' : 'bg-[var(--rupyo-border)]'
              }`}
            />
          ))}
        </div>

        {/* Step 1: Offer Details */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset space-y-2.5 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--rupyo-muted)]">Indicative Amount Range</span>
                <span className="font-mono-tabular font-semibold text-[var(--rupyo-text)]">
                  {formatINR(offer.minAmount)} – {formatINR(offer.maxAmount)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--rupyo-muted)]">Indicative Interest Rate</span>
                <span className="font-mono-tabular font-semibold text-[var(--rupyo-accent)]">{offer.aprRange}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--rupyo-muted)]">Processing Fee</span>
                <span className="text-[var(--rupyo-text)]">{offer.processingFee}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--rupyo-muted)]">Indicative Score Threshold</span>
                <span className="font-mono-tabular text-[var(--rupyo-text)]">
                  {offer.minScore}+ (Yours: {score})
                </span>
              </div>
            </div>
            <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">{offer.eligibilitySummary}. All terms shown are indicative estimates, not a formal lender sanction.</p>
            <button type="button" onClick={() => setStep(2)} className="w-full btn-primary">
              Continue
            </button>
          </div>
        )}

        {/* Step 2: Applicant Info */}
        {step === 2 && (
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs text-[var(--rupyo-muted)]" htmlFor="loan-name">
                Applicant Full Name
              </label>
              <input
                id="loan-name"
                type="text"
                value={applicantName}
                onChange={(e) => setApplicantName(e.target.value)}
                placeholder="Enter full name"
                className="rupyo-input w-full text-sm"
              />
            </div>
            <div className="space-y-1">
              <span className="text-xs text-[var(--rupyo-muted)]">Employment Type</span>
              <div className="grid grid-cols-3 gap-2">
                {(['Salaried', 'Self-Employed', 'Student'] as const).map((et) => (
                  <button
                    key={et}
                    type="button"
                    onClick={() => setEmploymentType(et)}
                    className={`min-h-[40px] rounded-xl border text-xs font-medium ${
                      employmentType === et
                        ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                        : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                    }`}
                  >
                    {et}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs text-[var(--rupyo-muted)]" htmlFor="loan-income">
                Monthly Income (₹)
              </label>
              <input
                id="loan-income"
                type="number"
                inputMode="numeric"
                value={monthlyIncome}
                onChange={(e) => setMonthlyIncome(e.target.value)}
                placeholder="75000"
                className="rupyo-input w-full text-sm font-mono-tabular"
              />
            </div>
            {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
            <div className="flex gap-2 pt-1">
              <button type="button" onClick={() => setStep(1)} className="btn-secondary px-4">
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  if (applicantName.trim().length < 2 || incomeNum < 10000) {
                    setError('Enter applicant name and monthly income of at least ₹10,000.');
                    return;
                  }
                  setError('');
                  setStep(3);
                }}
                className="flex-1 btn-primary"
              >
                Continue
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Amount & Tenure */}
        {step === 3 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="flex justify-between text-xs">
                <span className="text-[var(--rupyo-muted)]">Requested Amount</span>
                <span className="font-mono-tabular font-semibold text-[var(--rupyo-text)]">
                  {formatINR(requestedAmount)}
                </span>
              </div>
              <input
                type="range"
                min={offer.minAmount}
                max={offer.maxAmount}
                step={Math.max(25000, Math.round((offer.maxAmount - offer.minAmount) / 20 / 25000) * 25000)}
                value={requestedAmount}
                onChange={(e) => setRequestedAmount(Number(e.target.value))}
                className="w-full accent-[var(--rupyo-accent)]"
              />
              <div className="flex justify-between text-[10px] font-mono-tabular text-[var(--rupyo-muted)]">
                <span>{formatINR(offer.minAmount)}</span>
                <span>{formatINR(offer.maxAmount)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-[var(--rupyo-muted)]">Tenure</span>
              <div className="flex flex-wrap gap-2">
                {offer.tenureOptions.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setTenureMonths(m)}
                    className={`min-h-[40px] px-3.5 rounded-xl border text-xs font-medium tabular-nums ${
                      tenureMonths === m
                        ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-accent)]'
                        : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
                    }`}
                  >
                    {m >= 60 ? `${m / 12} yr` : `${m} mo`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(2)} className="btn-secondary px-4">
                Back
              </button>
              <button type="button" onClick={() => setStep(4)} className="flex-1 btn-primary">
                View Indicative EMI
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Indicative EMI Breakdown & Schedule Preview */}
        {step === 4 && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset grid grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-[var(--rupyo-muted)]">Monthly EMI</p>
                <p className="text-lg font-bold font-mono-tabular text-[var(--rupyo-text)] mt-0.5">
                  {formatINR(calc.monthlyEmi)}
                </p>
              </div>
              <div>
                <p className="text-[var(--rupyo-muted)]">Indicative Rate</p>
                <p className="text-lg font-bold font-mono-tabular text-[var(--rupyo-accent)] mt-0.5">
                  {offer.indicativeRate}% p.a.
                </p>
              </div>
              <div>
                <p className="text-[var(--rupyo-muted)]">Total Interest</p>
                <p className="font-mono-tabular font-semibold text-[var(--rupyo-text)] mt-0.5">
                  {formatINR(calc.totalInterest)}
                </p>
              </div>
              <div>
                <p className="text-[var(--rupyo-muted)]">Total Repayment</p>
                <p className="font-mono-tabular font-semibold text-[var(--rupyo-text)] mt-0.5">
                  {formatINR(calc.totalRepayment)}
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-medium text-[var(--rupyo-muted)]">First {previewSchedule.length} Instalments (Preview)</p>
              <div className="rounded-xl border border-[var(--rupyo-border)] divide-y divide-[var(--rupyo-border)] text-[11px] font-mono-tabular max-h-40 overflow-y-auto">
                {previewSchedule.map((row) => (
                  <div key={row.instalment} className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="text-[var(--rupyo-muted)]">#{row.instalment} · {row.dueDate}</span>
                    <span className="text-[var(--rupyo-text)]">{formatINR(row.emi)}</span>
                    <span className="text-[var(--rupyo-muted)]">Bal {formatINR(row.balanceAfter)}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(3)} className="btn-secondary px-4">
                Back
              </button>
              <button type="button" onClick={() => setStep(5)} className="flex-1 btn-primary">
                Continue to Consent
              </button>
            </div>
          </div>
        )}

        {/* Step 5: Soft vs Hard Enquiry Consent */}
        {step === 5 && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset space-y-2.5 text-xs text-[var(--rupyo-muted)] leading-relaxed">
              <div className="flex items-center gap-2 text-[var(--rupyo-text)] font-semibold">
                <Info className="w-4 h-4 text-[var(--rupyo-accent)] shrink-0" />
                <span>Soft vs Hard Credit Enquiry</span>
              </div>
              <p>
                <strong className="text-[var(--rupyo-text)]">Soft enquiry (used here):</strong> Checks indicative eligibility without affecting your credit score.
              </p>
              <p>
                <strong className="text-[var(--rupyo-text)]">Hard enquiry (lender stage):</strong> Performed only if you formally apply with a regulated lender, and may temporarily lower your score.
              </p>
            </div>
            <label className="flex items-start gap-2.5 text-xs text-[var(--rupyo-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={consentAccepted}
                onChange={(e) => setConsentAccepted(e.target.checked)}
                className="mt-0.5 accent-[var(--rupyo-accent)]"
              />
              <span>I understand this performs a simulated soft-eligibility check only and does not affect any real credit bureau report.</span>
            </label>
            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(4)} className="btn-secondary px-4">
                Back
              </button>
              <button
                type="button"
                disabled={!consentAccepted}
                onClick={() => setStep(6)}
                className="flex-1 btn-primary disabled:opacity-45"
              >
                Review Application
              </button>
            </div>
          </div>
        )}

        {/* Step 6: Review & Submit */}
        {step === 6 && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[var(--rupyo-muted)]">Applicant</span>
                <span className="text-[var(--rupyo-text)] font-medium">{applicantName}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--rupyo-muted)]">Employment / Income</span>
                <span className="text-[var(--rupyo-text)] font-mono-tabular">
                  {employmentType} · {formatINR(incomeNum)}/mo
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--rupyo-muted)]">Loan Amount</span>
                <span className="text-[var(--rupyo-text)] font-mono-tabular font-semibold">{formatINR(requestedAmount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--rupyo-muted)]">Tenure &amp; Rate</span>
                <span className="text-[var(--rupyo-text)] font-mono-tabular">
                  {tenureMonths} mo · {offer.indicativeRate}% p.a.
                </span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[var(--rupyo-border)]">
                <span className="text-[var(--rupyo-muted)]">Monthly EMI</span>
                <span className="text-[var(--rupyo-accent)] font-mono-tabular font-bold">{formatINR(calc.monthlyEmi)}</span>
              </div>
            </div>
            {error && <p className="text-xs text-[var(--rupyo-crimson)]">{error}</p>}
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => setStep(5)} className="btn-secondary px-4">
                Back
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleSubmitApplication}
                className="flex-1 btn-primary disabled:opacity-50"
              >
                {busy ? 'Submitting...' : 'Submit Indicative Application'}
              </button>
            </div>
          </div>
        )}

        {/* Step 7: Status Progression & Indicative Decision */}
        {step === 7 && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset text-center space-y-2">
              {reviewing || !activeApp || activeApp.status === 'Submitted' || activeApp.status === 'Under Review' ? (
                <Clock className="w-8 h-8 text-[var(--rupyo-accent)] mx-auto animate-pulse" />
              ) : activeApp.status === 'Approved – Indicative' ? (
                <CheckCircle2 className="w-8 h-8 text-[var(--rupyo-success)] mx-auto" />
              ) : (
                <AlertCircle className="w-8 h-8 text-[var(--rupyo-amber)] mx-auto" />
              )}
              <p className="text-sm font-semibold text-[var(--rupyo-text)]">
                {activeApp?.status || 'Submitted'}
              </p>
              <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
                {activeApp?.decisionNote || 'Running simulated indicative eligibility review...'}
              </p>
            </div>

            {activeApp && (
              <div className="p-4 rounded-2xl border border-[var(--rupyo-border)] space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[var(--rupyo-muted)]">Principal</span>
                  <span className="font-mono-tabular text-[var(--rupyo-text)]">{formatINR(activeApp.requestedAmount)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--rupyo-muted)]">Monthly EMI</span>
                  <span className="font-mono-tabular font-semibold text-[var(--rupyo-text)]">{formatINR(activeApp.monthlyEmi)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--rupyo-muted)]">Total Interest</span>
                  <span className="font-mono-tabular text-[var(--rupyo-text)]">{formatINR(activeApp.totalInterest)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--rupyo-muted)]">Total Repayment</span>
                  <span className="font-mono-tabular text-[var(--rupyo-text)]">{formatINR(activeApp.totalRepayment)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[var(--rupyo-muted)]">First Instalment Date</span>
                  <span className="font-mono-tabular text-[var(--rupyo-text)]">{activeApp.repaymentStartDate}</span>
                </div>
              </div>
            )}

            <div className="flex items-start gap-2 text-[11px] text-[var(--rupyo-muted)]">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--rupyo-accent)] shrink-0 mt-0.5" />
              <span>Indicative simulation only. No money has been disbursed and no actual lender sanction has been issued.</span>
            </div>

            <button type="button" onClick={onClose} className="w-full btn-primary">
              Done
            </button>
          </div>
        )}
      </div>
    </BottomSheet>
  );
};
