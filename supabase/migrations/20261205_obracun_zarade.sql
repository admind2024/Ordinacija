-- Backoffice — obračun zarade osoblja (vlasnik odobrio 5.12.2026).
--
-- Za svaku osobu iz Osoblja (tabela doctors) pravilo kako se računa zarada. Dijelovi se sabiraju:
--   fiksno       iznos mjesečno (plata)
--   procenat     % od prihoda završenih termina te osobe u mjesecu
--   po_terminu   iznos po završenom terminu
-- Pravilo važi od datuma vazi_od dok ga ne zamijeni novije; staro ostaje za ranije mjesece.
-- Obračun radi stranica Backoffice → Troškovi i zarada.

CREATE TABLE IF NOT EXISTS obracun_zarade (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  klinika_id TEXT NOT NULL DEFAULT 'moa' REFERENCES klinike(id),
  doctor_id UUID NOT NULL REFERENCES doctors(id) ON DELETE CASCADE,
  vazi_od DATE NOT NULL DEFAULT date_trunc('month', now())::date,
  fiksno NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (fiksno >= 0),
  procenat NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (procenat >= 0 AND procenat <= 100),
  po_terminu NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (po_terminu >= 0),
  napomena TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (doctor_id, vazi_od)
);
CREATE INDEX IF NOT EXISTS obracun_zarade_klinika_idx ON obracun_zarade (klinika_id);

ALTER TABLE obracun_zarade ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for anon" ON obracun_zarade;
CREATE POLICY "Allow all for anon" ON obracun_zarade FOR ALL USING (true) WITH CHECK (true);
DROP TRIGGER IF EXISTS trg_postavi_kliniku ON obracun_zarade;
CREATE TRIGGER trg_postavi_kliniku BEFORE INSERT ON obracun_zarade FOR EACH ROW EXECUTE FUNCTION postavi_kliniku();
DROP TRIGGER IF EXISTS trg_korisnicke_akcije ON obracun_zarade;
CREATE TRIGGER trg_korisnicke_akcije AFTER INSERT OR UPDATE OR DELETE ON obracun_zarade FOR EACH ROW EXECUTE FUNCTION zabiljezi_akciju();
