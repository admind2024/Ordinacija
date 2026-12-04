import type { ReactNode } from 'react';

export type BadgeTon = 'neutral' | 'brand' | 'success' | 'warning' | 'danger' | 'info';

// Parovi podloga + tekst dolaze iz statusnih tokena u index.css.
const tonovi: Record<BadgeTon, string> = {
  neutral: 'bg-neutral-surface text-neutral-ink',
  brand: 'bg-primary-100 text-primary-700',
  success: 'bg-success-surface text-success-ink',
  warning: 'bg-warning-surface text-warning-ink',
  danger: 'bg-danger-surface text-danger-ink',
  info: 'bg-info-surface text-info-ink',
};

interface BadgeProps {
  ton?: BadgeTon;
  children: ReactNode;
  className?: string;
}

/** Oznaka statusa. Boja nikad nije jedini nosilac znacenja — tekst uvijek kaze status. */
export default function Badge({ ton = 'neutral', children, className = '' }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full whitespace-nowrap
        ${tonovi[ton]} ${className}`}
    >
      {children}
    </span>
  );
}
