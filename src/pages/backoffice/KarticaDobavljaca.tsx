import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { format } from 'date-fns';
import * as XLSX from 'xlsx';
import { AlertTriangle, ArrowLeft, Download, Pencil, Printer, Wallet } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import DobavljacForma from '../../components/backoffice/DobavljacForma';
import FakturaDetalj, { StatusBedz } from '../../components/backoffice/FakturaDetalj';
import PlacanjeDialog from '../../components/backoffice/PlacanjeDialog';
import Poruka from '../../components/backoffice/Poruka';
import {
  NAZIV_STATUSA, eur, otvoreno, r2, statusPlacanja, ucitajAvanse, ucitajDobavljace, ucitajFakture, ucitajKategorije, ucitajPlacanja,
  type AvansDobavljaca, type Dobavljac, type KategorijaTroska, type PlacanjeDobavljacu, type UlaznaFaktura,
} from '../../lib/nabavka';

// Kartica dobavljača (kao u ConcertPOS-u): hronološki dug/plaćanja sa tekućim saldom,
// godina sa prenosom početnog stanja, otvorene fakture i plaćanje.
// Saldo = koliko MI dugujemo dobavljaču. Faktura ga povećava, plaćanje smanjuje.

interface Stavka {
  datum: string;
  dokument: string;
  opis: string;
  zaduzenje: number;  // faktura (dugujemo više)
  placeno: number;    // plaćanje (dugujemo manje)
  fakturaId?: string;
}

const datumSr = (x: string | null) => (x ? format(new Date(`${x}T12:00:00`), 'dd.MM.yyyy.') : '—');

