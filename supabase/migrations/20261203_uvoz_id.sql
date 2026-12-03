-- Oznaka reda iz starog softvera (npr. Doran Clinic / alpinmd): ID zapisa u starom sistemu.
-- Služi da se uvoz na dan prelaska ponovi bez duplikata (upsert po klinika_id + uvoz_id).
do $$
declare t text;
begin
  foreach t in array array['establishments','rooms','doctors','service_categories','services','patients',
                           'appointments','examinations','procedure_log','planirani_tretmani'] loop
    execute format('alter table %I add column if not exists uvoz_id text', t);
    execute format('create unique index if not exists %I on %I (klinika_id, uvoz_id) where uvoz_id is not null',
                   t || '_klinika_uvoz_uq', t);
  end loop;
end $$;
