import { useEffect, useMemo, useState } from 'react';
import { format } from 'date-fns';
import * as XLSX from 'xlsx';
import { Download, Printer, SlidersHorizontal } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import { supabase } from '../../lib/supabase';
import { eur, r2, ucitajFakture, ucitajKategorije, type KategorijaTroska, type UlaznaFaktura } from '../../lib/nabavka';
import { obracunajGodinu, opisPravila, praviloZaMjesec, ucitajPravila, type PraviloZarade } from '../../lib/zarade';
import { useCalendar } from '../../contexts/CalendarContext';
import ObracunZaradeForma from '../../components/backoffice/ObracunZaradeForma';
import type { Doctor } from '../../types';

// Troškovi po kategorijama i rezultat (naplaćeno − troškovi) po mjesecima.
// Naplaćeno = naplate (bez plaćanja vaučerom, to nije nov novac) + uplate dugova.
// Troškovi = ulazne fakture po mjesecu knjiženja, sa PDV-om (kao na računu).
// Pretporez = PDV sa faktura označenih "za odbitak" — za knjigovođu.
// Zarade osoblja = po pravilu svake osobe (fiksno + % prihoda + po terminu), vidi lib/zarade.ts.
// Rezultat = naplaćeno − troškovi − zarade.

const MJESECI = ['Jan', 'Feb', 'Mar', 'Apr', 'Maj', 'Jun', 'Jul', 'Avg', 'Sep', 'Okt', 'Nov', 'Dec'];
const MJESECI_PUNO = ['januar', 'februar', 'mart', 'april', 'maj', 'jun', 'jul', 'avgust', 'septembar', 'oktobar', 'novembar', 'decembar'];
const BEZ = '__bez__';
const imeOsobe = (d: Doctor) => `${d.titula || ''} ${d.ime} ${d.prezime}`.trim();

interface Prihod { mjesec: number; iznos: number }

