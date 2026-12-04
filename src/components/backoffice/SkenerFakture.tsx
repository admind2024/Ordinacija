import { useRef, useState } from 'react';
import { Camera, FileUp, Loader2, QrCode, ScanLine, Sparkles } from 'lucide-react';
import Button from '../ui/Button';
import FakturaForma, { type PocetniPodaci } from './FakturaForma';
import { useCalendar } from '../../contexts/CalendarContext';
import { fakturaIzQr, jeFiskalniQr, pocetniIzAi, procitajAi, procitajQrSaSlike } from '../../lib/skeniranje';
import { ocistiPib, type Dobavljac, type KategorijaTroska, type UlaznaFaktura } from '../../lib/nabavka';

// Skeniranje ulazne fakture (kao u ConcertPOS-u):
//  - fotografija ili fajl: prvo traži QR fiskalnog računa → podaci sa Poreske uprave;
//    ako QR nema (ili je PDF) → AI čita fakturu
//  - QR link ili USB čitač barkoda: kucanje/lijepljenje linka + Enter
// Rezultat se uvijek prvo prikaže u formi na provjeru, pa tek onda čuva.

interface Props {
  dobavljaci: Dobavljac[];
  kategorije: KategorijaTroska[];
  fakture: UlaznaFaktura[];
  onSacuvano: (f: UlaznaFaktura) => void;
  onDuplikat: (f: UlaznaFaktura) => void;
  onRucno: () => void;
}

