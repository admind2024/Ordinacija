// src/lib/escpos.ts
// ESC/POS za termalni POS štampač (58/80 mm) — preneseno iz biletarnice
// (e-tickets-sale-station), koja ga je preuzela iz ConcertPOS-a. Ovdje je samo
// ono što ordinaciji treba: graditelj, QR, probna strana i crnogorski fiskalni račun.

import QRCodeLib from "qrcode";
import { formatInPodgorica } from "./podgoricaTime";
// ========== CONSTANTS ==========

const ESC = 0x1b;
const GS = 0x1d;
const LF = 0x0a;

const CMD = {
  INIT: [ESC, 0x40],
  CUT: [GS, 0x56, 0x00],
  PARTIAL_CUT: [GS, 0x56, 0x01],
  ALIGN_LEFT: [ESC, 0x61, 0x00],
  ALIGN_CENTER: [ESC, 0x61, 0x01],
  ALIGN_RIGHT: [ESC, 0x61, 0x02],
  BOLD_ON: [ESC, 0x45, 0x01],
  BOLD_OFF: [ESC, 0x45, 0x00],
  DOUBLE_ON: [GS, 0x21, 0x11],
  DOUBLE_OFF: [GS, 0x21, 0x00],
  DOUBLE_WIDTH: [GS, 0x21, 0x10],
  DOUBLE_HEIGHT: [GS, 0x21, 0x01],
  FONT_B: [ESC, 0x4d, 0x01],
  FONT_A: [ESC, 0x4d, 0x00],
  FEED: [ESC, 0x64],
  DRAWER_OPEN: [ESC, 0x70, 0x00, 0x19, 0xfa],
  // Line spacing
  LINE_SPACING_DEFAULT: [ESC, 0x32],
  LINE_SPACING_SET: [ESC, 0x33], // + n byte
};

// ========== PRINTER PROFILES ==========

export type PrinterModel = "zj-8250" | "rp8030" | "z92" | "generic";

export interface PrinterProfile {
  model: PrinterModel;
  name: string;
  paperWidth: 58 | 80;
  charsPerLine: number;
  dotsPerLine: number;
  supportsNativeQR: boolean;
  supportsCut: boolean;
  supportsDrawer: boolean;
  maxQRDataLength: number; // max bytes for native QR store command
  qrModuleSize: number; // default QR module size
  notes: string;
}

const PRINTER_PROFILES: Record<PrinterModel, PrinterProfile> = {
  "zj-8250": {
    model: "zj-8250",
    name: "ZJ-8250",
    paperWidth: 80,
    charsPerLine: 48,
    dotsPerLine: 576,
    supportsNativeQR: true,
    supportsCut: true,
    supportsDrawer: true,
    maxQRDataLength: 900,
    qrModuleSize: 6,
    notes: "Full ESC/POS support with native QR via GS(k)",
  },
  rp8030: {
    model: "rp8030",
    name: "RP8030",
    paperWidth: 80,
    charsPerLine: 48,
    dotsPerLine: 576,
    supportsNativeQR: false, // Many cheap 80mm printers don't support GS(k)
    supportsCut: true,
    supportsDrawer: true,
    maxQRDataLength: 0,
    qrModuleSize: 4,
    notes: "80mm USB thermal, ESC/POS. QR via raster bitmap fallback.",
  },
  z92: {
    model: "z92",
    name: "Z92 Android POS",
    paperWidth: 58,
    charsPerLine: 32,
    dotsPerLine: 384,
    supportsNativeQR: false, // Use raster QR (now powered by qrcode library)
    supportsCut: true, // Usually has a small cutter
    supportsDrawer: false, // No drawer port
    maxQRDataLength: 0,
    qrModuleSize: 4, // 58mm paper - auto-capped to fit printer width
    notes: "58mm Android POS terminal. Print via RawBT or vendor SDK.",
  },
  generic: {
    model: "generic",
    name: "Generic ESC/POS",
    paperWidth: 80,
    charsPerLine: 48,
    dotsPerLine: 576,
    supportsNativeQR: true, // Try native first
    supportsCut: true,
    supportsDrawer: true,
    maxQRDataLength: 900,
    qrModuleSize: 6,
    notes: "Generic profile, tries native QR first",
  },
};

