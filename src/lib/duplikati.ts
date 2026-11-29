// Pretraga duplih kartona pacijenata i spajanje (RPC spoji_pacijente).
// Isto pravilo kao pri pripremi uvoza Dorana: isti telefon = ista osoba (ako se i ime poklapa),
// isto ime + isti datum rođenja = ista osoba; samo isto ime = moguće (slabija veza).
import { supabase } from './supabase';
import type { Patient } from '../types';

export type Razlog = 'telefon' | 'ime_datum' | 'ime';
export const NAZIV_RAZLOGA: Record<Razlog, string> = {
  telefon: 'Isti telefon', ime_datum: 'Isto ime i datum rođenja', ime: 'Samo isto ime',
};

export interface GrupaDuplikata {
  kljuc: string;
  pacijenti: Patient[];
  razlozi: Razlog[];
}

export function kljucTelefona(t?: string | null): string {
  let d = (t || '').replace(/\D/g, '');
  for (const p of ['00382', '00381', '00387', '382', '381', '387', '385', '386']) {
    if (d.startsWith(p) && d.length - p.length >= 7) { d = d.slice(p.length); break; }
  }
  d = d.replace(/^0+/, '');
  return d.length >= 7 ? d.slice(-8) : '';
}

export function kljucImena(p: Pick<Patient, 'ime' | 'prezime'>): string {
  return `${p.ime} ${p.prezime}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'dj').replace(/[^a-z]+/g, '');
}

export function nadjiDuplikate(pacijenti: Patient[], izuzeci: Set<string>): GrupaDuplikata[] {
  const roditelj = new Map<string, string>();
  const nadji = (x: string): string => {
    let r = roditelj.get(x) ?? x;
    while (r !== (roditelj.get(r) ?? r)) r = roditelj.get(r) ?? r;
    roditelj.set(x, r);
    return r;
  };
  const razlozi = new Map<string, Set<Razlog>>(); // par -> razlozi
  const par = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  const spoji = (a: Patient, b: Patient, r: Razlog) => {
    if (a.id === b.id || izuzeci.has(par(a.id, b.id))) return;
    roditelj.set(nadji(a.id), nadji(b.id));
    const k = par(a.id, b.id);
    razlozi.set(k, (razlozi.get(k) || new Set()).add(r));
  };

  const poTelefonu = new Map<string, Patient[]>();
  const poImenu = new Map<string, Patient[]>();
  pacijenti.forEach((p) => {
    const t = kljucTelefona(p.telefon);
    if (t) poTelefonu.set(t, [...(poTelefonu.get(t) || []), p]);
    const i = kljucImena(p);
    if (i.length > 4) poImenu.set(i, [...(poImenu.get(i) || []), p]);
  });
  // isti telefon + slično ime (prva 4 slova) — roditelj i dijete sa istim brojem ostaju odvojeni
  poTelefonu.forEach((g) => g.forEach((a, i) => g.slice(i + 1).forEach((b) => {
    if (kljucImena(a).slice(0, 4) === kljucImena(b).slice(0, 4)) spoji(a, b, 'telefon');
  })));
  poImenu.forEach((g) => g.forEach((a, i) => g.slice(i + 1).forEach((b) => {
    const ta = kljucTelefona(a.telefon), tb = kljucTelefona(b.telefon);
    const da = a.datum_rodjenja, db = b.datum_rodjenja;
    if (ta && tb && ta !== tb) return;          // različiti telefoni → različite osobe
    if (da && db && da !== db) return;          // različiti datumi rođenja → različite osobe
    spoji(a, b, da && db ? 'ime_datum' : 'ime');
  })));

  const grupe = new Map<string, Patient[]>();
  pacijenti.forEach((p) => {
    if (!roditelj.has(p.id)) return;
    const r = nadji(p.id);
    grupe.set(r, [...(grupe.get(r) || []), p]);
  });
  return [...grupe.entries()]
    .filter(([, g]) => g.length > 1)
    .map(([k, g]) => {
      const r = new Set<Razlog>();
      g.forEach((a, i) => g.slice(i + 1).forEach((b) => razlozi.get(par(a.id, b.id))?.forEach((x) => r.add(x))));
      return { kljuc: k, pacijenti: g, razlozi: [...r] };
    })
    .sort((a, b) => (a.razlozi.includes('ime') && a.razlozi.length === 1 ? 1 : 0) - (b.razlozi.includes('ime') && b.razlozi.length === 1 ? 1 : 0) || b.pacijenti.length - a.pacijenti.length);
}

export async function ucitajIzuzetke(): Promise<Set<string>> {
  const { data } = await supabase.from('pacijenti_nisu_duplikati').select('patient_a, patient_b');
  return new Set((data || []).map((x) => `${x.patient_a}|${x.patient_b}`));
}

export async function oznaciNisuDuplikati(ids: string[]) {
  const redovi: { patient_a: string; patient_b: string }[] = [];
  ids.forEach((a, i) => ids.slice(i + 1).forEach((b) => redovi.push(a < b ? { patient_a: a, patient_b: b } : { patient_a: b, patient_b: a })));
  const { error } = await supabase.from('pacijenti_nisu_duplikati').upsert(redovi, { ignoreDuplicates: true });
  if (error) throw error;
}

/** Broj posjeta (termina) po pacijentu — za izbor glavnog kartona. */
export async function brojTermina(): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  for (let od = 0; ; od += 1000) {
    const { data, error } = await supabase.from('appointments').select('patient_id').not('patient_id', 'is', null).range(od, od + 999);
    if (error || !data) break;
    data.forEach((x) => m.set(x.patient_id, (m.get(x.patient_id) || 0) + 1));
    if (data.length < 1000) break;
  }
  return m;
}

export async function spojiPacijente(glavni: string, duplikati: string[]): Promise<{ premjesteno: Record<string, number> }> {
  const { data, error } = await supabase.rpc('spoji_pacijente', { p_glavni: glavni, p_duplikati: duplikati });
  if (error) throw new Error(error.message);
  return data as { premjesteno: Record<string, number> };
}
