// Praćenje radnog vremena (tabela radno_vrijeme_evidencija).
import { supabase, jedinicaZaUpiteId } from './supabase';

export interface UnosRada {
  id: string;
  user_id: string;
  pocetak: string;
  kraj: string | null;
  napomena: string | null;
  rucno: boolean;
  establishment_id: string | null;
}

export async function otvoreniUnos(userId: string): Promise<UnosRada | null> {
  const { data } = await supabase.from('radno_vrijeme_evidencija').select('*').eq('user_id', userId).is('kraj', null).maybeSingle();
  return (data as UnosRada) || null;
}

export async function pocniRad(userId: string): Promise<UnosRada> {
  const { data, error } = await supabase.from('radno_vrijeme_evidencija')
    .insert({ user_id: userId, establishment_id: jedinicaZaUpiteId() || null }).select().single();
  if (error) {
    if (error.code === '23505') throw new Error('Rad je već započet.');
    throw error;
  }
  return data as UnosRada;
}

export async function zavrsiRad(id: string) {
  const { error } = await supabase.from('radno_vrijeme_evidencija').update({ kraj: new Date().toISOString() }).eq('id', id);
  if (error) throw error;
}

export async function ucitajUnose(odIso: string, doIso: string): Promise<UnosRada[]> {
  const { data, error } = await supabase.from('radno_vrijeme_evidencija').select('*')
    .gte('pocetak', odIso).lt('pocetak', doIso).order('pocetak', { ascending: false });
  if (error) throw error;
  return (data || []) as UnosRada[];
}

export async function sacuvajUnos(u: Partial<UnosRada> & { user_id: string; pocetak: string }) {
  const red = { ...u, rucno: true };
  const { error } = u.id
    ? await supabase.from('radno_vrijeme_evidencija').update(red).eq('id', u.id)
    : await supabase.from('radno_vrijeme_evidencija').insert({ ...red, establishment_id: jedinicaZaUpiteId() || null });
  if (error) throw new Error(error.message.includes('check') ? 'Kraj mora biti posle početka.' : error.message);
}

export async function obrisiUnos(id: string) {
  const { error } = await supabase.from('radno_vrijeme_evidencija').delete().eq('id', id);
  if (error) throw error;
}

export function trajanjeMin(u: Pick<UnosRada, 'pocetak' | 'kraj'>, sad = new Date()): number {
  const kraj = u.kraj ? new Date(u.kraj) : sad;
  return Math.max(0, Math.round((kraj.getTime() - new Date(u.pocetak).getTime()) / 60000));
}

export const satiMin = (m: number) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
