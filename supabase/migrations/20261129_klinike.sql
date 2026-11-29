-- Nivo "klinika" iznad poslovnih jedinica: MOA (Crna Gora, EUR) i Doran Clinic (Srbija, RSD).
-- Ista baza i isti kod; svaka aplikacija (brend) vidi samo redove svoje klinike.
-- Odvajanje je u aplikaciji (supabase omotač dodaje klinika_id filter i header x-moa-klinika),
-- ne u bazi — vlasnik je to svjesno izabrao (29.11.2026).

create table if not exists klinike (
  id text primary key,
  naziv text not null,
  kratki_naziv text not null,
  valuta text not null,
  drzava text not null,
  created_at timestamptz not null default now()
);
alter table klinike enable row level security;
drop policy if exists "Allow all for anon" on klinike;
create policy "Allow all for anon" on klinike for select using (true);

insert into klinike (id, naziv, kratki_naziv, valuta, drzava) values
  ('moa',   'PZU Poliklinika „Ministry of Aesthetics"', 'MOA',   'EUR', 'ME'),
  ('doran', 'Doran Clinic',                              'Doran', 'RSD', 'RS')
on conflict (id) do nothing;

-- Klinika novog reda: 1) header x-moa-klinika iz aplikacije (važi i za RPC i okidače u istom zahtjevu),
-- 2) inače klinika poslovne jedinice (establishment_id), 3) inače ono što je upisano / podrazumijevano.
create or replace function postavi_kliniku() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  h json;
  k text;
  red jsonb := to_jsonb(new);
begin
  begin
    h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then h := null;
  end;
  k := h ->> 'x-moa-klinika';
  if k is not null and exists (select 1 from klinike where id = k) then
    new.klinika_id := k;
    return new;
  end if;
  if red ? 'establishment_id' and (red ->> 'establishment_id') is not null then
    select e.klinika_id into k from establishments e where e.id::text = red ->> 'establishment_id';
    if k is not null then new.klinika_id := k; end if;
  end if;
  return new;
end $$;

do $$
declare
  t text;
  tabele text[] := array[
    'establishments','users','patients',
    'reminder_settings','payments','dugovanja','appointments','examinations','doctor_schedules',
    'appointment_services','surveys','material_usage','campaigns','ulazne_fakture','radno_vrijeme_evidencija',
    'notifications','contacts','vauceri','planirani_tretmani','contact_groups','vaucer_promjene','oglasna_tabla',
    'materials','kalendar_dogadjaji','doctors','zakljucenja_smjene','uplate_duga','smjene','services',
    'service_categories','rooms','pregled_sabloni','pacijent_dokumenti','lista_cekanja','survey_sms_queue',
    'survey_responses','service_materials','popis_stavke','pacijent_rizici','pacijent_dijagnoze','odsustva',
    'kategorije_troskova','dobavljaci','zakljucenja_dana','popisi','pacijenti_nisu_duplikati','pacijent_alergije',
    'material_kretanja','contact_group_members','campaign_recipients','procedure_log','placanja_dobavljacima',
    'korisnicke_akcije','avansi_dobavljaca'
  ];
begin
  foreach t in array tabele loop
    execute format('alter table %I add column if not exists klinika_id text not null default %L references klinike(id)', t, 'moa');
    execute format('create index if not exists %I on %I (klinika_id)', t || '_klinika_idx', t);
    execute format('drop trigger if exists trg_postavi_kliniku on %I', t);
    execute format('create trigger trg_postavi_kliniku before insert on %I for each row execute function postavi_kliniku()', t);
  end loop;
end $$;

-- Ključevi koji moraju biti jedinstveni po klinici, ne globalno
alter table vauceri drop constraint if exists vauceri_broj_key;
create unique index if not exists vauceri_klinika_broj_uq on vauceri (klinika_id, broj);

alter table kategorije_troskova drop constraint if exists kategorije_troskova_naziv_key;
create unique index if not exists kategorije_troskova_klinika_naziv_uq on kategorije_troskova (klinika_id, naziv);

drop index if exists dobavljaci_pib_uq;
create unique index if not exists dobavljaci_klinika_pib_uq on dobavljaci (klinika_id, pib) where pib is not null and pib <> '';

-- Doran kategorije troškova i reminder_settings se dodaju posebnom migracijom tek kad
-- klijent i edge funkcije filtriraju po klinici (stari MOA kod čita reminder_settings sa limit 1).
