// Zone tretmana: koje se zone nude za koju grupu tretmana i gdje stoje na figuri.
// Tacke oznacavaju regiju (ne mjesto uboda) i postavljene su po cjenovniku i uputstvima proizvodjaca.
// U bazi se cuva niz oznaka "grupa.zona" (examinations.zone_tretmana).
// Zona sa dvije tacke moze biti upisana i samo za jednu stranu: "grupa.zona@0" ili "grupa.zona@1".
// Tacke koje doktor sam doda na sliku idu u isti niz kao "tacka:figura:pogled:x:y:naziv".

export type PolFigure = 'z' | 'm';
export type Pogled = 'lice' | 'liceVrat' | 'naprijed' | 'nazad';
export type Tacka = [number, number]; // pikseli izvorne slike

export interface Zona {
  id: string;
  naziv: string;
  pogled: Pogled;
  // Jedna ili dvije tacke po figuri; zona bez tacke za neki pol se toj figuri ne nudi.
  t: Partial<Record<PolFigure, Tacka[]>>;
}

export interface GrupaZona {
  id: string;
  naziv: string;
  usluge: string; // koje usluge iz cjenovnika pokriva
  zone: Zona[];
}

// Isjecak izvorne slike koji se prikazuje za dati pogled: [x, y, sirina, visina].
export interface OpisPogleda {
  slika: 'lice' | 'tijelo';
  sirinaSlike: number;
  isjecak: [number, number, number, number];
  opis: string;
}

export const POGLEDI: Record<PolFigure, Record<Pogled, OpisPogleda>> = {
  z: {
    lice: { slika: 'lice', sirinaSlike: 880, isjecak: [170, 150, 540, 720], opis: 'Ženska figura, lice sprijeda' },
    liceVrat: { slika: 'lice', sirinaSlike: 880, isjecak: [100, 150, 680, 932], opis: 'Ženska figura, lice, vrat i dekolte' },
    naprijed: { slika: 'tijelo', sirinaSlike: 1024, isjecak: [50, 12, 440, 996], opis: 'Ženska figura, tijelo sprijeda' },
    nazad: { slika: 'tijelo', sirinaSlike: 1024, isjecak: [535, 12, 440, 996], opis: 'Ženska figura, tijelo straga' },
  },
  m: {
    lice: { slika: 'lice', sirinaSlike: 512, isjecak: [110, 80, 310, 413], opis: 'Muška figura, lice sprijeda' },
    liceVrat: { slika: 'lice', sirinaSlike: 512, isjecak: [70, 75, 390, 535], opis: 'Muška figura, lice, vrat i dekolte' },
    naprijed: { slika: 'tijelo', sirinaSlike: 1024, isjecak: [25, 12, 460, 996], opis: 'Muška figura, tijelo sprijeda' },
    nazad: { slika: 'tijelo', sirinaSlike: 1024, isjecak: [534, 12, 460, 996], opis: 'Muška figura, tijelo straga' },
  },
};

// Osa simetrije lica na izvornoj slici, za zone koje se rade sa obje strane.
const OSA_LICA: Record<PolFigure, number> = { z: 443, m: 265 };

function jedna(z: Tacka, m: Tacka): Zona['t'] {
  return { z: [z], m: [m] };
}
function obostrano(z: Tacka, m: Tacka): Zona['t'] {
  return {
    z: [z, [2 * OSA_LICA.z - z[0], z[1]]],
    m: [m, [2 * OSA_LICA.m - m[0], m[1]]],
  };
}

