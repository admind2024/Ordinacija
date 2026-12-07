import { supabase } from './supabase';

/**
 * MOA Fiscal Service
 * Poziva ConcertPOS fiscalize edge function za EFI fiskalizaciju
 */

const CONCERTPOS_URL = 'https://psqxprqpazfpkqyuijcd.supabase.co';
const CONCERTPOS_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBzcXhwcnFwYXpmcGtxeXVpamNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Njk0NDE0OTIsImV4cCI6MjA4NTAxNzQ5Mn0.5SB2KqOQzlk1V6wIzjMd1kwE3MngrTAVU19mKvVcbVc';

// Teconio testni podaci
const TECONIO_CONFIG = {
  sellerTIN: '03627357',
  sellerName: 'TECONIA MONTENEGRO DOO',
  businessUnitCode: 'zq333zc597',
  businessUnitAddress: 'Podgorica',
  businessUnitTown: 'Podgorica',
  tcrCode: 'rc621rr268',
  softwareCode: 'lm441kt072',
  operatorCode: 'ah031cl261',
  pfxBase64: '', // ucitava se iz localStorage ili Teconio tenanta
  pfxPassword: 'ktzrfdmudx',
  isProduction: false,
};

// localStorage key za certifikat
const LS_PFX_KEY = 'moa_fiscal_pfx_base64';
const LS_FISCAL_CONFIG = 'moa_fiscal_config';

export interface FiscalItem {
  name: string;
  code?: string;
  unit: string;
  quantity: number;
  unitPriceWithVAT: number;
  vatRate: number; // 0, 7, 21
  rebatePercent?: number;
}

export interface FiscalPayment {
  method: 'BANKNOTE' | 'CARD' | 'COMPANY';
  amount: number;
}

export interface FiscalResult {
  success: boolean;
  iic?: string;
  fic?: string;
  qrCodeUrl?: string;
  invoiceNumber?: string;
  totals?: {
    totalWithoutVAT: number;
    totalVAT: number;
    totalPrice: number;
  };
  error?: string;
  /** Gotov termalni račun od Dinera (ESC/POS, base64) — štampa se takav kakav je. */
  escposBase64?: string;
  /** Račun je otišao offline po pravilu kase; Dinero ga naknadno fiskalizuje. */
  naCekanju?: boolean;
  /** Račun iz test okruženja poreske (testni ključ). */
  probno?: boolean;
}

export interface FiscalConfig {
  sellerTIN: string;
  sellerName: string;
  businessUnitCode: string;
  businessUnitAddress: string;
  businessUnitTown: string;
  tcrCode: string;
  softwareCode: string;
  operatorCode: string;
  pfxPassword: string;
  isProduction: boolean;
}

/**
 * Sacuvaj P12 certifikat u localStorage
 */
export function saveCertificate(base64: string): void {
  localStorage.setItem(LS_PFX_KEY, base64);
}

/**
 * Ucitaj P12 certifikat iz localStorage
 */
export function loadCertificate(): string {
  return localStorage.getItem(LS_PFX_KEY) || '';
}

/**
 * Da li je certifikat ucitan
 */
export function hasCertificate(): boolean {
  return !!loadCertificate();
}

/**
 * Sacuvaj fiscal config
 */
export function saveFiscalConfig(config: Partial<FiscalConfig>): void {
  const existing = loadFiscalConfig();
  localStorage.setItem(LS_FISCAL_CONFIG, JSON.stringify({ ...existing, ...config }));
}

/**
 * Ucitaj fiscal config (sa Teconio defaultima)
 */
export function loadFiscalConfig(): FiscalConfig {
  try {
    const raw = localStorage.getItem(LS_FISCAL_CONFIG);
    if (raw) {
      return { ...TECONIO_CONFIG, ...JSON.parse(raw) };
    }
  } catch { /* ignore */ }
  return TECONIO_CONFIG;
}

/**
 * Konvertuj File u base64
 */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Greska pri citanju fajla'));
    reader.readAsDataURL(file);
  });
}


/**
 * ZASTARJELO: certifikat je sada samo na serveru (Dinero CG API), pa se ovo vise ne zove pri naplati.
 * Dohvati Teconio test certifikat iz ConcertPOS baze (ako nema lokalno)
 */
export async function loadTeconioCertificate(): Promise<boolean> {
  if (hasCertificate()) return true;
  try {
    const res = await fetch(
      `${CONCERTPOS_URL}/rest/v1/tenants?select=pfx_base64&tin=eq.03627357&limit=1`,
      {
        headers: {
          apikey: CONCERTPOS_KEY,
          Authorization: `Bearer ${CONCERTPOS_KEY}`,
        },
      }
    );
    if (res.ok) {
      const data = await res.json();
      if (data[0]?.pfx_base64) {
        saveCertificate(data[0].pfx_base64);
        return true;
      }
    }
  } catch { /* ignore */ }
  return false;
}

/**
 * Fiskalizuj racun pri naplati — preko edge funkcije moa-racun-fiskalizuj (Dinero CG API v1).
 * Certifikat i podaci firme su na serveru; ovdje idu samo stavke i nacin placanja.
 * `unitPriceWithVAT` je puna cijena bez popusta, popust ide kroz `rebatePercent`.
 * `externalId` je id naplate: ponovljen poziv sa istim id-om vraca isti racun, nikad drugi.
 */
export async function fiscalizeInvoice(
  items: FiscalItem[],
  payments: FiscalPayment[],
  externalId: string = crypto.randomUUID(),
): Promise<FiscalResult> {
  try {
    const { data, error } = await supabase.functions.invoke('moa-racun-fiskalizuj', {
      body: {
        externalId,
        metoda: payments[0]?.method === 'CARD' ? 'kartica' : 'gotovina',
        stavke: items.map((i) => ({ naziv: i.name, cijena: i.unitPriceWithVAT, kolicina: i.quantity, popust: i.rebatePercent || 0 })),
      },
    });
    if (error) return { success: false, error: `Fiskalni servis nije dostupan (${error.message}).` };
    if (!data?.ok) return { success: false, error: data?.greska || 'Fiskalizacija nije uspjela' };
    const r = data.racun;
    return {
      success: true,
      iic: r.iic,
      fic: r.fic || undefined,
      qrCodeUrl: r.qrUrl,
      invoiceNumber: r.invoiceNumber,
      totals: r.totals,
      escposBase64: data.escposBase64 || undefined,
      naCekanju: r.status === 'pending',
      probno: !!r.probno,
    };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Greska pri fiskalizaciji' };
  }
}
