import { useCallback, useEffect, useMemo, useState } from 'react';
import { format, subMonths } from 'date-fns';
import * as XLSX from 'xlsx';
import { Download, FileStack, Search, Tags } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Tabs from '../../components/ui/Tabs';
import FakturaForma from '../../components/backoffice/FakturaForma';
import FakturaDetalj, { StatusBedz } from '../../components/backoffice/FakturaDetalj';
import KategorijeModal from '../../components/backoffice/KategorijeModal';
import SkenerFakture from '../../components/backoffice/SkenerFakture';
import InoFakturaForma from '../../components/backoffice/InoFakturaForma';
import Poruka from '../../components/backoffice/Poruka';
import {
  NAZIV_STATUSA, eur, kasni, nazivPerioda, ocistiPib, otvoreno, r2, statusPlacanja, ucitajDobavljace, ucitajFakture, ucitajKategorije,
  type Dobavljac, type KategorijaTroska, type UlaznaFaktura,
} from '../../lib/nabavka';

type Tab = 'lista' | 'skeniraj' | 'unos' | 'ino';
type FilterStatusa = '' | 'neplacene' | 'kasni' | 'placene';

const datumSr = (d: string | null) => (d ? format(new Date(`${d}T12:00:00`), 'dd.MM.yyyy.') : '—');

