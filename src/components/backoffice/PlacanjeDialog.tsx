import { useEffect, useState } from 'react';
import { format } from 'date-fns';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import {
  NACINI_PLACANJA, eur, otvoreno, platiDobavljacu, platiFakturu, r2,
  type Dobavljac, type RezultatPausalnog, type UlaznaFaktura,
} from '../../lib/nabavka';
import { VALUTA } from '../../lib/brend';

// Plaćanje dobavljaču, dva načina (kao u ConcertPOS-u):
//  - jedna faktura: iznos ne smije preći otvoreni dug te fakture
//  - paušalno: iznos se raspoređuje na najstarije otvorene fakture, višak postaje avans

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onPlaceno: (poruka: string) => void;
  faktura?: UlaznaFaktura | null;            // plaćanje jedne fakture
  dobavljac?: Dobavljac | null;              // paušalno plaćanje
  dugDobavljaca?: number;                    // ukupan otvoreni dug (za paušalno)
}

export default function PlacanjeDialog({ isOpen, onClose, onPlaceno, faktura, dobavljac, dugDobavljaca = 0 }: Props) {
  const max = faktura ? otvoreno(faktura) : null;
  const [iznos, setIznos] = useState('');
  const [datum, setDatum] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [nacin, setNacin] = useState<string>('Virman');
  const [referenca, setReferenca] = useState('');
  const [napomena, setNapomena] = useState('');
  const [cuva, setCuva] = useState(false);
  const [greska, setGreska] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setIznos(String(faktura ? otvoreno(faktura) : r2(dugDobavljaca) || ''));
    setDatum(format(new Date(), 'yyyy-MM-dd'));
    setNacin(faktura?.nacin_placanja === 'Gotovina' ? 'Gotovina' : 'Virman');
    setReferenca('');
    setNapomena('');
    setGreska('');
  }, [isOpen, faktura, dugDobavljaca]);

  const broj = Number(String(iznos).replace(',', '.')) || 0;
  const visak = !faktura ? Math.max(r2(broj - dugDobavljaca), 0) : 0;

  async function sacuvaj() {
    setGreska('');
    if (broj <= 0) return setGreska('Upišite iznos veći od nule.');
    if (max !== null && broj > max + 0.004) return setGreska(`Iznos je veći od otvorenog duga na fakturi (${eur(max)}).`);
    setCuva(true);
    try {
      const podaci = { iznos: broj, datum, nacin, referenca, napomena };
      if (faktura) {
        await platiFakturu(faktura.id, podaci);
        onPlaceno(`Plaćeno ${eur(broj)} na fakturu ${faktura.broj_fakture}.`);
      } else if (dobavljac) {
        const r: RezultatPausalnog = await platiDobavljacu(dobavljac.id, podaci);
        const dijelovi = [`Plaćeno ${eur(broj)} dobavljaču ${dobavljac.naziv}.`];
        if (r.rasporedjeno.length) dijelovi.push(`Zatvoreno/umanjeno faktura: ${r.rasporedjeno.length}.`);
        if (Number(r.avans) > 0) dijelovi.push(`Avans ${eur(Number(r.avans))} — faktura još nije upisana.`);
        dijelovi.push(`Preostali dug: ${eur(Number(r.dug_poslije))}.`);
        onPlaceno(dijelovi.join(' '));
      }
      onClose();
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Plaćanje nije sačuvano.');
    } finally {
      setCuva(false);
    }
  }

  const naslov = faktura ? `Plaćanje fakture ${faktura.broj_fakture}` : `Plaćanje dobavljaču ${dobavljac?.naziv || ''}`;

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={naslov} size="sm">
      <div className="space-y-4">
        <div className="rounded-lg bg-gray-50 px-4 py-3 text-sm">
          {faktura ? (
            <>
              <div className="flex justify-between"><span className="text-gray-600">Ukupno na fakturi</span><span className="tabular-nums">{eur(faktura.ukupno)}</span></div>
              <div className="flex justify-between"><span className="text-gray-600">Već plaćeno</span><span className="tabular-nums">{eur(faktura.placeno)}</span></div>
              <div className="flex justify-between font-medium mt-1"><span>Otvoreno</span><span className="tabular-nums">{eur(max || 0)}</span></div>
            </>
          ) : (
            <>
              <div className="flex justify-between font-medium"><span>Ukupan dug prema dobavljaču</span><span className="tabular-nums">{eur(dugDobavljaca)}</span></div>
              <p className="text-gray-500 mt-1">Iznos se raspoređuje na najstarije neplaćene fakture.</p>
            </>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="text-sm col-span-2 sm:col-span-1">
            <span className="block text-gray-700 font-medium mb-1">Iznos ({VALUTA})</span>
            <input inputMode="decimal" value={iznos} onChange={(e) => setIznos(e.target.value)} autoFocus
              className="w-full px-3 py-2 border border-border rounded-lg tabular-nums focus:outline-none focus:ring-2 focus:ring-primary-500" />
          </label>
          <label className="text-sm col-span-2 sm:col-span-1">
            <span className="block text-gray-700 font-medium mb-1">Datum</span>
            <input type="date" value={datum} onChange={(e) => setDatum(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500" />
          </label>
          <label className="text-sm col-span-2 sm:col-span-1">
            <span className="block text-gray-700 font-medium mb-1">Način</span>
            <select value={nacin} onChange={(e) => setNacin(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-primary-500">
              {NACINI_PLACANJA.map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
          <label className="text-sm col-span-2 sm:col-span-1">
            <span className="block text-gray-700 font-medium mb-1">Izvod / poziv na broj</span>
            <input value={referenca} onChange={(e) => setReferenca(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500" />
          </label>
          <label className="text-sm col-span-2">
            <span className="block text-gray-700 font-medium mb-1">Napomena</span>
            <input value={napomena} onChange={(e) => setNapomena(e.target.value)}
              className="w-full px-3 py-2 border border-border rounded-lg focus:outline-none focus:ring-2 focus:ring-primary-500" />
          </label>
        </div>

        {!faktura && broj > 0 && (
          <div className="text-sm rounded-lg border border-border px-4 py-3">
            <div className="flex justify-between"><span className="text-gray-600">Dug poslije plaćanja</span><span className="tabular-nums">{eur(Math.max(dugDobavljaca - broj, 0))}</span></div>
            {visak > 0 && (
              <p className="text-amber-700 mt-1">Višak {eur(visak)} postaje avans i sam se troši kad upišete sljedeću fakturu ovog dobavljača.</p>
            )}
          </div>
        )}

        {greska && <p className="text-sm text-danger">{greska}</p>}

        <div className="flex justify-end gap-3 pt-1">
          <Button variant="secondary" onClick={onClose}>Odustani</Button>
          <Button onClick={sacuvaj} loading={cuva}>Sačuvaj plaćanje</Button>
        </div>
      </div>
    </Modal>
  );
}
