// moa-email — slanje emaila preko Resenda (https://resend.com).
//
// Tajne (Supabase → Edge Functions → Secrets): RESEND_API_KEY (obavezno), APP_URL (opciono).
// Pošiljalac, reply-to i potpis su u reminder_settings (Podešavanja → Email).
//
// Akcije (POST body):
//   { akcija: 'posalji', to, subject, html, cijeliDokument?, attachments?: [{filename, content(base64)}], patient_id?, appointment_id?, tip? }
//   { akcija: 'masovno', subject, html, primaoci: [{ email, ime?, patient_id? }] }   (zamjena {ime} u tekstu)
//   { akcija: 'podsjetnici' }   — poziva pg_cron svakih 15 min; šalje email podsjetnik za termine
//                                 po istom vremenu kao SMS (reminder_settings.timing / vrijeme)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.101.1';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const RESEND_API_KEY = Deno.env.get('RESEND_API_KEY') ?? '';
// Klinike (MOA, Doran) dijele bazu: podešavanja (reminder_settings), termini i obavještenja nose klinika_id.
// Klijent šalje "klinika" u tijelu poziva; cron (podsjetnici) prolazi kroz sve klinike.
function appUrl(klinika: string): string {
  if (klinika === 'moa') return Deno.env.get('APP_URL') || 'https://www.moa-app.me';
  return Deno.env.get(`APP_URL_${klinika.toUpperCase()}`) || '';
}

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

interface Podesavanja { klinika_id: string; email_podsjetnik: boolean; email_posiljalac: string | null; email_odgovor: string | null; email_potpis: string | null; timing: string; vrijeme: string; enabled: boolean }

function okvir(sadrzaj: string, potpis: string | null) {
  return `<!doctype html><html><body style="margin:0;background:#f7fafa;font-family:Arial,Helvetica,sans-serif;color:#1f2937">
<div style="max-width:600px;margin:0 auto;padding:24px"><div style="background:#fff;border:1px solid #e0eded;border-radius:12px;padding:28px;font-size:15px;line-height:1.6">
${sadrzaj}
${potpis ? `<p style="margin-top:24px;color:#6b7280;font-size:13px;white-space:pre-line">${esc(potpis)}</p>` : ''}
</div></div></body></html>`;
}

