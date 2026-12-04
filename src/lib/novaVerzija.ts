// Otkriva da je na serveru objavljena novija verzija od one koja trenutno radi u ovom tabu.
//
// Service worker se sam ažurira (autoUpdate + skipWaiting), ali otvorena stranica i dalje
// izvršava stari kod dok se ne osvježi. Stranicu ne osvježavamo sami, jer bi korisnik izgubio
// započeti unos — samo javljamo, a traka NovaVerzijaTraka nudi dugme.
//
// Poređenje: ulazna skripta ove stranice (/assets/index-<hash>.js) naspram one u svježem
// index.html. Različit hash = nova verzija. Kad nešto nije sigurno, ne javljamo ništa.

const NA_15_MIN = 15 * 60 * 1000;
const NAJCESCE = 60 * 1000;

const ULAZ = 'script[type="module"][src^="/assets/"]';

let dostupna = false;
let pokrenuto = false;
let posljednjaProvjera = 0;
const slusaoci = new Set<() => void>();

export function pretplati(slusalac: () => void) {
  slusaoci.add(slusalac);
  pokreni();
  return () => {
    slusaoci.delete(slusalac);
  };
}

export function imaNovuVerziju() {
  return dostupna;
}

function mojUlaz() {
  return document.querySelector(ULAZ)?.getAttribute('src') ?? null;
}

async function uporedi() {
  const moj = mojUlaz();
  if (dostupna || !moj) return;
  try {
    // Stranica pod service workerom dobija index.html iz njegovog keša, koji se mijenja
    // tek kad se worker ažurira; stranica bez workera ga dobija pravo sa mreže.
    const odgovor = await fetch('/index.html', { cache: 'no-store' });
    if (!odgovor.ok) return;
    const dokument = new DOMParser().parseFromString(await odgovor.text(), 'text/html');
    const novi = dokument.querySelector(ULAZ)?.getAttribute('src');
    if (!novi || novi === moj) return;
    dostupna = true;
    slusaoci.forEach((s) => s());
  } catch {
    // Bez mreže nema provjere; sljedeća će proći.
  }
}

async function provjeri() {
  if (dostupna) return;
  const sada = Date.now();
  if (sada - posljednjaProvjera < NAJCESCE) return;
  posljednjaProvjera = sada;
  try {
    // Aplikacija se rijetko učitava iznova, pa pregledač sam ne bi ni tražio novog workera.
    const registracija = await navigator.serviceWorker?.getRegistration();
    await registracija?.update();
  } catch {
    // Isto kao gore.
  }
  await uporedi();
}

function pokreni() {
  if (pokrenuto || import.meta.env.DEV || typeof window === 'undefined') return;
  pokrenuto = true;

  // Novi worker je preuzeo stranicu — njegov keš već drži novi index.html.
  navigator.serviceWorker?.addEventListener('controllerchange', () => void uporedi());

  window.setInterval(() => void provjeri(), NA_15_MIN);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void provjeri();
  });
}
