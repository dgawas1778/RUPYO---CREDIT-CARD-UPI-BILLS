import React, { useState } from 'react';
import { ArrowLeft, CheckCircle2, Circle, Info, ShieldCheck, TrendingUp } from 'lucide-react';
import { CREDIT_BUILDER_HABITS } from '../../../shared/financeCatalog';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';

export const CreditBuilderScreen: React.FC = () => {
  const { state, goBack, setActiveTab, toggleCreditBuilderGoal, showToast } = useApp();
  const [busyId, setBusyId] = useState<string | null>(null);

  const score = state.userProfile.cibilScore;
  const targetScore = Math.max(state.creditBuilder.targetScore || 780, Math.min(900, score + 30));
  const progressPct = Math.max(0, Math.min(100, Math.round(((score - 300) / (900 - 300)) * 100)));
  const totalLimit = state.linkedCards.reduce((sum, c) => sum + c.creditLimit, 0);
  const totalDue = state.linkedCards.reduce((sum, c) => sum + c.currentDue, 0);
  const liveUtilizationPct = totalLimit > 0 ? Math.round((totalDue / totalLimit) * 100) : 0;

  const manualActions = state.creditBuilder.manualActions || [];
  const completedManual = manualActions.filter((a) => a.completed).length;
  const totalManual = manualActions.length || CREDIT_BUILDER_HABITS.length;

  const handleToggle = async (id: string) => {
    if (busyId) return;
    setBusyId(id);
    try {
      await toggleCreditBuilderGoal(id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to save habit progress', 'crimson');
    } finally {
      setBusyId(null);
    }
  };

  const milestones = [
    { label: '700 · Fair foundation', reached: score >= 700 },
    { label: '750 · Strong eligibility range', reached: score >= 750 },
    { label: `${targetScore} · Personal milestone`, reached: score >= targetScore },
    { label: '820+ · Prime illustrative band', reached: score >= 820 },
  ];

  return (
    <div className="px-5 pt-4 pb-28 space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={goBack}
            aria-label="Go back"
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)] shrink-0"
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={1.75} />
          </button>
          <div className="min-w-0">
            <h1 className="font-editorial text-[24px] text-[var(--rupyo-text)] leading-tight truncate">
              Credit Builder Programme
            </h1>
            <p className="text-xs text-[var(--rupyo-muted)] truncate">
              Structured habits for healthy credit discipline
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setActiveTab('home')}
          className="shrink-0 min-h-[38px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)]"
        >
          Dashboard
        </button>
      </div>

      {/* Canonical Score & Progress */}
      <NeoCard className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="rupyo-label">Current Illustrative Score</p>
            <p className="text-4xl font-semibold font-mono-tabular text-[var(--rupyo-text)] leading-none mt-1.5">
              {score}
            </p>
            <p className="text-xs text-[var(--rupyo-muted)] mt-1.5">
              Personal milestone: <strong className="text-[var(--rupyo-text)] tabular-nums">{targetScore}</strong>
            </p>
          </div>
          <div className="text-right space-y-1">
            <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--rupyo-accent)]">
              <TrendingUp className="w-3.5 h-3.5" />
              <span>{liveUtilizationPct}% utilisation</span>
            </span>
            <p className="text-[11px] text-[var(--rupyo-muted)]">
              Recommended below {state.creditBuilder.utilizationTargetPct}%
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="h-2.5 rounded-full bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--rupyo-accent)] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <div className="flex justify-between text-[10px] font-mono-tabular text-[var(--rupyo-muted)]">
            <span>300</span>
            <span>600</span>
            <span>750</span>
            <span>900</span>
          </div>
        </div>

        <div className="flex items-start gap-2 pt-3 border-t border-[var(--rupyo-border)] text-[11px] text-[var(--rupyo-muted)] leading-relaxed">
          <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[var(--rupyo-accent)]" />
          <span>
            Scores shown are illustrative educational estimates and are not bureau-verified. Consistent habits support long-term credit health without guaranteeing specific score changes.
          </span>
        </div>
      </NeoCard>

      {/* Manually Toggleable Credit Discipline Checklist */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="rupyo-label">Action Checklist</h2>
          <span className="text-xs font-mono-tabular font-medium text-[var(--rupyo-success)]">
            {completedManual}/{totalManual} marked done
          </span>
        </div>

        <NeoCard className="divide-y divide-[var(--rupyo-border)] overflow-hidden">
          {CREDIT_BUILDER_HABITS.map((habit) => {
            const entry = manualActions.find((m) => m.id === habit.id);
            const checked = Boolean(entry?.completed);
            const isBusy = busyId === habit.id;
            return (
              <button
                key={habit.id}
                type="button"
                disabled={isBusy}
                onClick={() => void handleToggle(habit.id)}
                className="w-full p-4 flex items-start gap-3 text-left hover:bg-[var(--rupyo-surface-hover)] transition-colors disabled:opacity-60"
              >
                {checked ? (
                  <CheckCircle2 className="w-5 h-5 text-[var(--rupyo-success)] shrink-0 mt-0.5" />
                ) : (
                  <Circle className="w-5 h-5 text-[var(--rupyo-muted)] shrink-0 mt-0.5" />
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <p className={`text-sm font-medium ${checked ? 'text-[var(--rupyo-text)]' : 'text-[var(--rupyo-text-secondary)]'}`}>
                    {habit.title}
                  </p>
                  <p className="text-xs text-[var(--rupyo-muted)] leading-snug">{habit.description}</p>
                  <p className="text-[11px] text-[var(--rupyo-accent)] pt-0.5">{habit.impactLabel}</p>
                </div>
                <span className={`text-[11px] font-medium shrink-0 ${checked ? 'text-[var(--rupyo-success)]' : 'text-[var(--rupyo-muted)]'}`}>
                  {isBusy ? 'Saving...' : checked ? 'Done' : 'Mark'}
                </span>
              </button>
            );
          })}
        </NeoCard>
      </section>

      {/* Milestones */}
      <section className="space-y-2.5">
        <h2 className="rupyo-label">Progress Milestones</h2>
        <NeoCard className="p-4 space-y-3">
          {milestones.map((ms) => (
            <div key={ms.label} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <ShieldCheck
                  className={`w-4 h-4 shrink-0 ${ms.reached ? 'text-[var(--rupyo-success)]' : 'text-[var(--rupyo-muted)]'}`}
                />
                <span className={`text-xs ${ms.reached ? 'text-[var(--rupyo-text)] font-medium' : 'text-[var(--rupyo-muted)]'}`}>
                  {ms.label}
                </span>
              </div>
              <span className={`text-[11px] font-medium shrink-0 ${ms.reached ? 'text-[var(--rupyo-success)]' : 'text-[var(--rupyo-muted)]'}`}>
                {ms.reached ? 'Reached' : 'Upcoming'}
              </span>
            </div>
          ))}
        </NeoCard>
      </section>
    </div>
  );
};
