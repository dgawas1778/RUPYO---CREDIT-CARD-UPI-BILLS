import React, { useMemo, useRef, useState } from 'react';
import { Award, CheckCircle2, Copy, Gift, Search, Sparkles, Wallet } from 'lucide-react';
import { BottomSheet } from '../../components/common/BottomSheet';
import { NeoCard } from '../../components/common/NeoCard';
import { useApp } from '../../context/AppContext';
import { REWARD_BANNER_URL } from '../../data/mockData';
import { BrandVoucher } from '../../types';
import { formatINR } from '../../utils/formatters';
import { t } from '../../utils/i18n';

const SPIN_SEGMENTS = [
  { label: '500 Coins', coins: 500, color: '#1F242D' },
  { label: '1,500 Coins', coins: 1500, color: '#132A20' },
  { label: '250 Coins', coins: 250, color: '#272017' },
  { label: '2,500 Coins', coins: 2500, color: '#1A242D' },
  { label: '750 Coins', coins: 750, color: '#221C29' },
  { label: '5,000 Jackpot', coins: 5000, color: '#163325' },
];

const VOUCHER_CATEGORIES = ['All', 'Shopping', 'Fitness', 'Dining', 'Travel', 'Entertainment'] as const;

export const RewardsScreen: React.FC = () => {
  const { state, spinWheel, claimScratchReward, redeemVoucher, redeemCashbackWallet, showToast } = useApp();

  const [gameMode, setGameMode] = useState<'spin' | 'scratch'>('spin');
  const [spinning, setSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [spinPrize, setSpinPrize] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const [scratchedPct, setScratchedPct] = useState(0);
  const [scratchRevealed, setScratchRevealed] = useState(!state.scratchAvailable);
  const scratchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);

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

    const sliceDeg = 360 / SPIN_SEGMENTS.length;
    const targetSliceCenter = res.chosenIdx * sliceDeg + sliceDeg / 2;
    const nextRot = rotation + 1440 + (360 - targetSliceCenter - (rotation % 360));
    setRotation(nextRot);

    setTimeout(() => {
      setSpinning(false);
      setSpinPrize(res.prize.label);
    }, 2600);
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
        void claimScratchReward();
      }
      return next;
    });
  };

  const handleInstantRevealScratch = () => {
    if (scratchRevealed || !state.scratchAvailable) return;
    setScratchRevealed(true);
    setScratchedPct(100);
    void claimScratchReward();
  };

  const selectedVoucherState = activeVoucher
    ? state.vouchers.find((v) => v.id === activeVoucher.id) || activeVoucher
    : null;

  return (
    <div className="px-4 pt-4 pb-28 space-y-5">
      {/* Hero Banner & Coin + Cashback Balance */}
      <div className="relative rounded-3xl overflow-hidden border border-[var(--rupyo-border)] bg-[#141417] text-[#F5F5F7]">
        <img
          src={REWARD_BANNER_URL}
          alt="RUPYO Member Rewards"
          referrerPolicy="no-referrer"
          className="w-full h-40 object-cover opacity-55"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0D0D0D] via-[#0D0D0D]/75 to-transparent p-5 flex flex-col justify-end">
          <p className="text-xs text-[#7BFF00] font-medium">
            Cashback on verified partners &amp; bills · 1:1 Coins on BBPS
          </p>
          <div className="flex items-end justify-between gap-2 mt-1">
            <div>
              <h1 className="text-3xl font-bold font-mono-tabular">
                {state.rewardsBalance.toLocaleString('en-IN')}
              </h1>
              <p className="text-xs text-[#A1A1AA]">
                RUPYO Coins ·{' '}
                <span className="text-[#7BFF00] font-mono-tabular">
                  {formatINR(state.cashbackBalance)} Cashback
                </span>
              </p>
            </div>
            <Award className="w-7 h-7 text-[#FFB800]" />
          </div>
        </div>
      </div>

      {/* Cashback Wallet Withdrawal Card */}
      <NeoCard className="p-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl neo-inset flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5 text-[var(--rupyo-accent)]" />
          </div>
          <div className="min-w-0">
            <p className="text-xs text-[var(--rupyo-muted)]">{t(state.language, 'cashbackWallet')}</p>
            <p className="text-lg font-bold font-mono-tabular text-[var(--rupyo-text)]">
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
          className="min-h-[44px] px-4 rounded-xl neo-button-volt text-xs font-semibold disabled:opacity-45 shrink-0"
        >
          {withdrawing ? 'Transferring...' : t(state.language, 'withdrawToBank')}
        </button>
      </NeoCard>

      {/* Gamified Rewards Toggle */}
      <NeoCard className="p-4 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[var(--rupyo-text)]">Member Bonus Games</h2>
            <p className="text-xs text-[var(--rupyo-muted)]">Earn bonus RUPYO Coins for brand vouchers</p>
          </div>
          <div className="flex p-1 rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)]">
            <button
              type="button"
              onClick={() => setGameMode('spin')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium ${
                gameMode === 'spin'
                  ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                  : 'text-[var(--rupyo-muted)]'
              }`}
            >
              Spin Wheel
            </button>
            <button
              type="button"
              onClick={() => setGameMode('scratch')}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-medium ${
                gameMode === 'scratch'
                  ? 'bg-[var(--rupyo-surface)] text-[var(--rupyo-accent)] shadow-sm'
                  : 'text-[var(--rupyo-muted)]'
              }`}
            >
              Scratch Card
            </button>
          </div>
        </div>

        {gameMode === 'spin' ? (
          <div className="flex flex-col items-center space-y-4 py-2">
            <div className="relative flex flex-col items-center">
              <div className="w-0 h-0 border-l-[8px] border-r-[8px] border-t-[14px] border-l-transparent border-r-transparent border-t-[#00E54F] z-10 -mb-2" />
              <div
                style={{
                  transform: `rotate(${rotation}deg)`,
                  transition: spinning ? 'transform 2.5s cubic-bezier(0.16, 1, 0.3, 1)' : 'none',
                }}
                className="w-52 h-52 rounded-full border-4 border-[var(--rupyo-border)] shadow-2xl overflow-hidden relative bg-[#16161A]"
              >
                <svg viewBox="0 0 200 200" className="w-full h-full">
                  {SPIN_SEGMENTS.map((seg, i) => {
                    const angle = (360 / SPIN_SEGMENTS.length) * i - 90;
                    const nextAngle = angle + 360 / SPIN_SEGMENTS.length;
                    const rad1 = (angle * Math.PI) / 180;
                    const rad2 = (nextAngle * Math.PI) / 180;
                    const x1 = 100 + 100 * Math.cos(rad1);
                    const y1 = 100 + 100 * Math.sin(rad1);
                    const x2 = 100 + 100 * Math.cos(rad2);
                    const y2 = 100 + 100 * Math.sin(rad2);
                    const midAngle = angle + 360 / SPIN_SEGMENTS.length / 2;
                    const midRad = (midAngle * Math.PI) / 180;
                    const tx = 100 + 62 * Math.cos(midRad);
                    const ty = 100 + 62 * Math.sin(midRad);
                    return (
                      <g key={seg.label}>
                        <path
                          d={`M 100 100 L ${x1} ${y1} A 100 100 0 0 1 ${x2} ${y2} Z`}
                          fill={seg.color}
                          stroke="#2C2C2C"
                          strokeWidth="1"
                        />
                        <text
                          x={tx}
                          y={ty}
                          fill="#F5F5F7"
                          fontSize="9"
                          fontWeight="600"
                          textAnchor="middle"
                          dominantBaseline="middle"
                          transform={`rotate(${midAngle + 90}, ${tx}, ${ty})`}
                        >
                          {seg.label}
                        </text>
                      </g>
                    );
                  })}
                  <circle cx="100" cy="100" r="18" fill="#0D0D0D" stroke="#00E54F" strokeWidth="2" />
                </svg>
              </div>
            </div>

            {spinPrize && (
              <p className="text-xs font-semibold text-[var(--rupyo-accent)]">
                Won {spinPrize}! Credited to your RUPYO Coins balance.
              </p>
            )}

            <button
              type="button"
              disabled={spinning || state.spinRemaining <= 0}
              onClick={() => void handleSpin()}
              className="w-full min-h-[48px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-45 flex items-center justify-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>
                {spinning
                  ? 'Spinning Wheel...'
                  : state.spinRemaining > 0
                  ? `Spin Now (${state.spinRemaining} left)`
                  : 'All Spins Claimed'}
              </span>
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative h-36 rounded-2xl overflow-hidden border border-[var(--rupyo-border)] bg-gradient-to-br from-[#172820] to-[#121215] text-[#F5F5F7] flex flex-col items-center justify-center text-center p-4 select-none">
              <Gift className="w-8 h-8 text-[#7BFF00] mb-1.5" />
              <p className="text-lg font-bold font-mono-tabular">+1,000 Bonus Coins</p>
              <p className="text-xs text-[#7BFF00]">
                {scratchRevealed ? 'Credited to your balance!' : 'Mystery Member Reward'}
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
                        ctx.font = '600 13px sans-serif';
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
                className="w-full min-h-[44px] rounded-xl bg-[var(--rupyo-inset)] border border-[var(--rupyo-border)] text-xs font-medium text-[var(--rupyo-text)]"
              >
                Tap to Reveal Reward ({scratchedPct}% scratched)
              </button>
            )}
          </div>
        )}
      </NeoCard>

      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-[var(--rupyo-text)]">Brand Vouchers</h2>
          <span className="text-xs text-[var(--rupyo-muted)]">{filteredVouchers.length} offers</span>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[var(--rupyo-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search Myntra, Cult.fit, Swiggy..."
            className="w-full min-h-[48px] pl-10 pr-4 rounded-xl bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] text-sm text-[var(--rupyo-text)] placeholder:text-[var(--rupyo-muted)] focus:outline-none focus:border-[var(--rupyo-accent)]"
          />
        </div>

        <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
          {VOUCHER_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(cat)}
              className={`shrink-0 min-h-[40px] px-3.5 rounded-xl text-xs font-medium border ${
                categoryFilter === cat
                  ? 'bg-[var(--rupyo-surface)] border-[var(--rupyo-accent)] text-[var(--rupyo-text)]'
                  : 'bg-[var(--rupyo-inset)] border-[var(--rupyo-border)] text-[var(--rupyo-muted)]'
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
              className="min-h-[44px] px-4 rounded-xl neo-button-volt text-xs font-semibold"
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
                className="p-4 rounded-2xl neo-card text-left flex flex-col justify-between gap-3 hover:border-[var(--rupyo-accent)] min-h-[146px]"
              >
                <div className="space-y-1">
                  <p className="text-[11px] text-[var(--rupyo-muted)]">{v.category}</p>
                  <p className="text-sm font-bold text-[var(--rupyo-text)]">{v.brand}</p>
                  <p className="text-xs text-[var(--rupyo-text-secondary)] line-clamp-2">{v.title}</p>
                </div>

                <div className="pt-2 border-t border-[var(--rupyo-border)] flex items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-[var(--rupyo-amber)]">{v.valueLabel}</span>
                  <span className="text-[11px] font-mono-tabular text-[var(--rupyo-accent)]">
                    {v.redeemed ? 'Unlocked' : `${v.coinCost.toLocaleString('en-IN')} C`}
                  </span>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>

      <BottomSheet
        open={!!selectedVoucherState}
        onClose={() => setActiveVoucher(null)}
        title={selectedVoucherState?.brand || 'Brand Voucher'}
        subtitle={selectedVoucherState?.title}
      >
        {selectedVoucherState && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl neo-inset flex items-center justify-between">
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
              <p className="text-xs font-semibold text-[var(--rupyo-text)]">Terms &amp; Conditions (MITC)</p>
              <p className="text-xs text-[var(--rupyo-muted)] leading-relaxed">{selectedVoucherState.terms}</p>
            </div>

            {selectedVoucherState.redeemed ? (
              <div className="p-4 rounded-2xl bg-[#00E54F]/10 border border-[#00E54F]/40 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[var(--rupyo-accent)]">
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
                className="w-full min-h-[50px] rounded-xl neo-button-volt font-semibold text-sm disabled:opacity-45"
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