export const GRUPE_ZONA: GrupaZona[] = [
  {
    id: 'botoks',
    naziv: 'Botoks',
    usluge: 'Botox 1, 2 i 3 regije · Nefertiti · MOA GLAM',
    zone: [
      { id: 'celo', naziv: 'Čelo', pogled: 'lice', t: jedna([440, 330], [265, 212]) },
      { id: 'medjuobrvni', naziv: 'Međuobrvni dio', pogled: 'lice', t: jedna([442, 428], [265, 258]) },
      { id: 'oko-ociju', naziv: 'Oko očiju', pogled: 'lice', t: obostrano([600, 478], [342, 280]) },
      { id: 'vilica-vrat', naziv: 'Linija vilice i vrat', pogled: 'lice', t: obostrano([572, 690], [335, 405]) },
    ],
  },
  {
    id: 'fileri',
    naziv: 'Fileri',
    usluge: 'Filler 1 ml i 5 ml · Korekcija nosa · Topljenje fillera',
    zone: [
      { id: 'usne', naziv: 'Usne', pogled: 'lice', t: jedna([445, 655], [265, 382]) },
      { id: 'podocnjaci', naziv: 'Podočnjaci', pogled: 'lice', t: obostrano([524, 522], [300, 298]) },
      { id: 'jagodice', naziv: 'Jagodice', pogled: 'lice', t: obostrano([592, 575], [346, 330]) },
      { id: 'nazolabijalne', naziv: 'Nazolabijalne bore', pogled: 'lice', t: obostrano([385, 612], [226, 352]) },
      { id: 'nos', naziv: 'Nos', pogled: 'lice', t: jedna([442, 548], [265, 326]) },
      { id: 'brada', naziv: 'Brada', pogled: 'lice', t: jedna([445, 735], [265, 428]) },
    ],
  },
  {
    id: 'bio',
    naziv: 'Profhilo, Jalupro, PRP',
    usluge: 'Profhilo · Jalupro Super Hydro i Young Eye · PRP · Egzozomi',
    zone: [
      { id: 'lice', naziv: 'Lice', pogled: 'liceVrat', t: obostrano([345, 630], [208, 365]) },
      { id: 'okoloocna', naziv: 'Okoloočna regija', pogled: 'liceVrat', t: obostrano([578, 508], [338, 292]) },
      { id: 'podbradak', naziv: 'Podbradak', pogled: 'liceVrat', t: jedna([445, 792], [265, 462]) },
      { id: 'vrat', naziv: 'Vrat', pogled: 'liceVrat', t: jedna([445, 875], [265, 515]) },
      { id: 'dekolte', naziv: 'Dekolte', pogled: 'liceVrat', t: jedna([445, 1020], [265, 580]) },
    ],
  },
  {
    id: 'emface',
    naziv: 'EM Face',
    usluge: 'EM Face 1, 2 i 3 regije',
    zone: [
      { id: 'celo', naziv: 'Čelo', pogled: 'lice', t: jedna([440, 330], [265, 212]) },
      { id: 'obrazi', naziv: 'Obrazi', pogled: 'lice', t: obostrano([585, 600], [330, 345]) },
      { id: 'podbradak', naziv: 'Podbradak', pogled: 'lice', t: jedna([445, 792], [265, 462]) },
    ],
  },
  {
    id: 'exion-lice',
    naziv: 'Exion i laser lica',
    usluge: 'Exion Face · Exion Frakcioni · Alma Harmony',
    zone: [
      { id: 'lice', naziv: 'Lice', pogled: 'liceVrat', t: obostrano([345, 630], [208, 365]) },
      { id: 'okoloocna', naziv: 'Okoloočna regija', pogled: 'liceVrat', t: obostrano([578, 508], [338, 292]) },
      { id: 'usne', naziv: 'Usne i oko usana', pogled: 'liceVrat', t: jedna([445, 655], [265, 382]) },
      { id: 'vrat', naziv: 'Vrat', pogled: 'liceVrat', t: jedna([445, 875], [265, 515]) },
      { id: 'dekolte', naziv: 'Dekolte', pogled: 'liceVrat', t: jedna([445, 1020], [265, 580]) },
    ],
  },
  {
    id: 'emsculpt',
    naziv: 'EM Sculpt NEO',
    usluge: 'EM Sculpt NEO, po regiji i paketi',
    zone: [
      { id: 'stomak', naziv: 'Stomak', pogled: 'naprijed', t: jedna([272, 400], [258, 380]) },
      { id: 'butine', naziv: 'Butine', pogled: 'naprijed', t: jedna([222, 612], [208, 640]) },
      { id: 'unutrasnja-butina', naziv: 'Unutrašnja strana butina', pogled: 'naprijed', t: jedna([306, 585], [296, 615]) },
      { id: 'biceps', naziv: 'Biceps', pogled: 'naprijed', t: jedna([172, 290], [140, 295]) },
      { id: 'triceps', naziv: 'Triceps', pogled: 'nazad', t: jedna([862, 300], [880, 300]) },
      { id: 'gluteus', naziv: 'Gluteus', pogled: 'nazad', t: jedna([757, 490], [765, 500]) },
      { id: 'listovi', naziv: 'Listovi', pogled: 'nazad', t: jedna([700, 830], [700, 830]) },
    ],
  },
  {
    id: 'exion-tijelo',
    naziv: 'Exion Body',
    usluge: 'Exion Body i Exion Frakcioni za tijelo, velika i mala regija',
    zone: [
      { id: 'stomak', naziv: 'Stomak', pogled: 'naprijed', t: jedna([272, 400], [258, 380]) },
      { id: 'butine', naziv: 'Butine', pogled: 'naprijed', t: jedna([222, 612], [208, 640]) },
      { id: 'koljena', naziv: 'Koljena', pogled: 'naprijed', t: jedna([322, 700], [308, 692]) },
      { id: 'nadlaktice', naziv: 'Nadlaktice', pogled: 'naprijed', t: jedna([372, 290], [372, 290]) },
      { id: 'sake', naziv: 'Šake', pogled: 'naprijed', t: jedna([430, 545], [425, 548]) },
      { id: 'gluteus', naziv: 'Gluteus', pogled: 'nazad', t: jedna([757, 490], [765, 500]) },
      { id: 'listovi', naziv: 'Listovi', pogled: 'nazad', t: jedna([700, 830], [700, 830]) },
    ],
  },
  {
    id: 'masaze',
    naziv: 'Masaže, preso, hiperhidroza',
    usluge: 'Masaže · Preso terapija · Hiperhidroza',
    zone: [
      { id: 'pazuh', naziv: 'Pazuh', pogled: 'naprijed', t: { z: [[198, 302], [348, 302]], m: [[172, 298], [346, 296]] } },
      { id: 'noge', naziv: 'Noge', pogled: 'naprijed', t: { z: [[222, 650], [322, 650]], m: [[208, 680], [308, 680]] } },
      { id: 'vrat-ramena', naziv: 'Vrat i ramena', pogled: 'nazad', t: jedna([757, 205], [765, 195]) },
      { id: 'ledja', naziv: 'Leđa', pogled: 'nazad', t: jedna([757, 385], [765, 345]) },
    ],
  },
  {
    id: 'epilacija',
    naziv: 'Epilacija',
    usluge: 'Alma Soprano Titanium, pojedinačne regije i paketi',
    zone: [
      { id: 'lice', naziv: 'Cijelo lice', pogled: 'lice', t: jedna([330, 585], [203, 335]) },
      { id: 'nausnice', naziv: 'Nausnice', pogled: 'lice', t: { z: [[445, 622]] } },
      { id: 'pazuh', naziv: 'Pazuh', pogled: 'naprijed', t: { z: [[198, 302], [348, 302]], m: [[172, 298], [346, 296]] } },
      { id: 'grudi', naziv: 'Grudi', pogled: 'naprijed', t: { m: [[258, 265]] } },
      { id: 'stomak', naziv: 'Stomak', pogled: 'naprijed', t: { m: [[258, 385]] } },
      { id: 'ruke', naziv: 'Ruke', pogled: 'naprijed', t: { z: [[150, 400]] } },
      { id: 'cijele-ruke', naziv: 'Cijele ruke', pogled: 'naprijed', t: { m: [[115, 420]] } },
      { id: 'prepone', naziv: 'Prepone', pogled: 'naprijed', t: jedna([210, 476], [215, 490]) },
      { id: 'intimna', naziv: 'Intimna regija', pogled: 'naprijed', t: { z: [[272, 496]] } },
      { id: 'cijele-noge', naziv: 'Cijele noge', pogled: 'naprijed', t: jedna([322, 612], [305, 660]) },
      { id: 'pola-nogu', naziv: 'Pola nogu', pogled: 'naprijed', t: { z: [[215, 820]] } },
      { id: 'gluteus', naziv: 'Gluteus uz intimnu regiju', pogled: 'nazad', t: { z: [[757, 490]] } },
      { id: 'ramena', naziv: 'Ramena', pogled: 'nazad', t: { m: [[672, 212]] } },
      { id: 'ledja', naziv: 'Leđa', pogled: 'nazad', t: { m: [[765, 340]] } },
    ],
  },
];

