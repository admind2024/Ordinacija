import { useId, useSyncExternalStore } from 'react';
import Button from './Button';
import { useDialog } from './useDialog';
import { odgovori, pretplati, trenutni } from './dijalozi';

/** Iscrtava dijaloge koje traže potvrdi() i obavijesti(). Stoji jednom, u korijenu aplikacije. */
export default function DijaloziHost() {
  const z = useSyncExternalStore(pretplati, trenutni, () => null);
  const panel = useDialog<HTMLDivElement>(!!z, z ? () => odgovori(z.id, false) : undefined);
  const naslovId = useId();
  const opisId = useId();

  if (!z) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-4 safe-bottom">
      <div className="absolute inset-0 bg-black/50" onClick={() => odgovori(z.id, false)} aria-hidden="true" />
      <div
        ref={panel}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={naslovId}
        aria-describedby={z.opis ? opisId : undefined}
        tabIndex={-1}
        className="relative w-full max-w-sm bg-surface rounded-xl shadow-xl p-5 focus:outline-none"
      >
        {/* key: svaki novi zahtjev iznova postavlja početni fokus */}
        <div key={z.id}>
          <h2 id={naslovId} className="text-base font-semibold text-gray-900 whitespace-pre-line break-words">
            {z.naslov}
          </h2>
          {z.opis && (
            <p id={opisId} className="mt-2 text-sm text-gray-600 whitespace-pre-line break-words">
              {z.opis}
            </p>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            {z.vrsta === 'potvrda' && (
              <Button variant="secondary" autoFocus={z.opasno} onClick={() => odgovori(z.id, false)}>
                {z.odustani}
              </Button>
            )}
            <Button
              variant={z.opasno ? 'danger' : 'primary'}
              autoFocus={!z.opasno}
              onClick={() => odgovori(z.id, true)}
            >
              {z.potvrdi}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
