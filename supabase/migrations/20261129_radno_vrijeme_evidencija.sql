-- Praćenje radnog vremena (kao "Praćenje vremena" u starom programu): radnik klikne
-- Počni rad / Završi rad; admin vidi sate po radniku, ispravlja i dodaje ručne unose.
-- Jedan otvoren unos po korisniku (kraj IS NULL).

CREATE TABLE IF NOT EXISTS radno_vrijeme_evidencija (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  pocetak TIMESTAMPTZ NOT NULL DEFAULT now(),
  kraj TIMESTAMPTZ,
  napomena TEXT,
  rucno BOOLEAN NOT NULL DEFAULT false,   -- unio/ispravio admin
  establishment_id UUID REFERENCES establishments(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (kraj IS NULL OR kraj > pocetak)
);
CREATE UNIQUE INDEX IF NOT EXISTS radno_vrijeme_jedan_otvoren ON radno_vrijeme_evidencija (user_id) WHERE kraj IS NULL;
CREATE INDEX IF NOT EXISTS radno_vrijeme_pocetak_idx ON radno_vrijeme_evidencija (pocetak);

ALTER TABLE radno_vrijeme_evidencija ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for anon" ON radno_vrijeme_evidencija;
CREATE POLICY "Allow all for anon" ON radno_vrijeme_evidencija FOR ALL USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_korisnicke_akcije ON radno_vrijeme_evidencija;
CREATE TRIGGER trg_korisnicke_akcije AFTER INSERT OR UPDATE OR DELETE ON radno_vrijeme_evidencija
  FOR EACH ROW EXECUTE FUNCTION zabiljezi_akciju();
