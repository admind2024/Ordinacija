import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.101.1';

/**
 * send-survey-sms — procesira survey_sms_queue.
 * Pozvana iz pg_cron svaki 5 minuta.
 * Pokupi redove gdje status='pending' AND scheduled_at <= now(), posalje SMS i azurira.
 */

const SMS_PROXY = 'https://www.rakunat.com/_functions/smssend';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function formatPhone(phone: string): string {
  return (phone || '').replace(/[^\d+]/g, '').replace(/^\+/, '');
}

function stripDiacritics(text: string): string {
  if (!text) return '';
  return text.replace(/đ/g, 'dz').replace(/Đ/g, 'Dz').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

// Klinike (MOA, Doran) dijele bazu: svaka ima svoj red u reminder_settings (klinika_id), svoj red cekanja i domen.
const NAZIV_KLINIKE: Record<string, string> = { moa: 'MOA klinici', doran: 'Doran Clinic' };
function appUrlKlinike(klinika: string): string {
  if (klinika === 'moa') return Deno.env.get('APP_URL') || 'https://ordinacija-rademilosevic87-3335s-projects.vercel.app';
  return Deno.env.get(`APP_URL_${klinika.toUpperCase()}`) || '';
}

// deno-lint-ignore no-explicit-any
async function obradiKliniku(supabase: any, settings: any): Promise<Record<string, unknown>> {
    const klinika: string = settings.klinika_id || 'moa';
    if (!settings?.sms_api_key || !settings?.sms_sender_name) {
      return { success: false, error: 'SMS nije konfigurisan' };
    }
    const appUrl = appUrlKlinike(klinika);
    if (!appUrl) return { success: false, error: `Nije postavljen APP_URL_${klinika.toUpperCase()}` };

    const DEFAULT_SMS_TEMPLATE = `Hvala na posjeti ${NAZIV_KLINIKE[klinika] || 'nasoj klinici'}! Molimo ocijenite vase iskustvo (30 sek): {link}`;
    // Prvo nova lokacija (sms.anketa iz Podesavanja/Sabloni), pa fallback na stari survey_sms
    const smsTemplate: string =
      settings?.message_templates?.sms?.anketa
      || settings?.message_templates?.survey_sms
      || DEFAULT_SMS_TEMPLATE;

    // 2. Pokupi pending redove ciji je scheduled_at prosao
    const { data: queue } = await supabase
      .from('survey_sms_queue')
      .select('*, survey:surveys(id, naziv, aktivan)')
      .eq('status', 'pending')
      .eq('klinika_id', klinika)
      .lte('scheduled_at', new Date().toISOString())
      .order('scheduled_at', { ascending: true })
      .limit(20);

    if (!queue || queue.length === 0) {
      return { success: true, sent: 0, message: 'Nema zakazanih anketa' };
    }

    let sent = 0;
    let failed = 0;

    for (const item of queue) {
      // Preskoci ako anketa vise nije aktivna
      if (!item.survey?.aktivan) {
        await supabase.from('survey_sms_queue').update({ status: 'skipped', error: 'Anketa deaktivirana' }).eq('id', item.id);
        continue;
      }

      // Generiši link sa jednokratnim tokenom (zakljucava se nakon submita)
      // item.token postoji od migracije 20260416_survey_token.sql (auto-gen UUID),
      // fallback na survey_id za stare redove bez tokena
      const linkParam = item.token || item.survey_id;
      const surveyLink = `${appUrl}/anketa/${linkParam}`;
      const text = stripDiacritics(smsTemplate.replace('{link}', surveyLink));

      try {
        const res = await fetch(SMS_PROXY, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: formatPhone(item.patient_telefon),
            text,
            apiKey: settings.sms_api_key,
            senderName: settings.sms_sender_name,
            userEmail: settings.sms_email || '',
            campaignId: '',
            source: 'ordinacija-survey',
          }),
        });
        const result = await res.json();

        if (result.success) {
          await supabase.from('survey_sms_queue').update({
            status: 'sent',
            sent_at: new Date().toISOString(),
          }).eq('id', item.id);

          // Log u notifications
          await supabase.from('notifications').insert({
            klinika_id: klinika,
            patient_id: item.patient_id,
            appointment_id: item.appointment_id,
            kanal: 'sms',
            status: 'sent',
            sadrzaj: text,
            tip: 'anketa',
            patient_ime: item.patient_ime,
            patient_telefon: item.patient_telefon,
            datum_slanja: new Date().toISOString(),
            channel_used: 'sms',
          });

          sent++;
        } else {
          await supabase.from('survey_sms_queue').update({
            status: 'failed',
            error: result.error || 'SMS slanje neuspjesno',
          }).eq('id', item.id);
          failed++;
        }
      } catch (e: any) {
        await supabase.from('survey_sms_queue').update({
          status: 'failed',
          error: e.message || 'Greska pri slanju',
        }).eq('id', item.id);
        failed++;
      }
    }

    return { success: true, sent, failed, total: queue.length };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    const { data: redovi } = await supabase
      .from('reminder_settings')
      .select('klinika_id, sms_api_key, sms_sender_name, sms_email, message_templates');
    const klinike: Record<string, unknown> = {};
    for (const settings of redovi || []) {
      klinike[settings.klinika_id || 'moa'] = await obradiKliniku(supabase, settings);
    }
    // deno-lint-ignore no-explicit-any
    const sent = Object.values(klinike).reduce((n: number, r: any) => n + (Number(r?.sent) || 0), 0);
    return new Response(JSON.stringify({ success: true, sent, klinike }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error: any) {
    return new Response(JSON.stringify({ success: false, error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
});
