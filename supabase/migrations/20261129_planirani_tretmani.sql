-- Plan tretmana: sta pacijent treba da uradi sljedece (serija tretmana, kontrola, dopuna).
-- Zajednicki za sve jedinice (kao i karton), uz oznaku jedinice gdje je planiran.
-- Status: planiran -> zakazan (kad se napravi termin) -> zavrsen; ili otkazan.

CREATE TABLE IF NOT EXISTS planirani_tretmani (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  service_id UUID REFERENCES services(id) ON DELETE SET NULL,
  naziv TEXT NOT NULL,
  doctor_id UUID REFERENCES doctors(id) ON DELETE SET NULL,
  planirano_za DATE,                    -- okvirno kada (npr. za 4 sedmice)
  broj_tretmana INT NOT NULL DEFAULT 1 CHECK (broj_tretmana >= 1),
  uradjeno INT NOT NULL DEFAULT 0 CHECK (uradjeno >= 0),
  razmak_dana INT,                      -- razmak izmedju tretmana u seriji
  napomena TEXT,
  status TEXT NOT NULL DEFAULT 'planiran' CHECK (status IN ('planiran', 'zakazan', 'zavrsen', 'otkazan')),
  appointment_id UUID REFERENCES appointments(id) ON DELETE SET NULL,
  establishment_id UUID REFERENCES establishments(id),
  planirao_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS planirani_tretmani_patient_idx ON planirani_tretmani (patient_id);
CREATE INDEX IF NOT EXISTS planirani_tretmani_rok_idx ON planirani_tretmani (status, planirano_za);

ALTER TABLE planirani_tretmani ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for anon" ON planirani_tretmani;
CREATE POLICY "Allow all for anon" ON planirani_tretmani FOR ALL USING (true) WITH CHECK (true);

DROP TRIGGER IF EXISTS trg_korisnicke_akcije ON planirani_tretmani;
CREATE TRIGGER trg_korisnicke_akcije AFTER INSERT OR UPDATE OR DELETE ON planirani_tretmani
  FOR EACH ROW EXECUTE FUNCTION zabiljezi_akciju();
