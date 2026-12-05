// Backoffice — izlazne B2B fakture za pravna lica.
// Šema: supabase/migrations/20261205_b2b_fakture.sql.
// Fiskalizacija: edge funkcija moa-faktura-fiskalizuj (Dinero CG / Dinero Srbija).
//
// Obračun stavke je isti kao u Dinero CG (api-v1 routeCreateB2B), da se naš zbir i
// zbir koji Dinero prijavi poreskoj poklope do centa:
//   bruto = količina × cijena (bez PDV-a); popust = r2(bruto × %); osnovica = r2(bruto − popust);
//   PDV = r2(osnovica × stopa); ukupno = osnovica + PDV.
import { supabase } from './supabase';
import { BREND } from './brend';
import { ocistiPib } from './nabavka';
import type { BadgeTon } from '../components/ui/Badge';

export type Drzava = 'ME' | 'RS';
export type NacinPlacanja = 'virman' | 'kartica' | 'gotovina';
export type StatusFakture = 'nacrt' | 'ceka_fiskalizaciju' | 'fiskalizovana' | 'probna';

export const DRZAVA: Drzava = BREND.drzava;
export const STOPE: number[] = DRZAVA === 'RS' ? [20, 10, 0] : [21, 15, 7, 0];
export const OSNOVNA_STOPA = DRZAVA === 'RS' ? 20 : 21;
export const NAZIV_DRZAVE: Record<Drzava, string> = { ME: 'Crna Gora', RS: 'Srbija' };

/** Osnov oslobođenja za stavke sa 0 %. CG: kod koji ide na CIS; RS: tekst za fakturu. */
export const OSLOBODJENJA: { kod: string; naziv: string; napomena: string }[] = DRZAVA === 'RS'
  ? [
    { kod: 'RS_CL25_2_7', naziv: 'Član 25 st. 2 t. 7 — usluge zdravstvenih ustanova', napomena: 'PDV nije obračunat u skladu sa članom 25 stav 2 tačka 7 Zakona o PDV-u.' },
    { kod: 'RS_CL25_2_8', naziv: 'Član 25 st. 2 t. 8 — usluge lekara i drugih zdravstvenih radnika', napomena: 'PDV nije obračunat u skladu sa članom 25 stav 2 tačka 8 Zakona o PDV-u.' },
    { kod: 'RS_CL33', naziv: 'Obveznik nije u sistemu PDV-a', napomena: 'Izdavalac nije obveznik PDV-a (član 33 Zakona o PDV-u).' },
  ]
  : [
    { kod: 'VAT_CL26', naziv: 'Član 26 — zdravstvene usluge (oslobođeno)', napomena: 'Oslobođeno od PDV-a po članu 26 Zakona o PDV-u Crne Gore.' },
    { kod: 'VAT_CL27', naziv: 'Član 27 — ostala oslobođenja', napomena: 'Oslobođeno od PDV-a po članu 27 Zakona o PDV-u Crne Gore.' },
    { kod: 'VAT_CL17', naziv: 'Član 17 — usluga u inostranstvu', napomena: 'PDV nije iskazan — promet usluge u inostranstvu (član 17 Zakona o PDV-u Crne Gore).' },
  ];

export const NACINI: { id: NacinPlacanja; naziv: string }[] = [
  { id: 'virman', naziv: 'Virman' },
  { id: 'kartica', naziv: 'Kartica' },
  { id: 'gotovina', naziv: 'Gotovina' },
];

export const STATUS_NAZIV: Record<StatusFakture, string> = {
  nacrt: 'Nacrt',
  ceka_fiskalizaciju: 'Čeka fiskalizaciju',
  fiskalizovana: 'Fiskalizovana',
  probna: 'Probna (test)',
};

export const TON_STATUSA: Record<StatusFakture, BadgeTon> = {
  nacrt: 'neutral',
  ceka_fiskalizaciju: 'warning',
  fiskalizovana: 'success',
  probna: 'info',
};

export interface PravnoLice {
  id: string;
  naziv: string;
  pib: string | null;
  pdv_broj: string | null;
  adresa: string | null;
  grad: string | null;
  drzava: Drzava;
  email: string | null;
  telefon: string | null;
  ziro_racun: string | null;
  kontakt_osoba: string | null;
  rok_placanja_dana: number | null;
  patient_id: string | null;
  b2b_dozvoljen: boolean;
  aktivan: boolean;
  napomena: string | null;
  created_at: string;
}

export interface KupacSnimak {
  naziv: string; pib: string | null; pdv_broj: string | null; adresa: string | null; grad: string | null;
  drzava: Drzava; email: string | null;
}

export interface ProdavacSnimak {
  naziv: string; adresa: string | null; grad: string | null; pib: string | null; pdv_broj: string | null;
  telefon: string | null; email: string | null; logo_url: string | null; ziro_racun: string | null; banka: string | null;
  operater?: string | null;
}

export interface StavkaUnos {
  service_id: string | null;
  naziv: string;
  jedinica: string;
  kolicina: number;
  cijena: number;     // bez PDV-a
  popust_pct: number;
  pdv_stopa: number;
}

