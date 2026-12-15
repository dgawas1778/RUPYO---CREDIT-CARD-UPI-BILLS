import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  Download,
  FileText,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';
import { BureauName } from '../../types';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';

const BUREAUS: BureauName[] = ['CIBIL', 'Experian', 'Equifax', 'CRIF High Mark'];

export const ScoreScreen: React.FC = () => {
  const { state, goBack, setSelectedBureau, toggleCreditBuilderGoal, showToast } = useApp();

  const report = state.bureauReports[state.selectedBureau];
  const [paydownAmount, setPaydownAmount] = useState(0);
  const [simulateNewCard, setSimulateNewCard] = useState(false);
  const [pdfPreviewOpen, setPdfPreviewOpen] = useState(false);

  const utilizationBoost = Math.round((paydownAmount / 10000) * 3);
  const inquiryPenalty = simulateNewCard ? -8 : 0;
  const projectedScore = Math.min(900, Math.max(300, report.score + utilizationBoost + inquiryPenalty));
  const delta = projectedScore - report.score;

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
    <div className="px-4 pt-4 pb-28 space-y-5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={goBack}
            aria-label="Back to dashboard"
            className="min-w-[48px] min-h-[48px] -ml-2 flex items-center justify-center rounded-xl text-[var(--rupyo-text)] hover:bg-[var(--rupyo-surface-hover)]"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-lg font-bold text-[var(--rupyo-text)]">Credit Score Hub</h1>
            <p className="text-xs text-[var(--rupyo-muted)]">Updated {report.lastUpdated}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setPdfPreviewOpen(true)}
          className="min-h-[44px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center gap-1.5"
        >
          <Download className="w-3.5 h-3.5 text-[var(--rupyo-accent)]" />
          <span>Report PDF</span>
        </button>
      </div>

      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
        {BUREAUS.map((b) => (
          <button
            key={b}
            type="button"
            onClick={() => setSelectedBureau(b)}
            className={`min-h-[40px] px-1 rounded-lg text-[11px] font-semibold truncate transition-colors ${
              state.selectedBureau === b
                ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                : 'text-[var(--rupyo-muted)]'
            }`}
          >
            {b === 'CRIF High Mark' ? 'CRIF' : b}
          </button>
        ))}
      </div>

      <NeoCard className="p-5 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
            <svg className="w-32 h-32 -rotate-90" viewBox="0 0 130 130">
              <circle cx="65" cy="65" r="56" fill="none" stroke="var(--rupyo-border)" strokeWidth="9" />
              <circle
                cx="65"
                cy="65"
                r="56"
                fill="none"
                stroke={projectedScore >= 750 ? '#00E54F' : '#FFB800'}
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - progress)}
                className="transition-all duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-3xl font-bold font-mono-tabular text-[var(--rupyo-text)]">{projectedScore}</span>
              <span className="text-[11px] text-[var(--rupyo-accent)] font-medium">
                {delta !== 0 ? `${delta > 0 ? '+' : ''}${delta} Projected` : report.rating}
              </span>
            </div>
          </div>

          <div className="space-y-1.5 flex-1">
            <p className="text-xs text-[var(--rupyo-muted)]">{report.bureau} Range (300–900)</p>
            <h2 className="text-base font-bold text-[var(--rupyo-text)]">
              {projectedScore >= 750 ? '750+ Elite Eligibility' : 'Credit Builder Range'}
            </h2>
            <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
              Verified bureau score: <strong className="text-[var(--rupyo-text)]">{report.score}</strong> · Live
              utilization: <strong className="text-[var(--rupyo-text)]">{liveUtilizationPct}%</strong>.
            </p>
          </div>
        </div>

        <div className="pt-2 border-t border-[var(--rupyo-border)]">
          <div className="flex items-center justify-between text-xs text-[var(--rupyo-muted)] mb-2">
            <span>6-Month Trend</span>
            <span className="font-mono-tabular text-[var(--rupyo-accent)] font-medium">
              {history[0].score} → {history[history.length - 1].score}
            </span>
          </div>
          <svg viewBox="0 0 300 96" className="w-full h-24 overflow-visible">
            <polyline
              fill="none"
              stroke="#00E54F"
              strokeWidth="2.5"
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
                  <circle cx={x} cy={y} r="3.5" fill="var(--rupyo-surface)" stroke="#00E54F" strokeWidth="2" />
                  <text x={x} y="93" textAnchor="middle" fill="var(--rupyo-muted)" fontSize="10">
                    {pt.month}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </NeoCard>

      {/* Credit Builder Programme (Interactive Action Plan & Educational Tracker) */}
      <NeoCard className="p-4 space-y-3 border-[#00E54F]/30">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--rupyo-accent)]" />
            <h2 className="text-sm font-bold text-[var(--rupyo-text)]">{t(state.language, 'creditBuilder')}</h2>
          </div>
          <span className="text-xs font-mono-tabular text-[var(--rupyo-accent)]">
            {completedGoalsCount}/{state.creditBuilder.monthlyChecklist.length} done
          </span>
        </div>

        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          Target score: <strong className="text-[var(--rupyo-text)]">{state.creditBuilder.targetScore}</strong> ·
          Recommended utilization under{' '}
          <strong className="text-[var(--rupyo-text)]">{state.creditBuilder.utilizationTargetPct}%</strong>. Completing
          monthly habits builds verified payment history.
        </p>

        <div className="space-y-2">
          {state.creditBuilder.monthlyChecklist.map((goal) => (
            <button
              key={goal.id}
              type="button"
              onClick={() => void toggleCreditBuilderGoal(goal.id)}
              className="w-full p-3 rounded-xl neo-inset flex items-center gap-3 text-left hover:border hover:border-[var(--rupyo-accent)]"
            >
              {goal.completed ? (
                <CheckCircle2 className="w-4 h-4 text-[#00E54F] shrink-0" />
              ) : (
                <Circle className="w-4 h-4 text-[var(--rupyo-muted)] shrink-0" />
              )}
              <span
                className={`text-xs font-medium ${
                  goal.completed ? 'text-[var(--rupyo-text)] line-through opacity-75' : 'text-[var(--rupyo-text)]'
                }`}
              >
                {goal.title}
              </span>
            </button>
          ))}
        </div>
      </NeoCard>

      {/* Interactive Score Simulator (clearly separated from verified bureau score) */}
      <NeoCard className="p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[var(--rupyo-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">What-If Score Estimator</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setPaydownAmount(0);
              setSimulateNewCard(false);
            }}
            className="text-xs text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)] flex items-center gap-1 min-h-[36px]"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Reset</span>
          </button>
        </div>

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
            max={70000}
            step={5000}
            value={paydownAmount}
            onChange={(e) => setPaydownAmount(Number(e.target.value))}
            aria-label="Estimate impact of paying down credit card balances"
            className="w-full accent-[#00E54F]"
          />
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
              simulateNewCard ? 'bg-[#FFB800] justify-end' : 'bg-[var(--rupyo-border)] justify-start'
            }`}
          >
            <span className="w-5 h-5 rounded-full bg-white shadow" />
          </button>
        </div>
      </NeoCard>

      <section className="space-y-2.5">
        <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Score Factors ({report.bureau})</h2>
        <div className="grid grid-cols-1 gap-2.5">
          {Object.values(report.factors).map((factor) => {
            const statusColor =
              factor.status === 'emerald'
                ? 'text-[var(--rupyo-accent)]'
                : factor.status === 'amber'
                ? 'text-[var(--rupyo-amber)]'
                : 'text-[var(--rupyo-crimson)]';

            return (
              <NeoCard key={factor.label} className="p-3.5 flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-[var(--rupyo-text)]">{factor.label}</p>
                  <p className="text-xs text-[var(--rupyo-muted)]">{factor.impact}</p>
                </div>
                <span className={`text-sm font-mono-tabular font-semibold ${statusColor}`}>{factor.value}</span>
              </NeoCard>
            );
          })}
        </div>
      </section>

      <BottomSheet
        open={pdfPreviewOpen}
        onClose={() => setPdfPreviewOpen(false)}
        title={`${report.bureau} Credit Summary`}
        subtitle={`PAN ${state.userProfile.pan} · Member Copy`}
      >
        <div className="space-y-4">
          <div className="p-4 rounded-2xl neo-inset space-y-2 text-xs">
            <div className="flex items-center gap-2 text-[var(--rupyo-text)] font-semibold">
              <FileText className="w-4 h-4 text-[var(--rupyo-accent)]" />
              <span>RUPYO_{report.bureau}_Credit_Summary.pdf</span>
            </div>
            <p className="text-[var(--rupyo-muted)]">
              Holder: {state.userProfile.fullName} · Score: {report.score}/900 ({report.rating})
            </p>
            <p className="text-[var(--rupyo-muted)]">
              Utilization: {report.factors.creditUtilization.value} · On-time record:{' '}
              {report.factors.paymentHistory.value}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setPdfPreviewOpen(false);
              showToast(`Exported ${report.bureau} credit summary`, 'emerald');
            }}
            className="w-full min-h-[48px] rounded-xl neo-button-volt font-semibold text-sm flex items-center justify-center gap-2"
          >
            <Download className="w-4 h-4" />
            <span>Download Credit Summary</span>
          </button>
        </div>
      </BottomSheet>
    </div>
  );
};