async function resend(tijelo: Record<string, unknown> | Record<string, unknown>[], batch = false) {
  const r = await fetch(`https://api.resend.com/emails${batch ? '/batch' : ''}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(tijelo),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false as const, greska: j?.message || `Resend greška ${r.status}` };
  return { ok: true as const, podaci: j };
}

/** Lokalno vrijeme u Podgorici kao "zidni sat" upisan u UTC — isto kao što se čuvaju termini. */
function lokalnoSada(): Date {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Podgorica', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return new Date(Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second));
}
const datumSr = (iso: string) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}.`;
const vrijemeSr = (iso: string) => iso.slice(11, 16);

// deno-lint-ignore no-explicit-any
async function podsjetnici(supabase: any, s: Podesavanja): Promise<Record<string, unknown>> {
      const klinika = s.klinika_id || 'moa';
      if (!s.email_posiljalac) return ({ success: false, poruka: 'Nije upisan pošiljalac', poslato: 0 });
      const osnova = { from: s.email_posiljalac, ...(s.email_odgovor ? { reply_to: s.email_odgovor } : {}) };
      const url = appUrl(klinika);
      if (!s.enabled || !s.email_podsjetnik) return ({ success: true, poruka: 'Email podsjetnici nisu uključeni', poslato: 0 });
      const sada = lokalnoSada();
      let od: Date, doK: Date;
      if (s.timing === 'sat_prije') {
        od = new Date(sada.getTime() + 45 * 60000); doK = new Date(sada.getTime() + 80 * 60000);
      } else {
        const [h, m] = String(s.vrijeme || '09:00').split(':').map(Number);
        if (sada.getUTCHours() < h || (sada.getUTCHours() === h && sada.getUTCMinutes() < m)) return ({ success: true, poruka: `Još nije vrijeme (${s.vrijeme})`, poslato: 0 });
        const dan = new Date(sada);
        if (s.timing === 'dan_prije') dan.setUTCDate(dan.getUTCDate() + 1);
        const d = dan.toISOString().slice(0, 10);
        od = new Date(`${d}T00:00:00Z`); doK = new Date(`${d}T23:59:59Z`);
      }
      const { data: termini } = await supabase.from('appointments')
        .select('id, patient_id, pocetak, confirm_token, patient:patients(ime, prezime, email)')
        .gte('pocetak', od.toISOString()).lte('pocetak', doK.toISOString()).in('status', ['zakazan', 'potvrdjen']).eq('klinika_id', klinika);
      const saEmailom = (termini || []).filter((t: { patient?: { email?: string } }) => t.patient?.email);
      if (!saEmailom.length) return ({ success: true, poslato: 0 });
      const { data: vec } = await supabase.from('notifications').select('appointment_id').eq('tip', 'podsjetnik_email').eq('klinika_id', klinika).in('appointment_id', saEmailom.map((t: { id: string }) => t.id));
      const poslati = new Set((vec || []).map((x: { appointment_id: string }) => x.appointment_id));
      let poslato = 0;
      for (const t of saEmailom as { id: string; patient_id: string; pocetak: string; confirm_token: string | null; patient: { ime: string; prezime: string; email: string } }[]) {
        if (poslati.has(t.id)) continue;
        const sadrzaj = `<p>Poštovani/a ${esc(t.patient.ime)},</p>
<p>podsjećamo Vas da imate zakazan termin <b>${datumSr(t.pocetak)} u ${vrijemeSr(t.pocetak)}h</b>.</p>
${t.confirm_token && url ? `<p><a href="${url}/p/${t.confirm_token}" style="display:inline-block;background:#238A8A;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px">Potvrdite dolazak</a></p>` : ''}
<p>Ako ne možete doći, molimo Vas da nas obavijestite na vrijeme.</p>`;
        const r = await resend({ ...osnova, to: t.patient.email, subject: `Podsjetnik: termin ${datumSr(t.pocetak)} u ${vrijemeSr(t.pocetak)}h`, html: okvir(sadrzaj, s.email_potpis) });
        await supabase.from('notifications').insert({
          klinika_id: klinika, patient_id: t.patient_id, appointment_id: t.id, kanal: 'email', tip: 'podsjetnik_email', status: r.ok ? 'sent' : 'failed',
          naslov: 'Podsjetnik za termin', sadrzaj: `Podsjetnik ${datumSr(t.pocetak)} ${vrijemeSr(t.pocetak)}`, email: t.patient.email,
          patient_ime: `${t.patient.ime} ${t.patient.prezime}`, error: r.ok ? null : r.greska, resend_id: r.ok ? r.podaci?.id : null,
          datum_slanja: new Date().toISOString(), channel_used: 'email',
        });
        if (r.ok) poslato++;
      }
      return ({ success: true, poslato });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

  try {
    const b = await req.json().catch(() => ({}));
    if (!RESEND_API_KEY) return json({ success: false, error: 'Email nije podešen: nedostaje RESEND_API_KEY u Supabase tajnama.' });

    // ---------- podsjetnici (cron) — sve klinike redom ----------
    if (b.akcija === 'podsjetnici') {
      const { data: redovi } = await supabase.from('reminder_settings').select('*');
      const klinike: Record<string, unknown> = {};
      for (const red of (redovi || []) as Podesavanja[]) klinike[red.klinika_id || 'moa'] = await podsjetnici(supabase, red);
      return json({ success: true, klinike });
    }

    const klinika = typeof b.klinika === 'string' ? b.klinika : 'moa';
    const { data: pod } = await supabase.from('reminder_settings').select('*').eq('klinika_id', klinika).limit(1).maybeSingle();
    const s = pod as Podesavanja | null;
    if (!s?.email_posiljalac) return json({ success: false, error: 'Upišite pošiljaoca u Podešavanja → Email (npr. Klinika <termini@vas-domen.me>).' });
    const osnova = { from: s.email_posiljalac, ...(s.email_odgovor ? { reply_to: s.email_odgovor } : {}) };

    // ---------- jedan mejl ----------
    if (b.akcija === 'posalji') {
      if (!b.to || !b.subject || !b.html) return json({ success: false, error: 'Nedostaje primalac, naslov ili tekst.' }, 400);
      // cijeliDokument: gotov HTML dokument (izvještaj, karton) ide bez okvira
      const r = await resend({ ...osnova, to: b.to, subject: b.subject, html: b.cijeliDokument ? b.html : okvir(b.html, s.email_potpis), attachments: b.attachments });
      await supabase.from('notifications').insert({
        klinika_id: klinika, patient_id: b.patient_id || null, appointment_id: b.appointment_id || null, kanal: 'email', tip: b.tip || 'email',
        status: r.ok ? 'sent' : 'failed', sadrzaj: String(b.html).replace(/<[^>]+>/g, ' ').slice(0, 2000), naslov: b.subject,
        email: Array.isArray(b.to) ? b.to.join(', ') : b.to, error: r.ok ? null : r.greska, resend_id: r.ok ? r.podaci?.id : null,
        datum_slanja: new Date().toISOString(), channel_used: 'email',
      });
      return json(r.ok ? { success: true, id: r.podaci?.id } : { success: false, error: r.greska });
    }

    // ---------- masovno (u paketima po 100) ----------
    if (b.akcija === 'masovno') {
      const primaoci: { email: string; ime?: string; patient_id?: string }[] = (b.primaoci || []).filter((p: { email?: string }) => p.email && /@/.test(p.email));
      if (!primaoci.length || !b.subject || !b.html) return json({ success: false, error: 'Nema primalaca, naslova ili teksta.' }, 400);
      let poslato = 0, neuspjelo = 0;
      for (let i = 0; i < primaoci.length; i += 100) {
        const paket = primaoci.slice(i, i + 100);
        const r = await resend(paket.map((p) => ({
          ...osnova, to: p.email, subject: b.subject, html: okvir(String(b.html).replaceAll('{ime}', esc(p.ime || '')), s.email_potpis),
        })), true);
        await supabase.from('notifications').insert(paket.map((p) => ({
          klinika_id: klinika, patient_id: p.patient_id || null, kanal: 'email', tip: 'kampanja', status: r.ok ? 'sent' : 'failed', naslov: b.subject,
          sadrzaj: String(b.html).replace(/<[^>]+>/g, ' ').slice(0, 2000), email: p.email, patient_ime: p.ime || null,
          error: r.ok ? null : r.greska, datum_slanja: new Date().toISOString(), channel_used: 'email',
        })));
        if (r.ok) poslato += paket.length; else neuspjelo += paket.length;
      }
      return json({ success: true, poslato, neuspjelo });
    }

    return json({ success: false, error: 'Nepoznata akcija' }, 400);
  } catch (e) {
    console.error(e);
    return json({ success: false, error: e instanceof Error ? e.message : 'Greška pri slanju' }, 500);
  }
});
