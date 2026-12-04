import { useEffect, useMemo, useState } from 'react';
import { addDays, format } from 'date-fns';
import { Paperclip, X } from 'lucide-react';
import Button from '../ui/Button';
import { useAuth } from '../../contexts/AuthContext';
import {
  NACINI_PLACANJA_FAKTURE, STOPE_PDV, eur, izracunajPdv, kljucNaziva, nadjiIliNapraviDobavljaca, ocistiPib,
  periodIzDatuma, r2, sacuvajFakturu,
  type Dobavljac, type KategorijaTroska, type NovaFaktura, type StavkaFakture, type UlaznaFaktura,
} from '../../lib/nabavka';
import { VALUTA } from '../../lib/brend';

// Unos ulazne fakture. Koristi se za ručni unos i za provjeru podataka pročitanih skeniranjem
// (QR / AI) — tada dolazi popunjena preko `pocetni`.

export interface PocetniPodaci {
  dobavljacNaziv?: string;
  dobavljacPib?: string;
  dobavljacAdresa?: string;
  dobavljacGrad?: string;
  podaciRegistra?: Record<string, unknown> | null;
  broj_fakture?: string;
  datum_fakture?: string;
  rok_placanja?: string | null;
  nacin_placanja?: string | null;
  pdv?: { stopa: number; osnovica: number }[];
  stavke?: StavkaFakture[];
  iic?: string | null;
  fic?: string | null;
  qr_url?: string | null;
  izvor?: NovaFaktura['izvor'];
  sirovi_podaci?: Record<string, unknown> | null;
  prilog?: File | null;
  napomena?: string;
}

interface Props {
  dobavljaci: Dobavljac[];
  kategorije: KategorijaTroska[];
  fakture: UlaznaFaktura[];             // za predlog kategorije po dobavljaču
  pocetni?: PocetniPodaci | null;
  onSacuvano: (f: UlaznaFaktura) => void;
  onDuplikat?: (f: UlaznaFaktura) => void;
  onOdustani?: () => void;
}

const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-focus';

