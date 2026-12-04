import { useEffect, useState } from 'react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { sacuvajKategoriju, type KategorijaTroska } from '../../lib/nabavka';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  kategorije: KategorijaTroska[];
  onPromjena: () => void;
}

// Kategorije troškova: naziv, boja, redosled i da li se nudi pri unosu.
// Ne brišu se (stare fakture ostaju u svojoj kategoriji) — samo se isključuju.
export default function KategorijeModal({ isOpen, onClose, kategorije, onPromjena }: Props) {
  const [redovi, setRedovi] = useState<KategorijaTroska[]>([]);
  const [novi, setNovi] = useState('');
  const [greska, setGreska] = useState('');

  useEffect(() => { if (isOpen) { setRedovi(kategorije); setGreska(''); } }, [isOpen, kategorije]);

  async function sacuvaj(k: KategorijaTroska) {
    try {
      await sacuvajKategoriju(k);
      onPromjena();
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Izmjena nije sačuvana.');
    }
  }

  async function dodaj() {
    if (!novi.trim()) return;
    try {
      await sacuvajKategoriju({ naziv: novi.trim(), redosled: 500 });
      setNovi('');
      onPromjena();
    } catch (e) {
      setGreska(e instanceof Error && e.message.includes('duplicate') ? 'Kategorija sa tim nazivom već postoji.' : 'Kategorija nije dodata.');
    }
  }

  const promijeni = (id: string, izmjena: Partial<KategorijaTroska>) =>
    setRedovi((r) => r.map((k) => (k.id === id ? { ...k, ...izmjena } : k)));

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Kategorije troškova" size="md">
      <div className="space-y-4 text-sm">
        <ul className="divide-y divide-border rounded-lg border border-border">
          {redovi.map((k) => (
            <li key={k.id} className="flex items-center gap-3 px-3 py-2">
              <input type="color" value={k.boja} aria-label={`Boja: ${k.naziv}`}
                onChange={(e) => promijeni(k.id, { boja: e.target.value })} onBlur={() => void sacuvaj(k)}
                className="w-7 h-7 rounded border border-border bg-white p-0.5 shrink-0" />
              <input value={k.naziv} aria-label="Naziv kategorije"
                onChange={(e) => promijeni(k.id, { naziv: e.target.value })} onBlur={() => void sacuvaj(k)}
                className={`flex-1 min-w-0 px-2 py-1.5 border border-transparent hover:border-border focus:border-border rounded-lg ${k.aktivan ? '' : 'text-gray-500 line-through'}`} />
              <label className="flex items-center gap-1.5 text-gray-600 shrink-0">
                <input type="checkbox" checked={k.aktivan} className="w-4 h-4 accent-primary-600"
                  onChange={(e) => { const n = { ...k, aktivan: e.target.checked }; promijeni(k.id, n); void sacuvaj(n); }} />
                U upotrebi
              </label>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <input value={novi} onChange={(e) => setNovi(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void dodaj()}
            placeholder="Nova kategorija" className="flex-1 px-3 py-2 border border-control rounded-lg" />
          <Button onClick={() => void dodaj()} disabled={!novi.trim()}>Dodaj</Button>
        </div>
        <p className="text-xs text-gray-500">Kategorija se ne briše, nego isključuje — stare fakture ostaju u njoj, a pri unosu se više ne nudi.</p>
        {greska && <p className="text-danger">{greska}</p>}
      </div>
    </Modal>
  );
}
