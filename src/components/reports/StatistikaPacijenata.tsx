import { useEffect, useMemo, useState } from 'react';
import { differenceInYears, format, subMonths } from 'date-fns';
import * as XLSX from 'xlsx';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download } from 'lucide-react';
import Card from '../ui/Card';
import Button from '../ui/Button';
import { supabase } from '../../lib/supabase';
import { usePatients } from '../../contexts/PatientsContext';
import { useCalendar } from '../../contexts/CalendarContext';

// Statistika pacijenata (kao u starom programu, uz povratak pacijenata):
// novi i liječeni po mjesecima, poređenje 3 godine, pol i starost, izvor preporuke,
// koliko se pacijenti vraćaju i vrijedni pacijenti koji ne dolaze.
// "Posjeta" = termin sa statusom stigao / u toku / završen.

interface Posjeta { patient_id: string; pocetak: string }

const MJ = ['Jan', 'Feb', 'Mar', 'Apr', 'Maj', 'Jun', 'Jul', 'Avg', 'Sep', 'Okt', 'Nov', 'Dec'];
const BOJE_GODINA = ['#99E0E0', '#3FBDBD', '#1B6F6F']; // starija → novija godina (ista nijansa, tamnije = novije)

async function ucitajPosjete(jedinica: string): Promise<Posjeta[]> {
  const sve: Posjeta[] = [];
  for (let od = 0; ; od += 1000) {
    let q = supabase.from('appointments').select('patient_id, pocetak').in('status', ['stigao', 'u_toku', 'zavrsen']).not('patient_id', 'is', null).order('pocetak').range(od, od + 999);
    if (jedinica) q = q.eq('establishment_id', jedinica);
    const { data, error } = await q;
    if (error) throw error;
    sve.push(...((data || []) as Posjeta[]));
    if (!data || data.length < 1000) break;
  }
  return sve;
}

