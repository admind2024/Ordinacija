-- Zone tretmana upisane uz pregled (karton).
-- Niz oznaka zona, npr. ["botoks.celo", "fileri.usne"]; nazivi se citaju iz src/lib/zoneTretmana.ts.
-- Bez ove kolone aplikacija i dalje cuva pregled, samo bez zona (i javi to korisniku).
ALTER TABLE examinations ADD COLUMN IF NOT EXISTS zone_tretmana JSONB;
