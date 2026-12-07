// src/contexts/PrinterContext.tsx — preneseno iz biletarnice (e-tickets-sale-station)
// ═══════════════════════════════════════════════════════════════════════════
// Povezivanje termalnog 80mm POS štampača — tri kanala (kao concertpos):
//   • WebUSB     — USB štampač direktno iz Chrome/Edge (desktop)
//   • Bluetooth  — Web Bluetooth (BLE) štampač
//   • Bridge     — mrežni/IP štampač preko ConcertPOS Bridge-a (localhost:9100)
// Samostalno: konfiguracija u localStorage (bez DB), bez Capacitor/multi-station.
// Logika USB/BLE konekcije portovana iz concertpos PrinterContext-a.
//
// ODRŽAVANJE VEZE (USB se "uspava"):
// USB štampač koji dugo miruje OS uspava (autosuspend), a WebUSB veza tad pukne
// bez ijednog događaja — `usbDevice.isConnected` ostane `true`, kasirke kucaju
// dalje, a `transferOut` puca u prazno. Zato:
//   1) heartbeat na svakih HEARTBEAT_MS šalje "ESC = 1" (ništa ne štampa) —
//      drži uređaj budnim i odmah otkriva pucanje veze,
//   2) `ensureUsbAlive` prije svake štampe provjeri i po potrebi TIHO ponovo
//      preuzme isti uređaj (VID/PID iz localStorage),
//   3) navigator.usb connect/disconnect + povratak fokusa na tab pokreću isto,
//   4) ako veza ipak pukne, `lastError` nosi jasnu poruku umjesto tihog neuspjeha.
// ═══════════════════════════════════════════════════════════════════════════

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  pickBridgePrinters, selectableBridgePrinters, toBridgeTarget,
  type BridgePrinter, type BridgeTarget,
} from "../lib/bridgePrinters";

export type PrintMethod = "webusb" | "bluetooth" | "bridge" | null;

export interface USBPrinterDevice {
  device: any;
  name: string;
  vendorId: number;
  productId: number;
  interfaceNumber: number;
  endpointNumber: number;
  isConnected: boolean;
}

export interface BLEPrinterDevice {
  server: any;
  characteristic: any;
  name: string;
  isConnected: boolean;
}

// Mrežni/IP štampač preko Bridge-a; ili Windows spooler po imenu
export interface BridgeConfig {
  station: string;        // npr. "receipt"
  ipAddress?: string;     // mrežni printer IP
  port?: number;          // TCP port (default 9100)
  windowsPrinter?: string; // ime Windows štampača (spooler)
  windowsUsbDevice?: string; // priključen USB štampač (usbprint) — id iz Bridge liste
  displayName?: string;     // ime za prikaz kasiru
  /** Rezervne mete: Bridge ih proba redom ako prva baci grešku. */
  fallbacks?: BridgeTarget[];
  /** true = kasa ga je sama izabrala (nije ručni izbor). */
  auto?: boolean;
  paperWidth: 58 | 80;
}

export interface PrinterContextType {
  method: PrintMethod;
  usbDevice: USBPrinterDevice | null;
  bleDevice: BLEPrinterDevice | null;
  bridgeConfig: BridgeConfig | null;
  bridgeAvailable: boolean;
  /** Štampači koje Bridge vidi na ovom računaru (prazno dok Bridge ne odgovori). */
  bridgePrinters: BridgePrinter[];
  isConnecting: boolean;
  isPrinting: boolean;
  isConnected: boolean;
  /** Veza je pukla i u toku je tihi pokušaj ponovnog preuzimanja štampača. */
  isReconnecting: boolean;
  /** Razlog posljednjeg neuspjeha (za prikaz kasiru); `null` kad je sve uredu. */
  lastError: string | null;
  // konekcija
  connectUsb: () => Promise<boolean>;
  connectBluetooth: () => Promise<boolean>;
  checkBridge: () => Promise<boolean>;
  saveBridgeConfig: (cfg: BridgeConfig) => void;
  /** Ponovo pitaj Bridge za listu štampača; ako ništa nije povezano, spoji se sam. */
  refreshBridge: () => Promise<boolean>;
  /** Kasir je izabrao štampač sa Bridge liste. */
  selectBridgePrinter: (p: BridgePrinter) => void;
  disconnect: () => Promise<void>;
  /** Probudi štampač i po potrebi obnovi vezu. `true` = spreman za štampu. */
  ensureReady: () => Promise<boolean>;
  // štampa
  print: (data: Uint8Array) => Promise<boolean>;
}

