import type { ReactNode } from 'react';

type Ton = 'bez' | 'teal' | 'zelena' | 'zuta' | 'crvena';

const PODLOGA: Record<Ton, string> = {
  bez: '',
  teal: 'bg-[radial-gradient(120%_90%_at_100%_100%,var(--color-primary-100),var(--color-primary-50)_45%,var(--color-surface))]',
  zelena: 'bg-[radial-gradient(120%_90%_at_100%_100%,var(--color-success-surface),color-mix(in_oklab,var(--color-success-surface)_45%,var(--color-surface))_50%,var(--color-surface))]',
  zuta: 'bg-[radial-gradient(120%_90%_at_100%_100%,var(--color-warning-surface),color-mix(in_oklab,var(--color-warning-surface)_45%,var(--color-surface))_50%,var(--color-surface))]',
  crvena: 'bg-[radial-gradient(120%_90%_at_100%_100%,var(--color-danger-surface),color-mix(in_oklab,var(--color-danger-surface)_45%,var(--color-surface))_55%,var(--color-surface))]',
};

interface StatProps {
  naslov: string;
  vrijednost: ReactNode;
  /** Sitnija jedinica uz broj (€, %, kom). */
  jedinica?: string;
  opis?: ReactNode;
  ton?: Ton;
  ikona?: ReactNode;
  className?: string;
}

/** Pločica sa jednim brojem, kao na Početnoj: naslov, krupan broj, kratak opis. */
export default function Stat({ naslov, vrijednost, jedinica, opis, ton = 'bez', ikona, className = '' }: StatProps) {
  return (
    <div className={`kartica min-w-0 px-4 py-3.5 md:px-[18px] md:py-4 ${PODLOGA[ton]} ${className}`}>
      <p className="flex items-center gap-1.5 text-[13px] font-semibold text-gray-900">
        {ikona && <span className="text-gray-600 shrink-0" aria-hidden="true">{ikona}</span>}
        <span className="truncate">{naslov}</span>
      </p>
      <p className="text-2xl md:text-[1.75rem] font-semibold tracking-[-0.02em] leading-[1.15] tabular-nums text-gray-900 mt-1 truncate">
        {vrijednost}
        {jedinica && <span className="text-sm font-medium tracking-normal text-gray-600 ms-1">{jedinica}</span>}
      </p>
      {opis && <p className="text-[13px] leading-snug text-gray-600 mt-0.5 line-clamp-2">{opis}</p>}
    </div>
  );
}
