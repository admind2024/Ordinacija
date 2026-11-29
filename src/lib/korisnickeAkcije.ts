// Log korisnickih akcija: citanje i opis zapisa iz tabele korisnicke_akcije.
// Zapise upisuje baza (trigger zabiljezi_akciju), vidi supabase/migrations/20261129_korisnicke_akcije.sql.
import { supabase } from './supabase';
import { SIMBOL } from './brend';

export type VrstaAkcije = 'kreirano' | 'izmijenjeno' | 'obrisano' | 'dogadjaj';

export interface KorisnickaAkcija {
  id: number;
  created_at: string;
  korisnik_id: string | null;
  korisnik_ime: string | null;
  akcija: VrstaAkcije;
  tabela: string;
  zapis_id: string | null;
  patient_id: string | null;
  establishment_id: string | null;
  promijenjena_polja: string[] | null;
  stara_vrijednost: Record<string, unknown> | null;
  nova_vrijednost: Record<string, unknown> | null;
  opis: string | null;
}

export const NAZIVI_TABELA: Record<string, string> = {
  appointments: 'Termin',
  appointment_services: 'Usluga u terminu',
  examinations: 'Pregled i nalaz',
  payments: 'Naplata',
  dugovanja: 'Dug',
  uplate_duga: 'Uplata duga',
  patients: 'Pacijent',
  vauceri: 'Vaučer',
  material_usage: 'Utrošak materijala',
  materials: 'Materijal',
  material_kretanja: 'Kretanje lagera',
  popisi: 'Popis',
  services: 'Usluga u cjenovniku',
  service_categories: 'Kategorija usluga',
  users: 'Korisnik',
  doctors: 'Osoblje',
  rooms: 'Ordinacija / aparat',
  establishments: 'Ustanova',
  pacijent_dokumenti: 'Dokument pacijenta',
  pacijent_alergije: 'Alergija',
  pacijent_rizici: 'Faktor rizika',
  pacijent_dijagnoze: 'Dijagnoza',
  zakljucenja_smjene: 'Zaključenje smjene',
  zakljucenja_dana: 'Zaključenje dana',
  lista_cekanja: 'Lista čekanja',
  smjene: 'Smjena',
  odsustva: 'Odsustvo',
  kalendar_dogadjaji: 'Interni događaj',
  prijava: 'Prijava',
  aplikacija: 'Aplikacija',
};

export const NAZIVI_AKCIJA: Record<VrstaAkcije, string> = {
  kreirano: 'Kreirano',
  izmijenjeno: 'Izmijenjeno',
  obrisano: 'Obrisano',
  dogadjaj: 'Događaj',
};

const NAZIVI_POLJA: Record<string, string> = {
  pocetak: 'Početak', kraj: 'Kraj', status: 'Status', napomena: 'Napomena', doctor_id: 'Ljekar',
  room_id: 'Ordinacija', patient_id: 'Pacijent', naziv: 'Naziv', cijena: 'Cijena', kolicina: 'Količina',
  popust: 'Popust', ukupno: 'Ukupno', iznos: 'Iznos', preostalo: 'Preostalo', metoda: 'Način plaćanja',
  nacin_placanja: 'Način plaćanja', datum: 'Datum', opis: 'Opis', ime: 'Ime', prezime: 'Prezime',
  telefon: 'Telefon', email: 'Email', adresa: 'Adresa', datum_rodjenja: 'Datum rođenja', jmbg: 'JMBG',
  razlog_dolaska: 'Razlog dolaska', nalaz: 'Nalaz', terapija: 'Terapija', preporuke: 'Preporuke',
  rezultati: 'Rezultati', kontrolni_pregled: 'Kontrola', uloga: 'Uloga', aktivan: 'Aktivan',
  fiskalni_broj: 'Fiskalni broj', fiskalni_status: 'Fiskalni status', vazi_do: 'Važi do', broj: 'Broj',
  trajanje: 'Trajanje', saldo: 'Saldo', osiguranje: 'Osiguranje',
};

export function nazivPolja(k: string): string {
  return NAZIVI_POLJA[k] || k.replace(/_/g, ' ');
}

export function prikaziVrijednost(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Da' : 'Ne';
  if (typeof v === 'number') return v.toLocaleString('sr-Latn-ME');
  if (typeof v === 'string') {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) {
      const d = new Date(v);
      if (!isNaN(d.getTime())) return d.toLocaleString('sr-Latn-ME', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const [y, m, d] = v.split('-');
      return `${d}.${m}.${y}.`;
    }
    return v;
  }
  return JSON.stringify(v);
}

/** Kratak opis zapisa: "05.12.2026. 14:00", "Morpheus 8 lice · 42.000", "Iznos 6.000"... */
export function opisZapisa(a: KorisnickaAkcija): string {
  if (a.akcija === 'dogadjaj') return a.opis || '';
  const r = { ...(a.stara_vrijednost || {}), ...(a.nova_vrijednost || {}) } as Record<string, unknown>;
  const dijelovi: string[] = [];
  if (r.pocetak) dijelovi.push(prikaziVrijednost(r.pocetak));
  if (r.naziv) dijelovi.push(String(r.naziv));
  if (r.ime || r.prezime) dijelovi.push(`${r.ime || ''} ${r.prezime || ''}`.trim());
  if (r.razlog_dolaska && !dijelovi.length) dijelovi.push(String(r.razlog_dolaska).slice(0, 60));
  if (r.opis && !dijelovi.length) dijelovi.push(String(r.opis).slice(0, 60));
  const iznos = r.ukupno ?? r.iznos ?? r.cijena;
  if (iznos !== undefined && iznos !== null) dijelovi.push(`${prikaziVrijednost(Number(iznos))} ${SIMBOL}`);
  if (a.akcija === 'izmijenjeno' && a.promijenjena_polja?.length) {
    dijelovi.push(`promijenjeno: ${a.promijenjena_polja.map(nazivPolja).join(', ')}`);
  }
  return dijelovi.join(' · ');
}

export interface FilterAkcija {
  od: string; // YYYY-MM-DD
  do: string; // YYYY-MM-DD (uključivo)
  akcija: VrstaAkcije | '';
  tabela: string;
  korisnikId: string;
  patientId: string;
}

export const VELICINA_STRANE = 200;

export async function ucitajAkcije(f: FilterAkcija, strana = 0): Promise<KorisnickaAkcija[]> {
  const doKraja = new Date(`${f.do}T00:00:00`);
  doKraja.setDate(doKraja.getDate() + 1);
  let q = supabase
    .from('korisnicke_akcije')
    .select('*')
    .gte('created_at', new Date(`${f.od}T00:00:00`).toISOString())
    .lt('created_at', doKraja.toISOString())
    .order('created_at', { ascending: false })
    .range(strana * VELICINA_STRANE, strana * VELICINA_STRANE + VELICINA_STRANE - 1);
  if (f.akcija) q = q.eq('akcija', f.akcija);
  if (f.tabela) q = q.eq('tabela', f.tabela);
  if (f.korisnikId) q = q.eq('korisnik_id', f.korisnikId);
  if (f.patientId) q = q.eq('patient_id', f.patientId);
  const { data, error } = await q;
  if (error) throw error;
  return (data || []) as KorisnickaAkcija[];
}

export async function zabiljeziDogadjaj(opis: string, tabela = 'aplikacija', patientId?: string | null, detalji?: unknown) {
  await supabase.rpc('zabiljezi_dogadjaj', {
    p_opis: opis,
    p_tabela: tabela,
    p_patient_id: patientId || null,
    p_detalji: detalji ?? null,
  });
}
