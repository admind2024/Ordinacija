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
    <div className={`flex flex-wrap items-end justify-between gap-x-4 gap-y-3 ${className}`}>
      <div className="min-w-0">
        {/* Na racunaru naslov stranice stoji u zaglavlju aplikacije; ovdje ostaje za telefon i citace ekrana. */}
        <h2 className="naslov-stranice md:sr-only">{title}</h2>
        {subtitle && <p className="text-sm md:text-[15px] text-gray-600 mt-1 md:mt-0">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
