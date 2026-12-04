// Cijeli karton pacijenta: štampa (PDF), ZIP sa svim dokumentima i slanje emailom.
// Jedinice se ne miješaju: pregledi su samo iz aktivne poslovne jedinice.
import JSZip from 'jszip';
import { supabase } from './supabase';
import { BUCKET, RIZICI, TEZINA_LABELS, loadZdravlje, type Dokument } from './karton';
import { posaljiEmail } from './email';
import { opisZona } from './zoneTretmana';
import type { Establishment, Patient } from '../types';

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));
const dat = (s?: string | null) => (s ? `${s.slice(8, 10)}.${s.slice(5, 7)}.${s.slice(0, 4)}.` : '');

interface PregledRed {
  datum: string; razlog_dolaska: string | null; nalaz: string | null; rezultati: string | null; terapija: string | null;
  preporuke: string | null; kontrolni_pregled: string | null; zone_tretmana?: string[] | null; doctor?: { ime: string; prezime: string; titula?: string | null } | null;
  establishment?: { kratki_naziv?: string | null; naziv?: string } | null;
}

async function podaci(patientId: string) {
  const [zdravlje, pregledi, dokumenti, plan] = await Promise.all([
    loadZdravlje(patientId),
    supabase.from('examinations')
      // '*' umjesto spiska kolona: izvoz radi i dok baza jos nema kolonu zone_tretmana
      .select('*, doctor:doctors(ime, prezime, titula), establishment:establishments(kratki_naziv, naziv)')
      .eq('patient_id', patientId).order('datum', { ascending: false }), // filter jedinice dodaje supabase omotac
    supabase.from('pacijent_dokumenti').select('*').eq('patient_id', patientId).order('datum', { ascending: false }),
    supabase.from('planirani_tretmani').select('naziv, planirano_za, status, broj_tretmana, uradjeno').eq('patient_id', patientId).in('status', ['planiran', 'zakazan']),
  ]);
  return {
    zdravlje,
    pregledi: (pregledi.data || []) as unknown as PregledRed[],
    dokumenti: (dokumenti.data || []) as Dokument[],
    plan: plan.data || [],
  };
}

export async function napraviKartonHtml(p: Patient, ustanova: Establishment | null) {
  const d = await podaci(p.id);
  const red = (k: string, v: unknown) => (v ? `<tr><th>${k}</th><td>${esc(v)}</td></tr>` : '');
  const html = `<!doctype html><html lang="sr"><head><meta charset="utf-8"><title>Karton — ${esc(p.ime)} ${esc(p.prezime)}</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;color:#1f2937;font-size:12.5px;line-height:1.5;margin:28px}
h1{font-size:20px;margin:0 0 2px} h2{font-size:14px;margin:22px 0 6px;padding-bottom:4px;border-bottom:1.5px solid #238A8A;color:#1B6F6F}
.muted{color:#6b7280} table{border-collapse:collapse;width:100%} th,td{text-align:left;vertical-align:top;padding:3px 8px 3px 0}
th{width:170px;color:#6b7280;font-weight:normal} .pregled{border:1px solid #e0eded;border-radius:8px;padding:10px 12px;margin:8px 0;page-break-inside:avoid}
.pregled b{color:#374151} .upoz{background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:8px;padding:8px 12px;margin-top:10px}
@media print{body{margin:14mm}}
</style></head><body>
<p class="muted">${esc(ustanova?.naziv || '')}${ustanova?.adresa ? ` · ${esc(ustanova.adresa)}` : ''}${ustanova?.grad ? `, ${esc(ustanova.grad)}` : ''}</p>
<h1>${esc(p.ime)} ${esc(p.prezime)}</h1>
<p class="muted">Karton pacijenta · izvod od ${dat(new Date().toISOString())}</p>
${d.zdravlje.alergije.length ? `<div class="upoz"><b>Alergije:</b> ${d.zdravlje.alergije.map((a) => `${esc(a.naziv)} (${esc(TEZINA_LABELS[a.tezina])})`).join(', ')}</div>` : ''}
<h2>Osnovni podaci</h2>
<table>${red('Datum rođenja', dat(p.datum_rodjenja))}${red('Pol', p.pol === 'zenski' ? 'Ženski' : p.pol === 'muski' ? 'Muški' : '')}${red('JMBG', p.jmbg)}
${red('Telefon', p.telefon)}${red('Email', p.email)}${red('Adresa', [p.adresa, p.grad].filter(Boolean).join(', '))}${red('Ime roditelja', p.ime_roditelja)}
${red('Osiguranje', p.osiguranje)}${red('Napomena', p.napomena)}</table>
${d.zdravlje.rizici.length ? `<h2>Faktori rizika</h2><table>${d.zdravlje.rizici.map((r) => red(RIZICI[r.tip] || r.tip, r.opis || 'da')).join('')}</table>` : ''}
${d.zdravlje.dijagnoze.length ? `<h2>Dijagnoze</h2><table>${d.zdravlje.dijagnoze.map((x) => red(`${esc(x.mkb_sifra)} · ${dat(x.datum)}`, `${x.naziv}${x.tip === 'porodicna' ? ' (porodična)' : ''}`)).join('')}</table>` : ''}
${d.plan.length ? `<h2>Plan tretmana</h2><table>${d.plan.map((x: { naziv: string; planirano_za: string | null; broj_tretmana: number; uradjeno: number }) => red(dat(x.planirano_za) || 'bez roka', `${x.naziv}${x.broj_tretmana > 1 ? ` (${x.uradjeno + 1}. od ${x.broj_tretmana})` : ''}`)).join('')}</table>` : ''}
<h2>Pregledi (${d.pregledi.length})</h2>
${d.pregledi.map((x) => `<div class="pregled"><p><b>${dat(x.datum)}</b>${x.doctor ? ` · ${esc(x.doctor.titula || 'Dr')} ${esc(x.doctor.ime)} ${esc(x.doctor.prezime)}` : ''}${x.establishment ? ` · ${esc(x.establishment.kratki_naziv || x.establishment.naziv)}` : ''}</p>
<table>${red('Razlog dolaska', x.razlog_dolaska)}${red('Nalaz', x.nalaz)}${red('Rezultati', x.rezultati)}${red('Terapija', x.terapija)}${red('Zone tretmana', opisZona(x.zone_tretmana))}${red('Preporuke', x.preporuke)}${red('Kontrola', x.kontrolni_pregled)}</table></div>`).join('') || '<p class="muted">Nema upisanih pregleda.</p>'}
${d.dokumenti.length ? `<h2>Priloženi dokumenti (${d.dokumenti.length})</h2><table>${d.dokumenti.map((x) => red(dat(x.datum), x.naziv)).join('')}</table>` : ''}
</body></html>`;
  return { html, dokumenti: d.dokumenti };
}

