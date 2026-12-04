import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useOutletContext } from 'react-router-dom';

/**
 * Glavne radnje stranice (npr. "Novi pacijent"). Na računaru stoje u zaglavlju uz naslov stranice,
 * na telefonu ostaju na mjestu gdje je komponenta upisana (zaglavlje je tamo tanka traka).
 */
export default function GlavnaRadnja({ children, className = '' }: { children: ReactNode; className?: string }) {
  const kontekst = useOutletContext<{ akcijeCilj: HTMLElement | null } | undefined>();
  const cilj = kontekst?.akcijeCilj ?? null;
  return (
    <>
      <div className={`flex items-center gap-2 ${cilj ? 'md:hidden' : ''} ${className}`}>{children}</div>
      {cilj && createPortal(<div className="hidden md:flex items-center gap-2">{children}</div>, cilj)}
    </>
  );
}