export const NATPIS_POGLEDA: Record<Pogled, string> = { lice: 'Lice', liceVrat: 'Lice, vrat i dekolte', naprijed: 'Sprijeda', nazad: 'Straga' };

// ---------- Dodatne tacke koje doktor postavi sam ----------
export interface DodatnaTacka { figura: PolFigure; pogled: Pogled; x: number; y: number; naziv: string }

const PREFIKS_TACKE = 'tacka:';

export function jeDodatnaTacka(oznaka: string): boolean {
  return oznaka.startsWith(PREFIKS_TACKE);
}

export function zapisiTacku(t: DodatnaTacka): string {
  return `${PREFIKS_TACKE}${t.figura}:${t.pogled}:${Math.round(t.x)}:${Math.round(t.y)}:${encodeURIComponent(t.naziv)}`;
}

export function procitajTacku(oznaka: string): DodatnaTacka | null {
  if (!jeDodatnaTacka(oznaka)) return null;
  const [, figura, pogled, x, y, ...ostatak] = oznaka.split(':');
  if ((figura !== 'z' && figura !== 'm') || !(pogled in POGLEDI.z)) return null;
  const nx = Number(x);
  const ny = Number(y);
  if (!Number.isFinite(nx) || !Number.isFinite(ny)) return null;
  let naziv = ostatak.join(':');
  try { naziv = decodeURIComponent(naziv); } catch { /* ostaje kako je upisano */ }
  return { figura, pogled: pogled as Pogled, x: nx, y: ny, naziv };
}

