// MKB-10 šifarnik (izvor: Institut "Batut", MKB-10 2010, Knjiga 1 — tabelarna lista).
// 2.034 trocifrene kategorije i 9.027 podšifara; naziv na srpskom i latinski naziv.
// Fajl (~1 MB) se učitava tek kad zatreba, pa ne usporava pokretanje aplikacije.

export interface MkbStavka { sifra: string; naziv: string; lat: string }

let kes: Promise<MkbStavka[]> | null = null;

export function ucitajMkb(): Promise<MkbStavka[]> {
  if (!kes) {
    kes = import('../data/mkb10.json')
      .then((m) => (m.default as [string, string, string][]).map(([sifra, naziv, lat]) => ({ sifra, naziv, lat })))
      .catch((e) => { kes = null; throw e; });
  }
  return kes;
}

/** Bez dijakritika i velikih slova: "Ožiljak" i "oziljak" se nalaze isto. */
export const normalizuj = (s: string) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj');

const SIFRA = /^[a-z]\d{0,2}(\.\d?)?$/i;

/** Pretraga po šifri (početak) ili po riječima naziva (srpski ili latinski). */
export function pretraziMkb(lista: MkbStavka[], upit: string, limit = 8): MkbStavka[] {
  const q = upit.trim();
  if (!q) return [];
  if (SIFRA.test(q)) {
    const p = q.toUpperCase();
    return lista.filter((m) => m.sifra.startsWith(p)).slice(0, limit);
  }
  const rijeci = normalizuj(q).split(/\s+/).filter(Boolean);
  const pogodci: { m: MkbStavka; rang: number }[] = [];
  for (const m of lista) {
    const sr = normalizuj(m.naziv);
    const tekst = `${sr} ${normalizuj(m.lat)}`;
    if (!rijeci.every((r) => tekst.includes(r))) continue;
    // bolji rang: naziv počinje upitom, pa srpski naziv, pa kategorija prije podšifre
    const rang = (sr.startsWith(rijeci[0]) ? 0 : rijeci.every((r) => sr.includes(r)) ? 1 : 2) * 10 + (m.sifra.length === 3 ? 0 : 1);
    pogodci.push({ m, rang });
  }
  return pogodci.sort((a, b) => a.rang - b.rang || a.m.sifra.localeCompare(b.m.sifra)).slice(0, limit).map((x) => x.m);
}