/**
 * Get printer profile by model name
 */
export function getPrinterProfile(model: PrinterModel): PrinterProfile {
  return PRINTER_PROFILES[model] || PRINTER_PROFILES.generic;
}

/**
 * Auto-detect printer profile from paper width
 * Falls back to generic if no match
 */
export function detectProfile(paperWidth: 58 | 80, deviceName?: string): PrinterProfile {
  // Try to match by device name if provided
  if (deviceName) {
    const lower = deviceName.toLowerCase();
    if (lower.includes("z92") || lower.includes("zcs")) {
      return PRINTER_PROFILES.z92;
    }
    if (lower.includes("rp8030") || lower.includes("rp80")) {
      return PRINTER_PROFILES.rp8030;
    }
    if (lower.includes("zj-8250") || lower.includes("zj8250")) {
      return PRINTER_PROFILES["zj-8250"];
    }
  }

  // Fallback by paper width
  if (paperWidth === 58) {
    return PRINTER_PROFILES.z92;
  }

  return PRINTER_PROFILES.generic;
}

// ========== CHARACTER MAPPING ==========

// Transliteracija naših slova na ASCII. Termalni štampači u upotrebi NE podržavaju
// pouzdano CP852/CP1250 (izbacuju smeće), pa umjesto kodne strane prevodimo na
// obična slova — radi na SVAKOM štampaču. đ/Đ idu na "dj"/"Dj" (dvoslovno), pa je
// mapa string, ne bajt (vidi text() koji emituje sve bajtove stringa).
const CHAR_MAP: Record<number, string> = {
  0x010d: "c", // č
  0x0107: "c", // ć
  0x017e: "z", // ž
  0x0161: "s", // š
  0x0111: "dj", // đ
  0x010c: "C", // Č
  0x0106: "C", // Ć
  0x017d: "Z", // Ž
  0x0160: "S", // Š
  0x0110: "Dj", // Đ
};

// ========== QR CODE RASTER GENERATOR ==========

/**
 * Minimal QR code generator for ESC/POS raster bitmap output.
 * Generates QR code data matrix then converts to ESC/POS raster image bytes.
 * Uses GS v 0 (raster bit image) command which is widely supported.
 *
 * This is the fallback for printers that don't support GS ( k native QR.
 */
