-- Email kanal (Resend): podsjetnici emailom, slanje nalaza/kartona, masovni email.
-- Slanje radi edge funkcija moa-email; Resend ključ je tajna RESEND_API_KEY.
-- Email podsjetnici imaju svoju vrstu ('podsjetnik_email') da ne bi blokirali SMS/Viber podsjetnik
-- (send-reminders preskače termin koji već ima zapis tipa 'podsjetnik').

ALTER TABLE reminder_settings ADD COLUMN IF NOT EXISTS email_podsjetnik BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE reminder_settings ADD COLUMN IF NOT EXISTS email_posiljalac TEXT;     -- npr. "MOA Klinika <termini@moa.me>" (domen potvrđen u Resendu)
ALTER TABLE reminder_settings ADD COLUMN IF NOT EXISTS email_odgovor TEXT;        -- reply-to, npr. info@moa.me
ALTER TABLE reminder_settings ADD COLUMN IF NOT EXISTS email_potpis TEXT;         -- potpis na dnu mejla

ALTER TABLE notifications DROP CONSTRAINT IF EXISTS notifications_tip_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_tip_check CHECK (tip = ANY (ARRAY[
  'podsjetnik', 'potvrda', 'post_procedura', 'kontrola', 'kampanja', 'otkazivanje', 'potvrdjivanje', 'test', 'anketa',
  'podsjetnik_email', 'nalaz', 'karton', 'email'
]));
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS naslov TEXT;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS resend_id TEXT;

-- pg_cron posao 'moa-email-podsjetnici' ('*/15 6-21 * * *') poziva funkciju moa-email
-- sa body {"akcija":"podsjetnici"} i zaglavljem Authorization: Bearer <anon ključ projekta>.
-- Napravljen je direktno u bazi (ključ se ne čuva u gitu):
--   select cron.schedule('moa-email-podsjetnici', '*/15 6-21 * * *', $$ select net.http_post(url := '…/functions/v1/moa-email', headers := …, body := '{"akcija":"podsjetnici"}'::jsonb) $$);
