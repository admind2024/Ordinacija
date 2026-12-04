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
    // Na telefonu stoji iznad donje navigacije, ako je ima (--donja-navigacija, vidi index.css).
    <div
      role="status"
      className="fixed z-30 inset-x-3 bottom-[calc(var(--donja-navigacija,0px)+env(safe-area-inset-bottom)+0.5rem)]
        md:inset-x-auto md:right-6 md:bottom-6 md:w-96 pointer-events-none"
    >
      {prikazi && (
        <div className="pointer-events-auto flex items-center gap-2 sm:gap-3 bg-surface border border-border rounded-xl shadow-lg py-2.5 pl-4 pr-2">
          <RefreshCw size={18} className="hidden sm:block shrink-0 text-primary-700" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-gray-900">Dostupna je nova verzija</p>
            {/* Na telefonu traka ostaje u jednom redu, da ne prekrije sadržaj ispod sebe. */}
            <p className="hidden sm:block mt-0.5 text-sm text-gray-600">Sačuvaj započeti unos, pa osvježi stranicu.</p>
          </div>
          <Button size="sm" className="shrink-0" onClick={() => window.location.reload()}>
            Osvježi
          </Button>
          <IconButton size="sm" className="shrink-0" aria-label="Zatvori obavještenje" onClick={() => setSakrivena(true)}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </div>
      )}
    </div>
  );
}