class QRRasterGenerator {
  /**
   * Generate QR code as ESC/POS raster image bytes.
   * Uses qrcode library → GS v 0 (raster bit image) command.
   * GS v 0 has 1:1 pixel aspect ratio — no stretching on any printer.
   * This replaces the old ESC * mode 0 which had 60 DPI horizontal vs 180 DPI vertical.
   */
  static generate(data: string, moduleSize: number = 4, maxWidthDots: number = 576): number[] {
    try {
      // 1. Generate QR data using qrcode library
      // ECC "M" (umjesto "L"): više redundanse → pouzdanije skeniranje sa
      // termalne trake (mrlje/blijed ispis). Modul ostaje isti (cap je
      // qrModuleSize), QR se samo malo poveća — što dodatno pomaže skeniranje.
      const qr = QRCodeLib.create(data, { errorCorrectionLevel: "M" });
      const qrSize = qr.modules.size;
      const margin = 4; // quiet zone u modulima (QR standard min. 4 — skeneri to traže)
      const totalModules = qrSize + margin * 2;

      // 2. Scale QR to fit paper - use ~80% of paper width max
      // (veći QR = krupniji moduli = lakše skeniranje, posebno za dugačak
      //  fiskalni verify URL koji ima visoku verziju/mnogo modula)
      const maxQRWidth = Math.floor(maxWidthDots * 0.8);
      const maxModuleFromPaper = Math.floor(maxQRWidth / totalModules);
      const actualModuleSize = Math.max(1, Math.min(moduleSize, maxModuleFromPaper));
      const imgPixels = totalModules * actualModuleSize;

      // Width must be multiple of 8 for byte alignment
      const imgWidthAligned = Math.ceil(imgPixels / 8) * 8;
      const bytesPerRow = imgWidthAligned / 8;

      const result: number[] = [];

      // Center the image: add left padding
      const leftPaddingDots = Math.floor((maxWidthDots - imgPixels) / 2);
      const leftPaddingBytes = Math.floor(leftPaddingDots / 8);
      const totalBytesPerRow = leftPaddingBytes + bytesPerRow;

      // GS v 0 m xL xH yL yH d1...dk
      // m = 0 (normal mode, 1:1 aspect ratio)
      // xL xH = bytes per row (little-endian)
      // yL yH = number of rows (little-endian)
      result.push(GS, 0x76, 0x30, 0);
      result.push(totalBytesPerRow & 0xff, (totalBytesPerRow >> 8) & 0xff);
      result.push(imgPixels & 0xff, (imgPixels >> 8) & 0xff);

      // Bitmap data: row by row, left to right, MSB first
      for (let y = 0; y < imgPixels; y++) {
        // Left padding bytes (blank)
        for (let p = 0; p < leftPaddingBytes; p++) {
          result.push(0x00);
        }

        // QR image data
        for (let byteX = 0; byteX < bytesPerRow; byteX++) {
          let byte = 0;
          for (let bit = 0; bit < 8; bit++) {
            const x = byteX * 8 + bit;
            if (x < imgPixels) {
              const qrX = Math.floor(x / actualModuleSize) - margin;
              const qrY = Math.floor(y / actualModuleSize) - margin;
              if (qrX >= 0 && qrX < qrSize && qrY >= 0 && qrY < qrSize) {
                if (qr.modules.data[qrY * qrSize + qrX]) {
                  byte |= 0x80 >> bit;
                }
              }
            }
          }
          result.push(byte);
        }
      }

      return result;
    } catch (e) {
      console.error("QR generation failed:", e);
      return [];
    }
  }
}

// ========== ESC/POS BUILDER ==========

export class ESCPOSBuilder {
  private data: number[] = [];
  private profile: PrinterProfile;

  constructor(profile?: PrinterProfile | 58 | 80) {
    if (typeof profile === "number") {
      // Legacy: pass paper width as number
      this.profile = detectProfile(profile);
    } else if (profile) {
      this.profile = profile;
    } else {
      this.profile = PRINTER_PROFILES.generic;
    }
    this.data.push(...CMD.INIT);
  }

  get width(): number {
    return this.profile.charsPerLine;
  }

  get paperWidth(): 58 | 80 {
    return this.profile.paperWidth;
  }

  getProfile(): PrinterProfile {
    return this.profile;
  }

  private text(str: string): this {
    for (let i = 0; i < str.length; i++) {
      const c = str.charCodeAt(i);
      const mapped = CHAR_MAP[c];
      if (mapped !== undefined) {
        // Transliteracija (npr. đ -> "dj") — emituj sve bajtove zamjene.
        for (let j = 0; j < mapped.length; j++) this.data.push(mapped.charCodeAt(j));
      } else {
        this.data.push(c > 127 ? 0x3f : c);
      }
    }
    return this;
  }