// Dodatne tacke iz niza oznaka, sa rednim brojem (1, 2, 3…) i mjestom u nizu.
export function dodatneTacke(oznake: string[] | null | undefined): { oznaka: string; indeks: number; broj: number; tacka: DodatnaTacka }[] {
  const rez: { oznaka: string; indeks: number; broj: number; tacka: DodatnaTacka }[] = [];
  (Array.isArray(oznake) ? oznake : []).forEach((oznaka, indeks) => {
    const tacka = procitajTacku(oznaka);
    if (tacka) rez.push({ oznaka, indeks, broj: rez.length + 1, tacka });
  });
  return rez;
}

export function nazivTacke(t: DodatnaTacka, broj: number): string {
  return t.naziv.trim() || `Tačka ${broj}`;
}

export function oznakaZone(grupaId: string, zonaId: string): string {
  return `${grupaId}.${zonaId}`;
}

// Oznaka jedne strane zone sa dvije tacke: "botoks.oko-ociju@1".
export function oznakaStrane(oznaka: string, strana: number): string {
  return `${oznaka}@${strana}`;
}

// "botoks.oko-ociju@1" -> osnova zone i strana; bez "@" strana je null (cijela zona).
export function rastaviOznaku(oznaka: string): { osnova: string; strana: number | null } {
  const m = /^(.*)@(\d+)$/.exec(oznaka);
  return m ? { osnova: m[1], strana: Number(m[2]) } : { osnova: oznaka, strana: null };
}

// Grupa i zona za upisanu oznaku ("botoks.celo" ili "botoks.celo@0"); null ako je spisak vise ne poznaje.
export function nadjiZonu(oznaka: string): { grupa: GrupaZona; zona: Zona; strana: number | null } | null {
  const { osnova, strana } = rastaviOznaku(oznaka);
  const i = osnova.indexOf('.');
  const grupa = GRUPE_ZONA.find((g) => g.id === osnova.slice(0, i));
  const zona = grupa?.zone.find((z) => z.id === osnova.slice(i + 1));
  if (!grupa || !zona) return null;
  if (strana !== null && !Object.values(zona.t).some((t) => t && t.length > 1 && strana < t.length)) return null;
  return { grupa, zona, strana };
}

// Tacke upisane oznake na datoj figuri: sve tacke zone, ili samo izabrana strana.
export function tackeOznake(zona: Zona, strana: number | null, figura: PolFigure): Tacka[] {
  const t = zona.t[figura] || [];
  return strana === null ? t : t[strana] ? [t[strana]] : [];
}

// Strana pacijenta za tacku zone sa dvije tacke. Sprijeda je desna strana pacijenta lijevo na slici, straga obrnuto.
export function nazivStrane(zona: Zona, strana: number): string {
  const figura: PolFigure = zona.t.z ? 'z' : 'm';
  const t = zona.t[figura]?.[strana];
  if (!t) return '';
  const [ix, , iw] = POGLEDI[figura][zona.pogled].isjecak;
  const lijevoNaSlici = t[0] < ix + iw / 2;
  const desnaStrana = zona.pogled === 'nazad' ? !lijevoNaSlici : lijevoNaSlici;
  return desnaStrana ? 'desna strana' : 'lijeva strana';
}

// Naziv za spisak: "Oko očiju" ili "Oko očiju, lijeva strana".
export function nazivOznake(zona: Zona, strana: number | null): string {
  return strana === null ? zona.naziv : `${zona.naziv}, ${nazivStrane(zona, strana)}`;
}

// Tacka izvorne slike kao procenat isjecka koji se prikazuje.
export function polozajTacke(pogled: OpisPogleda, [x, y]: Tacka): { left: string; top: string } {
  const [ix, iy, iw, ih] = pogled.isjecak;
  return { left: `${(((x - ix) / iw) * 100).toFixed(2)}%`, top: `${(((y - iy) / ih) * 100).toFixed(2)}%` };
}

