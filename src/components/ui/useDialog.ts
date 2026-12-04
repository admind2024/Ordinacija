import { useEffect, useRef } from 'react';

// Otvoreni dijalozi, od najstarijeg ka najnovijem. Tastaturu obrađuje samo posljednji,
// pa Escape zatvara gornji prozor, a ne sve odjednom.
const otvoreni: symbol[] = [];

// Posljednjih nekoliko fokusiranih elemenata. Polje sa autoFocus dobije fokus prije nego što se
// efekat ispod pokrene, pa se element koji je otvorio prozor mora naći u ovoj istoriji.
const istorijaFokusa: HTMLElement[] = [];
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', (e) => {
    if (!(e.target instanceof HTMLElement)) return;
    istorijaFokusa.push(e.target);
    if (istorijaFokusa.length > 8) istorijaFokusa.shift();
  });
}

const FOKUSABILNO =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), ' +
  'select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Ponašanje modalnog prozora za tastaturu i čitače ekrana:
 * fokus ulazi u prozor kad se otvori, Tab ostaje unutar njega, Escape ga zatvara
 * (ako je proslijeđen onClose), a po zatvaranju fokus se vraća na dugme koje ga je otvorilo.
 * Dok je ijedan prozor otvoren, stranica ispod se ne skroluje.
 *
 * Vraćeni ref ide na panel prozora, koji treba da ima tabIndex={-1}.
 */
export function useDialog<T extends HTMLElement>(open: boolean, onClose?: () => void) {
  const ref = useRef<T>(null);
  const zatvori = useRef(onClose);

  useEffect(() => {
    zatvori.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const panel = ref.current;
    if (!panel) return;

    const id = Symbol('dijalog');
    const aktivan = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Ako je fokus već u prozoru (autoFocus), vraćamo ga na posljednji element izvan prozora.
    const prethodniFokus =
      aktivan && panel.contains(aktivan)
        ? [...istorijaFokusa].reverse().find((el) => !panel.contains(el)) ?? null
        : aktivan;
    otvoreni.push(id);
    document.body.style.overflow = 'hidden';

    // Polje sa autoFocus je već unutra — ne diramo ga.
    if (!panel.contains(document.activeElement)) panel.focus({ preventScroll: true });

    function naTaster(e: KeyboardEvent) {
      if (otvoreni[otvoreni.length - 1] !== id || !panel) return;

      if (e.key === 'Escape') {
        zatvori.current?.();
        return;
      }
      if (e.key !== 'Tab') return;

      const stavke = Array.from(panel.querySelectorAll<HTMLElement>(FOKUSABILNO)).filter(
        (el) => el.getClientRects().length > 0,
      );
      if (stavke.length === 0) {
        e.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const prva = stavke[0];
      const posljednja = stavke[stavke.length - 1];
      const aktivan = document.activeElement;
      const izvan = !panel.contains(aktivan) || aktivan === panel;

      if (e.shiftKey && (izvan || aktivan === prva)) {
        e.preventDefault();
        posljednja.focus();
      } else if (!e.shiftKey && (izvan || aktivan === posljednja)) {
        e.preventDefault();
        prva.focus();
      }
    }

    document.addEventListener('keydown', naTaster);
    return () => {
      document.removeEventListener('keydown', naTaster);
      const i = otvoreni.indexOf(id);
      if (i !== -1) otvoreni.splice(i, 1);
      if (otvoreni.length === 0) document.body.style.overflow = '';
      if (prethodniFokus?.isConnected) prethodniFokus.focus({ preventScroll: true });
    };
  }, [open]);

  return ref;
}
