// Brend aplikacije. Isti kod služi dvije klinike; koja je — bira se pri buildu:
//   VITE_KLINIKA=moa   (podrazumijevano) — Ministry of Aesthetics, Crna Gora, EUR
//   VITE_KLINIKA=doran                    — Doran Clinic, Srbija, RSD
// Klinika određuje i koje podatke aplikacija vidi (vidi src/lib/supabase.ts).

export type KlinikaId = 'moa' | 'doran';

export interface Brend {
  klinika: KlinikaId;
  naziv: string;        // naziv (login, izvještaji, javne stranice)
  punNaziv: string;     // pravni naziv ustanove (štampani izvještaj kad jedinica nema naziv)
  kratkiNaziv: string;  // meni, zaglavlje
  logo: string;         // putanja u /public (login, štampa)
  logoMeni: string;     // svijetli logo za tamni meni i javne stranice
  valuta: 'EUR' | 'RSD';
  simbol: string;       // znak valute uz iznos
  decimale: number;     // koliko decimala prikazujemo uz iznos
  locale: string;
  drzava: 'ME' | 'RS';
  pozivni: string;      // pozivni broj države za telefone
  fiskalizacija: boolean; // crnogorska fiskalizacija i skeniranje QR fiskalnih računa
}

const BRENDOVI: Record<KlinikaId, Brend> = {
  moa: {
    klinika: 'moa',
    naziv: 'Ministry of Aesthetics',
    punNaziv: 'PZU Poliklinika "Ministry of Aesthetics - MOA"',
    kratkiNaziv: 'MOA',
    logo: '/logo.png',
    logoMeni: 'https://pedgschrivtpbzcoqniu.supabase.co/storage/v1/object/public/Razno/MOA%20LOGO%201.png',
    valuta: 'EUR',
    simbol: '€',
    decimale: 2,
    locale: 'sr-Latn-ME',
    drzava: 'ME',
    pozivni: '+382',
    fiskalizacija: true,
  },
  doran: {
    klinika: 'doran',
    naziv: 'Doran Clinic',
    punNaziv: 'Doran Clinic',
    kratkiNaziv: 'Doran',
    // Privremeni znak dok vlasnik ne dostavi pravi logo
    logo: '/doran/logo.svg',
    logoMeni: '/doran/logo-svijetli.svg',
    valuta: 'RSD',
    simbol: 'RSD',
    decimale: 0,
    locale: 'sr-Latn-RS',
    drzava: 'RS',
    pozivni: '+381',
    // Srbija ima drugi sistem (ESIR/PFR) — dok se ne uradi, fiskalizacija je isključena.
    fiskalizacija: false,
  },
};

export const KLINIKA: KlinikaId = import.meta.env.VITE_KLINIKA === 'doran' ? 'doran' : 'moa';
export const BREND: Brend = BRENDOVI[KLINIKA];

/** Oznaka valute za naslove kolona i polja, npr. "Iznos (EUR)". */
export const VALUTA = BREND.valuta;
/** Znak uz iznos: € ili RSD. */
export const SIMBOL = BREND.simbol;

/**
 * Iznos sa znakom valute. Za MOA daje isti zapis kao ranije `x.toFixed(d) + ' €'`;
 * za Doran zaokružuje na dinare i dodaje "RSD".
 */
export function iznos(n: number | string | null | undefined, decimale = BREND.decimale): string {
  const v = Number(n) || 0;
  if (BREND.valuta === 'RSD') return `${Math.round(v).toLocaleString(BREND.locale)} ${SIMBOL}`;
  return `${v.toFixed(decimale)} ${SIMBOL}`;
}

/** Iznos sa zarezom kao decimalnim znakom (naplata, termini). */
export function iznosZarez(n: number | string | null | undefined): string {
  const v = Number(n) || 0;
  if (BREND.valuta === 'RSD') return iznos(v);
  return `${v.toFixed(2).replace('.', ',')} ${SIMBOL}`;
}

/** Iznos sa razdvajanjem hiljada (nabavka, backoffice). */
export function iznosLokalno(n: number | string | null | undefined): string {
  const d = BREND.valuta === 'RSD' ? 0 : 2;
  return `${(Number(n) || 0).toLocaleString(BREND.locale, { minimumFractionDigits: d, maximumFractionDigits: d })} ${SIMBOL}`;
}

/** Iznos sa kodom valute (dugmad za naplatu, PDF izvještaji): MOA "12.50 EUR", Doran "1.500 RSD". */
export function iznosSaKodom(n: number | string | null | undefined, decimale = 2): string {
  const v = Number(n) || 0;
  if (BREND.valuta === 'RSD') return iznos(v);
  return `${v.toFixed(decimale)} ${VALUTA}`;
}
