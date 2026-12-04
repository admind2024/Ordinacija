import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

interface EmptyStateProps {
  icon: LucideIcon;
  /** Sta je ovo mjesto i kako se puni. */
  children: ReactNode;
  /** Jedna radnja koja vodi dalje (obicno Button). */
  action?: ReactNode;
  className?: string;
}

/** Prazno stanje liste ili tabele: ikona, jedna recenica i po potrebi sljedeci korak. */
export default function EmptyState({ icon: Icon, children, action, className = '' }: EmptyStateProps) {
  return (
    <div className={`text-center py-12 border border-dashed border-border rounded-xl ${className}`}>
      <Icon className="mx-auto text-gray-300 mb-2" size={32} aria-hidden="true" />
      <p className="text-sm text-gray-500">{children}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
