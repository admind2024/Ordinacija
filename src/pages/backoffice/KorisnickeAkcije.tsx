import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { format, subDays } from 'date-fns';
import * as XLSX from 'xlsx';
import { ChevronDown, ChevronRight, Download, History, Trash2, PencilLine, Plus, Info } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import { supabase } from '../../lib/supabase';
import { usePatients } from '../../contexts/PatientsContext';
import {
  NAZIVI_AKCIJA, NAZIVI_TABELA, VELICINA_STRANE, nazivPolja, opisZapisa, prikaziVrijednost, ucitajAkcije,
  type FilterAkcija, type KorisnickaAkcija, type VrstaAkcije,
} from '../../lib/korisnickeAkcije';

interface Korisnik { id: string; ime: string; prezime: string }

const danas = () => format(new Date(), 'yyyy-MM-dd');

const STIL_AKCIJE: Record<VrstaAkcije, { klasa: string; ikona: typeof Plus }> = {
  kreirano: { klasa: 'bg-emerald-50 text-emerald-700', ikona: Plus },
  izmijenjeno: { klasa: 'bg-amber-50 text-amber-700', ikona: PencilLine },
  obrisano: { klasa: 'bg-red-50 text-red-700', ikona: Trash2 },
  dogadjaj: { klasa: 'bg-gray-100 text-gray-700', ikona: Info },
};

