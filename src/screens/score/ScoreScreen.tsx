import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  FileText,
  Info,
  Mail,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { EmailReportModal } from '../../components/common/EmailReportModal';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../services/apiClient';
import { AppState, BureauName } from '../../types';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';

const BUREAUS: BureauName[] = ['CIBIL', 'Experian', 'Equifax', 'CRIF High Mark'];

const simplifyCreditGoal = (title: string): string => {
  const lower = title.toLowerCase();
  if (lower.includes('before due date') || lower.includes('every bill')) {
    return 'Pay your bills on time';
  }
  if (lower.includes('hard credit inquiries') || lower.includes('inquiries')) {
    return 'Avoid unnecessary credit applications';
  }
  if (lower.includes('utilization')) {
    return 'Keep card usage below 30%';
  }
  return title;
};

export const ScoreScreen: React.FC = () => {
  const { state, goBack, openRoute, setSelectedBureau, showToast, replaceServerState } = useApp();

  const report = state.bureauReports[state.selectedBureau];
  const canonicalScore = state.selectedBureau === 'CIBIL' ? state.userProfile.cibilScore : report.score;
  const [paydownAmount, setPaydownAmount] = useState(0);
  const [simulateNewCard, setSimulateNewCard] = useState(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);
  const [estimatorInfoOpen, setEstimatorInfoOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const handleRefreshScore = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        score: number;
        source: 'live' | 'demo';
        message?: string;
        state: AppState;
      }>('/api/credit-score/refresh', { method: 'POST' });
      replaceServerState(res.state);
      showToast(
        res.message ||
          (res.source === 'live'
            ? `Score refreshed: ${res.score}`
            : `Demo score synced: ${res.score} (simulated, not bureau-verified)`),
        res.source === 'live' ? 'emerald' : 'amber'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Unable to refresh score right now.', 'crimson');
    } finally {
      setRefreshing(false);
    }
  };

  const utilizationBoost = Math.round((paydownAmount / 10000) * 3);
  const inquiryPenalty = simulateNewCard ? -8 : 0;
  const projectedScore = Math.min(900, Math.max(300, canonicalScore + utilizationBoost + inquiryPenalty));
  const delta = projectedScore - canonicalScore;

  const progress = (projectedScore - 300) / 600;
  const circumference = 2 * Math.PI * 56;

  const history = report.history.length > 0 ? report.history : [{ month: 'Now', score: report.score }];
  const minScore = Math.min(...history.map((h) => h.score)) - 10;
  const maxScore = Math.max(...history.map((h) => h.score)) + 10;
  const svgPoints = history
    .map((pt, idx) => {
      const denom = Math.max(1, history.length - 1);
      const x = history.length === 1 ? 150 : 18 + (idx * 264) / denom;
      const y = 76 - ((pt.score - minScore) / Math.max(1, maxScore - minScore)) * 56;
      return `${x},${y}`;
    })
    .join(' ');

  const totalLimit = state.linkedCards.reduce((s, c) => s + c.creditLimit, 0);
  const totalDue = state.linkedCards.reduce((s, c) => s + c.currentDue, 0);
  const liveUtilizationPct = totalLimit > 0 ? Math.round((totalDue / totalLimit) * 100) : 0;
  const completedGoalsCount = state.creditBuilder.monthlyChecklist.filter((g) => g.completed).length;

  return (
    <div className="px-5 pt-4 pb-28 space-y-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back to dashboard"
            className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
          >
            <ArrowLeft className="w-5 h-5" strokeWidth={1.75} />
          </button>
          <div>
            <h1 className="font-editorial text-[24px] text-[var(--rupyo-text)] leading-tight">Credit Score</h1>
            <p className="text-xs text-[var(--rupyo-muted)]">Updated {report.lastUpdated}</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleRefreshScore()}
            aria-label="Refresh credit score"
            className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-[var(--rupyo-text)] flex items-center justify-center hover:border-[var(--rupyo-accent)]/60 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[var(--rupyo-accent)] ${refreshing ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setPdfPreviewOpen(true)}
            className="min-h-[40px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center gap-1.5 hover:border-[var(--rupyo-accent)]/60 shrink-0"
          >
            <Mail className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
            <span>{t(state.language, 'emailReport')}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-4 border-b border-[var(--rupyo-border)]">
        {BUREAUS.map((b) => {
          const active = state.selectedBureau === b;
          return (
            <button
              key={b}
              type="button"
              onClick={() => setSelectedBureau(b)}
              className={`min-h-[40px] pb-2 text-xs font-medium border-b-2 transition-colors truncate ${
                active
                  ? 'border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                  : 'border-transparent text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
              }`}
            >
              {b === 'CRIF High Mark' ? 'CRIF' : b}
            </button>
          );
        })}
      </div>

      <NeoCard className="p-5 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
            <svg className="w-32 h-32 -rotate-90" viewBox="0 0 130 130">
              <circle cx="65" cy="65" r="56" fill="none" stroke="var(--rupyo-border)" strokeWidth="5.5" />
              <circle
                cx="65"
                cy="65"
                r="56"
                fill="none"
                stroke={projectedScore >= 750 ? 'var(--rupyo-accent)' : 'var(--rupyo-amber)'}
                strokeWidth="5.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - progress)}
                className="transition-all duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-[32px] font-semibold font-mono-tabular text-[var(--rupyo-text)] leading-none">
                {projectedScore}
              </span>
              <span className="text-[11px] text-[var(--rupyo-accent)] font-medium mt-1">
                {delta !== 0 ? `${delta > 0 ? '+' : ''}${delta} Est.` : report.rating}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 flex-1">
            <p className="rupyo-label">{report.bureau} · 300–900</p>
            <h2 className="text-[15px] font-semibold text-[var(--rupyo-text)]">
              {projectedScore >= 750 ? '750+ Elite Eligibility' : 'Credit Builder Range'}
            </h2>
            <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
              Simulated demo score <strong className="text-[var(--rupyo-text)] tabular-nums">{report.score}</strong> ·
              Live utilization{' '}
              <strong className="text-[var(--rupyo-text)] tabular-nums">{liveUtilizationPct}%</strong>.
            </p>
            <p className="text-[11px] text-[var(--rupyo-muted)]">
              Educational demo data · Not bureau-verified
            </p>
          </div>
        </div>

        <div className="pt-4 border-t border-[var(--rupyo-border)]">
          <div className="flex items-center justify-between text-xs text-[var(--rupyo-muted)] mb-2">
            <span>6-Month Trend</span>
            <span className="font-mono-tabular text-[var(--rupyo-text)] font-medium">
              {history[0].score} → {history[history.length - 1].score}
            </span>
          </div>
          <svg viewBox="0 0 300 96" className="w-full h-24 overflow-visible">
            {[24, 50, 76].map((gy) => (
              <line
                key={gy}
                x1="14"
                x2="286"
                y1={gy}
                y2={gy}
                stroke="var(--rupyo-border)"
                strokeWidth="0.75"
                strokeDasharray="3 4"
              />
            ))}
            <polyline
              fill="none"
              stroke="var(--rupyo-accent)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={svgPoints}
            />
            {history.map((pt, idx) => {
              const denom = Math.max(1, history.length - 1);
              const x = history.length === 1 ? 150 : 18 + (idx * 264) / denom;
              const y = 76 - ((pt.score - minScore) / Math.max(1, maxScore - minScore)) * 56;
              return (
                <g key={pt.month}>
                  <circle cx={x} cy={y} r="3" fill="var(--rupyo-surface)" stroke="var(--rupyo-accent)" strokeWidth="1.75" />
                  <text x={x} y="93" textAnchor="middle" fill="var(--rupyo-muted)" fontSize="10">
                    {pt.month}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </NeoCard>

      {/* Score Factors (clean hairline ledger) */}
      <section className="space-y-2.5">
        <h2 className="rupyo-label">Score Factors</h2>
        <div className="divide-y divide-[var(--rupyo-border)] border-y border-[var(--rupyo-border)]">
          {Object.values(report.factors).map((factor) => {
            const statusColor =
              factor.status === 'emerald'
                ? 'text-[var(--rupyo-success)]'
                : factor.status === 'amber'
                ? 'text-[var(--rupyo-amber)]'
                : 'text-[var(--rupyo-crimson)]';

            return (
              <div key={factor.label} className="py-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--rupyo-text)]">{factor.label}</p>
                  <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">{factor.impact}</p>
                </div>
                <span className={`text-sm font-mono-tabular font-semibold shrink-0 ${statusColor}`}>
                  {factor.value}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Credit Builder Programme (automatic read-only checklist) */}
      <NeoCard className="p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--rupyo-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">{t(state.language, 'creditBuilder')}</h2>
          </div>
          <span className="text-xs font-mono-tabular font-medium text-[var(--rupyo-success)]">
            {completedGoalsCount}/{state.creditBuilder.monthlyChecklist.length} done
          </span>
        </div>

        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          Goal: <strong className="text-[var(--rupyo-text)]">{state.creditBuilder.targetScore}</strong> · Keep card
          usage under{' '}
          <strong className="text-[var(--rupyo-text)]">{state.creditBuilder.utilizationTargetPct}%</strong>. Updated
          automatically from available account and simulated demonstration data.
        </p>

        <button
          type="button"
          onClick={() => openRoute({ view: 'credit-builder' })}
          className="w-full btn-secondary text-xs font-semibold"
        >
          Open Credit Builder Programme
        </button>

        <div className="divide-y divide-[var(--rupyo-border)]">
          {state.creditBuilder.monthlyChecklist.map((goal) => (
            <div
              key={goal.id}
              className="w-full py-3 flex items-start gap-3 text-left"
            >
              {goal.trackingUnavailable ? (
                <Circle className="w-4 h-4 text-[var(--rupyo-muted)]/60 shrink-0 mt-0.5" />
              ) : goal.completed ? (
                <CheckCircle2 className="w-4 h-4 text-[var(--rupyo-success)] shrink-0 mt-0.5" />
              ) : (
                <Circle className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <p
                  className={`text-xs font-medium ${
                    goal.trackingUnavailable
                      ? 'text-[var(--rupyo-muted)]'
                      : goal.completed
                      ? 'text-[var(--rupyo-text)]'
                      : 'text-[var(--rupyo-text-secondary)]'
                  }`}
                >
                  {simplifyCreditGoal(goal.title)}
                </p>
                {goal.statusNote && (
                  <p className="text-[11px] text-[var(--rupyo-muted)] mt-0.5">{goal.statusNote}</p>
                )}
              </div>
              <span
                className={`text-[11px] font-medium shrink-0 ${
                  goal.trackingUnavailable
                    ? 'text-[var(--rupyo-muted)]'
                    : goal.completed
                    ? 'text-[var(--rupyo-success)]'
                    : 'text-[var(--rupyo-muted)]'
                }`}
              >
                {goal.trackingUnavailable ? 'Unavailable' : goal.completed ? 'Done' : 'Pending'}
              </span>
            </div>
          ))}
        </div>
      </NeoCard>

      {/* Interactive Score Simulator (strictly isolated from stored demo score) */}
      <NeoCard className="p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="w-4 h-4 text-[var(--rupyo-accent)] shrink-0" />
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)] truncate">What-If Score Estimator</h2>
            <button
              type="button"
              onClick={() => setEstimatorInfoOpen((v) => !v)}
              aria-label="About What-If Score Estimator"
              aria-expanded={estimatorInfoOpen}
              className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--rupyo-muted)] hover:text-[var(--rupyo-accent)] shrink-0"
            >
              <Info className="w-3.5 h-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setPaydownAmount(0);
              setSimulateNewCard(false);
            }}
            className="text-xs text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] flex items-center gap-1 min-h-[36px] shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

        {estimatorInfoOpen && (
          <p className="text-xs text-[var(--rupyo-text-secondary)] p-3 rounded-xl neo-inset leading-relaxed">
            Explore how hypothetical financial decisions could affect your credit score. These are estimates for
            educational purposes and do not change your actual credit score.
          </p>
        )}

        <div className="grid grid-cols-3 gap-2 p-3 rounded-xl neo-inset text-center">
          <div>
            <p className="text-[11px] text-[var(--rupyo-muted)]">Current</p>
            <p className="text-base font-bold tabular-nums text-[var(--rupyo-text)]">{report.score}</p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--rupyo-muted)]">Estimated</p>
            <p className="text-base font-bold tabular-nums text-[var(--rupyo-accent)]">{projectedScore}</p>
          </div>
          <div>
            <p className="text-[11px] text-[var(--rupyo-muted)]">Difference</p>
            <p
              className={`text-base font-bold tabular-nums ${
                delta > 0
                  ? 'text-[var(--rupyo-success)]'
                  : delta < 0
                  ? 'text-[var(--rupyo-crimson)]'
                  : 'text-[var(--rupyo-muted)]'
              }`}
            >
              {delta > 0 ? `+${delta}` : delta}
            </p>
          </div>
        </div>

        <p className="text-[11px] text-[var(--rupyo-muted)]">
          Estimated demonstration value · Does not update your stored credit score.
        </p>

        <div className="space-y-2">
          <div className="flex justify-between text-xs">
            <span className="text-[var(--rupyo-text-secondary)]">Pay down card balances</span>
            <span className="font-mono-tabular font-semibold text-[var(--rupyo-accent)]">
              {formatINR(paydownAmount)}
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={Math.max(70000, Math.ceil(totalDue / 5000) * 5000)}
            step={5000}
            value={paydownAmount}
            onChange={(e) => setPaydownAmount(Number(e.target.value))}
            aria-label="Estimate impact of paying down credit card balances"
            className="w-full accent-[var(--rupyo-accent)]"
          />
          <div className="flex justify-between text-[10px] text-[var(--rupyo-muted)] tabular-nums">
            <span>{formatINR(0)}</span>
            <span>{formatINR(Math.max(70000, Math.ceil(totalDue / 5000) * 5000))}</span>
          </div>
        </div>

        <div className="flex items-center justify-between pt-1">
          <div>
            <p className="text-xs font-medium text-[var(--rupyo-text)]">Apply for a New Credit Card</p>
            <p className="text-[11px] text-[var(--rupyo-muted)]">Estimated hard-inquiry effect (-8 pts)</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={simulateNewCard}
            aria-label="Estimate applying for new credit card"
            onClick={() => setSimulateNewCard((v) => !v)}
            className={`min-w-[48px] min-h-[28px] p-1 rounded-full transition-colors flex items-center ${
              simulateNewCard ? 'bg-[var(--rupyo-amber)] justify-end' : 'bg-[var(--rupyo-border-strong)] justify-start'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-white shadow" />
          </button>
        </div>
      </NeoCard>

      <EmailReportModal
        open={pdfPreviewOpen}
        onClose={() => setPdfPreviewOpen(false)}
        docType="credit-report"
        bureau={report.bureau}
      />
    </div>
  );
};
