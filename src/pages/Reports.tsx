import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Download, Printer, TrendingDown, TrendingUp } from 'lucide-react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import Card from '../components/ui/Card';
import Stat from '../components/ui/Stat';
import Button from '../components/ui/Button';
import Tabs from '../components/ui/Tabs';
import GlavnaRadnja from '../components/layout/GlavnaRadnja';
import StatistikaPacijenata from '../components/reports/StatistikaPacijenata';
import Rodjendani from '../components/reports/Rodjendani';
import { useCalendar } from '../contexts/CalendarContext';
import { supabase } from '../lib/supabase';
import { METODA_LABELS } from '../lib/payments';
import { APPOINTMENT_STATUS_LABELS, type Appointment, type Doctor } from '../types';
import { exportToExcel, printToPdf, type ReportExport } from '../lib/exportReport';
import { BREND, VALUTA, iznos } from '../lib/brend';
import {
  DATUM, DATUM_KRATKO, MJESEC_KRATKO, PRESETI, brojDana, danTermina, opsegPreseta,
  poredbeniPeriod, promjena, type PresetPerioda,
} from '../lib/izvjestaji';

// ============================================================
// Izvještaji za vlasnika: jedan period i jedan ljekar za sve,
// a svaki izvještaj na svom tabu, sa poređenjem prema prethodnom periodu.
// ============================================================

type Kartica = 'pregled' | 'novac' | 'usluge' | 'ljekari' | 'materijali' | 'pacijenti' | 'rodjendani';

const KARTICE: { id: Kartica; label: string }[] = [
  { id: 'pregled', label: 'Pregled' },
  { id: 'novac', label: 'Novac' },
  { id: 'usluge', label: 'Usluge' },
  { id: 'ljekari', label: 'Ljekari' },
  { id: 'materijali', label: 'Materijali' },
  { id: 'pacijenti', label: 'Pacijenti' },
  { id: 'rodjendani', label: 'Rođendani' },
];

interface Uplata { iznos: number; metoda: string; fiskalni_status: string | null; datum: string }
interface MaterijalStavka { material_id: string; naziv: string; jedinica: string; kolicina: number; cijena: number; vrijednost: number }

const vrijednostTermina = (a: Appointment) => (a.services || []).reduce((s, x) => s + (Number(x.ukupno) || 0), 0);
const imeLjekara = (d?: Doctor | null) => (d ? `${d.titula || ''} ${d.ime} ${d.prezime}`.trim() : '—');
const jeFiskalna = (u: Uplata) => (u.metoda || '').endsWith('_fiskalni') || u.fiskalni_status === 'success' || u.fiskalni_status === 'done';
const procenat = (dio: number, cijelo: number) => (cijelo > 0 ? (dio / cijelo) * 100 : 0);

function zbirTermina(lista: Appointment[]) {
  const zavrseni = lista.filter((a) => a.status === 'zavrsen');
  const prihod = zavrseni.reduce((s, a) => s + vrijednostTermina(a), 0);
  const otkazano = lista.filter((a) => a.status === 'otkazan').length;
  const nijeDosao = lista.filter((a) => a.status === 'nije_dosao').length;
  return {
    ukupno: lista.length,
    zavrseno: zavrseni.length,
    otkazano,
    nijeDosao,
    ostalo: Math.max(0, lista.length - zavrseni.length - otkazano - nijeDosao),
    prihod,
    prosjek: zavrseni.length ? prihod / zavrseni.length : 0,
    realizacija: procenat(zavrseni.length, lista.length),
    pacijenata: new Set(lista.map((a) => a.patient_id)).size,
  };
}

// ---------- male gradivne komponente ----------

/** Red ispod broja: koliko je to više ili manje nego u periodu poređenja. */
function Promjena({ sad, prije, obrnuto = false, format = (n: number) => String(Math.round(n)) }: {
  sad: number; prije: number; obrnuto?: boolean; format?: (n: number) => string;
}) {
  const p = promjena(sad, prije);
  if (p === null) return <span className="text-gray-500">nema podataka za poređenje</span>;
  const gore = p >= 0.5;
  const dolje = p <= -0.5;
  const dobro = obrnuto ? dolje : gore;
  const lose = obrnuto ? gore : dolje;
  const Ikona = gore ? TrendingUp : TrendingDown;
  return (
    <span className="inline-flex items-center gap-1 flex-wrap">
      {(gore || dolje) && (
        <span className={`inline-flex items-center gap-0.5 font-semibold ${dobro ? 'text-success-ink' : lose ? 'text-danger-ink' : 'text-gray-700'}`}>
          <Ikona size={13} aria-hidden="true" />
          {p > 0 ? '+' : '−'}{Math.abs(p).toFixed(0)}%
        </span>
      )}
      {!gore && !dolje && <span className="font-semibold text-gray-700">isto</span>}
      <span className="text-gray-500">prema {format(prije)}</span>
    </span>
  );
}

