import { useId, useMemo, useState, type MouseEvent } from 'react';
import { format, parseISO } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import { ChevronDown, Plus, RotateCcw, Trash2, X, Check } from 'lucide-react';
import liceZ from '../../assets/zone/lice-z.webp';
import liceM from '../../assets/zone/lice-m.webp';
import tijeloZ from '../../assets/zone/tijelo-z.webp';
import tijeloM from '../../assets/zone/tijelo-m.webp';
import {
  GRUPE_ZONA, POGLEDI, NATPIS_POGLEDA, oznakaZone, polozajTacke, figuraZaPol, zonePoGrupama, opisZona, nadjiZonu, oznakaStrane, rastaviOznaku, tackeOznake, nazivOznake, nazivStrane,
  dodatneTacke, zapisiTacku, nazivTacke, jeDodatnaTacka,
  type PolFigure, type Pogled, type Zona, type Tacka, type OpisPogleda,
} from '../../lib/zoneTretmana';

const DUGME_ZONA = `inline-flex items-center gap-2 min-h-10 px-3.5 rounded-xl border border-border bg-white text-sm font-medium text-gray-900
  transition-colors hover:bg-background focus:outline-none focus-visible:ring-2 focus-visible:ring-focus`;

const SLIKE: Record<PolFigure, Record<'lice' | 'tijelo', string>> = {
  z: { lice: liceZ, tijelo: tijeloZ },
  m: { lice: liceM, tijelo: tijeloM },
};
const RED_POGLEDA: Pogled[] = ['lice', 'liceVrat', 'naprijed', 'nazad'];

// Dodatna tacka (doktor je postavlja sam) je kvadratic u toploj boji, da se razlikuje od okruglih zona.
const ZNAK_TACKE = 'rounded-md bg-accent-700 border-2 border-white text-white shadow-md';

/** Isjecak izvorne slike za jedan pogled (lice, tijelo sprijeda…). */
function SlikaPogleda({ figura, opis, alt = '' }: { figura: PolFigure; opis: OpisPogleda; alt?: string }) {
  const [ix, iy, iw, ih] = opis.isjecak;
  return (
    <img
      src={SLIKE[figura][opis.slika]}
      alt={alt}
      draggable={false}
      decoding="async"
      className="absolute max-w-none select-none pointer-events-none"
      style={{ width: `${(opis.sirinaSlike / iw) * 100}%`, left: `${(-ix / iw) * 100}%`, top: `${(-iy / ih) * 100}%` }}
    />
  );
}

/**
 * Slika regije za zakazanu uslugu, sa zonama te usluge kao predlogom (npr. na Pocetnoj).
 * Vraca null kad nijedna grupa nema zona za figuru pacijenta.
 */
export function SlikaRegije({ grupe, pol, visinaLica = 180, visinaTijela = 250, className = '' }: {
  grupe: string[];
  pol?: string | null;
  visinaLica?: number;
  visinaTijela?: number;
  className?: string;
}) {
  const figura = figuraZaPol(pol);
  const grupa = grupe.map((gid) => GRUPE_ZONA.find((g) => g.id === gid)).find((g) => g && g.zone.some((z) => z.t[figura]));
  if (!grupa) return null;
  const zone = grupa.zone.filter((z) => z.t[figura]);
  // Kao na kartici u kartonu: kad neka zona ide do vrata, lice se prikazuje sa vratom.
  const naGlavi = (p: Pogled) => p === 'lice' || p === 'liceVrat';
  const imaVrat = zone.some((z) => z.pogled === 'liceVrat');
  const prikazni = (p: Pogled): Pogled => (naGlavi(p) ? (imaVrat ? 'liceVrat' : 'lice') : p);
  const pogled = prikazni(RED_POGLEDA.find((p) => zone.some((z) => z.pogled === p)) || zone[0].pogled);
  const opis = POGLEDI[figura][pogled];
  const [, , iw, ih] = opis.isjecak;
  return (
    <div
      className={`relative overflow-hidden rounded-2xl bg-white outline outline-1 -outline-offset-1 outline-black/10 ${className}`}
      style={{ height: opis.slika === 'tijelo' ? visinaTijela : visinaLica, aspectRatio: `${iw} / ${ih}` }}
    >
      <SlikaPogleda figura={figura} opis={opis} />
      {zone.filter((z) => prikazni(z.pogled) === pogled).flatMap((z) => (z.t[figura] || []).map((t, i) => (
        <span
          key={`${z.id}-${i}`}
          style={polozajTacke(opis, t)}
          className="absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-primary-700 bg-white/80"
        />
      )))}
    </div>
  );
}

