import { useEffect, useRef } from 'react';
import { CheckCircle2, X } from 'lucide-react';

// Kratka potvrda akcije ("Faktura je sačuvana"); nestaje sama posle 6 sekundi.
export default function Poruka({ tekst, onZatvori }: { tekst: string; onZatvori: () => void }) {
  const zatvori = useRef(onZatvori);
  useEffect(() => {
    zatvori.current = onZatvori;
  }, [onZatvori]);

  useEffect(() => {
    if (!tekst) return;
    const t = setTimeout(() => zatvori.current(), 6000);
    return () => clearTimeout(t);
  }, [tekst]);

  if (!tekst) return null;
  return (
    <div role="status" className="mb-4 flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
      <CheckCircle2 size={18} className="shrink-0 mt-px" aria-hidden="true" />
      <p className="flex-1">{tekst}</p>
      <button onClick={onZatvori} aria-label="Zatvori poruku" className="text-emerald-700/70 hover:text-emerald-900"><X size={16} /></button>
    </div>
  );
}
