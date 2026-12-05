import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { usePatients } from '../../contexts/PatientsContext';
import { ocistiPib } from '../../lib/nabavka';
import { DRZAVA, NAZIV_DRZAVE, sacuvajPravnoLice, type Drzava, type PravnoLice } from '../../lib/fakture';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  pravnoLice?: PravnoLice | null;
  onSacuvano: (p: PravnoLice) => void;
}

const PRAZNO = {
  naziv: '', pib: '', pdv_broj: '', adresa: '', grad: '', drzava: DRZAVA as Drzava, email: '', telefon: '',
  ziro_racun: '', kontakt_osoba: '', rok_placanja_dana: '', napomena: '', b2b_dozvoljen: true, aktivan: true,
  patient_id: '' as string,
};

const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-focus';

/** PIB: CG firma 8 cifara (JMBG preduzetnika 13), Srbija 9 cifara. */
function provjeriPib(pib: string, drzava: Drzava): string | null {
  if (!pib) return 'Upišite PIB. B2B faktura se izdaje samo firmi sa PIB-om.';
  if (drzava === 'RS' && pib.length !== 9) return 'PIB firme u Srbiji ima 9 cifara.';
  if (drzava === 'ME' && pib.length !== 8 && pib.length !== 13) return 'PIB firme u Crnoj Gori ima 8 cifara (13 za JMBG preduzetnika).';
  return null;
}

