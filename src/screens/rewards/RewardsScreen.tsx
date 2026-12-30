import React, { useMemo, useRef, useState } from 'react';
import { Award, BadgePercent, CheckCircle2, ChevronRight, Copy, Gift, Search, Sparkles, Wallet } from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';
import { BrandVoucher } from '../../types';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';

import { REWARD_PROBABILITY_TABLE } from '../../../shared/financeCatalog';

const WHEEL_COLORS = ['#1C1B19', '#2A251B', '#181818', '#26221B', '#1F1E1B', '#2C261B', '#23201A', '#332C1D'];

const VOUCHER_CATEGORIES = ['All', 'Shopping', 'Fitness', 'Dining', 'Travel', 'Entertainment'] as const;

export const RewardsScreen: React.FC = () => {
  const { state, spinWheel, claimScratchReward, redeemVoucher, redeemCashbackWallet, showToast } = useApp();

  const [bonusSheetOpen, setBonusSheetOpen] = useState(false);
  const [gameMode, setGameMode] = useState<'spin' | 'scratch'>('spin');
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [spinPrize, setSpinPrize] = useState<{ label: string; coins: number } | null>(null);
  const [scratchResult, setScratchResult] = useState<{ label: string; coins: number } | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const [scratchedPct, setScratchedPct] = useState(0);
  const [scratchRevealed, setScratchRevealed] = useState(!state.scratchAvailable);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

  const wheelSegments = (state.wheelSegments && state.wheelSegments.length > 0
    ? state.wheelSegments
    : REWARD_PROBABILITY_TABLE
  ).map((seg, i) => ({
    ...seg,
    shortLabel: seg.coins === 0 ? 'Try Again' : `${seg.coins} C`,
    color: WHEEL_COLORS[i % WHEEL_COLORS.length],
  }));

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<(typeof VOUCHER_CATEGORIES)[number]>('All');
  const [activeVoucher, setActiveVoucher] = useState<BrandVoucher | null>(null);

  const filteredVouchers = useMemo(() => {
    return state.vouchers.filter((v) => {
      const catOk = categoryFilter === 'All' || v.category === categoryFilter;
      const q = searchQuery.trim().toLowerCase();
      const qOk = !q || v.brand.toLowerCase().includes(q) || v.title.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [state.vouchers, categoryFilter, searchQuery]);

  const handleSpin = async () => {
    if (spinning || state.spinRemaining <= 0) return;
    setSpinning(true);
    setSpinPrize(null);
    const res = await spinWheel();
    if (!res) {
      setSpinning(false);
      return;
    }

    const sliceDeg = 360 / wheelSegments.length;
    const targetSliceCenter = res.chosenIdx * sliceDeg + sliceDeg / 2;
    const nextRot = rotation + 1440 + (360 - targetSliceCenter - (rotation % 360));
    setRotation(nextRot);

    setTimeout(() => {
      setSpinning(false);
      setSpinPrize({ label: res.prize.label, coins: res.prize.coins });
    }, 2600);
  };

  const revealScratchOutcome = async () => {
    const res = await claimScratchReward();
    if (res) {
      setScratchResult({ label: res.label, coins: res.coins });
    }
  };

  const handleScratchMove = (clientX: number, clientY: number) => {
    if (!isDrawingRef.current || scratchRevealed || !state.scratchAvailable) return;
    const canvas = scratchCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    ctx.fill();

    setScratchedPct((prev) => {
      const next = Math.min(100, prev + 7);
      if (next >= 55 && !scratchRevealed) {
        setScratchRevealed(true);
        void revealScratchOutcome();
      }
      return next;
    });
  };

  const handleInstantRevealScratch = () => {
    if (scratchRevealed || !state.scratchAvailable) return;
    setScratchRevealed(true);
    setScratchedPct(100);
    void revealScratchOutcome();
  };

  const selectedVoucherState = activeVoucher
    ? state.vouchers.find((v) => v.id === activeVoucher.id) || activeVoucher
    : null;

  const monthlyCapPct =
    state.cashbackOptimiser.monthlyCap > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              ((state.cashbackOptimiser.monthlyCap - state.cashbackOptimiser.remainingCap) /
                state.cashbackOptimiser.monthlyCap) *
                100
            )
          )
        )
      : 0;
  const bonusAvailableCount = state.spinRemaining + (state.scratchAvailable ? 1 : 0);

  return (
    <div className="px-5 pt-6 pb-28 space-y-6">
      <div>
        <h1 className="font-editorial text-[26px] text-[var(--rupyo-text)] leading-tight">Rewards</h1>
        <p className="text-xs text-[var(--rupyo-muted)] mt-0.5">Cashback, coins, and member offers</p>
      </div>

      {/* 1. Rewards Overview (Coins + Cashback Wallet) */}
      <NeoCard className="p-5 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="rupyo-label">RUPYO Coins</p>
            <p className="text-[34px] font-semibold font-mono-tabular text-[var(--rupyo-text)] leading-[1.08] tracking-[-0.025em] mt-1">
              {state.rewardsBalance.toLocaleString('en-IN')}
            </p>
            <p className="text-xs text-[var(--rupyo-muted)] mt-1">Redeem for curated brand vouchers below</p>
          </div>
          <div className="w-10 h-10 rounded-full neo-inset flex items-center justify-center shrink-0">
            <Award className="w-[18px] h-[18px] text-[var(--rupyo-accent)]" strokeWidth={1.65} />
          </div>
        </div>

        <div className="pt-4 border-t border-[var(--rupyo-border)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-full neo-inset flex items-center justify-center shrink-0">
              <Wallet className="w-4 h-4 text-[var(--rupyo-success)]" strokeWidth={1.65} />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-[var(--rupyo-muted)]">{t(state.language, 'cashbackWallet')}</p>
              <p className="text-base font-semibold font-mono-tabular text-[var(--rupyo-success)]">
                {formatINR(state.cashbackBalance)}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={withdrawing || state.cashbackBalance <= 0}
            onClick={async () => {
              setWithdrawing(true);
              try {
                await redeemCashbackWallet();
              } finally {
                setWithdrawing(false);
              }
            }}
            className="min-h-[40px] px-4 btn-primary text-xs font-semibold disabled:opacity-45 shrink-0"
          >
            {withdrawing ? 'Transferring...' : t(state.language, 'withdrawToBank')}
          </button>
        </div>
      </NeoCard>

      {/* 2. Earn Rewards — Monthly Cashback Progress */}
      <NeoCard className="p-4 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BadgePercent className="w-4 h-4 text-[var(--rupyo-accent)]" />
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">
              {t(state.language, 'cashbackOptimiser')}
            </h2>
          </div>
          <span className="text-xs font-mono-tabular font-medium text-[var(--rupyo-accent)]">
            ₹{state.cashbackOptimiser.remainingCap} left
          </span>
        </div>
        <div className="h-1.5 rounded-full bg-[var(--rupyo-inset)] overflow-hidden">
          <div
            className="h-full rounded-full bg-[var(--rupyo-accent)] transition-all duration-300"
            style={{ width: `${monthlyCapPct}%` }}
          />
        </div>
        <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">
          {state.language === 'hi'
            ? state.cashbackOptimiser.guardMessageHi
            : state.cashbackOptimiser.guardMessage}
        </p>
      </NeoCard>

      {state.coinRewardSummary && (
        <NeoCard className="p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">
              {t(state.language, 'dailyCoinCap')}
            </h2>
            <span className="text-xs font-mono-tabular text-[var(--rupyo-accent)]">
              {state.coinRewardSummary.dailyEarned}/{state.coinRewardSummary.dailyCap}
            </span>
          </div>
          <div className="h-1.5 rounded-full bg-[var(--rupyo-inset)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--rupyo-accent)] transition-all duration-300"
              style={{
                width: `${Math.min(
                  100,
                  Math.round(
                    (state.coinRewardSummary.dailyEarned / Math.max(1, state.coinRewardSummary.dailyCap)) * 100
                  )
                )}%`,
              }}
            />
          </div>
          <div className="flex items-center justify-between text-[11px] text-[var(--rupyo-muted)] tabular-nums">
            <span>
              {t(state.language, 'monthlyCoinCap')}: {state.coinRewardSummary.monthlyEarned}/
              {state.coinRewardSummary.monthlyCap}
            </span>
            <span>
              {state.coinRewardSummary.monthlyRemaining} {t(state.language, 'coinsRemaining')}
            </span>
          </div>
          <p className="text-[11px] text-[var(--rupyo-muted)] leading-relaxed">
            {t(state.language, 'rewardOddsNote')}
          </p>
          {state.coinRewardSummary.recentLedger.length > 0 && (
            <div className="pt-2 border-t border-[var(--rupyo-border)] space-y-2">
              <p className="text-[11px] font-medium text-[var(--rupyo-muted)]">
                {t(state.language, 'recentCoinActivity')}
              </p>
              {state.coinRewardSummary.recentLedger.slice(0, 4).map((entry) => (
                <div key={entry.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--rupyo-text-secondary)] truncate">{entry.description}</span>
                  <span
                    className={`font-mono-tabular font-medium shrink-0 ${
                      entry.direction === 'debit'
                        ? 'text-[var(--rupyo-crimson)]'
                        : entry.coins > 0
                        ? 'text-[var(--rupyo-success)]'
                        : 'text-[var(--rupyo-muted)]'
                    }`}
                  >
                    {entry.direction === 'debit' ? `-${entry.coins}` : `+${entry.coins}`} C
                  </span>
                </div>
              ))}
            </div>
          )}
        </NeoCard>
      )}

      {/* 3. Compact Member Bonus Row (Opens Spin Wheel & Scratch Card in BottomSheet) */}
      <button
        type="button"
        onClick={() => setBonusSheetOpen(true)}
        className="w-full p-4 rounded-[14px] neo-card flex items-center justify-between gap-3 text-left hover:border-[var(--rupyo-border-strong)] transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[var(--rupyo-accent-bg)] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4 text-[var(--rupyo-accent)]" strokeWidth={1.65} />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--rupyo-text)]">Member Bonus</p>
            <p className="text-xs text-[var(--rupyo-muted)] truncate">
              {state.spinRemaining > 0 ? '1 daily spin ready' : 'Daily spin used'} ·{' '}
              {state.scratchAvailable ? '1 daily scratch card ready' : 'Daily card used'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={`text-xs font-medium ${
              bonusAvailableCount > 0 ? 'text-[var(--rupyo-accent)]' : 'text-[var(--rupyo-muted)]'
            }`}
          >
            {bonusAvailableCount > 0 ? 'Open' : 'View'}
          </span>
          <ChevronRight className="w-4 h-4 text-[var(--rupyo-muted)]" />
        </div>
      </button>

      {/* 4. Redeem Rewards — Brand Vouchers */}
      <section className="space-y-3.5">
        <div className="flex items-center justify-between">
          <h2 className="rupyo-label">Brand Vouchers</h2>
          <span className="text-xs text-[var(--rupyo-muted)] tabular-nums">{filteredVouchers.length} offers</span>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[var(--rupyo-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Myntra, Cult.fit, Swiggy..."
            className="rupyo-input pl-10 pr-4 bg-[var(--rupyo-surface)]"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {VOUCHER_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`shrink-0 min-h-[38px] px-3.5 rounded-xl text-xs font-medium border transition-colors ${
                categoryFilter === cat
                  ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                  : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)] hover:text-[var(--rupyo-text)]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {filteredVouchers.length === 0 ? (
          <NeoCard className="p-6 text-center space-y-3">
            <p className="text-sm font-semibold text-[var(--rupyo-text)]">No vouchers match your search</p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setCategoryFilter('All');
              }}
              className="min-h-[44px] px-4 btn-primary text-xs font-semibold"
            >
              Show All Vouchers
            </button>
          </NeoCard>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {filteredVouchers.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => setActiveVoucher(v)}
                className="p-4 rounded-[16px] neo-card text-left flex flex-col justify-between gap-3 hover:border-[var(--rupyo-border-strong)] active:scale-[0.985] transition-all min-h-[146px]"
              >
                <div className="space-y-1">
                  <p className="text-[10.5px] uppercase tracking-[0.06em] text-[var(--rupyo-muted)]">{v.category}</p>
                  <p className="text-sm font-semibold text-[var(--rupyo-text)]">{v.brand}</p>
                  <p className="text-xs text-[var(--rupyo-text-secondary)] line-clamp-2">{v.title}</p>
                </div>

                <div className="pt-2.5 border-t border-[var(--rupyo-border)] flex items-center justify-between gap-1">
                  <span className="text-xs font-medium text-[var(--rupyo-text)]">{v.valueLabel}</span>
                  <span
                    className={`text-[11px] font-mono-tabular font-medium ${
                      v.redeemed ? 'text-[var(--rupyo-success)]' : 'text-[var(--rupyo-accent)]'
                    }`}
                  >
                    {v.redeemed ? 'Unlocked' : `${v.coinCost.toLocaleString('en-IN')} C`}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Member Bonus BottomSheet (Existing Spin Wheel & Scratch Card preserved) */}
      <BottomSheet
        open={bonusSheetOpen}
        onClose={() => {
          scratchCanvasRef.current = null;
          setBonusSheetOpen(false);
        }}
        title="Member Bonus"
        subtitle="Earn bonus RUPYO Coins to redeem on vouchers"
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
            <button
              type="button"
              onClick={() => {
                scratchCanvasRef.current = null;
                setGameMode('spin');
              }}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                gameMode === 'spin'
                  ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                  : 'text-[var(--rupyo-muted)]'
              }`}
            >
              Spin Wheel ({state.spinRemaining})
            </button>
            <button
              type="button"
              onClick={() => {
                scratchCanvasRef.current = null;
                setGameMode('scratch');
              }}
              className={`min-h-[40px] rounded-lg text-xs font-semibold transition-colors ${
                gameMode === 'scratch'
                  ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                  : 'text-[var(--rupyo-muted)]'
              }`}
            >
              Scratch Card
            </button>
          </div>

          {gameMode === 'spin' ? (
            <div className="flex flex-col items-center space-y-4 py-1">
              <div className="relative flex flex-col items-center">
                <div className="w-0 h-0 border-l-[8px] border-r-[8px] border-t-[14px] border-l-transparent border-r-transparent border-t-[#D6C28A] z-10 -mb-2" />
                <div
                  style={{
                    transform: `rotate(${rotation}deg)`,
                    transition: spinning ? 'transform 2.5s cubic-bezier(0.16, 1, 0.3, 1)' : 'none',
                  }}
                  className="w-52 h-52 rounded-full border-4 border-[var(--rupyo-border)] shadow-xl overflow-hidden relative bg-[var(--rupyo-inset)]"
                >
                  <svg viewBox="0 0 200 200" className="w-full h-full">
                    {wheelSegments.map((seg, i) => {
                      const angle = (360 / wheelSegments.length) * i - 90;
                      const nextAngle = angle + 360 / wheelSegments.length;
                      const rad1 = (angle * Math.PI) / 180;
                      const rad2 = (nextAngle * Math.PI) / 180;
                      const x1 = 100 + 100 * Math.cos(rad1);
                      const y1 = 100 + 100 * Math.sin(rad1);
                      const x2 = 100 + 100 * Math.cos(rad2);
                      const y2 = 100 + 100 * Math.sin(rad2);
                      const midAngle = angle + 360 / wheelSegments.length / 2;
                      const midRad = (midAngle * Math.PI) / 180;
                      const tx = 100 + 64 * Math.cos(midRad);
                      const ty = 100 + 64 * Math.sin(midRad);
                      return (
                        <g key={seg.id || seg.label}>
                          <path
                            d={`M 100 100 L ${x1} ${y1} A 100 100 0 0 1 ${x2} ${y2} Z`}
                            fill={seg.color}
                            stroke="#3A352A"
                            strokeWidth="1"
                          />
                          <text
                            x={tx}
                            y={ty}
                            fill={seg.coins === 0 ? '#A5A097' : '#F5F3EF'}
                            fontSize="8.5"
                            fontWeight="600"
                            textAnchor="middle"
                            dominantBaseline="middle"
                            transform={`rotate(${midAngle + 90}, ${tx}, ${ty})`}
                          >
                            {seg.shortLabel}
                          </text>
                        </g>
                      );
                    })}
                    <circle cx="100" cy="100" r="18" fill="var(--rupyo-shell)" stroke="var(--rupyo-accent)" strokeWidth="2" />
                  </svg>
                </div>
              </div>

              {spinPrize && (
                <p
                  className={`text-xs font-semibold text-center ${
                    spinPrize.coins > 0 ? 'text-[var(--rupyo-success)]' : 'text-[var(--rupyo-muted)]'
                  }`}
                >
                  {spinPrize.coins > 0
                    ? `Won ${spinPrize.label}! Credited to your RUPYO Coins balance.`
                    : 'Better luck next time. Come back tomorrow for your next spin.'}
                </p>
              )}

              <p className="text-[11px] text-[var(--rupyo-muted)] text-center">
                Limit: 1 spin per day · Rewards up to 500 coins (odds include Better Luck Next Time).
              </p>

              <button
                type="button"
                disabled={spinning || state.spinRemaining <= 0}
                onClick={() => void handleSpin()}
                className="w-full btn-primary font-semibold text-sm disabled:opacity-45 flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {spinning
                    ? 'Spinning Wheel...'
                    : state.spinRemaining > 0
                    ? 'Spin Daily Wheel (1 left)'
                    : 'Daily Spin Used — Try Tomorrow'}
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative h-36 rounded-2xl overflow-hidden border border-[#3C372D] bg-gradient-to-br from-[#262219] to-[#141310] text-[#F5F3EF] flex flex-col items-center justify-center text-center p-4 select-none">
                <Gift className="w-8 h-8 text-[#D6C28A] mb-1.5" strokeWidth={1.5} />
                <p className="text-lg font-semibold font-mono-tabular">
                  {scratchResult
                    ? scratchResult.coins > 0
                      ? `+${scratchResult.coins} Coins`
                      : 'Better Luck Next Time'
                    : state.scratchAvailable
                    ? 'Daily Scratch Card'
                    : 'Claimed for Today'}
                </p>
                <p className="text-xs text-[#D6C28A]">
                  {scratchResult
                    ? scratchResult.coins > 0
                      ? 'Credited to your RUPYO Coins balance'
                      : 'Try again tomorrow for another chance'
                    : scratchRevealed
                    ? 'Come back tomorrow for your next card'
                    : 'Reveal up to 500 RUPYO Coins'}
                </p>

                {!scratchRevealed && state.scratchAvailable && (
                  <canvas
                    ref={(node) => {
                      if (node && !scratchCanvasRef.current) {
                        scratchCanvasRef.current = node;
                        node.width = node.offsetWidth || 340;
                        node.height = node.offsetHeight || 144;
                        const ctx = node.getContext('2d');
                        if (ctx) {
                          ctx.fillStyle = '#25252B';
                          ctx.fillRect(0, 0, node.width, node.height);
                          ctx.fillStyle = '#A1A1AA';
                          ctx.font = '600 13px Inter, sans-serif';
                          ctx.textAlign = 'center';
                          ctx.fillText('Scratch here to reveal reward', node.width / 2, node.height / 2);
                        }
                      }
                    }}
                    onMouseDown={() => {
                      isDrawingRef.current = true;
                    }}
                    onMouseUp={() => {
                      isDrawingRef.current = false;
                    }}
                    onMouseMove={(e) => handleScratchMove(e.clientX, e.clientY)}
                    onTouchStart={() => {
                      isDrawingRef.current = true;
                    }}
                    onTouchEnd={() => {
                      isDrawingRef.current = false;
                    }}
                    onTouchMove={(e) => {
                      const touch = e.touches[0];
                      if (touch) handleScratchMove(touch.clientX, touch.clientY);
                    }}
                    className="absolute inset-0 w-full h-full cursor-pointer touch-none"
                  />
                )}
              </div>

              {!scratchRevealed && state.scratchAvailable && (
                <button
                  type="button"
                  onClick={handleInstantRevealScratch}
                  className="w-full btn-secondary text-xs"
                >
                  Tap to Reveal Reward ({scratchedPct}% scratched)
                </button>
              )}
            </div>
          )}
        </div>
      </BottomSheet>

      <BottomSheet
        open={!!selectedVoucherState}
        onClose={() => setActiveVoucher(null)}
        title={selectedVoucherState?.brand || 'Brand Voucher'}
        subtitle={selectedVoucherState?.title}
      >
        {selectedVoucherState && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl neo-inset flex items-center justify-between">
              <div>
                <p className="text-xs text-[var(--rupyo-muted)]">Benefit Value</p>
                <p className="text-xl font-bold text-[var(--rupyo-amber)]">{selectedVoucherState.valueLabel}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-[var(--rupyo-muted)]">Cost</p>
                <p className="text-base font-bold font-mono-tabular text-[var(--rupyo-accent)]">
                  {selectedVoucherState.coinCost.toLocaleString('en-IN')} Coins
                </p>
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-[var(--rupyo-text)]">Terms &amp; Conditions</p>
              <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">{selectedVoucherState.terms}</p>
            </div>

            {selectedVoucherState.redeemed ? (
              <div className="p-4 rounded-xl bg-[var(--rupyo-success-bg)] border border-[var(--rupyo-success)]/30 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--rupyo-success)]">
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Promo Code Unlocked</span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-base font-mono-tabular font-bold text-[var(--rupyo-text)]">
                    {selectedVoucherState.promoCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(selectedVoucherState.promoCode);
                      showToast('Promo code copied', 'emerald');
                    }}
                    className="min-h-[40px] px-3 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)] flex items-center gap-1.5"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={state.rewardsBalance < selectedVoucherState.coinCost}
                onClick={() => void redeemVoucher(selectedVoucherState.id)}
                className="w-full btn-primary font-semibold text-sm disabled:opacity-45"
              >
                {state.rewardsBalance < selectedVoucherState.coinCost
                  ? `Need ${(selectedVoucherState.coinCost - state.rewardsBalance).toLocaleString('en-IN')} more Coins`
                  : `Redeem for ${selectedVoucherState.coinCost.toLocaleString('en-IN')} Coins`}
              </button>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
};
