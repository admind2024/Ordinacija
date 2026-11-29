-- Backoffice: nabavka i troskovi (po uzoru na B2B modul ConcertPOS-a: ulazne fakture,
-- dobavljaci, placanja, avansi, kartica dobavljaca) + kategorije troskova (novo).
--
-- dobavljaci i kategorije_troskova su ZAJEDNICKI za sve poslovne jedinice.
-- ulazne_fakture, placanja_dobavljacima i avansi_dobavljaca pripadaju jedinici (establishment_id),
-- a aplikacija ih filtrira kroz TABELE_PO_JEDINICI u src/lib/supabase.ts.
-- Prilozi (sken/PDF fakture) su u privatnom bucket-u moa-dokumenti, folder ulazne-fakture/.
--
-- Placeno na fakturi (ulazne_fakture.placeno) se uvijek racuna iz placanja (trigger), nikad rucno.

CREATE TABLE IF NOT EXISTS dobavljaci (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  naziv TEXT NOT NULL,
  pib TEXT,
  pdv_broj TEXT,
  adresa TEXT,
  grad TEXT,
  drzava TEXT DEFAULT 'Crna Gora',
  telefon TEXT,
  email TEXT,
  ziro_racun TEXT,
  rok_placanja_dana INT,
  pocetno_stanje NUMERIC(12,2) NOT NULL DEFAULT 0,   -- dug prema dobavljacu prenesen iz ranijeg perioda
  pocetno_stanje_datum DATE,
  napomena TEXT,
  aktivan BOOLEAN NOT NULL DEFAULT true,
  podaci_registra JSONB,                              -- puni naziv, oblik, djelatnost iz poreskog registra
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS dobavljaci_pib_uq ON dobavljaci (pib) WHERE pib IS NOT NULL AND pib <> '';

CREATE TABLE IF NOT EXISTS kategorije_troskova (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  naziv TEXT NOT NULL UNIQUE,
  boja TEXT NOT NULL DEFAULT '#64748b',
  redosled INT NOT NULL DEFAULT 100,
  aktivan BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO kategorije_troskova (naziv, boja, redosled) VALUES
  ('Medicinski materijal i preparati', '#0d9488', 10),
  ('Kozmetika za prodaju', '#db2777', 20),
  ('Kirija i režije', '#7c3aed', 30),
  ('Plate i honorari', '#2563eb', 40),
  ('Lizing i servis aparata', '#ea580c', 50),
  ('Marketing i reklama', '#ca8a04', 60),
  ('Softver i pretplate', '#0891b2', 70),
  ('Knjigovodstvo i pravne usluge', '#4f46e5', 80),
  ('Kancelarija i potrošni materijal', '#65a30d', 90),
  ('Porezi i takse', '#b91c1c', 100),
  ('Ostalo', '#64748b', 999)
ON CONFLICT (naziv) DO NOTHING;

CREATE TABLE IF NOT EXISTS ulazne_fakture (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_id UUID REFERENCES establishments(id),
  dobavljac_id UUID REFERENCES dobavljaci(id) ON DELETE SET NULL,
  kategorija_id UUID REFERENCES kategorije_troskova(id) ON DELETE SET NULL,
  broj_fakture TEXT NOT NULL,
  datum_fakture DATE NOT NULL,
  rok_placanja DATE,
  obracunski_period TEXT NOT NULL CHECK (obracunski_period ~ '^\d{4}-\d{2}$'),
  iznos_bez_pdv NUMERIC(12,2) NOT NULL DEFAULT 0,
  pdv NUMERIC(12,2) NOT NULL DEFAULT 0,
  ukupno NUMERIC(12,2) NOT NULL CHECK (ukupno >= 0),
  pdv_stavke JSONB NOT NULL DEFAULT '[]'::jsonb,   -- [{stopa, osnovica, pdv}]
  stavke JSONB NOT NULL DEFAULT '[]'::jsonb,       -- [{naziv, kolicina, cijena, ukupno, stopa}]
  za_odbitak_pdv BOOLEAN NOT NULL DEFAULT true,
  nacin_placanja TEXT,                             -- Virman, Gotovina, Kartica, Ostalo
  placeno NUMERIC(12,2) NOT NULL DEFAULT 0,
  placeno_datum DATE,
  -- fiskalni podaci (QR racuna Poreske uprave CG)
  iic TEXT,
  fic TEXT,
  qr_url TEXT,
  -- ino faktura
  ino BOOLEAN NOT NULL DEFAULT false,
  valuta TEXT NOT NULL DEFAULT 'EUR',
  kurs NUMERIC(14,6),
  iznos_u_valuti NUMERIC(14,2),
  -- ostalo
  izvor TEXT NOT NULL DEFAULT 'rucno' CHECK (izvor IN ('rucno', 'qr', 'ai', 'ino')),
  prilog_putanja TEXT,
  napomena TEXT,
  sirovi_podaci JSONB,
  unio_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS ulazne_fakture_iic_uq ON ulazne_fakture (establishment_id, iic) WHERE iic IS NOT NULL;
CREATE INDEX IF NOT EXISTS ulazne_fakture_period_idx ON ulazne_fakture (establishment_id, obracunski_period);
CREATE INDEX IF NOT EXISTS ulazne_fakture_dobavljac_idx ON ulazne_fakture (dobavljac_id, datum_fakture);

CREATE TABLE IF NOT EXISTS placanja_dobavljacima (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_id UUID REFERENCES establishments(id),
  dobavljac_id UUID REFERENCES dobavljaci(id) ON DELETE CASCADE,
  ulazna_faktura_id UUID REFERENCES ulazne_fakture(id) ON DELETE CASCADE,
  avans_id UUID,
  iznos NUMERIC(12,2) NOT NULL CHECK (iznos > 0),
  datum DATE NOT NULL DEFAULT CURRENT_DATE,
  nacin TEXT NOT NULL DEFAULT 'Virman',            -- Virman, Gotovina, Kartica, Kompenzacija
  referenca TEXT,                                  -- izvod / poziv na broj
  napomena TEXT,
  paket_id UUID,                                   -- jedan nalog rasporedjen na vise faktura
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS placanja_dobavljacima_faktura_idx ON placanja_dobavljacima (ulazna_faktura_id);
CREATE INDEX IF NOT EXISTS placanja_dobavljacima_dobavljac_idx ON placanja_dobavljacima (dobavljac_id, datum);

-- Avans: placeno dobavljacu vise nego sto pokrivaju upisane fakture ("faktura nedostaje").
CREATE TABLE IF NOT EXISTS avansi_dobavljaca (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  establishment_id UUID REFERENCES establishments(id),
  dobavljac_id UUID NOT NULL REFERENCES dobavljaci(id) ON DELETE CASCADE,
  iznos NUMERIC(12,2) NOT NULL CHECK (iznos > 0),
  preostalo NUMERIC(12,2) NOT NULL CHECK (preostalo >= 0),
  datum DATE NOT NULL,
  nacin TEXT,
  referenca TEXT,
  napomena TEXT,
  paket_id UUID,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS avansi_dobavljaca_otvoreni_idx ON avansi_dobavljaca (dobavljac_id, datum) WHERE preostalo > 0;

DO $$
DECLARE
  moa UUID;
  t TEXT;
BEGIN
  SELECT id INTO moa FROM establishments ORDER BY created_at LIMIT 1;
  FOREACH t IN ARRAY ARRAY['ulazne_fakture', 'placanja_dobavljacima', 'avansi_dobavljaca'] LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN establishment_id SET DEFAULT %L', t, moa);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['dobavljaci', 'kategorije_troskova', 'ulazne_fakture', 'placanja_dobavljacima', 'avansi_dobavljaca'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "Allow all for anon" ON %I', t);
    EXECUTE format('CREATE POLICY "Allow all for anon" ON %I FOR ALL USING (true) WITH CHECK (true)', t);
    -- log korisnickih akcija
    EXECUTE format('DROP TRIGGER IF EXISTS trg_korisnicke_akcije ON %I', t);
    EXECUTE format('CREATE TRIGGER trg_korisnicke_akcije AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION zabiljezi_akciju()', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------------
-- Placeno na fakturi = zbir placanja (uvijek tacno, i pri brisanju placanja)
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION osvjezi_placeno_ulazne(p_faktura UUID) RETURNS VOID
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE ulazne_fakture f SET
    placeno = COALESCE(s.ukupno, 0),
    placeno_datum = s.zadnji
  FROM (SELECT SUM(iznos) AS ukupno, MAX(datum) AS zadnji FROM placanja_dobavljacima WHERE ulazna_faktura_id = p_faktura) s
  WHERE f.id = p_faktura;
END $$;

CREATE OR REPLACE FUNCTION trg_placanja_osvjezi() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.ulazna_faktura_id IS NOT NULL THEN
    PERFORM osvjezi_placeno_ulazne(OLD.ulazna_faktura_id);
  END IF;
  IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.ulazna_faktura_id IS NOT NULL THEN
    PERFORM osvjezi_placeno_ulazne(NEW.ulazna_faktura_id);
  END IF;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_placanja_osvjezi ON placanja_dobavljacima;
CREATE TRIGGER trg_placanja_osvjezi AFTER INSERT OR UPDATE OR DELETE ON placanja_dobavljacima
  FOR EACH ROW EXECUTE FUNCTION trg_placanja_osvjezi();

-- ---------------------------------------------------------------------------------
-- Placanje jedne fakture (ne smije preci otvoreni iznos)
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION plati_ulaznu_fakturu(
  p_faktura UUID, p_iznos NUMERIC, p_datum DATE, p_nacin TEXT, p_referenca TEXT DEFAULT NULL, p_napomena TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql AS $$
DECLARE
  f ulazne_fakture%ROWTYPE;
  novi UUID;
BEGIN
  SELECT * INTO f FROM ulazne_fakture WHERE id = p_faktura FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Faktura ne postoji'; END IF;
  IF p_iznos <= 0 THEN RAISE EXCEPTION 'Iznos mora biti veći od nule'; END IF;
  IF p_iznos > f.ukupno - f.placeno + 0.005 THEN
    RAISE EXCEPTION 'Iznos (%) je veći od otvorenog duga na fakturi (%)', p_iznos, f.ukupno - f.placeno;
  END IF;
  INSERT INTO placanja_dobavljacima (establishment_id, dobavljac_id, ulazna_faktura_id, iznos, datum, nacin, referenca, napomena, paket_id)
  VALUES (f.establishment_id, f.dobavljac_id, f.id, p_iznos, COALESCE(p_datum, CURRENT_DATE), COALESCE(p_nacin, 'Virman'), p_referenca, p_napomena, gen_random_uuid())
  RETURNING id INTO novi;
  RETURN novi;
END $$;

-- ---------------------------------------------------------------------------------
-- Pausalno placanje dobavljacu: rasporedi na najstarije otvorene fakture (FIFO),
-- visak postaje avans koji se sam potrosi kad stigne nova faktura.
-- ---------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION plati_dobavljacu(
  p_dobavljac UUID, p_establishment UUID, p_iznos NUMERIC, p_datum DATE, p_nacin TEXT,
  p_referenca TEXT DEFAULT NULL, p_napomena TEXT DEFAULT NULL
) RETURNS JSONB LANGUAGE plpgsql AS $$
DECLARE
  paket UUID := gen_random_uuid();
  ostatak NUMERIC := p_iznos;
  f RECORD;
  dio NUMERIC;
  rasporedjeno JSONB := '[]'::jsonb;
  avans UUID;
  dug_prije NUMERIC;
BEGIN
  IF p_iznos <= 0 THEN RAISE EXCEPTION 'Iznos mora biti veći od nule'; END IF;
  SELECT COALESCE(SUM(ukupno - placeno), 0) INTO dug_prije FROM ulazne_fakture
    WHERE dobavljac_id = p_dobavljac AND establishment_id = p_establishment AND ukupno - placeno > 0.004;

  FOR f IN
    SELECT id, broj_fakture, ukupno - placeno AS otvoreno FROM ulazne_fakture
    WHERE dobavljac_id = p_dobavljac AND establishment_id = p_establishment AND ukupno - placeno > 0.004
    ORDER BY datum_fakture, created_at
    FOR UPDATE
  LOOP
    EXIT WHEN ostatak <= 0.004;
    dio := LEAST(ostatak, f.otvoreno);
    INSERT INTO placanja_dobavljacima (establishment_id, dobavljac_id, ulazna_faktura_id, iznos, datum, nacin, referenca, napomena, paket_id)
    VALUES (p_establishment, p_dobavljac, f.id, dio, COALESCE(p_datum, CURRENT_DATE), COALESCE(p_nacin, 'Virman'), p_referenca, p_napomena, paket);
    rasporedjeno := rasporedjeno || jsonb_build_object('faktura_id', f.id, 'broj', f.broj_fakture, 'iznos', dio);
    ostatak := ostatak - dio;
  END LOOP;

  IF ostatak > 0.004 THEN
    INSERT INTO avansi_dobavljaca (establishment_id, dobavljac_id, iznos, preostalo, datum, nacin, referenca, napomena, paket_id)
    VALUES (p_establishment, p_dobavljac, ostatak, ostatak, COALESCE(p_datum, CURRENT_DATE), p_nacin, p_referenca, p_napomena, paket)
    RETURNING id INTO avans;
  END IF;

  RETURN jsonb_build_object(
    'paket_id', paket, 'placeno_na_fakture', p_iznos - GREATEST(ostatak, 0), 'avans', GREATEST(ostatak, 0),
    'avans_id', avans, 'dug_prije', dug_prije, 'dug_poslije', GREATEST(dug_prije - (p_iznos - GREATEST(ostatak, 0)), 0),
    'rasporedjeno', rasporedjeno);
END $$;

-- Nova faktura sama trosi otvorene avanse tog dobavljaca (najstariji prvi).
CREATE OR REPLACE FUNCTION trg_ulazna_potrosi_avans() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
  a RECORD;
  otvoreno NUMERIC := NEW.ukupno;
  dio NUMERIC;
BEGIN
  IF NEW.dobavljac_id IS NULL THEN RETURN NULL; END IF;
  FOR a IN
    SELECT * FROM avansi_dobavljaca
    WHERE dobavljac_id = NEW.dobavljac_id AND establishment_id = NEW.establishment_id AND preostalo > 0.004
    ORDER BY datum, created_at FOR UPDATE
  LOOP
    EXIT WHEN otvoreno <= 0.004;
    dio := LEAST(a.preostalo, otvoreno);
    INSERT INTO placanja_dobavljacima (establishment_id, dobavljac_id, ulazna_faktura_id, avans_id, iznos, datum, nacin, referenca, napomena, paket_id)
    VALUES (NEW.establishment_id, NEW.dobavljac_id, NEW.id, a.id, dio, a.datum, a.nacin, a.referenca, 'Iz avansa', a.paket_id);
    UPDATE avansi_dobavljaca SET preostalo = preostalo - dio WHERE id = a.id;
    otvoreno := otvoreno - dio;
  END LOOP;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS trg_ulazna_potrosi_avans ON ulazne_fakture;
CREATE TRIGGER trg_ulazna_potrosi_avans AFTER INSERT ON ulazne_fakture
  FOR EACH ROW EXECUTE FUNCTION trg_ulazna_potrosi_avans();

-- Brisanje placanja: ako je bilo iz avansa, iznos se vraca u avans.
CREATE OR REPLACE FUNCTION obrisi_placanje_dobavljacu(p_placanje UUID) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  p placanja_dobavljacima%ROWTYPE;
BEGIN
  SELECT * INTO p FROM placanja_dobavljacima WHERE id = p_placanje FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  IF p.avans_id IS NOT NULL THEN
    UPDATE avansi_dobavljaca SET preostalo = preostalo + p.iznos WHERE id = p.avans_id;
  END IF;
  DELETE FROM placanja_dobavljacima WHERE id = p_placanje;
END $$;

-- Brisanje fakture: placanja koja su dosla iz avansa vracaju iznos u avans
-- (ostala placanja se brisu zajedno sa fakturom).
CREATE OR REPLACE FUNCTION trg_ulazna_vrati_avans() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
  UPDATE avansi_dobavljaca a SET preostalo = a.preostalo + p.iznos
  FROM placanja_dobavljacima p
  WHERE p.ulazna_faktura_id = OLD.id AND p.avans_id = a.id;
  RETURN OLD;
END $$;

DROP TRIGGER IF EXISTS trg_ulazna_vrati_avans ON ulazne_fakture;
CREATE TRIGGER trg_ulazna_vrati_avans BEFORE DELETE ON ulazne_fakture
  FOR EACH ROW EXECUTE FUNCTION trg_ulazna_vrati_avans();

GRANT EXECUTE ON FUNCTION plati_ulaznu_fakturu(UUID, NUMERIC, DATE, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION plati_dobavljacu(UUID, UUID, NUMERIC, DATE, TEXT, TEXT, TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION obrisi_placanje_dobavljacu(UUID) TO anon, authenticated;