export default function StatistikaPacijenata() {
  const { patients } = usePatients();
  const { aktivnaJedinicaId } = useCalendar();
  const [posjete, setPosjete] = useState<Posjeta[]>([]);
  const [godina, setGodina] = useState(new Date().getFullYear());
  const [ucitava, setUcitava] = useState(true);

  useEffect(() => {
    setUcitava(true);
    ucitajPosjete(aktivnaJedinicaId || '').then(setPosjete).finally(() => setUcitava(false));
  }, [aktivnaJedinicaId]);

  const s = useMemo(() => {
    const prva = new Map<string, string>();
    const poPacijentu = new Map<string, Set<string>>();
    posjete.forEach((p) => {
      const dan = p.pocetak.slice(0, 10);
      if (!prva.has(p.patient_id)) prva.set(p.patient_id, dan);
      poPacijentu.set(p.patient_id, (poPacijentu.get(p.patient_id) || new Set()).add(dan));
    });
    const g = String(godina);
    const noviPoMjesecu = (gg: number) => Array.from({ length: 12 }, (_, i) => [...prva.values()].filter((d) => d.startsWith(`${gg}-${String(i + 1).padStart(2, '0')}`)).length);
    const lijeceniPoMjesecu = Array.from({ length: 12 }, (_, i) => {
      const pref = `${g}-${String(i + 1).padStart(2, '0')}`;
      const svi = new Set(posjete.filter((p) => p.pocetak.startsWith(pref)).map((p) => p.patient_id));
      const novi = [...svi].filter((id) => prva.get(id)?.startsWith(pref)).length;
      return { mjesec: MJ[i], novi, povratni: svi.size - novi };
    });
    const lijeceniGodina = new Set(posjete.filter((p) => p.pocetak.startsWith(g)).map((p) => p.patient_id)).size;
    const noviGodina = [...prva.values()].filter((d) => d.startsWith(g)).length;

    const brojeviPosjeta = [...poPacijentu.values()].map((x) => x.size);
    const vracaju = brojeviPosjeta.length ? Math.round((brojeviPosjeta.filter((n) => n > 1).length / brojeviPosjeta.length) * 100) : 0;

    // povratak po godini prvog dolaska
    const kohorte = [godina - 2, godina - 1].map((gg) => {
      const ids = [...prva.entries()].filter(([, d]) => d.startsWith(String(gg))).map(([id]) => id);
      const vratili = ids.filter((id) => [...(poPacijentu.get(id) || [])].some((d) => Number(d.slice(0, 4)) > gg)).length;
      return { godina: gg, novi: ids.length, vratili, udio: ids.length ? Math.round((vratili / ids.length) * 100) : 0 };
    });

    // pol i starost (svi pacijenti u bazi)
    const pol = { zenski: 0, muski: 0, nepoznato: 0 };
    const starost: Record<string, number> = { 'do 25': 0, '25–39': 0, '40–59': 0, '60+': 0, Nepoznato: 0 };
    const izvor = new Map<string, number>();
    patients.forEach((p) => {
      if (p.pol === 'zenski') pol.zenski++; else if (p.pol === 'muski') pol.muski++; else pol.nepoznato++;
      const god = p.datum_rodjenja ? differenceInYears(new Date(), new Date(p.datum_rodjenja)) : NaN;
      starost[Number.isNaN(god) ? 'Nepoznato' : god < 25 ? 'do 25' : god < 40 ? '25–39' : god < 60 ? '40–59' : '60+']++;
      const iz = p.izvor_preporuke?.trim() || 'Nije upisano';
      izvor.set(iz, (izvor.get(iz) || 0) + 1);
    });

    // neaktivni: dolazili 2+ puta, a nisu od prije 12 mjeseci
    const granica = format(subMonths(new Date(), 12), 'yyyy-MM-dd');
    const neaktivni = [...poPacijentu.entries()]
      .filter(([, dani]) => dani.size >= 2 && [...dani].sort().at(-1)! < granica)
      .map(([id, dani]) => ({ id, posjeta: dani.size, zadnja: [...dani].sort().at(-1)! }))
      .sort((a, b) => b.posjeta - a.posjeta);

    return {
      lijeceniPoMjesecu, lijeceniGodina, noviGodina, vracaju, kohorte, pol, starost,
      izvor: [...izvor.entries()].sort((a, b) => b[1] - a[1]), neaktivni,
      triGodine: MJ.map((m, i) => ({ mjesec: m, [godina - 2]: noviPoMjesecu(godina - 2)[i], [godina - 1]: noviPoMjesecu(godina - 1)[i], [godina]: noviPoMjesecu(godina)[i] })),
    };
  }, [posjete, patients, godina]);

  const pacijent = useMemo(() => new Map(patients.map((p) => [p.id, p])), [patients]);

  function izvozNeaktivnih() {
    const redovi = s.neaktivni.map((n) => {
      const p = pacijent.get(n.id);
      return { Ime: p?.ime || '', Prezime: p?.prezime || '', Telefon: p?.telefon || '', Email: p?.email || '', 'Broj posjeta': n.posjeta, 'Zadnja posjeta': n.zadnja };
    });
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(redovi), 'Neaktivni pacijenti');
    XLSX.writeFile(wb, `Neaktivni_pacijenti_${format(new Date(), 'yyyy-MM-dd')}.xlsx`);
  }

  const ukupno = patients.length || 1;
  const godine = Array.from({ length: 4 }, (_, i) => new Date().getFullYear() - i);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <select value={godina} onChange={(e) => setGodina(Number(e.target.value))} aria-label="Godina" className="px-3 py-2 border border-control rounded-lg bg-white text-sm">
          {godine.map((g) => <option key={g} value={g}>{g}.</option>)}
        </select>
        {ucitava && <span className="text-sm text-gray-500">Učitavanje posjeta…</span>}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Pacijenata u bazi</p><p className="text-2xl font-semibold tabular-nums">{patients.length}</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Novi u {godina}.</p><p className="text-2xl font-semibold tabular-nums">{s.noviGodina}</p><p className="text-xs text-gray-500">prva posjeta u godini</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Liječeni u {godina}.</p><p className="text-2xl font-semibold tabular-nums">{s.lijeceniGodina}</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Vraćaju se</p><p className="text-2xl font-semibold tabular-nums">{s.vracaju}%</p><p className="text-xs text-gray-500">pacijenata sa 2+ posjete</p></Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-4">
        <Card>
          <h3 className="font-semibold text-gray-900 mb-1">Novi pacijenti po mjesecima</h3>
          <p className="text-sm text-gray-500 mb-3">Poređenje zadnje tri godine</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={s.triGodine} barGap={2}>
                <CartesianGrid vertical={false} stroke="#E0EDED" />
                <XAxis dataKey="mjesec" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} width={32} />
                <Tooltip cursor={{ fill: '#F7FAFA' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                {[godina - 2, godina - 1, godina].map((g, i) => (
                  <Bar key={g} dataKey={String(g)} name={`${g}.`} fill={BOJE_GODINA[i]} radius={[4, 4, 0, 0]} maxBarSize={14} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card>
          <h3 className="font-semibold text-gray-900 mb-1">Liječeni pacijenti po mjesecima, {godina}.</h3>
          <p className="text-sm text-gray-500 mb-3">Novi i pacijenti koji su već dolazili</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={s.lijeceniPoMjesecu}>
                <CartesianGrid vertical={false} stroke="#E0EDED" />
                <XAxis dataKey="mjesec" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={12} width={32} />
                <Tooltip cursor={{ fill: '#F7FAFA' }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="povratni" name="Već dolazili" stackId="a" fill="#3FBDBD" maxBarSize={22} />
                <Bar dataKey="novi" name="Novi" stackId="a" fill="#C4956F" radius={[4, 4, 0, 0]} maxBarSize={22} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div className="grid lg:grid-cols-3 gap-4">
        <Card>
          <h3 className="font-semibold text-gray-900 mb-3">Pol</h3>
          {([['Žene', s.pol.zenski], ['Muškarci', s.pol.muski], ['Nije upisano', s.pol.nepoznato]] as [string, number][]).map(([n, v]) => (
            <Red key={n} naziv={n} vrijednost={v} ukupno={ukupno} />
          ))}
        </Card>
        <Card>
          <h3 className="font-semibold text-gray-900 mb-3">Starost</h3>
          {Object.entries(s.starost).map(([n, v]) => <Red key={n} naziv={n} vrijednost={v} ukupno={ukupno} />)}
        </Card>
        <Card>
          <h3 className="font-semibold text-gray-900 mb-3">Kako su čuli za nas</h3>
          {s.izvor.slice(0, 7).map(([n, v]) => <Red key={n} naziv={n} vrijednost={v} ukupno={ukupno} />)}
        </Card>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-4 items-start">
        <Card>
          <h3 className="font-semibold text-gray-900 mb-1">Ko se vratio naredne godine</h3>
          <p className="text-sm text-gray-500 mb-3">Po godini prvog dolaska</p>
          <table className="w-full text-sm">
            <thead className="text-gray-500"><tr><th className="text-left font-medium py-1">Prvi put</th><th className="text-right font-medium py-1">Novih</th><th className="text-right font-medium py-1">Vratilo se</th></tr></thead>
            <tbody>
              {s.kohorte.map((k) => (
                <tr key={k.godina} className="border-t border-border"><td className="py-1.5">{k.godina}.</td><td className="py-1.5 text-right tabular-nums">{k.novi}</td><td className="py-1.5 text-right tabular-nums">{k.vratili} ({k.udio}%)</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card padding={false} className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-border">
            <div>
              <h3 className="font-semibold text-gray-900">Ne dolaze više od godinu dana</h3>
              <p className="text-sm text-gray-500">Pacijenti sa 2+ posjete čija je zadnja posjeta starija od 12 mjeseci — {s.neaktivni.length}</p>
            </div>
            <Button variant="secondary" size="sm" onClick={izvozNeaktivnih} disabled={!s.neaktivni.length}><Download size={15} /> Excel</Button>
          </div>
          <div className="max-h-80 overflow-y-auto overscroll-contain">
            <table className="w-full text-sm">
              <tbody>
                {s.neaktivni.slice(0, 200).map((n) => {
                  const p = pacijent.get(n.id);
                  return (
                    <tr key={n.id} className="border-t border-border first:border-t-0">
                      <td className="px-4 py-2">{p ? `${p.ime} ${p.prezime}` : '—'}</td>
                      <td className="px-4 py-2 text-gray-600">{p?.telefon || ''}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{n.posjeta} posjeta</td>
                      <td className="px-4 py-2 text-right tabular-nums text-gray-600">{format(new Date(`${n.zadnja}T12:00:00`), 'dd.MM.yyyy.')}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!s.neaktivni.length && <p className="px-4 py-6 text-center text-gray-500 text-sm">Nema takvih pacijenata.</p>}
          </div>
        </Card>
      </div>
    </div>
  );
}

function Red({ naziv, vrijednost, ukupno }: { naziv: string; vrijednost: number; ukupno: number }) {
  const udio = Math.round((vrijednost / ukupno) * 100);
  return (
    <div className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_auto] items-center gap-3 py-1.5 text-sm">
      <span className="truncate text-gray-700">{naziv}</span>
      <span className="h-2 rounded-full bg-gray-100 overflow-hidden" aria-hidden="true"><span className="block h-full rounded-full bg-primary-500" style={{ width: `${udio}%` }} /></span>
      <span className="tabular-nums text-gray-600 whitespace-nowrap">{vrijednost} · {udio}%</span>
    </div>
  );
}