export default function KarticaDobavljaca() {
  const { id = '' } = useParams();
  const [dobavljac, setDobavljac] = useState<Dobavljac | null>(null);
  const [fakture, setFakture] = useState<UlaznaFaktura[]>([]);
  const [placanja, setPlacanja] = useState<PlacanjeDobavljacu[]>([]);
  const [avansi, setAvansi] = useState<AvansDobavljaca[]>([]);
  const [kategorije, setKategorije] = useState<KategorijaTroska[]>([]);
  const [godina, setGodina] = useState(String(new Date().getFullYear()));
  const [izmjena, setIzmjena] = useState(false);
  const [placanjeZa, setPlacanjeZa] = useState<UlaznaFaktura | 'pausalno' | null>(null);
  const [detaljId, setDetaljId] = useState<string | null>(null);
  const [poruka, setPoruka] = useState('');

  const ucitaj = useCallback(async () => {
    const [sviDob, f, p, a, k] = await Promise.all([
      ucitajDobavljace(), ucitajFakture({ dobavljacId: id }), ucitajPlacanja({ dobavljacId: id }), ucitajAvanse(id), ucitajKategorije(),
    ]);
    setDobavljac(sviDob.find((x) => x.id === id) || null);
    setFakture(f); setPlacanja(p); setAvansi(a); setKategorije(k);
  }, [id]);
  useEffect(() => { void ucitaj(); }, [ucitaj]);

  // Sve stavke hronološki. Plaćanja iz avansa se ne broje (novac je već uračunat kad je avans uplaćen).
  const sveStavke = useMemo<Stavka[]>(() => {
    const s: Stavka[] = [];
    fakture.forEach((f) => s.push({
      datum: f.datum_fakture, dokument: `Faktura ${f.broj_fakture}`, fakturaId: f.id,
      opis: [NAZIV_STATUSA[statusPlacanja(f)].toLowerCase(), f.za_odbitak_pdv ? '' : 'bez pretporeza'].filter(Boolean).join(' · '),
      zaduzenje: Number(f.ukupno), placeno: 0,
    }));
    const poPaketu = new Map<string, PlacanjeDobavljacu[]>();
    placanja.filter((p) => !p.avans_id).forEach((p) => {
      const k = p.paket_id || p.id;
      poPaketu.set(k, [...(poPaketu.get(k) || []), p]);
    });
    const avansPoPaketu = new Map(avansi.map((a) => [a.paket_id || a.id, a]));
    poPaketu.forEach((grupa, kljuc) => {
      const prvi = grupa[0];
      const avans = avansPoPaketu.get(kljuc);
      const iznos = grupa.reduce((x, p) => x + Number(p.iznos), 0) + (avans ? Number(avans.iznos) : 0);
      if (avans) avansPoPaketu.delete(kljuc);
      s.push({
        datum: prvi.datum, dokument: `Plaćanje · ${prvi.nacin}`,
        opis: [prvi.referenca, grupa.length > 1 ? `raspoređeno na ${grupa.length} fakture` : '', avans ? `od toga avans ${eur(avans.iznos)}` : ''].filter(Boolean).join(' · '),
        zaduzenje: 0, placeno: r2(iznos),
      });
    });
    avansPoPaketu.forEach((a) => s.push({
      datum: a.datum, dokument: `Plaćanje · ${a.nacin || ''}`, opis: ['avans — faktura nije upisana', a.referenca].filter(Boolean).join(' · '),
      zaduzenje: 0, placeno: Number(a.iznos),
    }));
    return s.sort((x, y) => x.datum.localeCompare(y.datum) || y.zaduzenje - x.zaduzenje);
  }, [fakture, placanja, avansi]);

  const godine = useMemo(() => {
    const g = new Set(sveStavke.map((s) => s.datum.slice(0, 4)));
    g.add(String(new Date().getFullYear()));
    return [...g].sort().reverse();
  }, [sveStavke]);

  const pocetno = Number(dobavljac?.pocetno_stanje || 0);
  const prenos = useMemo(() => {
    if (godina === 'sve') return pocetno;
    return r2(pocetno + sveStavke.filter((s) => s.datum < `${godina}-01-01`).reduce((x, s) => x + s.zaduzenje - s.placeno, 0));
  }, [sveStavke, godina, pocetno]);

  const stavkeGodine = useMemo(() => {
    const uGodini = sveStavke.filter((s) => godina === 'sve' || s.datum.startsWith(godina));
    return uGodini.reduce<(Stavka & { saldo: number })[]>((acc, s) => {
      const prethodni = acc.length ? acc[acc.length - 1].saldo : prenos;
      return [...acc, { ...s, saldo: r2(prethodni + s.zaduzenje - s.placeno) }];
    }, []);
  }, [sveStavke, godina, prenos]);

  const ukupnoDug = r2(pocetno + sveStavke.reduce((x, s) => x + s.zaduzenje - s.placeno, 0));
  const otvoreneFakture = fakture.filter((f) => otvoreno(f) > 0.004).sort((a, b) => a.datum_fakture.localeCompare(b.datum_fakture));
  const avansOtvoren = r2(avansi.reduce((x, a) => x + Number(a.preostalo), 0));
  const zaduzenjeGod = r2(stavkeGodine.reduce((x, s) => x + s.zaduzenje, 0));
  const placenoGod = r2(stavkeGodine.reduce((x, s) => x + s.placeno, 0));

  function izvozUExcel() {
    if (!dobavljac) return;
    const kartica = [
      { Datum: '', Dokument: godina === 'sve' ? 'Početno stanje' : `Početno stanje (prenos iz ranijih godina)`, Opis: '', Zaduženje: '', Plaćeno: '', Saldo: prenos },
      ...stavkeGodine.map((s) => ({ Datum: datumSr(s.datum), Dokument: s.dokument, Opis: s.opis, Zaduženje: s.zaduzenje || '', Plaćeno: s.placeno || '', Saldo: s.saldo })),
      { Datum: '', Dokument: `UKUPNO ${godina === 'sve' ? '' : godina} (sa prenosom)`, Opis: '', Zaduženje: zaduzenjeGod, Plaćeno: placenoGod, Saldo: stavkeGodine.at(-1)?.saldo ?? prenos },
    ];
    const listaFaktura = fakture.map((f) => ({
      Broj: f.broj_fakture, Datum: datumSr(f.datum_fakture), 'Rok plaćanja': datumSr(f.rok_placanja), Ukupno: Number(f.ukupno), PDV: Number(f.pdv),
      Plaćeno: Number(f.placeno), Ostalo: otvoreno(f), Status: NAZIV_STATUSA[statusPlacanja(f)], 'Knjiži se u': f.obracunski_period,
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(kartica), 'Kartica');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(listaFaktura), 'Ulazne fakture');
    XLSX.writeFile(wb, `Kartica_${dobavljac.naziv.replace(/[^\p{L}\p{N}]+/gu, '_')}_${godina}.xlsx`);
  }

  if (!dobavljac) return <div className="py-10 text-center text-gray-500">Učitavanje…</div>;
  const detalj = fakture.find((f) => f.id === detaljId) || null;

  return (
    <div className="max-w-6xl space-y-4 print:max-w-none">
      <Link to="/backoffice/dobavljaci" className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900 print:hidden">
        <ArrowLeft size={16} /> Svi dobavljači
      </Link>
      <Poruka tekst={poruka} onZatvori={() => setPoruka('')} />

      <Card padding={false} className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold text-gray-900">{dobavljac.naziv}</h2>
            <p className="text-sm text-gray-600">
              {[dobavljac.pib && `PIB ${dobavljac.pib}`, dobavljac.adresa, dobavljac.grad, dobavljac.telefon, dobavljac.email, dobavljac.ziro_racun && `Žiro ${dobavljac.ziro_racun}`].filter(Boolean).join(' · ') || 'Bez dodatnih podataka'}
            </p>
            {dobavljac.rok_placanja_dana ? <p className="text-sm text-gray-500">Rok plaćanja {dobavljac.rok_placanja_dana} dana</p> : null}
          </div>
          <div className="flex flex-wrap gap-2 print:hidden">
            <Button variant="ghost" size="sm" onClick={() => setIzmjena(true)}><Pencil size={15} /> Izmijeni</Button>
            <Button variant="secondary" size="sm" onClick={izvozUExcel}><Download size={15} /> Excel</Button>
            <Button variant="secondary" size="sm" onClick={() => window.print()}><Printer size={15} /> Štampaj</Button>
            <Button size="sm" onClick={() => setPlacanjeZa('pausalno')}><Wallet size={15} /> Plati dobavljaču</Button>
          </div>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mt-5">
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-sm text-gray-600">Dugujemo</p><p className="text-xl font-semibold tabular-nums">{eur(Math.max(ukupnoDug, 0))}</p></div>
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-sm text-gray-600">Nabavljeno {godina === 'sve' ? '' : godina}</p><p className="text-xl font-semibold tabular-nums">{eur(zaduzenjeGod)}</p></div>
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-sm text-gray-600">Plaćeno {godina === 'sve' ? '' : godina}</p><p className="text-xl font-semibold tabular-nums">{eur(placenoGod)}</p></div>
          <div className="rounded-lg bg-gray-50 p-3"><p className="text-sm text-gray-600">Avans (faktura nedostaje)</p><p className={`text-xl font-semibold tabular-nums ${avansOtvoren > 0 ? 'text-amber-700' : ''}`}>{eur(avansOtvoren)}</p></div>
        </div>
      </Card>

      {avansOtvoren > 0 && (
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle size={18} className="shrink-0 mt-px" aria-hidden="true" />
          <p>Plaćeno je {eur(avansOtvoren)} više nego što pokrivaju upisane fakture. Kad upišete fakturu koja nedostaje, avans se sam potroši.</p>
        </div>
      )}

      <div className="grid lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-4 items-start">
        <Card padding={false} className="overflow-hidden">
          <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-border">
            <h3 className="font-semibold text-gray-900">Kartica</h3>
            <select value={godina} onChange={(e) => setGodina(e.target.value)} aria-label="Godina" className="px-3 py-1.5 border border-control rounded-lg bg-white text-sm">
              {godine.map((g) => <option key={g} value={g}>{g}.</option>)}
              <option value="sve">Sve godine</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th className="text-left font-medium px-3 py-2">Datum</th>
                  <th className="text-left font-medium px-3 py-2">Dokument</th>
                  <th className="text-right font-medium px-3 py-2">Zaduženje</th>
                  <th className="text-right font-medium px-3 py-2">Plaćeno</th>
                  <th className="text-right font-medium px-3 py-2">Saldo</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-border bg-gray-50/60">
                  <td className="px-3 py-2" />
                  <td className="px-3 py-2 text-gray-600">{godina === 'sve' ? 'Početno stanje' : 'Početno stanje (prenos iz ranijih godina)'}</td>
                  <td /><td />
                  <td className="px-3 py-2 text-right tabular-nums font-medium">{eur(prenos)}</td>
                </tr>
                {stavkeGodine.map((s, i) => (
                  <tr key={i} onClick={() => s.fakturaId && setDetaljId(s.fakturaId)} className={`border-t border-border ${s.fakturaId ? 'cursor-pointer hover:bg-gray-50' : ''}`}>
                    <td className="px-3 py-2 whitespace-nowrap tabular-nums">{datumSr(s.datum)}</td>
                    <td className="px-3 py-2">{s.fakturaId
                      ? <button type="button" onClick={(e) => { e.stopPropagation(); setDetaljId(s.fakturaId!); }} className="block text-left text-gray-900 hover:underline">{s.dokument}</button>
                      : <span className="block text-gray-900">{s.dokument}</span>}{s.opis && <span className="block text-xs text-gray-500">{s.opis}</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{s.zaduzenje ? eur(s.zaduzenje) : ''}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap text-emerald-700">{s.placeno ? eur(s.placeno) : ''}</td>
                    <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{eur(s.saldo)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-gray-50 font-medium">
                <tr className="border-t border-border">
                  <td className="px-3 py-2" colSpan={2}>Ukupno {godina === 'sve' ? '' : `${godina}.`} (sa prenosom)</td>
                  <td className="px-3 py-2 text-right tabular-nums">{eur(zaduzenjeGod)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{eur(placenoGod)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{eur(stavkeGodine.at(-1)?.saldo ?? prenos)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
          {!stavkeGodine.length && <p className="px-4 py-6 text-center text-gray-500 text-sm">Nema promjena u {godina === 'sve' ? 'evidenciji' : `${godina}.`}</p>}
        </Card>

        <Card padding={false} className="overflow-hidden print:hidden">
          <div className="px-4 py-3 border-b border-border">
            <h3 className="font-semibold text-gray-900">Neplaćene fakture</h3>
            <p className="text-sm text-gray-500">{otvoreneFakture.length ? `${otvoreneFakture.length} · ${eur(otvoreneFakture.reduce((x, f) => x + otvoreno(f), 0))}` : 'Sve fakture su plaćene.'}</p>
          </div>
          <ul className="divide-y divide-border">
            {otvoreneFakture.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-2.5">
                <button onClick={() => setDetaljId(f.id)} className="flex-1 min-w-0 text-left">
                  <span className="block text-sm text-gray-900 truncate">{f.broj_fakture}</span>
                  <span className="block text-xs text-gray-500">{datumSr(f.datum_fakture)} · <StatusBedz f={f} /></span>
                </button>
                <span className="text-sm tabular-nums">{eur(otvoreno(f))}</span>
                <Button size="sm" variant="secondary" onClick={() => setPlacanjeZa(f)}>Plati</Button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <DobavljacForma isOpen={izmjena} onClose={() => setIzmjena(false)} dobavljac={dobavljac}
        onSacuvano={() => { setPoruka('Podaci dobavljača su sačuvani.'); void ucitaj(); }} />
      <PlacanjeDialog
        isOpen={!!placanjeZa}
        onClose={() => setPlacanjeZa(null)}
        faktura={placanjeZa && placanjeZa !== 'pausalno' ? placanjeZa : null}
        dobavljac={placanjeZa === 'pausalno' ? dobavljac : null}
        dugDobavljaca={r2(otvoreneFakture.reduce((x, f) => x + otvoreno(f), 0))}
        onPlaceno={(p) => { setPoruka(p); void ucitaj(); }}
      />
      <FakturaDetalj faktura={detalj} kategorije={kategorije} onClose={() => setDetaljId(null)}
        onPromjena={(p) => { if (p) setPoruka(p); void ucitaj(); }} />
    </div>
  );
}
