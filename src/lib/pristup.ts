// Prijava radnika (email + šifra ili kartica) i dodjela ličnih šifri i kartica (Backoffice → Korisnici).
// Sve ide kroz funkcije u bazi (migracija 20261206_korisnik_pristup.sql): hash šifre i UID kartice
// aplikacija nikad ne čita.
import { supabase } from './supabase';
import { KLINIKA } from './brend';
import type { User } from '../types';

// Zajednička šifra iz vremena prije ličnih šifri. Koristi se SAMO dok funkcije u bazi
// još ne postoje (migracija nije pokrenuta); poslije toga o njoj odlučuje baza.
const STARE_SIFRE = ['2026', 'moa2026', '1519'];

type Odgovor = { ok: boolean; greska?: string; korisnik?: User };

/** Kanonski UID kartice: samo slova i cifre, velika slova (isto kao ConcertPOS/Dinero). */
export function normalizujKarticu(raw: string): string {
  return (raw || '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
}

/** Funkcija ne postoji u bazi (migracija još nije pokrenuta). */
function nemaFunkcije(error: { code?: string; message?: string } | null): boolean {
  return !!error && (error.code === 'PGRST202' || /could not find the function/i.test(error.message || ''));
}

export async function prijavaLozinkom(email: string, sifra: string): Promise<Odgovor> {
  const { data, error } = await supabase.rpc('prijava_lozinkom', { p_email: email, p_sifra: sifra, p_klinika: KLINIKA });
  if (nemaFunkcije(error)) {
    // Stari put, dok se migracija ne pokrene.
    if (!STARE_SIFRE.includes(sifra)) return { ok: false, greska: 'Pogrešna šifra.' };
    const { data: u, error: e2 } = await supabase.from('users').select('*').eq('email', email.trim()).maybeSingle();
    if (e2 || !u) return { ok: false, greska: 'Korisnik sa tim emailom ne postoji.' };
    if (!(u as User).aktivan) return { ok: false, greska: 'Nalog je deaktiviran. Obratite se administratoru.' };
    return { ok: true, korisnik: u as User };
  }
  if (error) return { ok: false, greska: `Prijava nije uspjela: ${error.message}` };
  return data as Odgovor;
}

export async function prijavaKarticom(kartica: string): Promise<Odgovor> {
  const { data, error } = await supabase.rpc('prijava_karticom', { p_kartica: kartica, p_klinika: KLINIKA });
  if (nemaFunkcije(error)) return { ok: false, greska: 'Prijava karticom još nije uključena.' };
  if (error) return { ok: false, greska: `Prijava nije uspjela: ${error.message}` };
  return data as Odgovor;
}

export interface Pristup { ima_sifru: boolean; kartica_kraj: string | null }

/** Ko ima ličnu šifru i karticu. `null` = funkcije u bazi još ne postoje. */
export async function pregledPristupa(): Promise<Map<string, Pristup> | null> {
  const { data, error } = await supabase.rpc('pregled_pristupa', { p_klinika: KLINIKA });
  if (nemaFunkcije(error)) return null;
  if (error) throw new Error(error.message);
  const m = new Map<string, Pristup>();
  for (const r of (data || []) as Array<{ user_id: string } & Pristup>) m.set(r.user_id, { ima_sifru: r.ima_sifru, kartica_kraj: r.kartica_kraj });
  return m;
}

export async function postaviPristup(userId: string, izmjena: {
  sifra?: string; kartica?: string; ukloniSifru?: boolean; ukloniKarticu?: boolean;
}): Promise<void> {
  const { data, error } = await supabase.rpc('postavi_pristup', {
    p_user: userId,
    p_sifra: izmjena.sifra ?? null,
    p_kartica: izmjena.kartica ?? null,
    p_ukloni_sifru: !!izmjena.ukloniSifru,
    p_ukloni_karticu: !!izmjena.ukloniKarticu,
  });
  if (nemaFunkcije(error)) throw new Error('Lične šifre i kartice još nisu uključene u bazi (migracija korisnik_pristup).');
  if (error) throw new Error(error.message);
  const o = data as Odgovor;
  if (!o.ok) throw new Error(o.greska || 'Izmjena nije sačuvana.');
}

/**
 * USB čitač kartica radi kao tastatura: "otkuca" UID brzo (par ms između znakova) i
 * pritisne Enter. Čovjek kuca sporije, pa brz niz koji se završi Enterom = kartica.
 * `otkucano` je tačno ono što je čitač upisao (da se skloni iz polja u kojem je bio kursor).
 * Vraća funkciju za odjavu slušanja.
 */
export function slusajCitacKartica(onKartica: (uid: string, otkucano: string) => void): () => void {
  const MAX_RAZMAK_MS = 45;
  const MIN_DUZINA = 4;
  let niz = ''; // samo znakovi koji su stigli brzo jedan za drugim
  let zadnji = 0;

  const onKey = (e: KeyboardEvent) => {
    const sada = performance.now();
    if (e.key === 'Enter') {
      const uid = normalizujKarticu(niz);
      const otkucano = niz;
      const jeKartica = uid.length >= MIN_DUZINA && sada - zadnji < 150;
      niz = '';
      if (jeKartica) {
        e.preventDefault();
        e.stopPropagation();
        onKartica(uid, otkucano);
      }
      return;
    }
    if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
    if (sada - zadnji > MAX_RAZMAK_MS) niz = '';
    niz += e.key;
    zadnji = sada;
  };
  window.addEventListener('keydown', onKey, true);
  return () => window.removeEventListener('keydown', onKey, true);
}
