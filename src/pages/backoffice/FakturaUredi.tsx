import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { addDays, format } from 'date-fns';
import { ArrowLeft, Plus, Search, Trash2 } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import PravnoLiceForma from '../../components/backoffice/PravnoLiceForma';
import { useAuth } from '../../contexts/AuthContext';
import { useCalendar } from '../../contexts/CalendarContext';
import {
  NACINI, NAZIV_DRZAVE, OSLOBODJENJA, OSNOVNA_STOPA, STOPE, broj, cijenaBezPdv, fiskalizuj, kupacIz, novac,
  obracunajStavku, posljednjiPodaciZaUplatu, r4, sacuvajNacrt, ucitajFakturu, ucitajPravnaLica, zbir,
  type NacinPlacanja, type PravnoLice, type ProdavacSnimak, type Stavka,
} from '../../lib/fakture';

// Izrada i izmjena nacrta fakture. Izdata faktura se ovdje ne otvara (zaključana je u bazi).

interface Red {
  kljuc: string;
  service_id: string | null;
  naziv: string;
  jedinica: string;
  kolicina: string;
  cijena: string;   // bez PDV-a
  popust: string;
  stopa: number;
}

const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-focus';
const MALO = 'w-full min-h-9 px-2 py-1.5 border border-control rounded-lg bg-white text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-focus';
const danas = () => format(new Date(), 'yyyy-MM-dd');
let brojac = 0;
const noviKljuc = () => `r${Date.now()}-${brojac++}`;
const tekstBroja = (n: number) => String(n).replace('.', ',');

function uStavku(r: Red, i: number): Stavka {
  return obracunajStavku({
    service_id: r.service_id, naziv: r.naziv, jedinica: r.jedinica || 'kom',
    kolicina: broj(r.kolicina), cijena: r4(broj(r.cijena)), popust_pct: Math.min(100, Math.max(0, broj(r.popust))), pdv_stopa: r.stopa,
  }, i + 1);
}

