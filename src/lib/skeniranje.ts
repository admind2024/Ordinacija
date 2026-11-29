// Skeniranje ulaznih faktura (preslikano iz ConcertPOS-a):
//  1. QR kod fiskalnog računa Crne Gore (mapr.tax.gov.me) → kompletni podaci sa Poreske uprave
//     preko Cloudflare proxy-ja (MAPR nema CORS) + puni naziv firme iz registra (IRMS).
//  2. Ako QR nije pronađen: AI čitanje slike/PDF-a (edge funkcija moa-skeniraj-fakturu).
import jsQR from 'jsqr';
import { supabase } from './supabase';
import type { PocetniPodaci } from '../components/backoffice/FakturaForma';
import { r2, type StavkaFakture } from './nabavka';

const PROXY_URL = 'https://dinero-tax-proxy.rade-milosevic87.workers.dev';

const broj = (v: unknown) => {
  const n = typeof v === 'string' ? Number(v.trim().replace(',', '.')) : Number(v);
  return Number.isFinite(n) ? n : 0;
};

export const jeFiskalniQr = (tekst: string) => /mapr\.tax\.gov\.me/i.test(tekst);

/** Čitač sa upaljenim Caps Lock-om šalje obrnuta slova ("HTTPS://MAPR…?IIC="); vrati ih. */
function popraviObrnutaSlova(t: string): string {
  if (!/[?&]IIC=/.test(t) || /[?&]iic=/.test(t)) return t;
  let out = '';
  for (const ch of t) out += ch === ch.toLowerCase() ? ch.toUpperCase() : ch.toLowerCase();
  return out.replace(/([?&]crtd=\d{4}-\d{2}-\d{2})t/, '$1T');
}

function parametar(t: string, ime: string): string | null {
  const m = new RegExp(`[?&]${ime}=([^&#\\s]*)`, 'i').exec(t);
  if (!m) return null;
  // "+" u vremenu (crtd=…T19:15:00+01:00) mora ostati plus, ne razmak
  try { return new URLSearchParams(`v=${m[1].replace(/\+/g, '%2B')}`).get('v'); } catch { return m[1]; }
}

export function parametriQr(url: string): { iic: string; tin: string; crtd: string | null } | null {
  const t = popraviObrnutaSlova(url.trim());
  const iic = parametar(t, 'iic');
  const tin = parametar(t, 'tin');
  return iic && tin ? { iic, tin, crtd: parametar(t, 'crtd') } : null;
}

const NACIN_IZ_MAPR: Record<string, string> = {
  BANKNOTE: 'Gotovina', CASH: 'Gotovina', CARD: 'Kartica', BUSINESSCARD: 'Kartica',
  ACCOUNT: 'Virman', ORDER: 'Virman', ADVANCE: 'Virman', FACTORING: 'Virman', COMPENSATION: 'Ostalo', TRANSFER: 'Virman', OTHER: 'Ostalo',
};

export async function fakturaIzQr(qrUrl: string): Promise<PocetniPodaci> {
  const p = parametriQr(qrUrl);
  if (!p) throw new Error('Ovo nije QR kod fiskalnog računa (očekuje se link mapr.tax.gov.me).');
  const res = await fetch(PROXY_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(p) });
  const data = await res.json();
  if (!data.success) {
    if (data.error === 'WAF_BLOCKED') throw new Error('Poreska uprava je privremeno odbila zahtjev. Pokušajte za minut ili unesite fakturu ručno.');
    if (/JSON|Unexpected/i.test(String(data.error))) throw new Error('Račun nije pronađen na Poreskoj upravi. Provjerite da li je QR kod sa fiskalnog računa i da li je čitko skeniran.');
    throw new Error(data.error || 'Podaci sa Poreske uprave nisu stigli.');
  }
  const inv = data.invoice;
  const reg = data.sellerIRMS;
  const nacin = String(inv.paymentMethod?.[0]?.typeCode || inv.paymentMethod?.[0]?.type || '').toUpperCase();
  const stavke: StavkaFakture[] = (inv.items || []).map((i: Record<string, unknown>) => ({
    naziv: String(i.name || ''), kolicina: broj(i.quantity), cijena: broj(i.priceBeforeVat), ukupno: broj(i.priceAfterVat), stopa: broj(i.vatRate),
  }));
  return {
    dobavljacNaziv: reg?.fullName || inv.seller?.name || '',
    dobavljacPib: inv.seller?.idNum || p.tin,
    dobavljacAdresa: inv.seller?.address || '',
    dobavljacGrad: inv.seller?.town || '',
    podaciRegistra: reg ? { puniNaziv: reg.fullName, oblik: reg.legalStatus, djelatnost: reg.mainActivity, registarskiBroj: reg.registrationNumber } : null,
    broj_fakture: inv.invoiceNumber || '',
    datum_fakture: String(inv.dateTimeCreated || '').slice(0, 10),
    rok_placanja: inv.payDeadline ? String(inv.payDeadline).slice(0, 10) : null,
    nacin_placanja: NACIN_IZ_MAPR[nacin] || null,
    pdv: (inv.sameTaxes || []).map((t: Record<string, unknown>) => ({ stopa: broj(t.vatRate), osnovica: broj(t.priceBeforeVat) })),
    stavke,
    iic: inv.iic || p.iic,
    fic: inv.fic || null,
    qr_url: qrUrl.trim(),
    izvor: 'qr',
    sirovi_podaci: { invoice: inv, sellerIRMS: reg },
  };
}

