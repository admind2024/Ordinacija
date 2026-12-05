// Periodi i pomoćne funkcije za stranicu Izvještaji.
import {
  addDays, differenceInCalendarDays, endOfMonth, format, getDaysInMonth, parseISO,
  startOfMonth, startOfYear, subMonths, subYears,
} from 'date-fns';

export type PresetPerioda = 'mjesec' | 'prosli' | 'tri' | 'godina' | 'rucno';

export const PRESETI: [PresetPerioda, string][] = [
  ['mjesec', 'Ovaj mjesec'],
  ['prosli', 'Prošli mjesec'],
  ['tri', 'Posljednja 3 mjeseca'],
  ['godina', 'Ova godina'],
];

export const dan = (d: Date) => format(d, 'yyyy-MM-dd');

/** Lokalni datum (yyyy-MM-dd) iz ISO vremena termina. */
export function danTermina(iso: string): string {
  return dan(new Date(iso));
}

/** Od–do za izabrani preset (do je uvijek danas ili kraj zatvorenog mjeseca). */
export function opsegPreseta(p: Exclude<PresetPerioda, 'rucno'>, sad = new Date()): { od: string; do: string } {
  if (p === 'mjesec') return { od: dan(startOfMonth(sad)), do: dan(sad) };
  if (p === 'prosli') { const m = subMonths(sad, 1); return { od: dan(startOfMonth(m)), do: dan(endOfMonth(m)) }; }
  if (p === 'tri') return { od: dan(startOfMonth(subMonths(sad, 2))), do: dan(sad) };
  return { od: dan(startOfYear(sad)), do: dan(sad) };
}

/**
 * Period s kojim se poredi: isti dani prethodnog mjeseca, isti dio prošle godine,
 * a za ručni izbor isto toliko dana neposredno prije.
 */
export function poredbeniPeriod(p: PresetPerioda, od: string, doD: string): { od: string; do: string; naziv: string } {
  const a = parseISO(od);
  const b = parseISO(doD);
  if (p === 'mjesec') {
    const m = subMonths(a, 1);
    const kraj = Math.min(b.getDate(), getDaysInMonth(m));
    return { od: dan(startOfMonth(m)), do: dan(new Date(m.getFullYear(), m.getMonth(), kraj)), naziv: 'isti dani prošlog mjeseca' };
  }
  if (p === 'prosli') {
    const m = subMonths(a, 1);
    return { od: dan(startOfMonth(m)), do: dan(endOfMonth(m)), naziv: 'mjesec prije' };
  }
  if (p === 'godina') return { od: dan(subYears(a, 1)), do: dan(subYears(b, 1)), naziv: 'isti period prošle godine' };
  if (p === 'tri') {
    return { od: dan(startOfMonth(subMonths(a, 3))), do: dan(subMonths(b, 3)), naziv: 'prethodna 3 mjeseca' };
  }
  const n = Math.max(1, differenceInCalendarDays(b, a) + 1);
  const prijeDo = addDays(a, -1);
  return { od: dan(addDays(prijeDo, -(n - 1))), do: dan(prijeDo), naziv: `prethodnih ${n} ${n === 1 ? 'dan' : 'dana'}` };
}

/** Dužina perioda u danima (bar 1). */
export function brojDana(od: string, doD: string): number {
  return Math.max(1, differenceInCalendarDays(parseISO(doD), parseISO(od)) + 1);
}

/** Promjena u procentima; null kad nema s čim da se poredi. */
export function promjena(sad: number, prije: number): number | null {
  if (!prije) return null;
  return ((sad - prije) / Math.abs(prije)) * 100;
}

export const DATUM_KRATKO = (d: string) => format(parseISO(d), 'dd.MM.');
export const DATUM = (d: string) => format(parseISO(d), 'dd.MM.yyyy.');
const MJESECI = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'avg', 'sep', 'okt', 'nov', 'dec'];
export const MJESEC_KRATKO = (kljuc: string) => {
  const [g, m] = kljuc.split('-');
  return `${MJESECI[Number(m) - 1]} ${g.slice(2)}.`;
};
