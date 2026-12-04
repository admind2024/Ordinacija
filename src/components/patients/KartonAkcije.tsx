import { useEffect, useRef, useState } from 'react';
import { FileArchive, FileDown, Loader2, Mail, MoreHorizontal, Printer } from 'lucide-react';
import { useCalendar } from '../../contexts/CalendarContext';
import { posaljiKartonEmailom, preuzmiKartonZip, stampajKarton } from '../../lib/kartonIzvoz';
import type { Patient } from '../../types';

// Meni "Karton" u zaglavlju kartona: štampa (PDF), ZIP sa dokumentima, slanje emailom.
export default function KartonAkcije({ patient }: { patient: Patient }) {
  const { aktivnaJedinica } = useCalendar();
  const [otvoren, setOtvoren] = useState(false);
  const [radi, setRadi] = useState('');
  const [poruka, setPoruka] = useState('');
  const [potvrdaEmail, setPotvrdaEmail] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!otvoren) return;
    const zatvori = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOtvoren(false); setPotvrdaEmail(false); } };
    document.addEventListener('mousedown', zatvori);
    return () => document.removeEventListener('mousedown', zatvori);
  }, [otvoren]);

  async function izvrsi(naziv: string, fn: () => Promise<unknown>, uspjeh?: string) {
    setRadi(naziv);
    setPoruka('');
    try {
      await fn();
      if (uspjeh) setPoruka(uspjeh);
      else setOtvoren(false);
    } catch (e) {
      setPoruka(e instanceof Error ? e.message : 'Nije uspjelo.');
    } finally {
      setRadi('');
      setPotvrdaEmail(false);
    }
  }

  const stavka = 'w-full flex items-center gap-2.5 px-3 py-2 text-sm text-left text-gray-700 hover:bg-gray-50 rounded-md disabled:opacity-50';

  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOtvoren(!otvoren)} aria-expanded={otvoren} aria-haspopup="menu"
        className="inline-flex items-center justify-center gap-2 min-h-10 px-4 text-sm font-medium rounded-xl border border-border bg-white text-gray-900 hover:bg-gray-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
        <MoreHorizontal size={15} aria-hidden="true" /> Karton
      </button>
      {otvoren && (
        <div role="menu" className="absolute end-0 mt-1.5 w-72 max-w-[calc(100vw-2rem)] bg-white border border-border rounded-xl shadow-lg p-1 z-30 text-gray-800">
          <button role="menuitem" className={stavka} disabled={!!radi} onClick={() => void izvrsi('stampa', () => stampajKarton(patient, aktivnaJedinica))}>
            <Printer size={15} /> Štampaj karton / sačuvaj PDF
          </button>
          <button role="menuitem" className={stavka} disabled={!!radi} onClick={() => void izvrsi('zip', () => preuzmiKartonZip(patient, aktivnaJedinica, setRadi))}>
            <FileArchive size={15} /> Preuzmi ZIP (karton i dokumenti)
          </button>
          {potvrdaEmail ? (
            <div className="px-3 py-2 text-sm space-y-2">
              <p className="text-gray-700">Poslati karton na {patient.email}?</p>
              <div className="flex gap-2">
                <button className="px-3 py-1 rounded-md bg-primary-700 text-white text-sm" onClick={() => void izvrsi('email', () => posaljiKartonEmailom(patient, aktivnaJedinica), `Karton je poslat na ${patient.email}.`)}>Pošalji</button>
                <button className="px-3 py-1 rounded-md text-gray-600 text-sm hover:bg-gray-100" onClick={() => setPotvrdaEmail(false)}>Ne</button>
              </div>
            </div>
          ) : (
            <button role="menuitem" className={stavka} disabled={!!radi || !patient.email} title={patient.email ? undefined : 'Upišite email u karton'} onClick={() => setPotvrdaEmail(true)}>
              <Mail size={15} /> Pošalji karton pacijentu{!patient.email && <span className="text-xs text-gray-500 ms-auto">nema emaila</span>}
            </button>
          )}
          {(radi || poruka) && (
            <p className="px-3 py-2 text-xs text-gray-600 border-t border-border mt-1 flex items-center gap-2" role="status">
              {radi && <Loader2 size={13} className="animate-spin" />}{radi && radi !== 'stampa' && radi !== 'zip' && radi !== 'email' ? radi : radi ? 'Pripremam…' : poruka}
            </p>
          )}
          <p className="px-3 pt-1 pb-2 text-xs text-gray-500 flex items-center gap-1"><FileDown size={12} /> Sve akcije se bilježe u logu.</p>
        </div>
      )}
    </div>
  );
}
