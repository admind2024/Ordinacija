-- Spajanje duplih kartona pacijenata.
--
-- spoji_pacijente(glavni, [duplikati]):
--   1. prazna polja glavnog kartona dopunjava podacima sa duplikata; napomene i oznake spaja
--   2. SVE sto pokazuje na duplikat (svaka tabela sa stranim kljucem na patients) prebacuje na glavni —
--      spisak tabela se cita iz baze (pg_constraint), pa obuhvata i tabele dodate kasnije
--   3. brise duplikate (brisanje upisuje log korisnickih akcija sa cijelim starim kartonom)
-- Sve je u jednoj transakciji: ili se spoji sve, ili nista.
--
-- pacijenti_nisu_duplikati: parovi za koje je korisnik rekao "nije ista osoba" — ne nude se ponovo.

CREATE TABLE IF NOT EXISTS pacijenti_nisu_duplikati (
  patient_a UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  patient_b UUID NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (patient_a, patient_b),
  CHECK (patient_a < patient_b)
);
ALTER TABLE pacijenti_nisu_duplikati ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Allow all for anon" ON pacijenti_nisu_duplikati;
CREATE POLICY "Allow all for anon" ON pacijenti_nisu_duplikati FOR ALL USING (true) WITH CHECK (true);

CREATE OR REPLACE FUNCTION spoji_pacijente(p_glavni UUID, p_duplikati UUID[])
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  g patients%ROWTYPE;
  d patients%ROWTYPE;
  fk RECORD;
  n INT;
  premjesteno JSONB := '{}'::jsonb;
BEGIN
  IF p_glavni = ANY (p_duplikati) THEN RAISE EXCEPTION 'Glavni karton ne može biti i duplikat'; END IF;
  SELECT * INTO g FROM patients WHERE id = p_glavni FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Glavni karton ne postoji'; END IF;

  -- 1. dopuna praznih polja i spajanje napomena / oznaka
  FOR d IN SELECT * FROM patients WHERE id = ANY (p_duplikati) ORDER BY created_at FOR UPDATE LOOP
    g.datum_rodjenja    := COALESCE(g.datum_rodjenja, d.datum_rodjenja);
    g.pol               := COALESCE(NULLIF(g.pol, ''), d.pol);
    g.ime_roditelja     := COALESCE(NULLIF(g.ime_roditelja, ''), d.ime_roditelja);
    g.jmbg              := COALESCE(NULLIF(g.jmbg, ''), d.jmbg);
    g.telefon           := COALESCE(NULLIF(g.telefon, ''), d.telefon);
    g.email             := COALESCE(NULLIF(g.email, ''), d.email);
    g.adresa            := COALESCE(NULLIF(g.adresa, ''), d.adresa);
    g.grad              := COALESCE(NULLIF(g.grad, ''), d.grad);
    g.izvor_preporuke   := COALESCE(NULLIF(g.izvor_preporuke, ''), d.izvor_preporuke);
    g.detalji_preporuke := COALESCE(NULLIF(g.detalji_preporuke, ''), d.detalji_preporuke);
    g.osiguranje        := COALESCE(NULLIF(g.osiguranje, ''), d.osiguranje);
    g.gdpr_saglasnost   := COALESCE(g.gdpr_saglasnost, false) OR COALESCE(d.gdpr_saglasnost, false);
    g.popust            := GREATEST(COALESCE(g.popust, 0), COALESCE(d.popust, 0));
    g.pocetno_stanje    := COALESCE(g.pocetno_stanje, 0) + COALESCE(d.pocetno_stanje, 0);
    g.saldo             := COALESCE(g.saldo, 0) + COALESCE(d.saldo, 0);
    g.tagovi            := ARRAY(SELECT DISTINCT unnest(COALESCE(g.tagovi, '{}') || COALESCE(d.tagovi, '{}')));
    IF NULLIF(trim(d.napomena), '') IS NOT NULL AND position(d.napomena IN COALESCE(g.napomena, '')) = 0 THEN
      g.napomena := concat_ws(E'\n', NULLIF(g.napomena, ''), d.napomena);
    END IF;
  END LOOP;

  UPDATE patients SET
    datum_rodjenja = g.datum_rodjenja, pol = g.pol, ime_roditelja = g.ime_roditelja, jmbg = g.jmbg,
    telefon = g.telefon, email = g.email, adresa = g.adresa, grad = g.grad, izvor_preporuke = g.izvor_preporuke,
    detalji_preporuke = g.detalji_preporuke, osiguranje = g.osiguranje, gdpr_saglasnost = g.gdpr_saglasnost,
    popust = g.popust, pocetno_stanje = g.pocetno_stanje, saldo = g.saldo, tagovi = g.tagovi, napomena = g.napomena
  WHERE id = p_glavni;

  -- 2. sve veze prebaci na glavni karton
  DELETE FROM contact_group_members m
  WHERE m.patient_id = ANY (p_duplikati)
    AND EXISTS (SELECT 1 FROM contact_group_members x WHERE x.group_id = m.group_id AND x.patient_id = p_glavni);

  FOR fk IN
    SELECT c.conrelid::regclass AS tabela, a.attname AS kolona
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.contype = 'f' AND c.confrelid = 'public.patients'::regclass
      AND c.conrelid <> 'public.pacijenti_nisu_duplikati'::regclass
  LOOP
    EXECUTE format('UPDATE %s SET %I = $1 WHERE %I = ANY ($2)', fk.tabela, fk.kolona, fk.kolona) USING p_glavni, p_duplikati;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n > 0 THEN premjesteno := premjesteno || jsonb_build_object(fk.tabela::text, n); END IF;
  END LOOP;

  -- istorija loga ostaje vezana i za glavni karton
  UPDATE korisnicke_akcije SET patient_id = p_glavni WHERE patient_id = ANY (p_duplikati);

  -- 3. brisanje duplikata (log upisuje cijeli stari karton)
  DELETE FROM patients WHERE id = ANY (p_duplikati);

  PERFORM zabiljezi_dogadjaj(
    format('Spojeno %s kartona u jedan', array_length(p_duplikati, 1) + 1), 'patients', p_glavni,
    jsonb_build_object('obrisani_duplikati', to_jsonb(p_duplikati), 'premjesteno', premjesteno));

  RETURN jsonb_build_object('glavni', p_glavni, 'spojeno', array_length(p_duplikati, 1), 'premjesteno', premjesteno);
END $$;

GRANT EXECUTE ON FUNCTION spoji_pacijente(UUID, UUID[]) TO anon, authenticated;
