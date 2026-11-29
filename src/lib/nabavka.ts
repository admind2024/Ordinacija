// Backoffice — nabavka i troskovi: dobavljaci, ulazne fakture, placanja, avansi.
// Sema i pravila placanja su u supabase/migrations/20261129_backoffice_nabavka.sql.
// Funkcionalno preslikano iz B2B modula ConcertPOS-a (ulazne fakture, kartice dobavljaca),
// uz dodate kategorije troskova i rok placanja.
import { supabase, jedinicaZaUpiteId } from './supabase';

export const STOPE_PDV = [21, 15, 7, 0] as const;
export const NACINI_PLACANJA_FAKTURE = ['Virman', 'Gotovina', 'Kartica', 'Ostalo'] as const;
export const NACINI_PLACANJA = ['Virman', 'Gotovina', 'Kartica', 'Kompenzacija'] as const;
const BUCKET = 'moa-dokumenti';

export interface Dobavljac {
  id: string;
  naziv: string;
  pib: string | null;
  pdv_broj: string | null;
  adresa: string | null;
  grad: string | null;
  drzava: string | null;
  telefon: string | null;
  email: string | null;
  ziro_racun: string | null;
  rok_placanja_dana: number | null;
  pocetno_stanje: number;
  pocetno_stanje_datum: string | null;
  napomena: string | null;
  aktivan: boolean;
  podaci_registra: Record<string, unknown> | null;
  created_at: string;
}

export interface KategorijaTroska {
  id: string;
  naziv: string;
  boja: string;
  redosled: number;
  aktivan: boolean;
}

export interface PdvStavka { stopa: number; osnovica: number; pdv: number }
export interface StavkaFakture { naziv: string; kolicina: number; cijena: number; ukupno: number; stopa?: number }

export interface UlaznaFaktura {
  id: string;
  establishment_id: string | null;
  dobavljac_id: string | null;
  kategorija_id: string | null;
  broj_fakture: string;
  datum_fakture: string;
  rok_placanja: string | null;
  obracunski_period: string;
  iznos_bez_pdv: number;
  pdv: number;
  ukupno: number;
  pdv_stavke: PdvStavka[];
  stavke: StavkaFakture[];
  za_odbitak_pdv: boolean;
  nacin_placanja: string | null;
  placeno: number;
  placeno_datum: string | null;
  iic: string | null;
  fic: string | null;
  qr_url: string | null;
  ino: boolean;
  valuta: string;
  kurs: number | null;
  iznos_u_valuti: number | null;
  izvor: 'rucno' | 'qr' | 'ai' | 'ino';
  prilog_putanja: string | null;
  napomena: string | null;
  sirovi_podaci: Record<string, unknown> | null;
  unio_user_id: string | null;
  created_at: string;
  dobavljac?: Pick<Dobavljac, 'id' | 'naziv' | 'pib'> | null;
}

export interface PlacanjeDobavljacu {
  id: string;
  dobavljac_id: string | null;
  ulazna_faktura_id: string | null;
  avans_id: string | null;
  iznos: number;
  datum: string;
  nacin: string;
  referenca: string | null;
  napomena: string | null;
  paket_id: string | null;
  created_at: string;
}

export interface AvansDobavljaca {
  id: string;
  dobavljac_id: string;
  iznos: number;
  preostalo: number;
  datum: string;
  nacin: string | null;
  referenca: string | null;
  napomena: string | null;
  paket_id: string | null;
}