export default function TroskoviIZarada() {
  const sad = new Date();
  const [godina, setGodina] = useState(sad.getFullYear());
  const [mjesec, setMjesec] = useState<number | null>(sad.getMonth()); // null = cijela godina
  const [fakture, setFakture] = useState<UlaznaFaktura[]>([]);
  const [kategorije, setKategorije] = useState<KategorijaTroska[]>([]);
  const [prihodi, setPrihodi] = useState<Prihod[]>([]);
  const [ucitava, setUcitava] = useState(true);
  const [pravila, setPravila] = useState<PraviloZarade[]>([]);
  const [podesava, setPodesava] = useState<Doctor | null>(null);
  const { appointments, doctors } = useCalendar();

  // Učitavanje za izabranu godinu; „ucitava“ se gasi kad stignu podaci (ponovno učitavanje ne briše prikaz).
  useEffect(() => {
    let ziv = true;
    const od = `${godina}-01-01T00:00:00`;
    const doK = `${godina}-12-31T23:59:59`;
    Promise.all([
      ucitajFakture({ od: `${godina}-01`, do: `${godina}-12` }),
      ucitajKategorije(),
      supabase.from('payments').select('iznos, metoda, datum').gte('datum', od).lte('datum', doK),
      supabase.from('uplate_duga').select('iznos, datum').gte('datum', `${godina}-01-01`).lte('datum', `${godina}-12-31`),
      ucitajPravila().catch(() => [] as PraviloZarade[]),
    ]).then(([f, k, pay, upl, pr]) => {
      if (!ziv) return;
      const p: Prihod[] = [];
      (pay.data || []).filter((x) => !String(x.metoda || '').startsWith('vaucer')).forEach((x) => p.push({ mjesec: new Date(x.datum).getMonth(), iznos: Number(x.iznos) || 0 }));
      (upl.data || []).forEach((x) => p.push({ mjesec: new Date(x.datum).getMonth(), iznos: Number(x.iznos) || 0 }));
      setFakture(f); setKategorije(k); setPrihodi(p); setPravila(pr);
      setUcitava(false);
    });
    return () => { ziv = false; };
  }, [godina]);

  const mj = (f: UlaznaFaktura) => Number(f.obracunski_period.slice(5, 7)) - 1;
  const uPeriodu = useMemo(() => fakture.filter((f) => mjesec === null || mj(f) === mjesec), [fakture, mjesec]);

  const poKategoriji = useMemo(() => {
    const m = new Map<string, { iznos: number; broj: number }>();
    uPeriodu.forEach((f) => {
      const k = f.kategorija_id || BEZ;
      const x = m.get(k) || { iznos: 0, broj: 0 };
      m.set(k, { iznos: x.iznos + Number(f.ukupno), broj: x.broj + 1 });
    });
    return [...m.entries()].map(([id, x]) => ({ id, ...x, iznos: r2(x.iznos) })).sort((a, b) => b.iznos - a.iznos);
  }, [uPeriodu]);

  const ukupnoTroskovi = r2(uPeriodu.reduce((s, f) => s + Number(f.ukupno), 0));
  const pretporez = r2(uPeriodu.filter((f) => f.za_odbitak_pdv).reduce((s, f) => s + Number(f.pdv), 0));
  const naplaceno = r2(prihodi.filter((p) => mjesec === null || p.mjesec === mjesec).reduce((s, p) => s + p.iznos, 0));

  // Zarade osoblja: po mjesecima godine, pa zbir za izabrani mjesec ili cijelu godinu
  const zaradePoOsobi = useMemo(() => obracunajGodinu(pravila, appointments, doctors, godina), [pravila, appointments, doctors, godina]);
  const tekuciMjesec = godina === sad.getFullYear() ? sad.getMonth() : 11;
  const zarade = doctors.map((d) => {
    const red = zaradePoOsobi.get(d.id) || [];
    const izabrani = mjesec === null ? red : red.slice(mjesec, mjesec + 1);
    const pravilo = praviloZaMjesec(pravila, d.id, godina, mjesec ?? tekuciMjesec);
    return {
      osoba: d,
      pravilo,
      prihod: r2(izabrani.reduce((x, m) => x + m.prihod, 0)),
      termini: izabrani.reduce((x, m) => x + m.termini, 0),
      zarada: r2(izabrani.reduce((x, m) => x + m.zarada, 0)),
    };
  }).sort((a, b) => b.zarada - a.zarada || a.osoba.prezime.localeCompare(b.osoba.prezime));
  const ukupnoZarade = r2(zarade.reduce((x, z) => x + z.zarada, 0));
  const bezPravila = zarade.filter((z) => !z.pravilo).length;
  const zaradeMjesecno = useMemo(() => Array.from({ length: 12 }, (_, i) => r2([...zaradePoOsobi.values()].reduce((x, red) => x + red[i].zarada, 0))), [zaradePoOsobi]);
  const razlika = r2(naplaceno - ukupnoTroskovi - ukupnoZarade);
  const kat = (id: string) => (id === BEZ ? { naziv: 'Bez kategorije', boja: '#d97706' } : kategorije.find((k) => k.id === id) || { naziv: 'Nepoznata', boja: '#94a3b8' });

  // Godišnja tabela: kategorija × mjesec
  const matrica = useMemo(() => {
    const kljucevi = [...new Set(fakture.map((f) => f.kategorija_id || BEZ))];
    const redovi = kljucevi.map((k) => {
      const po = Array.from({ length: 12 }, (_, i) => r2(fakture.filter((f) => (f.kategorija_id || BEZ) === k && mj(f) === i).reduce((s, f) => s + Number(f.ukupno), 0)));
      return { id: k, po, ukupno: r2(po.reduce((a, b) => a + b, 0)) };
    }).sort((a, b) => b.ukupno - a.ukupno);
    const troskovi = Array.from({ length: 12 }, (_, i) => r2(redovi.reduce((s, r) => s + r.po[i], 0)));
    const prihod = Array.from({ length: 12 }, (_, i) => r2(prihodi.filter((p) => p.mjesec === i).reduce((s, p) => s + p.iznos, 0)));
    return { redovi, troskovi, prihod, rezultat: prihod.map((p, i) => r2(p - troskovi[i] - zaradeMjesecno[i])) };
  }, [fakture, prihodi, zaradeMjesecno]);

  const nazivPerioda = mjesec === null ? `${godina}. godina` : `${MJESECI_PUNO[mjesec]} ${godina}.`;

  function izvozUExcel() {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
      { Stavka: 'Naplaćeno', Iznos: naplaceno }, { Stavka: 'Troškovi (ulazne fakture sa PDV-om)', Iznos: ukupnoTroskovi },
      { Stavka: 'Zarade osoblja', Iznos: ukupnoZarade },
      { Stavka: 'Rezultat (naplaćeno − troškovi − zarade)', Iznos: razlika }, { Stavka: 'Pretporez (PDV za odbitak)', Iznos: pretporez },
    ]), 'Rezime');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(zarade.map((z) => ({
      Osoba: imeOsobe(z.osoba), Obračun: opisPravila(z.pravilo, eur), 'Završeni termini': z.termini, Prihod: z.prihod, Zarada: z.zarada,
    }))), 'Zarade osoblja');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(poKategoriji.map((k) => ({ Kategorija: kat(k.id).naziv, Faktura: k.broj, Iznos: k.iznos, 'Udio %': ukupnoTroskovi ? r2((k.iznos / ukupnoTroskovi) * 100) : 0 }))), 'Po kategorijama');
    const red = (naziv: string, vr: number[]) => Object.fromEntries([['Stavka', naziv], ...MJESECI.map((m, i) => [m, vr[i]]), ['Ukupno', r2(vr.reduce((a, b) => a + b, 0))]]);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([
      red('Naplaćeno', matrica.prihod), ...matrica.redovi.map((r) => red(kat(r.id).naziv, r.po)), red('Troškovi ukupno', matrica.troskovi), red('Zarade osoblja', zaradeMjesecno), red('Rezultat', matrica.rezultat),
    ]), `Po mjesecima ${godina}`);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(uPeriodu.map((f) => ({
      Mjesec: f.obracunski_period, Datum: f.datum_fakture, Dobavljač: f.dobavljac?.naziv || '', PIB: f.dobavljac?.pib || '', Broj: f.broj_fakture,
      Kategorija: kat(f.kategorija_id || BEZ).naziv, 'Bez PDV-a': Number(f.iznos_bez_pdv), PDV: Number(f.pdv), Ukupno: Number(f.ukupno), 'Za odbitak': f.za_odbitak_pdv ? 'DA' : 'NE',
    }))), 'Fakture');
    XLSX.writeFile(wb, `Troskovi_${mjesec === null ? godina : `${godina}-${String(mjesec + 1).padStart(2, '0')}`}.xlsx`);
  }

  const godine = Array.from({ length: 4 }, (_, i) => sad.getFullYear() - i);

  return (
    <div className="max-w-7xl space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <select value={godina} onChange={(e) => setGodina(Number(e.target.value))} aria-label="Godina" className="px-3 py-1.5 border border-control rounded-lg bg-white text-sm">
          {godine.map((g) => <option key={g} value={g}>{g}.</option>)}
        </select>
        <div className="flex flex-wrap gap-1 bg-border/60 rounded-xl p-1" role="group" aria-label="Mjesec">
          <button onClick={() => setMjesec(null)} className={`px-3 py-1.5 text-sm rounded-md ${mjesec === null ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}>Cijela godina</button>
          {MJESECI.map((m, i) => (
            <button key={m} onClick={() => setMjesec(i)} className={`px-2.5 py-1.5 text-sm rounded-md ${mjesec === i ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}>{m}</button>
          ))}
        </div>
        <div className="ms-auto flex gap-2">
          <Button variant="secondary" size="sm" onClick={izvozUExcel}><Download size={15} /> Excel za knjigovođu</Button>
          <Button variant="secondary" size="sm" onClick={() => window.print()}><Printer size={15} /> Štampaj</Button>
        </div>
      </div>

      <h2 className="hidden print:block text-xl font-semibold">Troškovi i zarada — {nazivPerioda}</h2>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Naplaćeno</p><p className="text-2xl font-semibold tabular-nums">{eur(naplaceno)}</p><p className="text-xs text-gray-500">{nazivPerioda}</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Troškovi</p><p className="text-2xl font-semibold tabular-nums">{eur(ukupnoTroskovi)}</p><p className="text-xs text-gray-500">{uPeriodu.length} ulaznih faktura</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Zarade osoblja</p><p className="text-2xl font-semibold tabular-nums">{eur(ukupnoZarade)}</p>
          <p className={`text-xs ${bezPravila ? 'text-warning-ink' : 'text-gray-500'}`}>{bezPravila ? `${bezPravila} bez podešenog obračuna` : `${zarade.length} osoba`}</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Rezultat</p><p className={`text-2xl font-semibold tabular-nums ${razlika < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{eur(razlika)}</p><p className="text-xs text-gray-500">naplaćeno − troškovi − zarade, prije poreza</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Pretporez</p><p className="text-2xl font-semibold tabular-nums">{eur(pretporez)}</p><p className="text-xs text-gray-500">PDV sa faktura za odbitak</p></Card>
      </div>

      <Card padding={false} className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border">
          <h3 className="font-semibold text-gray-900">Zarade osoblja — {nazivPerioda}</h3>
          <p className="text-[13px] text-gray-600 mt-0.5">Za svaku osobu podesite kako se računa: fiksno mjesečno, procenat od prihoda njenih završenih termina i iznos po terminu.</p>
        </div>
        {zarade.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="text-start font-medium px-4 py-2">Osoba</th>
                  <th className="text-start font-medium px-4 py-2">Obračun</th>
                  <th className="text-end font-medium px-4 py-2">Završeni termini</th>
                  <th className="text-end font-medium px-4 py-2">Prihod</th>
                  <th className="text-end font-medium px-4 py-2">Zarada</th>
                  <th className="px-4 py-2 print:hidden"><span className="sr-only">Radnja</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {zarade.map((z) => (
                  <tr key={z.osoba.id}>
                    <td className="px-4 py-2.5 text-gray-900 font-medium whitespace-nowrap">{imeOsobe(z.osoba)}</td>
                    <td className={`px-4 py-2.5 ${z.pravilo ? 'text-gray-700' : 'text-warning-ink'}`}>{opisPravila(z.pravilo, eur)}</td>
                    <td className="px-4 py-2.5 text-end tabular-nums text-gray-700">{z.termini}</td>
                    <td className="px-4 py-2.5 text-end tabular-nums text-gray-700 whitespace-nowrap">{eur(z.prihod)}</td>
                    <td className="px-4 py-2.5 text-end tabular-nums font-semibold text-gray-900 whitespace-nowrap">{z.pravilo ? eur(z.zarada) : '—'}</td>
                    <td className="px-4 py-2 text-end print:hidden">
                      <Button variant="secondary" size="sm" onClick={() => setPodesava(z.osoba)}>
                        <SlidersHorizontal size={14} aria-hidden="true" /> {z.pravilo ? 'Izmijeni' : 'Podesi'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border bg-gray-50 font-semibold">
                  <td className="px-4 py-2.5" colSpan={4}>Ukupno zarade</td>
                  <td className="px-4 py-2.5 text-end tabular-nums whitespace-nowrap">{eur(ukupnoZarade)}</td>
                  <td className="print:hidden" />
                </tr>
              </tfoot>
            </table>
          </div>
        ) : (
          <p className="px-4 py-8 text-center text-gray-500 text-sm">Nema osoblja u ovoj jedinici. Dodajte ga na stranici Osoblje.</p>
        )}
      </Card>

      <Card padding={false} className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border"><h3 className="font-semibold text-gray-900">Troškovi po kategorijama — {nazivPerioda}</h3></div>
        {poKategoriji.length ? (
          <ul className="divide-y divide-border">
            {poKategoriji.map((k) => {
              const x = kat(k.id);
              const udio = ukupnoTroskovi ? (k.iznos / ukupnoTroskovi) * 100 : 0;
              return (
                <li key={k.id} className="grid grid-cols-[minmax(0,14rem)_minmax(0,1fr)_auto] items-center gap-4 px-4 py-2.5 text-sm">
                  <span className="flex items-center gap-2 min-w-0"><span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: x.boja }} aria-hidden="true" /><span className="truncate">{x.naziv}</span></span>
                  <span className="h-2 rounded-full bg-gray-100 overflow-hidden" aria-hidden="true"><span className="block h-full rounded-full" style={{ width: `${udio}%`, background: x.boja }} /></span>
                  <span className="tabular-nums text-end whitespace-nowrap"><b className="font-medium">{eur(k.iznos)}</b> <span className="text-gray-500">· {Math.round(udio)}% · {k.broj} fakt.</span></span>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-4 py-8 text-center text-gray-500 text-sm">{ucitava ? 'Učitavanje…' : `Nema ulaznih faktura za ${nazivPerioda}.`}</p>
        )}
      </Card>

      <Card padding={false} className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border"><h3 className="font-semibold text-gray-900">Po mjesecima — {godina}.</h3></div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr><th className="text-left font-medium px-3 py-2 sticky start-0 bg-gray-50">Stavka</th>{MJESECI.map((m) => <th key={m} className="text-right font-medium px-3 py-2">{m}</th>)}<th className="text-right font-medium px-3 py-2">Ukupno</th></tr>
            </thead>
            <tbody>
              <tr className="border-t border-border font-medium">
                <td className="px-3 py-2 sticky start-0 bg-white">Naplaćeno</td>
                {matrica.prihod.map((v, i) => <td key={i} className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{v ? eur(v) : '—'}</td>)}
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{eur(matrica.prihod.reduce((a, b) => a + b, 0))}</td>
              </tr>
              {matrica.redovi.map((r) => (
                <tr key={r.id} className="border-t border-border text-gray-700">
                  <td className="px-3 py-2 sticky start-0 bg-white whitespace-nowrap"><span className="inline-block w-2 h-2 rounded-full me-2" style={{ background: kat(r.id).boja }} aria-hidden="true" />{kat(r.id).naziv}</td>
                  {r.po.map((v, i) => <td key={i} className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{v ? eur(v) : '—'}</td>)}
                  <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{eur(r.ukupno)}</td>
                </tr>
              ))}
              <tr className="border-t border-border font-medium bg-gray-50">
                <td className="px-3 py-2 sticky start-0 bg-gray-50">Troškovi ukupno</td>
                {matrica.troskovi.map((v, i) => <td key={i} className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{v ? eur(v) : '—'}</td>)}
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{eur(matrica.troskovi.reduce((a, b) => a + b, 0))}</td>
              </tr>
              <tr className="border-t border-border text-gray-700">
                <td className="px-3 py-2 sticky start-0 bg-white">Zarade osoblja</td>
                {zaradeMjesecno.map((v, i) => <td key={i} className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{v ? eur(v) : '—'}</td>)}
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{eur(zaradeMjesecno.reduce((a, b) => a + b, 0))}</td>
              </tr>
              <tr className="border-t border-border font-semibold">
                <td className="px-3 py-2 sticky start-0 bg-white">Rezultat</td>
                {matrica.rezultat.map((v, i) => <td key={i} className={`px-3 py-2 text-right tabular-nums whitespace-nowrap ${v < 0 ? 'text-red-700' : v > 0 ? 'text-emerald-700' : 'text-gray-500'}`}>{v ? eur(v) : '—'}</td>)}
                <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{eur(matrica.rezultat.reduce((a, b) => a + b, 0))}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>
      <p className="text-xs text-gray-500">
        Naplaćeno = naplate na kasi i uplate dugova (plaćanje vaučerom se ne računa, jer je vaučer već naplaćen). Troškovi su ulazne fakture po mjesecu knjiženja,
        sa PDV-om. Zarade osoblja se računaju po obračunu svake osobe, od prihoda njenih završenih termina; plate koje su ovdje podešene ne unosite i kao ulaznu fakturu, da se ne računaju dvaput. Kirija i ostali troškovi bez ulazne fakture unose se kao ručna faktura u odgovarajućoj kategoriji. Izvještaj je napravljen {format(sad, 'dd.MM.yyyy.')}
      </p>
      {podesava && (
        <ObracunZaradeForma
          osoba={podesava}
          pravila={pravila.filter((p) => p.doctor_id === podesava.id)}
          primjer={(() => { const z = zarade.find((x) => x.osoba.id === podesava.id); return { prihod: z?.prihod || 0, termini: z?.termini || 0, naziv: nazivPerioda }; })()}
          onClose={() => setPodesava(null)}
          onSacuvano={() => { setPodesava(null); void ucitajPravila().then(setPravila); }}
        />
      )}
    </div>
  );
}
