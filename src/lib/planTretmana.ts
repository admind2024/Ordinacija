// Plan tretmana pacijenta (tabela planirani_tretmani).
import { addDays, format } from 'date-fns';
import { supabase, jedinicaZaUpiteId } from './supabase';

export type StatusPlana = 'planiran' | 'zakazan' | 'zavrsen' | 'otkazan';

export interface PlaniraniTretman {
  id: string;
  patient_id: string;
  service_id: string | null;
  naziv: string;
  doctor_id: string | null;
  planirano_za: string | null;
  broj_tretmana: number;
  uradjeno: number;
  razmak_dana: number | null;
  napomena: string | null;
  status: StatusPlana;
  appointment_id: string | null;
  establishment_id: string | null;
  created_at: string;
  patient?: { ime: string; prezime: string; telefon: string | null } | null;
}

export const NAZIV_STATUSA_PLANA: Record<StatusPlana, string> = {
  planiran: 'Treba zakazati', zakazan: 'Zakazan', zavrsen: 'Završen', otkazan: 'Otkazan',
};

export async function ucitajPlan(patientId: string): Promise<PlaniraniTretman[]> {
  const { data, error } = await supabase.from('planirani_tretmani').select('*').eq('patient_id', patientId)
    .order('status').order('planirano_za', { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data || []) as PlaniraniTretman[];
}

/** Svi tretmani koje treba zakazati do zadatog dana (za recepciju). */
export async function ucitajZaZakazivanje(doDana: string): Promise<PlaniraniTretman[]> {
  const { data, error } = await supabase.from('planirani_tretmani')
    .select('*, patient:patients(ime, prezime, telefon)')
    .eq('status', 'planiran')
    .or(`planirano_za.lte.${doDana},planirano_za.is.null`)
    .order('planirano_za', { ascending: true, nullsFirst: false });
  if (error) throw error;
  return (data || []) as PlaniraniTretman[];
}

export async function dodajPlan(p: Omit<PlaniraniTretman, 'id' | 'created_at' | 'uradjeno' | 'status' | 'appointment_id' | 'establishment_id' | 'patient'> & { planirao_user_id?: string | null }) {
  const { error } = await supabase.from('planirani_tretmani').insert({ ...p, establishment_id: jedinicaZaUpiteId() || null });
  if (error) throw error;
}

export async function izmijeniPlan(id: string, izmjene: Partial<PlaniraniTretman>) {
  const { error } = await supabase.from('planirani_tretmani').update(izmjene).eq('id', id);
  if (error) throw error;
}

export async function obrisiPlan(id: string) {
  const { error } = await supabase.from('planirani_tretmani').delete().eq('id', id);
  if (error) throw error;
}

/** Jedan tretman iz plana je urađen: ako serija nije gotova, sljedeći se planira posle razmaka. */
export async function oznaciUradjen(p: PlaniraniTretman) {
  const uradjeno = p.uradjeno + 1;
  if (uradjeno >= p.broj_tretmana) {
    return izmijeniPlan(p.id, { uradjeno, status: 'zavrsen', appointment_id: null });
  }
  const sljedeci = p.razmak_dana ? format(addDays(new Date(), p.razmak_dana), 'yyyy-MM-dd') : p.planirano_za;
  return izmijeniPlan(p.id, { uradjeno, status: 'planiran', appointment_id: null, planirano_za: sljedeci });
}
