import { useState } from 'react';
import { DatabaseBackup, Download, Loader2 } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import { useCalendar } from '../../contexts/CalendarContext';
import { TABELE_ZA_IZVOZ, izveziSvePodatke } from '../../lib/izvozPodataka';

// Kompletan izvoz (kao "Sigurnosna kopija" u starom programu, ali sve u jednom fajlu).
export default function IzvozPodataka() {
  const { aktivnaJedinica } = useCalendar();
  const [sveJedinice, setSveJedinice] = useState(true);
  const [radi, setRadi] = useState('');
  const [rezultat, setRezultat] = useState<Record<string, number> | null>(null);
  const [greska, setGreska] = useState('');

  async function izvezi() {
    setGreska('');
    setRezultat(null);
    try {
      const r = await izveziSvePodatke(sveJedinice, setRadi);
      setRezultat(r.brojevi);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Izvoz nije uspio.');
    } finally {
      setRadi('');
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <Card>
        <div className="flex items-start gap-4">
          <span className="w-11 h-11 rounded-lg bg-primary-50 text-primary-700 grid place-items-center shrink-0"><DatabaseBackup size={22} /></span>
          <div className="space-y-3 flex-1">
            <div>
              <h2 className="font-semibold text-gray-900">Kompletan izvoz podataka</h2>
              <p className="text-sm text-gray-600">Jedan Excel fajl sa {TABELE_ZA_IZVOZ.length} listova: pacijenti, termini, pregledi i nalazi, zdravstveni podaci, plan tretmana, naplata, dugovi, vaučeri, cjenovnik, osoblje, materijal, ulazne fakture i dobavljači.</p>
            </div>
            <fieldset className="space-y-1.5 text-sm">
              <legend className="sr-only">Obim izvoza</legend>
              <label className="flex items-center gap-2"><input type="radio" checked={sveJedinice} onChange={() => setSveJedinice(true)} className="accent-primary-600" /> Sve poslovne jedinice</label>
              <label className="flex items-center gap-2"><input type="radio" checked={!sveJedinice} onChange={() => setSveJedinice(false)} className="accent-primary-600" /> Samo {aktivnaJedinica?.kratki_naziv || aktivnaJedinica?.naziv || 'aktivna jedinica'}</label>
            </fieldset>
            <Button onClick={() => void izvezi()} disabled={!!radi}>
              {radi ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} {radi ? 'Izvoz u toku…' : 'Izvezi sve podatke'}
            </Button>
            {radi && <p className="text-sm text-gray-600" role="status">{radi}</p>}
            {greska && <p className="text-sm text-danger" role="alert">{greska}</p>}
          </div>
        </div>
      </Card>

      {rezultat && (
        <Card padding={false} className="overflow-hidden">
          <p className="px-4 py-3 border-b border-border text-sm text-emerald-800 bg-emerald-50">Fajl je preuzet. Sadržaj:</p>
          <ul className="grid sm:grid-cols-2 gap-x-6 px-4 py-3 text-sm">
            {Object.entries(rezultat).map(([n, b]) => (
              <li key={n} className="flex justify-between py-1 border-b border-border/60"><span className="text-gray-700">{n}</span><span className="tabular-nums text-gray-900">{b}</span></li>
            ))}
          </ul>
        </Card>
      )}
      <p className="text-xs text-gray-500">Fajl sadrži zdravstvene podatke pacijenata — čuvajte ga na sigurnom mjestu i ne šaljite ga mejlom. Svaki izvoz se bilježi u Korisničkim akcijama. Priloženi dokumenti (skenovi, slike) nisu u Excelu; preuzimaju se iz kartona pacijenta.</p>
    </div>
  );
}
