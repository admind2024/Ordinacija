// Obračun zarade osoblja: pravilo po osobi (fiksno mjesečno + % od prihoda + iznos po terminu).
import { supabase } from './supabase';
import { r2 } from './nabavka';
import type { Appointment, Doctor } from '../types';

export interface PraviloZarade {
  id: string;
  doctor_id: string;
  vazi_od: string; // yyyy-MM-dd
  fiksno: number;
  procenat: number;
  po_terminu: number;
  napomena: string | null;
}

export interface ZaradaMjeseca { prihod: number; termini: number; zarada: number; pravilo: PraviloZarade | null }

export async function ucitajPravila(): Promise<PraviloZarade[]> {
  const { data, error } = await supabase.from('obracun_zarade').select('*').order('vazi_od', { ascending: false });
  if (error) throw new Error(error.message);
  return ((data || []) as PraviloZarade[]).map((p) => ({
    ...p, fiksno: Number(p.fiksno) || 0, procenat: Number(p.procenat) || 0, po_terminu: Number(p.po_terminu) || 0,
  }));
}

/** Upisuje pravilo; isti datum „važi od“ za istu osobu zamjenjuje postojeće. */
export async function sacuvajPravilo(p: Omit<PraviloZarade, 'id'>): Promise<void> {
  const { error } = await supabase.from('obracun_zarade').upsert(p, { onConflict: 'doctor_id,vazi_od' });
  if (error) throw new Error(error.message);
}

export async function obrisiPravilo(id: string): Promise<void> {
  const { error } = await supabase.from('obracun_zarade').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

const kljucMjeseca = (godina: number, mjesec: number) => `${godina}-${String(mjesec + 1).padStart(2, '0')}`;

/** Pravilo koje važi za mjesec: najnovije čiji je „važi od“ najkasnije posljednjeg dana tog mjeseca. */
export function praviloZaMjesec(pravila: PraviloZarade[], doctorId: string, godina: number, mjesec: number): PraviloZarade | null {
  const kraj = `${kljucMjeseca(godina, mjesec)}-31`;
  return pravila
    .filter((p) => p.doctor_id === doctorId && p.vazi_od <= kraj)
    .sort((a, b) => b.vazi_od.localeCompare(a.vazi_od))[0] || null;
}

export function zaradaPoPravilu(p: PraviloZarade | null, prihod: number, termini: number): number {
  if (!p) return 0;
  return r2(p.fiksno + (prihod * p.procenat) / 100 + p.po_terminu * termini);
}

/** Kratak opis pravila: „1.000 € + 30% prihoda + 5 € po terminu“. */
export function opisPravila(p: PraviloZarade | null, novac: (n: number) => string): string {
  if (!p) return 'Nije podešeno';
  const dijelovi: string[] = [];
  if (p.fiksno) dijelovi.push(`${novac(p.fiksno)} mjesečno`);
  if (p.procenat) dijelovi.push(`${Number(p.procenat)}% prihoda`);
  if (p.po_terminu) dijelovi.push(`${novac(p.po_terminu)} po terminu`);
  return dijelovi.length ? dijelovi.join(' + ') : 'Bez zarade';
}

/**
 * Zarada svake osobe po mjesecima godine. Prihod = zbir usluga iz njenih završenih termina u mjesecu
 * (kao „Prihod“ u Izvještajima). Fiksni dio se računa samo za mjesece koji su počeli.
 */
export function obracunajGodinu(pravila: PraviloZarade[], termini: Appointment[], osoblje: Doctor[], godina: number, danas = new Date()) {
  const tekuci = kljucMjeseca(danas.getFullYear(), danas.getMonth());
  const rezultat = new Map<string, ZaradaMjeseca[]>();
  for (const d of osoblje) {
    rezultat.set(d.id, Array.from({ length: 12 }, () => ({ prihod: 0, termini: 0, zarada: 0, pravilo: null })));
  }
  for (const a of termini) {
    if (a.status !== 'zavrsen') continue;
    const t = new Date(a.pocetak);
    if (t.getFullYear() !== godina) continue;
    const red = rezultat.get(a.doctor_id);
    if (!red) continue;
    const m = red[t.getMonth()];
    m.prihod += (a.services || []).reduce((s, x) => s + (Number(x.ukupno) || 0), 0);
    m.termini += 1;
  }
  for (const [doctorId, red] of rezultat) {
    red.forEach((m, i) => {
      const p = praviloZaMjesec(pravila, doctorId, godina, i);
      const pocelo = kljucMjeseca(godina, i) <= tekuci;
      m.pravilo = p;
      m.prihod = r2(m.prihod);
      m.zarada = p ? r2((pocelo ? p.fiksno : 0) + (m.prihod * p.procenat) / 100 + p.po_terminu * m.termini) : 0;
    });
  }
  return rezultat;
}
