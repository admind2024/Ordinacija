import { useCallback, useEffect, useMemo, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Copy, Merge, UserCheck } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Poruka from '../../components/backoffice/Poruka';
import { usePatients } from '../../contexts/PatientsContext';
import {
  NAZIV_RAZLOGA, brojTermina, nadjiDuplikate, oznaciNisuDuplikati, spojiPacijente, ucitajIzuzetke,
  type GrupaDuplikata, type Razlog,
} from '../../lib/duplikati';
import { NAZIVI_TABELA } from '../../lib/korisnickeAkcije';

// Duplikati kartona: grupe sumnjivih kartona, izbor glavnog i spajanje.
// Spajanje prebacuje termine, preglede, dugove, dokumente... na glavni karton i briše duplikate.

export default function DuplikatiPacijenata() {
  const { patients, refreshPatients } = usePatients();
  const [izuzeci, setIzuzeci] = useState<Set<string>>(new Set());
  const [termini, setTermini] = useState<Map<string, number>>(new Map());
  const [filter, setFilter] = useState<'' | Razlog>('');
  const [poruka, setPoruka] = useState('');

  const ucitaj = useCallback(async () => {
    const [iz, t] = await Promise.all([ucitajIzuzetke(), brojTermina()]);
    setIzuzeci(iz);
    setTermini(t);
  }, []);
  useEffect(() => { void ucitaj(); }, [ucitaj]);

  const grupe = useMemo(() => nadjiDuplikate(patients, izuzeci), [patients, izuzeci]);
  const prikazane = grupe.filter((g) => !filter || g.razlozi.includes(filter));

  return (
    <div className="max-w-5xl space-y-4">
      <Poruka tekst={poruka} onZatvori={() => setPoruka('')} />
      <Card padding={false} className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-gray-600">Pronađeno <b className="text-gray-900">{grupe.length}</b> grupa sa ukupno <b className="text-gray-900">{grupe.reduce((s, g) => s + g.pacijenti.length, 0)}</b> kartona.</p>
            <p className="text-xs text-gray-500">Spajanjem sve (termini, pregledi, dugovi, dokumenti, plan) prelazi na glavni karton, a duplikati se brišu. Ne može se poništiti.</p>
          </div>
          <select value={filter} onChange={(e) => setFilter(e.target.value as '' | Razlog)} aria-label="Razlog" className="px-3 py-2 border border-control rounded-lg bg-white text-sm">
            <option value="">Svi razlozi</option>
            {(Object.keys(NAZIV_RAZLOGA) as Razlog[]).map((r) => <option key={r} value={r}>{NAZIV_RAZLOGA[r]}</option>)}
          </select>
        </div>
      </Card>

      {prikazane.map((g) => (
        <GrupaKartica key={g.kljuc} grupa={g} termini={termini}
          onSpojeno={async (p) => { setPoruka(p); await refreshPatients(); await ucitaj(); }}
          onNisu={async () => { await oznaciNisuDuplikati(g.pacijenti.map((x) => x.id)); setPoruka('Zapamćeno — ovi kartoni se više neće nuditi kao duplikati.'); await ucitaj(); }} />
      ))}

      {!prikazane.length && (
        <Card className="text-center text-gray-500 py-12">
          <UserCheck className="mx-auto mb-2 text-gray-300" size={32} />
          Nema duplih kartona{filter ? ' za izabrani razlog' : ''}.
        </Card>
      )}
    </div>
  );
}