function Odjeljak({ naslov, opis, desno, children, bezPaddinga = false }: {
  naslov: string; opis?: ReactNode; desno?: ReactNode; children: ReactNode; bezPaddinga?: boolean;
}) {
  return (
    <Card padding={false} className="overflow-hidden">
      <div className="px-[18px] md:px-6 pt-4 pb-3 flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-gray-900">{naslov}</h3>
          {opis && <p className="text-[13px] text-gray-600 mt-0.5">{opis}</p>}
        </div>
        {desno && <div className="text-[13px] text-gray-600 tabular-nums">{desno}</div>}
      </div>
      <div className={bezPaddinga ? '' : 'px-[18px] md:px-6 pb-5'}>{children}</div>
    </Card>
  );
}

/** Tanka traka udjela (dio od najvećeg ili od ukupnog). */
function Udio({ vrijednost, ton = 'bg-primary-500' }: { vrijednost: number; ton?: string }) {
  return (
    <span className="block h-1.5 rounded-full bg-border/70 overflow-hidden" aria-hidden="true">
      <span className={`block h-full rounded-full ${ton}`} style={{ width: `${Math.min(100, Math.max(0, vrijednost))}%` }} />
    </span>
  );
}

const TH = 'px-4 py-2.5 text-xs font-medium text-gray-600 whitespace-nowrap';
const TD = 'px-4 py-3 tabular-nums whitespace-nowrap';

function Prazno({ children }: { children: ReactNode }) {
  return <p className="py-10 text-center text-sm text-gray-500">{children}</p>;
}

// ---------- stranica ----------

