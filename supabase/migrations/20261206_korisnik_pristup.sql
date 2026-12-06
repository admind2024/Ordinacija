-- Lične šifre i kartice radnika (Backoffice → Korisnici) i prijava emailom ili karticom.
--
-- Šifra se čuva samo kao bcrypt hash (pgcrypto), kartica kao normalizovan UID. Tabela nema
-- nijednu RLS politiku: aplikacija (anon ključ) je ne može čitati ni mijenjati direktno, nego
-- samo kroz funkcije ispod (SECURITY DEFINER).
--
-- Zajednička šifra (2026, moa2026, 1519) važi SAMO za korisnika kome admin još nije dodijelio
-- ličnu šifru — tako niko ne ostaje zaključan dok se šifre dijele (vlasnik, 6.12.2026).
--
-- Čitač kartica je običan USB čitač koji radi kao tastatura: "otkuca" UID i Enter.
-- UID se poredi samo strogom jednakošću normalizovanog oblika (bez razmaka/dvotačaka,
-- velika slova) — isto pravilo kao ConcertPOS/Dinero (normalizeCardUid).

create table if not exists korisnik_pristup (
  user_id uuid primary key references users(id) on delete cascade,
  sifra_hash text,
  kartica_uid text unique,
  updated_at timestamptz not null default now()
);
alter table korisnik_pristup enable row level security;
revoke all on korisnik_pristup from anon, authenticated;

create or replace function normalizuj_karticu(t text) returns text
language sql immutable as $$
  select nullif(upper(regexp_replace(coalesce(t, ''), '[^a-zA-Z0-9]', '', 'g')), '')
$$;

-- Prijava emailom i šifrom.
create or replace function prijava_lozinkom(p_email text, p_sifra text, p_klinika text)
returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  u users;
  h text;
begin
  select * into u from users
   where lower(email) = lower(trim(p_email)) and klinika_id = p_klinika
   limit 1;
  if not found then return json_build_object('ok', false, 'greska', 'Korisnik sa tim emailom ne postoji.'); end if;
  if not u.aktivan then return json_build_object('ok', false, 'greska', 'Nalog je deaktiviran. Obratite se administratoru.'); end if;

  select sifra_hash into h from korisnik_pristup where user_id = u.id;
  if h is not null then
    if crypt(coalesce(p_sifra, ''), h) = h then return json_build_object('ok', true, 'korisnik', to_json(u)); end if;
  elsif p_sifra in ('2026', 'moa2026', '1519') then
    return json_build_object('ok', true, 'korisnik', to_json(u));
  end if;
  return json_build_object('ok', false, 'greska', 'Pogrešna šifra.');
end $$;

-- Prijava karticom (UID koji je otkucao čitač).
create or replace function prijava_karticom(p_kartica text, p_klinika text)
returns json language plpgsql security definer set search_path = public as $$
declare
  k text := normalizuj_karticu(p_kartica);
  u users;
begin
  if k is null or length(k) < 4 then return json_build_object('ok', false, 'greska', 'Kartica nije pročitana. Prislonite je ponovo.'); end if;
  select us.* into u from korisnik_pristup kp join users us on us.id = kp.user_id
   where kp.kartica_uid = k and us.klinika_id = p_klinika
   limit 1;
  if not found then return json_build_object('ok', false, 'greska', 'Ova kartica nije dodijeljena nijednom radniku.'); end if;
  if not u.aktivan then return json_build_object('ok', false, 'greska', 'Nalog je deaktiviran. Obratite se administratoru.'); end if;
  return json_build_object('ok', true, 'korisnik', to_json(u));
end $$;

-- Admin: postavi/ukloni šifru i karticu radnika. Ništa se ne mijenja ako je parametar null
-- (osim kad je traženo uklanjanje).
create or replace function postavi_pristup(
  p_user uuid,
  p_sifra text default null,
  p_kartica text default null,
  p_ukloni_sifru boolean default false,
  p_ukloni_karticu boolean default false
) returns json language plpgsql security definer set search_path = public, extensions as $$
declare
  k text := normalizuj_karticu(p_kartica);
  vlasnik text;
begin
  if not exists (select 1 from users where id = p_user) then
    return json_build_object('ok', false, 'greska', 'Korisnik ne postoji.');
  end if;
  if p_sifra is not null and length(p_sifra) < 4 then
    return json_build_object('ok', false, 'greska', 'Šifra mora imati najmanje 4 znaka.');
  end if;
  if p_kartica is not null then
    if k is null or length(k) < 4 then return json_build_object('ok', false, 'greska', 'Kartica nije pročitana. Prislonite je ponovo.'); end if;
    select us.ime || ' ' || us.prezime into vlasnik from korisnik_pristup kp join users us on us.id = kp.user_id
     where kp.kartica_uid = k and kp.user_id <> p_user;
    if vlasnik is not null then
      return json_build_object('ok', false, 'greska', 'Ova kartica je već dodijeljena: ' || vlasnik || '.');
    end if;
  end if;

  insert into korisnik_pristup (user_id) values (p_user) on conflict (user_id) do nothing;
  update korisnik_pristup set
    sifra_hash = case when p_ukloni_sifru then null
                      when p_sifra is not null then crypt(p_sifra, gen_salt('bf'))
                      else sifra_hash end,
    kartica_uid = case when p_ukloni_karticu then null
                       when p_kartica is not null then k
                       else kartica_uid end,
    updated_at = now()
  where user_id = p_user;
  return json_build_object('ok', true);
end $$;

-- Admin: ko ima ličnu šifru i karticu (bez hash-a; od kartice samo zadnja 4 znaka).
create or replace function pregled_pristupa(p_klinika text)
returns table (user_id uuid, ima_sifru boolean, kartica_kraj text)
language sql security definer set search_path = public as $$
  select kp.user_id, kp.sifra_hash is not null, right(kp.kartica_uid, 4)
    from korisnik_pristup kp join users us on us.id = kp.user_id
   where us.klinika_id = p_klinika
$$;

grant execute on function prijava_lozinkom(text, text, text) to anon, authenticated;
grant execute on function prijava_karticom(text, text) to anon, authenticated;
grant execute on function postavi_pristup(uuid, text, text, boolean, boolean) to anon, authenticated;
grant execute on function pregled_pristupa(text) to anon, authenticated;