  left(): this {
    this.data.push(...CMD.ALIGN_LEFT);
    return this;
  }
  center(): this {
    this.data.push(...CMD.ALIGN_CENTER);
    return this;
  }
  right(): this {
    this.data.push(...CMD.ALIGN_RIGHT);
    return this;
  }
  bold(on = true): this {
    this.data.push(...(on ? CMD.BOLD_ON : CMD.BOLD_OFF));
    return this;
  }
  big(on = true): this {
    this.data.push(...(on ? CMD.DOUBLE_ON : CMD.DOUBLE_OFF));
    return this;
  }
  wide(on = true): this {
    this.data.push(...(on ? CMD.DOUBLE_WIDTH : CMD.DOUBLE_OFF));
    return this;
  }
  tall(on = true): this {
    this.data.push(...(on ? CMD.DOUBLE_HEIGHT : CMD.DOUBLE_OFF));
    return this;
  }
  small(): this {
    this.data.push(...CMD.FONT_B);
    return this;
  }
  normal(): this {
    this.data.push(...CMD.FONT_A);
    return this;
  }

  line(s: string): this {
    return this.text(s).nl();
  }
  nl(n = 1): this {
    for (let i = 0; i < n; i++) this.data.push(LF);
    return this;
  }
  feed(n: number): this {
    this.data.push(...CMD.FEED, n);
    return this;
  }
  hr(c = "-"): this {
    return this.line(c.repeat(this.width));
  }
  doubleLine(): this {
    return this.line("=".repeat(this.width));
  }

  row(l: string, r: string): this {
    const sp = this.width - l.length - r.length;
    return this.line(sp > 0 ? l + " ".repeat(sp) + r : l.slice(0, this.width - r.length - 1) + " " + r);
  }

  row3(l: string, m: string, r: string): this {
    const total = l.length + m.length + r.length;
    const spaces = this.width - total;
    const leftSpace = Math.floor(spaces / 2);
    const rightSpace = spaces - leftSpace;
    return this.line(l + " ".repeat(Math.max(leftSpace, 1)) + m + " ".repeat(Math.max(rightSpace, 1)) + r);
  }

  item(qty: number, name: string, price: number): this {
    const q = `${qty}x`;
    const p = `${price.toFixed(2)} EUR`;
    const max = this.width - q.length - p.length - 2;
    const n = name.length > max ? name.slice(0, max - 1) + "." : name;
    return this.row(`${q} ${n}`, p);
  }

  /**
   * Print QR code - automatically selects native or raster based on printer profile
   *
   * Native: GS ( k command (EPSON standard) - fast, small data
   * Raster: GS v 0 command with bitmap - universal compatibility
   */
  qrCode(data: string, moduleSize?: number): this {
    const size = moduleSize || this.profile.qrModuleSize;
    const dataBytes = new TextEncoder().encode(data);

    // Try native QR if printer supports it and data fits
    if (this.profile.supportsNativeQR && dataBytes.length <= this.profile.maxQRDataLength) {
      return this.qrNative(data, size);
    }

    // Fallback: raster bitmap QR
    return this.qrRaster(data, size);
  }

  /**
   * Force native QR code (GS ( k)
   * Use only if you know the printer supports it
   */
  qrNative(data: string, moduleSize: number = 6): this {
    const bytes = new TextEncoder().encode(data);
    const len = bytes.length;

    // Function 165: Select QR model (Model 2)
    this.data.push(GS, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00);

    // Function 167: Set module size (1-16)
    this.data.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, moduleSize);

