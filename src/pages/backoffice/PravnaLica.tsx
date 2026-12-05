import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, Plus, Search } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Poruka from '../../components/backoffice/Poruka';
import PravnoLiceForma from '../../components/backoffice/PravnoLiceForma';
import { ocistiPib } from '../../lib/nabavka';
import { NAZIV_DRZAVE, novac, ucitajFakture, ucitajPravnaLica, type Faktura, type PravnoLice } from '../../lib/fakture';

export default function PravnaLica() {
  const [lica, setLica] = useState<PravnoLice[]>([]);
  const [fakture, setFakture] = useState<Faktura[]>([]);
  const [pretraga, setPretraga] = useState('');
  const [samoAktivna, setSamoAktivna] = useState(true);
  const [uredjuje, setUredjuje] = useState<PravnoLice | null>(null);
  const [formaOtvorena, setFormaOtvorena] = useState(false);
  const [poruka, setPoruka] = useState('');
  const [greska, setGreska] = useState('');
  const [ucitava, setUcitava] = useState(true);

  const ucitaj = useCallback(async () => {
    setUcitava(true);
    try {
      const [l, f] = await Promise.all([ucitajPravnaLica(), ucitajFakture()]);
      setLica(l); setFakture(f);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Učitavanje nije uspjelo.');
    } finally {
      setUcitava(false);
    }
  }, []);
  useEffect(() => { void ucitaj(); }, [ucitaj]);

  const promet = useMemo(() => {
    const m = new Map<string, { broj: number; iznos: number }>();
    for (const f of fakture) {
      if (!f.pravno_lice_id || f.status === 'nacrt') continue;
      const x = m.get(f.pravno_lice_id) || { broj: 0, iznos: 0 };
      x.broj += 1; x.iznos += Number(f.ukupno);
      m.set(f.pravno_lice_id, x);
    }
    return m;
  }, [fakture]);

  const prikaz = useMemo(() => {
    const q = pretraga.trim().toLowerCase();
    const cifre = q.replace(/\D/g, '');
    return lica
      .filter((l) => !samoAktivna || l.aktivan)
      .filter((l) => !q || l.naziv.toLowerCase().includes(q) || (cifre.length >= 3 && ocistiPib(l.pib).includes(cifre)) || (l.grad || '').toLowerCase().includes(q));
  }, [lica, pretraga, samoAktivna]);

  function otvori(l: PravnoLice | null) {
    setUredjuje(l);
    setFormaOtvorena(true);
  }

  return (
    <div className="max-w-7xl space-y-4">
      <Poruka tekst={poruka} onZatvori={() => setPoruka('')} />
      {greska && <Card className="border-red-200 bg-red-50 text-red-700 text-sm">{greska}</Card>}

      <Card padding={false} className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative flex-1 min-w-[12rem]">
            <span className="sr-only">Pretraga</span>
            <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
            <input value={pretraga} onChange={(e) => setPretraga(e.target.value)} placeholder="Naziv, PIB ili grad"
              className="w-full ps-9 pe-3 py-1.5 border border-control rounded-lg text-sm" />
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-700 cursor-pointer">
            <input type="checkbox" checked={samoAktivna} onChange={(e) => setSamoAktivna(e.target.checked)} className="h-4 w-4 accent-primary-700" />
            Samo aktivna
          </label>
          <Button size="sm" onClick={() => otvori(null)}><Plus size={15} /> Novo pravno lice</Button>
        </div>
      </Card>

      <Card padding={false} className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="text-start font-medium px-3 py-2.5">Firma</th>
                <th className="text-start font-medium px-3 py-2.5">Grad</th>
                <th className="text-start font-medium px-3 py-2.5">Kontakt</th>
                <th className="text-end font-medium px-3 py-2.5">Izdatih faktura</th>
                <th className="text-end font-medium px-3 py-2.5">Fakturisano</th>
                <th className="text-start font-medium px-3 py-2.5">B2B</th>
              </tr>
            </thead>
            <tbody>
              {prikaz.map((l) => {
                const p = promet.get(l.id);
                return (
                  <tr key={l.id} onClick={() => otvori(l)} className="border-t border-border cursor-pointer hover:bg-gray-50">
                    <td className="px-3 py-2.5 min-w-[14rem]">
                      <button type="button" onClick={(e) => { e.stopPropagation(); otvori(l); }} className="block text-start text-gray-900 hover:underline">
                        {l.naziv}
                      </button>
                      <span className="block text-xs text-gray-500">PIB {l.pib || '—'}{l.pdv_broj ? ` · PDV ${l.pdv_broj}` : ''}</span>
                    </td>
                    <td className="px-3 py-2.5 text-gray-700">{[l.grad, NAZIV_DRZAVE[l.drzava]].filter(Boolean).join(', ')}</td>
                    <td className="px-3 py-2.5 text-gray-700">
                      <span className="block">{l.kontakt_osoba || '—'}</span>
                      {l.email && <span className="block text-xs text-gray-500">{l.email}</span>}
                    </td>
                    <td className="px-3 py-2.5 text-end tabular-nums">{p?.broj || 0}</td>
                    <td className="px-3 py-2.5 text-end tabular-nums whitespace-nowrap">{novac(p?.iznos || 0)}</td>
                    <td className="px-3 py-2.5">
                      {!l.aktivan ? <Badge>Neaktivno</Badge> : l.b2b_dozvoljen ? <Badge ton="success">Dozvoljeno</Badge> : <Badge ton="warning">Nije dozvoljeno</Badge>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!ucitava && !prikaz.length && (
          <div className="py-14 text-center text-gray-500">
            <Building2 className="mx-auto mb-2 text-gray-300" size={32} aria-hidden="true" />
            <p>{lica.length ? 'Nijedna firma ne odgovara pretrazi.' : 'Još nema pravnih lica. Dodajte firmu kojoj izdajete fakture.'}</p>
          </div>
        )}
        {ucitava && <div className="py-6 text-center text-gray-500">Učitavanje…</div>}
      </Card>

      <PravnoLiceForma isOpen={formaOtvorena} onClose={() => setFormaOtvorena(false)} pravnoLice={uredjuje}
        onSacuvano={(l) => { setPoruka(`Pravno lice ${l.naziv} je sačuvano.`); void ucitaj(); }} />
    </div>
  );
}
