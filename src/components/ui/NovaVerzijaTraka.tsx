import { useState, useSyncExternalStore } from 'react';
import { RefreshCw, X } from 'lucide-react';
import Button from './Button';
import IconButton from './IconButton';
import { imaNovuVerziju, pretplati } from '../../lib/novaVerzija';

// Stranice koje otvaraju pacijenti preko linka — njima obavještenje o verziji ne treba.
const JAVNE_RUTE = /^\/(anketa|p|potvrda)\//;

/**
 * Javlja da je objavljena nova verzija aplikacije i nudi osvježavanje.
 * Stoji jednom, u korijenu aplikacije. Stranicu nikad ne osvježava sama.
 */
export default function NovaVerzijaTraka() {
  const dostupna = useSyncExternalStore(pretplati, imaNovuVerziju, () => false);
  const [sakrivena, setSakrivena] = useState(false);
  const prikazi = dostupna && !sakrivena && !JAVNE_RUTE.test(window.location.pathname);

  return (
    // Region postoji i dok je prazan, da čitač ekrana najavi tekst kad se pojavi.
    // Na telefonu stoji iznad donje navigacije.
    <div
      role="status"
      className="fixed z-30 inset-x-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))]
        md:inset-x-auto md:right-6 md:bottom-6 md:w-96 pointer-events-none"
    >
      {prikazi && (
        <div className="pointer-events-auto flex items-start gap-3 bg-surface border border-border rounded-xl shadow-lg p-3 pl-4">
          <RefreshCw size={18} className="mt-0.5 shrink-0 text-primary-700" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-gray-900">Dostupna je nova verzija</p>
            <p className="mt-0.5 text-sm text-gray-600">Sačuvaj započeti unos, pa osvježi stranicu.</p>
            <Button size="sm" className="mt-2.5" onClick={() => window.location.reload()}>
              Osvježi
            </Button>
          </div>
          <IconButton size="sm" aria-label="Zatvori obavještenje" onClick={() => setSakrivena(true)}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
      )}
    </div>
  );
}