export default function UlazneFakture() {
  const [tab, setTab] = useState<Tab>('lista');
  const [period, setPeriod] = useState(format(new Date(), 'yyyy-MM'));
  const [fakture, setFakture] = useState<UlaznaFaktura[]>([]);
  const [sveFakture, setSveFakture] = useState<UlaznaFaktura[]>([]);
  const [dobavljaci, setDobavljaci] = useState<Dobavljac[]>([]);
  const [kategorije, setKategorije] = useState<KategorijaTroska[]>([]);
  const [pretraga, setPretraga] = useState('');
  const [kategorijaF, setKategorijaF] = useState('');
  const [statusF, setStatusF] = useState<FilterStatusa>('');
  const [izabranaId, setIzabranaId] = useState<string | null>(null);
  const [kategorijeOtvorene, setKategorijeOtvorene] = useState(false);
  const [poruka, setPoruka] = useState('');
  const [ucitava, setUcitava] = useState(true);
  const [greska, setGreska] = useState('');

  const ucitaj = useCallback(async () => {
    setUcitava(true);
    setGreska('');
    try {
      const [f, sve, d, k] = await Promise.all([
        ucitajFakture(period ? { period } : {}),
        ucitajFakture({ od: format(subMonths(new Date(), 12), 'yyyy-MM') }),
        ucitajDobavljace(),
        ucitajKategorije(),
      ]);
      setFakture(f);
      setSveFakture(sve);
      setDobavljaci(d);
      setKategorije(k);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Učitavanje nije uspjelo.');
    } finally {
      setUcitava(false);
    }
  }, [period]);

  useEffect(() => { void ucitaj(); }, [ucitaj]);

  const mjeseci = useMemo(() => Array.from({ length: 6 }, (_, i) => format(subMonths(new Date(), i), 'yyyy-MM')), []);
  const kategorijaPoId = useMemo(() => new Map(kategorije.map((k) => [k.id, k])), [kategorije]);

  const filtrirane = useMemo(() => {
    const q = pretraga.trim().toLowerCase();
    const cifre = q.replace(/\D/g, '');
    return fakture.filter((f) => {
      if (kategorijaF && (kategorijaF === 'bez' ? f.kategorija_id : f.kategorija_id !== kategorijaF)) return false;
      if (statusF === 'neplacene' && statusPlacanja(f) === 'placena') return false;
      if (statusF === 'placene' && statusPlacanja(f) !== 'placena') return false;
      if (statusF === 'kasni' && !kasni(f)) return false;
      if (!q) return true;
      return (f.dobavljac?.naziv || '').toLowerCase().includes(q)
        || f.broj_fakture.toLowerCase().includes(q)
        || (cifre.length >= 3 && ocistiPib(f.dobavljac?.pib).includes(cifre));
    });
  }, [fakture, pretraga, kategorijaF, statusF]);

  const zbir = useMemo(() => ({
    broj: filtrirane.length,
    ukupno: r2(filtrirane.reduce((s, f) => s + Number(f.ukupno), 0)),
    pdvOdbitak: r2(filtrirane.filter((f) => f.za_odbitak_pdv).reduce((s, f) => s + Number(f.pdv), 0)),
    neplaceno: r2(filtrirane.reduce((s, f) => s + Math.max(otvoreno(f), 0), 0)),
    kasni: filtrirane.filter((f) => kasni(f)).length,
  }), [filtrirane]);

  function posleCuvanja(f: UlaznaFaktura) {
    setPoruka(`Faktura ${f.broj_fakture} (${eur(f.ukupno)}) je sačuvana${f.kategorija_id ? '' : ' — nedostaje kategorija troška'}.`);
    setPeriod(f.obracunski_period);
    setTab('lista');
    void ucitaj();
  }

  const izabrana = sveFakture.find((f) => f.id === izabranaId) || fakture.find((f) => f.id === izabranaId) || null;

  function izvozUExcel() {
    const redovi = filtrirane.map((f, i) => ({
      'R.br.': i + 1,
      Dobavljač: f.dobavljac?.naziv || '',
      PIB: f.dobavljac?.pib || '',
      'Broj fakture': f.broj_fakture,
      Datum: datumSr(f.datum_fakture),
      Kategorija: (f.kategorija_id && kategorijaPoId.get(f.kategorija_id)?.naziv) || '',
      'Bez PDV-a': Number(f.iznos_bez_pdv),
      PDV: Number(f.pdv),
      'Sa PDV-om': Number(f.ukupno),
      'Za odbitak PDV-a': f.za_odbitak_pdv ? 'DA' : 'NE',
      Plaćeno: Number(f.placeno),
      Status: NAZIV_STATUSA[statusPlacanja(f)],
      'Rok plaćanja': datumSr(f.rok_placanja),
      IKOF: f.iic || '',
    }));
    redovi.push({
      'R.br.': '' as unknown as number, Dobavljač: 'UKUPNO', PIB: '', 'Broj fakture': '', Datum: '', Kategorija: '',
      'Bez PDV-a': r2(filtrirane.reduce((s, f) => s + Number(f.iznos_bez_pdv), 0)), PDV: r2(filtrirane.reduce((s, f) => s + Number(f.pdv), 0)),
      'Sa PDV-om': zbir.ukupno, 'Za odbitak PDV-a': `od toga za odbitak: ${zbir.pdvOdbitak}`, Plaćeno: r2(filtrirane.reduce((s, f) => s + Number(f.placeno), 0)),
      Status: '', 'Rok plaćanja': '', IKOF: '',
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(redovi), 'Ulazne fakture');
    XLSX.writeFile(wb, `Ulazne_fakture_${period || 'sve'}.xlsx`);
  }

  return (
    <div className="max-w-7xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <Tabs<Tab>
          label="Ulazne fakture"
          active={tab}
          onChange={setTab}
          tabs={[{ id: 'lista', label: 'Lista', count: fakture.length }, { id: 'skeniraj', label: 'Skeniraj' }, { id: 'unos', label: 'Ručni unos' }, { id: 'ino', label: 'Ino faktura' }]}
        />
        <Button variant="secondary" size="sm" onClick={() => setKategorijeOtvorene(true)}><Tags size={15} /> Kategorije troškova</Button>
      </div>

      <Poruka tekst={poruka} onZatvori={() => setPoruka('')} />
      {greska && <Card className="mb-4 border-red-200 bg-red-50 text-red-700 text-sm">{greska}</Card>}

      {tab === 'skeniraj' && (
        <Card>
          <SkenerFakture
            dobavljaci={dobavljaci}
            kategorije={kategorije}
            fakture={sveFakture}
            onSacuvano={posleCuvanja}
            onDuplikat={(f) => setIzabranaId(f.id)}
            onRucno={() => setTab('unos')}
          />
        </Card>
      )}

      {tab === 'ino' && (
        <Card>
          <InoFakturaForma dobavljaci={dobavljaci} kategorije={kategorije} onSacuvano={posleCuvanja} onDuplikat={(f) => setIzabranaId(f.id)} />
        </Card>
      )}

      {tab === 'unos' && (
        <Card>
          <FakturaForma
            dobavljaci={dobavljaci}
            kategorije={kategorije}
            fakture={sveFakture}
            onSacuvano={posleCuvanja}
            onDuplikat={(f) => setIzabranaId(f.id)}
            onOdustani={() => setTab('lista')}
          />
        </Card>
      )}

      {tab === 'lista' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {mjeseci.map((m) => (
              <button key={m} onClick={() => setPeriod(m)}
                className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${period === m ? 'bg-primary-700 border-primary-700 text-white' : 'bg-white border-border text-gray-700 hover:bg-gray-50'}`}>
                {nazivPerioda(m).replace(/ \d{4}\.$/, '')}
              </button>
            ))}
            <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Drugi mjesec"
              className="px-3 py-1.5 border border-control rounded-full text-sm bg-white" />
            <button onClick={() => setPeriod('')}
              className={`px-3 py-1.5 rounded-full text-sm border ${!period ? 'bg-primary-700 border-primary-700 text-white' : 'bg-white border-border text-gray-700 hover:bg-gray-50'}`}>
              Sve
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Faktura</p><p className="text-2xl font-semibold tabular-nums">{zbir.broj}</p><p className="text-xs text-gray-500">{period ? nazivPerioda(period) : 'svi mjeseci'}</p></Card>
            <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Ukupno sa PDV-om</p><p className="text-2xl font-semibold tabular-nums">{eur(zbir.ukupno)}</p></Card>
            <Card padding={false} className="p-4"><p className="text-sm text-gray-600">PDV za odbitak</p><p className="text-2xl font-semibold tabular-nums">{eur(zbir.pdvOdbitak)}</p></Card>
            <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Neplaćeno</p><p className="text-2xl font-semibold tabular-nums">{eur(zbir.neplaceno)}</p>
              <p className={`text-xs ${zbir.kasni ? 'text-red-700' : 'text-gray-500'}`}>{zbir.kasni ? `${zbir.kasni} kasni sa plaćanjem` : 'ništa ne kasni'}</p></Card>
          </div>

          <Card padding={false} className="p-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="text-sm flex-1 min-w-[14rem]">
                <span className="sr-only">Pretraga</span>
                <span className="relative block">
                  <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
                  <input value={pretraga} onChange={(e) => setPretraga(e.target.value)} placeholder="Dobavljač, broj fakture ili PIB"
                    className="w-full ps-9 pe-3 py-2 border border-control rounded-lg bg-white" />
                </span>
              </label>
              <select value={kategorijaF} onChange={(e) => setKategorijaF(e.target.value)} aria-label="Kategorija" className="px-3 py-2 border border-control rounded-lg bg-white text-sm">
                <option value="">Sve kategorije</option>
                <option value="bez">Bez kategorije</option>
                {kategorije.map((k) => <option key={k.id} value={k.id}>{k.naziv}</option>)}
              </select>
              <select value={statusF} onChange={(e) => setStatusF(e.target.value as FilterStatusa)} aria-label="Plaćanje" className="px-3 py-2 border border-control rounded-lg bg-white text-sm">
                <option value="">Plaćene i neplaćene</option>
                <option value="neplacene">Neplaćene</option>
                <option value="kasni">Kasni plaćanje</option>
                <option value="placene">Plaćene</option>
              </select>
              <Button variant="secondary" onClick={izvozUExcel} disabled={!filtrirane.length}><Download size={16} /> Excel za knjigovođu</Button>
            </div>
          </Card>

          <Card padding={false} className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-gray-600">
                  <tr>
                    <th className="text-left font-medium px-3 py-2.5">Datum</th>
                    <th className="text-left font-medium px-3 py-2.5">Dobavljač</th>
                    <th className="text-left font-medium px-3 py-2.5">Broj</th>
                    <th className="text-left font-medium px-3 py-2.5">Kategorija</th>
                    <th className="text-right font-medium px-3 py-2.5">Iznos</th>
                    <th className="text-right font-medium px-3 py-2.5">PDV</th>
                    <th className="text-left font-medium px-3 py-2.5">Plaćanje</th>
                    <th className="text-left font-medium px-3 py-2.5">Rok</th>
                  </tr>
                </thead>
                <tbody>
                  {filtrirane.map((f) => {
                    const k = f.kategorija_id ? kategorijaPoId.get(f.kategorija_id) : null;
                    return (
                      <tr key={f.id} onClick={() => setIzabranaId(f.id)} className="border-t border-border cursor-pointer hover:bg-gray-50">
                        <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">{datumSr(f.datum_fakture)}</td>
                        <td className="px-3 py-2.5 min-w-[12rem]">
                          <button type="button" onClick={(e) => { e.stopPropagation(); setIzabranaId(f.id); }} className="text-left text-gray-900 hover:underline">{f.dobavljac?.naziv || '—'}</button>
                          {f.ino && <span className="ms-2 text-xs px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">INO {f.valuta}</span>}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">{f.broj_fakture}</td>
                        <td className="px-3 py-2.5">
                          {k ? <span className="inline-flex items-center gap-1.5"><span className="w-2 h-2 rounded-full shrink-0" style={{ background: k.boja }} aria-hidden="true" />{k.naziv}</span>
                            : <span className="text-amber-700">Bez kategorije</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{eur(f.ukupno)}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-gray-600">{eur(f.pdv)}{!f.za_odbitak_pdv && <span className="block text-xs text-gray-500">bez odbitka</span>}</td>
                        <td className="px-3 py-2.5"><StatusBedz f={f} /></td>
                        <td className={`px-3 py-2.5 whitespace-nowrap tabular-nums ${kasni(f) ? 'text-red-700' : 'text-gray-600'}`}>{datumSr(f.rok_placanja)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {!ucitava && !filtrirane.length && (
              <div className="py-14 text-center text-gray-500">
                <FileStack className="mx-auto mb-2 text-gray-300" size={32} />
                <p>{fakture.length ? 'Nijedna faktura ne odgovara filterima.' : `Nema ulaznih faktura${period ? ` za ${nazivPerioda(period)}` : ''}.`}</p>
                {!fakture.length && <Button className="mt-4" onClick={() => setTab('skeniraj')}>Skeniraj ili unesi fakturu</Button>}
              </div>
            )}
            {ucitava && <div className="py-6 text-center text-gray-500">Učitavanje…</div>}
          </Card>
        </div>
      )}

      <FakturaDetalj faktura={izabrana} kategorije={kategorije} onClose={() => setIzabranaId(null)}
        onPromjena={(p) => { if (p) setPoruka(p); void ucitaj(); }} />
      <KategorijeModal isOpen={kategorijeOtvorene} onClose={() => setKategorijeOtvorene(false)} kategorije={kategorije}
        onPromjena={() => void ucitaj()} />
    </div>
  );
}
