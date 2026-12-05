import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { endOfMonth, endOfYear, format, startOfMonth, startOfYear, subMonths } from 'date-fns';
import { FileText, Plus, Search } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Poruka from '../../components/backoffice/Poruka';
import { ocistiPib } from '../../lib/nabavka';
import { STATUS_NAZIV, TON_STATUSA, datum, novac, r2, ucitajFakture, type Faktura, type StatusFakture } from '../../lib/fakture';

type Preset = 'mjesec' | 'prosli' | 'godina' | 'sve' | 'rucno';
const d = (x: Date) => format(x, 'yyyy-MM-dd');

export default function Fakture() {
  const navigate = useNavigate();
  const location = useLocation();
  const [fakture, setFakture] = useState<Faktura[]>([]);
  const [preset, setPreset] = useState<Preset>('godina');
  const [od, setOd] = useState(d(startOfYear(new Date())));
  const [doD, setDoD] = useState(d(endOfYear(new Date())));
  const [status, setStatus] = useState<'' | StatusFakture>('');
  const [pretraga, setPretraga] = useState('');
  const [poruka, setPoruka] = useState((location.state as { poruka?: string } | null)?.poruka || '');
  const [greska, setGreska] = useState('');
  const [ucitava, setUcitava] = useState(true);

  const ucitaj = useCallback(async () => {
    setUcitava(true);
    try {
      setFakture(await ucitajFakture());
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Učitavanje nije uspjelo.');
    } finally {
      setUcitava(false);
    }
  }, []);
  useEffect(() => { void ucitaj(); }, [ucitaj]);

  function izaberi(p: Preset) {
    setPreset(p);
    const sad = new Date();
    if (p === 'mjesec') { setOd(d(startOfMonth(sad))); setDoD(d(endOfMonth(sad))); }
    if (p === 'prosli') { const m = subMonths(sad, 1); setOd(d(startOfMonth(m))); setDoD(d(endOfMonth(m))); }
    if (p === 'godina') { setOd(d(startOfYear(sad))); setDoD(d(endOfYear(sad))); }
    if (p === 'sve') { setOd(''); setDoD(''); }
  }

  const uPeriodu = useMemo(() => fakture.filter((f) => (!od || f.datum_izdavanja >= od) && (!doD || f.datum_izdavanja <= doD)), [fakture, od, doD]);

  const prikaz = useMemo(() => {
    const q = pretraga.trim().toLowerCase();
    const cifre = q.replace(/\D/g, '');
    return uPeriodu
      .filter((f) => !status || f.status === status)
      .filter((f) => !q || (f.kupac?.naziv || '').toLowerCase().includes(q) || (f.broj || '').toLowerCase().includes(q)
        || (cifre.length >= 3 && ocistiPib(f.kupac?.pib).includes(cifre)));
  }, [uPeriodu, status, pretraga]);

  const zbir = useMemo(() => {
    const izdate = uPeriodu.filter((f) => f.status === 'fiskalizovana');
    const ceka = fakture.filter((f) => f.status === 'ceka_fiskalizaciju');
    const nacrti = fakture.filter((f) => f.status === 'nacrt');
    return {
      izdato: r2(izdate.reduce((s, f) => s + Number(f.ukupno), 0)), brojIzdatih: izdate.length,
      pdv: r2(izdate.reduce((s, f) => s + Number(f.pdv), 0)),
      ceka: ceka.length, nacrti: nacrti.length,
    };
  }, [uPeriodu, fakture]);

  const danas = d(new Date());

  return (
    <div className="max-w-7xl space-y-4">
      <Poruka tekst={poruka} onZatvori={() => setPoruka('')} />
      {greska && <Card className="border-red-200 bg-red-50 text-red-700 text-sm">{greska}</Card>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Fakturisano u periodu</p><p className="text-2xl font-semibold tabular-nums">{novac(zbir.izdato)}</p>
          <p className="text-xs text-gray-500">{zbir.brojIzdatih} fiskalizovanih faktura</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Od toga PDV</p><p className="text-2xl font-semibold tabular-nums">{novac(zbir.pdv)}</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Čeka fiskalizaciju</p><p className="text-2xl font-semibold tabular-nums">{zbir.ceka}</p>
          <p className={`text-xs ${zbir.ceka ? 'text-warning-ink' : 'text-gray-500'}`}>{zbir.ceka ? 'provjerite status' : 'sve je fiskalizovano'}</p></Card>
        <Card padding={false} className="p-4"><p className="text-sm text-gray-600">Nacrti</p><p className="text-2xl font-semibold tabular-nums">{zbir.nacrti}</p>
          <p className="text-xs text-gray-500">nisu izdati kupcu</p></Card>
      </div>

      <Card padding={false} className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-1 bg-border/60 rounded-xl p-1" role="group" aria-label="Period">
            {([['mjesec', 'Ovaj mjesec'], ['prosli', 'Prošli mjesec'], ['godina', 'Ova godina'], ['sve', 'Sve']] as [Preset, string][]).map(([k, n]) => (
              <button key={k} onClick={() => izaberi(k)} aria-pressed={preset === k}
                className={`px-3 py-1.5 text-sm rounded-md ${preset === k ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}>{n}</button>
            ))}
          </div>
          <input type="date" value={od} onChange={(e) => { setOd(e.target.value); setPreset('rucno'); }} aria-label="Od" className="px-3 py-1.5 border border-control rounded-lg text-sm" />
          <input type="date" value={doD} onChange={(e) => { setDoD(e.target.value); setPreset('rucno'); }} aria-label="Do" className="px-3 py-1.5 border border-control rounded-lg text-sm" />
          <select value={status} onChange={(e) => setStatus(e.target.value as '' | StatusFakture)} aria-label="Status" className="px-3 py-1.5 border border-control rounded-lg bg-white text-sm">
            <option value="">Svi statusi</option>
            {(Object.keys(STATUS_NAZIV) as StatusFakture[]).map((s) => <option key={s} value={s}>{STATUS_NAZIV[s]}</option>)}
          </select>
          <label className="relative flex-1 min-w-[12rem]">
            <span className="sr-only">Pretraga</span>
            <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
            <input value={pretraga} onChange={(e) => setPretraga(e.target.value)} placeholder="Kupac, PIB ili broj fakture" className="w-full ps-9 pe-3 py-1.5 border border-control rounded-lg text-sm" />
          </label>
          <Button size="sm" onClick={() => navigate('/backoffice/fakture/nova')}><Plus size={15} /> Nova faktura</Button>
        </div>
      </Card>

      <Card padding={false} className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="text-start font-medium px-3 py-2.5">Broj</th>
                <th className="text-start font-medium px-3 py-2.5">Datum</th>
                <th className="text-start font-medium px-3 py-2.5">Kupac</th>
                <th className="text-end font-medium px-3 py-2.5">Ukupno</th>
                <th className="text-end font-medium px-3 py-2.5">Rok plaćanja</th>
                <th className="text-start font-medium px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody>
              {prikaz.map((f) => (
                <tr key={f.id} onClick={() => navigate(`/backoffice/fakture/${f.id}`)} className="border-t border-border cursor-pointer hover:bg-gray-50">
                  <td className="px-3 py-2.5 whitespace-nowrap">
                    <Link to={`/backoffice/fakture/${f.id}`} onClick={(e) => e.stopPropagation()} className="text-gray-900 hover:underline tabular-nums">
                      {f.broj || 'Nacrt'}
                    </Link>
                  </td>
                  <td className="px-3 py-2.5 tabular-nums whitespace-nowrap text-gray-700">{datum(f.datum_izdavanja)}</td>
                  <td className="px-3 py-2.5 min-w-[14rem]">
                    <span className="block text-gray-900">{f.kupac?.naziv || '—'}</span>
                    <span className="block text-xs text-gray-500">PIB {f.kupac?.pib || '—'}</span>
                  </td>
                  <td className="px-3 py-2.5 text-end tabular-nums whitespace-nowrap font-medium">{novac(f.ukupno)}</td>
                  <td className={`px-3 py-2.5 text-end tabular-nums whitespace-nowrap ${f.rok_placanja && f.rok_placanja < danas && f.status !== 'nacrt' ? 'text-danger-ink' : 'text-gray-700'}`}>
                    {datum(f.rok_placanja)}
                  </td>
                  <td className="px-3 py-2.5"><Badge ton={TON_STATUSA[f.status]}>{STATUS_NAZIV[f.status]}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!ucitava && !prikaz.length && (
          <div className="py-14 text-center text-gray-500">
            <FileText className="mx-auto mb-2 text-gray-300" size={32} aria-hidden="true" />
            <p>{fakture.length ? 'Nijedna faktura ne odgovara filterima.' : 'Još nema izdatih faktura. Napravite prvu za firmu iz spiska pravnih lica.'}</p>
          </div>
        )}
        {ucitava && <div className="py-6 text-center text-gray-500">Učitavanje…</div>}
      </Card>
    </div>
  );
}
