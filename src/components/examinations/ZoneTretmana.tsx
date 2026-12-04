import { useId, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import { Check, ChevronDown, X } from 'lucide-react';
import liceZ from '../../assets/zone/lice-z.webp';
import liceM from '../../assets/zone/lice-m.webp';
import tijeloZ from '../../assets/zone/tijelo-z.webp';
import tijeloM from '../../assets/zone/tijelo-m.webp';
import {
  GRUPE_ZONA, POGLEDI, oznakaZone, polozajTacke, figuraZaPol, zonePoGrupama, opisZona, nadjiZonu,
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
  bezOkvira?: boolean; // samo sadrzaj, uvijek otvoren (u prozoru za biranje)
}

interface VidljivaZona { zona: Zona; oznaka: string; broj: number; izabrana: boolean }

export default function ZoneTretmana({ vrijednost, onChange, pol, predlozeneGrupe = [], bezOkvira = false }: ZoneTretmanaProps) {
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
    <div className={bezOkvira ? '' : 'border border-border rounded-xl bg-white'}>
      {!bezOkvira && <h4>
        <button
          type="button"
          onClick={() => setOtvoreno((v) => !v)}
          aria-expanded={otvoreno}
          aria-controls={otvoreno ? `${id}-sadrzaj` : undefined}
          className="w-full flex items-center justify-between gap-3 px-4 py-3 text-start rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <span className="text-sm font-semibold text-gray-900">Zone tretmana</span>
          <span className="flex items-center gap-2 text-xs text-gray-600">
            {vrijednost.length > 0 && <span className="tabular-nums">Izabrano: {vrijednost.length}</span>}
            <ChevronDown size={16} aria-hidden="true" className={otvoreno ? 'rotate-180' : ''} />
          </span>
        </button>
      </h4>}

      {!bezOkvira && !otvoreno && vrijednost.length > 0 && (
        <p className="px-4 pb-3 text-sm text-gray-700">{opisZona(vrijednost)}</p>
      )}

      {(otvoreno || bezOkvira) && (
        <div id={`${id}-sadrzaj`} className={bezOkvira ? '@container space-y-4' : '@container px-4 pb-4 pt-3 border-t border-border space-y-4'}>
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
            <div className="flex bg-border/60 rounded-xl p-1" role="group" aria-label="Figura">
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

          <div className="flex flex-col @xl:flex-row gap-4">
            <div className="flex flex-wrap gap-3 @xl:max-w-[calc(100%-15rem)]">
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
                    <span className="text-xs font-bold text-gray-700 uppercase tracking-[0.08em] me-1">{g.grupa}</span>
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

// ====================================================================
// Kartica u koloni uz pregled: figura sa danasnjim i ranijim zonama
// ====================================================================
export interface ZoneIzPosjete { datum: string; zone: string[] }

// Izvorna slika lica -> crtez glave (viewBox 300 x 226): osa lica, tjeme i razmjera.
const MJERA_GLAVE: Record<PolFigure, { osa: number; vrh: number; k: number }> = {
  z: { osa: 443, vrh: 190, k: 0.2386 },
  m: { osa: 265, vrh: 139, k: 0.456 },
};

interface Oznacena { oznaka: string; danas: boolean; kada: string; zona: Zona }

export function ZoneKartica({ danas, ranije = [], pol, onIzmijeni }: {
  danas: string[];
  ranije?: ZoneIzPosjete[];
  pol?: string | null;
  onIzmijeni?: () => void;
}) {
  const id = useId().replace(/:/g, '');
  const figura = figuraZaPol(pol);
  const mjera = MJERA_GLAVE[figura];

  // Danasnje zone, pa ranije; zona oznacena danas se ne ponavlja medju ranijim.
  const stavke: Oznacena[] = [];
  const vidjene = new Set<string>();
  const dodaj = (oznake: string[], jeDanas: boolean, dan: string) => {
    for (const oznaka of oznake) {
      const n = nadjiZonu(oznaka);
      if (!n || !n.zona.t[figura] || vidjene.has(oznaka)) continue;
      vidjene.add(oznaka);
      stavke.push({ oznaka, danas: jeDanas, kada: `${dan} · ${n.grupa.naziv.toLowerCase()}`, zona: n.zona });
    }
  };
  dodaj(danas, true, 'Danas');
  for (const r of ranije) dodaj(r.zone, false, format(parseISO(r.datum), 'd. MMM', { locale: sr }));

  const naGlavi = (s: Oznacena) => s.zona.pogled === 'lice' || s.zona.pogled === 'liceVrat';
  const glava = stavke.filter(naGlavi).map((s) => {
    const tacke = (s.zona.t[figura] || []).map(([x, y]) => [138 + (x - mjera.osa) * mjera.k, 26 + (y - mjera.vrh) * mjera.k] as [number, number]);
    const sidro = tacke.reduce((a, b) => (b[0] > a[0] ? b : a));
    return { ...s, tacke, sidro };
  });
  const pogledi = RED_POGLEDA.filter((p) => (p === 'naprijed' || p === 'nazad') && stavke.some((s) => s.zona.pogled === p));

  // Prave figure (kad crtez glave nije dovoljan): najvise dva pogleda, prvo oni sa danasnjim zonama.
  const imaVrat = stavke.some((s) => s.zona.pogled === 'liceVrat');
  const pogledStavke = (s: Oznacena): Pogled => (naGlavi(s) ? (imaVrat ? 'liceVrat' : 'lice') : s.zona.pogled);
  const prikazani: Pogled[] = [];
  for (const s of stavke) {
    const p = pogledStavke(s);
    if (!prikazani.includes(p) && prikazani.length < 2) prikazani.push(p);
  }
  // Zajednicka visina tako da figure zajedno stanu u 300 px sirine.
  const zbirOdnosa = prikazani.reduce((n, p) => n + POGLEDI[figura][p].isjecak[2] / POGLEDI[figura][p].isjecak[3], 0);
  const visinaFigura = Math.round(Math.min(340, (300 - 12 * (prikazani.length - 1)) / (zbirOdnosa || 1)));

  // Natpisi pored tacaka staju samo kad je sve na glavi, kad ih je malo i kad su rijeci kratke.
  const saNatpisima = stavke.length > 0 && stavke.length <= 4 && pogledi.length === 0
    && stavke.every((s) => s.zona.naziv.split(' ').every((r) => r.length <= 11));

  // Strana natpisa: tacke desno od ose idu desno, one na osi na stranu na kojoj je manje natpisa.
  const naStrani = { lijevo: 0, desno: 0 };
  const natpisi = [...glava].sort((a, b) => a.sidro[1] - b.sidro[1]).map((s) => {
    const desno = s.sidro[0] > 142 || naStrani.desno < naStrani.lijevo;
    naStrani[desno ? 'desno' : 'lijevo']++;
    return { ...s, desno, vrh: s.sidro[1] - 18, visina: 18 + Math.ceil(s.zona.naziv.length / 11) * 18 };
  });
  for (const strana of [false, true]) {
    let dno = -Infinity;
    for (const n of natpisi.filter((x) => x.desno === strana)) {
      n.vrh = Math.max(n.vrh, dno + 4);
      dno = n.vrh + n.visina;
    }
  }

  // Ista posjeta i grupa u jednom redu spiska ispod figura.
  const redovi: { kada: string; danas: boolean; nazivi: string[] }[] = [];
  for (const s of stavke) {
    const red = redovi.find((r) => r.kada === s.kada);
    if (red) red.nazivi.push(s.zona.naziv);
    else redovi.push({ kada: s.kada, danas: s.danas, nazivi: [s.zona.naziv] });
  }

  const crtezGlave = (
    <svg aria-hidden="true" width="300" height="226" viewBox="0 0 300 226" className="block max-w-full h-auto">
      <defs>
        <radialGradient id={`${id}-sjaj`} cx="46%" cy="46%" r="52%">
          <stop offset="0" stopColor="var(--color-primary-100)" stopOpacity="0.95" />
          <stop offset="0.6" stopColor="var(--color-primary-50)" stopOpacity="0.6" />
          <stop offset="1" stopColor="var(--color-surface)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-glava`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--color-primary-400)" />
          <stop offset="1" stopColor="var(--color-primary-200)" />
        </linearGradient>
        <linearGradient id={`${id}-ramena`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--color-primary-200)" />
          <stop offset="0.6" stopColor="var(--color-primary-100)" stopOpacity="0.6" />
          <stop offset="1" stopColor="var(--color-surface)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <circle cx="138" cy="108" r="128" fill={`url(#${id}-sjaj)`} />
      <path d="M112 152 q0 20 -12 26 q-52 12 -62 48 h200 q-10 -36 -62 -48 q-12 -6 -12 -26 z" fill={`url(#${id}-ramena)`} />
      <ellipse cx="138" cy="94" rx="54" ry="68" fill={`url(#${id}-glava)`} />
      {saNatpisima && (
        <g fill="none" stroke="var(--color-primary-700)" strokeWidth="1" opacity="0.55">
          {natpisi.map((n) => {
            const y = n.vrh + 18;
            const r = n.danas ? 15 : 12;
            // Od natpisa do ruba tacke.
            const [x1, y1, x2, y2] = n.desno ? [n.sidro[0] + r, n.sidro[1], 210, y] : [90, y, n.sidro[0] - r, n.sidro[1]];
            return x2 > x1 ? <path key={n.oznaka} d={`M${x1.toFixed(1)} ${y1.toFixed(1)} L${x2.toFixed(1)} ${y2.toFixed(1)}`} /> : null;
          })}
        </g>
      )}
      {glava.flatMap((s) => s.tacke.map(([x, y], i) => (s.danas ? (
        <g key={`${s.oznaka}-${i}`}>
          <circle cx={x} cy={y} r="13" fill="var(--color-surface)" opacity="0.55" />
          <circle cx={x} cy={y} r="13" fill="none" stroke="var(--color-primary-700)" strokeWidth="1.25" />
          <circle cx={x} cy={y} r="5.5" fill="var(--color-primary-700)" />
        </g>
      ) : (
        <g key={`${s.oznaka}-${i}`}>
          <circle cx={x} cy={y} r="10" fill="var(--color-surface)" opacity="0.5" />
          <circle cx={x} cy={y} r="10" fill="none" stroke="var(--color-surface)" strokeWidth="1" />
          <circle cx={x} cy={y} r="4" fill="var(--color-surface)" stroke="var(--color-primary-700)" strokeWidth="0.75" />
        </g>
      ))))}
    </svg>
  );

  return (
    <section aria-labelledby={`${id}-naslov`} className="kartica px-5 pt-[18px] pb-4">
      <div className="flex items-center justify-between gap-3">
        <h4 id={`${id}-naslov`} className="text-sm font-semibold text-gray-900">Zone tretmana</h4>
        {onIzmijeni && (
          <button
            type="button"
            onClick={onIzmijeni}
            className="min-h-6 px-1.5 -me-1.5 rounded-md text-[13px] font-medium text-primary-700 transition-colors hover:bg-primary-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            {danas.length ? 'Izmijeni zone' : 'Izaberi zone'}
          </button>
        )}
      </div>

      {saNatpisima || stavke.length === 0 ? (
        <div className="relative w-[300px] max-w-full mx-auto mt-1.5">
          {crtezGlave}
          {saNatpisima && natpisi.map((n) => (
            <div
              key={n.oznaka}
              className="absolute w-[86px] leading-tight"
              style={{ top: n.vrh, left: n.desno ? 214 : 0 }}
            >
              <p className={`text-xs whitespace-nowrap ${n.danas ? 'font-semibold text-primary-700' : 'text-gray-600'}`}>{n.kada}</p>
              <p className="text-[15px] font-semibold text-gray-900">{n.zona.naziv}</p>
            </div>
          ))}
          {stavke.length === 0 && (
            <p className="absolute inset-x-0 bottom-1 text-center text-[13px] text-gray-600">Još nema označenih zona.</p>
          )}
        </div>
      ) : (
        <>
          {/* Vise zona ili zone na tijelu: samo prave figure, bez crteza, sto vece u sirini kartice */}
          <div className="flex items-end justify-center gap-3 mt-2.5">
            {prikazani.map((p) => {
              const opis = POGLEDI[figura][p];
              const [ix, iy, iw, ih] = opis.isjecak;
              return (
                <div
                  key={p}
                  aria-hidden="true"
                  className="relative shrink-0 overflow-hidden rounded-xl outline outline-1 -outline-offset-1 outline-black/10"
                  style={{ height: visinaFigura, aspectRatio: `${iw} / ${ih}` }}
                >
                  <img
                    src={SLIKE[figura][opis.slika]}
                    alt=""
                    draggable={false}
                    decoding="async"
                    className="absolute max-w-none select-none"
                    style={{ width: `${(opis.sirinaSlike / iw) * 100}%`, left: `${(-ix / iw) * 100}%`, top: `${(-iy / ih) * 100}%` }}
                  />
                  {stavke.filter((s) => pogledStavke(s) === p).flatMap((s) => (s.zona.t[figura] || []).map((t, i) => (
                    <span
                      key={`${s.oznaka}-${i}`}
                      style={polozajTacke(opis, t)}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
                        s.danas ? 'w-4 h-4 bg-primary-700 border-white shadow' : 'w-3 h-3 bg-white border-primary-700'
                      }`}
                    />
                  )))}
                </div>
              );
            })}
          </div>
          <ul className="mt-3 space-y-2">
            {redovi.map((r) => (
              <li key={r.kada} className="leading-tight">
                <span className={`block text-xs ${r.danas ? 'font-semibold text-primary-700' : 'text-gray-600'}`}>{r.kada}</span>
                <span className="block text-sm font-semibold text-gray-900">{r.nazivi.join(', ')}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
