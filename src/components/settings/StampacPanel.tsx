import { useEffect, useState } from 'react';
import { AlertTriangle, Bluetooth, CheckCircle, Download, Loader2, Printer, RefreshCw, Usb } from 'lucide-react';
import Card from '../ui/Card';
import Button from '../ui/Button';
import { usePrinter } from '../../contexts/PrinterContext';
import { buildTestPage } from '../../lib/escpos';
import { bridgePrinterLabel, type BridgePrinter } from '../../lib/bridgePrinters';

// ConcertPOS Bridge za Windows — isti paket koji koristi biletarnica. Izvor i verzije su u
// Dinero repou (public/bridge/manifest.json), fajl je na Supabase Storage-u tog projekta.
// Nova verzija Bridge-a = izmijeni i ovaj link.
const BRIDGE_WINDOWS_ZIP =
  'https://psqxprqpazfpkqyuijcd.supabase.co/storage/v1/object/public/app-releases/bridge/concertpos-bridge-windows-v3.5.1.zip';
const BRIDGE_VERZIJA = '3.5.1';

const IS_WINDOWS = typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent);
const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-focus';

type Gdje = 'bridge' | 'provjera';

// Zašto se Bridge ne javlja. Bridge sluša na http://127.0.0.1:9100, a noviji Chrome
// stranici sa interneta to dozvoljava tek kad korisnik odobri pristup lokalnoj mreži.
type BridgeRazlog = 'nije-windows' | 'zabranjeno' | 'trazi-dozvolu' | 'ne-javlja-se';

// Ime dozvole se mijenjalo kroz verzije Chrome-a, pa probamo sva poznata.
const LNA_DOZVOLE = ['loopback-network', 'local-network-access', 'local-network'];

async function razlogBridge(): Promise<BridgeRazlog> {
  if (!IS_WINDOWS) return 'nije-windows';
  for (const ime of LNA_DOZVOLE) {
    try {
      const st = await navigator.permissions.query({ name: ime as PermissionName });
      if (st.state === 'denied') return 'zabranjeno';
      if (st.state === 'prompt') return 'trazi-dozvolu';
      return 'ne-javlja-se';
    } catch { /* ova verzija pregledača ne zna za to ime */ }
  }
  return 'ne-javlja-se';
}

const BRIDGE_HEALTH = 'http://127.0.0.1:9100/health';

function BridgeRazlogPoruka({ razlog, provjereno }: { razlog: BridgeRazlog; provjereno: string | null }) {
  return (
    <div role="status" className="mb-4 border border-amber-200 bg-amber-50 rounded-lg p-4 flex items-start gap-2 text-sm text-amber-900">
      <AlertTriangle size={18} className="mt-0.5 shrink-0" />
      <div className="space-y-1">
        {razlog === 'nije-windows' && (
          <p>Bridge radi samo na Windows računaru. Na ovom računaru povežite štampač preko USB-a ili Bluetootha, u kartici ispod.</p>
        )}
        {razlog === 'zabranjeno' && (
          <>
            <p className="font-medium">Chrome ne dozvoljava ovoj stranici da se poveže sa Bridge-om.</p>
            <p>Kliknite ikonicu lijevo od adrese stranice, otvorite „Podešavanja sajta“ i kod „Pristup lokalnoj mreži“ izaberite „Dozvoli“. Zatim osvježite stranicu.</p>
          </>
        )}
        {razlog === 'trazi-dozvolu' && (
          <>
            <p className="font-medium">Chrome još nije dozvolio ovoj stranici da se poveže sa Bridge-om.</p>
            <p>Kliknite „Provjeri Bridge“. Kad Chrome pita da li stranica smije da pristupi uređajima na lokalnoj mreži, izaberite „Dozvoli“.</p>
            <p>Ako Chrome ne pita, kliknite ikonicu lijevo od adrese stranice, otvorite „Podešavanja sajta“ i kod „Pristup lokalnoj mreži“ izaberite „Dozvoli“.</p>
          </>
        )}
        {razlog === 'ne-javlja-se' && (
          <>
            <p className="font-medium">Bridge se ne javlja na ovom računaru.</p>
            <p>
              Provjerite da li je zelena ikonica Bridge-a pored sata. Ako je nema, pokrenite <code>install.bat</code> ponovo kao administrator.
              Ako je ikonica tu, otvorite <a href={BRIDGE_HEALTH} target="_blank" rel="noopener noreferrer" className="underline font-medium">adresu Bridge-a</a>.
              Ako se pojavi tekst sa „ok“, Bridge radi, a vezu blokira Chrome: u „Podešavanjima sajta“ kod „Pristup lokalnoj mreži“ izaberite „Dozvoli“.
            </p>
          </>
        )}
        {provjereno && <p className="pt-1 font-medium">Provjereno u {provjereno}: Bridge se i dalje ne javlja.</p>}
      </div>
    </div>
  );
}

