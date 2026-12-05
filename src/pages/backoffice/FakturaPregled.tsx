import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Pencil, Printer, RefreshCw } from 'lucide-react';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Poruka from '../../components/backoffice/Poruka';
import FakturaDokument from '../../components/backoffice/FakturaDokument';
import { potvrdi } from '../../components/ui/dijalozi';
import {
  STATUS_NAZIV, TON_STATUSA, fiskalizuj, obrisiNacrt, ucitajFakturu,
  type Faktura, type Stavka,
} from '../../lib/fakture';

export default function FakturaPregled() {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const stanje = (location.state || {}) as { poruka?: string; greska?: string };
  const [faktura, setFaktura] = useState<Faktura | null>(null);
  const [stavke, setStavke] = useState<Stavka[]>([]);
  const [poruka, setPoruka] = useState(stanje.poruka || '');
  const [greska, setGreska] = useState(stanje.greska || '');
  const [radi, setRadi] = useState<'' | 'izdaje' | 'osvjezava' | 'brise'>('');

  const ucitaj = useCallback(async () => {
    if (!id) return;
    try {
      const r = await ucitajFakturu(id);
      setFaktura(r.faktura);
      setStavke(r.stavke);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Faktura nije učitana.');
    }
  }, [id]);
  useEffect(() => {
    if (!id) return;
    let ziv = true;
    ucitajFakturu(id)
      .then((r) => { if (ziv) { setFaktura(r.faktura); setStavke(r.stavke); } })
      .catch((e) => { if (ziv) setGreska(e instanceof Error ? e.message : 'Faktura nije učitana.'); });
    return () => { ziv = false; };
  }, [id]);

  async function posalji(akcija: 'izdaj' | 'osvjezi') {
    if (!faktura) return;
    setGreska(''); setPoruka('');
    setRadi(akcija === 'izdaj' ? 'izdaje' : 'osvjezava');
    const r = await fiskalizuj(faktura.id, akcija);
    setRadi('');
    if (r.ok && r.faktura) {
      setFaktura(r.faktura);
      setPoruka(r.faktura.status === 'fiskalizovana' ? 'Faktura je fiskalizovana.'
        : r.faktura.status === 'probna' ? 'Faktura je izdata u test režimu.' : 'Status je osvježen.');
    } else {
      setGreska(r.greska || 'Fiskalizacija nije uspjela.');
      await ucitaj();
    }
  }

  async function obrisi() {
    if (!faktura) return;
    if (!(await potvrdi('Obrisati ovaj nacrt?', { opis: 'Brišu se i sve stavke. Ovo se ne može vratiti.', potvrdi: 'Obriši nacrt', opasno: true }))) return;
    setRadi('brise');
    try {
      await obrisiNacrt(faktura.id);
      navigate('/backoffice/fakture', { state: { poruka: 'Nacrt je obrisan.' } });
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Nacrt nije obrisan.');
      setRadi('');
    }
  }

  if (!faktura) {
    return (
      <div className="max-w-4xl space-y-4">
        <Link to="/backoffice/fakture" className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900"><ArrowLeft size={16} aria-hidden="true" /> Sve fakture</Link>
        {greska ? <p className="text-sm text-danger" role="alert">{greska}</p> : <p className="py-10 text-center text-gray-500">Učitavanje…</p>}
      </div>
    );
  }

  const nedostajeKljuc = /API ključ/i.test(greska || faktura.fiskal_greska || '');

  return (
    <div className="max-w-5xl space-y-4">
      <div className="print:hidden space-y-4">
        <Poruka tekst={poruka} onZatvori={() => setPoruka('')} />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Link to="/backoffice/fakture" className="inline-flex items-center gap-1.5 text-sm text-gray-600 hover:text-gray-900">
              <ArrowLeft size={16} aria-hidden="true" /> Sve fakture
            </Link>
            <Badge ton={TON_STATUSA[faktura.status]}>{STATUS_NAZIV[faktura.status]}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {faktura.status === 'nacrt' && (
              <>
                <Button variant="dangerQuiet" size="sm" onClick={() => void obrisi()} loading={radi === 'brise'} disabled={!!radi}>Obriši nacrt</Button>
                <Button variant="secondary" size="sm" onClick={() => navigate(`/backoffice/fakture/${faktura.id}/uredi`)} disabled={!!radi}><Pencil size={15} /> Uredi</Button>
              </>
            )}
            {faktura.status === 'ceka_fiskalizaciju' && (
              <Button variant="secondary" size="sm" onClick={() => void posalji('osvjezi')} loading={radi === 'osvjezava'} disabled={!!radi}><RefreshCw size={15} /> Provjeri status</Button>
            )}
            <Button variant={faktura.status === 'nacrt' ? 'secondary' : 'primary'} size="sm" onClick={() => window.print()}><Printer size={15} /> Štampaj / PDF</Button>
            {faktura.status === 'nacrt' && (
              <Button size="sm" onClick={() => void posalji('izdaj')} loading={radi === 'izdaje'} disabled={!!radi}>Izdaj i fiskalizuj</Button>
            )}
          </div>
        </div>

        {(greska || faktura.fiskal_greska) && (
          <div role="alert" className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            <AlertTriangle size={18} className="shrink-0 mt-px" aria-hidden="true" />
            <div>
              <p>{greska || faktura.fiskal_greska}</p>
              {nedostajeKljuc && (
                <p className="mt-1">Vlasnik upisuje ključ u Supabase → Edge Functions → Secrets. Faktura ostaje nacrt i izdaje se kad ključ bude postavljen.</p>
              )}
            </div>
          </div>
        )}
      </div>

      <FakturaDokument faktura={faktura} stavke={stavke} />
    </div>
  );
}