// ---------- QR sa slike ----------
async function slikaIzFajla(f: File): Promise<ImageBitmap | HTMLImageElement> {
  if ('createImageBitmap' in window) {
    try { return await createImageBitmap(f); } catch { /* HEIC i sl. — probaj preko <img> */ }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Slika se ne može otvoriti.'));
    img.src = URL.createObjectURL(f);
  });
}

/** Traži QR na slici: prvo ugrađeni BarcodeDetector, pa jsQR u više veličina. */
export async function procitajQrSaSlike(f: File): Promise<string | null> {
  if (!f.type.startsWith('image/')) return null;
  const img = await slikaIzFajla(f);
  const w = 'naturalWidth' in img ? img.naturalWidth : img.width;
  const h = 'naturalHeight' in img ? img.naturalHeight : img.height;

  const Detektor = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
  if (Detektor) {
    try {
      const nadjeni = await new Detektor({ formats: ['qr_code'] }).detect(img);
      const fiskalni = nadjeni.find((n) => jeFiskalniQr(n.rawValue)) || nadjeni[0];
      if (fiskalni) return fiskalni.rawValue;
    } catch { /* nastavi sa jsQR */ }
  }

  const platno = document.createElement('canvas');
  const ctx = platno.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  for (const maks of [1600, 2400, 1000, 3200]) {
    const s = Math.min(1, maks / Math.max(w, h));
    platno.width = Math.round(w * s);
    platno.height = Math.round(h * s);
    ctx.drawImage(img, 0, 0, platno.width, platno.height);
    const px = ctx.getImageData(0, 0, platno.width, platno.height);
    const r = jsQR(px.data, px.width, px.height, { inversionAttempts: 'attemptBoth' });
    if (r?.data) return r.data;
  }
  return null;
}

// ---------- AI ----------
const uBase64 = (f: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(new Error('Fajl se ne može pročitati.'));
  r.readAsDataURL(f);
});

export interface AiFaktura {
  sellerName?: string | null; sellerCountry?: string | null; sellerTaxId?: string | null; sellerAddress?: string | null;
  invoiceNumber?: string | null; invoiceDate?: string | null; dueDate?: string | null; currency?: string | null;
  totalWithoutVat?: number | null; totalVat?: number | null; totalAmount?: number | null;
  vatBreakdown?: { vatRate: number; base: number; vatAmount: number }[];
  items?: { name: string; quantity: number; priceBeforeVat: number; vatRate: number; priceAfterVat: number }[];
  paymentMethod?: string | null; iic?: string | null; fic?: string | null; notes?: string | null; confidence?: string;
}

export async function procitajAi(fajlovi: File[]): Promise<AiFaktura> {
  const files = await Promise.all(fajlovi.map(async (f) => ({ data: await uBase64(f), mimeType: f.type || 'image/jpeg' })));
  const { data, error } = await supabase.functions.invoke('moa-skeniraj-fakturu', { body: { files } });
  if (error) throw new Error('AI servis nije dostupan. Pokušajte ponovo ili unesite fakturu ručno.');
  if (!data?.success) throw new Error(data?.error || 'AI nije uspio da pročita fakturu.');
  const d = data.data as AiFaktura;
  if (!Number(d.totalAmount)) throw new Error('AI nije pročitao ukupan iznos. Pokušajte jasniju sliku ili unesite ručno.');
  return d;
}

export function pocetniIzAi(d: AiFaktura, fajl: File | null): PocetniPodaci {
  const pdv = (d.vatBreakdown || []).filter((v) => Number(v.base) > 0).map((v) => ({ stopa: Number(v.vatRate), osnovica: Number(v.base) }));
  if (!pdv.length && Number(d.totalAmount)) {
    // nema raspodjele po stopama: osnovica = ukupno − PDV, stopa procijenjena iz odnosa
    const osnovica = Number(d.totalWithoutVat) || Number(d.totalAmount) - Number(d.totalVat || 0);
    const stopa = osnovica > 0 ? Math.round((Number(d.totalVat || 0) / osnovica) * 100) : 0;
    pdv.push({ stopa: [21, 15, 7, 0].includes(stopa) ? stopa : 21, osnovica: r2(osnovica) });
  }
  const iic = d.iic && /^[0-9a-f]{32}$/i.test(d.iic) ? d.iic.toUpperCase() : null;
  return {
    dobavljacNaziv: d.sellerName || '',
    dobavljacPib: d.sellerTaxId || '',
    dobavljacAdresa: d.sellerAddress || '',
    broj_fakture: d.invoiceNumber || '',
    datum_fakture: d.invoiceDate || undefined,
    rok_placanja: d.dueDate || null,
    nacin_placanja: { TRANSFER: 'Virman', CARD: 'Kartica', CASH: 'Gotovina', OTHER: 'Ostalo' }[String(d.paymentMethod || '').toUpperCase()] || null,
    pdv,
    stavke: (d.items || []).map((i) => ({ naziv: i.name, kolicina: Number(i.quantity), cijena: Number(i.priceBeforeVat), ukupno: Number(i.priceAfterVat), stopa: Number(i.vatRate) })),
    iic,
    fic: d.fic || null,
    izvor: 'ai',
    sirovi_podaci: d as Record<string, unknown>,
    prilog: fajl,
    napomena: d.notes || '',
  };
}