/** Mjesto klika na isjecku, preracunato u piksele izvorne slike. */
function tackaIzKlika(e: MouseEvent<HTMLElement>, opis: OpisPogleda): Tacka {
  const r = e.currentTarget.getBoundingClientRect();
  const [ix, iy, iw, ih] = opis.isjecak;
  return [ix + ((e.clientX - r.left) / r.width) * iw, iy + ((e.clientY - r.top) / r.height) * ih];
}

interface ZoneTretmanaProps {
  vrijednost: string[];
  onChange: (zone: string[]) => void;
  pol?: string | null;
  predlozeneGrupe?: string[]; // grupe koje odgovaraju zakazanim uslugama
  bezOkvira?: boolean; // samo sadrzaj, uvijek otvoren (u prozoru za biranje)
}

interface VidljivaZona { zona: Zona; oznaka: string; broj: number; strane: Set<number>; izabrana: boolean; djelimicno: boolean }

export default function ZoneTretmana({ vrijednost, onChange, pol, predlozeneGrupe = [], bezOkvira = false }: ZoneTretmanaProps) {
  const id = useId();
  const [otvoreno, setOtvoreno] = useState(vrijednost.length > 0 || predlozeneGrupe.length > 0);
  const [figura, setFigura] = useState<PolFigure>(figuraZaPol(pol));
  const [grupaId, setGrupaId] = useState(
    () => predlozeneGrupe[0] || GRUPE_ZONA.find((g) => vrijednost.some((o) => o.startsWith(`${g.id}.`)))?.id || GRUPE_ZONA[0].id,
  );

  // Cista slika sa doktorovim tackama: predlozene tacke su sklonjene, klik na sliku dodaje tacku.
  // Ako je ranije radio samo svoje tacke, prozor se otvara tako, da se predlozene ne vrate same.
  const [dodajem, setDodajem] = useState(
    () => dodatneTacke(vrijednost).length > 0 && vrijednost.every(jeDodatnaTacka),
  );

  const grupa = GRUPE_ZONA.find((g) => g.id === grupaId) || GRUPE_ZONA[0];
  const tacke = useMemo(() => dodatneTacke(vrijednost), [vrijednost]);
  const tackeFigure = tacke.filter((t) => t.tacka.figura === figura);
  const izabrane = useMemo(() => new Set(vrijednost), [vrijednost]);
  const poGrupama = useMemo(() => zonePoGrupama(vrijednost), [vrijednost]);

  // Koje tacke zone su izabrane: cijela zona ("grupa.zona") ili pojedine strane ("grupa.zona@1").
  const izabraneStrane = (oznaka: string, n: number): Set<number> => {
    if (izabrane.has(oznaka)) return new Set(Array.from({ length: n }, (_, i) => i));
    return new Set(Array.from({ length: n }, (_, i) => i).filter((i) => izabrane.has(oznakaStrane(oznaka, i))));
  };

  // Zone koje ova figura ima, sa brojem koji ih veze za tacku na slici.
  const vidljive: VidljivaZona[] = grupa.zone
    .filter((z) => z.t[figura])
    .map((zona, i) => {
      const oznaka = oznakaZone(grupa.id, zona.id);
      const strane = izabraneStrane(oznaka, zona.t[figura]!.length);
      return { zona, oznaka, broj: i + 1, strane, izabrana: strane.size > 0, djelimicno: strane.size > 0 && strane.size < zona.t[figura]!.length };
    });
  // Pogledi grupe, i oni na kojima vec stoje dodatne tacke ove figure.
  const pogledi = RED_POGLEDA.filter((p) => vidljive.some((v) => v.zona.pogled === p) || tackeFigure.some((t) => t.tacka.pogled === p));

  const bezZone = (oznaka: string) => vrijednost.filter((o) => rastaviOznaku(o).osnova !== oznaka);

  // Spisak: cijela zona se ukljucuje, ili se uklanja sa svim stranama.
  function prebaci(v: VidljivaZona) {
    onChange(v.izabrana ? bezZone(v.oznaka) : [...vrijednost, v.oznaka]);
  }

  // Tacka na slici: samo ta strana se ukljucuje ili uklanja.
  function prebaciStranu(v: VidljivaZona, strana: number) {
    const n = v.zona.t[figura]?.length || 1;
    if (n < 2) return prebaci(v);
    const strane = new Set(v.strane);
    if (strane.has(strana)) strane.delete(strana);
    else strane.add(strana);
    const nove = strane.size === n ? [v.oznaka] : [...strane].sort().map((i) => oznakaStrane(v.oznaka, i));
    onChange([...bezZone(v.oznaka), ...nove]);
  }

  // Brise predlozene zone ove grupe (i izabrane) i ostavlja cistu sliku za doktorove tacke.
  function obrisiPredlozene() {
    onChange(vrijednost.filter((o) => !o.startsWith(`${grupa.id}.`)));
    setDodajem(true);
  }

  function ukloniOznaku(oznaka: string) {
    onChange(vrijednost.filter((o) => o !== oznaka));
  }

  function dodajTacku(e: MouseEvent<HTMLDivElement>, pogled: Pogled) {
    if (!dodajem) return;
    const [x, y] = tackaIzKlika(e, POGLEDI[figura][pogled]);
    onChange([...vrijednost, zapisiTacku({ figura, pogled, x, y, naziv: '' })]);
  }

  function preimenujTacku(indeks: number, naziv: string) {
    const t = tacke.find((x) => x.indeks === indeks);
    if (!t) return;
    onChange(vrijednost.map((o, i) => (i === indeks ? zapisiTacku({ ...t.tacka, naziv }) : o)));
  }

  function ukloniTacku(indeks: number) {
    onChange(vrijednost.filter((_, i) => i !== indeks));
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

          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {dodajem ? (
              <button type="button" onClick={() => setDodajem(false)} className={DUGME_ZONA}>
                <RotateCcw size={16} aria-hidden="true" />
                Vrati predložene tačke
              </button>
            ) : (
              <>
                <button type="button" onClick={() => setDodajem(true)} className={DUGME_ZONA}>
                  <Plus size={16} aria-hidden="true" />
                  Dodaj svoju tačku
                </button>
                <button type="button" onClick={obrisiPredlozene} className={DUGME_ZONA}>
                  <Trash2 size={16} aria-hidden="true" />
                  Obriši predložene tačke
                </button>
              </>
            )}
            <p className="text-[13px] text-gray-600" aria-live="polite">
              {dodajem
                ? 'Predložene tačke su sklonjene. Kliknite na sliku gdje želite svoju tačku, možete dodati više zaredom.'
                : 'Predložene tačke možete obrisati i na čistoj slici staviti svoje.'}
            </p>
          </div>

          <div className="flex flex-col @xl:flex-row gap-4">
            <div className="flex flex-wrap gap-3 @xl:max-w-[calc(100%-15rem)]">
              {pogledi.map((p) => {
                const opis = POGLEDI[figura][p];
                const [, , iw, ih] = opis.isjecak;
                const tijelo = opis.slika === 'tijelo';
                return (
                  <figure key={p} className={`max-w-full ${tijelo ? 'w-[210px]' : 'w-[320px]'}`}>
                    <div
                      onClick={(e) => dodajTacku(e, p)}
                      className={`relative overflow-hidden rounded-lg bg-white outline -outline-offset-1 transition-[outline-color]
                        ${dodajem ? 'outline-2 outline-accent-600 cursor-crosshair' : 'outline-1 outline-black/10'}`}
                      style={{ aspectRatio: `${iw} / ${ih}` }}
                    >
                      <SlikaPogleda figura={figura} opis={opis} alt={opis.opis} />
                      {/* Dok doktor dodaje svoje tacke slika je cista: bez zona usluge, samo njegove tacke. */}
                      {!dodajem && vidljive.filter((v) => v.zona.pogled === p).flatMap((v) =>
                        (v.zona.t[figura] || []).map((tacka, i, sve) => (
                          // Tacke su precica za mis i dodir; svaka strana se bira i uklanja posebno. Tastaturom se zone biraju u spisku pored.
                          <button
                            key={`${v.oznaka}-${i}`}
                            type="button"
                            tabIndex={-1}
                            onClick={() => prebaciStranu(v, i)}
                            aria-pressed={v.strane.has(i)}
                            aria-label={`${v.broj}, ${sve.length > 1 ? nazivOznake(v.zona, i) : v.zona.naziv}`}
                            title={v.strane.has(i) ? 'Dodirnite da uklonite ovu tačku' : 'Dodirnite da izaberete ovu tačku'}
                            style={polozajTacke(opis, tacka)}
                            className={`absolute -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full border-2 flex items-center justify-center
                              text-xs font-semibold tabular-nums transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                              ${v.strane.has(i) ? 'bg-primary-700 border-white text-white shadow-md' : 'bg-white/90 border-primary-700 text-primary-800 hover:bg-primary-50'}`}
                          >
                            {v.broj}
                          </button>
                        )),
                      )}
                      {tackeFigure.filter((t) => t.tacka.pogled === p).map((t) => (
                        <span
                          key={`tacka-${t.indeks}`}
                          aria-hidden="true"
                          title={nazivTacke(t.tacka, t.broj)}
                          style={polozajTacke(opis, [t.tacka.x, t.tacka.y])}
                          className={`absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 flex items-center justify-center text-[11px] font-semibold tabular-nums pointer-events-none ${ZNAK_TACKE}`}
                        >
                          {t.broj}
                        </span>
                      ))}
                    </div>
                    <figcaption className="mt-1.5 text-xs text-gray-600 text-center">{NATPIS_POGLEDA[p]}</figcaption>
                  </figure>
                );
              })}
            </div>

            <div className="flex-1 min-w-0">
              {!dodajem && (<>
              <ul className="space-y-1.5" aria-label={`Zone, ${grupa.naziv}`}>
                {vidljive.map((v) => (
                  <li key={v.oznaka}>
                    <button
                      type="button"
                      onClick={() => prebaci(v)}
                      aria-pressed={v.djelimicno ? 'mixed' : v.izabrana}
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
                        {(v.zona.t[figura]?.length || 0) > 1 && (
                          <span className="ms-1.5 text-xs font-normal text-gray-600">
                            {v.djelimicno ? `samo ${nazivStrane(v.zona, [...v.strane][0])}` : 'obje strane'}
                          </span>
                        )}
                      </span>
                      {v.izabrana && <Check size={16} aria-hidden="true" className="shrink-0 text-primary-700" />}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-gray-600">Usluge: {grupa.usluge}</p>
              <p className="mt-1 text-xs text-gray-600">Tačka označava regiju, ne mjesto uboda.</p>
              <p className="mt-1 text-xs text-gray-600">Na slici svaku tačku birate i uklanjate posebno, npr. samo jednu stranu.</p>
              </>)}
              {dodajem && tacke.length === 0 && (
                <p className="text-sm text-gray-600">Još nema vaših tačaka. Kliknite na sliku da dodate prvu.</p>
              )}

              {tacke.length > 0 && (
                <div className={dodajem ? '' : 'mt-4'}>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600 mb-1.5">Vaše tačke</p>
                  <ul className="space-y-1.5">
                    {tacke.map((t) => (
                      <li key={`tacka-${t.indeks}`} className="flex items-center gap-2">
                        <span aria-hidden="true" className={`shrink-0 w-6 h-6 flex items-center justify-center text-[11px] font-semibold tabular-nums ${ZNAK_TACKE} shadow-none border-accent-700`}>
                          {t.broj}
                        </span>
                        <input
                          value={t.tacka.naziv}
                          onChange={(e) => preimenujTacku(t.indeks, e.target.value)}
                          maxLength={40}
                          placeholder={`Tačka ${t.broj}`}
                          aria-label={`Naziv tačke ${t.broj}`}
                          className="flex-1 min-w-0 min-h-9 px-2.5 py-1.5 border border-control rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-focus"
                        />
                        <span className="hidden sm:block shrink-0 text-[13px] text-gray-600">
                          {NATPIS_POGLEDA[t.tacka.pogled]}{t.tacka.figura !== figura ? (t.tacka.figura === 'z' ? ', ženska' : ', muška') : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() => ukloniTacku(t.indeks)}
                          aria-label={`Ukloni tačku ${nazivTacke(t.tacka, t.broj)}`}
                          title="Ukloni tačku"
                          className="shrink-0 inline-flex items-center justify-center size-9 rounded-lg text-gray-600 transition-colors hover:bg-danger-surface hover:text-danger-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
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
                          onClick={() => ukloniOznaku(z.oznaka)}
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

interface Oznacena { oznaka: string; danas: boolean; kada: string; zona: Zona; naziv: string; t: Tacka[] }
interface OznacenaTacka { kljuc: string; danas: boolean; kada: string; naziv: string; pogled: Pogled; t: Tacka }

export function ZoneKartica({ danas, ranije = [], pol, predlozeneGrupe = [], onIzmijeni }: {
  danas: string[];
  ranije?: ZoneIzPosjete[];
  pol?: string | null;
  predlozeneGrupe?: string[]; // grupe za zakazane usluge: dok nista nije oznaceno, kartica pokazuje njihovu regiju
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
      const t = n ? tackeOznake(n.zona, n.strana, figura) : [];
      if (!n || t.length === 0 || vidjene.has(oznaka)) continue;
      vidjene.add(oznaka);
      stavke.push({ oznaka, danas: jeDanas, kada: `${dan} · ${n.grupa.naziv.toLowerCase()}`, zona: n.zona, naziv: nazivOznake(n.zona, n.strana), t });
    }
  };
  const danKratko = (datum: string) => format(parseISO(datum), 'd. MMM', { locale: sr });
  dodaj(danas, true, 'Danas');
  for (const r of ranije) dodaj(r.zone, false, danKratko(r.datum));

  // Tacke koje je doktor sam postavio (samo one na figuri ovog pacijenta).
  const tackeD: OznacenaTacka[] = [];
  const dodajTacke = (oznake: string[], jeDanas: boolean, dan: string, kljuc: string) => {
    for (const t of dodatneTacke(oznake)) {
      if (t.tacka.figura !== figura) continue;
      tackeD.push({ kljuc: `${kljuc}-${t.indeks}`, danas: jeDanas, kada: `${dan} · vaše tačke`, naziv: nazivTacke(t.tacka, t.broj), pogled: t.tacka.pogled, t: [t.tacka.x, t.tacka.y] });
    }
  };
  dodajTacke(danas, true, 'Danas', 'd');
  ranije.forEach((r, i) => dodajTacke(r.zone, false, danKratko(r.datum), `r${i}`));

  // Dok nista nije oznaceno, a termin ima uslugu sa zonama: slika te regije sa zonama usluge kao predlogom.
  const predlog = stavke.length === 0 && tackeD.length === 0
    ? predlozeneGrupe.map((gid) => GRUPE_ZONA.find((g) => g.id === gid)).find((g) => g && g.zone.some((z) => z.t[figura]))
    : undefined;
  const predlozeneZone = predlog ? predlog.zone.filter((z) => z.t[figura]) : [];

  const naGlavi = (p: Pogled) => p === 'lice' || p === 'liceVrat';
  const glava = stavke.filter((s) => naGlavi(s.zona.pogled)).map((s) => {
    const tacke = s.t.map(([x, y]) => [138 + (x - mjera.osa) * mjera.k, 26 + (y - mjera.vrh) * mjera.k] as [number, number]);
    const sidro = tacke.reduce((a, b) => (b[0] > a[0] ? b : a));
    return { ...s, tacke, sidro };
  });
  const naTijelu = stavke.some((s) => !naGlavi(s.zona.pogled));

  // Prave figure (kad crtez glave nije dovoljan): najvise dva pogleda, prvo oni sa danasnjim oznakama.
  const imaVrat = [...stavke.map((s) => s.zona.pogled), ...tackeD.map((t) => t.pogled), ...predlozeneZone.map((z) => z.pogled)].includes('liceVrat');
  const prikazniPogled = (p: Pogled): Pogled => (naGlavi(p) ? (imaVrat ? 'liceVrat' : 'lice') : p);
  const redPojavljivanja = [
    ...stavke.filter((s) => s.danas).map((s) => s.zona.pogled),
    ...tackeD.filter((t) => t.danas).map((t) => t.pogled),
    ...stavke.filter((s) => !s.danas).map((s) => s.zona.pogled),
    ...tackeD.filter((t) => !t.danas).map((t) => t.pogled),
    ...predlozeneZone.map((z) => z.pogled),
  ];
  const prikazani: Pogled[] = [];
  for (const p of redPojavljivanja.map(prikazniPogled)) {
    if (!prikazani.includes(p) && prikazani.length < 2) prikazani.push(p);
  }
  // Zajednicka visina tako da figure zajedno stanu u 300 px sirine.
  const zbirOdnosa = prikazani.reduce((n, p) => n + POGLEDI[figura][p].isjecak[2] / POGLEDI[figura][p].isjecak[3], 0);
  const visinaFigura = Math.round(Math.min(340, (300 - 12 * (prikazani.length - 1)) / (zbirOdnosa || 1)));

  // Natpisi pored tacaka staju samo kad je sve na glavi, kad ih je malo i kad su rijeci kratke.
  const saNatpisima = stavke.length > 0 && stavke.length <= 4 && !naTijelu && tackeD.length === 0
    && stavke.every((s) => s.naziv.split(' ').every((r) => r.length <= 11));
  const prazno = stavke.length === 0 && tackeD.length === 0 && !predlog;

  // Strana natpisa: tacke desno od ose idu desno, one na osi na stranu na kojoj je manje natpisa.
  const naStrani = { lijevo: 0, desno: 0 };
  const natpisi = [...glava].sort((a, b) => a.sidro[1] - b.sidro[1]).map((s) => {
    const desno = s.sidro[0] > 142 || naStrani.desno < naStrani.lijevo;
    naStrani[desno ? 'desno' : 'lijevo']++;
    return { ...s, desno, vrh: s.sidro[1] - 18, visina: 18 + Math.ceil(s.naziv.length / 11) * 18 };
  });
  for (const strana of [false, true]) {
    let dno = -Infinity;
    for (const n of natpisi.filter((x) => x.desno === strana)) {
      n.vrh = Math.max(n.vrh, dno + 4);
      dno = n.vrh + n.visina;
    }
  }

  // Ista posjeta i grupa u jednom redu spiska ispod figura.
  const redovi: { kada: string; danas: boolean; tacka: boolean; nazivi: string[] }[] = [];
  const uRed = (kada: string, jeDanas: boolean, tacka: boolean, naziv: string) => {
    const red = redovi.find((r) => r.kada === kada);
    if (red) red.nazivi.push(naziv);
    else redovi.push({ kada, danas: jeDanas, tacka, nazivi: [naziv] });
  };
  for (const s of stavke.filter((x) => x.danas)) uRed(s.kada, true, false, s.naziv);
  for (const t of tackeD.filter((x) => x.danas)) uRed(t.kada, true, true, t.naziv);
  for (const s of stavke.filter((x) => !x.danas)) uRed(s.kada, false, false, s.naziv);
  for (const t of tackeD.filter((x) => !x.danas)) uRed(t.kada, false, true, t.naziv);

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

      {saNatpisima || prazno ? (
        <div className="relative w-[300px] max-w-full mx-auto mt-1.5">
          {crtezGlave}
          {saNatpisima && natpisi.map((n) => (
            <div
              key={n.oznaka}
              className="absolute w-[86px] leading-tight"
              style={{ top: n.vrh, left: n.desno ? 214 : 0 }}
            >
              <p className={`text-xs whitespace-nowrap ${n.danas ? 'font-semibold text-primary-700' : 'text-gray-600'}`}>{n.kada}</p>
              <p className="text-[15px] font-semibold text-gray-900">{n.naziv}</p>
            </div>
          ))}
          {prazno && (
            <p className="absolute inset-x-0 bottom-1 text-center text-[13px] text-gray-600">Još nema označenih zona.</p>
          )}
        </div>
      ) : (
        <>
          {/* Vise oznaka, zone na tijelu, vase tacke ili predlog za zakazanu uslugu: prave figure, sto vece u sirini kartice */}
          <div className="flex items-end justify-center gap-3 mt-2.5">
            {prikazani.map((p) => {
              const opis = POGLEDI[figura][p];
              const [, , iw, ih] = opis.isjecak;
              const naOvom = (q: Pogled) => prikazniPogled(q) === p;
              const sadrzaj = (
                <>
                  <SlikaPogleda figura={figura} opis={opis} />
                  {predlozeneZone.filter((z) => naOvom(z.pogled)).flatMap((z) => (z.t[figura] || []).map((t, i) => (
                    <span
                      key={`predlog-${z.id}-${i}`}
                      style={polozajTacke(opis, t)}
                      className="absolute -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border-2 border-primary-700 bg-white/80"
                    />
                  )))}
                  {stavke.filter((s) => naOvom(s.zona.pogled)).flatMap((s) => s.t.map((t, i) => (
                    <span
                      key={`${s.oznaka}-${i}`}
                      style={polozajTacke(opis, t)}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
                        s.danas ? 'w-4 h-4 bg-primary-700 border-white shadow' : 'w-3 h-3 bg-white border-primary-700'
                      }`}
                    />
                  )))}
                  {tackeD.filter((t) => naOvom(t.pogled)).map((t) => (
                    <span
                      key={t.kljuc}
                      style={polozajTacke(opis, t.t)}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 border-2 ${
                        t.danas ? 'w-4 h-4 rounded-[5px] bg-accent-700 border-white shadow' : 'w-3 h-3 rounded-[3px] bg-white border-accent-700'
                      }`}
                    />
                  ))}
                </>
              );
              const okvir = 'relative shrink-0 overflow-hidden rounded-xl outline outline-1 -outline-offset-1 outline-black/10';
              const velicina = { height: visinaFigura, aspectRatio: `${iw} / ${ih}` };
              // Predlog vodi pravo na biranje zona: klik na sliku otvara prozor.
              return predlog && onIzmijeni ? (
                <button
                  key={p}
                  type="button"
                  onClick={onIzmijeni}
                  aria-label={`Izaberi zone za uslugu ${predlog.naziv}`}
                  className={`${okvir} transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2`}
                  style={velicina}
                >
                  {sadrzaj}
                </button>
              ) : (
                <div key={p} aria-hidden="true" className={okvir} style={velicina}>{sadrzaj}</div>
              );
            })}
          </div>

          {predlog ? (
            <div className="mt-3 leading-tight">
              <span className="block text-xs font-semibold text-primary-700">Zakazano · {predlog.naziv.toLowerCase()}</span>
              <span className="block text-sm font-semibold text-gray-900">{predlozeneZone.map((z) => z.naziv).join(', ')}</span>
              <p className="mt-1.5 text-[13px] leading-snug text-gray-600">
                Na slici su zone ove usluge. Izaberite one koje radite danas ili dodajte svoju tačku.
              </p>
            </div>
          ) : (
            <ul className="mt-3 space-y-2">
              {redovi.map((r) => (
                <li key={r.kada} className="leading-tight">
                  <span className={`flex items-center gap-1.5 text-xs ${r.danas ? 'font-semibold text-primary-700' : 'text-gray-600'}`}>
                    <span aria-hidden="true" className={`size-2 shrink-0 ${r.tacka ? 'rounded-[2px] bg-accent-700' : 'rounded-full bg-primary-700'}`} />
                    {r.kada}
                  </span>
                  <span className="block text-sm font-semibold text-gray-900">{r.nazivi.join(', ')}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