export default function SkenerFakture({ dobavljaci, kategorije, fakture, onSacuvano, onDuplikat, onRucno }: Props) {
  const { aktivnaJedinica } = useCalendar();
  const [rad, setRad] = useState('');
  const [greska, setGreska] = useState('');
  const [pocetni, setPocetni] = useState<PocetniPodaci | null>(null);
  const [qrTekst, setQrTekst] = useState('');
  const [zadnjiFajlovi, setZadnjiFajlovi] = useState<File[]>([]);
  const kamera = useRef<HTMLInputElement>(null);
  const fajl = useRef<HTMLInputElement>(null);

  function provjeriKupca(p: PocetniPodaci): PocetniPodaci {
    const nasPib = ocistiPib(aktivnaJedinica?.pib);
    if (nasPib && ocistiPib(p.dobavljacPib) === nasPib) {
      throw new Error('Na ovom računu je klinika prodavac, a ne kupac — to nije ulazna faktura.');
    }
    return p;
  }

  async function izQr(url: string, prilog: File | null) {
    setRad('Preuzimam podatke sa Poreske uprave…');
    const p = await fakturaIzQr(url);
    setPocetni(provjeriKupca({ ...p, prilog }));
  }

  async function izAi(fajlovi: File[]) {
    setRad('AI čita fakturu… (10–30 sekundi)');
    const d = await procitajAi(fajlovi);
    setPocetni(provjeriKupca(pocetniIzAi(d, fajlovi[0] || null)));
  }

  async function obradiFajlove(lista: FileList | null) {
    const fajlovi = Array.from(lista || []);
    if (!fajlovi.length) return;
    setZadnjiFajlovi(fajlovi);
    setGreska('');
    setPocetni(null);
    try {
      if (fajlovi.length === 1 && fajlovi[0].type.startsWith('image/')) {
        setRad('Tražim QR kod na slici…');
        const qr = await procitajQrSaSlike(fajlovi[0]);
        if (qr && jeFiskalniQr(qr)) {
          try {
            await izQr(qr, fajlovi[0]);
            return;
          } catch (e) {
            // QR pronađen, ali Poreska nije odgovorila — probaj AI sa iste slike
            console.warn(e);
          }
        }
      }
      await izAi(fajlovi);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Faktura nije pročitana.');
    } finally {
      setRad('');
      if (kamera.current) kamera.current.value = '';
      if (fajl.current) fajl.current.value = '';
    }
  }

  async function obradiQrTekst() {
    const t = qrTekst.trim();
    if (!t) return;
    setGreska('');
    setPocetni(null);
    try {
      await izQr(t, null);
      setQrTekst('');
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'QR kod nije pročitan.');
    } finally {
      setRad('');
    }
  }

  if (pocetni) {
    return (
      <div className="space-y-4">
        {pocetni.izvor === 'qr' ? (
          <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
            <QrCode size={18} className="shrink-0 mt-px" aria-hidden="true" />
            <p>Podaci su preuzeti sa Poreske uprave po QR kodu računa. Izaberite kategoriju i sačuvajte.</p>
          </div>
        ) : (
          <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <Sparkles size={18} className="shrink-0 mt-px" aria-hidden="true" />
            <p>Podatke je pročitao AI. Prije čuvanja provjerite dobavljača, broj, datum i iznose.</p>
          </div>
        )}
        <FakturaForma dobavljaci={dobavljaci} kategorije={kategorije} fakture={fakture} pocetni={pocetni}
          onSacuvano={(f) => { setPocetni(null); onSacuvano(f); }} onDuplikat={onDuplikat} onOdustani={() => setPocetni(null)} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid sm:grid-cols-2 gap-3">
        <button onClick={() => kamera.current?.click()} disabled={!!rad}
          className="flex items-center gap-4 rounded-xl border border-border bg-white p-5 text-left hover:border-primary-300 hover:bg-primary-50/40 transition-colors disabled:opacity-50">
          <span className="w-11 h-11 rounded-lg bg-primary-50 text-primary-700 grid place-items-center shrink-0"><Camera size={22} /></span>
          <span>
            <span className="block font-medium text-gray-900">Slikaj račun</span>
            <span className="block text-sm text-gray-500">Kamera telefona ili tableta. Najbolje da se vidi QR kod.</span>
          </span>
        </button>
        <button onClick={() => fajl.current?.click()} disabled={!!rad}
          className="flex items-center gap-4 rounded-xl border border-border bg-white p-5 text-left hover:border-primary-300 hover:bg-primary-50/40 transition-colors disabled:opacity-50">
          <span className="w-11 h-11 rounded-lg bg-primary-50 text-primary-700 grid place-items-center shrink-0"><FileUp size={22} /></span>
          <span>
            <span className="block font-medium text-gray-900">Učitaj sliku ili PDF</span>
            <span className="block text-sm text-gray-500">Više slika odjednom = strane iste fakture.</span>
          </span>
        </button>
        <input ref={kamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void obradiFajlove(e.target.files)} />
        <input ref={fajl} type="file" accept="image/*,application/pdf" multiple className="hidden" onChange={(e) => void obradiFajlove(e.target.files)} />
      </div>

      <div className="rounded-xl border border-border bg-white p-5">
        <label className="block">
          <span className="flex items-center gap-2 font-medium text-gray-900"><ScanLine size={18} className="text-primary-700" /> QR link ili USB čitač</span>
          <span className="block text-sm text-gray-500 mb-2">Kliknite u polje i skenirajte QR čitačem, ili nalijepite link sa računa (mapr.tax.gov.me…).</span>
          <span className="flex gap-2">
            <input value={qrTekst} onChange={(e) => setQrTekst(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void obradiQrTekst(); } }}
              placeholder="https://mapr.tax.gov.me/ic/#/verify?iic=…" disabled={!!rad}
              className="flex-1 min-w-0 px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary-500" />
            <Button onClick={() => void obradiQrTekst()} disabled={!qrTekst.trim() || !!rad}>Preuzmi</Button>
          </span>
        </label>
      </div>

      {rad && (
        <div role="status" className="flex items-center gap-3 rounded-lg bg-gray-50 px-4 py-3 text-sm text-gray-700">
          <Loader2 size={18} className="animate-spin text-primary-700" /> {rad}
        </div>
      )}
      {greska && (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 space-y-3">
          <p>{greska}</p>
          <div className="flex flex-wrap gap-2">
            {zadnjiFajlovi.length > 0 && (
              <Button size="sm" variant="secondary" onClick={() => { setGreska(''); void izAi(zadnjiFajlovi).catch((e) => setGreska(e.message)).finally(() => setRad('')); }}>
                <Sparkles size={15} /> Pokušaj AI ponovo
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={onRucno}>Unesi ručno</Button>
          </div>
        </div>
      )}
    </div>
  );
}