export default function KorisnickeAkcije() {
  const { patients } = usePatients();
  const [korisnici, setKorisnici] = useState<Korisnik[]>([]);
  const [filter, setFilter] = useState<FilterAkcija>({
    od: format(subDays(new Date(), 6), 'yyyy-MM-dd'),
    do: danas(),
    akcija: '',
    tabela: '',
    korisnikId: '',
    patientId: '',
  });
  const [pretragaPacijenta, setPretragaPacijenta] = useState('');
  const [akcije, setAkcije] = useState<KorisnickaAkcija[]>([]);
  const [strana, setStrana] = useState(0);
  const [imaJos, setImaJos] = useState(false);
  const [ucitava, setUcitava] = useState(true);
  const [greska, setGreska] = useState('');
  const [otvoren, setOtvoren] = useState<number | null>(null);

  useEffect(() => {
    supabase.from('users').select('id, ime, prezime').order('ime').then(({ data }) => setKorisnici((data || []) as Korisnik[]));
  }, []);

  const pacijentPoId = useMemo(() => {
    const m = new Map<string, string>();
    patients.forEach((p) => m.set(p.id, `${p.ime} ${p.prezime}`.trim()));
    return m;
  }, [patients]);

  const korisnikPoId = useMemo(() => {
    const m = new Map<string, string>();
    korisnici.forEach((k) => m.set(k.id, `${k.ime} ${k.prezime}`.trim()));
    return m;
  }, [korisnici]);

  const ucitaj = useCallback(async (f: FilterAkcija, s: number) => {
    setUcitava(true);
    setGreska('');
    try {
      const rez = await ucitajAkcije(f, s);
      setAkcije((stare) => (s === 0 ? rez : [...stare, ...rez]));
      setImaJos(rez.length === VELICINA_STRANE);
      setStrana(s);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Učitavanje nije uspjelo.');
    } finally {
      setUcitava(false);
    }
  }, []);

  useEffect(() => {
    void ucitaj(filter, 0);
  }, [filter, ucitaj]);

  const predloziPacijenata = useMemo(() => {
    const q = pretragaPacijenta.trim().toLowerCase();
    if (q.length < 2) return [];
    return patients.filter((p) => `${p.ime} ${p.prezime}`.toLowerCase().includes(q)).slice(0, 8);
  }, [pretragaPacijenta, patients]);

  const ukupno = useMemo(() => {
    const u = { kreirano: 0, izmijenjeno: 0, obrisano: 0, dogadjaj: 0 } as Record<VrstaAkcije, number>;
    akcije.forEach((a) => (u[a.akcija] += 1));
    return u;
  }, [akcije]);

  const imeKorisnika = (a: KorisnickaAkcija) =>
    a.korisnik_ime || (a.korisnik_id ? korisnikPoId.get(a.korisnik_id) : '') || 'Nepoznat (sistem ili stara verzija aplikacije)';
  const imePacijenta = (a: KorisnickaAkcija) => (a.patient_id ? pacijentPoId.get(a.patient_id) || '' : '');

  function izvozUExcel() {
    const redovi = akcije.map((a) => ({
      Vrijeme: format(new Date(a.created_at), 'dd.MM.yyyy HH:mm:ss'),
      Korisnik: imeKorisnika(a),
      Akcija: NAZIVI_AKCIJA[a.akcija],
      Tip: NAZIVI_TABELA[a.tabela] || a.tabela,
      Opis: opisZapisa(a),
      Pacijent: imePacijenta(a),
      'Stara vrijednost': a.stara_vrijednost ? JSON.stringify(a.stara_vrijednost) : '',
      'Nova vrijednost': a.nova_vrijednost ? JSON.stringify(a.nova_vrijednost) : '',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(redovi), 'Korisničke akcije');
    XLSX.writeFile(wb, `korisnicke_akcije_${filter.od}_${filter.do}.xlsx`);
  }

  const postavi = (izmjena: Partial<FilterAkcija>) => setFilter((f) => ({ ...f, ...izmjena }));

  return (
    <div className="space-y-4 max-w-7xl">
      <Card>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Od</span>
            <input type="date" value={filter.od} max={filter.do} onChange={(e) => postavi({ od: e.target.value })}
              className="px-3 py-2 border border-control rounded-lg bg-white" />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Do</span>
            <input type="date" value={filter.do} min={filter.od} onChange={(e) => postavi({ do: e.target.value })}
              className="px-3 py-2 border border-control rounded-lg bg-white" />
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Vrsta</span>
            <select value={filter.akcija} onChange={(e) => postavi({ akcija: e.target.value as VrstaAkcije | '' })}
              className="px-3 py-2 border border-control rounded-lg bg-white">
              <option value="">Sve</option>
              {(Object.keys(NAZIVI_AKCIJA) as VrstaAkcije[]).map((k) => <option key={k} value={k}>{NAZIVI_AKCIJA[k]}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Tip</span>
            <select value={filter.tabela} onChange={(e) => postavi({ tabela: e.target.value })}
              className="px-3 py-2 border border-control rounded-lg bg-white">
              <option value="">Sve</option>
              {Object.entries(NAZIVI_TABELA).sort((a, b) => a[1].localeCompare(b[1], 'sr')).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="text-sm">
            <span className="block text-gray-600 mb-1">Korisnik</span>
            <select value={filter.korisnikId} onChange={(e) => postavi({ korisnikId: e.target.value })}
              className="px-3 py-2 border border-control rounded-lg bg-white">
              <option value="">Svi</option>
              {korisnici.map((k) => <option key={k.id} value={k.id}>{k.ime} {k.prezime}</option>)}
            </select>
          </label>
          <div className="text-sm relative">
            <span className="block text-gray-600 mb-1">Pacijent</span>
            {filter.patientId ? (
              <button onClick={() => { postavi({ patientId: '' }); setPretragaPacijenta(''); }}
                className="px-3 py-2 border border-primary-300 bg-primary-50 text-primary-800 rounded-lg">
                {pacijentPoId.get(filter.patientId) || 'Izabrani pacijent'} ✕
              </button>
            ) : (
              <input value={pretragaPacijenta} onChange={(e) => setPretragaPacijenta(e.target.value)} placeholder="Ime ili prezime"
                className="px-3 py-2 border border-control rounded-lg bg-white w-48" />
            )}
            {predloziPacijenata.length > 0 && !filter.patientId && (
              <ul className="absolute z-10 mt-1 w-64 bg-white border border-border rounded-lg shadow-lg max-h-64 overflow-auto">
                {predloziPacijenata.map((p) => (
                  <li key={p.id}>
                    <button onClick={() => { postavi({ patientId: p.id }); setPretragaPacijenta(''); }}
                      className="w-full text-left px-3 py-2 hover:bg-gray-50">{p.ime} {p.prezime}</button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="ms-auto">
            <Button variant="secondary" onClick={izvozUExcel} disabled={!akcije.length}>
              <Download size={16} /> Excel
            </Button>
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap gap-2 text-sm">
        {(Object.keys(NAZIVI_AKCIJA) as VrstaAkcije[]).map((k) => (
          <span key={k} className={`px-3 py-1 rounded-full ${STIL_AKCIJE[k].klasa}`}>
            {NAZIVI_AKCIJA[k]}: <b>{ukupno[k]}</b>{imaJos ? '+' : ''}
          </span>
        ))}
      </div>

      {greska && <Card className="border-red-200 bg-red-50 text-red-700 text-sm">{greska}</Card>}

      <Card padding={false} className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="w-8" />
                <th className="text-left font-medium px-3 py-2.5 whitespace-nowrap">Vrijeme</th>
                <th className="text-left font-medium px-3 py-2.5">Korisnik</th>
                <th className="text-left font-medium px-3 py-2.5">Akcija</th>
                <th className="text-left font-medium px-3 py-2.5">Tip</th>
                <th className="text-left font-medium px-3 py-2.5">Šta</th>
                <th className="text-left font-medium px-3 py-2.5">Pacijent</th>
              </tr>
            </thead>
            <tbody>
              {akcije.map((a) => {
                const stil = STIL_AKCIJE[a.akcija];
                const jeOtvoren = otvoren === a.id;
                const imaDetalja = !!(a.stara_vrijednost || a.nova_vrijednost);
                return (
                  <Fragment key={a.id}>
                    <tr
                      className={`border-t border-border align-top ${imaDetalja ? 'cursor-pointer hover:bg-background' : ''}`}
                      onClick={() => imaDetalja && setOtvoren(jeOtvoren ? null : a.id)}
                    >
                      <td className="ps-3 py-2.5 text-gray-500">
                        {imaDetalja && (jeOtvoren ? <ChevronDown size={16} /> : <ChevronRight size={16} />)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums text-gray-700">{format(new Date(a.created_at), 'dd.MM.yyyy HH:mm')}</td>
                      <td className="px-3 py-2.5">{imeKorisnika(a)}</td>
                      <td className="px-3 py-2.5">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${stil.klasa}`}>
                          <stil.ikona size={12} /> {NAZIVI_AKCIJA[a.akcija]}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">{NAZIVI_TABELA[a.tabela] || a.tabela}</td>
                      <td className="px-3 py-2.5 text-gray-700 min-w-[16rem]">{opisZapisa(a)}</td>
                      <td className="px-3 py-2.5">{imePacijenta(a)}</td>
                    </tr>
                    {jeOtvoren && (
                      <tr className="bg-gray-50/70">
                        <td />
                        <td colSpan={6} className="px-3 pb-4 pt-1">
                          <DetaljAkcije a={a} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        {!ucitava && !akcije.length && !greska && (
          <div className="py-14 text-center text-gray-500">
            <History className="mx-auto mb-2 text-gray-300" size={32} />
            Nema zabilježenih akcija za izabrane filtere.
          </div>
        )}
        {ucitava && <div className="py-6 text-center text-gray-500 text-sm">Učitavanje…</div>}
      </Card>

      {imaJos && !ucitava && (
        <div className="text-center">
          <Button variant="secondary" onClick={() => void ucitaj(filter, strana + 1)}>Učitaj još</Button>
        </div>
      )}
      <p className="text-xs text-gray-500">
        Log vodi baza automatski za termine, preglede, naplatu, dugove, pacijente, vaučere, cjenovnik, materijal, raspored i korisnike.
        Zapisi se ne mogu mijenjati ni brisati iz aplikacije. Bilježenje počinje 29.11.2026.
      </p>
    </div>
  );
}

function DetaljAkcije({ a }: { a: KorisnickaAkcija }) {
  if (a.akcija === 'izmijenjeno' && a.promijenjena_polja?.length) {
    return (
      <table className="text-sm w-full max-w-3xl">
        <thead className="text-gray-500">
          <tr>
            <th className="text-left font-medium py-1 pe-4">Polje</th>
            <th className="text-left font-medium py-1 pe-4">Bilo</th>
            <th className="text-left font-medium py-1">Sada</th>
          </tr>
        </thead>
        <tbody>
          {a.promijenjena_polja.map((p) => (
            <tr key={p} className="border-t border-border/70 align-top">
              <td className="py-1.5 pe-4 text-gray-600 whitespace-nowrap">{nazivPolja(p)}</td>
              <td className="py-1.5 pe-4 text-red-700 line-through decoration-red-300 break-words">{prikaziVrijednost(a.stara_vrijednost?.[p])}</td>
              <td className="py-1.5 text-emerald-700 break-words">{prikaziVrijednost(a.nova_vrijednost?.[p])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  const red = a.akcija === 'obrisano' ? a.stara_vrijednost : a.nova_vrijednost;
  if (!red) return null;
  const polja = Object.entries(red).filter(([k, v]) => v !== null && v !== '' && !['id', 'establishment_id', 'confirm_token'].includes(k));
  return (
    <div>
      <p className="text-xs text-gray-500 mb-1">{a.akcija === 'obrisano' ? 'Obrisani zapis je imao:' : 'Upisano:'}</p>
      <dl className="grid grid-cols-[minmax(8rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1 text-sm max-w-3xl">
        {polja.map(([k, v]) => (
          <Fragment key={k}>
            <dt className="text-gray-600">{nazivPolja(k)}</dt>
            <dd className="break-words">{prikaziVrijednost(v)}</dd>
          </Fragment>
        ))}
      </dl>
    </div>
  );
}
