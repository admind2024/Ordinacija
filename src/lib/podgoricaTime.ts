// Sve vrijeme koje se štampa na fiskalnim računima, šalje u CIS i
// ugrađuje u verifikacioni QR MORA biti u vremenskoj zoni Europe/Podgorica,
// nezavisno od toga na koju je TZ podešen uređaj/tablet. Pogrešan offset
// u QR-u znači da CIS verifikacija ne prolazi.
//
// Europe/Podgorica: zimi CET (+01:00), ljeti CEST (+02:00) — automatski
// preko Intl API-ja, bez ručnog DST handling-a.

const PODGORICA = "Europe/Podgorica";

function partsOf(date: Date, tz: string): Record<string, string> {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const out: Record<string, string> = {};
  for (const p of parts) out[p.type] = p.value;
  // Intl može vratiti "24" za ponoć — normalizuj
  if (out.hour === "24") out.hour = "00";
  return out;
}

/** Razlika Podgorica − UTC u minutima za dati trenutak (60 zimi, 120 ljeti). */
function podgoricaOffsetMinutes(date: Date): number {
  const p = partsOf(date, PODGORICA);
  const u = partsOf(date, "UTC");
  const toMs = (x: Record<string, string>) =>
    Date.UTC(
      Number(x.year),
      Number(x.month) - 1,
      Number(x.day),
      Number(x.hour),
      Number(x.minute),
      Number(x.second),
    );
  return Math.round((toMs(p) - toMs(u)) / 60000);
}

function podgoricaOffsetString(date: Date): string {
  const diffMin = podgoricaOffsetMinutes(date);
  const sign = diffMin >= 0 ? "+" : "-";
  const abs = Math.abs(diffMin);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export interface PodgoricaTime {
  /** dd.MM.yyyy */
  dateStr: string;
  /** HH:mm:ss */
  timeStr: string;
  /** HH:mm */
  timeShort: string;
  /** ISO with offset: 2026-04-21T14:23:05+02:00 */
  isoWithOffset: string;
  /** +01:00 ili +02:00 */
  offset: string;
}

/**
 * Formatira Date u Europe/Podgorica vremensku zonu.
 * Koristi se za sve fiskalne print-ove, CIS payload i QR URL.
 */
export function formatInPodgorica(date: Date = new Date()): PodgoricaTime {
  const p = partsOf(date, PODGORICA);
  const offset = podgoricaOffsetString(date);
  return {
    dateStr: `${p.day}.${p.month}.${p.year}`,
    timeStr: `${p.hour}:${p.minute}:${p.second}`,
    timeShort: `${p.hour}:${p.minute}`,
    isoWithOffset: `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}${offset}`,
    offset,
  };
}

/**
 * Trenutno vrijeme u Podgorici kao Date objekat. Koristi se kad kod
 * generiše `new Date()` na uređaju sa pogrešno podešenom TZ.
 *
 * Napomena: JS Date je uvijek UTC-based interno — ova funkcija vraća
 * isti trenutak u vremenu (istu UTC vrijednost), ali formatiranje kasnije
 * mora uvijek ići preko `formatInPodgorica()`. Direktno vraćanje
 * `new Date()` je OK za DB storage jer se u DB ide kao ISO UTC.
 */
export function nowAsDate(): Date {
  return new Date();
}

// ═══════════════════════════════════════════════════════════════════════════
// KALENDAR CRNE GORE — sve "danas / ove godine / ovaj dan" odluke.
//
// Biletarnica se instalira na tuđe mašine (tableti, kase, tuđi laptopi) čija
// TZ zna biti pogrešna ili u drugoj državi. Nijedna odluka o datumu ne smije
// zavisiti od podešavanja mašine, pa `new Date().toISOString().split("T")[0]`
// i `date.getFullYear()` NIGDJE ne smiju ostati — koristi ove funkcije.
// ═══════════════════════════════════════════════════════════════════════════

/** Današnji datum po kalendaru Crne Gore, YYYY-MM-DD. */
export function todayInPodgorica(date: Date = new Date()): string {
  const p = partsOf(date, PODGORICA);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Tekuća godina po kalendaru Crne Gore. */
export function yearInPodgorica(date: Date = new Date()): number {
  return Number(partsOf(date, PODGORICA).year);
}

/**
 * Zidni sat Crne Gore → stvarni trenutak (Date).
 * Prima "YYYY-MM-DDTHH:mm[:ss]" ili "YYYY-MM-DD" — tj. tačno ono što daje
 * <input type="datetime-local"> / <input type="date">, koji nemaju zonu.
 *
 * Dvije iteracije jer offset zavisi od trenutka koji tek računamo (DST):
 * prva daje približan trenutak, druga ga popravi tačnim offsetom.
 */
export function podgoricaWallClockToDate(local: string): Date {
  const m = String(local).match(
    /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/,
  );
  if (!m) return new Date(NaN);
  const asUtc = Date.UTC(
    Number(m[1]),
    Number(m[2]) - 1,
    Number(m[3]),
    Number(m[4] ?? 0),
    Number(m[5] ?? 0),
    Number(m[6] ?? 0),
  );
  let out = new Date(asUtc);
  for (let i = 0; i < 2; i++) {
    out = new Date(asUtc - podgoricaOffsetMinutes(out) * 60000);
  }
  return out;
}

/**
 * Tolerantan parser za datume koji stižu iz baze / editora:
 * "dd.MM.yyyy", "yyyy-MM-dd" (bez vremena → podne po CG, da se dan nikad ne
 * pomjeri na susjedni) i puni ISO string sa vremenom.
 */
function parseFlexible(input: string | Date | null | undefined): Date | null {
  if (input instanceof Date) return isNaN(input.getTime()) ? null : input;
  const s = String(input ?? "").trim();
  if (!s) return null;
  const dmy = s.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
  if (dmy) return podgoricaWallClockToDate(`${dmy[3]}-${dmy[2]}-${dmy[1]}T12:00`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return podgoricaWallClockToDate(`${s}T12:00`);
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d;
}

const DEFAULT_DATE_OPTS: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "long",
  year: "numeric",
};

/**
 * Prikaz datuma korisniku, uvijek u zoni Crne Gore.
 * Ako datum ne može da se parsira, vraća ulaz nepromijenjen (kao i ranije).
 */
export function formatEventDate(
  input: string | Date | null | undefined,
  opts: Intl.DateTimeFormatOptions = DEFAULT_DATE_OPTS,
): string {
  const d = parseFlexible(input);
  if (!d) return typeof input === "string" ? input : "";
  return new Intl.DateTimeFormat("sr-Latn", { ...opts, timeZone: PODGORICA }).format(d);
}

/** Prikaz datuma i vremena korisniku, uvijek u zoni Crne Gore. */
export function formatDateTimeInPodgorica(input: string | Date | null | undefined): string {
  const d = parseFlexible(input);
  if (!d) return typeof input === "string" ? input : "";
  const p = formatInPodgorica(d);
  return `${p.dateStr} ${p.timeStr}`;
}

/** YYYY-MM-DD datuma iz baze, po kalendaru Crne Gore (za CSV/grupisanje). */
export function isoDateInPodgorica(input: string | Date | null | undefined): string {
  const d = parseFlexible(input);
  return d ? todayInPodgorica(d) : "";
}

/** HH:mm datuma iz baze, po satu Crne Gore. */
export function timeInPodgorica(input: string | Date | null | undefined): string {
  const d = parseFlexible(input);
  return d ? formatInPodgorica(d).timeShort : "";
}