export default function Reports() {
  const { appointments, doctors } = useCalendar();
  const [kartica, setKartica] = useState<Kartica>('pregled');

  const [preset, setPreset] = useState<PresetPerioda>('mjesec');
  const [od, setOd] = useState(() => opsegPreseta('mjesec').od);
  const [doD, setDoD] = useState(() => opsegPreseta('mjesec').do);
  const [ljekar, setLjekar] = useState('all');

  function izaberiPreset(p: Exclude<PresetPerioda, 'rucno'>) {
    const o = opsegPreseta(p);
    setPreset(p); setOd(o.od); setDoD(o.do);
  }

  const ispravanPeriod = !!od && !!doD && od <= doD;
  const poredba = useMemo(() => (ispravanPeriod ? poredbeniPeriod(preset, od, doD) : null), [preset, od, doD, ispravanPeriod]);

  // Termini u periodu i u periodu poređenja (po izabranom ljekaru)
  const { termini, terminiPrije } = useMemo(() => {
    const t: Appointment[] = [];
    const p: Appointment[] = [];
    if (!ispravanPeriod || !poredba) return { termini: t, terminiPrije: p };
    for (const a of appointments) {
      if (ljekar !== 'all' && a.doctor_id !== ljekar) continue;
      const d = danTermina(a.pocetak);
      if (d >= od && d <= doD) t.push(a);
      else if (d >= poredba.od && d <= poredba.do) p.push(a);
    }
    return { termini: t, terminiPrije: p };
  }, [appointments, ljekar, od, doD, poredba, ispravanPeriod]);

  const s = useMemo(() => zbirTermina(termini), [termini]);
  const sPrije = useMemo(() => zbirTermina(terminiPrije), [terminiPrije]);

  // Uplate (ne dijele se po ljekaru) i aktuelni dug
  const [uplate, setUplate] = useState<Uplata[]>([]);
  const [uplatePrije, setUplatePrije] = useState<Uplata[]>([]);
  const [dug, setDug] = useState({ iznos: 0, duznika: 0 });
  useEffect(() => {
    if (!ispravanPeriod || !poredba) return;
    let ziv = true;
    const pocetak = poredba.od < od ? poredba.od : od;
    Promise.all([
      supabase.from('payments').select('iznos, metoda, fiskalni_status, datum').gte('datum', `${pocetak}T00:00:00`).lte('datum', `${doD}T23:59:59`),
      supabase.from('dugovanja').select('preostalo, patient_id').eq('status', 'aktivan'),
    ]).then(([{ data: p }, { data: d }]) => {
      if (!ziv) return;
      const sve = ((p || []) as Uplata[]).map((u) => ({ ...u, iznos: Number(u.iznos) || 0 }));
      setUplate(sve.filter((u) => { const x = danTermina(u.datum); return x >= od && x <= doD; }));
      setUplatePrije(sve.filter((u) => { const x = danTermina(u.datum); return x >= poredba.od && x <= poredba.do; }));
      setDug({
        iznos: (d || []).reduce((sum, x) => sum + Number(x.preostalo || 0), 0),
        duznika: new Set((d || []).map((x) => x.patient_id)).size,
      });
    });
    return () => { ziv = false; };
  }, [od, doD, poredba, ispravanPeriod]);

  const novac = useMemo(() => {
    const ukupno = uplate.reduce((x, u) => x + u.iznos, 0);
    const fiskalno = uplate.filter(jeFiskalna).reduce((x, u) => x + u.iznos, 0);
    const poMetodi = new Map<string, { iznos: number; broj: number }>();
    for (const u of uplate) {
      const k = u.metoda || 'ostalo';
      const v = poMetodi.get(k) || { iznos: 0, broj: 0 };
      v.iznos += u.iznos; v.broj += 1;
      poMetodi.set(k, v);
    }
    return {
      ukupno, fiskalno, bezFiskala: ukupno - fiskalno, broj: uplate.length,
      brojBezFiskala: uplate.filter((u) => !jeFiskalna(u)).length,
      ukupnoPrije: uplatePrije.reduce((x, u) => x + u.iznos, 0),
      metode: [...poMetodi.entries()].map(([metoda, v]) => ({ metoda, ...v })).sort((a, b) => b.iznos - a.iznos),
    };
  }, [uplate, uplatePrije]);

  // Materijali utrošeni u periodu
  const [materijali, setMaterijali] = useState<MaterijalStavka[]>([]);
  const [materijaliUcitava, setMaterijaliUcitava] = useState(true);
  useEffect(() => {
    if (!ispravanPeriod) return;
    let ziv = true;
    let q = supabase.from('material_usage')
      .select('material_id, kolicina, ljekar_id, material:materials(naziv, jedinica_mjere, nabavna_cijena)')
      .gte('datum', od).lte('datum', doD);
    if (ljekar !== 'all') q = q.eq('ljekar_id', ljekar);
    q.then(({ data }) => {
      if (!ziv) return;
      const mapa = new Map<string, MaterijalStavka>();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const u of (data || []) as any[]) {
        const mat = u.material;
        if (!u.material_id || !mat) continue;
        const kolicina = Number(u.kolicina) || 0;
        const cijena = Number(mat.nabavna_cijena) || 0;
        const v = mapa.get(u.material_id);
        if (v) { v.kolicina += kolicina; v.vrijednost += kolicina * cijena; }
        else mapa.set(u.material_id, { material_id: u.material_id, naziv: mat.naziv || '—', jedinica: mat.jedinica_mjere || 'kom', kolicina, cijena, vrijednost: kolicina * cijena });
      }
      setMaterijali([...mapa.values()].sort((a, b) => b.vrijednost - a.vrijednost));
      setMaterijaliUcitava(false);
    });
    return () => { ziv = false; };
  }, [od, doD, ljekar, ispravanPeriod]);
  const materijaliUkupno = useMemo(() => materijali.reduce((x, m) => x + m.vrijednost, 0), [materijali]);

  // Prihod kroz period: po danu, a za duže periode po mjesecu
  const poMjesecu = ispravanPeriod && brojDana(od, doD) > 62;
  const tokPrihoda = useMemo(() => {
    const mapa = new Map<string, number>();
    for (const a of termini) {
      if (a.status !== 'zavrsen') continue;
      const d = danTermina(a.pocetak);
      const k = poMjesecu ? d.slice(0, 7) : d;
      mapa.set(k, (mapa.get(k) || 0) + vrijednostTermina(a));
    }
    return [...mapa.entries()].sort(([a], [b]) => a.localeCompare(b))
      .map(([k, prihod]) => ({ k, oznaka: poMjesecu ? MJESEC_KRATKO(k) : DATUM_KRATKO(k), prihod: Math.round(prihod) }));
  }, [termini, poMjesecu]);

  // Usluge iz završenih termina
  const usluge = useMemo(() => {
    const mapa = new Map<string, { naziv: string; kolicina: number; prihod: number }>();
    for (const a of termini) {
      if (a.status !== 'zavrsen') continue;
      for (const x of a.services || []) {
        const v = mapa.get(x.naziv) || { naziv: x.naziv, kolicina: 0, prihod: 0 };
        v.kolicina += Number(x.kolicina) || 0;
        v.prihod += Number(x.ukupno) || 0;
        mapa.set(x.naziv, v);
      }
    }
    return [...mapa.values()].sort((a, b) => b.prihod - a.prihod);
  }, [termini]);

  // Ljekari
  const poLjekaru = useMemo(() => doctors.map((d) => {
    const z = zbirTermina(termini.filter((a) => a.doctor_id === d.id));
    return { doctor: d, ...z };
  }).filter((r) => r.ukupno > 0).sort((a, b) => b.prihod - a.prihod), [doctors, termini]);

  // ---------- izvoz ----------
  function izvoz(): ReportExport {
    const nazivLjekara = ljekar === 'all' ? 'Svi ljekari' : imeLjekara(doctors.find((d) => d.id === ljekar));
    return {
      title: `Izvještaj — ${BREND.naziv}`,
      subtitle: `Period: ${DATUM(od)} — ${DATUM(doD)}  |  Ljekar: ${nazivLjekara}`,
      sheets: [
        {
          name: 'Sažetak',
          columns: [{ key: 'metric', label: 'Pokazatelj' }, { key: 'value', label: 'Vrijednost', format: 'number' }, { key: 'prije', label: 'Period poređenja', format: 'number' }],
          rows: [
            { metric: `Prihod od završenih termina (${VALUTA})`, value: Number(s.prihod.toFixed(2)), prije: Number(sPrije.prihod.toFixed(2)) },
            { metric: `Naplaćeno (${VALUTA})`, value: Number(novac.ukupno.toFixed(2)), prije: Number(novac.ukupnoPrije.toFixed(2)) },
            { metric: 'Termina ukupno', value: s.ukupno, prije: sPrije.ukupno },
            { metric: 'Završenih termina', value: s.zavrseno, prije: sPrije.zavrseno },
            { metric: 'Realizacija %', value: Number(s.realizacija.toFixed(1)), prije: Number(sPrije.realizacija.toFixed(1)) },
            { metric: `Prosjek po završenom terminu (${VALUTA})`, value: Number(s.prosjek.toFixed(2)), prije: Number(sPrije.prosjek.toFixed(2)) },
            { metric: 'Otkazano', value: s.otkazano, prije: sPrije.otkazano },
            { metric: 'Nije došao', value: s.nijeDosao, prije: sPrije.nijeDosao },
            { metric: 'Pacijenata', value: s.pacijenata, prije: sPrije.pacijenata },
            { metric: `Fiskalizovano (${VALUTA})`, value: Number(novac.fiskalno.toFixed(2)), prije: '' },
            { metric: `Bez fiskalnog računa (${VALUTA})`, value: Number(novac.bezFiskala.toFixed(2)), prije: '' },
            { metric: `Aktuelni dug pacijenata (${VALUTA})`, value: Number(dug.iznos.toFixed(2)), prije: '' },
            { metric: `Utrošeni materijali (${VALUTA})`, value: Number(materijaliUkupno.toFixed(2)), prije: '' },
          ],
        },
        {
          name: 'Naplata po načinu',
          columns: [{ key: 'metoda', label: 'Način plaćanja' }, { key: 'broj', label: 'Uplata', format: 'number' }, { key: 'iznos', label: `Iznos (${VALUTA})`, format: 'currency' }],
          rows: novac.metode.map((m) => ({ metoda: METODA_LABELS[m.metoda] || m.metoda, broj: m.broj, iznos: Number(m.iznos.toFixed(2)) })),
        },
        {
          name: 'Usluge',
          columns: [{ key: 'naziv', label: 'Usluga' }, { key: 'kolicina', label: 'Količina', format: 'number' }, { key: 'prihod', label: `Prihod (${VALUTA})`, format: 'currency' }, { key: 'udio', label: 'Udio %', format: 'percent' }],
          rows: usluge.map((u) => ({ naziv: u.naziv, kolicina: u.kolicina, prihod: Number(u.prihod.toFixed(2)), udio: Number(procenat(u.prihod, s.prihod).toFixed(1)) })),
        },
        {
          name: 'Ljekari',
          columns: [
            { key: 'ime', label: 'Ljekar' }, { key: 'ukupno', label: 'Termini', format: 'number' }, { key: 'zavrseno', label: 'Završeno', format: 'number' },
            { key: 'realizacija', label: 'Realizacija %', format: 'percent' }, { key: 'prihod', label: `Prihod (${VALUTA})`, format: 'currency' },
            { key: 'prosjek', label: `Prosjek (${VALUTA})`, format: 'currency' }, { key: 'otkazano', label: 'Otkazano', format: 'number' },
            { key: 'nijeDosao', label: 'Nije došao', format: 'number' }, { key: 'pacijenata', label: 'Pacijenata', format: 'number' },
          ],
          rows: poLjekaru.map((r) => ({
            ime: imeLjekara(r.doctor), ukupno: r.ukupno, zavrseno: r.zavrseno, realizacija: Number(r.realizacija.toFixed(1)),
            prihod: Number(r.prihod.toFixed(2)), prosjek: Number(r.prosjek.toFixed(2)), otkazano: r.otkazano, nijeDosao: r.nijeDosao, pacijenata: r.pacijenata,
          })),
        },
        {
          name: 'Materijali',
          columns: [
            { key: 'naziv', label: 'Materijal' }, { key: 'kolicina', label: 'Količina', format: 'number' }, { key: 'jedinica', label: 'Jedinica' },
            { key: 'cijena', label: 'Nabavna cijena', format: 'currency' }, { key: 'vrijednost', label: `Vrijednost (${VALUTA})`, format: 'currency' },
          ],
          rows: materijali.map((m) => ({ naziv: m.naziv, kolicina: Number(m.kolicina.toFixed(2)), jedinica: m.jedinica, cijena: Number(m.cijena.toFixed(2)), vrijednost: Number(m.vrijednost.toFixed(2)) })),
        },
        {
          name: 'Termini',
          columns: [
            { key: 'datum', label: 'Datum' }, { key: 'vrijeme', label: 'Vrijeme' }, { key: 'pacijent', label: 'Pacijent' }, { key: 'ljekar', label: 'Ljekar' },
            { key: 'usluge', label: 'Usluge' }, { key: 'status', label: 'Status' }, { key: 'iznos', label: `Iznos (${VALUTA})`, format: 'currency' },
          ],
          rows: termini.map((a) => {
            const d = new Date(a.pocetak);
            const p = a.patient as { ime?: string; prezime?: string } | undefined;
            return {
              datum: DATUM(danTermina(a.pocetak)),
              vrijeme: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`,
              pacijent: p ? `${p.ime || ''} ${p.prezime || ''}`.trim() : '—',
              ljekar: imeLjekara(doctors.find((x) => x.id === a.doctor_id)),
              usluge: (a.services || []).map((x) => x.naziv).join(', ') || '—',
              status: APPOINTMENT_STATUS_LABELS[a.status] || a.status,
              iznos: Number(vrijednostTermina(a).toFixed(2)),
            };
          }),
        },
      ],
    };
  }

  const izvjestajPerioda = kartica !== 'pacijenti' && kartica !== 'rodjendani';
  const cijelo = (n: number) => iznos(n, 0);

  return (
    <div className="max-w-7xl">
      {izvjestajPerioda && (
        <GlavnaRadnja className="mb-4">
          <Button variant="secondary" onClick={() => printToPdf(izvoz())} disabled={!ispravanPeriod}>
            <Printer size={15} aria-hidden="true" /> PDF
          </Button>
          <Button variant="secondary" onClick={() => exportToExcel(izvoz())} disabled={!ispravanPeriod}>
            <Download size={15} aria-hidden="true" /> Excel
          </Button>
        </GlavnaRadnja>
      )}

      <Tabs<Kartica> label="Izvještaji" active={kartica} onChange={setKartica} tabs={KARTICE} />

      {kartica === 'pacijenti' && <StatistikaPacijenata />}
      {kartica === 'rodjendani' && <Rodjendani />}

      {izvjestajPerioda && (
        <div className="space-y-5">
          {/* Period i ljekar važe za sve izvještaje sa periodom */}
          <div className="kartica px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="flex flex-wrap gap-1 bg-border/60 rounded-xl p-1" role="group" aria-label="Period">
              {PRESETI.map(([k, n]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => izaberiPreset(k as Exclude<PresetPerioda, 'rucno'>)}
                  aria-pressed={preset === k}
                  className={`px-3 py-1.5 text-sm rounded-[9px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${preset === k ? 'bg-white shadow-sm text-gray-900 font-medium' : 'text-gray-600 hover:text-gray-900'}`}
                >
                  {n}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <input type="date" aria-label="Od datuma" value={od} max={doD || undefined}
                onChange={(e) => { setOd(e.target.value); setPreset('rucno'); }}
                className="min-h-9 px-3 py-1.5 border border-control rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-focus" />
              <span className="text-gray-500" aria-hidden="true">–</span>
              <input type="date" aria-label="Do datuma" value={doD} min={od || undefined}
                onChange={(e) => { setDoD(e.target.value); setPreset('rucno'); }}
                className="min-h-9 px-3 py-1.5 border border-control rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-focus" />
            </div>
            {kartica !== 'novac' && (
              <select aria-label="Ljekar" value={ljekar} onChange={(e) => setLjekar(e.target.value)}
                className="min-h-9 px-3 py-1.5 border border-control rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-focus">
                <option value="all">Svi ljekari</option>
                {doctors.map((d) => <option key={d.id} value={d.id}>{imeLjekara(d)}</option>)}
              </select>
            )}
            {poredba && (
              <p className="text-[13px] text-gray-600 md:ms-auto">
                Poređenje: {poredba.naziv} ({DATUM_KRATKO(poredba.od)} – {DATUM(poredba.do)})
              </p>
            )}
          </div>

          {!ispravanPeriod && <Card className="text-sm text-danger-ink">Datum „od“ mora biti prije datuma „do“.</Card>}

          {ispravanPeriod && kartica === 'pregled' && (
            <>
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                <Stat naslov="Prihod" vrijednost={cijelo(s.prihod)} ton="teal"
                  opis={<Promjena sad={s.prihod} prije={sPrije.prihod} format={cijelo} />} />
                <Stat naslov="Naplaćeno" vrijednost={cijelo(novac.ukupno)}
                  opis={<Promjena sad={novac.ukupno} prije={novac.ukupnoPrije} format={cijelo} />} />
                <Stat naslov="Završeni termini" vrijednost={s.zavrseno}
                  opis={<Promjena sad={s.zavrseno} prije={sPrije.zavrseno} />} />
                <Stat naslov="Prosjek po terminu" vrijednost={cijelo(s.prosjek)}
                  opis={<Promjena sad={s.prosjek} prije={sPrije.prosjek} format={cijelo} />} />
              </div>

              <Odjeljak
                naslov={poMjesecu ? 'Prihod po mjesecima' : 'Prihod po danima'}
                opis="Zbir usluga iz završenih termina"
                desno={<>Ukupno <strong className="text-gray-900">{cijelo(s.prihod)}</strong></>}
              >
                {tokPrihoda.length ? (
                  <ResponsiveContainer width="100%" height={240}>
                    <BarChart data={tokPrihoda} margin={{ left: 0, right: 4, top: 8, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke="var(--color-border)" />
                      <XAxis dataKey="oznaka" tick={{ fontSize: 11, fill: 'var(--color-neutral-ink)' }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={8} />
                      <YAxis tick={{ fontSize: 11, fill: 'var(--color-neutral-ink)' }} axisLine={false} tickLine={false} width={56}
                        tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v))} />
                      <Tooltip cursor={{ fill: 'var(--color-primary-50)' }} formatter={(v) => [cijelo(Number(v)), 'Prihod']} labelFormatter={(l) => String(l)} />
                      <Bar dataKey="prihod" fill="var(--color-primary-500)" radius={[4, 4, 0, 0]} maxBarSize={36} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : <Prazno>U ovom periodu nema završenih termina.</Prazno>}
              </Odjeljak>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                <Odjeljak naslov="Ishod termina" desno={<>{s.ukupno} termina</>}>
                  {s.ukupno ? (
                    <>
                      <p className="text-2xl font-semibold tabular-nums text-gray-900">
                        {s.realizacija.toFixed(0)}% <span className="text-sm font-medium text-gray-600">realizacija</span>
                      </p>
                      <p className="text-[13px] mb-3"><Promjena sad={s.realizacija} prije={sPrije.realizacija} format={(n) => `${n.toFixed(0)}%`} /></p>
                      <div className="flex h-3 rounded-full overflow-hidden bg-border/60" aria-hidden="true">
                        <div className="bg-primary-700" style={{ width: `${procenat(s.zavrseno, s.ukupno)}%` }} />
                        <div className="bg-primary-200" style={{ width: `${procenat(s.ostalo, s.ukupno)}%` }} />
                        <div className="bg-warning" style={{ width: `${procenat(s.otkazano, s.ukupno)}%` }} />
                        <div className="bg-danger" style={{ width: `${procenat(s.nijeDosao, s.ukupno)}%` }} />
                      </div>
                      <ul className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                        {([
                          ['bg-primary-700', 'Završeno', s.zavrseno],
                          ['bg-primary-200', 'Zakazano, u toku', s.ostalo],
                          ['bg-warning', 'Otkazano', s.otkazano],
                          ['bg-danger', 'Nije došao', s.nijeDosao],
                        ] as [string, string, number][]).map(([boja, naziv, broj]) => (
                          <li key={naziv} className="flex items-center gap-2 min-w-0">
                            <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${boja}`} aria-hidden="true" />
                            <span className="text-gray-700 truncate">{naziv}</span>
                            <span className="ms-auto tabular-nums text-gray-900 font-medium">{broj}</span>
                            <span className="w-10 text-end tabular-nums text-gray-500">{procenat(broj, s.ukupno).toFixed(0)}%</span>
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : <Prazno>U ovom periodu nema termina.</Prazno>}
                </Odjeljak>

                <Odjeljak
                  naslov="Najjače usluge"
                  opis="Pet usluga sa najvećim prihodom"
                  desno={usluge.length > 5 ? <button type="button" onClick={() => setKartica('usluge')} className="text-primary-700 font-medium hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-focus rounded">Sve usluge</button> : undefined}
                >
                  {usluge.length ? (
                    <ul className="space-y-3">
                      {usluge.slice(0, 5).map((u) => (
                        <li key={u.naziv}>
                          <div className="flex items-baseline gap-3 text-sm">
                            <span className="text-gray-900 truncate flex-1">{u.naziv}</span>
                            <span className="text-gray-500 tabular-nums">{u.kolicina}×</span>
                            <span className="text-gray-900 font-semibold tabular-nums w-24 text-end">{cijelo(u.prihod)}</span>
                          </div>
                          <div className="mt-1.5"><Udio vrijednost={procenat(u.prihod, usluge[0].prihod)} /></div>
                        </li>
                      ))}
                    </ul>
                  ) : <Prazno>Nema završenih usluga u periodu.</Prazno>}
                </Odjeljak>
              </div>

              {(novac.bezFiskala > 0 || dug.iznos > 0 || s.nijeDosao > 0) && (
                <Odjeljak naslov="Za provjeru" opis="Stvari koje traže pažnju u ovom periodu">
                  <ul className="divide-y divide-border text-sm">
                    {novac.bezFiskala > 0 && (
                      <li className="py-2.5 flex items-center gap-3">
                        <span className="flex-1 text-gray-700">Naplaćeno bez fiskalnog računa ({novac.brojBezFiskala} uplata)</span>
                        <span className="font-semibold tabular-nums text-warning-ink">{cijelo(novac.bezFiskala)}</span>
                      </li>
                    )}
                    {dug.iznos > 0 && (
                      <li className="py-2.5 flex items-center gap-3">
                        <span className="flex-1 text-gray-700">Aktuelni dug pacijenata ({dug.duznika} dužnika, bez obzira na period)</span>
                        <span className="font-semibold tabular-nums text-danger-ink">{cijelo(dug.iznos)}</span>
                      </li>
                    )}
                    {s.nijeDosao > 0 && (
                      <li className="py-2.5 flex items-center gap-3">
                        <span className="flex-1 text-gray-700">Pacijenti koji nisu došli na termin</span>
                        <span className="font-semibold tabular-nums text-gray-900">{s.nijeDosao} ({procenat(s.nijeDosao, s.ukupno).toFixed(0)}%)</span>
                      </li>
                    )}
                  </ul>
                </Odjeljak>
              )}
            </>
          )}

          {ispravanPeriod && kartica === 'novac' && (
            <>
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                <Stat naslov="Naplaćeno" vrijednost={cijelo(novac.ukupno)} ton="zelena"
                  opis={<Promjena sad={novac.ukupno} prije={novac.ukupnoPrije} format={cijelo} />} />
                <Stat naslov="Fiskalizovano" vrijednost={cijelo(novac.fiskalno)}
                  opis={`${procenat(novac.fiskalno, novac.ukupno).toFixed(0)}% naplaćenog`} />
                <Stat naslov="Bez fiskalnog računa" vrijednost={cijelo(novac.bezFiskala)} ton={novac.bezFiskala > 0 ? 'zuta' : 'bez'}
                  opis={`${novac.brojBezFiskala} uplata`} />
                <Stat naslov="Dug pacijenata" vrijednost={cijelo(dug.iznos)} ton={dug.iznos > 0 ? 'crvena' : 'bez'}
                  opis={`${dug.duznika} dužnika, danas`} />
              </div>

              <Odjeljak
                naslov="Naplata po načinu plaćanja"
                opis="Sve uplate u periodu; uplate se ne vode po ljekaru"
                desno={<>{novac.broj} uplata · <strong className="text-gray-900">{cijelo(novac.ukupno)}</strong></>}
                bezPaddinga
              >
                {novac.metode.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className={`${TH} text-start`}>Način plaćanja</th>
                          <th className={`${TH} text-end`}>Uplata</th>
                          <th className={`${TH} text-end`}>Iznos</th>
                          <th className={`${TH} text-start w-[35%] min-w-[8rem]`}>Udio</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {novac.metode.map((m) => (
                          <tr key={m.metoda}>
                            <td className="px-4 py-3 text-gray-900">{METODA_LABELS[m.metoda] || m.metoda}</td>
                            <td className={`${TD} text-end text-gray-600`}>{m.broj}</td>
                            <td className={`${TD} text-end font-semibold text-gray-900`}>{cijelo(m.iznos)}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center gap-2">
                                <span className="flex-1"><Udio vrijednost={procenat(m.iznos, novac.ukupno)} /></span>
                                <span className="w-10 text-end tabular-nums text-gray-600">{procenat(m.iznos, novac.ukupno).toFixed(0)}%</span>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <Prazno>U ovom periodu nema uplata.</Prazno>}
              </Odjeljak>

              {novac.ukupno > 0 && (
                <Odjeljak naslov="Udio fiskalizacije" desno={<strong className="text-gray-900">{procenat(novac.fiskalno, novac.ukupno).toFixed(0)}%</strong>}>
                  <div className="flex h-3 rounded-full overflow-hidden bg-warning-surface" aria-hidden="true">
                    <div className="bg-primary-700" style={{ width: `${procenat(novac.fiskalno, novac.ukupno)}%` }} />
                  </div>
                  <div className="flex justify-between mt-2 text-[13px] text-gray-600 tabular-nums">
                    <span>Fiskalno {cijelo(novac.fiskalno)}</span>
                    <span>Bez fiskala {cijelo(novac.bezFiskala)}</span>
                  </div>
                </Odjeljak>
              )}
            </>
          )}

          {ispravanPeriod && kartica === 'usluge' && (
            <Odjeljak
              naslov="Prihod po uslugama"
              opis="Iz završenih termina, od najveće ka najmanjoj"
              desno={<>{usluge.length} usluga · <strong className="text-gray-900">{cijelo(s.prihod)}</strong></>}
              bezPaddinga
            >
              {usluge.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className={`${TH} text-start`}>Usluga</th>
                        <th className={`${TH} text-end`}>Količina</th>
                        <th className={`${TH} text-end`}>Prosječno</th>
                        <th className={`${TH} text-end`}>Prihod</th>
                        <th className={`${TH} text-start w-[28%] min-w-[8rem]`}>Udio u prihodu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {usluge.map((u) => (
                        <tr key={u.naziv}>
                          <td className="px-4 py-3 text-gray-900 min-w-[12rem]">{u.naziv}</td>
                          <td className={`${TD} text-end text-gray-600`}>{u.kolicina}</td>
                          <td className={`${TD} text-end text-gray-600`}>{cijelo(u.kolicina ? u.prihod / u.kolicina : 0)}</td>
                          <td className={`${TD} text-end font-semibold text-gray-900`}>{cijelo(u.prihod)}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="flex-1"><Udio vrijednost={procenat(u.prihod, usluge[0].prihod)} /></span>
                              <span className="w-10 text-end tabular-nums text-gray-600">{procenat(u.prihod, s.prihod).toFixed(0)}%</span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Prazno>Nema završenih usluga u periodu.</Prazno>}
            </Odjeljak>
          )}

          {ispravanPeriod && kartica === 'ljekari' && (
            <Odjeljak
              naslov="Učinak po ljekaru"
              opis="Ljekari koji su imali termine u periodu, po prihodu"
              desno={<strong className="text-gray-900">{cijelo(s.prihod)}</strong>}
              bezPaddinga
            >
              {poLjekaru.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-gray-50">
                      <tr>
                        <th className={`${TH} text-start`}>Ljekar</th>
                        <th className={`${TH} text-end`}>Završeno / ukupno</th>
                        <th className={`${TH} text-end`}>Realizacija</th>
                        <th className={`${TH} text-end`}>Otkazano / nije došao</th>
                        <th className={`${TH} text-end`}>Pacijenata</th>
                        <th className={`${TH} text-end`}>Prosjek</th>
                        <th className={`${TH} text-end`}>Prihod</th>
                        <th className={`${TH} text-start min-w-[7rem]`}>Udio</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {poLjekaru.map((r) => (
                        <tr key={r.doctor.id}>
                          <td className="px-4 py-3 text-gray-900 font-medium whitespace-nowrap">{imeLjekara(r.doctor)}</td>
                          <td className={`${TD} text-end text-gray-600`}>{r.zavrseno} / {r.ukupno}</td>
                          <td className={`${TD} text-end font-medium ${r.realizacija >= 80 ? 'text-success-ink' : r.realizacija < 60 ? 'text-warning-ink' : 'text-gray-900'}`}>{r.realizacija.toFixed(0)}%</td>
                          <td className={`${TD} text-end text-gray-600`}>{r.otkazano} / {r.nijeDosao}</td>
                          <td className={`${TD} text-end text-gray-600`}>{r.pacijenata}</td>
                          <td className={`${TD} text-end text-gray-600`}>{cijelo(r.prosjek)}</td>
                          <td className={`${TD} text-end font-semibold text-gray-900`}>{cijelo(r.prihod)}</td>
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2">
                              <span className="flex-1"><Udio vrijednost={procenat(r.prihod, poLjekaru[0].prihod)} /></span>
                              <span className="w-10 text-end tabular-nums text-gray-600">{procenat(r.prihod, s.prihod).toFixed(0)}%</span>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <Prazno>U ovom periodu nema termina.</Prazno>}
            </Odjeljak>
          )}

          {ispravanPeriod && kartica === 'materijali' && (
            <>
              <div className="grid grid-cols-2 xl:grid-cols-4 gap-3">
                <Stat naslov="Utrošeno materijala" vrijednost={cijelo(materijaliUkupno)} opis={`${materijali.length} vrsta, po nabavnoj cijeni`} />
                <Stat naslov="Udio u prihodu" vrijednost={`${procenat(materijaliUkupno, s.prihod).toFixed(1)}%`} opis={`od ${cijelo(s.prihod)} prihoda`} />
              </div>
              <Odjeljak naslov="Utrošeni materijali" opis="Od najveće vrijednosti ka najmanjoj" bezPaddinga
                desno={<strong className="text-gray-900">{iznos(materijaliUkupno, 2)}</strong>}>
                {materijaliUcitava ? <Prazno>Učitavanje…</Prazno> : materijali.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="bg-gray-50">
                        <tr>
                          <th className={`${TH} text-start`}>Materijal</th>
                          <th className={`${TH} text-end`}>Količina</th>
                          <th className={`${TH} text-end`}>Nabavna cijena</th>
                          <th className={`${TH} text-end`}>Vrijednost</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {materijali.map((m) => (
                          <tr key={m.material_id}>
                            <td className="px-4 py-3 text-gray-900 min-w-[12rem]">{m.naziv}</td>
                            <td className={`${TD} text-end text-gray-600`}>{Number(m.kolicina.toFixed(2))} {m.jedinica}</td>
                            <td className={`${TD} text-end text-gray-600`}>{iznos(m.cijena, 2)}</td>
                            <td className={`${TD} text-end font-semibold text-gray-900`}>{iznos(m.vrijednost, 2)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-border bg-gray-50">
                          <td className="px-4 py-3 font-semibold text-gray-900" colSpan={3}>Ukupno</td>
                          <td className={`${TD} text-end font-semibold text-gray-900`}>{iznos(materijaliUkupno, 2)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                ) : <Prazno>U ovom periodu nije evidentiran utrošak materijala.</Prazno>}
              </Odjeljak>
            </>
          )}
        </div>
      )}
    </div>
  );
}
