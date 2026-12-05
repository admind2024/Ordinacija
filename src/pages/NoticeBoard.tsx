import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDistanceToNow, parseISO } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import { Plus, Pin, Pencil, Trash2, Check, CheckCircle2, RotateCcw, StickyNote, X } from 'lucide-react';
import Button from '../components/ui/Button';
import Modal from '../components/ui/Modal';
import Input from '../components/ui/Input';
import Textarea from '../components/ui/Textarea';
import Select from '../components/ui/Select';
import Badge from '../components/ui/Badge';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import EmptyState from '../components/ui/EmptyState';
import { potvrdi, obavijesti } from '../components/ui/dijalozi';
import GlavnaRadnja from '../components/layout/GlavnaRadnja';
import { oblik } from '../lib/oblik';

interface Biljeska {
  id: string;
  naslov: string;
  tekst: string | null;
  boja: string;
  oznake: string[];
  dodijeljeno_user_id: string | null;
  autor_user_id: string | null;
  zakaceno: boolean;
  rijeseno: boolean;
  created_at: string;
}

interface Korisnik { id: string; ime: string; prezime: string }

// Boje papirica: svijetle nijanse iz palete aplikacije + topla akcent boja.
const BOJE = ['#FEF3C7', '#E6F5F5', '#FDF6F1', '#FCE7F3', '#E0E7FF', '#F3F4F6'];
const NAZIV_BOJE: Record<string, string> = {
  '#FEF3C7': 'Žuta', '#E6F5F5': 'Tirkizna', '#FDF6F1': 'Krem', '#FCE7F3': 'Roze', '#E0E7FF': 'Plava', '#F3F4F6': 'Siva',
};

// Dugme-ikona na papiriću: papirić je u boji, pa je isticanje providno tamno umjesto sive podloge.
const IKONA = 'inline-flex items-center justify-center size-9 rounded-lg text-gray-600 transition-colors hover:bg-black/5 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus';
// Uključi/isključi filter (isti izgled kao filteri u kalendaru).
const filterDugme = (aktivno: boolean) => `inline-flex items-center gap-1.5 min-h-9 px-3.5 text-sm font-medium rounded-full border transition-colors
  focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
  ${aktivno ? 'bg-primary-50 border-primary-200 text-primary-800' : 'bg-white border-border text-gray-600 hover:bg-background hover:text-gray-900'}`;

const PRAZNA = { naslov: '', tekst: '', boja: BOJE[0], oznake: [] as string[], dodijeljeno: '', zakaceno: false };