export interface Stavka extends StavkaUnos {
  id?: string;
  rb: number;
  osnovica: number;
  pdv: number;
  ukupno: number;
}

export interface Faktura {
  id: string;
  establishment_id: string | null;
  broj: string | null;
  pravno_lice_id: string | null;
  kupac: KupacSnimak;
  prodavac: ProdavacSnimak;
  datum_izdavanja: string;
  datum_prometa: string | null;
  rok_placanja: string | null;
  nacin_placanja: NacinPlacanja;
  valuta: string;
  pdv_oslobodjenje: string | null;
  napomena: string | null;
  status: StatusFakture;
  iznos_bez_popusta: number;
  popust: number;
  osnovica: number;
  pdv: number;
  ukupno: number;
  fiskal_servis: 'dinero_cg' | 'dinero_rs' | null;
  fiskal_dokument_id: string | null;
  fiskal_broj: string | null;
  iic: string | null;
  fic: string | null;
  qr_url: string | null;
  fiskal_odgovor: Record<string, unknown> | null;
  fiskal_greska: string | null;
  fiskalizovano_at: string | null;
  kreirao_user_id: string | null;
  created_at: string;
  updated_at: string;
}

// ---------- obračun ----------
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/** Broj iz polja forme: prihvata i decimalni zarez. */
export const broj = (s: string | number) => {
  const n = Number(String(s).replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : 0;
};

export function obracunajStavku(s: StavkaUnos, rb: number): Stavka {
  const bruto = s.kolicina * s.cijena;
  const popust = r2(bruto * s.popust_pct / 100);
  const osnovica = r2(bruto - popust);
  const pdv = r2(osnovica * s.pdv_stopa / 100);
  return { ...s, rb, osnovica, pdv, ukupno: r2(osnovica + pdv) };
}

export interface Zbir {
  iznos_bez_popusta: number;
  popust: number;
  osnovica: number;
  pdv: number;
  ukupno: number;
  poStopama: { stopa: number; osnovica: number; pdv: number; ukupno: number }[];
}

export function zbir(stavke: Stavka[]): Zbir {
  const iznos_bez_popusta = r2(stavke.reduce((a, s) => a + s.kolicina * s.cijena, 0));
  const osnovica = r2(stavke.reduce((a, s) => a + s.osnovica, 0));
  const pdv = r2(stavke.reduce((a, s) => a + s.pdv, 0));
  const mapa = new Map<number, { stopa: number; osnovica: number; pdv: number; ukupno: number }>();
  for (const s of stavke) {
    const m = mapa.get(s.pdv_stopa) || { stopa: s.pdv_stopa, osnovica: 0, pdv: 0, ukupno: 0 };
    m.osnovica = r2(m.osnovica + s.osnovica);
    m.pdv = r2(m.pdv + s.pdv);
    m.ukupno = r2(m.osnovica + m.pdv);
    mapa.set(s.pdv_stopa, m);
  }
  return {
    iznos_bez_popusta,
    popust: r2(iznos_bez_popusta - osnovica),
    osnovica,
    pdv,
    ukupno: r2(osnovica + pdv),
    poStopama: [...mapa.values()].sort((a, b) => b.stopa - a.stopa),
  };
}

/** Cijena iz cjenovnika je ono što pacijent plaća (sa PDV-om); na fakturi je cijena bez PDV-a. */
export const cijenaBezPdv = (saPdv: number, stopa: number) => r4(saPdv / (1 + stopa / 100));

/** Iznos na fakturi: uvijek 2 decimale i oznaka valute klinike. */
export function novac(n: number | string | null | undefined): string {
  return `${(Number(n) || 0).toLocaleString(BREND.locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${BREND.simbol}`;
}

export const datum = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const [g, m, d] = iso.slice(0, 10).split('-');
  return `${d}.${m}.${g}.`;
};

export const napomenaOslobodjenja = (kod: string | null | undefined) => OSLOBODJENJA.find((o) => o.kod === kod)?.napomena || null;

// ---------- pravna lica ----------
export async function ucitajPravnaLica(): Promise<PravnoLice[]> {
  const { data, error } = await supabase.from('pravna_lica').select('*').order('naziv');
  if (error) throw error;
  return (data || []) as PravnoLice[];
}

export async function sacuvajPravnoLice(p: Partial<PravnoLice> & { naziv: string }): Promise<PravnoLice> {
  const red = { ...p, pib: ocistiPib(p.pib) || null };
  const q = p.id
    ? supabase.from('pravna_lica').update(red).eq('id', p.id).select().single()
    : supabase.from('pravna_lica').insert(red).select().single();
  const { data, error } = await q;
  if (error) {
    if (error.code === '23505') throw new Error('Pravno lice sa ovim PIB-om već postoji.');
    throw error;
  }
  return data as PravnoLice;
}

export const kupacIz = (p: PravnoLice): KupacSnimak => ({
  naziv: p.naziv, pib: p.pib, pdv_broj: p.pdv_broj, adresa: p.adresa, grad: p.grad, drzava: p.drzava, email: p.email,
});