export default function FakturaForma({ dobavljaci, kategorije, fakture, pocetni, onSacuvano, onDuplikat, onOdustani }: Props) {
  const { user } = useAuth();
  const danas = format(new Date(), 'yyyy-MM-dd');

  const [dobavljacId, setDobavljacId] = useState('');
  const [nazivDobavljaca, setNazivDobavljaca] = useState('');
  const [pib, setPib] = useState('');
  const [prikaziPredloge, setPrikaziPredloge] = useState(false);
  const [broj, setBroj] = useState('');
  const [datum, setDatum] = useState(danas);
  const [rok, setRok] = useState('');
  const [period, setPeriod] = useState(periodIzDatuma(danas));
  const [periodRucno, setPeriodRucno] = useState(false);
  const [kategorijaId, setKategorijaId] = useState('');
  const [nacin, setNacin] = useState<string>('Virman');
  const [pdvRedovi, setPdvRedovi] = useState(STOPE_PDV.map((stopa) => ({ stopa: stopa as number, osnovica: '', ukupno: '' })));
  const [zaOdbitak, setZaOdbitak] = useState(true);
  const [prilog, setPrilog] = useState<File | null>(null);
  const [napomena, setNapomena] = useState('');
  const [cuva, setCuva] = useState(false);
  const [greska, setGreska] = useState('');

  // Popuni iz skeniranja
  useEffect(() => {
    if (!pocetni) return;
    const p = pocetni;
    setNazivDobavljaca(p.dobavljacNaziv || '');
    setPib(p.dobavljacPib || '');
    const pibC = ocistiPib(p.dobavljacPib);
    const poznat = (pibC && dobavljaci.find((d) => ocistiPib(d.pib) === pibC))
      || dobavljaci.find((d) => p.dobavljacNaziv && kljucNaziva(d.naziv) === kljucNaziva(p.dobavljacNaziv));
    setDobavljacId(poznat ? poznat.id : '');
    setBroj(p.broj_fakture || '');
    if (p.datum_fakture) { setDatum(p.datum_fakture); setPeriod(periodIzDatuma(p.datum_fakture)); }
    setRok(p.rok_placanja || '');
    if (p.nacin_placanja) setNacin(p.nacin_placanja);
    if (p.pdv?.length) {
      setPdvRedovi(STOPE_PDV.map((stopa) => {
        const r = p.pdv!.find((x) => Number(x.stopa) === stopa);
        return { stopa, osnovica: r ? String(r2(r.osnovica)) : '', ukupno: r ? String(r2(r.osnovica * (1 + stopa / 100))) : '' };
      }));
    }
    setPrilog(p.prilog || null);
    setNapomena(p.napomena || '');
  }, [pocetni, dobavljaci]);

  const izabrani = dobavljaci.find((d) => d.id === dobavljacId) || null;

  // Rok plaćanja po dogovoru sa dobavljačem; kategorija kao na prošloj fakturi istog dobavljača
  useEffect(() => {
    if (!izabrani) return;
    if (izabrani.rok_placanja_dana && !pocetni?.rok_placanja) setRok(format(addDays(new Date(`${datum}T12:00:00`), izabrani.rok_placanja_dana), 'yyyy-MM-dd'));
    const prosla = fakture.find((f) => f.dobavljac_id === izabrani.id && f.kategorija_id);
    if (prosla && !kategorijaId) setKategorijaId(prosla.kategorija_id!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dobavljacId]);

  const predlozi = useMemo(() => {
    const q = nazivDobavljaca.trim().toLowerCase();
    if (q.length < 2 || dobavljacId) return [];
    const cifre = q.replace(/\D/g, '');
    return dobavljaci
      .filter((d) => d.naziv.toLowerCase().includes(q) || (cifre.length >= 3 && ocistiPib(d.pib).includes(cifre)))
      .slice(0, 8);
  }, [nazivDobavljaca, dobavljaci, dobavljacId]);

  const brojIz = (s: string) => Number(String(s).replace(/\s/g, '').replace(',', '.')) || 0;
  const obracun = useMemo(() => izracunajPdv(pdvRedovi.map((r) => ({ stopa: r.stopa, osnovica: brojIz(r.osnovica) }))), [pdvRedovi]);

  function promijeniPdv(i: number, polje: 'osnovica' | 'ukupno', vrijednost: string) {
    setPdvRedovi((redovi) => redovi.map((r, j) => {
      if (j !== i) return r;
      const v = brojIz(vrijednost);
      if (polje === 'osnovica') return { ...r, osnovica: vrijednost, ukupno: vrijednost ? String(r2(v * (1 + r.stopa / 100))) : '' };
      return { ...r, ukupno: vrijednost, osnovica: vrijednost ? String(r2(v / (1 + r.stopa / 100))) : '' };
    }));
  }

  async function sacuvaj() {
    setGreska('');
    if (!izabrani && !nazivDobavljaca.trim()) return setGreska('Upišite ili izaberite dobavljača.');
    const pibC = ocistiPib(pib);
    if (!izabrani && pibC && pibC.length !== 8 && pibC.length !== 13) return setGreska('PIB ima 8 cifara (firma) ili 13 (JMBG preduzetnika).');
    if (!broj.trim()) return setGreska('Upišite broj fakture.');
    if (!datum) return setGreska('Upišite datum fakture.');
    if (obracun.ukupno <= 0) return setGreska('Upišite iznos bar za jednu stopu PDV-a.');
    setCuva(true);
    try {
      const dob = izabrani || await nadjiIliNapraviDobavljaca({
        naziv: nazivDobavljaca.trim(), pib: pibC || null, adresa: pocetni?.dobavljacAdresa, grad: pocetni?.dobavljacGrad, podaci_registra: pocetni?.podaciRegistra,
      }, dobavljaci);
      const nova: NovaFaktura = {
        dobavljac_id: dob.id,
        kategorija_id: kategorijaId || null,
        broj_fakture: broj,
        datum_fakture: datum,
        rok_placanja: rok || null,
        obracunski_period: period,
        iznos_bez_pdv: obracun.iznos_bez_pdv,
        pdv: obracun.pdv,
        ukupno: obracun.ukupno,
        pdv_stavke: obracun.pdv_stavke,
        stavke: pocetni?.stavke || [],
        za_odbitak_pdv: zaOdbitak,
        nacin_placanja: nacin,
        iic: pocetni?.iic || null,
        fic: pocetni?.fic || null,
        qr_url: pocetni?.qr_url || null,
        ino: false,
        valuta: VALUTA,
        kurs: null,
        iznos_u_valuti: null,
        izvor: pocetni?.izvor || 'rucno',
        napomena: napomena || null,
        sirovi_podaci: pocetni?.sirovi_podaci || null,
        prilog,
        unio_user_id: user?.id || null,
      };
      const rez = await sacuvajFakturu(nova);
      if (rez.duplikat !== undefined || !rez.faktura) {
        if (rez.duplikat && onDuplikat) onDuplikat(rez.duplikat);
        setGreska('Ova faktura je već upisana (isti fiskalni broj, ili isti broj kod istog dobavljača).');
        return;
      }
      onSacuvano(rez.faktura);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Faktura nije sačuvana.');
    } finally {
      setCuva(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Dobavljač */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-gray-900">Dobavljač</h3>
        {izabrani ? (
          <div className="flex items-center justify-between gap-3 rounded-lg border border-primary-200 bg-primary-50 px-4 py-3">
            <div className="min-w-0">
              <p className="font-medium text-gray-900 truncate">{izabrani.naziv}</p>
              <p className="text-sm text-gray-600">{izabrani.pib ? `PIB ${izabrani.pib}` : 'PIB nije upisan'}{izabrani.grad ? ` · ${izabrani.grad}` : ''}</p>
            </div>
            <button type="button" onClick={() => { setDobavljacId(''); }} className="text-sm text-primary-700 hover:underline shrink-0">Promijeni</button>
          </div>
        ) : (
          <div className="grid sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-3">
            <div className="relative">
              <label className="text-sm block">
                <span className="block text-gray-700 font-medium mb-1">Naziv ili PIB</span>
                <input value={nazivDobavljaca} onChange={(e) => { setNazivDobavljaca(e.target.value); setPrikaziPredloge(true); }}
                  onFocus={() => setPrikaziPredloge(true)} onBlur={() => setTimeout(() => setPrikaziPredloge(false), 150)}
                  placeholder="Počnite da kucate…" className={POLJE} />
              </label>
              {prikaziPredloge && predlozi.length > 0 && (
                <ul className="absolute z-20 mt-1 w-full bg-white border border-border rounded-lg shadow-lg max-h-64 overflow-auto overscroll-contain">
                  {predlozi.map((d) => (
                    <li key={d.id}>
                      <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => { setDobavljacId(d.id); setPrikaziPredloge(false); }}
                        className="w-full text-left px-3 py-2 hover:bg-gray-50">
                        <span className="block text-sm text-gray-900">{d.naziv}</span>
                        <span className="block text-xs text-gray-500">{d.pib ? `PIB ${d.pib}` : 'bez PIB-a'}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <label className="text-sm block">
              <span className="block text-gray-700 font-medium mb-1">PIB (za novog dobavljača)</span>
              <input value={pib} onChange={(e) => setPib(e.target.value)} inputMode="numeric" placeholder="8 cifara" className={POLJE} />
            </label>
            {nazivDobavljaca.trim().length >= 2 && !predlozi.length && (
              <p className="text-xs text-gray-500 sm:col-span-2">Dobavljač nije u spisku — biće dodat pri čuvanju fakture.</p>
            )}
          </div>
        )}
      </section>

      {/* Faktura */}
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-gray-900">Faktura</h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="text-sm col-span-2 lg:col-span-1">
            <span className="block text-gray-700 font-medium mb-1">Broj fakture</span>
            <input value={broj} onChange={(e) => setBroj(e.target.value)} className={POLJE} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-700 font-medium mb-1">Datum fakture</span>
            <input type="date" value={datum} onChange={(e) => { setDatum(e.target.value); if (!periodRucno && e.target.value) setPeriod(periodIzDatuma(e.target.value)); }} className={POLJE} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-700 font-medium mb-1">Rok plaćanja</span>
            <input type="date" value={rok} min={datum} onChange={(e) => setRok(e.target.value)} className={POLJE} />
          </label>
          <label className="text-sm">
            <span className="block text-gray-700 font-medium mb-1">Knjiži se u mjesec</span>
            <input type="month" value={period} onChange={(e) => { setPeriod(e.target.value); setPeriodRucno(true); }} className={POLJE} />
          </label>
          <label className="text-sm col-span-2">
            <span className="block text-gray-700 font-medium mb-1">Kategorija troška</span>
            <select value={kategorijaId} onChange={(e) => setKategorijaId(e.target.value)} className={POLJE}>
              <option value="">— izaberite —</option>
              {kategorije.filter((k) => k.aktivan).map((k) => <option key={k.id} value={k.id}>{k.naziv}</option>)}
            </select>
          </label>
          <label className="text-sm col-span-2 lg:col-span-1">
            <span className="block text-gray-700 font-medium mb-1">Način plaćanja</span>
            <select value={nacin} onChange={(e) => setNacin(e.target.value)} className={POLJE}>
              {NACINI_PLACANJA_FAKTURE.map((n) => <option key={n}>{n}</option>)}
            </select>
          </label>
        </div>
      </section>

      {/* Iznosi po stopama PDV-a */}
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">Iznosi</h3>
          <p className="text-xs text-gray-500">Za svaku stopu upišite osnovicu ili iznos sa PDV-om — drugo se računa samo.</p>
        </div>
        <div className="rounded-lg border border-border overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="text-left font-medium px-3 py-2">Stopa</th>
                <th className="text-right font-medium px-3 py-2">Osnovica</th>
                <th className="text-right font-medium px-3 py-2">PDV</th>
                <th className="text-right font-medium px-3 py-2">Sa PDV-om</th>
              </tr>
            </thead>
            <tbody>
              {pdvRedovi.map((r, i) => (
                <tr key={r.stopa} className="border-t border-border">
                  <td className="px-3 py-2 text-gray-700">{r.stopa}%</td>
                  <td className="px-3 py-1.5"><input inputMode="decimal" value={r.osnovica} onChange={(e) => promijeniPdv(i, 'osnovica', e.target.value)} className={`${POLJE} text-right tabular-nums`} aria-label={`Osnovica ${r.stopa}%`} /></td>
                  <td className="px-3 py-2 text-right tabular-nums text-gray-600">{eur(r2((brojIz(r.osnovica) * r.stopa) / 100))}</td>
                  <td className="px-3 py-1.5"><input inputMode="decimal" value={r.ukupno} onChange={(e) => promijeniPdv(i, 'ukupno', e.target.value)} className={`${POLJE} text-right tabular-nums`} aria-label={`Sa PDV-om ${r.stopa}%`} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-gray-50 font-medium">
              <tr className="border-t border-border">
                <td className="px-3 py-2">Ukupno</td>
                <td className="px-3 py-2 text-right tabular-nums">{eur(obracun.iznos_bez_pdv)}</td>
                <td className="px-3 py-2 text-right tabular-nums">{eur(obracun.pdv)}</td>
                <td className="px-3 py-2 text-right tabular-nums text-gray-900">{eur(obracun.ukupno)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={zaOdbitak} onChange={(e) => setZaOdbitak(e.target.checked)} className="w-4 h-4 accent-primary-600" />
          PDV sa ove fakture koristi se za odbitak (pretporez)
        </label>
      </section>

      {/* Prilog i napomena */}
      <section className="grid sm:grid-cols-2 gap-3">
        <div className="text-sm">
          <span className="block text-gray-700 font-medium mb-1">Sken ili PDF fakture</span>
          {prilog ? (
            <div className="flex items-center gap-2 px-3 py-2 border border-border rounded-lg">
              <Paperclip size={16} className="text-gray-500 shrink-0" />
              <span className="truncate flex-1">{prilog.name}</span>
              <button type="button" onClick={() => setPrilog(null)} aria-label="Ukloni prilog" className="text-gray-500 hover:text-gray-700"><X size={16} /></button>
            </div>
          ) : (
            <input type="file" accept="image/*,application/pdf" onChange={(e) => setPrilog(e.target.files?.[0] || null)}
              className="block w-full text-sm text-gray-600 file:me-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200" />
          )}
        </div>
        <label className="text-sm">
          <span className="block text-gray-700 font-medium mb-1">Napomena</span>
          <input value={napomena} onChange={(e) => setNapomena(e.target.value)} className={POLJE} />
        </label>
      </section>

      {greska && <p className="text-sm text-danger" role="alert">{greska}</p>}

      <div className="flex flex-wrap justify-end gap-3">
        {onOdustani && <Button variant="secondary" onClick={onOdustani}>Odustani</Button>}
        <Button onClick={sacuvaj} loading={cuva}>Sačuvaj fakturu · {eur(obracun.ukupno)}</Button>
      </div>
    </div>
  );
}
