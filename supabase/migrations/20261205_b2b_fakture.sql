-- Backoffice — izlazne B2B fakture za pravna lica (vlasnik odobrio 5.12.2026).
--
-- pravna_lica   kupci-firme klinike (zajednički za sve jedinice klinike, kao dobavljaci)
-- fakture       izlazne fakture; pripadaju jedinici (establishment_id) → TABELE_PO_JEDINICI
-- faktura_stavke stavke fakture
--
-- Fiskalizacija se ne radi u bazi nego u edge funkciji moa-faktura-fiskalizuj:
--   Crna Gora → Dinero CG API v1  POST /b2b-invoices  (bezgotovinski račun, kupac po PIB-u)
--   Srbija    → Dinero Srbija API POST /v1/invoices   (fiskalni račun sa PIB-om kupca)
-- Funkcija upisuje broj, IKOF/JIKR ili PFR broj, QR i status nazad u fakture.
--
-- Klinika se dodjeljuje kao i drugdje: header x-moa-klinika (postavi_kliniku()).

CREATE TABLE IF NOT EXISTS pravna_lica (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  klinika_id TEXT NOT NULL DEFAULT 'moa' REFERENCES klinike(id),
  naziv TEXT NOT NULL,
  pib TEXT,
  pdv_broj TEXT,
  adresa TEXT,
  grad TEXT,
  drzava TEXT NOT NULL DEFAULT 'ME' CHECK (drzava IN ('ME', 'RS')),
  email TEXT,
  telefon TEXT,
  ziro_racun TEXT,
  kontakt_osoba TEXT,
  rok_placanja_dana INT,
  patient_id UUID REFERENCES patients(id) ON DELETE SET NULL,   -- ako je firma i pacijent/kontakt klinike
  b2b_dozvoljen BOOLEAN NOT NULL DEFAULT true,                   -- smije li mu se izdati B2B faktura
  aktivan BOOLEAN NOT NULL DEFAULT true,
  napomena TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS pravna_lica_klinika_pib_uq ON pravna_lica (klinika_id, pib) WHERE pib IS NOT NULL AND pib <> '';
CREATE INDEX IF NOT EXISTS pravna_lica_klinika_idx ON pravna_lica (klinika_id);

CREATE TABLE IF NOT EXISTS fakture (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  klinika_id TEXT NOT NULL DEFAULT 'moa' REFERENCES klinike(id),
  establishment_id UUID REFERENCES establishments(id),
  broj TEXT,                                  -- dodjeljuje se pri izdavanju; nacrt nema broj
  redni_broj INT,
  godina INT,
  pravno_lice_id UUID REFERENCES pravna_lica(id) ON DELETE RESTRICT,
  kupac JSONB NOT NULL DEFAULT '{}'::jsonb,    -- podaci kupca u trenutku izdavanja
  prodavac JSONB NOT NULL DEFAULT '{}'::jsonb, -- podaci jedinice u trenutku izdavanja (+ žiro račun)
  datum_izdavanja DATE NOT NULL DEFAULT CURRENT_DATE,
  datum_prometa DATE,
  rok_placanja DATE,
  nacin_placanja TEXT NOT NULL DEFAULT 'virman' CHECK (nacin_placanja IN ('virman', 'kartica', 'gotovina')),
  valuta TEXT NOT NULL DEFAULT 'EUR',
  pdv_oslobodjenje TEXT,                      -- osnov za stavke sa 0 % (CG: VAT_CL26…, RS: član zakona)
  napomena TEXT,
  status TEXT NOT NULL DEFAULT 'nacrt' CHECK (status IN ('nacrt', 'ceka_fiskalizaciju', 'fiskalizovana', 'probna')),
  iznos_bez_popusta NUMERIC(14,2) NOT NULL DEFAULT 0,
  popust NUMERIC(14,2) NOT NULL DEFAULT 0,
  osnovica NUMERIC(14,2) NOT NULL DEFAULT 0,
  pdv NUMERIC(14,2) NOT NULL DEFAULT 0,
  ukupno NUMERIC(14,2) NOT NULL DEFAULT 0,
  -- fiskalizacija
  fiskal_servis TEXT CHECK (fiskal_servis IN ('dinero_cg', 'dinero_rs')),
  fiskal_dokument_id TEXT,                    -- id dokumenta u Dinero sistemu
  fiskal_broj TEXT,                           -- broj računa koji zna poreska (CIS broj / PFR broj)
  iic TEXT,                                   -- IKOF (CG)
  fic TEXT,                                   -- JIKR (CG)
  qr_url TEXT,                                -- link za provjeru na poreskoj
  fiskal_odgovor JSONB,                       -- skraćen odgovor servisa (žurnal RS, ukupni iznosi…)
  fiskal_greska TEXT,
  fiskalizovano_at TIMESTAMPTZ,
  kreirao_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS fakture_jedinica_broj_uq ON fakture (establishment_id, broj) WHERE broj IS NOT NULL;
CREATE INDEX IF NOT EXISTS fakture_klinika_datum_idx ON fakture (klinika_id, datum_izdavanja DESC);
CREATE INDEX IF NOT EXISTS fakture_pravno_lice_idx ON fakture (pravno_lice_id);

CREATE TABLE IF NOT EXISTS faktura_stavke (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  klinika_id TEXT NOT NULL DEFAULT 'moa' REFERENCES klinike(id),
  faktura_id UUID NOT NULL REFERENCES fakture(id) ON DELETE CASCADE,
  rb INT NOT NULL DEFAULT 1,
  service_id UUID REFERENCES services(id) ON DELETE SET NULL,   -- prazno = slobodna stavka
  naziv TEXT NOT NULL,
  jedinica TEXT NOT NULL DEFAULT 'kom',
  kolicina NUMERIC(12,3) NOT NULL CHECK (kolicina > 0),
  cijena NUMERIC(14,4) NOT NULL CHECK (cijena >= 0),           -- jedinična cijena BEZ PDV-a
  popust_pct NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (popust_pct >= 0 AND popust_pct <= 100),
  pdv_stopa NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (pdv_stopa >= 0),
  osnovica NUMERIC(14,2) NOT NULL DEFAULT 0,                    -- poslije popusta, bez PDV-a
  pdv NUMERIC(14,2) NOT NULL DEFAULT 0,
  ukupno NUMERIC(14,2) NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS faktura_stavke_faktura_idx ON faktura_stavke (faktura_id, rb);

-- Izdata faktura se ne mijenja: stavke i iznosi su zaključani čim faktura nije nacrt.
-- (Edge funkcija ažurira samo broj, status i fiskalna polja.)
CREATE OR REPLACE FUNCTION fakture_zakljucaj_stavke() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  st TEXT;
BEGIN
  SELECT status INTO st FROM fakture WHERE id = COALESCE(NEW.faktura_id, OLD.faktura_id);
  IF st IS NOT NULL AND st <> 'nacrt' THEN
    RAISE EXCEPTION 'Faktura je izdata i njene stavke se ne mogu mijenjati.';
  END IF;
  RETURN COALESCE(NEW, OLD);
END $$;
DROP TRIGGER IF EXISTS trg_faktura_stavke_zakljucane ON faktura_stavke;
CREATE TRIGGER trg_faktura_stavke_zakljucane BEFORE INSERT OR UPDATE OR DELETE ON faktura_stavke
  FOR EACH ROW EXECUTE FUNCTION fakture_zakljucaj_stavke();

CREATE OR REPLACE FUNCTION fakture_zakljucaj_izdatu() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'nacrt' THEN RAISE EXCEPTION 'Izdata faktura se ne može obrisati.'; END IF;
    RETURN OLD;
  END IF;
  IF OLD.status <> 'nacrt' AND (
       NEW.pravno_lice_id IS DISTINCT FROM OLD.pravno_lice_id OR NEW.kupac IS DISTINCT FROM OLD.kupac
    OR NEW.datum_izdavanja IS DISTINCT FROM OLD.datum_izdavanja OR NEW.ukupno IS DISTINCT FROM OLD.ukupno
    OR NEW.osnovica IS DISTINCT FROM OLD.osnovica OR NEW.pdv IS DISTINCT FROM OLD.pdv
    OR NEW.nacin_placanja IS DISTINCT FROM OLD.nacin_placanja OR NEW.establishment_id IS DISTINCT FROM OLD.establishment_id
  ) THEN
    RAISE EXCEPTION 'Faktura je izdata i ne može se mijenjati.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_fakture_zakljucane ON fakture;
CREATE TRIGGER trg_fakture_zakljucane BEFORE UPDATE OR DELETE ON fakture
  FOR EACH ROW EXECUTE FUNCTION fakture_zakljucaj_izdatu();

-- Sljedeći broj fakture jedinice za godinu: FAK-2026-0001. Dodjeljuje se jednom (ako faktura
-- već ima broj, vraća njega), pod bravom po jedinici i godini da dva izdavanja ne dobiju isti broj.
CREATE OR REPLACE FUNCTION dodijeli_broj_fakture(p_faktura UUID) RETURNS TEXT
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  f fakture%ROWTYPE;
  g INT;
  n INT;
BEGIN
  SELECT * INTO f FROM fakture WHERE id = p_faktura FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Faktura ne postoji.'; END IF;
  IF f.broj IS NOT NULL THEN RETURN f.broj; END IF;
  g := EXTRACT(YEAR FROM f.datum_izdavanja)::INT;
  PERFORM pg_advisory_xact_lock(hashtext('fakture:' || COALESCE(f.establishment_id::text, f.klinika_id) || ':' || g));
  SELECT COALESCE(MAX(redni_broj), 0) + 1 INTO n FROM fakture
    WHERE klinika_id = f.klinika_id AND establishment_id IS NOT DISTINCT FROM f.establishment_id AND godina = g;
  UPDATE fakture SET broj = 'FAK-' || g || '-' || lpad(n::text, 4, '0'), redni_broj = n, godina = g WHERE id = p_faktura;
  RETURN 'FAK-' || g || '-' || lpad(n::text, 4, '0');
END $$;

DO $$
DECLARE
  t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['pravna_lica', 'fakture', 'faktura_stavke'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Allow all for anon" ON %I', t);
    EXECUTE format('CREATE POLICY "Allow all for anon" ON %I FOR ALL USING (true) WITH CHECK (true)', t);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_postavi_kliniku ON %I', t);
    EXECUTE format('CREATE TRIGGER trg_postavi_kliniku BEFORE INSERT ON %I FOR EACH ROW EXECUTE FUNCTION postavi_kliniku()', t);
    EXECUTE format('DROP TRIGGER IF EXISTS trg_korisnicke_akcije ON %I', t);
    EXECUTE format('CREATE TRIGGER trg_korisnicke_akcije AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION zabiljezi_akciju()', t);
  END LOOP;
END $$;
