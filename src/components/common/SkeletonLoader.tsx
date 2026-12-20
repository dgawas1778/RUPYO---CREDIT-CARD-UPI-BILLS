import React from 'react';

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = 'h-4 w-full' }) => (
  <div className={`skeleton-shimmer rounded-xl ${className}`} aria-hidden="true" />
);

export const SkeletonCardList: React.FC<{ count?: number }> = ({ count = 3 }) => (
  <div className="space-y-3" aria-busy="true" aria-label="Loading content">
    {Array.from({ length: count }).map((_, idx) => (
      <div key={idx} className="p-4 rounded-[14px] bg-[var(--rupyo-surface)] border border-[var(--rupyo-border)] space-y-2.5">
        <div className="flex items-center justify-between">
          <SkeletonBlock className="h-4 w-1/2" />
          <SkeletonBlock className="h-4 w-16" />
        </div>
        <SkeletonBlock className="h-3 w-3/4" />
      </div>
    ))}
  </div>
);
