import { useEffect, useMemo, useState } from 'react';
import { Mail, Send } from 'lucide-react';
import Card from '../ui/Card';
import Button from '../ui/Button';
import { supabase } from '../../lib/supabase';
import { usePatients } from '../../contexts/PatientsContext';
import { masovniEmail, tekstUHtml } from '../../lib/email';

// Masovni email (Resend): svi pacijenti sa emailom, grupa iz Marketinga ili spisak iz CSV-a.
// U tekstu {ime} se zamjenjuje imenom primaoca.

interface Primalac { email: string; ime?: string; patient_id?: string }
interface Grupa { id: string; naziv: string }
type Izvor = 'svi' | 'grupa' | 'csv';

const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-focus';
const ispravan = (e?: string | null) => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());

export default function EmailKampanja() {
  const { patients } = usePatients();
  const [izvor, setIzvor] = useState<Izvor>('svi');
  const [grupe, setGrupe] = useState<Grupa[]>([]);
  const [grupaId, setGrupaId] = useState('');
  const [izGrupe, setIzGrupe] = useState<Primalac[]>([]);
  const [izCsv, setIzCsv] = useState<Primalac[]>([]);
  const [naslov, setNaslov] = useState('');
  const [tekst, setTekst] = useState('Poštovani/a {ime},\n\n');
  const [potvrda, setPotvrda] = useState(false);
  const [radi, setRadi] = useState(false);
  const [rezultat, setRezultat] = useState('');

  useEffect(() => { void supabase.from('contact_groups').select('id, naziv').order('naziv').then(({ data }) => setGrupe((data || []) as Grupa[])); }, []);

  useEffect(() => {
    if (!grupaId) { setIzGrupe([]); return; }
    void supabase.from('contact_group_members').select('patient_id, contact:contacts(ime, email), patient:patients(ime, email)').eq('group_id', grupaId).then(({ data }) => {
      type Clan = { patient_id: string | null; contact?: { ime?: string; email?: string } | null; patient?: { ime?: string; email?: string } | null };
      setIzGrupe(((data || []) as unknown as Clan[]).map((m) => ({
        email: (m.patient?.email || m.contact?.email || '').trim(), ime: m.patient?.ime || m.contact?.ime || '', patient_id: m.patient_id || undefined,
      })).filter((p) => ispravan(p.email)));
    });
  }, [grupaId]);

  function ucitajCsv(f: File | undefined) {
    if (!f) return;
    void f.text().then((t) => {
      const redovi = t.split(/\r?\n/).map((r) => r.split(/[;,]/).map((x) => x.trim().replace(/^"|"$/g, '')));
      setIzCsv(redovi.map((r) => {
        const email = r.find((x) => ispravan(x)) || '';
        const ime = r.find((x) => x && !x.includes('@') && !/^\+?\d[\d\s/-]+$/.test(x)) || '';
        return { email, ime };
      }).filter((p) => ispravan(p.email)));
    });
  }

  const primaoci = useMemo(() => {
    const lista: Primalac[] = izvor === 'svi'
      ? patients.filter((p) => ispravan(p.email)).map((p) => ({ email: p.email!.trim(), ime: p.ime, patient_id: p.id }))
      : izvor === 'grupa' ? izGrupe : izCsv;
    const vidjeni = new Set<string>();
    return lista.filter((p) => { const k = p.email.toLowerCase(); if (vidjeni.has(k)) return false; vidjeni.add(k); return true; });
  }, [izvor, patients, izGrupe, izCsv]);

  async function posalji() {
    setRadi(true);
    setRezultat('');
    try {
      const r = await masovniEmail({ subject: naslov, html: tekstUHtml(tekst), primaoci });
      setRezultat(`Poslato: ${r.poslato}${r.neuspjelo ? ` · neuspjelo: ${r.neuspjelo}` : ''}.`);
    } catch (e) {
      setRezultat(e instanceof Error ? e.message : 'Slanje nije uspjelo.');
    } finally {
      setRadi(false);
      setPotvrda(false);
    }
  }

  const primjer = primaoci[0]?.ime || 'Ana';

  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-4 items-start">
      <Card className="space-y-4">
        <div>
          <h3 className="font-semibold text-gray-900">Kome šaljemo</h3>
          <div className="mt-2 space-y-1.5 text-sm">
            <label className="flex items-center gap-2"><input type="radio" checked={izvor === 'svi'} onChange={() => setIzvor('svi')} className="accent-primary-600" /> Svi pacijenti koji imaju email</label>
            <label className="flex items-center gap-2"><input type="radio" checked={izvor === 'grupa'} onChange={() => setIzvor('grupa')} className="accent-primary-600" /> Grupa iz Marketinga</label>
            {izvor === 'grupa' && (
              <select value={grupaId} onChange={(e) => setGrupaId(e.target.value)} className={`${POLJE} ms-6 w-[calc(100%-1.5rem)]`}>
                <option value="">— izaberite grupu —</option>
                {grupe.map((g) => <option key={g.id} value={g.id}>{g.naziv}</option>)}
              </select>
            )}
            <label className="flex items-center gap-2"><input type="radio" checked={izvor === 'csv'} onChange={() => setIzvor('csv')} className="accent-primary-600" /> Spisak iz CSV fajla (ime, email)</label>
            {izvor === 'csv' && <input type="file" accept=".csv,text/csv" onChange={(e) => ucitajCsv(e.target.files?.[0])} className="ms-6 text-sm" />}
          </div>
          <p className="mt-2 text-sm text-gray-600">Primalaca: <b className="text-gray-900">{primaoci.length}</b>{izvor === 'svi' && ` od ${patients.length} pacijenata`}</p>
        </div>
        <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Naslov</span>
          <input value={naslov} onChange={(e) => setNaslov(e.target.value)} placeholder="npr. Novogodišnja ponuda" className={POLJE} /></label>
        <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Tekst</span>
          <textarea rows={10} value={tekst} onChange={(e) => setTekst(e.target.value)} className={POLJE} />
          <span className="block text-xs text-gray-500 mt-1">{'{ime}'} se zamjenjuje imenom primaoca. Prazan red = novi pasus. Linkovi postaju klikabilni.</span></label>
        {potvrda ? (
          <div className="flex flex-wrap items-center gap-2 rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm">
            <span className="text-amber-900">Poslati „{naslov}” na {primaoci.length} adresa?</span>
            <Button size="sm" onClick={() => void posalji()} loading={radi}>Da, pošalji</Button>
            <Button size="sm" variant="ghost" onClick={() => setPotvrda(false)}>Ne</Button>
          </div>
        ) : (
          <Button onClick={() => setPotvrda(true)} disabled={!primaoci.length || !naslov.trim() || tekst.trim().length < 10}><Send size={15} /> Pošalji email</Button>
        )}
        {rezultat && <p className="text-sm text-gray-700" role="status">{rezultat}</p>}
      </Card>

      <Card>
        <h3 className="font-semibold text-gray-900 mb-3 flex items-center gap-2"><Mail size={16} className="text-gray-500" /> Pregled</h3>
        <div className="rounded-lg border border-border bg-gray-50 p-4">
          <p className="text-sm font-medium text-gray-900 mb-3">{naslov || '(bez naslova)'}</p>
          <div className="prose-sm text-sm text-gray-700 space-y-3 [&_a]:text-primary-700 [&_a]:underline"
            dangerouslySetInnerHTML={{ __html: tekstUHtml(tekst.replaceAll('{ime}', primjer)) }} />
        </div>
        <p className="text-xs text-gray-500 mt-2">Potpis iz Podešavanja → Email dodaje se na dno svakog mejla.</p>
      </Card>
    </div>
  );
}
