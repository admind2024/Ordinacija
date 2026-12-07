// Fiskalni račun pri naplati: stavke za CIS i štampa na 80 mm štampač.
// Isto za naplatu sa Početne i iz kalendara, da obje izdaju i štampaju račun na isti način.
import { loadFiscalConfig, type FiscalItem, type FiscalResult } from './fiscalService';
import { napraviFiskalniRacun } from './escpos';
import type { PrinterContextType } from '../contexts/PrinterContext';

interface UslugaZaRacun {
  naziv: string;
  cijena?: number | string;
  kolicina?: number | string;
  ukupno?: number | string;
}

/**
 * Stavke za fiskalizaciju — iste za slanje u CIS i za štampu računa.
 * Sa `popust` cijena se računa iz cijene i popusta iz forme za naplatu,
 * bez njega iz `ukupno` sačuvanog uz uslugu.
 */
export function stavkeZaFiskal(usluge: UslugaZaRacun[] | undefined, popust?: number): FiscalItem[] {
  return (usluge || []).map((svc) => {
    const kolicina = Number(svc.kolicina) || 1;
    const ukupno = popust === undefined
      ? Number(svc.ukupno)
      : (Number(svc.cijena) || 0) * kolicina * (1 - popust / 100);
    return { name: svc.naziv, unit: 'kom', quantity: kolicina, unitPriceWithVAT: ukupno / kolicina, vatRate: 21 };
  });
}

/** Fiskalni račun na 80 mm štampač. Vraća poruku za recepciju: štampano ili zašto nije. */
export async function stampajFiskalniRacun(
  stampac: PrinterContextType,
  stavke: FiscalItem[],
  fd: FiscalResult,
  o: { datum: Date; kartica: boolean; kopija?: boolean; ljekar?: string },
): Promise<{ ok: boolean; tekst: string }> {
  if (!fd.iic || !fd.invoiceNumber) return { ok: false, tekst: 'Račun nema fiskalne podatke za štampu.' };
  if (!stampac.isConnected) return { ok: false, tekst: 'Račun nije odštampan: štampač nije povezan (Podešavanja → Štampač).' };
  const c = loadFiscalConfig();
  const t = fd.totals;
  const podaci = napraviFiskalniRacun({
    firma: {
      naziv: c.sellerName, adresa: c.businessUnitAddress, grad: c.businessUnitTown, pib: c.sellerTIN,
      pj: c.businessUnitCode, enu: c.tcrCode, softver: c.softwareCode, operater: c.operatorCode,
    },
    broj: fd.invoiceNumber, iic: fd.iic, fic: fd.fic, qrUrl: fd.qrCodeUrl, datum: o.datum,
    stavke: stavke.map((i) => ({ naziv: i.name, kolicina: i.quantity, cijenaSaPdv: i.unitPriceWithVAT, pdvStopa: i.vatRate })),
    nacinPlacanja: o.kartica ? 'CARD' : 'BANKNOTE',
    ukupno: t ? { bezPdv: t.totalWithoutVAT, pdv: t.totalVAT, ukupno: t.totalPrice } : undefined,
    ljekar: o.ljekar,
    kopija: o.kopija,
    produkcija: c.isProduction,
  }, stampac.bridgeConfig?.paperWidth ?? 80);
  const ok = await stampac.print(podaci);
  return ok
    ? { ok: true, tekst: o.kopija ? 'Kopija računa je poslata na štampač.' : 'Račun je poslat na štampač.' }
    : { ok: false, tekst: `Račun nije odštampan: ${stampac.lastError ?? 'štampa nije uspjela'}.` };
}

/** Ime ljekara kako ide na račun. */
export function ljekarNaRacunu(d?: { titula?: string; ime: string; prezime: string } | null): string | undefined {
  return d ? `${d.titula ? `${d.titula} ` : ''}${d.ime} ${d.prezime}` : undefined;
}
