import { useEffect, useState } from 'react';
import { Play, Square } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { otvoreniUnos, pocniRad, trajanjeMin, zavrsiRad, type UnosRada } from '../../lib/radnoVrijeme';

// Dugme u zaglavlju: "Počni rad" / "Na poslu 3:15 · Završi". Svaki radnik bilježi svoje vrijeme.
export default function RadnoVrijemeDugme() {
  const { user } = useAuth();
  const [unos, setUnos] = useState<UnosRada | null>(null);
  const [, setTik] = useState(0);
  const [radi, setRadi] = useState(false);

  useEffect(() => {
    if (!user) return;
    void otvoreniUnos(user.id).then(setUnos);
  }, [user]);

  useEffect(() => {
    if (!unos) return;
    const t = setInterval(() => setTik((x) => x + 1), 60000);
    return () => clearInterval(t);
  }, [unos]);

  if (!user) return null;

  async function klik() {
    setRadi(true);
    try {
      if (unos) { await zavrsiRad(unos.id); setUnos(null); }
      else setUnos(await pocniRad(user!.id));
    } catch {
      setUnos(await otvoreniUnos(user!.id));
    } finally {
      setRadi(false);
    }
  }

  const min = unos ? trajanjeMin(unos) : 0;
  return (
    <button onClick={() => void klik()} disabled={radi}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-sm font-medium transition-colors disabled:opacity-60
        ${unos ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : 'border-border bg-white text-gray-700 hover:bg-gray-50'}`}
      title={unos ? 'Završi radni dan' : 'Počni radni dan'}>
      {unos ? <Square size={13} className="fill-current" aria-hidden="true" /> : <Play size={13} className="fill-current" aria-hidden="true" />}
      <span className="hidden sm:inline">{unos ? `Na poslu ${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')} · Završi` : 'Počni rad'}</span>
      <span className="sm:hidden">{unos ? `${Math.floor(min / 60)}:${String(min % 60).padStart(2, '0')}` : 'Start'}</span>
    </button>
  );
}