const PrinterContext = createContext<PrinterContextType | null>(null);

// ── Konstante (iz concertpos) ────────────────────────────────────────────────
const KNOWN_PRINTER_VENDORS = [
  { vendorId: 0x04b8 }, { vendorId: 0x0519 }, { vendorId: 0x0dd4 }, { vendorId: 0x0483 },
  { vendorId: 0x1504 }, { vendorId: 0x6868 }, { vendorId: 0x0525 }, { vendorId: 0x1a86 },
  { vendorId: 0x0fe6 }, { vendorId: 0x4070 },
];
const BLE_PRINTER_SERVICES = [
  "e7810a71-73ae-499d-8c15-faa9aef0c3f2",
  "49535343-fe7d-4ae5-8fa9-9fafd205e455",
  "0000ff00-0000-1000-8000-00805f9b34fb",
  "000018f0-0000-1000-8000-00805f9b34fb",
];
const BLE_WRITE_CHARACTERISTICS = [
  "bef8d6c9-9c21-4c9e-b632-bd58c1009f9f",
  "49535343-8841-43f4-a8d4-ecbe34729bb3",
  "0000ff02-0000-1000-8000-00805f9b34fb",
];
const BRIDGE_URL = "http://127.0.0.1:9100";
// Stanica pod kojom ordinacija drži svoj štampač u Bridge-u. Zasebno ime da se ne
// sudari sa stanicama ConcertPOS-a ("receipt", "kitchen"…) na istom računaru.
const BRIDGE_STATION = "ordinacija";
// Bridge postoji samo za Windows — na drugim sistemima ga ne tražimo sami.
const IS_WINDOWS = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
// Dok ništa nije povezano, koliko često provjeravamo da li se Bridge pojavio.
const BRIDGE_PROBE_MS = 30_000;

// ESC = 1 — "izaberi štampač kao aktivan uređaj". Ne troši papir i ne mijenja
// podešavanja, pa je bezbjedan kao heartbeat i kao buđenje prije štampe.
const WAKE_BYTES = new Uint8Array([0x1b, 0x3d, 0x01]);
// Koliko često držimo USB budnim. Kraće od tipičnog OS autosuspend-a (~30s+).
const HEARTBEAT_MS = 20_000;
// Koliko puta pokušavamo da PODIGNEMO vezu prije nego pošaljemo podatke.
const CONNECT_ATTEMPTS = 3;

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

const LS = {
  method: "printer-method",
  usbVid: "printer-usb-vid",
  usbPid: "printer-usb-pid",
  btName: "printer-bt-name",
  bridge: "printer-bridge-config",
  // Kasir je kliknuo "Odspoji" — ne spajaj se sam dok on ponovo ne izabere.
  bridgeAutoOff: "printer-bridge-auto-off",
};

function uint8ToBase64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

export function isUsbBusyError(error: any): boolean {
  const msg = String(error?.message || error || "").toLowerCase();
  return msg.includes("claim") || msg.includes("busy") || msg.includes("access");
}

/**
 * Windows drži USB štampač svojim drajverom (usbprint) → Chrome na `open()`
 * baca SecurityError "Access denied". Ponovni pokušaj tu ne pomaže: izlaz je
 * ConcertPOS Bridge (štampa kroz Windows spooler) ili WinUSB drajver.
 */
export function isUsbBlockedByWindowsDriver(error: any): boolean {
  if (typeof navigator === "undefined" || !/Windows/i.test(navigator.userAgent)) return false;
  const msg = String(error?.message || error || "").toLowerCase();
  return error?.name === "SecurityError" || msg.includes("access denied");
}

