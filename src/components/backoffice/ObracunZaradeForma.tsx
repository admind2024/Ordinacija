import { useState } from 'react';
import { format, startOfMonth } from 'date-fns';
import { Trash2 } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { potvrdi } from '../ui/dijalozi';
import { eur } from '../../lib/nabavka';
import { obrisiPravilo, opisPravila, sacuvajPravilo, zaradaPoPravilu, type PraviloZarade } from '../../lib/zarade';
import { SIMBOL } from '../../lib/brend';
import type { Doctor } from '../../types';

interface Props {
  osoba: Doctor;
  pravila: PraviloZarade[]; // sva pravila ove osobe, najnovije prvo
  primjer: { prihod: number; termini: number; naziv: string }; // za pregled obračuna
  onClose: () => void;
  onSacuvano: () => void;
}

const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl bg-white text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-focus';
const broj = (v: string) => Math.max(0, Number(v.replace(',', '.')) || 0);

/** Podešavanje kako se računa zarada jedne osobe. Dijelovi se sabiraju; prazno = 0. */
export default function ObracunZaradeForma({ osoba, pravila, primjer, onClose, onSacuvano }: Props) {
  const trenutno = pravila[0] || null;
  const [fiksno, setFiksno] = useState(trenutno ? String(trenutno.fiksno || '') : '');
  const [procenat, setProcenat] = useState(trenutno ? String(trenutno.procenat || '') : '');
  const [poTerminu, setPoTerminu] = useState(trenutno ? String(trenutno.po_terminu || '') : '');
  const [vaziOd, setVaziOd] = useState(format(startOfMonth(new Date()), 'yyyy-MM-dd'));
  const [napomena, setNapomena] = useState(trenutno?.napomena || '');
  const [greska, setGreska] = useState('');
  const [cuva, setCuva] = useState(false);

  const nacrt: PraviloZarade = {
    id: '', doctor_id: osoba.id, vazi_od: vaziOd, fiksno: broj(fiksno), procenat: Math.min(100, broj(procenat)), po_terminu: broj(poTerminu), napomena: null,
  };
  const ime = `${osoba.titula || ''} ${osoba.ime} ${osoba.prezime}`.trim();

  async function sacuvaj() {
    if (broj(procenat) > 100) { setGreska('Procenat ne može biti veći od 100.'); return; }
    if (!vaziOd) { setGreska('Upišite od kada pravilo važi.'); return; }
    setCuva(true); setGreska('');
    try {
      await sacuvajPravilo({ ...nacrt, napomena: napomena.trim() || null });
      onSacuvano();
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Obračun nije sačuvan.');
      setCuva(false);
    }
  }

  async function obrisi(p: PraviloZarade) {
    if (!(await potvrdi('Obrisati ovo pravilo?', { opis: `Pravilo od ${format(new Date(p.vazi_od), 'dd.MM.yyyy.')} više se neće koristiti u obračunu.`, potvrdi: 'Obriši', opasno: true }))) return;
    try { await obrisiPravilo(p.id); onSacuvano(); } catch (e) { setGreska(e instanceof Error ? e.message : 'Pravilo nije obrisano.'); }
  }

  const unos = (naziv: string, opis: string, vrijednost: string, set: (v: string) => void, jedinica: string) => (
    <label className="text-sm block">
      <span className="block text-gray-900 font-medium">{naziv}</span>
      <span className="block text-xs text-gray-600 mb-1">{opis}</span>
      <span className="relative block">
        <input value={vrijednost} onChange={(e) => set(e.target.value)} inputMode="decimal" placeholder="0" className={`${POLJE} pe-12`} />
        <span className="absolute end-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true">{jedinica}</span>
      </span>
    </label>
  );

  return (
    <Modal isOpen onClose={onClose} title={`Obračun zarade — ${ime}`} size="md">
      <div className="space-y-5">
        <p className="text-sm text-gray-600">Upišite samo dijelove koji važe; ostali ostaju 0. Zarada je njihov zbir.</p>
        <div className="grid sm:grid-cols-3 gap-3">
          {unos('Fiksno', 'iznos mjesečno', fiksno, setFiksno, SIMBOL)}
          {unos('Procenat', 'od prihoda njenih termina', procenat, setProcenat, '%')}
          {unos('Po terminu', 'za svaki završen termin', poTerminu, setPoTerminu, SIMBOL)}
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm block">
            <span className="block text-gray-900 font-medium mb-1">Važi od</span>
            <input type="date" value={vaziOd} onChange={(e) => setVaziOd(e.target.value)} className={POLJE} />
            <span className="block text-xs text-gray-600 mt-1">Raniji mjeseci ostaju po starom pravilu.</span>
          </label>
          <label className="text-sm block">
            <span className="block text-gray-900 font-medium mb-1">Napomena</span>
            <input value={napomena} onChange={(e) => setNapomena(e.target.value)} placeholder="npr. ugovor od 1.3." className={POLJE} />
          </label>
        </div>

        <div className="rounded-xl bg-primary-50 px-4 py-3 text-sm">
          <p className="text-gray-700">
            Po ovom pravilu, za {primjer.naziv} ({primjer.termini} završenih termina, prihod {eur(primjer.prihod)}):
          </p>
          <p className="mt-1 text-lg font-semibold tabular-nums text-gray-900">{eur(zaradaPoPravilu(nacrt, primjer.prihod, primjer.termini))}</p>
        </div>

        {pravila.length > 0 && (
          <div className="text-sm">
            <p className="font-medium text-gray-900 mb-1.5">Dosadašnja pravila</p>
            <ul className="divide-y divide-border rounded-xl border border-border">
              {pravila.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="tabular-nums text-gray-600 whitespace-nowrap">od {format(new Date(p.vazi_od), 'dd.MM.yyyy.')}</span>
                  <span className="flex-1 min-w-0 truncate text-gray-900">{opisPravila(p, eur)}</span>
                  <button type="button" onClick={() => void obrisi(p)} aria-label={`Obriši pravilo od ${p.vazi_od}`}
                    className="p-1.5 rounded-lg text-gray-500 hover:text-danger hover:bg-danger-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                    <Trash2 size={15} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {greska && <p className="text-sm text-danger" role="alert">{greska}</p>}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>Odustani</Button>
          <Button onClick={() => void sacuvaj()} loading={cuva}>Sačuvaj obračun</Button>
        </div>
      </div>
    </Modal>
  );
}