export function figuraZaPol(pol: string | null | undefined): PolFigure {
  return pol === 'muski' ? 'm' : 'z';
}

// Upisane zone po grupama, redom kao u spisku. Oznaka koju spisak vise ne poznaje ostaje vidljiva pod "Ostalo".
export function zonePoGrupama(oznake: string[] | null | undefined): { grupa: string; zone: { oznaka: string; naziv: string }[] }[] {
  if (!Array.isArray(oznake) || oznake.length === 0) return [];
  const skup = new Set(oznake);
  const rez: { grupa: string; zone: { oznaka: string; naziv: string }[] }[] = [];
  for (const g of GRUPE_ZONA) {
    const zone: { oznaka: string; naziv: string }[] = [];
    for (const z of g.zone) {
      const osnova = oznakaZone(g.id, z.id);
      if (skup.delete(osnova)) zone.push({ oznaka: osnova, naziv: z.naziv });
      for (const strana of [0, 1]) {
        const o = oznakaStrane(osnova, strana);
        if (skup.delete(o)) zone.push({ oznaka: o, naziv: nazivOznake(z, strana) });
      }
    }
    if (zone.length) rez.push({ grupa: g.naziv, zone });
  }
  const tacke = dodatneTacke(oznake);
  if (tacke.length) {
    rez.push({
      grupa: 'Dodatne tačke',
      zone: tacke.map((t) => {
        skup.delete(t.oznaka);
        return { oznaka: t.oznaka, naziv: `${nazivTacke(t.tacka, t.broj)} (${NATPIS_POGLEDA[t.tacka.pogled].toLowerCase()})` };
      }),
    });
  }
  if (skup.size) rez.push({ grupa: 'Ostalo', zone: [...skup].map((o) => ({ oznaka: o, naziv: o })) });
  return rez;
}

// Jedan red teksta za istoriju, stampu i izvoz: "Botoks: Čelo, Oko očiju; Fileri: Usne".
export function opisZona(oznake: string[] | null | undefined): string {
  return zonePoGrupama(oznake)
    .map((g) => `${g.grupa}: ${g.zone.map((z) => z.naziv).join(', ')}`)
    .join('; ');
}

function bezKvacica(s: string): string {
  return s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'dj');
}

// Koje grupe zona odgovaraju zakazanim uslugama. Uredjaji se prepoznaju po kategoriji,
// jer naziv usluge cesto ne sadrzi ime uredjaja (npr. "Stomak" u kategoriji "EM Sculpt NEO").
export function predloziGrupe(usluge: { naziv: string; kategorija?: string | null }[]): string[] {
  const nadjene = new Set<string>();
  for (const u of usluge) {
    const n = bezKvacica(u.naziv || '');
    const k = bezKvacica(u.kategorija || '');
    const oba = `${k} ${n}`;
    if (/em ?face/.test(oba)) nadjene.add('emface');
    else if (/em ?sculpt/.test(oba)) nadjene.add('emsculpt');
    else if (/exion/.test(oba)) nadjene.add(/body|tijelo/.test(oba) ? 'exion-tijelo' : 'exion-lice');
    else if (/harmony/.test(k)) nadjene.add('exion-lice');
    // "Paketi po regijama" i "Pojedinacni tretmani" su epilacija, iako naziv to ne kaze.
    else if (/epilacij|soprano|paketi po regijama|pojedinacni tretmani/.test(oba)) nadjene.add('epilacija');
    // Botoks pazuha ili dlanova je hiperhidroza, ne botoks lica.
    const hiperhidroza = /hiperhidroz|hiperdidroz/.test(oba) || (/botox|botoks|botulinum/.test(n) && /pazuh|dlan/.test(n));
    if (hiperhidroza || /masaz|preso|limfn/.test(oba)) nadjene.add('masaze');
    if (!hiperhidroza && /botox|botoks|botulinum|\bbtx\b|nefertiti|moa glam/.test(n)) nadjene.add('botoks');
    if (/fil+er|korekcija nosa|moa glam|hijaluronidaz/.test(n)) nadjene.add('fileri');
    if (/profhilo|jalupro|\bprp\b|egzozom|biorevitalizacij|skin booster|\bmeso\b|polinukleotid|vis[ck]oderm|presen[st]a|kolagen stimulator/.test(n)
      && !/\bkose\b/.test(n)) nadjene.add('bio');
  }
  return GRUPE_ZONA.filter((g) => nadjene.has(g.id)).map((g) => g.id);
}