export async function stampajKarton(p: Patient, ustanova: Establishment | null) {
  const { html } = await napraviKartonHtml(p, ustanova);
  const iframe = document.createElement('iframe');
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: 'none' });
  document.body.appendChild(iframe);
  const doc = iframe.contentDocument;
  if (!doc) return;
  doc.open(); doc.write(html); doc.close();
  setTimeout(() => { iframe.contentWindow?.print(); setTimeout(() => iframe.remove(), 1000); }, 300);
  await supabase.rpc('zabiljezi_dogadjaj', { p_opis: 'Štampa kartona', p_tabela: 'patients', p_patient_id: p.id, p_detalji: null });
}

const bezZnakova = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj').replace(/Đ/g, 'Dj').replace(/[^\w.-]+/g, '_');

export async function preuzmiKartonZip(p: Patient, ustanova: Establishment | null, napredak?: (t: string) => void) {
  const { html, dokumenti } = await napraviKartonHtml(p, ustanova);
  const zip = new JSZip();
  zip.file('karton.html', html);
  const folder = zip.folder('dokumenti')!;
  let i = 0;
  for (const dok of dokumenti) {
    napredak?.(`Dokument ${++i} od ${dokumenti.length}…`);
    const { data } = await supabase.storage.from(BUCKET).download(dok.putanja);
    if (data) {
      const ext = dok.putanja.split('.').pop();
      folder.file(`${dok.datum?.slice(0, 10) || ''}_${bezZnakova(dok.naziv).replace(new RegExp(`\\.${ext}$`), '')}.${ext}`, data);
    }
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `Karton_${bezZnakova(`${p.prezime}_${p.ime}`)}.zip`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  await supabase.rpc('zabiljezi_dogadjaj', { p_opis: `Preuzet karton (ZIP, ${dokumenti.length} dokumenata)`, p_tabela: 'patients', p_patient_id: p.id, p_detalji: null });
}

export async function posaljiKartonEmailom(p: Patient, ustanova: Establishment | null) {
  if (!p.email) throw new Error('Pacijent nema email u kartonu.');
  const { html } = await napraviKartonHtml(p, ustanova);
  await posaljiEmail({ to: p.email, subject: `Vaš karton — ${ustanova?.naziv || 'ordinacija'}`, html, cijeliDokument: true, patient_id: p.id, tip: 'karton' });
}