export default function NoticeBoard() {
  const { user } = useAuth();
  const [notes, setNotes] = useState<Biljeska[]>([]);
  const [users, setUsers] = useState<Korisnik[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [samoMoje, setSamoMoje] = useState(false);
  const [prikaziRijesene, setPrikaziRijesene] = useState(false);
  const [oznakaFilter, setOznakaFilter] = useState('');

  const [editId, setEditId] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(PRAZNA);
  const [oznakaInput, setOznakaInput] = useState('');
  const [saving, setSaving] = useState(false);

  const refresh = useCallback(async () => {
    const [n, u] = await Promise.all([
      supabase.from('oglasna_tabla').select('*').order('zakaceno', { ascending: false }).order('created_at', { ascending: false }),
      supabase.from('users').select('id, ime, prezime').eq('aktivan', true).order('ime'),
    ]);
    if (n.error) setError('Oglasna tabla nije učitana: ' + n.error.message);
    else { setNotes((n.data || []) as Biljeska[]); setError(''); }
    setUsers((u.data || []) as Korisnik[]);
    setLoading(false);
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const sveOznake = useMemo(() => [...new Set(notes.flatMap((n) => n.oznake))].sort(), [notes]);
  const imeKorisnika = (id: string | null) => {
    const u = users.find((x) => x.id === id);
    return u ? `${u.ime} ${u.prezime}` : '';
  };

  const shown = notes.filter((n) =>
    (prikaziRijesene || !n.rijeseno) &&
    (!samoMoje || n.dodijeljeno_user_id === user?.id) &&
    (!oznakaFilter || n.oznake.includes(oznakaFilter))
  );
  const brojRijesenih = notes.filter((n) => n.rijeseno).length;
  const imaFiltera = samoMoje || !!oznakaFilter;

  function ponistiFiltere() {
    setSamoMoje(false);
    setOznakaFilter('');
  }

  function openNew() {
    setEditId(null);
    setF(PRAZNA);
    setOznakaInput('');
    setOpen(true);
  }

  function openEdit(n: Biljeska) {
    setEditId(n.id);
    setF({ naslov: n.naslov, tekst: n.tekst || '', boja: n.boja, oznake: n.oznake, dodijeljeno: n.dodijeljeno_user_id || '', zakaceno: n.zakaceno });
    setOznakaInput('');
    setOpen(true);
  }

  function dodajOznaku() {
    const t = oznakaInput.trim().replace(/,$/, '');
    if (t && !f.oznake.includes(t)) setF({ ...f, oznake: [...f.oznake, t] });
    setOznakaInput('');
  }

  async function handleSave() {
    if (!f.naslov.trim()) return;
    setSaving(true);
    const row = {
      naslov: f.naslov.trim(),
      tekst: f.tekst.trim() || null,
      boja: f.boja,
      oznake: f.oznake,
      dodijeljeno_user_id: f.dodijeljeno || null,
      zakaceno: f.zakaceno,
      updated_at: new Date().toISOString(),
    };
    const res = editId
      ? await supabase.from('oglasna_tabla').update(row).eq('id', editId)
      : await supabase.from('oglasna_tabla').insert({ ...row, autor_user_id: user?.id || null });
    setSaving(false);
    if (res.error) { void obavijesti('Bilješka nije sačuvana: ' + res.error.message); return; }
    setOpen(false);
    refresh();
  }

  async function patch(n: Biljeska, p: Partial<Biljeska>) {
    setNotes((prev) => prev.map((x) => (x.id === n.id ? { ...x, ...p } : x)));
    await supabase.from('oglasna_tabla').update({ ...p, updated_at: new Date().toISOString() }).eq('id', n.id);
  }

  async function handleDelete(n: Biljeska) {
    if (!(await potvrdi(`Obrisati bilješku „${n.naslov}”?`, { potvrdi: 'Obriši bilješku', opasno: true }))) return;
    await supabase.from('oglasna_tabla').delete().eq('id', n.id);
    refresh();
  }

  const dugmeNova = <Button onClick={openNew}><Plus size={16} aria-hidden="true" /> Nova bilješka</Button>;

  return (
    <div>
      <GlavnaRadnja className="mb-4">{dugmeNova}</GlavnaRadnja>

      {/* Filteri */}
      <div className="flex flex-wrap items-center gap-2 mb-5">
        <button type="button" aria-pressed={samoMoje} onClick={() => setSamoMoje(!samoMoje)} className={filterDugme(samoMoje)}>
          {samoMoje && <Check size={14} aria-hidden="true" />}
          Samo za mene
        </button>
        <button type="button" aria-pressed={prikaziRijesene} onClick={() => setPrikaziRijesene(!prikaziRijesene)} className={filterDugme(prikaziRijesene)}>
          {prikaziRijesene && <Check size={14} aria-hidden="true" />}
          I riješene
          {brojRijesenih > 0 && <span className="tabular-nums font-normal">{brojRijesenih}</span>}
        </button>
        {sveOznake.length > 0 && (
          <div className="w-full sm:w-48">
            <Select aria-label="Oznaka" value={oznakaFilter} onChange={(e) => setOznakaFilter(e.target.value)} className="rounded-full">
              <option value="">Sve oznake</option>
              {sveOznake.map((o) => <option key={o} value={o}>#{o}</option>)}
            </Select>
          </div>
        )}
        {!loading && !error && (
          <p className="sm:ml-auto text-sm text-gray-600 tabular-nums" aria-live="polite">
            {shown.length} {oblik(shown.length, 'bilješka', 'bilješke', 'bilješki')}
          </p>
        )}
      </div>

      {error && <div role="alert" className="mb-4 px-4 py-3 rounded-xl bg-danger-surface text-sm text-danger-ink">{error}</div>}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4" aria-busy="true" aria-label="Učitavanje bilješki">
          {[0, 1, 2].map((i) => <div key={i} className="h-36 rounded-[1.25rem] bg-border/60 motion-safe:animate-pulse" />)}
        </div>
      ) : shown.length === 0 ? (
        notes.length > 0 && (imaFiltera || brojRijesenih === notes.length) ? (
          <EmptyState
            icon={StickyNote}
            action={imaFiltera
              ? <Button variant="secondary" onClick={ponistiFiltere}>Poništi filtere</Button>
              : <Button variant="secondary" onClick={() => setPrikaziRijesene(true)}>Prikaži riješene</Button>}
          >
            {imaFiltera ? 'Nijedna bilješka ne odgovara izabranim filterima.' : 'Sve bilješke su riješene.'}
          </EmptyState>
        ) : (
          <EmptyState icon={StickyNote} action={dugmeNova}>
            Tabla je prazna. Ostavite poruku timu: ko ima kontrolu, šta treba naručiti, ko mijenja smjenu.
          </EmptyState>
        )
      ) : (
        <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {shown.map((n) => {
            const zaMene = !!n.dodijeljeno_user_id && n.dodijeljeno_user_id === user?.id;
            const autor = imeKorisnika(n.autor_user_id);
            return (
              <li key={n.id} className="flex">
                <article className="kartica w-full p-4 md:p-5 flex flex-col" style={n.rijeseno ? undefined : { backgroundColor: n.boja }}>
                  <header className="flex items-start gap-2">
                    <h2 className={`flex-1 min-w-0 pt-1.5 text-base font-semibold break-words ${n.rijeseno ? 'line-through text-gray-600' : 'text-gray-900'}`}>{n.naslov}</h2>
                    <button
                      type="button"
                      aria-pressed={n.zakaceno}
                      onClick={() => patch(n, { zakaceno: !n.zakaceno })}
                      className={`${IKONA} -mr-1.5 -mt-0.5 shrink-0 ${n.zakaceno ? 'text-gray-900' : ''}`}
                      aria-label={`Zakači na vrh: ${n.naslov}`}
                      title={n.zakaceno ? 'Zakačeno na vrh. Kliknite da otkačite.' : 'Zakači na vrh'}
                    >
                      <Pin size={16} className={n.zakaceno ? 'fill-current' : ''} aria-hidden="true" />
                    </button>
                  </header>

                  {n.tekst && <p className={`mt-1.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${n.rijeseno ? 'text-gray-600' : 'text-gray-900'}`}>{n.tekst}</p>}

                  {(n.rijeseno || n.dodijeljeno_user_id || n.oznake.length > 0) && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      {n.rijeseno && <Badge ton="success"><Check size={12} aria-hidden="true" /> Riješeno</Badge>}
                      {n.dodijeljeno_user_id && (
                        <span className={`inline-flex items-center min-h-7 px-2.5 rounded-full text-[13px] bg-white/70 ${zaMene ? 'font-semibold text-gray-900' : 'text-gray-700'}`}>
                          {zaMene ? 'Za vas' : `Za: ${imeKorisnika(n.dodijeljeno_user_id)}`}
                        </span>
                      )}
                      {n.oznake.map((o) => (
                        <button
                          key={o}
                          type="button"
                          aria-pressed={oznakaFilter === o}
                          onClick={() => setOznakaFilter(oznakaFilter === o ? '' : o)}
                          title={oznakaFilter === o ? 'Prikaži sve oznake' : `Prikaži samo oznaku ${o}`}
                          className={`inline-flex items-center min-h-7 px-2.5 rounded-full text-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                            ${oznakaFilter === o ? 'bg-white font-semibold text-gray-900' : 'bg-white/70 text-gray-700 hover:bg-white'}`}
                        >
                          #{o}
                        </button>
                      ))}
                    </div>
                  )}

                  <footer className="mt-auto pt-3 flex items-center justify-between gap-2">
                    <p className="min-w-0 truncate text-[13px] text-gray-600">
                      {autor && <>{autor}<span aria-hidden="true"> · </span></>}
                      {formatDistanceToNow(parseISO(n.created_at), { locale: sr, addSuffix: true })}
                    </p>
                    <span className="flex items-center shrink-0 -mr-1.5 -mb-1.5">
                      <button type="button" onClick={() => patch(n, { rijeseno: !n.rijeseno })} className={IKONA}
                        aria-label={n.rijeseno ? `Vrati među neriješene: ${n.naslov}` : `Označi kao riješeno: ${n.naslov}`}
                        title={n.rijeseno ? 'Vrati među neriješene' : 'Označi kao riješeno'}>
                        {n.rijeseno ? <RotateCcw size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
                      </button>
                      <button type="button" onClick={() => openEdit(n)} className={IKONA} aria-label={`Izmijeni bilješku: ${n.naslov}`} title="Izmijeni">
                        <Pencil size={16} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => handleDelete(n)} className={`${IKONA} hover:text-danger-ink`} aria-label={`Obriši bilješku: ${n.naslov}`} title="Obriši">
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </span>
                  </footer>
                </article>
              </li>
            );
          })}
        </ul>
      )}

      <Modal isOpen={open} onClose={() => setOpen(false)} title={editId ? 'Izmijeni bilješku' : 'Nova bilješka'} size="md">
        <div className="space-y-4">
          <Input id="ot-naslov" label="Naslov *" value={f.naslov} onChange={(e) => setF({ ...f, naslov: e.target.value })} maxLength={120} />
          <Textarea id="ot-tekst" label="Poruka" rows={4} value={f.tekst} onChange={(e) => setF({ ...f, tekst: e.target.value })} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Select id="ot-za" label="Za koga" value={f.dodijeljeno} onChange={(e) => setF({ ...f, dodijeljeno: e.target.value })}>
              <option value="">Cijeli tim</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.ime} {u.prezime}</option>)}
            </Select>
            <fieldset>
              <legend className="block text-sm font-medium text-gray-700 mb-1">Boja</legend>
              <div className="flex flex-wrap gap-1.5 pt-1">
                {BOJE.map((b) => (
                  <button key={b} type="button" onClick={() => setF({ ...f, boja: b })} aria-label={NAZIV_BOJE[b] ?? b} title={NAZIV_BOJE[b] ?? b} aria-pressed={f.boja === b}
                    className={`inline-flex items-center justify-center size-8 rounded-full border border-control text-gray-900 transition-shadow
                      focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2
                      ${f.boja === b ? 'ring-2 ring-focus ring-offset-2' : ''}`}
                    style={{ backgroundColor: b }}>
                    {f.boja === b && <Check size={16} aria-hidden="true" />}
                  </button>
                ))}
              </div>
            </fieldset>
          </div>
          <div>
            <label htmlFor="ot-oznaka" className="block text-sm font-medium text-gray-700 mb-1">Oznake</label>
            {f.oznake.length > 0 && (
              <ul className="flex flex-wrap gap-1.5 mb-2" aria-label="Dodate oznake">
                {f.oznake.map((o) => (
                  <li key={o} className="inline-flex items-center gap-0.5 min-h-7 pl-2.5 pr-1 rounded-full bg-neutral-surface text-[13px] text-neutral-ink">
                    #{o}
                    <button type="button" onClick={() => setF({ ...f, oznake: f.oznake.filter((x) => x !== o) })} aria-label={`Ukloni oznaku ${o}`}
                      className="inline-flex items-center justify-center size-6 rounded-full hover:bg-black/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                      <X size={14} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <Input id="ot-oznaka" value={oznakaInput} onChange={(e) => setOznakaInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); dodajOznaku(); } }}
              onBlur={dodajOznaku}
              list="ot-oznake" placeholder="npr. nabavka" aria-describedby="ot-oznaka-pomoc" />
            <p id="ot-oznaka-pomoc" className="mt-1 text-[13px] text-gray-600">Napišite oznaku i pritisnite Enter. Po oznakama se tabla kasnije filtrira.</p>
            <datalist id="ot-oznake">{sveOznake.map((o) => <option key={o} value={o} />)}</datalist>
          </div>
          <label className="flex items-center gap-2.5 min-h-10 text-sm text-gray-900 cursor-pointer">
            <input type="checkbox" checked={f.zakaceno} onChange={(e) => setF({ ...f, zakaceno: e.target.checked })} className="size-4 accent-primary-700" />
            Zakači na vrh table
          </label>
          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button variant="secondary" onClick={() => setOpen(false)}>Otkaži</Button>
            <Button onClick={handleSave} loading={saving} disabled={!f.naslov.trim()}>{editId ? 'Sačuvaj izmjene' : 'Dodaj bilješku'}</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
