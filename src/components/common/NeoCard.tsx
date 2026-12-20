import React from 'react';

interface NeoCardProps {
  children: React.ReactNode;
  className?: string;
  onClick?: () => void;
  inset?: boolean;
}

export const NeoCard: React.FC<NeoCardProps> = ({ children, className = '', onClick, inset = false }) => {
  const baseClass = inset ? 'neo-inset' : 'neo-card';
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${baseClass} rounded-[14px] text-left w-full transition-colors duration-150 active:scale-[0.99] focus-visible:outline-2 focus-visible:outline-[var(--rupyo-accent)] focus-visible:outline-offset-2 ${className}`}
      >
        {children}
      </button>
    );
  }
  return <div className={`${baseClass} rounded-[14px] ${className}`}>{children}</div>;
};
