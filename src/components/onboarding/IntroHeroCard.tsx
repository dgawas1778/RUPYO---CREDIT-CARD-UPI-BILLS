import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Wifi } from 'lucide-react';
import { RUPYO_APP_ICON_URL } from '../../data/mockData';

interface IntroHeroCardProps {
  activeSlideIndex: number;
}

/**
 * Floating obsidian & champagne-gold metallic credit card visual
 * for the RUPYO introductory screen. Uses compositor-only transforms
 * and subtle specular sheen while respecting reduced-motion preferences.
 */
export const IntroHeroCard: React.FC<IntroHeroCardProps> = ({ activeSlideIndex }) => {
  const prefersReducedMotion = useReducedMotion();

  // Subtle restrained angle shift per slide so the visual feels connected to the carousel
  const slideTilt = [
    { rotateX: 8, rotateY: -9, rotateZ: -3.5 },
    { rotateX: 5, rotateY: 6, rotateZ: -1.5 },
    { rotateX: 10, rotateY: -5, rotateZ: -4.5 },
  ][activeSlideIndex % 3];

  return (
    <div
      className="relative mx-auto w-full max-w-[300px] sm:max-w-[316px] h-[196px] sm:h-[208px] flex items-center justify-center select-none"
      style={{ perspective: '1200px' }}
      aria-hidden="true"
    >
      {/* Ambient champagne-gold halo (restrained & grounded) */}
      <div
        className="pointer-events-none absolute -inset-x-8 -inset-y-6 rounded-full opacity-45 blur-3xl"
        style={{
          background:
            'radial-gradient(ellipse at 50% 48%, rgba(214, 194, 138, 0.24) 0%, rgba(168, 142, 78, 0.08) 42%, transparent 72%)',
        }}
      />

      {/* Soft grounded shadow beneath the floating card */}
      <div
        className="pointer-events-none absolute bottom-1 w-[78%] h-7 rounded-full blur-xl opacity-75"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(0, 0, 0, 0.92) 0%, rgba(0, 0, 0, 0.35) 55%, transparent 75%)',
        }}
      />

      {/* Subtle layered secondary card peek for quiet depth */}
      <div
        className="absolute w-[88%] h-[156px] sm:h-[164px] rounded-[20px] border border-[#D6C28A]/18 bg-gradient-to-br from-[#1C1B18] via-[#131210] to-[#0C0C0B] shadow-2xl"
        style={{
          transform: 'translate3d(10px, -10px, -36px) rotateZ(4.5deg) scale(0.95)',
        }}
      />

      {/* Primary floating metallic card */}
      <motion.div
        animate={
          prefersReducedMotion
            ? { rotateX: 0, rotateY: 0, rotateZ: -2, y: 0 }
            : {
                rotateX: slideTilt.rotateX,
                rotateY: slideTilt.rotateY,
                rotateZ: slideTilt.rotateZ,
                y: 0,
              }
        }
        transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-[92%] aspect-[1.586/1] rounded-[20px] intro-card-float"
        style={{ transformStyle: 'preserve-3d' }}
      >
        <div
          className="relative w-full h-full rounded-[20px] overflow-hidden p-5 flex flex-col justify-between border border-[#D6C28A]/38 shadow-[0_24px_48px_rgba(0,0,0,0.68),0_1px_0_rgba(244,230,188,0.28)_inset]"
          style={{
            background:
              'linear-gradient(138deg, #27241F 0%, #161513 38%, #0E0E0D 68%, #211D16 100%)',
          }}
        >
          {/* Fine brushed metal micro-texture */}
          <div
            className="pointer-events-none absolute inset-0 opacity-[0.07]"
            style={{
              backgroundImage:
                'repeating-linear-gradient(90deg, rgba(255,255,255,0.4) 0px, rgba(255,255,255,0.4) 1px, transparent 1px, transparent 3px)',
            }}
          />

          {/* Subtle champagne-gold diagonal reflection sweep */}
          <div className="pointer-events-none absolute inset-0 intro-card-sheen" />

          {/* Delicate rim highlight along top-left corner */}
          <div
            className="pointer-events-none absolute inset-0 rounded-[20px]"
            style={{
              background:
                'linear-gradient(125deg, rgba(242,226,181,0.22) 0%, transparent 28%, transparent 76%, rgba(214,194,138,0.16) 100%)',
            }}
          />

          {/* Top row: Brand mark + contactless wave */}
          <div className="relative z-10 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-6 h-6 rounded-[7px] overflow-hidden border border-[#D6C28A]/35 bg-black shrink-0">
                <img
                  src={RUPYO_APP_ICON_URL}
                  alt=""
                  className="w-full h-full object-cover"
                />
              </div>
              <span className="font-editorial text-[14px] tracking-[0.2em] text-[#EDE3C4]">
                RUPYO
              </span>
            </div>
            <Wifi
              className="w-4 h-4 text-[#D6C28A]/70 rotate-90"
              strokeWidth={1.6}
            />
          </div>

          {/* Middle row: Brushed champagne EMV chip */}
          <div className="relative z-10 flex items-center justify-between">
            <svg
              width="34"
              height="25"
              viewBox="0 0 34 25"
              fill="none"
              className="opacity-95"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="rupyo-chip-gold" x1="0" y1="0" x2="34" y2="25" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#EFE1B6" />
                  <stop offset="48%" stopColor="#D1BA7D" />
                  <stop offset="100%" stopColor="#9E874B" />
                </linearGradient>
              </defs>
              <rect x="0.75" y="0.75" width="32.5" height="23.5" rx="4.5" fill="url(#rupyo-chip-gold)" stroke="rgba(255,250,235,0.45)" strokeWidth="0.75" />
              <line x1="11.5" y1="1" x2="11.5" y2="24" stroke="rgba(28,24,14,0.38)" strokeWidth="0.9" />
              <line x1="22.5" y1="1" x2="22.5" y2="24" stroke="rgba(28,24,14,0.38)" strokeWidth="0.9" />
              <line x1="1" y1="9" x2="11.5" y2="9" stroke="rgba(28,24,14,0.38)" strokeWidth="0.9" />
              <line x1="1" y1="16" x2="11.5" y2="16" stroke="rgba(28,24,14,0.38)" strokeWidth="0.9" />
              <line x1="22.5" y1="9" x2="33" y2="9" stroke="rgba(28,24,14,0.38)" strokeWidth="0.9" />
              <line x1="22.5" y1="16" x2="33" y2="16" stroke="rgba(28,24,14,0.38)" strokeWidth="0.9" />
              <rect x="11.5" y="7" width="11" height="11" rx="2" fill="none" stroke="rgba(28,24,14,0.3)" strokeWidth="0.85" />
            </svg>

            <span className="text-[9.5px] uppercase tracking-[0.24em] text-[#D6C28A]/70 font-medium">
              Private
            </span>
          </div>

          {/* Bottom row: Masked digits + quiet tier label */}
          <div className="relative z-10 flex items-end justify-between gap-2">
            <p className="font-mono-tabular text-[12px] tracking-[0.2em] text-[#E6E2D8]/85">
              •••• &nbsp;•••• &nbsp;4829
            </p>
            <span className="text-[9px] uppercase tracking-[0.18em] text-[#A29E95] font-medium">
              Metal
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
