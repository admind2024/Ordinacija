// src/lib/bridgePrinters.ts
// Štampači koje ConcertPOS Bridge vidi na OVOM računaru (GET /printers/installed)
// i izbor onog na koji kasa štampa — bez kucanja imena ili adrese.
//
// Bridge vraća dvije vrste:
//   • kind "windows" — red u Windows spooleru (ime, drajver, port)
//   • kind "usb"     — USB štampač koji je TRENUTNO priključen (usbprint), radi
//                      i kad nema Windows red; `id` je InstanceId uređaja

export interface BridgePrinter {
  kind: "windows" | "usb";
  id: string;
  name: string;
  driver?: string | null;
  port?: string | null;
  hardwareId?: string | null;
  isDefault?: boolean;
  /** false = uređaj je prepoznat, ali Bridge ne može da štampa na njega. */
  supported?: boolean;
}

/** Jedna meta štampe koju šaljemo Bridge-u (redoslijed = redoslijed pokušaja). */
export interface BridgeTarget {
  name: string;
  windowsPrinter?: string;
  windowsUsbDevice?: string;
}

// "Štampači" koji nisu uređaji (PDF, faks, OneNote…).
const VIRTUAL_RE = /pdf|xps|onenote|\bfax\b|microsoft|send to|anydesk|webex|snagit|adobe|foxit|document writer/i;
// Kancelarijski štampači — na njih se račun nikad ne šalje automatski.
const OFFICE_RE = /laserjet|deskjet|officejet|envy|inkjet|ecotank|pixma|canon|brother|lexmark|kyocera|ricoh|xerox|konica|workforce|\bl\d{4}\b|\bhp\b|\bmfc|\bdcp|\bscx|\bml-/i;
// Termalni / POS štampači po imenu ili drajveru.
const THERMAL_RE = /\bpos\b|pos[-_ ]?\d|\b80\s?mm|\b58\s?mm|printer[-_ ]?80|thermal|termal|receipt|\btm-|\btsp\d|xprinter|\bxp-|rongta|\brpp|bixolon|\bsrp-|citizen|\bct-s|zjiang|\bzj-|gprinter|\bgp-|sewoo|birch|star\b|sam4s|posiflex|sprt|hprt|generic.*text/i;

// USB VID-ovi kancelarijskih proizvođača (HP, Canon, Brother, Lexmark, Kyocera, Xerox).
const OFFICE_VIDS = ["03F0", "04A9", "04F9", "043D", "0482", "0924"];
// USB VID-ovi termalnih proizvođača (WebUSB filter iz PrinterContext-a + česti
// POS čipovi). Epson (04B8) namjerno nije ovdje: pravi i termalne i kancelarijske,
// pa o njemu odlučuje ime.
const THERMAL_VIDS = ["0519", "0DD4", "0483", "1504", "6868", "0525", "1A86", "0FE6", "4070", "0416", "28E9", "20D1", "1FC9", "154F"];

function vidOf(p: BridgePrinter): string | null {
  const m = /VID_([0-9A-F]{4})/i.exec(`${p.hardwareId || ""} ${p.id || ""}`);
  return m ? m[1].toUpperCase() : null;
}

function isVirtual(p: BridgePrinter): boolean {
  return VIRTUAL_RE.test(`${p.name} ${p.driver || ""}`);
}

/** Štampači koje ima smisla ponuditi kasiru (bez PDF-a, faksa i nepodržanih). */
export function selectableBridgePrinters(list: BridgePrinter[]): BridgePrinter[] {
  return list.filter((p) => p.supported !== false && !isVirtual(p));
}

/**
 * Koliko je vjerovatno da je ovo štampač za račune. < 30 = ne biramo ga sami.
 * Priključen USB uređaj ide ispred Windows reda: on sigurno postoji sada, a
 * Windows red može biti ostatak štampača koji više nije tu.
 */
export function scoreBridgePrinter(p: BridgePrinter): number {
  if (p.supported === false || isVirtual(p)) return -100;
  const text = `${p.name} ${p.driver || ""}`;
  const vid = vidOf(p);
  if (OFFICE_RE.test(text) || (vid && OFFICE_VIDS.includes(vid))) return -100;
  const thermal = THERMAL_RE.test(text) || (!!vid && THERMAL_VIDS.includes(vid));
  let s = thermal ? 40 : 0;
  if (p.kind === "usb") s += thermal ? 40 : 30;
  if (p.kind === "windows" && thermal && /^USB/i.test(p.port || "")) s += 35;
  if (p.isDefault) s += 5;
  return s;
}

/** Ime za prikaz — bez Bridge-ovog tehničkog dodatka "(direktni USB)". */
export function bridgePrinterLabel(p: BridgePrinter): string {
  return p.name.replace(/\s*\(direktni USB\)\s*$/i, "").trim() || "USB štampač";
}

export function toBridgeTarget(p: BridgePrinter): BridgeTarget {
  return p.kind === "usb"
    ? { name: bridgePrinterLabel(p), windowsUsbDevice: p.id }
    : { name: p.name, windowsPrinter: p.name };
}

/**
 * Automatski izbor: najbolji kandidat + ostali vjerovatni kao rezerva (Bridge
 * ih proba redom ako prvi baci grešku). `null` = nema jasnog kandidata, kasir
 * bira sa liste.
 */
export function pickBridgePrinters(list: BridgePrinter[]): BridgeTarget[] | null {
  const ranked = list
    .map((p) => ({ p, s: scoreBridgePrinter(p) }))
    .filter((x) => x.s >= 30)
    .sort((a, b) => b.s - a.s);
  if (!ranked.length) return null;
  return ranked.slice(0, 3).map((x) => toBridgeTarget(x.p));
}
