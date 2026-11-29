-- Log korisnickih akcija (ko je sta kreirao, izmijenio ili obrisao).
--
-- Bilježi ga BAZA (trigger), ne aplikacija, pa se ne moze zaobici ni zaboraviti.
-- Ko je radio: aplikacija uz svaki zahtjev salje zaglavlja x-moa-korisnik (id) i
-- x-moa-ime (ime kao hex UTF-8, jer zaglavlje ne smije imati slova kao sto je "c sa kvacicom");
-- trigger ih cita iz request.headers.
-- Iz aplikacije se log moze samo citati: nema politike za unos, izmjenu ni brisanje,
-- a trigger i RPC rade kao SECURITY DEFINER.
-- Izmjena (UPDATE) cuva samo polja koja su se stvarno promijenila; za brisanje cuva cijeli red,
-- pa se svaki obrisani tretman, termin ili uplata moze vidjeti sa cijenom.

CREATE TABLE IF NOT EXISTS korisnicke_akcije (
  id BIGSERIAL PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  korisnik_id TEXT,
  korisnik_ime TEXT,
  akcija TEXT NOT NULL CHECK (akcija IN ('kreirano', 'izmijenjeno', 'obrisano', 'dogadjaj')),
  tabela TEXT NOT NULL,
  zapis_id TEXT,
  patient_id UUID,
  establishment_id UUID,
  promijenjena_polja TEXT[],
  stara_vrijednost JSONB,
  nova_vrijednost JSONB,
  opis TEXT
);

CREATE INDEX IF NOT EXISTS korisnicke_akcije_created_idx ON korisnicke_akcije (created_at DESC);
CREATE INDEX IF NOT EXISTS korisnicke_akcije_tabela_idx ON korisnicke_akcije (tabela, created_at DESC);
CREATE INDEX IF NOT EXISTS korisnicke_akcije_patient_idx ON korisnicke_akcije (patient_id);
CREATE INDEX IF NOT EXISTS korisnicke_akcije_korisnik_idx ON korisnicke_akcije (korisnik_id);

ALTER TABLE korisnicke_akcije ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS korisnicke_akcije_citanje ON korisnicke_akcije;
CREATE POLICY korisnicke_akcije_citanje ON korisnicke_akcije FOR SELECT TO anon, authenticated USING (true);

CREATE OR REPLACE FUNCTION moa_zaglavlje(naziv TEXT) RETURNS TEXT
LANGUAGE plpgsql STABLE AS $$
DECLARE
  h TEXT;
BEGIN
  h := current_setting('request.headers', true);
  IF h IS NULL OR h = '' THEN
    RETURN NULL;
  END IF;
  RETURN NULLIF(h::json ->> naziv, '');
EXCEPTION WHEN others THEN
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION zabiljezi_akciju() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  stari JSONB;
  novi JSONB;
  polja TEXT[];
  k TEXT;
  red JSONB;
  ime TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    novi := to_jsonb(NEW);
    red := novi;
  ELSIF TG_OP = 'DELETE' THEN
    stari := to_jsonb(OLD);
    red := stari;
  ELSE
    -- samo polja koja su se stvarno promijenila (bez tehnickog updated_at)
    stari := '{}'::jsonb;
    novi := '{}'::jsonb;
    polja := ARRAY[]::TEXT[];
    FOR k IN SELECT jsonb_object_keys(to_jsonb(NEW)) LOOP
      IF k <> 'updated_at' AND (to_jsonb(OLD) -> k) IS DISTINCT FROM (to_jsonb(NEW) -> k) THEN
        polja := polja || k;
        stari := stari || jsonb_build_object(k, to_jsonb(OLD) -> k);
        novi := novi || jsonb_build_object(k, to_jsonb(NEW) -> k);
      END IF;
    END LOOP;
    IF array_length(polja, 1) IS NULL THEN
      RETURN NEW;
    END IF;
    red := to_jsonb(NEW);
  END IF;

  ime := moa_zaglavlje('x-moa-ime');
  BEGIN
    ime := convert_from(decode(ime, 'hex'), 'UTF8');
  EXCEPTION WHEN others THEN
    NULL; -- ime nije hex-kodirano, ostaje kako je stiglo
  END;

  INSERT INTO korisnicke_akcije (
    korisnik_id, korisnik_ime, akcija, tabela, zapis_id, patient_id, establishment_id,
    promijenjena_polja, stara_vrijednost, nova_vrijednost
  ) VALUES (
    moa_zaglavlje('x-moa-korisnik'),
    ime,
    CASE TG_OP WHEN 'INSERT' THEN 'kreirano' WHEN 'UPDATE' THEN 'izmijenjeno' ELSE 'obrisano' END,
    TG_TABLE_NAME,
    red ->> 'id',
    CASE WHEN TG_TABLE_NAME = 'patients' THEN NULLIF(red ->> 'id', '')::uuid
         ELSE NULLIF(red ->> 'patient_id', '')::uuid END,
    NULLIF(red ->> 'establishment_id', '')::uuid,
    polja, stari, novi
  );

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
EXCEPTION WHEN others THEN
  -- log nikad ne smije srusiti pravi unos
  RAISE WARNING 'zabiljezi_akciju: %', SQLERRM;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END $$;

-- Dogadjaji koje bilježi aplikacija (prijava, izvoz podataka, spajanje kartona...)
CREATE OR REPLACE FUNCTION zabiljezi_dogadjaj(p_opis TEXT, p_tabela TEXT DEFAULT 'aplikacija', p_patient_id UUID DEFAULT NULL, p_detalji JSONB DEFAULT NULL)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  ime TEXT := moa_zaglavlje('x-moa-ime');
BEGIN
  BEGIN
    ime := convert_from(decode(ime, 'hex'), 'UTF8');
  EXCEPTION WHEN others THEN
    NULL;
  END;
  INSERT INTO korisnicke_akcije (korisnik_id, korisnik_ime, akcija, tabela, patient_id, opis, nova_vrijednost)
  VALUES (moa_zaglavlje('x-moa-korisnik'), ime, 'dogadjaj', p_tabela, p_patient_id, left(p_opis, 500), p_detalji);
END $$;

GRANT EXECUTE ON FUNCTION zabiljezi_dogadjaj(TEXT, TEXT, UUID, JSONB) TO anon, authenticated;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'appointments', 'appointment_services', 'examinations', 'payments', 'dugovanja', 'uplate_duga',
    'patients', 'vauceri', 'material_usage', 'materials', 'material_kretanja', 'popisi',
    'services', 'service_categories', 'users', 'doctors', 'rooms', 'establishments',
    'pacijent_dokumenti', 'pacijent_alergije', 'pacijent_rizici', 'pacijent_dijagnoze',
    'zakljucenja_smjene', 'zakljucenja_dana', 'lista_cekanja', 'smjene', 'odsustva', 'kalendar_dogadjaji'
  ] LOOP
    IF to_regclass('public.' || t) IS NOT NULL THEN
      EXECUTE format('DROP TRIGGER IF EXISTS trg_korisnicke_akcije ON %I', t);
      EXECUTE format('CREATE TRIGGER trg_korisnicke_akcije AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION zabiljezi_akciju()', t);
    END IF;
  END LOOP;
END $$;
