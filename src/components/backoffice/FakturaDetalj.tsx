import { useCallback, useEffect, useState } from 'react';
import { format } from 'date-fns';
import { ExternalLink, FileText, Trash2 } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import PlacanjeDialog from './PlacanjeDialog';
import {
  NAZIV_STATUSA, eur, izmijeniFakturu, kasni, linkPriloga, nazivPerioda, obrisiFakturu, obrisiPlacanje, otvoreno,
  statusPlacanja, ucitajPlacanja, type KategorijaTroska, type PlacanjeDobavljacu, type UlaznaFaktura,
} from '../../lib/nabavka';
import IconButton from '../ui/IconButton';

interface Props {
  faktura: UlaznaFaktura | null;
  kategorije: KategorijaTroska[];
  onClose: () => void;
  onPromjena: (poruka?: string) => void;
}

const datumSr = (d: string | null) => (d ? format(new Date(`${d}T12:00:00`), 'dd.MM.yyyy.') : '—');

export function StatusBedz({ f }: { f: UlaznaFaktura }) {
  const s = statusPlacanja(f);
  const zakasnila = kasni(f);
  const klasa = s === 'placena' ? 'bg-emerald-50 text-emerald-700' : zakasnila ? 'bg-red-50 text-red-700' : s === 'djelimicno' ? 'bg-amber-50 text-amber-700' : 'bg-gray-100 text-gray-700';
  return (
    <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap ${klasa}`}>
      {zakasnila ? 'Kasni' : NAZIV_STATUSA[s]}
    </span>
  );
}

export default function FakturaDetalj({ faktura, kategorije, onClose, onPromjena }: Props) {
  const [placanja, setPlacanja] = useState<PlacanjeDobavljacu[]>([]);
  const [placanjeOtvoreno, setPlacanjeOtvoreno] = useState(false);
  const [potvrdaBrisanja, setPotvrdaBrisanja] = useState(false);
  const [greska, setGreska] = useState('');

  const osvjezi = useCallback(async () => {
    if (!faktura) return;
    setPlacanja(await ucitajPlacanja({ fakturaId: faktura.id }));
  }, [faktura]);

  useEffect(() => {
    setPotvrdaBrisanja(false);
    setGreska('');
    void osvjezi();
  }, [osvjezi]);

  if (!faktura) return null;
  const f = faktura;

  async function otvoriPrilog() {
    if (!f.prilog_putanja) return;
    const url = await linkPriloga(f.prilog_putanja);
    if (url) window.open(url, '_blank', 'noopener');
  }

  async function promijeni(izmjene: Partial<UlaznaFaktura>, poruka: string) {
    try {
      await izmijeniFakturu(f.id, izmjene);
      onPromjena(poruka);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Izmjena nije sačuvana.');
    }
  }

  async function obrisi() {
    try {
      await obrisiFakturu(f);
      onPromjena(`Faktura ${f.broj_fakture} je obrisana.`);
      onClose();
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Brisanje nije uspjelo.');
    }
  }

  async function obrisiJednoPlacanje(id: string) {
    try {
      await obrisiPlacanje(id);
      await osvjezi();
      onPromjena('Plaćanje je obrisano.');
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Brisanje plaćanja nije uspjelo.');
    }
  }

  const ostalo = otvoreno(f);

  return (
    <Modal isOpen={!!faktura} onClose={onClose} title={`Faktura ${f.broj_fakture}`} size="lg">
      <div className="space-y-5 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-base font-semibold text-gray-900">{f.dobavljac?.naziv || 'Dobavljač nije povezan'}</p>
            <p className="text-gray-600">{f.dobavljac?.pib ? `PIB ${f.dobavljac.pib}` : ''}</p>
          </div>
          <div className="text-end">
            <p className="text-xl font-semibold tabular-nums text-gray-900">{eur(f.ukupno)}</p>
            <StatusBedz f={f} />
          </div>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3">
          <div><dt className="text-gray-500">Datum</dt><dd>{datumSr(f.datum_fakture)}</dd></div>
          <div><dt className="text-gray-500">Rok plaćanja</dt><dd className={kasni(f) ? 'text-red-700 font-medium' : ''}>{datumSr(f.rok_placanja)}</dd></div>
          <div><dt className="text-gray-500">Način plaćanja</dt><dd>{f.nacin_placanja || '—'}</dd></div>
          <div><dt className="text-gray-500">Unos</dt><dd>{{ rucno: 'Ručno', qr: 'QR kod', ai: 'AI sken', ino: 'Ino faktura' }[f.izvor]}</dd></div>
          <label className="col-span-2">
            <span className="block text-gray-500 mb-0.5">Kategorija troška</span>
            <select value={f.kategorija_id || ''} onChange={(e) => void promijeni({ kategorija_id: e.target.value || null }, 'Kategorija je promijenjena.')}
              className="w-full px-3 py-1.5 border border-control rounded-lg bg-white">
              <option value="">— bez kategorije —</option>
              {kategorije.map((k) => <option key={k.id} value={k.id}>{k.naziv}</option>)}
            </select>
          </label>
          <label className="col-span-2 sm:col-span-1">
            <span className="block text-gray-500 mb-0.5">Knjiži se u mjesec</span>
            <input type="month" value={f.obracunski_period} onChange={(e) => e.target.value && void promijeni({ obracunski_period: e.target.value }, `Faktura se knjiži u ${nazivPerioda(e.target.value)}`)}
              className="w-full px-3 py-1.5 border border-control rounded-lg bg-white" />
          </label>
          <label className="col-span-2 sm:col-span-1 flex items-end gap-2 pb-1.5">
            <input type="checkbox" checked={f.za_odbitak_pdv} onChange={(e) => void promijeni({ za_odbitak_pdv: e.target.checked }, 'Izmjena je sačuvana.')} className="w-4 h-4 accent-primary-600" />
            PDV za odbitak
          </label>
        </dl>

        <div className="rounded-lg border border-border overflow-hidden">
          <table className="w-full">
            <thead className="bg-gray-50 text-gray-600">
              <tr><th className="text-left font-medium px-3 py-2">Stopa</th><th className="text-right font-medium px-3 py-2">Osnovica</th><th className="text-right font-medium px-3 py-2">PDV</th></tr>
            </thead>
            <tbody>
              {(f.pdv_stavke || []).map((s) => (
                <tr key={s.stopa} className="border-t border-border"><td className="px-3 py-1.5">{s.stopa}%</td><td className="px-3 py-1.5 text-right tabular-nums">{eur(s.osnovica)}</td><td className="px-3 py-1.5 text-right tabular-nums">{eur(s.pdv)}</td></tr>
              ))}
              <tr className="border-t border-border bg-gray-50 font-medium"><td className="px-3 py-1.5">Ukupno</td><td className="px-3 py-1.5 text-right tabular-nums">{eur(f.iznos_bez_pdv)}</td><td className="px-3 py-1.5 text-right tabular-nums">{eur(f.pdv)}</td></tr>
            </tbody>
          </table>
        </div>

        {f.stavke?.length > 0 && (
          <details className="rounded-lg border border-border">
            <summary className="px-3 py-2 cursor-pointer text-gray-700">Stavke na fakturi ({f.stavke.length})</summary>
            <ul className="px-3 pb-2 divide-y divide-border">
              {f.stavke.map((s, i) => (
                <li key={i} className="py-1.5 flex justify-between gap-3"><span>{s.naziv} × {s.kolicina}</span><span className="tabular-nums">{eur(s.ukupno)}</span></li>
              ))}
            </ul>
          </details>
        )}

        <section>
          <div className="flex items-center justify-between gap-3 mb-2">
            <h3 className="font-semibold text-gray-900">Plaćanja</h3>
            {ostalo > 0.004 && <Button size="sm" onClick={() => setPlacanjeOtvoreno(true)}>Plati {eur(ostalo)}</Button>}
          </div>
          {placanja.length ? (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {placanja.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                  <span className="tabular-nums w-24 shrink-0">{datumSr(p.datum)}</span>
                  <span className="flex-1 min-w-0 truncate text-gray-600">{p.nacin}{p.referenca ? ` · ${p.referenca}` : ''}{p.avans_id ? ' · iz avansa' : ''}</span>
                  <span className="tabular-nums font-medium">{eur(p.iznos)}</span>
                  <IconButton onClick={() => void obrisiJednoPlacanje(p.id)} size="sm" ton="danger" aria-label="Obriši plaćanje"><Trash2 size={15} /></IconButton>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-gray-500">Faktura još nije plaćana.</p>
          )}
        </section>

        <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-border">
          {f.prilog_putanja && (
            <Button variant="secondary" size="sm" onClick={() => void otvoriPrilog()}><FileText size={15} /> Otvori sken</Button>
          )}
          {f.qr_url && (
            <a href={f.qr_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-primary-700 hover:underline">
              <ExternalLink size={15} /> Provjera na Poreskoj upravi
            </a>
          )}
          <div className="ms-auto">
            {potvrdaBrisanja ? (
              <span className="inline-flex items-center gap-2">
                <span className="text-red-700">Obrisati fakturu i njena plaćanja?</span>
                <Button variant="danger" size="sm" onClick={() => void obrisi()}>Obriši</Button>
                <Button variant="ghost" size="sm" onClick={() => setPotvrdaBrisanja(false)}>Ne</Button>
              </span>
            ) : (
              <Button variant="ghost" size="sm" onClick={() => setPotvrdaBrisanja(true)}><Trash2 size={15} /> Obriši fakturu</Button>
            )}
          </div>
        </div>
        {f.napomena && <p className="text-gray-600">Napomena: {f.napomena}</p>}
        {greska && <p className="text-danger" role="alert">{greska}</p>}
      </div>

      <PlacanjeDialog isOpen={placanjeOtvoreno} onClose={() => setPlacanjeOtvoreno(false)} faktura={f}
        onPlaceno={(poruka) => { void osvjezi(); onPromjena(poruka); }} />
    </Modal>
  );
}