function Poruka({ poruka, gdje }: { poruka: { ok: boolean; tekst: string; gdje: Gdje } | null; gdje: Gdje }) {
  if (poruka?.gdje !== gdje) return null;
  return <p role="status" className={`text-sm mt-3 ${poruka.ok ? 'text-green-700' : 'text-red-700'}`}>{poruka.tekst}</p>;
}

// Podešavanja → Štampač: 80 mm POS štampač za fiskalne račune. Podešava se na svakom
// računaru posebno (čuva se u ovom pregledaču), kao u biletarnici.
export default function StampacPanel() {
  const p = usePrinter();
  const { refreshBridge, method } = p;
  // Poruka se prikazuje u kartici u kojoj je radnja pokrenuta.
  const [poruka, setPoruka] = useState<{ ok: boolean; tekst: string; gdje: 'bridge' | 'provjera' } | null>(null);
  const [osvjezava, setOsvjezava] = useState(false);
  const [ip, setIp] = useState(p.bridgeConfig?.ipAddress || '');
  const [port, setPort] = useState(String(p.bridgeConfig?.port || 9100));
  const [winStampac, setWinStampac] = useState(p.bridgeConfig?.windowsPrinter || '');
  const [razlog, setRazlog] = useState<BridgeRazlog | null>(null);
  // Vrijeme zadnje ručne provjere, da se vidi da je klik na „Provjeri Bridge“ nešto uradio.
  const [provjereno, setProvjereno] = useState<string | null>(null);

  // Dok se Bridge ne javlja, pokaži zašto: dozvola u Chrome-u ili Bridge nije pokrenut.
  useEffect(() => {
    if (p.bridgeAvailable) return;
    let ziv = true;
    void razlogBridge().then((r) => { if (ziv) setRazlog(r); });
    return () => { ziv = false; };
  }, [p.bridgeAvailable]);

  // Čim se ekran otvori, pitaj Bridge šta vidi na ovom računaru.
  useEffect(() => {
    if (IS_WINDOWS || method === 'bridge') void refreshBridge();
  }, [method, refreshBridge]);

  const javi = (gdje: 'bridge' | 'provjera', ok: boolean, tekst: string) => { setPoruka({ ok, tekst, gdje }); setTimeout(() => setPoruka(null), 6000); };

  const bridgeIme = p.bridgeConfig?.displayName || p.bridgeConfig?.windowsPrinter || p.bridgeConfig?.ipAddress || '';
  const bridgeNeRadi = p.method === 'bridge' && !p.bridgeAvailable;
  const izabran = (b: BridgePrinter) => p.method === 'bridge' && (b.kind === 'usb'
    ? p.bridgeConfig?.windowsUsbDevice === b.id
    : !!p.bridgeConfig?.windowsPrinter && p.bridgeConfig.windowsPrinter === b.name);

  const status = p.isReconnecting ? 'Ponovo povezujem štampač…'
    : !p.isConnected ? 'Štampač nije povezan. Fiskalni račun se neće odštampati.'
    : p.method === 'webusb' ? `Povezan preko USB-a: ${p.usbDevice?.name}`
    : p.method === 'bluetooth' ? `Povezan preko Bluetootha: ${p.bleDevice?.name}`
    : bridgeNeRadi ? `Izabran je ${bridgeIme}, ali se Bridge ne javlja. Provjerite da li je Bridge pokrenut.`
    : `Povezan preko Bridge-a: ${bridgeIme}`;
  const statusBoja = bridgeNeRadi ? 'bg-amber-50 border-amber-200 text-amber-800'
    : p.isConnected ? 'bg-green-50 border-green-200 text-green-800'
    : 'bg-gray-50 border-border text-gray-700';

  async function probnaStampa() {
    const ok = await p.print(buildTestPage(80));
    javi('provjera', ok, ok ? 'Probna strana je poslata na štampač.' : (p.lastError ?? 'Štampa nije uspjela.'));
  }

  async function osvjezi() {
    setOsvjezava(true);
    const pocetak = Date.now();
    const ok = await p.refreshBridge();
    const r = ok ? null : await razlogBridge();
    // Kratko vrti i kad Bridge odbije odmah, da se vidi da je provjera urađena.
    const ostalo = 600 - (Date.now() - pocetak);
    if (ostalo > 0) await new Promise((res) => setTimeout(res, ostalo));
    setRazlog(r);
    setProvjereno(ok ? null : new Intl.DateTimeFormat('sr-Latn-ME', { timeStyle: 'medium' }).format(new Date()));
    setOsvjezava(false);
  }

  function sacuvajRucno() {
    if (!ip.trim() && !winStampac.trim()) { javi('bridge', false, 'Upišite IP adresu ili ime Windows štampača.'); return; }
    p.saveBridgeConfig({
      station: 'ordinacija',
      ipAddress: ip.trim() || undefined,
      port: Number(port) || 9100,
      windowsPrinter: winStampac.trim() || undefined,
      displayName: winStampac.trim() || ip.trim(),
      paperWidth: 80,
    });
    javi('bridge', true, 'Štampač je sačuvan.');
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <div className={`border rounded-lg p-4 flex items-start gap-2 ${statusBoja}`} role="status">
        {p.isReconnecting ? <Loader2 size={18} className="mt-0.5 shrink-0 animate-spin" />
          : bridgeNeRadi ? <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          : p.isConnected ? <CheckCircle size={18} className="mt-0.5 shrink-0" />
          : <Printer size={18} className="mt-0.5 shrink-0" />}
        <p className="text-sm">{status}</p>
      </div>

      {p.lastError && !p.isConnected && (
        <div className="border border-red-200 bg-red-50 rounded-lg p-4 flex items-start gap-2 text-sm text-red-800">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <span>{p.lastError}</span>
        </div>
      )}

      <Card>
        <h3 className="font-semibold text-gray-900 mb-1">ConcertPOS Bridge (Windows)</h3>
        <p className="text-sm text-gray-500 mb-4">
          Najpouzdaniji način za USB i mrežni štampač na Windowsu. Kad je Bridge instaliran, aplikacija sama pronađe štampač i spoji se.
        </p>

        {p.bridgeAvailable ? (
          p.bridgePrinters.length > 0 ? (
            <>
              <p className="text-sm text-gray-700 mb-2">
                {p.method === 'bridge' && p.bridgeConfig?.auto
                  ? 'Aplikacija je sama izabrala štampač. Ako to nije štampač za račune, izaberite drugi.'
                  : 'Bridge radi. Izaberite štampač za račune.'}
              </p>
              <ul className="space-y-2 mb-4">
                {p.bridgePrinters.map((b) => {
                  const sel = izabran(b);
                  return (
                    <li key={`${b.kind}:${b.id}`}>
                      <button type="button" onClick={() => p.selectBridgePrinter(b)} aria-pressed={sel}
                        className={`w-full min-h-12 flex items-center gap-3 px-3 py-2 rounded-xl border text-left transition-colors
                          focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                          ${sel ? 'border-primary-600 bg-primary-50' : 'border-border hover:bg-gray-50'}`}>
                        {b.kind === 'usb' ? <Usb size={16} className="shrink-0 text-gray-500" /> : <Printer size={16} className="shrink-0 text-gray-500" />}
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-gray-900 truncate">{bridgePrinterLabel(b)}</span>
                          <span className="block text-xs text-gray-500 truncate">
                            {b.kind === 'usb' ? 'Priključen preko USB-a' : `Windows štampač${b.port ? ` · ${b.port}` : ''}`}
                          </span>
                        </span>
                        {sel && <CheckCircle size={16} className="shrink-0 text-primary-700" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : (
            <p className="text-sm text-gray-700 mb-4">Bridge radi, ali ne vidi nijedan štampač. Priključite i uključite štampač, pa osvježite listu.</p>
          )
        ) : (
          <div className="mb-4 space-y-3">
            {razlog && <BridgeRazlogPoruka razlog={razlog} provjereno={provjereno} />}
            <a href={BRIDGE_WINDOWS_ZIP} rel="noopener noreferrer"
              className="inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2 rounded-xl text-sm font-medium bg-primary-700 text-white hover:bg-primary-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2">
              <Download size={16} /> Preuzmi Bridge za Windows (v{BRIDGE_VERZIJA})
            </a>
            <ol className="text-sm text-gray-600 list-decimal pl-5 space-y-1">
              <li>Ako pregledač upozori na preuzimanje, izaberite „Zadrži“.</li>
              <li>Raspakujte ZIP i dvaput kliknite na <code>install.bat</code> (traži administratorsku dozvolu).</li>
              <li>Kad se pojavi zelena ikonica pored sata, vratite se ovdje i kliknite „Provjeri Bridge“.</li>
            </ol>
          </div>
        )}

        <Button variant="secondary" onClick={osvjezi} loading={osvjezava}>
          {!osvjezava && <RefreshCw size={16} />} {p.bridgeAvailable ? 'Osvježi listu' : 'Provjeri Bridge'}
        </Button>

        <details className="mt-4">
          <summary className="text-sm text-gray-600 cursor-pointer select-none">Ručni unos: mrežni štampač po IP adresi ili ime Windows štampača</summary>
          <div className="space-y-3 pt-3">
            <div className="flex gap-2">
              <input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="192.168.1.50" aria-label="IP adresa štampača" inputMode="decimal" className={`${POLJE} flex-1`} />
              <input value={port} onChange={(e) => setPort(e.target.value)} placeholder="9100" aria-label="Port" inputMode="numeric" className={`${POLJE} !w-24`} />
            </div>
            <input value={winStampac} onChange={(e) => setWinStampac(e.target.value)} placeholder="POS-80C" aria-label="Ime Windows štampača" className={POLJE} />
            <Button variant="secondary" onClick={sacuvajRucno}>Sačuvaj ručni unos</Button>
          </div>
        </details>
        <Poruka poruka={poruka} gdje="bridge" />
      </Card>

      <Card>
        <h3 className="font-semibold text-gray-900 mb-1">Direktno iz pregledača</h3>
        <p className="text-sm text-gray-500 mb-4">
          Radi u Chromeu i Edgeu bez instalacije. Na Windowsu USB štampač često zauzme sistem, pa je tada potreban Bridge.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={() => void p.connectUsb()} loading={p.isConnecting}>
            {!p.isConnecting && <Usb size={16} />} Poveži USB štampač
          </Button>
          <Button variant="secondary" onClick={() => void p.connectBluetooth()} disabled={p.isConnecting}>
            <Bluetooth size={16} /> Poveži Bluetooth štampač
          </Button>
        </div>
      </Card>

      <Card>
        <h3 className="font-semibold text-gray-900 mb-1">Provjera</h3>
        <p className="text-sm text-gray-500 mb-4">Probna strana ispiše QR kod i naša slova, da vidite da li štampač sve prikazuje ispravno.</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={probnaStampa} disabled={!p.isConnected} loading={p.isPrinting}>
            {!p.isPrinting && <Printer size={16} />} Odštampaj probnu stranu
          </Button>
          <Button variant="dangerQuiet" onClick={() => void p.disconnect()} disabled={!p.method}>Odspoji štampač</Button>
        </div>
        <Poruka poruka={poruka} gdje="provjera" />
      </Card>
    </div>
  );
}