export default function PravnoLiceForma({ isOpen, onClose, pravnoLice, onSacuvano }: Props) {
  const { patients } = usePatients();
  const [p, setP] = useState(PRAZNO);
  const [pretragaPacijenta, setPretragaPacijenta] = useState('');
  const [cuva, setCuva] = useState(false);
  const [greska, setGreska] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setGreska('');
    setPretragaPacijenta('');
    setP(pravnoLice ? {
      naziv: pravnoLice.naziv, pib: pravnoLice.pib || '', pdv_broj: pravnoLice.pdv_broj || '', adresa: pravnoLice.adresa || '',
      grad: pravnoLice.grad || '', drzava: pravnoLice.drzava, email: pravnoLice.email || '', telefon: pravnoLice.telefon || '',
      ziro_racun: pravnoLice.ziro_racun || '', kontakt_osoba: pravnoLice.kontakt_osoba || '',
      rok_placanja_dana: pravnoLice.rok_placanja_dana ? String(pravnoLice.rok_placanja_dana) : '',
      napomena: pravnoLice.napomena || '', b2b_dozvoljen: pravnoLice.b2b_dozvoljen, aktivan: pravnoLice.aktivan,
      patient_id: pravnoLice.patient_id || '',
    } : PRAZNO);
  }, [isOpen, pravnoLice]);

  const pacijent = patients.find((x) => x.id === p.patient_id) || null;
  const pogodci = useMemo(() => {
    const q = pretragaPacijenta.trim().toLowerCase();
    if (q.length < 2) return [];
    return patients.filter((x) => `${x.ime} ${x.prezime}`.toLowerCase().includes(q) || (x.telefon || '').includes(q)).slice(0, 6);
  }, [patients, pretragaPacijenta]);

  const set = (k: keyof typeof PRAZNO) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setP((s) => ({ ...s, [k]: e.target.value }));

  async function sacuvaj() {
    setGreska('');
    if (!p.naziv.trim()) return setGreska('Upišite naziv firme.');
    const pib = ocistiPib(p.pib);
    const g = provjeriPib(pib, p.drzava);
    if (g) return setGreska(g);
    setCuva(true);
    try {
      const sacuvano = await sacuvajPravnoLice({
        ...(pravnoLice ? { id: pravnoLice.id } : {}),
        naziv: p.naziv.trim(), pib, pdv_broj: p.pdv_broj.trim() || null, adresa: p.adresa.trim() || null, grad: p.grad.trim() || null,
        drzava: p.drzava, email: p.email.trim() || null, telefon: p.telefon.trim() || null, ziro_racun: p.ziro_racun.trim() || null,
        kontakt_osoba: p.kontakt_osoba.trim() || null, rok_placanja_dana: p.rok_placanja_dana ? Number(p.rok_placanja_dana) : null,
        napomena: p.napomena.trim() || null, b2b_dozvoljen: p.b2b_dozvoljen, aktivan: p.aktivan, patient_id: p.patient_id || null,
      });
      onSacuvano(sacuvano);
      onClose();
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Pravno lice nije sačuvano.');
    } finally {
      setCuva(false);
    }
  }

  const polje = (k: keyof typeof PRAZNO, naziv: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, klasa = '') => (
    <label className={`text-sm ${klasa}`}>
      <span className="block text-gray-700 font-medium mb-1">{naziv}</span>
      <input value={String(p[k])} onChange={set(k)} className={POLJE} {...extra} />
    </label>
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={pravnoLice ? 'Izmjena pravnog lica' : 'Novo pravno lice'} size="lg">
      <div className="space-y-5">
        <div className="grid sm:grid-cols-2 gap-3">
          {polje('naziv', 'Naziv firme', { autoFocus: true, autoComplete: 'organization' }, 'sm:col-span-2')}
          <label className="text-sm">
            <span className="block text-gray-700 font-medium mb-1">Država</span>
            <select value={p.drzava} onChange={set('drzava')} className={POLJE}>
              {(['ME', 'RS'] as Drzava[]).map((d) => <option key={d} value={d}>{NAZIV_DRZAVE[d]}</option>)}
            </select>
          </label>
          {polje('pib', 'PIB', { inputMode: 'numeric', placeholder: p.drzava === 'RS' ? '9 cifara' : '8 cifara' })}
          {polje('pdv_broj', 'PDV broj', { placeholder: 'ako je u sistemu PDV-a' })}
          {polje('adresa', 'Adresa', { autoComplete: 'street-address' })}
          {polje('grad', 'Grad')}
          {polje('ziro_racun', 'Žiro račun')}
          {polje('email', 'Email za fakture', { type: 'email' })}
          {polje('telefon', 'Telefon', { type: 'tel' })}
          {polje('kontakt_osoba', 'Kontakt osoba')}
          {polje('rok_placanja_dana', 'Rok plaćanja (dana)', { type: 'number', min: 0, placeholder: 'npr. 15' })}
        </div>

        <div className="rounded-lg bg-gray-50 p-4 space-y-3">
          <label className="flex items-start gap-3 text-sm cursor-pointer">
            <input type="checkbox" checked={p.b2b_dozvoljen} onChange={(e) => setP((s) => ({ ...s, b2b_dozvoljen: e.target.checked }))}
              className="mt-0.5 h-4 w-4 accent-primary-700" />
            <span>
              <span className="block font-medium text-gray-900">Dozvoljene B2B fakture</span>
              <span className="block text-xs text-gray-500">Samo ovim firmama se može izdati faktura.</span>
            </span>
          </label>
          <div className="text-sm">
            <span className="block text-gray-700 font-medium mb-1">Povezan pacijent (nije obavezno)</span>
            {pacijent ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-white px-3 py-2">
                <span>{pacijent.ime} {pacijent.prezime}</span>
                <button type="button" onClick={() => setP((s) => ({ ...s, patient_id: '' }))} aria-label="Ukloni vezu sa pacijentom"
                  className="text-gray-500 hover:text-gray-900"><X size={16} aria-hidden="true" /></button>
              </div>
            ) : (
              <>
                <input value={pretragaPacijenta} onChange={(e) => setPretragaPacijenta(e.target.value)}
                  placeholder="Ime, prezime ili telefon" aria-label="Pretraga pacijenta" className={POLJE} />
                {pogodci.length > 0 && (
                  <ul className="mt-1 rounded-xl border border-border bg-white divide-y divide-border overflow-hidden">
                    {pogodci.map((x) => (
                      <li key={x.id}>
                        <button type="button" onClick={() => { setP((s) => ({ ...s, patient_id: x.id })); setPretragaPacijenta(''); }}
                          className="w-full text-start px-3 py-2 hover:bg-gray-50">
                          {x.ime} {x.prezime} <span className="text-gray-500">{x.telefon}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
            <span className="block text-xs text-gray-500 mt-1">Za firmu čiji je vlasnik ili zaposleni i vaš pacijent.</span>
          </div>
          {pravnoLice && (
            <label className="flex items-center gap-3 text-sm cursor-pointer">
              <input type="checkbox" checked={p.aktivan} onChange={(e) => setP((s) => ({ ...s, aktivan: e.target.checked }))}
                className="h-4 w-4 accent-primary-700" />
              <span className="font-medium text-gray-900">Aktivno</span>
            </label>
          )}
        </div>

        <label className="text-sm block">
          <span className="block text-gray-700 font-medium mb-1">Napomena</span>
          <textarea value={p.napomena} onChange={set('napomena')} rows={2} className={POLJE} />
        </label>
        {greska && <p className="text-sm text-danger" role="alert">{greska}</p>}
        <div className="flex justify-end gap-3">
          <Button variant="secondary" onClick={onClose}>Odustani</Button>
          <Button onClick={() => void sacuvaj()} loading={cuva}>Sačuvaj</Button>
        </div>
      </div>
    </Modal>
  );
}