    // Function 169: Set error correction level (L=48, M=49, Q=50, H=51)
    this.data.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x30);

    // Function 180: Store QR data
    const pL = (len + 3) % 256;
    const pH = Math.floor((len + 3) / 256);
    this.data.push(GS, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30);
    for (let i = 0; i < bytes.length; i++) {
      this.data.push(bytes[i]);
    }

    // Function 181: Print QR code
    this.data.push(GS, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30);

    return this;
  }

  /**
   * Print QR code as raster bitmap (GS v 0)
   * Universal fallback for printers without native QR support
   */
  qrRaster(data: string, moduleSize: number = 4): this {
    const rasterData = QRRasterGenerator.generate(data, moduleSize, this.profile.dotsPerLine);

    if (rasterData.length > 0) {
      // Raster se SAM centrira preko lijevog padding-a (računatog na punu širinu
      // papira). Zato poravnanje mora biti LIJEVO dok se slika emituje — inače
      // štampač DODATNO centrira već-centriranu sliku → QR pomjeren udesno.
      // Nakon slike vraćamo CENTAR jer ga svi pozivaoci očekuju za tekst ispod.
      this.data.push(...CMD.ALIGN_LEFT);
      this.data.push(...rasterData);
      this.data.push(...CMD.ALIGN_CENTER);
    } else {
      // If QR generation fails, print URL as text
      this.small()
        .line("QR: " + data.slice(0, this.width - 4))
        .normal();
    }

    return this;
  }

  /**
   * Štampa monohromatsku sliku (npr. logo) kao raster bitmap (GS v 0) —
   * univerzalno radi na svakom termalnom štampaču, isto kao QR.
   * `bits` je row-major niz dužine width*height: true = crna tačka (mastilo).
   * Slika se centrira na traci (kao i QR) preko lijevog padding-a.
   */
  imageRaster(image: { width: number; height: number; bits: boolean[] }): this {
    const { width, height, bits } = image;
    if (!width || !height || bits.length < width * height) return this;

    const bytesPerRow = Math.ceil(width / 8);
    const imgWidthDots = bytesPerRow * 8;
    const paperDots = this.profile.dotsPerLine;
    const leftPaddingDots = Math.max(0, Math.floor((paperDots - imgWidthDots) / 2));
    const leftPaddingBytes = Math.floor(leftPaddingDots / 8);
    const totalBytesPerRow = leftPaddingBytes + bytesPerRow;

    // Poravnanje LIJEVO dok traje slika (padding sam centrira) → vrati CENTAR.
    this.data.push(...CMD.ALIGN_LEFT);
    // GS v 0 m xL xH yL yH d1..dk
    this.data.push(GS, 0x76, 0x30, 0);
    this.data.push(totalBytesPerRow & 0xff, (totalBytesPerRow >> 8) & 0xff);
    this.data.push(height & 0xff, (height >> 8) & 0xff);
    for (let y = 0; y < height; y++) {
      for (let p = 0; p < leftPaddingBytes; p++) this.data.push(0x00);
      for (let bx = 0; bx < bytesPerRow; bx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = bx * 8 + bit;
          if (x < width && bits[y * width + x]) byte |= 0x80 >> bit;
        }
        this.data.push(byte);
      }
    }
    this.data.push(...CMD.ALIGN_CENTER);
    return this;
  }

  /**
   * Raw bytes for custom commands
   */
  raw(bytes: number[]): this {
    this.data.push(...bytes);
    return this;
  }

  cut(): this {
    if (this.profile.supportsCut) {
      this.feed(3);
      this.data.push(...CMD.CUT);
    } else {
      this.feed(5); // Extra feed if no cutter
    }
    return this;
  }

  partialCut(): this {
    if (this.profile.supportsCut) {
      this.feed(3);
      this.data.push(...CMD.PARTIAL_CUT);
    } else {
      this.feed(5);
    }
    return this;
  }

  openDrawer(): this {
    if (this.profile.supportsDrawer) {
      this.data.push(...CMD.DRAWER_OPEN);
    }
    return this;
  }

  build(): Uint8Array {
    return new Uint8Array(this.data);
  }
}
// ========== PUBLIC API ==========

/**
 * Build a test page - auto-adapts to printer profile
 */
