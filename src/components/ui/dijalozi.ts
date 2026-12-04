// Dijalozi potvrde i obavještenja umjesto window.confirm / window.alert.
// Pozivaju se odakle god (i van React komponenti); iscrtava ih <DijaloziHost /> u App.tsx.

export interface OpcijePotvrde {
  /** Šta se gubi ili šta slijedi — rečenica ispod naslova. */
  opis?: string;
  /** Tekst glavnog dugmeta: glagol + objekat, npr. „Obriši pacijenta". */
  potvrdi?: string;
  odustani?: string;
  /** Nepovratna radnja: crveno dugme, a fokus kreće sa „Odustani". */
  opasno?: boolean;
}

export interface Zahtjev {
  id: number;
  vrsta: 'potvrda' | 'obavjestenje';
  naslov: string;
  opis?: string;
  potvrdi: string;
  odustani: string;
  opasno: boolean;
  rijesi: (odgovor: boolean) => void;
}

let red: Zahtjev[] = [];
let sljedeciId = 1;
const slusaoci = new Set<() => void>();

function javi() {
  slusaoci.forEach((f) => f());
}

export function pretplati(f: () => void) {
  slusaoci.add(f);
  return () => {
    slusaoci.delete(f);
  };
}

/** Dijalog koji je trenutno na redu (prikazuje se jedan po jedan). */
export function trenutni(): Zahtjev | null {
  return red[0] ?? null;
}

export function odgovori(id: number, odgovor: boolean) {
  const z = red.find((x) => x.id === id);
  if (!z) return;
  red = red.filter((x) => x.id !== id);
  z.rijesi(odgovor);
  javi();
}

/** Pita korisnika i vraća true ako je potvrdio. Escape i „Odustani" vraćaju false. */
export function potvrdi(naslov: string, opcije: OpcijePotvrde = {}): Promise<boolean> {
  return new Promise((rijesi) => {
    red = [
      ...red,
      {
        id: sljedeciId++,
        vrsta: 'potvrda',
        naslov,
        opis: opcije.opis,
        potvrdi: opcije.potvrdi ?? 'Potvrdi',
        odustani: opcije.odustani ?? 'Odustani',
        opasno: opcije.opasno ?? false,
        rijesi,
      },
    ];
    javi();
  });
}

/** Poruka koju korisnik samo treba da pročita (greška, ishod radnje). */
export function obavijesti(naslov: string, opis?: string): Promise<void> {
  return new Promise((rijesi) => {
    red = [
      ...red,
      {
        id: sljedeciId++,
        vrsta: 'obavjestenje',
        naslov,
        opis,
        potvrdi: 'U redu',
        odustani: '',
        opasno: false,
        rijesi: () => rijesi(),
      },
    ];
    javi();
  });
}