// ---------- pomoćne ----------
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
export const eur = (n: number) =>
  `${(Number(n) || 0).toLocaleString('sr-Latn-ME', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
export const otvoreno = (f: Pick<UlaznaFaktura, 'ukupno' | 'placeno'>) => r2(Number(f.ukupno) - Number(f.placeno));

export type StatusPlacanja = 'placena' | 'djelimicno' | 'neplacena';
export function statusPlacanja(f: Pick<UlaznaFaktura, 'ukupno' | 'placeno'>): StatusPlacanja {
  const o = otvoreno(f);
  if (o <= 0.004) return 'placena';
  if (Number(f.placeno) > 0.004) return 'djelimicno';
  return 'neplacena';
}
export const NAZIV_STATUSA: Record<StatusPlacanja, string> = { placena: 'Plaćena', djelimicno: 'Djelimično', neplacena: 'Neplaćena' };

export function kasni(f: Pick<UlaznaFaktura, 'ukupno' | 'placeno' | 'rok_placanja'>, danas = new Date()): boolean {
  if (!f.rok_placanja || otvoreno(f) <= 0.004) return false;
  return new Date(`${f.rok_placanja}T23:59:59`) < danas;
}

/** PIB: samo cifre; 8 cifara (firma) ili 13 (JMBG preduzetnika). Prazan ili sve nule = nema PIB-a. */
export function ocistiPib(pib: string | null | undefined): string {
  const c = (pib || '').replace(/\D/g, '');
  return /^0+$/.test(c) ? '' : c;
}

/** Naziv firme bez pravnog oblika i grada, za poređenje ("Medika d.o.o. Podgorica" = "MEDIKA DOO"). */
export function kljucNaziva(naziv: string): string {
  return naziv
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'dj')
    .replace(/\b(d\.?\s?o\.?\s?o\.?|a\.?\s?d\.?|doo|ad|preduzetnik|pr|szr|str)\b/g, ' ')
    .replace(/\b(podgorica|niksic|budva|bar|herceg novi|kotor|tivat|cetinje|bijelo polje|berane|pljevlja|ulcinj|danilovgrad|beograd|novi sad)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** PDV mreža: za svaku stopu upisuje se osnovica ILI iznos sa PDV-om; drugo se računa. */
export function izracunajPdv(redovi: { stopa: number; osnovica: number }[]) {
  const pdv_stavke: PdvStavka[] = redovi
    .filter((r) => r.osnovica > 0)
    .map((r) => ({ stopa: r.stopa, osnovica: r2(r.osnovica), pdv: r2((r.osnovica * r.stopa) / 100) }));
  const iznos_bez_pdv = r2(pdv_stavke.reduce((s, x) => s + x.osnovica, 0));
  const pdv = r2(pdv_stavke.reduce((s, x) => s + x.pdv, 0));
  return { pdv_stavke, iznos_bez_pdv, pdv, ukupno: r2(iznos_bez_pdv + pdv) };
}

export const periodIzDatuma = (d: string) => d.slice(0, 7);
export function nazivPerioda(p: string) {
  const [y, m] = p.split('-');
  const mj = ['januar', 'februar', 'mart', 'april', 'maj', 'jun', 'jul', 'avgust', 'septembar', 'oktobar', 'novembar', 'decembar'];
  return `${mj[Number(m) - 1]} ${y}.`;
}

// ---------- dobavljači ----------
export async function ucitajDobavljace(): Promise<Dobavljac[]> {
  const { data, error } = await supabase.from('dobavljaci').select('*').order('naziv');
  if (error) throw error;
  return (data || []) as Dobavljac[];
}

export async function sacuvajDobavljaca(d: Partial<Dobavljac> & { naziv: string }): Promise<Dobavljac> {
  const red = { ...d, pib: ocistiPib(d.pib) || null };
  const q = d.id
    ? supabase.from('dobavljaci').update(red).eq('id', d.id).select().single()
    : supabase.from('dobavljaci').insert(red).select().single();
  const { data, error } = await q;
  if (error) {
    if (error.code === '23505') throw new Error('Dobavljač sa ovim PIB-om već postoji.');
    throw error;
  }
  return data as Dobavljac;
}

/** Nađi dobavljača po PIB-u, pa po nazivu (samo ako je naziv jednoznačan); inače napravi novog. */
export async function nadjiIliNapraviDobavljaca(podaci: { naziv: string; pib?: string | null; adresa?: string | null; grad?: string | null; drzava?: string | null; podaci_registra?: Record<string, unknown> | null }, svi?: Dobavljac[]): Promise<Dobavljac> {
  const lista = svi || (await ucitajDobavljace());
  const pib = ocistiPib(podaci.pib);
  if (pib) {
    const poPibu = lista.find((d) => ocistiPib(d.pib) === pib);
    if (poPibu) return poPibu;
  }
  const kljuc = kljucNaziva(podaci.naziv);
  const poNazivu = lista.filter((d) => kljucNaziva(d.naziv) === kljuc && (!pib || !ocistiPib(d.pib)));
  if (kljuc && poNazivu.length === 1) {
    if (pib && !ocistiPib(poNazivu[0].pib)) return sacuvajDobavljaca({ ...poNazivu[0], pib });
    return poNazivu[0];
  }
  return sacuvajDobavljaca({ naziv: podaci.naziv, pib: pib || null, adresa: podaci.adresa || null, grad: podaci.grad || null, drzava: podaci.drzava || 'Crna Gora', podaci_registra: podaci.podaci_registra || null });
}

// ---------- kategorije ----------
export async function ucitajKategorije(): Promise<KategorijaTroska[]> {
  const { data, error } = await supabase.from('kategorije_troskova').select('*').order('redosled').order('naziv');
  if (error) throw error;
  return (data || []) as KategorijaTroska[];
}

export async function sacuvajKategoriju(k: Partial<KategorijaTroska> & { naziv: string }) {
  const { error } = k.id
    ? await supabase.from('kategorije_troskova').update(k).eq('id', k.id)
    : await supabase.from('kategorije_troskova').insert(k);
  if (error) throw error;
}

// ---------- ulazne fakture ----------
export interface FilterFaktura { period?: string; dobavljacId?: string; od?: string; do?: string }

export async function ucitajFakture(f: FilterFaktura = {}): Promise<UlaznaFaktura[]> {
  let q = supabase.from('ulazne_fakture').select('*, dobavljac:dobavljaci(id, naziv, pib)').order('datum_fakture', { ascending: false }).order('created_at', { ascending: false });
  if (f.period) q = q.eq('obracunski_period', f.period);
  if (f.dobavljacId) q = q.eq('dobavljac_id', f.dobavljacId);
  if (f.od) q = q.gte('obracunski_period', f.od);
  if (f.do) q = q.lte('obracunski_period', f.do);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as UlaznaFaktura[];
}

export type NovaFaktura = Omit<UlaznaFaktura, 'id' | 'establishment_id' | 'placeno' | 'placeno_datum' | 'created_at' | 'dobavljac' | 'prilog_putanja' | 'unio_user_id'> & {
  prilog?: File | null;
  unio_user_id?: string | null;
};

/** Upis fakture uz zaštitu od duplikata: isti IKOF, ili isti broj kod istog dobavljača. */
export async function sacuvajFakturu(f: NovaFaktura): Promise<{ faktura?: UlaznaFaktura; duplikat?: UlaznaFaktura }> {
  if (f.iic) {
    const { data } = await supabase.from('ulazne_fakture').select('*').eq('iic', f.iic).limit(1);
    if (data?.length) return { duplikat: data[0] as UlaznaFaktura };
  }
  if (f.dobavljac_id) {
    const { data } = await supabase.from('ulazne_fakture').select('*').eq('dobavljac_id', f.dobavljac_id).ilike('broj_fakture', f.broj_fakture.trim());
    if (data?.length) return { duplikat: data[0] as UlaznaFaktura };
  }
  const { prilog, ...red } = f;
  const { data, error } = await supabase.from('ulazne_fakture').insert({ ...red, broj_fakture: f.broj_fakture.trim() }).select('*, dobavljac:dobavljaci(id, naziv, pib)').single();
  if (error) {
    if (error.code === '23505') return { duplikat: undefined };
    throw error;
  }
  const faktura = data as UlaznaFaktura;
  if (prilog) {
    const putanja = await sacuvajPrilog(faktura.id, prilog);
    await supabase.from('ulazne_fakture').update({ prilog_putanja: putanja }).eq('id', faktura.id);
    faktura.prilog_putanja = putanja;
  }
  return { faktura };
}

export async function izmijeniFakturu(id: string, izmjene: Partial<UlaznaFaktura>) {
  const { error } = await supabase.from('ulazne_fakture').update(izmjene).eq('id', id);
  if (error) throw error;
}

export async function obrisiFakturu(f: UlaznaFaktura) {
  const { error } = await supabase.from('ulazne_fakture').delete().eq('id', f.id);
  if (error) throw error;
  if (f.prilog_putanja) await supabase.storage.from(BUCKET).remove([f.prilog_putanja]);
}

export async function sacuvajPrilog(fakturaId: string, fajl: File): Promise<string> {
  const ext = (fajl.name.split('.').pop() || 'bin').toLowerCase();
  const putanja = `ulazne-fakture/${jedinicaZaUpiteId() || 'sve'}/${fakturaId}/${Date.now()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(putanja, fajl, { contentType: fajl.type || undefined, upsert: false });
  if (error) throw error;
  return putanja;
}