export default function FakturaUredi() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { aktivnaJedinica, services } = useCalendar();

  const [lica, setLica] = useState<PravnoLice[]>([]);
  const [kupacId, setKupacId] = useState('');
  const [pretragaKupca, setPretragaKupca] = useState('');
  const [datumIzdavanja, setDatumIzdavanja] = useState(danas());
  const [datumPrometa, setDatumPrometa] = useState(danas());
  const [rok, setRok] = useState('');
  const [nacin, setNacin] = useState<NacinPlacanja>('virman');
  const [oslobodjenje, setOslobodjenje] = useState(OSLOBODJENJA[0].kod);
  const [napomena, setNapomena] = useState('');
  const [ziro, setZiro] = useState('');
  const [banka, setBanka] = useState('');
  const [redovi, setRedovi] = useState<Red[]>([]);
  const [pretragaUsluge, setPretragaUsluge] = useState('');
  const [formaLica, setFormaLica] = useState(false);
  const [ucitava, setUcitava] = useState(true);
  const [radi, setRadi] = useState<'' | 'cuva' | 'izdaje'>('');
  const [greska, setGreska] = useState('');

  useEffect(() => {
    let ziv = true;
    (async () => {
      try {
        const [l, uplata] = await Promise.all([ucitajPravnaLica(), posljednjiPodaciZaUplatu()]);
        if (!ziv) return;
        setLica(l);
        if (id) {
          const { faktura: f, stavke } = await ucitajFakturu(id);
          if (!ziv) return;
          if (f.status !== 'nacrt') { navigate(`/backoffice/fakture/${id}`, { replace: true }); return; }
          setKupacId(f.pravno_lice_id || '');
          setDatumIzdavanja(f.datum_izdavanja);
          setDatumPrometa(f.datum_prometa || f.datum_izdavanja);
          setRok(f.rok_placanja || '');
          setNacin(f.nacin_placanja);
          if (f.pdv_oslobodjenje) setOslobodjenje(f.pdv_oslobodjenje);
          setNapomena(f.napomena || '');
          setZiro(f.prodavac?.ziro_racun || uplata.ziro_racun || '');
          setBanka(f.prodavac?.banka || uplata.banka || '');
          setRedovi(stavke.map((s) => ({
            kljuc: noviKljuc(), service_id: s.service_id, naziv: s.naziv, jedinica: s.jedinica,
            kolicina: tekstBroja(s.kolicina), cijena: tekstBroja(s.cijena), popust: s.popust_pct ? tekstBroja(s.popust_pct) : '', stopa: s.pdv_stopa,
          })));
        } else {
          setZiro(uplata.ziro_racun || '');
          setBanka(uplata.banka || '');
        }
      } catch (e) {
        if (ziv) setGreska(e instanceof Error ? e.message : 'Učitavanje nije uspjelo.');
      } finally {
        if (ziv) setUcitava(false);
      }
    })();
    return () => { ziv = false; };
  }, [id, navigate]);

  const kupac = lica.find((l) => l.id === kupacId) || null;
  const ponudjeniKupci = useMemo(() => {
    const q = pretragaKupca.trim().toLowerCase();
    return lica.filter((l) => l.aktivan && l.b2b_dozvoljen)
      .filter((l) => !q || l.naziv.toLowerCase().includes(q) || (l.pib || '').includes(q))
      .slice(0, 8);
  }, [lica, pretragaKupca]);

  const ponudjeneUsluge = useMemo(() => {
    const q = pretragaUsluge.trim().toLowerCase();
    if (q.length < 2) return [];
    return services.filter((s) => s.aktivan && s.naziv.toLowerCase().includes(q)).slice(0, 8);
  }, [services, pretragaUsluge]);

  const stavke = useMemo(() => redovi.map(uStavku), [redovi]);
  const z = useMemo(() => zbir(stavke), [stavke]);
  const imaNulu = stavke.some((s) => s.pdv_stopa === 0);

  function izaberiKupca(l: PravnoLice) {
    setKupacId(l.id);
    setPretragaKupca('');
    if (l.rok_placanja_dana && !rok) setRok(format(addDays(new Date(`${datumIzdavanja}T12:00:00`), l.rok_placanja_dana), 'yyyy-MM-dd'));
  }

  const promijeni = (kljuc: string, polje: keyof Red, v: string | number) =>
    setRedovi((rs) => rs.map((r) => (r.kljuc === kljuc ? { ...r, [polje]: v } : r)));

  function dodajUslugu(sId: string) {
    const s = services.find((x) => x.id === sId);
    if (!s) return;
    setRedovi((rs) => [...rs, {
      kljuc: noviKljuc(), service_id: s.id, naziv: s.naziv, jedinica: 'kom', kolicina: '1',
      cijena: tekstBroja(cijenaBezPdv(Number(s.cijena) || 0, OSNOVNA_STOPA)), popust: '', stopa: OSNOVNA_STOPA,
    }]);
    setPretragaUsluge('');
  }

  const dodajSlobodnu = () => setRedovi((rs) => [...rs, {
    kljuc: noviKljuc(), service_id: null, naziv: '', jedinica: 'kom', kolicina: '1', cijena: '', popust: '', stopa: OSNOVNA_STOPA,
  }]);

  function provjeri(): string | null {
    if (!aktivnaJedinica) return 'Izaberite poslovnu jedinicu u zaglavlju aplikacije.';
    if (!kupac) return 'Izaberite kupca.';
    if (!redovi.length) return 'Dodajte bar jednu stavku.';
    for (const [i, s] of stavke.entries()) {
      if (!s.naziv.trim()) return `Stavka ${i + 1} nema opis.`;
      if (!(s.kolicina > 0)) return `Stavka ${i + 1}: količina mora biti veća od nule.`;
    }
    if (z.ukupno <= 0) return 'Ukupan iznos fakture mora biti veći od nule.';
    if (nacin === 'virman' && !ziro.trim()) return 'Upišite žiro račun klinike na koji kupac plaća.';
    return null;
  }

  async function sacuvaj(izdaj: boolean) {
    setGreska('');
    const g = provjeri();
    if (g) return setGreska(g);
    setRadi(izdaj ? 'izdaje' : 'cuva');
    try {
      const j = aktivnaJedinica!;
      const prodavac: ProdavacSnimak = {
        naziv: j.naziv, adresa: j.adresa || null, grad: j.grad || null, pib: j.pib || null, pdv_broj: j.pdv_broj || null,
        telefon: j.telefon || null, email: j.email || null, logo_url: j.logo_url || null,
        ziro_racun: ziro.trim() || null, banka: banka.trim() || null,
        operater: user ? `${user.ime} ${user.prezime}`.trim() : null,
      };
      const fakturaId = await sacuvajNacrt(id || null, {
        pravno_lice_id: kupac!.id, kupac: kupacIz(kupac!), prodavac,
        datum_izdavanja: datumIzdavanja, datum_prometa: datumPrometa || null, rok_placanja: rok || null,
        nacin_placanja: nacin, pdv_oslobodjenje: imaNulu ? oslobodjenje : null, napomena: napomena.trim() || null,
        kreirao_user_id: user?.id || null,
      }, stavke);
      if (!izdaj) {
        navigate(`/backoffice/fakture/${fakturaId}`, { state: { poruka: 'Nacrt je sačuvan.' } });
        return;
      }
      const r = await fiskalizuj(fakturaId, 'izdaj');
      navigate(`/backoffice/fakture/${fakturaId}`, {
        state: r.ok ? { poruka: r.faktura?.status === 'fiskalizovana' ? 'Faktura je izdata i fiskalizovana.' : 'Faktura je izdata.' } : { greska: r.greska },
      });
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Faktura nije sačuvana.');
    } finally {
      setRadi('');
    }
  }

  if (ucitava) return <div className="py-10 text-center text-gray-500">Učitavanje…</div>;

  return (
    <div className="max-w-6xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/backoffice/fakture" className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900">
          <ArrowLeft size={16} aria-hidden="true" /> Sve fakture
        </Link>
        <p className="text-sm text-gray-600">Izdaje: <span className="font-medium text-gray-900">{aktivnaJedinica?.naziv || '—'}</span>
          {aktivnaJedinica && !aktivnaJedinica.pib && <span className="text-danger"> · jedinica nema PIB (Podešavanja → Ustanova)</span>}
        </p>
      </div>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_20rem] gap-4 items-start">
        <div className="space-y-4 min-w-0">
          {/* Kupac */}
          <Card>
            <h2 className="text-base font-semibold text-gray-900 mb-3">Kupac</h2>
            {kupac ? (
              <div className="flex flex-wrap items-start justify-between gap-3 rounded-xl bg-gray-50 p-3 text-sm">
                <div>
                  <p className="font-medium text-gray-900">{kupac.naziv}</p>
                  <p className="text-gray-600">PIB {kupac.pib || '—'}{kupac.pdv_broj ? ` · PDV ${kupac.pdv_broj}` : ''}</p>
                  <p className="text-gray-600">{[kupac.adresa, kupac.grad, NAZIV_DRZAVE[kupac.drzava]].filter(Boolean).join(', ')}</p>
                </div>
                <Button variant="secondary" size="sm" onClick={() => setKupacId('')}>Promijeni</Button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <label className="relative flex-1 min-w-[14rem]">
                    <span className="sr-only">Pretraga firme</span>
                    <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
                    <input value={pretragaKupca} onChange={(e) => setPretragaKupca(e.target.value)} placeholder="Naziv firme ili PIB" className={`${POLJE} ps-9`} />
                  </label>
                  <Button variant="secondary" onClick={() => setFormaLica(true)}><Plus size={15} /> Novo pravno lice</Button>
                </div>
                {ponudjeniKupci.length > 0 ? (
                  <ul className="rounded-xl border border-border divide-y divide-border overflow-hidden">
                    {ponudjeniKupci.map((l) => (
                      <li key={l.id}>
                        <button type="button" onClick={() => izaberiKupca(l)} className="w-full text-start px-3 py-2 text-sm hover:bg-gray-50">
                          <span className="font-medium text-gray-900">{l.naziv}</span>
                          <span className="text-gray-500"> · PIB {l.pib || '—'} · {l.grad || NAZIV_DRZAVE[l.drzava]}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-gray-500">{lica.length ? 'Nijedna firma sa dozvoljenim B2B fakturama ne odgovara pretrazi.' : 'Još nema pravnih lica. Dodajte prvu firmu.'}</p>
                )}
              </div>
            )}
          </Card>

          {/* Stavke */}
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
              <h2 className="text-base font-semibold text-gray-900">Stavke</h2>
              <p className="text-xs text-gray-500">Cijene su bez PDV-a. Usluga iz cjenovnika preračunava se iz cijene sa PDV-om.</p>
            </div>

            {redovi.length > 0 && (
              <div className="overflow-x-auto -mx-2">
                <table className="w-full min-w-[46rem] text-sm">
                  <thead className="text-gray-600">
                    <tr>
                      <th className="text-start font-medium px-2 pb-2">Opis</th>
                      <th className="text-start font-medium px-2 pb-2 w-20">Jed.</th>
                      <th className="text-end font-medium px-2 pb-2 w-20">Kol.</th>
                      <th className="text-end font-medium px-2 pb-2 w-28">Cijena</th>
                      <th className="text-end font-medium px-2 pb-2 w-20">Popust %</th>
                      <th className="text-end font-medium px-2 pb-2 w-24">PDV</th>
                      <th className="text-end font-medium px-2 pb-2 w-28">Ukupno</th>
                      <th className="w-10"><span className="sr-only">Ukloni</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {redovi.map((r, i) => (
                      <tr key={r.kljuc} className="align-top">
                        <td className="px-2 py-1">
                          <input value={r.naziv} onChange={(e) => promijeni(r.kljuc, 'naziv', e.target.value)} aria-label={`Opis stavke ${i + 1}`}
                            placeholder="Opis usluge" className={MALO} />
                        </td>
                        <td className="px-2 py-1"><input value={r.jedinica} onChange={(e) => promijeni(r.kljuc, 'jedinica', e.target.value)} aria-label={`Jedinica stavke ${i + 1}`} className={MALO} /></td>
                        <td className="px-2 py-1"><input value={r.kolicina} inputMode="decimal" onChange={(e) => promijeni(r.kljuc, 'kolicina', e.target.value)} aria-label={`Količina stavke ${i + 1}`} className={`${MALO} text-end`} /></td>
                        <td className="px-2 py-1"><input value={r.cijena} inputMode="decimal" onChange={(e) => promijeni(r.kljuc, 'cijena', e.target.value)} aria-label={`Cijena bez PDV-a, stavka ${i + 1}`} placeholder="0,00" className={`${MALO} text-end`} /></td>
                        <td className="px-2 py-1"><input value={r.popust} inputMode="decimal" onChange={(e) => promijeni(r.kljuc, 'popust', e.target.value)} aria-label={`Popust u procentima, stavka ${i + 1}`} placeholder="0" className={`${MALO} text-end`} /></td>
                        <td className="px-2 py-1">
                          <select value={r.stopa} onChange={(e) => promijeni(r.kljuc, 'stopa', Number(e.target.value))} aria-label={`Stopa PDV-a, stavka ${i + 1}`} className={`${MALO} text-end`}>
                            {STOPE.map((s) => <option key={s} value={s}>{s === 0 ? 'Oslob. 0%' : `${s}%`}</option>)}
                          </select>
                        </td>
                        <td className="px-2 py-1 text-end tabular-nums whitespace-nowrap pt-2.5 font-medium">{novac(stavke[i].ukupno)}</td>
                        <td className="px-1 py-1">
                          <button type="button" onClick={() => setRedovi((rs) => rs.filter((x) => x.kljuc !== r.kljuc))}
                            aria-label={`Ukloni stavku ${i + 1}`} className="grid place-items-center h-9 w-9 rounded-lg text-gray-500 hover:bg-danger-surface hover:text-danger-ink">
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-start gap-2">
              <div className="relative flex-1 min-w-[14rem]">
                <label className="relative block">
                  <span className="sr-only">Dodaj uslugu iz cjenovnika</span>
                  <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
                  <input value={pretragaUsluge} onChange={(e) => setPretragaUsluge(e.target.value)} placeholder="Dodaj iz cjenovnika: upišite naziv usluge" className={`${POLJE} ps-9`} />
                </label>
                {ponudjeneUsluge.length > 0 && (
                  <ul className="absolute z-10 mt-1 w-full rounded-xl border border-border bg-white shadow-lg divide-y divide-border overflow-hidden">
                    {ponudjeneUsluge.map((s) => (
                      <li key={s.id}>
                        <button type="button" onClick={() => dodajUslugu(s.id)} className="w-full flex justify-between gap-3 text-start px-3 py-2 text-sm hover:bg-gray-50">
                          <span>{s.naziv}</span>
                          <span className="tabular-nums text-gray-500 whitespace-nowrap">{novac(s.cijena)} sa PDV</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <Button variant="secondary" onClick={dodajSlobodnu}><Plus size={15} /> Slobodna stavka</Button>
            </div>
          </Card>

          {/* Datumi, plaćanje, napomena */}
          <Card>
            <h2 className="text-base font-semibold text-gray-900 mb-3">Datumi i plaćanje</h2>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Datum izdavanja</span>
                <input type="date" value={datumIzdavanja} onChange={(e) => setDatumIzdavanja(e.target.value)} className={POLJE} /></label>
              <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Datum prometa</span>
                <input type="date" value={datumPrometa} onChange={(e) => setDatumPrometa(e.target.value)} className={POLJE} /></label>
              <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Rok plaćanja</span>
                <input type="date" value={rok} onChange={(e) => setRok(e.target.value)} className={POLJE} /></label>
              <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Način plaćanja</span>
                <select value={nacin} onChange={(e) => setNacin(e.target.value as NacinPlacanja)} className={POLJE}>
                  {NACINI.map((n) => <option key={n.id} value={n.id}>{n.naziv}</option>)}
                </select></label>
              {nacin === 'virman' && (
                <>
                  <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Žiro račun klinike</span>
                    <input value={ziro} onChange={(e) => setZiro(e.target.value)} placeholder="npr. 510-0000000000000-00" className={POLJE} /></label>
                  <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Banka</span>
                    <input value={banka} onChange={(e) => setBanka(e.target.value)} className={POLJE} /></label>
                </>
              )}
              {imaNulu && (
                <label className="text-sm sm:col-span-3"><span className="block text-gray-700 font-medium mb-1">Osnov oslobođenja za stavke sa 0% PDV-a</span>
                  <select value={oslobodjenje} onChange={(e) => setOslobodjenje(e.target.value)} className={POLJE}>
                    {OSLOBODJENJA.map((o) => <option key={o.kod} value={o.kod}>{o.naziv}</option>)}
                  </select></label>
              )}
              <label className="text-sm sm:col-span-3"><span className="block text-gray-700 font-medium mb-1">Napomena na fakturi</span>
                <textarea value={napomena} onChange={(e) => setNapomena(e.target.value)} rows={2} placeholder="npr. broj ugovora ili narudžbenice" className={POLJE} /></label>
            </div>
          </Card>
        </div>

        {/* Zbir i radnje */}
        <Card className="lg:sticky lg:top-4">
          <h2 className="text-base font-semibold text-gray-900 mb-3">Ukupno</h2>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
            <dt className="text-gray-600">Iznos bez PDV-a</dt><dd className="text-end tabular-nums">{novac(z.iznos_bez_popusta)}</dd>
            {z.popust > 0 && <><dt className="text-gray-600">Popust</dt><dd className="text-end tabular-nums">−{novac(z.popust)}</dd></>}
            <dt className="text-gray-600">Osnovica</dt><dd className="text-end tabular-nums">{novac(z.osnovica)}</dd>
            {z.poStopama.map((r) => (
              <div key={r.stopa} className="contents">
                <dt className="text-gray-600">PDV {r.stopa}%</dt><dd className="text-end tabular-nums">{novac(r.pdv)}</dd>
              </div>
            ))}
            <dt className="pt-2 mt-1 border-t border-border font-semibold text-gray-900">Za uplatu</dt>
            <dd className="pt-2 mt-1 border-t border-border text-end text-lg font-semibold tabular-nums text-gray-900">{novac(z.ukupno)}</dd>
          </dl>
          {greska && <p className="mt-4 text-sm text-danger" role="alert">{greska}</p>}
          <div className="mt-5 flex flex-col gap-2">
            <Button onClick={() => void sacuvaj(true)} loading={radi === 'izdaje'} disabled={!!radi}>Izdaj i fiskalizuj</Button>
            <Button variant="secondary" onClick={() => void sacuvaj(false)} loading={radi === 'cuva'} disabled={!!radi}>Sačuvaj nacrt</Button>
          </div>
          <p className="mt-3 text-xs text-gray-500">Izdata faktura se više ne može mijenjati ni obrisati.</p>
        </Card>
      </div>

      <PravnoLiceForma isOpen={formaLica} onClose={() => setFormaLica(false)}
        onSacuvano={(l) => { setLica((ls) => [...ls.filter((x) => x.id !== l.id), l]); if (l.b2b_dozvoljen) izaberiKupca(l); }} />
    </div>
  );
}