// ---------- fakture ----------
export async function ucitajFakture(): Promise<Faktura[]> {
  const { data, error } = await supabase.from('fakture').select('*')
    .order('datum_izdavanja', { ascending: false }).order('created_at', { ascending: false });
  if (error) throw error;
  return (data || []) as Faktura[];
}

export async function ucitajFakturu(id: string): Promise<{ faktura: Faktura; stavke: Stavka[] }> {
  const [{ data: f, error }, { data: st, error: e2 }] = await Promise.all([
    supabase.from('fakture').select('*').eq('id', id).maybeSingle(),
    supabase.from('faktura_stavke').select('*').eq('faktura_id', id).order('rb'),
  ]);
  if (error) throw error;
  if (e2) throw e2;
  if (!f) throw new Error('Faktura ne postoji ili pripada drugoj jedinici.');
  const stavke = (st || []).map((s: Record<string, unknown>) => ({
    ...s,
    kolicina: Number(s.kolicina), cijena: Number(s.cijena), popust_pct: Number(s.popust_pct), pdv_stopa: Number(s.pdv_stopa),
    osnovica: Number(s.osnovica), pdv: Number(s.pdv), ukupno: Number(s.ukupno),
  })) as Stavka[];
  return { faktura: f as Faktura, stavke };
}

/** Žiro račun i banka sa posljednje fakture jedinice — da se ne kucaju svaki put. */
export async function posljednjiPodaciZaUplatu(): Promise<{ ziro_racun: string | null; banka: string | null }> {
  const { data } = await supabase.from('fakture').select('prodavac').order('created_at', { ascending: false }).limit(1);
  const p = (data?.[0]?.prodavac || {}) as Partial<ProdavacSnimak>;
  return { ziro_racun: p.ziro_racun || null, banka: p.banka || null };
}

export interface NacrtUnos {
  pravno_lice_id: string;
  kupac: KupacSnimak;
  prodavac: ProdavacSnimak;
  datum_izdavanja: string;
  datum_prometa: string | null;
  rok_placanja: string | null;
  nacin_placanja: NacinPlacanja;
  pdv_oslobodjenje: string | null;
  napomena: string | null;
  kreirao_user_id: string | null;
}

/** Sačuvaj nacrt (novi ili postojeći) zajedno sa stavkama. Vraća id fakture. */
export async function sacuvajNacrt(id: string | null, unos: NacrtUnos, stavke: Stavka[]): Promise<string> {
  const z = zbir(stavke);
  const red = {
    ...unos,
    valuta: BREND.valuta,
    iznos_bez_popusta: z.iznos_bez_popusta, popust: z.popust, osnovica: z.osnovica, pdv: z.pdv, ukupno: z.ukupno,
  };
  let fakturaId = id;
  if (fakturaId) {
    const { error } = await supabase.from('fakture').update(red).eq('id', fakturaId);
    if (error) throw error;
    const { error: e2 } = await supabase.from('faktura_stavke').delete().eq('faktura_id', fakturaId);
    if (e2) throw e2;
  } else {
    const { data, error } = await supabase.from('fakture').insert(red).select('id').single();
    if (error) throw error;
    fakturaId = data.id as string;
  }
  if (stavke.length) {
    const { error } = await supabase.from('faktura_stavke').insert(stavke.map((s, i) => ({
      faktura_id: fakturaId, rb: i + 1, service_id: s.service_id, naziv: s.naziv.trim(), jedinica: s.jedinica || 'kom',
      kolicina: s.kolicina, cijena: s.cijena, popust_pct: s.popust_pct, pdv_stopa: s.pdv_stopa,
      osnovica: s.osnovica, pdv: s.pdv, ukupno: s.ukupno,
    })));
    if (error) throw error;
  }
  return fakturaId!;
}

export async function obrisiNacrt(id: string): Promise<void> {
  const { error } = await supabase.from('fakture').delete().eq('id', id);
  if (error) throw error;
}

export interface RezultatFiskalizacije {
  ok: boolean;
  faktura?: Faktura;
  greska?: string;
  nedostaje?: 'kljuc' | null;
}

/** Izdaj (pošalji u Dinero i fiskalizuj) ili osvježi status izdate fakture. */
export async function fiskalizuj(fakturaId: string, akcija: 'izdaj' | 'osvjezi'): Promise<RezultatFiskalizacije> {
  const { data, error } = await supabase.functions.invoke('moa-faktura-fiskalizuj', { body: { fakturaId, akcija } });
  if (error) {
    return { ok: false, greska: 'Servis za fiskalizaciju nije dostupan. Faktura je sačuvana; pokušajte ponovo kasnije.' };
  }
  return data as RezultatFiskalizacije;
}

/** Link za sliku QR koda (CG): javni QR servis Dinera, isti koji štampa Dinero kasa. */
export const qrSlika = (url: string) =>
  `https://psqxprqpazfpkqyuijcd.supabase.co/functions/v1/qr?data=${encodeURIComponent(url)}&size=240`;
