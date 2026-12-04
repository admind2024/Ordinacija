import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { endOfMonth, endOfYear, format, startOfMonth, startOfYear, subMonths } from 'date-fns';
import * as XLSX from 'xlsx';
import { AlertTriangle, Download, Plus, Search, Truck } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import DobavljacForma from '../../components/backoffice/DobavljacForma';
import Poruka from '../../components/backoffice/Poruka';
import {
  eur, kasni, ocistiPib, r2, stanjaDobavljaca, ucitajAvanse, ucitajDobavljace, ucitajFakture, ucitajPlacanja,
  type AvansDobavljaca, type Dobavljac, type PlacanjeDobavljacu, type UlaznaFaktura,
} from '../../lib/nabavka';

type Preset = 'mjesec' | 'prosli' | 'godina' | 'sve' | 'rucno';
type Sort = 'dug' | 'nabavljeno' | 'naziv';

const d = (x: Date) => format(x, 'yyyy-MM-dd');

export default function Dobavljaci() {
  const navigate = useNavigate();
  const [dobavljaci, setDobavljaci] = useState<Dobavljac[]>([]);
  const [fakture, setFakture] = useState<UlaznaFaktura[]>([]);
  const [placanja, setPlacanja] = useState<PlacanjeDobavljacu[]>([]);
  const [avansi, setAvansi] = useState<AvansDobavljaca[]>([]);
  const [preset, setPreset] = useState<Preset>('godina');
  const [od, setOd] = useState(d(startOfYear(new Date())));
  const [doD, setDoD] = useState(d(endOfYear(new Date())));
  const [pretraga, setPretraga] = useState('');
  const [sort, setSort] = useState<Sort>('dug');
  const [formaOtvorena, setFormaOtvorena] = useState(false);
  const [poruka, setPoruka] = useState('');
  const [ucitava, setUcitava] = useState(true);
  const [greska, setGreska] = useState('');

  const ucitaj = useCallback(async () => {
    setUcitava(true);
    try {
      const [db, f, p, a] = await Promise.all([ucitajDobavljace(), ucitajFakture(), ucitajPlacanja(), ucitajAvanse()]);
      setDobavljaci(db); setFakture(f); setPlacanja(p); setAvansi(a);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Učitavanje nije uspjelo.');
    } finally {
      setUcitava(false);
    }
  }, []);
  useEffect(() => { void ucitaj(); }, [ucitaj]);

  function izaberi(p: Preset) {
    setPreset(p);
    const sad = new Date();
    if (p === 'mjesec') { setOd(d(startOfMonth(sad))); setDoD(d(endOfMonth(sad))); }
    if (p === 'prosli') { const m = subMonths(sad, 1); setOd(d(startOfMonth(m))); setDoD(d(endOfMonth(m))); }
    if (p === 'godina') { setOd(d(startOfYear(sad))); setDoD(d(endOfYear(sad))); }
    if (p === 'sve') { setOd(''); setDoD(''); }
  }

  const stanja = useMemo(() => {
    const q = pretraga.trim().toLowerCase();
    const cifre = q.replace(/\D/g, '');
    const s = stanjaDobavljaca(dobavljaci, fakture, placanja, avansi, od || undefined, doD || undefined)
      .filter((x) => x.brojFaktura || x.dug || x.avans || x.placeno || !fakture.some((f) => f.dobavljac_id === x.dobavljac.id))
      .filter((x) => !q || x.dobavljac.naziv.toLowerCase().includes(q) || (cifre.length >= 3 && ocistiPib(x.dobavljac.pib).includes(cifre)));
    return s.sort((a, b) => sort === 'naziv' ? a.dobavljac.naziv.localeCompare(b.dobavljac.naziv, 'sr')
      : sort === 'nabavljeno' ? b.nabavljeno - a.nabavljeno : b.dug - a.dug || b.nabavljeno - a.nabavljeno);
  }, [dobavljaci, fakture, placanja, avansi, od, doD, pretraga, sort]);

  const zbir = useMemo(() => ({
    dug: r2(stanja.reduce((s, x) => s + x.dug, 0)),
    nabavljeno: r2(stanja.reduce((s, x) => s + x.nabavljeno, 0)),
    placeno: r2(stanja.reduce((s, x) => s + x.placeno, 0)),
    avans: r2(stanja.reduce((s, x) => s + x.avans, 0)),
    kasni: r2(fakture.filter((f) => kasni(f)).reduce((s, f) => s + Number(f.ukupno) - Number(f.placeno), 0)),
  }), [stanja, fakture]);

  const otvoreniAvansi = avansi.filter((a) => Number(a.preostalo) > 0.004);

  function izvozUExcel() {
    const redovi = stanja.map((x) => ({
      Dobavljač: x.dobavljac.naziv, PIB: x.dobavljac.pib || '', 'Broj faktura': x.brojFaktura,
      Nabavljeno: x.nabavljeno, Plaćeno: x.placeno, Dugujemo: x.dug, Avans: x.avans,
      'Zadnja faktura': x.zadnjaFaktura ? format(new Date(`${x.zadnjaFaktura}T12:00:00`), 'dd.MM.yyyy.') : '',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(redovi), 'Dobavljači');
    XLSX.writeFile(wb, `Dobavljaci_${od || 'pocetak'}_${doD || 'danas'}.xlsx`);
  }

  return (
    <div className="max-w-7xl space-y-4">
      <Poruka tekst={poruka} onZatvori={() => setPoruka('')} />
      {greska && <Card className="border-red-200 bg-red-50 text-red-700 text-sm">{greska}</Card>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Dugujemo dobavljačima</p><p className="text-2xl font-semibold tabular-nums">{eur(zbir.dug)}</p>
          <p className={`text-xs ${zbir.kasni > 0 ? 'text-red-700' : 'text-gray-500'}`}>{zbir.kasni > 0 ? `${eur(zbir.kasni)} kasni` : 'ništa ne kasni'}</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Nabavljeno u periodu</p><p className="text-2xl font-semibold tabular-nums">{eur(zbir.nabavljeno)}</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Plaćeno u periodu</p><p className="text-2xl font-semibold tabular-nums">{eur(zbir.placeno)}</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Avansi (fakture nedostaju)</p><p className="text-2xl font-semibold tabular-nums">{eur(zbir.avans)}</p></Card>
      </div>

      {otvoreniAvansi.length > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="shrink-0 mt-px" aria-hidden="true" />
          <p>Za {new Set(otvoreniAvansi.map((a) => a.dobavljac_id)).size} dobavljača plaćeno je više nego što pokrivaju upisane fakture ({eur(otvoreniAvansi.reduce((s, a) => s + Number(a.preostalo), 0))}). Upišite fakture koje nedostaju — avans će se sam potrošiti.</p>
        </div>
      )}

      <Card padding={false} className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-1 bg-gray-100 rounded-lg p-0.5" role="group" aria-label="Period">
            {([['mjesec', 'Ovaj mjesec'], ['prosli', 'Prošli mjesec'], ['godina', 'Ova godina'], ['sve', 'Sve']] as [Preset, string][]).map(([k, n]) => (
              <button key={k} onClick={() => izaberi(k)} className={`px-3 py-1.5 text-sm rounded-md ${preset === k ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}>{n}</button>
            ))}
          </div>
          <input type="date" value={od} onChange={(e) => { setOd(e.target.value); setPreset('rucno'); }} aria-label="Od" className="px-3 py-1.5 border border-control rounded-lg text-sm" />
          <input type="date" value={doD} onChange={(e) => { setDoD(e.target.value); setPreset('rucno'); }} aria-label="Do" className="px-3 py-1.5 border border-control rounded-lg text-sm" />
          <label className="relative flex-1 min-w-[12rem]">
            <span className="sr-only">Pretraga</span>
            <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
            <input value={pretraga} onChange={(e) => setPretraga(e.target.value)} placeholder="Naziv ili PIB" className="w-full ps-9 pe-3 py-1.5 border border-control rounded-lg text-sm" />
          </label>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Redosled" className="px-3 py-1.5 border border-control rounded-lg bg-white text-sm">
            <option value="dug">Najveći dug</option>
            <option value="nabavljeno">Najviše nabavljeno</option>
            <option value="naziv">Abecedno</option>
          </select>
          <Button variant="secondary" size="sm" onClick={izvozUExcel} disabled={!stanja.length}><Download size={15} /> Excel</Button>
          <Button size="sm" onClick={() => setFormaOtvorena(true)}><Plus size={15} /> Novi dobavljač</Button>
        </div>
      </Card>

      <Card padding={false} className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="text-left font-medium px-3 py-2.5">Dobavljač</th>
                <th className="text-right font-medium px-3 py-2.5">Faktura</th>
                <th className="text-right font-medium px-3 py-2.5">Nabavljeno</th>
                <th className="text-right font-medium px-3 py-2.5">Plaćeno</th>
                <th className="text-right font-medium px-3 py-2.5">Dugujemo</th>
                <th className="text-right font-medium px-3 py-2.5">Avans</th>
                <th className="text-right font-medium px-3 py-2.5">Zadnja faktura</th>
              </tr>
            </thead>
            <tbody>
              {stanja.map((x) => (
                <tr key={x.dobavljac.id} onClick={() => navigate(`/backoffice/dobavljaci/${x.dobavljac.id}`)} className="border-t border-border cursor-pointer hover:bg-gray-50">
                  <td className="px-3 py-2.5 min-w-[14rem]">
                    <Link to={`/backoffice/dobavljaci/${x.dobavljac.id}`} onClick={(e) => e.stopPropagation()} className="block text-gray-900 hover:underline">{x.dobavljac.naziv}</Link>
                    <span className="block text-xs text-gray-500">{x.dobavljac.pib ? `PIB ${x.dobavljac.pib}` : 'bez PIB-a'}</span>
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{x.brojFaktura}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{eur(x.nabavljeno)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{eur(x.placeno)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums whitespace-nowrap font-medium ${x.dug > 0 ? 'text-gray-900' : 'text-gray-500'}`}>{eur(x.dug)}</td>
                  <td className={`px-3 py-2.5 text-right tabular-nums whitespace-nowrap ${x.avans > 0 ? 'text-amber-700' : 'text-gray-500'}`}>{eur(x.avans)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap text-gray-600">{x.zadnjaFaktura ? format(new Date(`${x.zadnjaFaktura}T12:00:00`), 'dd.MM.yyyy.') : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!ucitava && !stanja.length && (
          <div className="py-14 text-center text-gray-500">
            <Truck className="mx-auto mb-2 text-gray-300" size={32} />
            <p>{dobavljaci.length ? 'Nijedan dobavljač ne odgovara pretrazi.' : 'Još nema dobavljača. Dodaju se sami pri unosu ulazne fakture, ili ručno.'}</p>
          </div>
        )}
        {ucitava && <div className="py-6 text-center text-gray-500">Učitavanje…</div>}
      </Card>

      <DobavljacForma isOpen={formaOtvorena} onClose={() => setFormaOtvorena(false)}
        onSacuvano={(db) => { setPoruka(`Dobavljač ${db.naziv} je sačuvan.`); void ucitaj(); }} />
    </div>
  );
}
