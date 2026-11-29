// Kompletan izvoz podataka u jedan Excel fajl (sigurnosna kopija / prelazak / knjigovođa).
// Svaka tabela je jedan list; kolone su kako stoje u bazi, uz dodato ime pacijenta radi čitljivosti.
// Tabele poslovne jedinice mogu se izvesti za aktivnu jedinicu ili za sve.
import * as XLSX from 'xlsx';
import { supabase } from './supabase';

interface Tabela { tabela: string; list: string; poJedinici?: boolean; red?: string }

export const TABELE_ZA_IZVOZ: Tabela[] = [
  { tabela: 'patients', list: 'Pacijenti', red: 'prezime' },
  { tabela: 'appointments', list: 'Termini', red: 'pocetak' },
  { tabela: 'appointment_services', list: 'Usluge u terminima' },
  { tabela: 'examinations', list: 'Pregledi i nalazi', poJedinici: true, red: 'datum' },
  { tabela: 'pacijent_alergije', list: 'Alergije' },
  { tabela: 'pacijent_rizici', list: 'Rizici' },
  { tabela: 'pacijent_dijagnoze', list: 'Dijagnoze' },
  { tabela: 'pacijent_dokumenti', list: 'Dokumenti (spisak)' },
  { tabela: 'planirani_tretmani', list: 'Plan tretmana' },
  { tabela: 'payments', list: 'Naplata', poJedinici: true, red: 'datum' },
  { tabela: 'dugovanja', list: 'Dugovi', poJedinici: true },
  { tabela: 'uplate_duga', list: 'Uplate dugova', poJedinici: true },
  { tabela: 'vauceri', list: 'Vaučeri', poJedinici: true },
  { tabela: 'services', list: 'Cjenovnik' },
  { tabela: 'service_categories', list: 'Kategorije usluga' },
  { tabela: 'doctors', list: 'Osoblje' },
  { tabela: 'materials', list: 'Materijali', poJedinici: true },
  { tabela: 'material_usage', list: 'Utrošak materijala', poJedinici: true },
  { tabela: 'material_kretanja', list: 'Kretanje lagera', poJedinici: true },
  { tabela: 'ulazne_fakture', list: 'Ulazne fakture', poJedinici: true, red: 'datum_fakture' },
  { tabela: 'dobavljaci', list: 'Dobavljači', red: 'naziv' },
  { tabela: 'placanja_dobavljacima', list: 'Plaćanja dobavljačima', poJedinici: true },
  { tabela: 'kategorije_troskova', list: 'Kategorije troškova' },
];

async function sviRedovi(t: Tabela, sveJedinice: boolean): Promise<Record<string, unknown>[]> {
  const varijante = t.poJedinici && sveJedinice ? ['nije_prazno', 'prazno'] : [''];
  const sve: Record<string, unknown>[] = [];
  for (const v of varijante) {
    for (let od = 0; ; od += 1000) {
      let q = supabase.from(t.tabela).select('*').range(od, od + 999);
      // Filter po jedinici u URL-u znači da omotač u supabase.ts ne dodaje aktivnu jedinicu
      if (v === 'nije_prazno') q = q.not('establishment_id', 'is', null);
      if (v === 'prazno') q = q.is('establishment_id', null);
      if (t.red) q = q.order(t.red);
      q = q.order('id');
      const { data, error } = await q;
      if (error) throw new Error(`${t.list}: ${error.message}`);
      sve.push(...((data || []) as Record<string, unknown>[]));
      if (!data || data.length < 1000) break;
    }
  }
  return sve;
}

function ravno(red: Record<string, unknown>): Record<string, unknown> {
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(red)) {
    o[k] = v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
    if (typeof o[k] === 'string' && (o[k] as string).length > 32000) o[k] = (o[k] as string).slice(0, 32000) + '…'; // granica ćelije u Excelu
  }
  return o;
}

export async function izveziSvePodatke(sveJedinice: boolean, napredak: (tekst: string) => void): Promise<{ fajl: string; brojevi: Record<string, number> }> {
  const wb = XLSX.utils.book_new();
  const brojevi: Record<string, number> = {};
  let imenaPacijenata = new Map<string, string>();
  for (const t of TABELE_ZA_IZVOZ) {
    napredak(`Učitavam: ${t.list}…`);
    const redovi = await sviRedovi(t, sveJedinice);
    if (t.tabela === 'patients') imenaPacijenata = new Map(redovi.map((p) => [String(p.id), `${p.ime ?? ''} ${p.prezime ?? ''}`.trim()]));
    const zaList = redovi.map((r) => {
      const o = ravno(r);
      return 'patient_id' in r && r.patient_id ? { pacijent: imenaPacijenata.get(String(r.patient_id)) || '', ...o } : o;
    });
    XLSX.utils.book_append_sheet(wb, zaList.length ? XLSX.utils.json_to_sheet(zaList) : XLSX.utils.aoa_to_sheet([['(nema podataka)']]), t.list.slice(0, 31));
    brojevi[t.list] = redovi.length;
  }
  napredak('Pravim Excel fajl…');
  const fajl = `MOA_izvoz_${sveJedinice ? 'sve_jedinice' : 'jedinica'}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.xlsx`;
  XLSX.writeFile(wb, fajl);
  await supabase.rpc('zabiljezi_dogadjaj', {
    p_opis: `Izvoz svih podataka (${sveJedinice ? 'sve jedinice' : 'aktivna jedinica'})`, p_tabela: 'aplikacija', p_patient_id: null, p_detalji: brojevi,
  });
  return { fajl, brojevi };
}
