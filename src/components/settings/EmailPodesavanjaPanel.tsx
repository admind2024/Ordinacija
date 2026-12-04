import { useEffect, useState } from 'react';
import { CheckCircle, Send } from 'lucide-react';
import Card from '../ui/Card';
import Button from '../ui/Button';
import { posaljiEmail, sacuvajEmailPodesavanja, ucitajEmailPodesavanja, type EmailPodesavanja } from '../../lib/email';
import { BREND } from '../../lib/brend';

// Podešavanja → Email: pošiljalac (domen potvrđen u Resendu), reply-to, potpis, email podsjetnici i test.
const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-focus';

export default function EmailPodesavanjaPanel() {
  const [id, setId] = useState<string | null>(null);
  const [p, setP] = useState<EmailPodesavanja>({ email_podsjetnik: false, email_posiljalac: '', email_odgovor: '', email_potpis: '' });
  const [sacuvano, setSacuvano] = useState(false);
  const [test, setTest] = useState('');
  const [testRez, setTestRez] = useState('');
  const [radi, setRadi] = useState(false);

  useEffect(() => { void ucitajEmailPodesavanja().then(({ id: i, ...ostalo }) => { setId(i); setP(ostalo); }); }, []);

  async function sacuvaj() {
    await sacuvajEmailPodesavanja(id, p);
    if (!id) setId((await ucitajEmailPodesavanja()).id);
    setSacuvano(true);
    setTimeout(() => setSacuvano(false), 3000);
  }

  async function posaljiTest() {
    setRadi(true);
    setTestRez('');
    try {
      await sacuvaj();
      await posaljiEmail({ to: test, subject: 'Probni email iz MOA aplikacije', html: '<p>Ovo je probni email. Ako ste ga primili, slanje emailova radi.</p>', tip: 'test' });
      setTestRez(`Poslato na ${test}. Provjerite inbox (i spam).`);
    } catch (e) {
      setTestRez(e instanceof Error ? e.message : 'Slanje nije uspjelo.');
    } finally {
      setRadi(false);
    }
  }

  return (
    <div className="space-y-6 max-w-2xl">
      <Card>
        <h3 className="font-semibold text-gray-900 mb-1">Slanje emailova (Resend)</h3>
        <p className="text-sm text-gray-500 mb-4">
          Pošiljalac mora biti sa domena potvrđenog u Resendu (resend.com → Domains). API ključ se upisuje u Supabase tajne kao <code>RESEND_API_KEY</code>.
        </p>
        <div className="space-y-3">
          <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Pošiljalac</span>
            <input value={p.email_posiljalac} onChange={(e) => setP({ ...p, email_posiljalac: e.target.value })} placeholder="MOA Klinika <termini@vas-domen.me>" className={POLJE} /></label>
          <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Odgovori stižu na (reply-to)</span>
            <input type="email" value={p.email_odgovor} onChange={(e) => setP({ ...p, email_odgovor: e.target.value })} placeholder="info@vas-domen.me" className={POLJE} /></label>
          <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Potpis na dnu svakog mejla</span>
            <textarea rows={3} value={p.email_potpis} onChange={(e) => setP({ ...p, email_potpis: e.target.value })} placeholder={`${BREND.kratkiNaziv} — ${BREND.naziv}\nTelefon: ${BREND.pozivni} …`} className={POLJE} /></label>
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={p.email_podsjetnik} onChange={(e) => setP({ ...p, email_podsjetnik: e.target.checked })} className="w-4 h-4 mt-0.5 accent-primary-600" />
            <span>Šalji podsjetnik za termin i emailom (pacijentima koji imaju email), u isto vrijeme kao SMS/Viber podsjetnik. Podsjetnici moraju biti uključeni u kartici Podsjetnici.</span>
          </label>
          <div className="flex items-center gap-3">
            <Button onClick={() => void sacuvaj()}>Sačuvaj</Button>
            {sacuvano && <span className="text-sm text-emerald-700 inline-flex items-center gap-1"><CheckCircle size={15} /> Sačuvano</span>}
          </div>
        </div>
      </Card>
      <Card>
        <h3 className="font-semibold text-gray-900 mb-3">Probni email</h3>
        <div className="flex gap-2">
          <input type="email" value={test} onChange={(e) => setTest(e.target.value)} placeholder="vas@email.com" className={POLJE} />
          <Button onClick={() => void posaljiTest()} disabled={!/@/.test(test)} loading={radi}><Send size={15} /> Pošalji</Button>
        </div>
        {testRez && <p className="text-sm mt-2 text-gray-700" role="status">{testRez}</p>}
      </Card>
    </div>
  );
}