export function buildTestPage(paperWidthOrProfile: 58 | 80 | PrinterProfile = 80): Uint8Array {
  const profile = typeof paperWidthOrProfile === "number" ? detectProfile(paperWidthOrProfile) : paperWidthOrProfile;

  const testUrl =
    "https://efitest.tax.gov.me/ic/#/verify?iic=TEST&tin=12345678&crtd=2026-01-26T20:00:00%2B01:00&ord=1&bu=test&cr=test&sw=test&prc=1.00";

  const b = new ESCPOSBuilder(profile);

  b.center()
    .big()
    .line("TEST ISPIS")
    .big(false)
    .nl()
    .line("POS Terminal")
    .line(`Model: ${profile.name}`)
    .line(`${formatInPodgorica().dateStr} ${formatInPodgorica().timeStr}`)
    .hr()
    .left()
    .line(`Sirina: ${profile.paperWidth}mm`)
    .line(`Karakteri: ${profile.charsPerLine} po liniji`)
    .line(`QR metod: ${profile.supportsNativeQR ? "Native GS(k)" : "Raster bitmap"}`)
    .hr()
    .line("ABCDEFGHIJKLMNOPQRSTUVWXYZ")
    .line("abcdefghijklmnopqrstuvwxyz")
    .line("0123456789")
    .line("Cczsd CCZSD (latinica)")
    .hr()
    .center()
    .line("QR Code Test:")
    .qrCode(testUrl)
    .nl()
    .small()
    .line("Skeniraj QR kod iznad")
    .normal()
    .nl()
    .line("Printer radi ispravno!")
    .nl()
    .cut();

  return b.build();
}

/**
 * Generate Montenegro EFI verification QR code URL
 * Per EFI v5 specification
 */
export function generateVerificationURL(
  iic: string,
  tin: string,
  dateTime: Date,
  invoiceOrdNum: number,
  businessUnitCode: string,
  tcrCode: string,
  softwareCode: string,
  totalPrice: number,
  isProduction: boolean = false,
): string {
  const baseUrl = isProduction ? "https://mapr.tax.gov.me/ic/#/verify" : "https://efitest.tax.gov.me/ic/#/verify";

  // UVIJEK formatiraj u Europe/Podgorica (CET/CEST) — ne zavisi od TZ uređaja
  const crtd = formatInPodgorica(dateTime).isoWithOffset;

  const params = new URLSearchParams({
    iic: iic,
    tin: tin,
    crtd: crtd,
    ord: invoiceOrdNum.toString(),
    bu: businessUnitCode,
    cr: tcrCode,
    sw: softwareCode,
    prc: totalPrice.toFixed(2),
  });

  return `${baseUrl}?${params.toString()}`;
}

// ========== FISKALNI RAČUN ORDINACIJE (Crna Gora) ==========

export interface StavkaRacuna {
  naziv: string;
  kolicina: number;
  /** Jedinična cijena sa PDV-om, kako je poslata na fiskalizaciju. */
  cijenaSaPdv: number;
  pdvStopa: number;
}

export interface FiskalniRacun {
  firma: {
    naziv: string;
    adresa?: string;
    grad?: string;
    pib: string;
    pj: string;
    enu: string;
    softver: string;
    operater: string;
  };
  /** Broj računa iz CIS-a (npr. "pj/12/2026/enu"). */
  broj: string;
  iic: string;
  fic?: string;
  /** Verifikacioni URL iz fiskalizacije; bez njega se sastavlja iz podataka računa. */
  qrUrl?: string;
  datum: Date;
  stavke: StavkaRacuna[];
  nacinPlacanja: "BANKNOTE" | "CARD";
  /** Ukupno kako ga je vratila fiskalizacija; bez njega se računa iz stavki. */
  ukupno?: { bezPdv: number; pdv: number; ukupno: number };
  ljekar?: string;
  /** Ponovna štampa iz arhive: na papiru piše KOPIJA. */
  kopija?: boolean;
  /** false = račun iz probnog okruženja Poreske (efitest), nije pravi fiskalni račun. */
  produkcija: boolean;
}

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const eur = (n: number) => `${n.toFixed(2)} EUR`;

