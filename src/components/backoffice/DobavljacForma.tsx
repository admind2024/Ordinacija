import { useEffect, useState } from 'react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { ocistiPib, sacuvajDobavljaca, type Dobavljac } from '../../lib/nabavka';
import { VALUTA } from '../../lib/brend';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  dobavljac?: Dobavljac | null;
  onSacuvano: (d: Dobavljac) => void;
}

const PRAZNO = {
  naziv: '', pib: '', pdv_broj: '', adresa: '', grad: '', drzava: 'Crna Gora', telefon: '', email: '',
  ziro_racun: '', rok_placanja_dana: '', pocetno_stanje: '', pocetno_stanje_datum: '', napomena: '',
};

const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-focus';

export default function DobavljacForma({ isOpen, onClose, dobavljac, onSacuvano }: Props) {
  const [p, setP] = useState(PRAZNO);
  const [cuva, setCuva] = useState(false);
  const [greska, setGreska] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setGreska('');
    setP(dobavljac ? {
      naziv: dobavljac.naziv, pib: dobavljac.pib || '', pdv_broj: dobavljac.pdv_broj || '', adresa: dobavljac.adresa || '',
      grad: dobavljac.grad || '', drzava: dobavljac.drzava || '', telefon: dobavljac.telefon || '', email: dobavljac.email || '',
      ziro_racun: dobavljac.ziro_racun || '', rok_placanja_dana: dobavljac.rok_placanja_dana ? String(dobavljac.rok_placanja_dana) : '',
      pocetno_stanje: dobavljac.pocetno_stanje ? String(dobavljac.pocetno_stanje) : '', pocetno_stanje_datum: dobavljac.pocetno_stanje_datum || '',
      napomena: dobavljac.napomena || '',
    } : PRAZNO);
  }, [isOpen, dobavljac]);

  const set = (k: keyof typeof PRAZNO) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setP((s) => ({ ...s, [k]: e.target.value }));

  async function sacuvaj() {
    setGreska('');
    if (!p.naziv.trim()) return setGreska('Upišite naziv dobavljača.');
    const pib = ocistiPib(p.pib);
    if (pib && pib.length !== 8 && pib.length !== 13) return setGreska('PIB ima 8 cifara (firma) ili 13 (JMBG preduzetnika).');
    setCuva(true);
    try {
      const d = await sacuvajDobavljaca({
        ...(dobavljac ? { id: dobavljac.id } : {}),
        naziv: p.naziv.trim(), pib: pib || null, pdv_broj: p.pdv_broj || null, adresa: p.adresa || null, grad: p.grad || null,
        drzava: p.drzava || null, telefon: p.telefon || null, email: p.email || null, ziro_racun: p.ziro_racun || null,
        rok_placanja_dana: p.rok_placanja_dana ? Number(p.rok_placanja_dana) : null,
        pocetno_stanje: Number(String(p.pocetno_stanje).replace(',', '.')) || 0,
        pocetno_stanje_datum: p.pocetno_stanje_datum || null, napomena: p.napomena || null,
      });
      onSacuvano(d);
      onClose();
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Dobavljač nije sačuvan.');
    } finally {
      setCuva(false);
    }
  }

  const polje = (k: keyof typeof PRAZNO, naziv: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, klasa = '') => (
    <label className={`text-sm ${klasa}`}>
      <span className="block text-gray-700 font-medium mb-1">{naziv}</span>
      <input value={p[k]} onChange={set(k)} className={POLJE} {...extra} />
    </label>
  );

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={dobavljac ? 'Izmjena dobavljača' : 'Novi dobavljač'} size="lg">
      <div className="space-y-5">
        <div className="grid sm:grid-cols-2 gap-3">
          {polje('naziv', 'Naziv', { autoFocus: true }, 'sm:col-span-2')}
          {polje('pib', 'PIB', { inputMode: 'numeric', placeholder: '8 cifara' })}
          {polje('pdv_broj', 'PDV broj')}
          {polje('adresa', 'Adresa')}
          {polje('grad', 'Grad')}
          {polje('telefon', 'Telefon', { type: 'tel' })}
          {polje('email', 'Email', { type: 'email' })}
          {polje('ziro_racun', 'Žiro račun')}
          {polje('rok_placanja_dana', 'Rok plaćanja (dana)', { type: 'number', min: 0, placeholder: 'npr. 30' })}
        </div>
        <div className="rounded-lg bg-gray-50 p-4 space-y-3">
          <div>
            <p className="text-sm font-medium text-gray-900">Početno stanje</p>
            <p className="text-xs text-gray-500">Dug prema dobavljaču prenesen iz ranijeg perioda ili starog programa, ako ga ima.</p>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            {polje('pocetno_stanje', `Dugujemo (${VALUTA})`, { inputMode: 'decimal', placeholder: '0,00' })}
            {polje('pocetno_stanje_datum', 'Na dan', { type: 'date' })}
          </div>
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
