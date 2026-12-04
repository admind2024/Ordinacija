import { useMemo, useState } from 'react';
import { format } from 'date-fns';
import Button from '../ui/Button';
import { useAuth } from '../../contexts/AuthContext';
import {
  eur, nadjiIliNapraviDobavljaca, periodIzDatuma, r2, sacuvajFakturu,
  type Dobavljac, type KategorijaTroska, type UlaznaFaktura,
} from '../../lib/nabavka';
import { SIMBOL, VALUTA } from '../../lib/brend';

// Ino (strana) faktura — kao u ConcertPOS-u: valuta i kurs, sve se preračunava u EUR.
// PDV za odbitak je podrazumijevano isključen (uvozni PDV se plaća na carini).

const VALUTE = [VALUTA, ...['EUR', 'USD', 'GBP', 'CHF', 'RSD', 'BAM', 'CNY', 'TRY', 'JPY', 'SEK', 'NOK', 'PLN', 'CZK', 'HUF'].filter((v) => v !== VALUTA)];
const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-focus';

interface Props {
  dobavljaci: Dobavljac[];
  kategorije: KategorijaTroska[];
  onSacuvano: (f: UlaznaFaktura) => void;
  onDuplikat: (f: UlaznaFaktura) => void;
}

export default function InoFakturaForma({ dobavljaci, kategorije, onSacuvano, onDuplikat }: Props) {
  const { user } = useAuth();
  const danas = format(new Date(), 'yyyy-MM-dd');
  const [naziv, setNaziv] = useState('');
  const [drzava, setDrzava] = useState('');
  const [poreski, setPoreski] = useState('');
  const [adresa, setAdresa] = useState('');
  const [broj, setBroj] = useState('');
  const [datum, setDatum] = useState(danas);
  const [rok, setRok] = useState('');
  const [period, setPeriod] = useState(periodIzDatuma(danas));
  const [kategorijaId, setKategorijaId] = useState('');
  const [valuta, setValuta] = useState<string>(VALUTA);
  const [kurs, setKurs] = useState('1');
  const [osnovica, setOsnovica] = useState('');
  const [stopa, setStopa] = useState('0');
  const [zaOdbitak, setZaOdbitak] = useState(false);
  const [nacin, setNacin] = useState('Virman');
  const [prilog, setPrilog] = useState<File | null>(null);
  const [napomena, setNapomena] = useState('');
  const [cuva, setCuva] = useState(false);
  const [greska, setGreska] = useState('');

  const n = (s: string) => Number(String(s).replace(/\s/g, '').replace(',', '.')) || 0;
  const k = valuta === VALUTA ? 1 : n(kurs);
  const iznos = useMemo(() => {
    const o = n(osnovica);
    const p = r2((o * n(stopa)) / 100);
    return { uValuti: r2(o + p), osnovicaEur: r2(o * k), pdvEur: r2(p * k), ukupnoEur: r2((o + p) * k) };
  }, [osnovica, stopa, k]);

  async function sacuvaj() {
    setGreska('');
    if (!naziv.trim()) return setGreska('Upišite naziv dobavljača.');
    if (!drzava.trim()) return setGreska('Upišite državu dobavljača.');
    if (!broj.trim() || !datum) return setGreska('Upišite broj i datum fakture.');
    if (valuta !== VALUTA && k <= 0) return setGreska(`Upišite kurs: koliko ${VALUTA} vrijedi 1 ${valuta}.`);
    if (iznos.ukupnoEur <= 0) return setGreska('Upišite iznos.');
    setCuva(true);
    try {
      const dob = await nadjiIliNapraviDobavljaca({ naziv: naziv.trim(), pib: null, adresa, drzava }, dobavljaci);
      const rez = await sacuvajFakturu({
        dobavljac_id: dob.id, kategorija_id: kategorijaId || null, broj_fakture: broj, datum_fakture: datum, rok_placanja: rok || null,
        obracunski_period: period, iznos_bez_pdv: iznos.osnovicaEur, pdv: iznos.pdvEur, ukupno: iznos.ukupnoEur,
        pdv_stavke: [{ stopa: n(stopa), osnovica: iznos.osnovicaEur, pdv: iznos.pdvEur }], stavke: [],
        za_odbitak_pdv: zaOdbitak, nacin_placanja: nacin, iic: null, fic: null, qr_url: null,
        ino: true, valuta, kurs: valuta === VALUTA ? 1 : k, iznos_u_valuti: iznos.uValuti, izvor: 'ino',
        napomena: [poreski && `Poreski broj: ${poreski}`, napomena].filter(Boolean).join(' · ') || null,
        sirovi_podaci: null, prilog, unio_user_id: user?.id || null,
      });
      if (!rez.faktura) {
        if (rez.duplikat) onDuplikat(rez.duplikat);
        return setGreska('Ova faktura je već upisana (isti broj kod istog dobavljača).');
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
      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-gray-900">Strani dobavljač</h3>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Naziv</span>
            <input value={naziv} onChange={(e) => setNaziv(e.target.value)} list="ino-dobavljaci" className={POLJE} />
            <datalist id="ino-dobavljaci">{dobavljaci.filter((d) => d.drzava && d.drzava !== 'Crna Gora').map((d) => <option key={d.id} value={d.naziv} />)}</datalist>
          </label>
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Država</span>
            <input value={drzava} onChange={(e) => setDrzava(e.target.value)} placeholder="npr. Italija" className={POLJE} /></label>
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Poreski / VAT broj</span>
            <input value={poreski} onChange={(e) => setPoreski(e.target.value)} className={POLJE} /></label>
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Adresa</span>
            <input value={adresa} onChange={(e) => setAdresa(e.target.value)} className={POLJE} /></label>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-gray-900">Faktura</h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="text-sm col-span-2 lg:col-span-1"><span className="block text-gray-700 font-medium mb-1">Broj fakture</span>
            <input value={broj} onChange={(e) => setBroj(e.target.value)} className={POLJE} /></label>
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Datum</span>
            <input type="date" value={datum} onChange={(e) => { setDatum(e.target.value); if (e.target.value) setPeriod(periodIzDatuma(e.target.value)); }} className={POLJE} /></label>
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Rok plaćanja</span>
            <input type="date" value={rok} min={datum} onChange={(e) => setRok(e.target.value)} className={POLJE} /></label>
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Knjiži se u mjesec</span>
            <input type="month" value={period} onChange={(e) => setPeriod(e.target.value)} className={POLJE} /></label>
          <label className="text-sm col-span-2"><span className="block text-gray-700 font-medium mb-1">Kategorija troška</span>
            <select value={kategorijaId} onChange={(e) => setKategorijaId(e.target.value)} className={POLJE}>
              <option value="">— izaberite —</option>
              {kategorije.filter((x) => x.aktivan).map((x) => <option key={x.id} value={x.id}>{x.naziv}</option>)}
            </select></label>
          <label className="text-sm col-span-2 lg:col-span-1"><span className="block text-gray-700 font-medium mb-1">Način plaćanja</span>
            <select value={nacin} onChange={(e) => setNacin(e.target.value)} className={POLJE}>
              {['Virman', 'Kartica', 'Ostalo'].map((x) => <option key={x}>{x}</option>)}
            </select></label>
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold text-gray-900">Iznos i valuta</h3>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Valuta</span>
            <select value={valuta} onChange={(e) => { setValuta(e.target.value); if (e.target.value === VALUTA) setKurs('1'); }} className={POLJE}>
              {VALUTE.map((v) => <option key={v}>{v}</option>)}
            </select></label>
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Kurs (1 {valuta} = {SIMBOL})</span>
            <input inputMode="decimal" value={kurs} disabled={valuta === VALUTA} onChange={(e) => setKurs(e.target.value)} className={`${POLJE} tabular-nums`} /></label>
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Iznos bez PDV-a ({valuta})</span>
            <input inputMode="decimal" value={osnovica} onChange={(e) => setOsnovica(e.target.value)} className={`${POLJE} tabular-nums`} /></label>
          <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">PDV na fakturi (%)</span>
            <input inputMode="decimal" value={stopa} onChange={(e) => setStopa(e.target.value)} className={`${POLJE} tabular-nums`} /></label>
        </div>
        <div className="rounded-lg bg-gray-50 px-4 py-3 text-sm grid sm:grid-cols-3 gap-2">
          <div><span className="text-gray-600">Na fakturi: </span><span className="tabular-nums font-medium">{iznos.uValuti.toLocaleString('sr-Latn-ME', { minimumFractionDigits: 2 })} {valuta}</span></div>
          <div><span className="text-gray-600">U eurima: </span><span className="tabular-nums font-medium">{eur(iznos.ukupnoEur)}</span></div>
          <div><span className="text-gray-600">Od toga PDV: </span><span className="tabular-nums">{eur(iznos.pdvEur)}</span></div>
        </div>
        <label className="flex items-center gap-2 text-sm text-gray-700">
          <input type="checkbox" checked={zaOdbitak} onChange={(e) => setZaOdbitak(e.target.checked)} className="w-4 h-4 accent-primary-600" />
          PDV sa ove fakture koristi se za odbitak (obično ne — uvozni PDV se plaća na carini)
        </label>
      </section>

      <section className="grid sm:grid-cols-2 gap-3">
        <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Sken ili PDF fakture</span>
          <input type="file" accept="image/*,application/pdf" onChange={(e) => setPrilog(e.target.files?.[0] || null)}
            className="block w-full text-sm text-gray-600 file:me-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-gray-100 file:text-gray-700 hover:file:bg-gray-200" /></label>
        <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Napomena</span>
          <input value={napomena} onChange={(e) => setNapomena(e.target.value)} className={POLJE} /></label>
      </section>

      {greska && <p className="text-sm text-danger" role="alert">{greska}</p>}
      <div className="flex justify-end">
        <Button onClick={() => void sacuvaj()} loading={cuva}>Sačuvaj ino fakturu · {eur(iznos.ukupnoEur)}</Button>
      </div>
    </div>
  );
}