/** PDV po stopama iz cijena sa PDV-om. */
function obracunPdv(stavke: StavkaRacuna[]) {
  const po = new Map<number, number>();
  for (const s of stavke) po.set(s.pdvStopa, (po.get(s.pdvStopa) || 0) + s.cijenaSaPdv * s.kolicina);
  return [...po.entries()].sort((a, b) => b[0] - a[0]).map(([stopa, bruto]) => {
    const osnovica = r2(bruto / (1 + stopa / 100));
    return { stopa, osnovica, pdv: r2(bruto - osnovica), bruto: r2(bruto) };
  });
}

/** Fiskalni račun za 80 mm (ili 58 mm) termalni štampač, sa verifikacionim QR kodom. */
export function napraviFiskalniRacun(r: FiskalniRacun, sirina: 58 | 80 = 80): Uint8Array {
  const b = new ESCPOSBuilder(detectProfile(sirina));
  const pg = formatInPodgorica(r.datum);
  const pdv = obracunPdv(r.stavke);
  const ukupno = r.ukupno?.ukupno ?? r2(pdv.reduce((s, x) => s + x.bruto, 0));

  b.center().bold().big().line(r.firma.naziv).big(false).bold(false);
  if (r.firma.adresa) b.line(r.firma.adresa);
  if (r.firma.grad && r.firma.grad !== r.firma.adresa) b.line(r.firma.grad);
  b.line(`PIB: ${r.firma.pib}`)
    .small()
    .line(`PJ: ${r.firma.pj}`)
    .line(`ENU: ${r.firma.enu}`)
    .line(`Softver: ${r.firma.softver}`)
    .normal()
    .doubleLine();

  b.bold().big().line("FISKALNI RACUN").big(false).bold(false);
  if (!r.produkcija) b.small().line("PROBNO OKRUZENJE - NIJE FISKALNI RACUN").normal();
  b.nl()
    .line(`Broj: ${r.broj}`)
    .line(`Datum: ${pg.dateStr}  Vrijeme: ${pg.timeStr}`)
    .small()
    .line(`Operater: ${r.firma.operater}`)
    .normal();
  if (r.ljekar) b.line(`Ljekar: ${r.ljekar}`);

  if (r.kopija) {
    b.nl().bold().big().line("*** KOPIJA ***").big(false).small().line("(duplikat - nije za placanje)").normal();
  }

  b.hr().left();
  for (const s of r.stavke) {
    b.bold().line(s.naziv).bold(false);
    b.row(`  ${s.kolicina} x ${s.cijenaSaPdv.toFixed(2)}`, eur(r2(s.cijenaSaPdv * s.kolicina)));
  }
  b.hr();

  b.bold().line("OBRACUN PDV:").bold(false);
  for (const x of pdv) {
    if (x.stopa > 0) {
      b.row(`Osnovica (${x.stopa}%):`, eur(x.osnovica));
      b.row(`PDV (${x.stopa}%):`, eur(x.pdv));
    } else {
      b.row("Oslobodjeno PDV:", eur(x.osnovica));
    }
  }
  b.hr().row("Nacin placanja:", r.nacinPlacanja === "CARD" ? "KARTICA" : "GOTOVINA");

  b.doubleLine().center().bold().big().line(`UKUPNO: ${eur(ukupno)}`).big(false).bold(false).doubleLine();

  b.small().line(`IKOF: ${r.iic}`);
  if (r.fic) b.line(`JIKR: ${r.fic}`);
  b.normal();

  const ord = Number(r.broj.split("/")[1]) || 0;
  const qr = r.qrUrl || generateVerificationURL(
    r.iic, r.firma.pib, r.datum, ord, r.firma.pj, r.firma.enu, r.firma.softver, ukupno, r.produkcija,
  );
  b.nl().qrCode(qr).nl().small().line("Skenirajte za verifikaciju").normal().hr();

  b.nl().line("Hvala na povjerenju!");
  if (r.kopija) b.nl().bold().line("*** KOPIJA RACUNA ***").bold(false);
  b.nl().cut();
  return b.build();
}
