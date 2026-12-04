import type { ReactNode } from 'react';

interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Dugmad stranice. Na uskom ekranu prelaze ispod naslova umjesto da izlaze van ekrana. */
  actions?: ReactNode;
  className?: string;
}

/** Naslov stranice sa podnaslovom i radnjama. */
export default function PageHeader({ title, subtitle, actions, className = 'mb-6' }: PageHeaderProps) {
  return (
    <div className={`flex flex-wrap items-start justify-between gap-x-4 gap-y-3 ${className}`}>
      <div className="min-w-0">
        <h2 className="text-xl md:text-2xl font-bold text-gray-900">{title}</h2>
        {subtitle && <p className="text-sm text-gray-500 mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