export async function linkPriloga(putanja: string, sekundi = 300): Promise<string | null> {
  const { data } = await supabase.storage.from(BUCKET).createSignedUrl(putanja, sekundi);
  return data?.signedUrl || null;
}

// ---------- plaćanja ----------
export async function ucitajPlacanja(f: { fakturaId?: string; dobavljacId?: string } = {}): Promise<PlacanjeDobavljacu[]> {
  let q = supabase.from('placanja_dobavljacima').select('*').order('datum', { ascending: false }).order('created_at', { ascending: false });
  if (f.fakturaId) q = q.eq('ulazna_faktura_id', f.fakturaId);
  if (f.dobavljacId) q = q.eq('dobavljac_id', f.dobavljacId);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as PlacanjeDobavljacu[];
}

export async function ucitajAvanse(dobavljacId?: string): Promise<AvansDobavljaca[]> {
  let q = supabase.from('avansi_dobavljaca').select('*').order('datum');
  if (dobavljacId) q = q.eq('dobavljac_id', dobavljacId);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as AvansDobavljaca[];
}

export interface PodaciPlacanja { iznos: number; datum: string; nacin: string; referenca?: string; napomena?: string }

export async function platiFakturu(fakturaId: string, p: PodaciPlacanja) {
  const { error } = await supabase.rpc('plati_ulaznu_fakturu', {
    p_faktura: fakturaId, p_iznos: r2(p.iznos), p_datum: p.datum, p_nacin: p.nacin,
    p_referenca: p.referenca || null, p_napomena: p.napomena || null,
  });
  if (error) throw new Error(error.message);
}