export function PrinterProvider({ children }: { children: ReactNode }) {
  const [method, setMethod] = useState<PrintMethod>(null);
  const [usbDevice, setUsbDevice] = useState<USBPrinterDevice | null>(null);
  const [bleDevice, setBleDevice] = useState<BLEPrinterDevice | null>(null);
  const [bridgeConfig, setBridgeConfig] = useState<BridgeConfig | null>(null);
  const [bridgeAvailable, setBridgeAvailable] = useState(false);
  const [bridgePrinters, setBridgePrinters] = useState<BridgePrinter[]>([]);
  const [isConnecting, setIsConnecting] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const lock = useRef(false);
  const lastUsbErrRef = useRef<any>(null); // zadnja greška iz connectToDevice (za jasnu poruku)
  // refreshBridge je definisan niže (zavisi od checkBridge) — connectUsb ga zove kroz ref.
  const refreshBridgeRef = useRef<() => Promise<boolean>>(async () => false);

  // Heartbeat i USB event listeneri žive van React render ciklusa — čitaju
  // stanje iz ref-ova da ne bi radili nad zastarjelim closure-om.
  const usbRef = useRef<USBPrinterDevice | null>(null);
  const methodRef = useRef<PrintMethod>(null);
  const printingRef = useRef(false);
  const bleRawRef = useRef<any>(null);

  const applyUsbDevice = useCallback((p: USBPrinterDevice | null) => {
    usbRef.current = p;
    setUsbDevice(p);
  }, []);

  useEffect(() => { methodRef.current = method; }, [method]);
  useEffect(() => { printingRef.current = isPrinting; }, [isPrinting]);

  // ── WebUSB: nađi bulk OUT endpoint, claim (class 7 prvo, pa vendor) ──────────
  const findPrinterInterfaces = (usb: any) => {
    const out: Array<{ interfaceNumber: number; endpointNumber: number; interfaceClass: number }> = [];
    if (!usb.configuration) return out;
    for (const iface of usb.configuration.interfaces) {
      for (const alt of iface.alternates) {
        for (const ep of alt.endpoints) {
          if (ep.direction === "out" && ep.type === "bulk") {
            out.push({ interfaceNumber: iface.interfaceNumber, endpointNumber: ep.endpointNumber, interfaceClass: alt.interfaceClass });
            break;
          }
        }
      }
    }
    const rank = (c: number) => (c === 7 ? 0 : c === 255 ? 1 : 2);
    out.sort((a, b) => rank(a.interfaceClass) - rank(b.interfaceClass));
    return out;
  };

  const connectToDevice = useCallback(async (usb: any, silent = false): Promise<USBPrinterDevice | null> => {
    let lastErr: any = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (usb.opened) {
          try {
            if (usb.configuration) for (const i of usb.configuration.interfaces) { try { await usb.releaseInterface(i.interfaceNumber); } catch { /* */ } }
            await usb.close();
            await delay(200);
          } catch { /* */ }
        }
        await usb.open();
        if (usb.configuration === null) await usb.selectConfiguration(1);
        if (attempt === 1 && typeof usb.reset === "function") { try { await usb.reset(); } catch { /* */ } }

        const candidates = findPrinterInterfaces(usb);
        if (!candidates.length) throw new Error("Nije nađen printer endpoint");
        let claimed: { interfaceNumber: number; endpointNumber: number } | null = null;
        let claimErr: any = null;
        for (const c of candidates) {
          try { try { await usb.releaseInterface(c.interfaceNumber); } catch { /* */ } await usb.claimInterface(c.interfaceNumber); claimed = c; break; }
          catch (e) { claimErr = e; }
        }
        if (!claimed) throw claimErr || new Error("Ne mogu da preuzmem interfejs (zauzet)");

        return {
          device: usb, name: usb.productName || "USB Printer", vendorId: usb.vendorId, productId: usb.productId,
          isConnected: true, interfaceNumber: claimed.interfaceNumber, endpointNumber: claimed.endpointNumber,
        };
      } catch (e: any) {
        lastErr = e;
        try { if (usb.opened) await usb.close(); } catch { /* */ }
        if (isUsbBusyError(e) && attempt === 0) { await delay(1500); continue; }
        break;
      }
    }
    lastUsbErrRef.current = lastErr;
    if (!silent) console.error("USB connect greška:", lastErr);
    return null;
  }, []);

  const connectUsb = useCallback(async (): Promise<boolean> => {
    const usb = (navigator as any).usb;
    if (!usb) { setLastError("WebUSB nije podržan — koristi Chrome ili Edge."); return false; }
    if (lock.current) return false;
    lock.current = true;
    setIsConnecting(true);
    try {
      let dev: any = null;
      try {
        dev = await usb.requestDevice({ filters: [...KNOWN_PRINTER_VENDORS, { classCode: 7 }, { classCode: 255 }] });
      } catch (e: any) {
        if (e?.name === "NotFoundError") { try { dev = await usb.requestDevice({ filters: [] }); } catch (e2: any) { if (e2?.name !== "NotFoundError") throw e2; } }
        else throw e;
      }
      if (!dev) return false;
      const printer = await connectToDevice(dev);
      if (printer) {
        applyUsbDevice(printer); setMethod("webusb"); setLastError(null);
        localStorage.setItem(LS.method, "webusb");
        localStorage.setItem(LS.usbVid, String(dev.vendorId));
        localStorage.setItem(LS.usbPid, String(dev.productId));
        return true;
      }
      // Windows drži USB → probaj odmah preko Bridge-a, bez dodatnih klikova.
      if (isUsbBlockedByWindowsDriver(lastUsbErrRef.current)) {
        localStorage.removeItem(LS.bridgeAutoOff);
        await refreshBridgeRef.current();
        if (methodRef.current === "bridge") return true;
      }
      setLastError(isUsbBlockedByWindowsDriver(lastUsbErrRef.current)
        ? "Windows ne dozvoljava browseru da otvori ovaj štampač preko USB-a. Instaliraj ConcertPOS Bridge (Podešavanja → Štampač) i aplikacija će se sama spojiti. Ako je aplikacija otvorena u još jednom tabu, prvo ga zatvori."
        : "Ne mogu da preuzmem USB štampač — zatvori druge programe koji ga koriste i pokušaj ponovo.");
      return false;
    } catch (e) {
      console.error("connectUsb:", e);
      setLastError("Povezivanje USB štampača nije uspjelo.");
      return false;
    }
    finally { setIsConnecting(false); lock.current = false; }
  }, [connectToDevice, applyUsbDevice]);

  // Isti uređaj iz ranije sesije — browser ga pamti, pa ne treba novi klik korisnika.
  const findSavedUsbDevice = useCallback(async (): Promise<any | null> => {
    const usb = (navigator as any).usb;
    if (!usb) return null;
    const vid = Number(localStorage.getItem(LS.usbVid));
    const pid = Number(localStorage.getItem(LS.usbPid));
    try {
      const devs = await usb.getDevices();
      if (!devs?.length) return null;
      return devs.find((d: any) => d.vendorId === vid && d.productId === pid) || devs[0];
    } catch { return null; }
  }, []);

  /**
   * Vrati živ USB uređaj — ako je trenutni pao (autosuspend, izvučen kabl,
   * drugi tab preuzeo interfejs), tiho ga preuzmi ponovo.
   */
  const ensureUsbAlive = useCallback(async (silent = true): Promise<USBPrinterDevice | null> => {
    const usb = (navigator as any).usb;
    if (!usb) return null;

    const current = usbRef.current;
    if (current?.device?.opened) {
      try {
        const devs = await usb.getDevices();
        const stillThere = devs?.some(
          (d: any) => d.vendorId === current.vendorId && d.productId === current.productId,
        );
        if (stillThere) return current;
      } catch { /* padamo na ponovno preuzimanje */ }
    }

    const dev = await findSavedUsbDevice();
    if (!dev) { applyUsbDevice(null); return null; }

    // Bez petlje ovdje — `connectToDevice` već ponavlja sa backoff-om kad je
    // interfejs zauzet. Pozivalac (printViaUSB) pokušava još par puta.
    setIsReconnecting(true);
    try {
      const printer = await connectToDevice(dev, silent);
      applyUsbDevice(printer);
      return printer;
    } finally { setIsReconnecting(false); }
  }, [connectToDevice, findSavedUsbDevice, applyUsbDevice]);

  const writeUsb = useCallback(async (dev: USBPrinterDevice, data: Uint8Array) => {
    const chunk = 64;
    for (let i = 0; i < data.length; i += chunk) {
      const slice = data.slice(i, Math.min(i + chunk, data.length));
      const res = await dev.device.transferOut(dev.endpointNumber, slice);
      if (res.status !== "ok") throw new Error(`USB transfer: ${res.status}`);
    }
  }, []);

  const printViaUSB = useCallback(async (data: Uint8Array): Promise<boolean> => {
    // Faza 1: obezbijedi ŽIVU vezu. Ovdje se smije ponavljati koliko treba —
    // ni jedan bajt računa još nije poslat, pa nema rizika od duple štampe.
    let dev: USBPrinterDevice | null = null;
    for (let attempt = 0; attempt < CONNECT_ATTEMPTS; attempt++) {
      const candidate = await ensureUsbAlive(true);
      if (candidate) {
        try {
          await writeUsb(candidate, WAKE_BYTES); // probudi iz autosuspend-a
          dev = candidate;
          break;
        } catch {
          // Veza je bila mrtva iako je izgledala otvoreno → obori je i probaj opet.
          try { if (candidate.device?.opened) await candidate.device.close(); } catch { /* */ }
          applyUsbDevice(null);
        }
      }
      await delay(400);
    }
    if (!dev) {
      throw new Error("Štampač se ne javlja — provjeri da li je uključen i kabl priključen.");
    }

    // Faza 2: pravi podaci. Ovdje NEMA automatskog ponavljanja — dio računa je
    // možda već izašao, pa bi retry značio duplu štampu. Kasir odlučuje.
    try {
      await writeUsb(dev, data);
      return true;
    } catch (e) {
      try { if (dev.device?.opened) await dev.device.close(); } catch { /* */ }
      applyUsbDevice(null);
      console.error("USB štampa prekinuta:", e);
      throw new Error("Veza sa štampačem je pukla usred štampe — provjeri traku i štampaj ponovo.");
    }
  }, [ensureUsbAlive, writeUsb, applyUsbDevice]);

  // ── Web Bluetooth ────────────────────────────────────────────────────────────
  // Iz sirovog BT uređaja izvuci GATT server + karakteristiku za pisanje.
  const openBleDevice = useCallback(async (dev: any): Promise<BLEPrinterDevice | null> => {
    const server = await dev.gatt.connect();
    let writeChar: any = null;
    for (const su of BLE_PRINTER_SERVICES) {
      try {
        const svc = await server.getPrimaryService(su);
        for (const cu of BLE_WRITE_CHARACTERISTICS) { try { writeChar = await svc.getCharacteristic(cu); if (writeChar) break; } catch { /* */ } }
        if (!writeChar) { const cs = await svc.getCharacteristics(); for (const c of cs) { if (c.properties.write || c.properties.writeWithoutResponse) { writeChar = c; break; } } }
        if (writeChar) break;
      } catch { /* */ }
    }
    if (!writeChar) { server.disconnect(); return null; }
    return { server, characteristic: writeChar, name: dev.name || "BLE Printer", isConnected: true };
  }, []);

  const connectBluetooth = useCallback(async (): Promise<boolean> => {
    const bt = (navigator as any).bluetooth;
    if (!bt) { setLastError("Web Bluetooth nije podržan na ovom uređaju."); return false; }
    if (lock.current) return false;
    lock.current = true;
    setIsConnecting(true);
    try {
      const dev = await bt.requestDevice({ filters: BLE_PRINTER_SERVICES.map((s) => ({ services: [s] })), optionalServices: BLE_PRINTER_SERVICES })
        .catch(() => bt.requestDevice({ acceptAllDevices: true, optionalServices: BLE_PRINTER_SERVICES }));
      if (!dev) return false;
      const ble = await openBleDevice(dev);
      if (!ble) { setLastError("Bluetooth štampač ne podržava pisanje."); return false; }
      bleRawRef.current = dev;
      setBleDevice(ble); setMethod("bluetooth"); setLastError(null);
      localStorage.setItem(LS.method, "bluetooth");
      localStorage.setItem(LS.btName, ble.name);
      // BLE veza zna da padne sama od sebe — pokušaj tiho da je vratiš.
      dev.addEventListener("gattserverdisconnected", () => {
        setBleDevice((p) => (p ? { ...p, isConnected: false } : null));
        void (async () => {
          for (let attempt = 0; attempt < CONNECT_ATTEMPTS; attempt++) {
            await delay(1000);
            try {
              const again = await openBleDevice(dev);
              if (again) { setBleDevice(again); setLastError(null); return; }
            } catch { /* sledeći pokušaj */ }
          }
          setLastError("Bluetooth štampač je izgubio vezu — poveži ga ponovo.");
        })();
      });
      return true;
    } catch (e) {
      console.error("connectBluetooth:", e);
      setLastError("Povezivanje Bluetooth štampača nije uspjelo.");
      return false;
    }
    finally { setIsConnecting(false); lock.current = false; }
  }, [openBleDevice]);

  const printViaBLE = useCallback(async (data: Uint8Array): Promise<boolean> => {
    let ble = bleDevice;
    // Veza pala u međuvremenu → jedan tihi pokušaj prije nego odustanemo.
    if ((!ble?.characteristic || !ble.isConnected) && bleRawRef.current) {
      ble = await openBleDevice(bleRawRef.current).catch(() => null);
      if (ble) setBleDevice(ble);
    }
    if (!ble?.characteristic || !ble.isConnected) {
      throw new Error("Bluetooth štampač nije povezan.");
    }
    const chunk = 100;
    for (let i = 0; i < data.length; i += chunk) {
      const slice = data.slice(i, Math.min(i + chunk, data.length));
      if (ble.characteristic.properties.writeWithoutResponse) await ble.characteristic.writeValueWithoutResponse(slice);
      else await ble.characteristic.writeValue(slice);
      if (i + chunk < data.length) await delay(20);
    }
    return true;
  }, [bleDevice, openBleDevice]);

  // ── Bridge (mrežni/IP preko ConcertPOS Bridge-a na localhost:9100) ───────────
  const checkBridge = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch(`${BRIDGE_URL}/health`, { signal: AbortSignal.timeout(2500) });
      const ok = res.ok;
      setBridgeAvailable(ok);
      return ok;
    } catch { setBridgeAvailable(false); return false; }
  }, []);

  const saveBridgeConfig = useCallback((cfg: BridgeConfig) => {
    setBridgeConfig(cfg); setMethod("bridge"); setLastError(null);
    methodRef.current = "bridge";
    localStorage.setItem(LS.method, "bridge");
    localStorage.setItem(LS.bridge, JSON.stringify(cfg));
    if (!cfg.auto) localStorage.removeItem(LS.bridgeAutoOff);
  }, []);

  /**
   * Pitaj Bridge šta vidi na ovom računaru. Ako kasa još nema štampač (i kasir
   * ga nije sam odspojio), izaberi najvjerovatniji i spoji se — bez kucanja.
   * Vraća `true` kad je Bridge dostupan.
   */
  const refreshBridge = useCallback(async (): Promise<boolean> => {
    if (!(await checkBridge())) { setBridgePrinters([]); return false; }
    let list: BridgePrinter[] = [];
    try {
      const res = await fetch(`${BRIDGE_URL}/printers/installed`, { signal: AbortSignal.timeout(6000) });
      const body = res.ok ? await res.json() : null;
      if (Array.isArray(body?.printers)) list = body.printers as BridgePrinter[];
    } catch { /* stariji Bridge bez ove rute — ostaje ručni unos */ }
    setBridgePrinters(selectableBridgePrinters(list));
    if (methodRef.current === null && !localStorage.getItem(LS.bridgeAutoOff)) {
      const targets = pickBridgePrinters(list);
      if (targets) {
        const [first, ...rest] = targets;
        saveBridgeConfig({
          station: BRIDGE_STATION, paperWidth: 80, auto: true, displayName: first.name,
          windowsPrinter: first.windowsPrinter, windowsUsbDevice: first.windowsUsbDevice,
          fallbacks: rest,
        });
      }
    }
    return true;
  }, [checkBridge, saveBridgeConfig]);
  useEffect(() => { refreshBridgeRef.current = refreshBridge; }, [refreshBridge]);

  const selectBridgePrinter = useCallback((p: BridgePrinter) => {
    const t = toBridgeTarget(p);
    saveBridgeConfig({
      station: BRIDGE_STATION, paperWidth: 80, displayName: t.name,
      windowsPrinter: t.windowsPrinter, windowsUsbDevice: t.windowsUsbDevice,
    });
  }, [saveBridgeConfig]);

  const printViaBridge = useCallback(async (data: Uint8Array): Promise<boolean> => {
    if (!bridgeConfig) return false;
    // Reci Bridge-u na šta kasa štampa. POST /config mijenja CIJELU listu, pa
    // prvo pročitamo postojeću i zamijenimo samo svoju stanicu — štampači koje
    // je na istom računaru podesio ConcertPOS ostaju netaknuti.
    const targets: BridgeTarget[] = [
      { name: bridgeConfig.displayName || "Ordinacija", windowsPrinter: bridgeConfig.windowsPrinter, windowsUsbDevice: bridgeConfig.windowsUsbDevice },
      ...(bridgeConfig.fallbacks || []),
    ];
    const mine = targets.map((t, i) => ({
      id: `ordinacija-${i}`, name: t.name, station: BRIDGE_STATION, is_default: i === 0,
      type: i === 0 && bridgeConfig.ipAddress ? "network" : "windows",
      ip_address: i === 0 ? bridgeConfig.ipAddress : undefined,
      port: bridgeConfig.port || 9100,
      windows_printer: t.windowsPrinter, windows_usb_device: t.windowsUsbDevice,
      paper_width: bridgeConfig.paperWidth,
    }));
    try {
      let others: any[] = [];
      try {
        const cur = await fetch(`${BRIDGE_URL}/printers`, { signal: AbortSignal.timeout(2500) });
        const body = cur.ok ? await cur.json() : null;
        if (Array.isArray(body?.printers)) others = body.printers.filter((p: any) => p?.station !== BRIDGE_STATION);
      } catch { /* bez liste šaljemo samo svoj štampač (kao ranije) */ }
      await fetch(`${BRIDGE_URL}/config`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ printers: [...others, ...mine] }),
      });
    } catch { /* config best-effort */ }
    const res = await fetch(`${BRIDGE_URL}/print`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ station: BRIDGE_STATION, data: uint8ToBase64(data), copies: 1 }),
    });
    if (!res.ok) {
      const t = await res.text().catch(() => `HTTP ${res.status}`);
      let detail = t;
      try { detail = JSON.parse(t)?.error || t; } catch { /* nije JSON */ }
      throw new Error(`Bridge: ${detail}`);
    }
    return true;
  }, [bridgeConfig]);

  // ── Disconnect ─────────────────────────────────────────────────────────────
  const disconnect = useCallback(async () => {
    const usb = usbRef.current;
    try { if (usb?.device?.opened) { try { await usb.device.releaseInterface(usb.interfaceNumber); } catch { /* */ } await usb.device.close(); } } catch { /* */ }
    try { if (bleDevice?.server) bleDevice.server.disconnect(); } catch { /* */ }
    bleRawRef.current = null;
    applyUsbDevice(null); setBleDevice(null); setBridgeConfig(null); setMethod(null); setLastError(null);
    methodRef.current = null;
    Object.values(LS).forEach((k) => localStorage.removeItem(k));
    // Ručno odspajanje: ne vraćaj se sam na Bridge dok kasir ponovo ne izabere.
    localStorage.setItem(LS.bridgeAutoOff, "1");
  }, [bleDevice, applyUsbDevice]);

  // ── Provjera spremnosti (koristi je i heartbeat i UI prije štampe) ───────────
  const ensureReady = useCallback(async (): Promise<boolean> => {
    if (methodRef.current === "webusb") {
      const dev = await ensureUsbAlive(true);
      if (!dev) return false;
      try { await writeUsb(dev, WAKE_BYTES); return true; }
      catch {
        try { if (dev.device?.opened) await dev.device.close(); } catch { /* */ }
        applyUsbDevice(null);
        return false;
      }
    }
    if (methodRef.current === "bluetooth") return !!bleDevice?.isConnected;
    if (methodRef.current === "bridge") return await checkBridge();
    return false;
  }, [ensureUsbAlive, writeUsb, applyUsbDevice, bleDevice, checkBridge]);

  // ── Generička štampa: rutira po aktivnom metodu ──────────────────────────────
  const print = useCallback(async (data: Uint8Array): Promise<boolean> => {
    setIsPrinting(true);
    printingRef.current = true;
    try {
      let ok = false;
      if (method === "webusb") ok = await printViaUSB(data);
      else if (method === "bluetooth") ok = await printViaBLE(data);
      else if (method === "bridge") ok = await printViaBridge(data);
      else { setLastError("Nijedan štampač nije povezan."); return false; }
      if (ok) setLastError(null);
      return ok;
    } catch (e) {
      console.error("print:", e);
      setLastError(e instanceof Error ? e.message : "Štampa nije uspjela.");
      return false;
    }
    finally { setIsPrinting(false); printingRef.current = false; }
  }, [method, printViaUSB, printViaBLE, printViaBridge]);

  // ── Auto-restore na startu (USB getDevices / bridge config) ──────────────────
  useEffect(() => {
    const saved = localStorage.getItem(LS.method) as PrintMethod;
    if (!saved) {
      // Ništa nije podešeno: na Windowsu sami potražimo Bridge i štampač.
      if (IS_WINDOWS) void refreshBridge();
      return;
    }
    if (saved === "bridge") {
      const raw = localStorage.getItem(LS.bridge);
      if (raw) { try { setBridgeConfig(JSON.parse(raw)); setMethod("bridge"); methodRef.current = "bridge"; } catch { /* */ } }
      void refreshBridge();
      return;
    }
    if (saved === "webusb") {
      if (!(navigator as any).usb) return;
      setMethod("webusb");
      methodRef.current = "webusb";
      void ensureUsbAlive(true);
    }
    // Bluetooth se ne može auto-reconnect bez korisničkog gesta — ostaje ručno.
  }, [ensureUsbAlive, refreshBridge]);

  // ── Bridge se može instalirati/pokrenuti dok je kasa već otvorena ────────────
  // Dok ništa nije povezano (samo Windows), povremeno i pri povratku u prozor
  // provjeri da li se pojavio — čim se javi, kasa se sama spoji.
  useEffect(() => {
    if (!IS_WINDOWS || method !== null) return;
    let last = Date.now();
    const probe = () => {
      if (document.hidden || Date.now() - last < 10_000) return;
      last = Date.now();
      void refreshBridge();
    };
    const id = window.setInterval(probe, BRIDGE_PROBE_MS);
    window.addEventListener("focus", probe);
    document.addEventListener("visibilitychange", probe);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", probe);
      document.removeEventListener("visibilitychange", probe);
    };
  }, [method, refreshBridge]);

  // ── Heartbeat: drži USB budnim i rano hvata pucanje veze ─────────────────────
  useEffect(() => {
    if (method !== "webusb") return;
    let stopped = false;

    const beat = async () => {
      if (stopped || printingRef.current) return; // ne diraj bus usred štampe
      const ok = await ensureReady();
      if (stopped) return;
      setLastError((prev) =>
        ok
          ? null
          : prev ?? "Štampač se ne javlja — provjeri da li je uključen i kabl priključen.",
      );
    };

    const id = setInterval(beat, HEARTBEAT_MS);
    void beat();
    return () => { stopped = true; clearInterval(id); };
  }, [method, ensureReady]);

  // ── Buđenje mašine / povratak na tab → odmah provjeri štampač ────────────────
  useEffect(() => {
    if (method !== "webusb") return;
    const onWake = () => { if (!document.hidden && !printingRef.current) void ensureReady(); };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("focus", onWake);
    return () => {
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("focus", onWake);
    };
  }, [method, ensureReady]);

  // ── USB kabl izvučen / vraćen ───────────────────────────────────────────────
  useEffect(() => {
    const usb = (navigator as any).usb;
    if (!usb?.addEventListener) return;

    const onDisconnect = (e: any) => {
      const cur = usbRef.current;
      if (!cur || e.device?.vendorId !== cur.vendorId || e.device?.productId !== cur.productId) return;
      applyUsbDevice(null);
      setLastError("USB štampač je otkačen — provjeri kabl.");
    };
    const onConnect = (e: any) => {
      if (methodRef.current !== "webusb") return;
      const vid = Number(localStorage.getItem(LS.usbVid));
      const pid = Number(localStorage.getItem(LS.usbPid));
      if (e.device?.vendorId !== vid || e.device?.productId !== pid) return;
      void ensureUsbAlive(true);
    };

    usb.addEventListener("disconnect", onDisconnect);
    usb.addEventListener("connect", onConnect);
    return () => {
      usb.removeEventListener("disconnect", onDisconnect);
      usb.removeEventListener("connect", onConnect);
    };
  }, [ensureUsbAlive, applyUsbDevice]);

  const isConnected = method === "webusb" ? !!usbDevice?.isConnected
    : method === "bluetooth" ? !!bleDevice?.isConnected
    : method === "bridge" ? !!bridgeConfig
    : false;

  return (
    <PrinterContext.Provider value={{
      method, usbDevice, bleDevice, bridgeConfig, bridgeAvailable, bridgePrinters, isConnecting, isPrinting, isConnected,
      isReconnecting, lastError,
      connectUsb, connectBluetooth, checkBridge, saveBridgeConfig, refreshBridge, selectBridgePrinter, disconnect, ensureReady, print,
    }}>
      {children}
    </PrinterContext.Provider>
  );
}

export function usePrinter(): PrinterContextType {
  const ctx = useContext(PrinterContext);
  if (!ctx) throw new Error("usePrinter mora biti unutar <PrinterProvider>");
  return ctx;
}
