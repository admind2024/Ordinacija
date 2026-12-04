import { useCallback, useEffect, useMemo, useState } from 'react';
import { addDays, endOfMonth, format, startOfMonth, startOfWeek, subMonths } from 'date-fns';
import * as XLSX from 'xlsx';
import { Clock, Download, Pencil, Plus, Trash2 } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Modal from '../../components/ui/Modal';
import Poruka from '../../components/backoffice/Poruka';
import { supabase } from '../../lib/supabase';
import { obrisiUnos, sacuvajUnos, satiMin, trajanjeMin, ucitajUnose, type UnosRada } from '../../lib/radnoVrijeme';
import IconButton from '../../components/ui/IconButton';
import { potvrdi } from '../../components/ui/dijalozi';

interface Korisnik { id: string; ime: string; prezime: string; aktivan: boolean }
type Preset = 'sedmica' | 'mjesec' | 'prosli' | 'rucno';

const d = (x: Date) => format(x, 'yyyy-MM-dd');
const uLokalno = (iso: string) => format(new Date(iso), "yyyy-MM-dd'T'HH:mm");

export default function RadnoVrijeme() {
  const [korisnici, setKorisnici] = useState<Korisnik[]>([]);
  const [unosi, setUnosi] = useState<UnosRada[]>([]);
  const [preset, setPreset] = useState<Preset>('mjesec');
  const [od, setOd] = useState(d(startOfMonth(new Date())));
  const [doD, setDoD] = useState(d(endOfMonth(new Date())));
  const [korisnikF, setKorisnikF] = useState('');
  const [izmjena, setIzmjena] = useState<Partial<UnosRada> | null>(null);
  const [poruka, setPoruka] = useState('');

  const ucitaj = useCallback(async () => {
    const [k, u] = await Promise.all([
      supabase.from('users').select('id, ime, prezime, aktivan').order('ime'),
      ucitajUnose(new Date(`${od}T00:00:00`).toISOString(), addDays(new Date(`${doD}T00:00:00`), 1).toISOString()),
    ]);
    setKorisnici((k.data || []) as Korisnik[]);
    setUnosi(u);
  }, [od, doD]);
  useEffect(() => { void ucitaj(); }, [ucitaj]);

  function izaberi(p: Preset) {
    setPreset(p);
    const s = new Date();
    if (p === 'sedmica') { const pon = startOfWeek(s, { weekStartsOn: 1 }); setOd(d(pon)); setDoD(d(addDays(pon, 6))); }
    if (p === 'mjesec') { setOd(d(startOfMonth(s))); setDoD(d(endOfMonth(s))); }
    if (p === 'prosli') { const m = subMonths(s, 1); setOd(d(startOfMonth(m))); setDoD(d(endOfMonth(m))); }
  }

  const ime = (id: string) => { const k = korisnici.find((x) => x.id === id); return k ? `${k.ime} ${k.prezime}` : 'Nepoznat'; };
  const vidljivi = unosi.filter((u) => !korisnikF || u.user_id === korisnikF);
  const poKorisniku = useMemo(() => {
    const m = new Map<string, { min: number; dana: Set<string>; otvoren: boolean }>();
    unosi.forEach((u) => {
      const x = m.get(u.user_id) || { min: 0, dana: new Set<string>(), otvoren: false };
      x.min += trajanjeMin(u);
      x.dana.add(u.pocetak.slice(0, 10));
      x.otvoren ||= !u.kraj;
      m.set(u.user_id, x);
    });
    return [...m.entries()].map(([id, x]) => ({ id, ...x })).sort((a, b) => b.min - a.min);
  }, [unosi]);

  function izvoz() {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(poKorisniku.map((x) => ({
      Radnik: ime(x.id), 'Dana rada': x.dana.size, Sati: Math.round((x.min / 60) * 100) / 100,
    }))), 'Zbir');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(vidljivi.map((u) => ({
      Radnik: ime(u.user_id), Početak: format(new Date(u.pocetak), 'dd.MM.yyyy HH:mm'), Kraj: u.kraj ? format(new Date(u.kraj), 'dd.MM.yyyy HH:mm') : 'u toku',
      Minuta: trajanjeMin(u), 'Ručno uneseno': u.rucno ? 'Da' : 'Ne', Napomena: u.napomena || '',
    }))), 'Unosi');
    XLSX.writeFile(wb, `Radno_vrijeme_${od}_${doD}.xlsx`);
  }

  return (
    <div className="max-w-6xl space-y-4">
      <Poruka tekst={poruka} onZatvori={() => setPoruka('')} />
      <Card padding={false} className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5" role="group" aria-label="Period">
            {([['sedmica', 'Ova sedmica'], ['mjesec', 'Ovaj mjesec'], ['prosli', 'Prošli mjesec']] as [Preset, string][]).map(([k, n]) => (
              <button key={k} onClick={() => izaberi(k)} className={`px-3 py-1.5 text-sm rounded-md ${preset === k ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}>{n}</button>
            ))}
          </div>
          <input type="date" value={od} onChange={(e) => { setOd(e.target.value); setPreset('rucno'); }} aria-label="Od" className="px-3 py-1.5 border border-control rounded-lg text-sm" />
          <input type="date" value={doD} onChange={(e) => { setDoD(e.target.value); setPreset('rucno'); }} aria-label="Do" className="px-3 py-1.5 border border-control rounded-lg text-sm" />
          <select value={korisnikF} onChange={(e) => setKorisnikF(e.target.value)} aria-label="Radnik" className="px-3 py-1.5 border border-control rounded-lg bg-white text-sm">
            <option value="">Svi radnici</option>
            {korisnici.map((k) => <option key={k.id} value={k.id}>{k.ime} {k.prezime}</option>)}
          </select>
          <div className="ms-auto flex gap-2">
            <Button variant="secondary" size="sm" onClick={izvoz} disabled={!unosi.length}><Download size={15} /> Excel</Button>
            <Button size="sm" onClick={() => setIzmjena({ user_id: korisnikF || korisnici[0]?.id, pocetak: new Date(`${d(new Date())}T09:00:00`).toISOString() })}><Plus size={15} /> Ručni unos</Button>
          </div>
        </div>
      </Card>

      <Card padding={false} className="overflow-hidden">
        <div className="px-4 py-3 border-b border-border"><h3 className="font-semibold text-gray-900">Zbir po radniku</h3></div>
        {poKorisniku.length ? (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600"><tr><th className="text-left font-medium px-4 py-2">Radnik</th><th className="text-right font-medium px-4 py-2">Dana</th><th className="text-right font-medium px-4 py-2">Ukupno</th><th className="text-right font-medium px-4 py-2">Prosjek po danu</th></tr></thead>
            <tbody>
              {poKorisniku.map((x) => (
                <tr key={x.id} className="border-t border-border">
                  <td className="px-4 py-2">{ime(x.id)}{x.otvoren && <span className="ms-2 text-xs px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700">sada radi</span>}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{x.dana.size}</td>
                  <td className="px-4 py-2 text-right tabular-nums font-medium">{satiMin(x.min)}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-gray-600">{satiMin(Math.round(x.min / Math.max(1, x.dana.size)))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="py-10 text-center text-gray-500 text-sm"><Clock className="mx-auto mb-2 text-gray-300" size={28} />Nema zabilježenog rada u periodu. Radnici bilježe vrijeme dugmetom „Počni rad” u zaglavlju.</p>
        )}
      </Card>

      {vidljivi.length > 0 && (
        <Card padding={false} className="overflow-hidden">
          <div className="px-4 py-3 border-b border-border"><h3 className="font-semibold text-gray-900">Svi unosi</h3></div>
          <table className="w-full text-sm">
            <tbody>
              {vidljivi.map((u) => (
                <tr key={u.id} className="border-t border-border first:border-t-0">
                  <td className="px-4 py-2">{ime(u.user_id)}</td>
                  <td className="px-4 py-2 tabular-nums text-gray-700">{format(new Date(u.pocetak), 'dd.MM. HH:mm')} – {u.kraj ? format(new Date(u.kraj), 'HH:mm') : 'u toku'}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{satiMin(trajanjeMin(u))}</td>
                  <td className="px-4 py-2 text-gray-500">{u.rucno ? 'ručno' : ''}{u.napomena ? ` · ${u.napomena}` : ''}</td>
                  <td className="px-2 py-2 text-right whitespace-nowrap">
                    <IconButton onClick={() => setIzmjena(u)} size="sm" aria-label="Izmijeni unos"><Pencil size={15} /></IconButton>
                    <IconButton onClick={async () => { if (!(await potvrdi('Obrisati ovaj unos radnog vremena?', { potvrdi: 'Obriši unos', opasno: true }))) return; await obrisiUnos(u.id); setPoruka('Unos je obrisan.'); void ucitaj(); }} size="sm" ton="danger" aria-label="Obriši unos"><Trash2 size={15} /></IconButton>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <UnosModal unos={izmjena} korisnici={korisnici} onClose={() => setIzmjena(null)} onSacuvano={() => { setPoruka('Unos je sačuvan.'); setIzmjena(null); void ucitaj(); }} />
    </div>
  );
}

function UnosModal({ unos, korisnici, onClose, onSacuvano }: { unos: Partial<UnosRada> | null; korisnici: Korisnik[]; onClose: () => void; onSacuvano: () => void }) {
  const [userId, setUserId] = useState('');
  const [pocetak, setPocetak] = useState('');
  const [kraj, setKraj] = useState('');
  const [napomena, setNapomena] = useState('');
  const [greska, setGreska] = useState('');

  useEffect(() => {
    if (!unos) return;
    setUserId(unos.user_id || '');
    setPocetak(unos.pocetak ? uLokalno(unos.pocetak) : '');
    setKraj(unos.kraj ? uLokalno(unos.kraj) : unos.id ? '' : (unos.pocetak ? uLokalno(new Date(new Date(unos.pocetak).getTime() + 8 * 3600000).toISOString()) : ''));
    setNapomena(unos.napomena || '');
    setGreska('');
  }, [unos]);

  async function sacuvaj() {
    if (!userId || !pocetak) return setGreska('Izaberite radnika i početak.');
    try {
      await sacuvajUnos({ id: unos?.id, user_id: userId, pocetak: new Date(pocetak).toISOString(), kraj: kraj ? new Date(kraj).toISOString() : null, napomena: napomena || null });
      onSacuvano();
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Unos nije sačuvan.');
    }
  }

  return (
    <Modal isOpen={!!unos} onClose={onClose} title={unos?.id ? 'Izmjena unosa' : 'Ručni unos rada'} size="sm">
      <div className="space-y-3 text-sm">
        <label className="block"><span className="block text-gray-700 font-medium mb-1">Radnik</span>
          <select value={userId} onChange={(e) => setUserId(e.target.value)} className="w-full px-3 py-2 border border-control rounded-lg bg-white">
            {korisnici.map((k) => <option key={k.id} value={k.id}>{k.ime} {k.prezime}</option>)}
          </select></label>
        <label className="block"><span className="block text-gray-700 font-medium mb-1">Početak</span>
          <input type="datetime-local" value={pocetak} onChange={(e) => setPocetak(e.target.value)} className="w-full px-3 py-2 border border-control rounded-lg" /></label>
        <label className="block"><span className="block text-gray-700 font-medium mb-1">Kraj</span>
          <input type="datetime-local" value={kraj} min={pocetak} onChange={(e) => setKraj(e.target.value)} className="w-full px-3 py-2 border border-control rounded-lg" /></label>
        <label className="block"><span className="block text-gray-700 font-medium mb-1">Napomena</span>
          <input value={napomena} onChange={(e) => setNapomena(e.target.value)} placeholder="npr. zaboravila da klikne Završi" className="w-full px-3 py-2 border border-control rounded-lg" /></label>
        {greska && <p className="text-danger" role="alert">{greska}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={onClose}>Odustani</Button>
          <Button onClick={() => void sacuvaj()}>Sačuvaj</Button>
        </div>
      </div>
    </Modal>
  );
}