export interface RezultatPausalnog {
  paket_id: string; placeno_na_fakture: number; avans: number; dug_prije: number; dug_poslije: number;
  rasporedjeno: { faktura_id: string; broj: string; iznos: number }[];
}

export async function platiDobavljacu(dobavljacId: string, p: PodaciPlacanja): Promise<RezultatPausalnog> {
  const { data, error } = await supabase.rpc('plati_dobavljacu', {
    p_dobavljac: dobavljacId, p_establishment: jedinicaZaUpiteId(), p_iznos: r2(p.iznos), p_datum: p.datum,
    p_nacin: p.nacin, p_referenca: p.referenca || null, p_napomena: p.napomena || null,
  });
  if (error) throw new Error(error.message);
  return data as RezultatPausalnog;
}

export async function obrisiPlacanje(id: string) {
  const { error } = await supabase.rpc('obrisi_placanje_dobavljacu', { p_placanje: id });
  if (error) throw new Error(error.message);
}

// ---------- zbir po dobavljaču ----------
export interface StanjeDobavljaca {
  dobavljac: Dobavljac;
  brojFaktura: number;
  nabavljeno: number;   // fakture u periodu
  placeno: number;      // plaćanja u periodu
  dug: number;          // otvoreno na dan kraja perioda (uz početno stanje)
  avans: number;        // neiskorišćen avans
  zadnjaFaktura: string | null;
}

export function stanjaDobavljaca(
  dobavljaci: Dobavljac[], fakture: UlaznaFaktura[], placanja: PlacanjeDobavljacu[], avansi: AvansDobavljaca[],
  od?: string, doDatuma?: string,
): StanjeDobavljaca[] {
  const uPeriodu = (d: string) => (!od || d >= od) && (!doDatuma || d <= doDatuma);
  const doKraja = (d: string) => !doDatuma || d <= doDatuma;
  return dobavljaci.map((d) => {
    const fd = fakture.filter((f) => f.dobavljac_id === d.id);
    const pd = placanja.filter((p) => p.dobavljac_id === d.id);
    const fakturisanoDoKraja = fd.filter((f) => doKraja(f.datum_fakture)).reduce((s, f) => s + Number(f.ukupno), 0);
    const placenoDoKraja = pd.filter((p) => doKraja(p.datum) && !p.avans_id).reduce((s, p) => s + Number(p.iznos), 0);
    const avansDoKraja = avansi.filter((a) => a.dobavljac_id === d.id && doKraja(a.datum)).reduce((s, a) => s + Number(a.iznos), 0);
    const pocetno = d.pocetno_stanje_datum && !doKraja(d.pocetno_stanje_datum) ? 0 : Number(d.pocetno_stanje || 0);
    // dug = početno + fakture − (plaćeno direktno + uplaćeni avansi); negativno znači da smo preplatili (avans)
    const saldo = r2(pocetno + fakturisanoDoKraja - placenoDoKraja - avansDoKraja);
    return {
      dobavljac: d,
      brojFaktura: fd.filter((f) => uPeriodu(f.datum_fakture)).length,
      nabavljeno: r2(fd.filter((f) => uPeriodu(f.datum_fakture)).reduce((s, f) => s + Number(f.ukupno), 0)),
      placeno: r2(pd.filter((p) => uPeriodu(p.datum) && !p.avans_id).reduce((s, p) => s + Number(p.iznos), 0)
        + avansi.filter((a) => a.dobavljac_id === d.id && uPeriodu(a.datum)).reduce((s, a) => s + Number(a.iznos), 0)),
      dug: Math.max(saldo, 0),
      avans: Math.max(-saldo, 0),
      zadnjaFaktura: fd.map((f) => f.datum_fakture).sort().pop() || null,
    };
  });
}