function GrupaKartica({ grupa, termini, onSpojeno, onNisu }: {
  grupa: GrupaDuplikata; termini: Map<string, number>; onSpojeno: (poruka: string) => Promise<void>; onNisu: () => Promise<void>;
}) {
  const podrazumijevani = useMemo(() => [...grupa.pacijenti].sort((a, b) =>
    (termini.get(b.id) || 0) - (termini.get(a.id) || 0) || a.created_at.localeCompare(b.created_at))[0]?.id, [grupa, termini]);
  const [glavni, setGlavni] = useState(podrazumijevani);
  const [ukljuceni, setUkljuceni] = useState<Set<string>>(new Set(grupa.pacijenti.map((p) => p.id)));
  const [potvrda, setPotvrda] = useState(false);
  const [radi, setRadi] = useState(false);
  const [greska, setGreska] = useState('');

  useEffect(() => setGlavni(podrazumijevani), [podrazumijevani]);

  const duplikati = grupa.pacijenti.filter((p) => p.id !== glavni && ukljuceni.has(p.id)).map((p) => p.id);
  const glavniP = grupa.pacijenti.find((p) => p.id === glavni);

  async function spoji() {
    setRadi(true);
    setGreska('');
    try {
      const r = await spojiPacijente(glavni!, duplikati);
      const sta = Object.entries(r.premjesteno || {}).map(([t, n]) => `${NAZIVI_TABELA[t] || t}: ${n}`).join(', ');
      await onSpojeno(`Spojeno u karton ${glavniP?.ime} ${glavniP?.prezime}.${sta ? ` Prebačeno — ${sta}.` : ''}`);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Spajanje nije uspjelo.');
    } finally {
      setRadi(false);
      setPotvrda(false);
    }
  }

  return (
    <Card padding={false} className="overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2.5 border-b border-border bg-gray-50/70">
        <Copy size={15} className="text-gray-500" aria-hidden="true" />
        {grupa.razlozi.map((r) => (
          <span key={r} className={`text-xs px-2 py-0.5 rounded-full ${r === 'ime' ? 'bg-amber-50 text-amber-800' : 'bg-primary-50 text-primary-800'}`}>{NAZIV_RAZLOGA[r]}</span>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-gray-500">
            <tr>
              <th className="text-left font-medium px-4 py-2">Glavni</th>
              <th className="text-left font-medium px-2 py-2">Spoji</th>
              <th className="text-left font-medium px-3 py-2">Pacijent</th>
              <th className="text-left font-medium px-3 py-2">Telefon</th>
              <th className="text-left font-medium px-3 py-2">Email</th>
              <th className="text-left font-medium px-3 py-2">Rođen</th>
              <th className="text-right font-medium px-3 py-2">Termina</th>
              <th className="text-right font-medium px-4 py-2">Otvoren</th>
            </tr>
          </thead>
          <tbody>
            {grupa.pacijenti.map((p) => (
              <tr key={p.id} className={`border-t border-border ${p.id === glavni ? 'bg-primary-50/40' : ''}`}>
                <td className="px-4 py-2"><input type="radio" name={`glavni-${grupa.kljuc}`} checked={p.id === glavni} onChange={() => setGlavni(p.id)} className="w-4 h-4 accent-primary-600" aria-label={`Glavni karton: ${p.ime} ${p.prezime}`} /></td>
                <td className="px-2 py-2"><input type="checkbox" disabled={p.id === glavni} checked={p.id === glavni || ukljuceni.has(p.id)}
                  onChange={(e) => setUkljuceni((s) => { const n = new Set(s); if (e.target.checked) n.add(p.id); else n.delete(p.id); return n; })}
                  className="w-4 h-4 accent-primary-600" aria-label={`Spoji karton ${p.ime} ${p.prezime}`} /></td>
                <td className="px-3 py-2 text-gray-900">{p.ime} {p.prezime}</td>
                <td className="px-3 py-2 text-gray-600">{p.telefon || '—'}</td>
                <td className="px-3 py-2 text-gray-600">{p.email || '—'}</td>
                <td className="px-3 py-2 text-gray-600 tabular-nums">{p.datum_rodjenja ? format(parseISO(p.datum_rodjenja), 'dd.MM.yyyy.') : '—'}</td>
                <td className="px-3 py-2 text-right tabular-nums">{termini.get(p.id) || 0}</td>
                <td className="px-4 py-2 text-right text-gray-600 tabular-nums">{format(parseISO(p.created_at), 'dd.MM.yyyy.')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-border">
        {greska && <p className="text-sm text-danger me-auto" role="alert">{greska}</p>}
        {potvrda ? (
          <>
            <span className="text-sm text-gray-700">Spojiti {duplikati.length + 1} kartona u „{glavniP?.ime} {glavniP?.prezime}”? Duplikati se brišu.</span>
            <Button size="sm" onClick={() => void spoji()} loading={radi}>Da, spoji</Button>
            <Button size="sm" variant="ghost" onClick={() => setPotvrda(false)}>Ne</Button>
          </>
        ) : (
          <>
            <Button size="sm" variant="ghost" onClick={() => void onNisu()}>Nisu ista osoba</Button>
            <Button size="sm" onClick={() => setPotvrda(true)} disabled={!duplikati.length}><Merge size={15} /> Spoji izabrane</Button>
          </>
        )}
      </div>
    </Card>
  );
}
