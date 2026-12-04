import { useId, useMemo, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import liceZ from '../../assets/zone/lice-z.webp';
import liceM from '../../assets/zone/lice-m.webp';
import tijeloZ from '../../assets/zone/tijelo-z.webp';
import tijeloM from '../../assets/zone/tijelo-m.webp';
import {
  GRUPE_ZONA, POGLEDI, oznakaZone, polozajTacke, figuraZaPol, zonePoGrupama, opisZona,
  type PolFigure, type Pogled, type Zona,
} from '../../lib/zoneTretmana';

const SLIKE: Record<PolFigure, Record<'lice' | 'tijelo', string>> = {
  z: { lice: liceZ, tijelo: tijeloZ },
  m: { lice: liceM, tijelo: tijeloM },
};
const RED_POGLEDA: Pogled[] = ['lice', 'liceVrat', 'naprijed', 'nazad'];
const NATPIS_POGLEDA: Record<Pogled, string> = { lice: 'Lice', liceVrat: 'Lice, vrat i dekolte', naprijed: 'Sprijeda', nazad: 'Straga' };

interface ZoneTretmanaProps {
  vrijednost: string[];
  onChange: (zone: string[]) => void;
  pol?: string | null;
  predlozeneGrupe?: string[]; // grupe koje odgovaraju zakazanim uslugama
}

interface VidljivaZona { zona: Zona; oznaka: string; broj: number; izabrana: boolean }

export default function ZoneTretmana({ vrijednost, onChange, pol, predlozeneGrupe = [] }: ZoneTretmanaProps) {
  const id = useId();
  const [otvoreno, setOtvoreno] = useState(vrijednost.length > 0 || predlozeneGrupe.length > 0);
  const [figura, setFigura] = useState<PolFigure>(figuraZaPol(pol));
  const [grupaId, setGrupaId] = useState(
    () => predlozeneGrupe[0] || GRUPE_ZONA.find((g) => vrijednost.some((o) => o.startsWith(`${g.id}.`)))?.id || GRUPE_ZONA[0].id,
  );

  const grupa = GRUPE_ZONA.find((g) => g.id === grupaId) || GRUPE_ZONA[0];
  const izabrane = useMemo(() => new Set(vrijednost), [vrijednost]);
  const poGrupama = useMemo(() => zonePoGrupama(vrijednost), [vrijednost]);

  // Zone koje ova figura ima, sa brojem koji ih veze za tacku na slici.
  const vidljive: VidljivaZona[] = grupa.zone
    .filter((z) => z.t[figura])
    .map((zona, i) => {
      const oznaka = oznakaZone(grupa.id, zona.id);
      return { zona, oznaka, broj: i + 1, izabrana: izabrane.has(oznaka) };
    });
  const pogledi = RED_POGLEDA.filter((p) => vidljive.some((v) => v.zona.pogled === p));

  function prebaci(oznaka: string) {
    onChange(izabrane.has(oznaka) ? vrijednost.filter((o) => o !== oznaka) : [...vrijednost, oznaka]);
  }

  const brojUGrupi = (gid: string) => vrijednost.filter((o) => o.startsWith(`${gid}.`)).length;

  return (
    <div className="border border-border rounded-lg bg-white">
      <h4>
        <button
          type="button"
          onClick={() => setOtvoreno((v) => !v)}
          aria-expanded={otvoreno}
          aria-controls={otvoreno ? `${id}-sadrzaj` : undefined}
          className="w-full flex items-center justify-between gap-3 px-4 py-3 text-start rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <span className="text-sm font-bold text-gray-900 uppercase tracking-wider">Zone tretmana</span>
          <span className="flex items-center gap-2 text-xs text-gray-600">
            {vrijednost.length > 0 && <span className="tabular-nums">Izabrano: {vrijednost.length}</span>}
            <ChevronDown size={16} aria-hidden="true" className={otvoreno ? 'rotate-180' : ''} />
          </span>
        </button>
      </h4>

      {!otvoreno && vrijednost.length > 0 && (
        <p className="px-4 pb-3 text-sm text-gray-700">{opisZona(vrijednost)}</p>
      )}

      {otvoreno && (
        <div id={`${id}-sadrzaj`} className="@container px-4 pb-4 pt-3 border-t border-border space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Grupa tretmana">
              {GRUPE_ZONA.map((g) => {
                const n = brojUGrupi(g.id);
                const aktivna = g.id === grupa.id;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => setGrupaId(g.id)}
                    aria-pressed={aktivna}
                    className={`px-3 py-2 rounded-lg text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                      ${aktivna ? 'bg-primary-100 text-primary-800' : 'bg-gray-100 text-gray-700 hover:bg-gray-200'}`}
                  >
                    {g.naziv}
                    {n > 0 && <span className="ms-1.5 tabular-nums">{n}</span>}
                  </button>
                );
              })}
            </div>
            <div className="flex bg-gray-100 rounded-lg p-0.5" role="group" aria-label="Figura">
              {([['z', 'Ženska'], ['m', 'Muška']] as [PolFigure, string][]).map(([k, natpis]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setFigura(k)}
                  aria-pressed={figura === k}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                    ${figura === k ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
                >
                  {natpis}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col @2xl:flex-row gap-4">
            <div className="flex flex-wrap gap-3 @2xl:max-w-[calc(100%-15rem)]">
              {pogledi.map((p) => {
                const opis = POGLEDI[figura][p];
                const [ix, iy, iw, ih] = opis.isjecak;
                const tijelo = opis.slika === 'tijelo';
                return (
                  <figure key={p} className={`max-w-full ${tijelo ? 'w-[210px]' : 'w-[320px]'}`}>
                    <div
                      className="relative overflow-hidden rounded-lg bg-white outline outline-1 -outline-offset-1 outline-black/10"
                      style={{ aspectRatio: `${iw} / ${ih}` }}
                    >
                      <img
                        src={SLIKE[figura][opis.slika]}
                        alt={opis.opis}
                        draggable={false}
                        decoding="async"
                        className="absolute max-w-none select-none"
                        style={{ width: `${(opis.sirinaSlike / iw) * 100}%`, left: `${(-ix / iw) * 100}%`, top: `${(-iy / ih) * 100}%` }}
                      />
                      {vidljive.filter((v) => v.zona.pogled === p).flatMap((v) =>
                        (v.zona.t[figura] || []).map((tacka, i) => (
                          // Tacke su precica za mis i dodir; tastaturom se iste zone biraju u spisku pored.
                          <button
                            key={`${v.oznaka}-${i}`}
                            type="button"
                            tabIndex={-1}
                            onClick={() => prebaci(v.oznaka)}
                            aria-pressed={v.izabrana}
                            aria-label={`${v.broj}, ${v.zona.naziv}`}
                            style={polozajTacke(opis, tacka)}
                            className={`absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 flex items-center justify-center
                              text-xs font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                              ${v.izabrana ? 'bg-primary-700 border-white text-white shadow-md' : 'bg-white/90 border-primary-700 text-primary-800 hover:bg-primary-50'}`}
                          >
                            {v.broj}
                          </button>
                        )),
                      )}
                    </div>
                    <figcaption className="mt-1.5 text-xs text-gray-600 text-center">{NATPIS_POGLEDA[p]}</figcaption>
                  </figure>
                );
              })}
            </div>

            <div className="flex-1 min-w-0">
              <ul className="space-y-1.5" aria-label={`Zone, ${grupa.naziv}`}>
                {vidljive.map((v) => (
                  <li key={v.oznaka}>
                    <button
                      type="button"
                      onClick={() => prebaci(v.oznaka)}
                      aria-pressed={v.izabrana}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg border text-sm text-start transition-colors
                        focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                        ${v.izabrana ? 'border-primary-700 bg-primary-50 text-primary-900 font-medium' : 'border-control bg-white text-gray-800 hover:bg-gray-50'}`}
                    >
                      <span
                        aria-hidden="true"
                        className={`shrink-0 w-6 h-6 rounded-full border-2 flex items-center justify-center text-xs font-semibold tabular-nums
                          ${v.izabrana ? 'bg-primary-700 border-primary-700 text-white' : 'bg-white border-primary-700 text-primary-800'}`}
                      >
                        {v.broj}
                      </span>
                      <span className="flex-1 min-w-0">
                        {v.zona.naziv}
                        {(v.zona.t[figura]?.length || 0) > 1 && <span className="ms-1.5 text-xs font-normal text-gray-600">obje strane</span>}
                      </span>
                      {v.izabrana && <Check size={16} aria-hidden="true" className="shrink-0 text-primary-700" />}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-gray-600">Usluge: {grupa.usluge}</p>
              <p className="mt-1 text-xs text-gray-600">Tačka označava regiju, ne mjesto uboda.</p>
            </div>
          </div>

          <div className="pt-3 border-t border-border">
            {poGrupama.length === 0 ? (
              <p className="text-sm text-gray-600">Izaberite zonu na figuri ili u spisku.</p>
            ) : (
              <div className="space-y-2">
                {poGrupama.map((g) => (
                  <div key={g.grupa} className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-bold text-gray-700 uppercase tracking-wider me-1">{g.grupa}</span>
                    {g.zone.map((z) => (
                      <span key={z.oznaka} className="inline-flex items-center ps-2.5 rounded-full border border-primary-200 bg-primary-50 text-xs text-primary-900">
                        {z.naziv}
                        <button
                          type="button"
                          onClick={() => prebaci(z.oznaka)}
                          aria-label={`Ukloni zonu ${z.naziv}`}
                          className="w-6 h-6 inline-flex items-center justify-center rounded-full text-primary-800 hover:bg-primary-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                          <X size={12} aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
