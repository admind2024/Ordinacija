import { useState, useEffect, useMemo } from 'react';
import { Plus, Edit, Trash2, Package, BarChart3, Search, Loader2, Save, Printer, Download, Boxes, History, ClipboardCheck, FlaskConical } from 'lucide-react';
import StockTab from '../components/materials/StockTab';
import MovementsTab from '../components/materials/MovementsTab';
import CountTab from '../components/materials/CountTab';
import NormsTab from '../components/materials/NormsTab';
import Card from '../components/ui/Card';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Modal from '../components/ui/Modal';
import { useCalendar } from '../contexts/CalendarContext';
import { usePatients } from '../contexts/PatientsContext';
import { supabase } from '../lib/supabase';
import { exportToExcel, printToPdf, type ReportExport } from '../lib/exportReport';
import type { Material } from '../types';
import { VALUTA } from '../lib/brend';
import { potvrdi } from '../components/ui/dijalozi';

type MatTab = 'lager' | 'katalog' | 'kretanja' | 'popis' | 'norme' | 'izvjestaj';

interface UsageRow {
  id: string;
  datum: string;
  kolicina: number;
  material_naziv: string;
  material_jedinica: string;
  ljekar_ime: string;
  patient_ime: string;
}

export default function Materials() {
  const { materials, createMaterial, updateMaterial, deleteMaterial, doctors } = useCalendar();
  const { patients } = usePatients();
  const [tab, setTab] = useState<MatTab>('lager');
  const [search, setSearch] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [editMat, setEditMat] = useState<Material | null>(null);

  const [naziv, setNaziv] = useState('');
  const [jedinica, setJedinica] = useState('1 ml');
  const [sifra, setSifra] = useState('');
  const [kategorija, setKategorija] = useState('');
  const [brend, setBrend] = useState('');
  const [prag, setPrag] = useState('');
  const [nabavna, setNabavna] = useState('');
  const [saving, setSaving] = useState(false);

  const [usageData, setUsageData] = useState<UsageRow[]>([]);
  const [loadingUsage, setLoadingUsage] = useState(false);
  const [dateFrom, setDateFrom] = useState(() => {
    const d = new Date(); d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [dateTo, setDateTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [filterMaterial, setFilterMaterial] = useState('');
  const [filterDoctor, setFilterDoctor] = useState('');

  const filteredMaterials = useMemo(() => {
    if (!search) return materials;
    const q = search.toLowerCase();
    return materials.filter((m) => m.naziv.toLowerCase().includes(q));
  }, [materials, search]);

  function openForm(mat?: Material) {
    if (mat) { setEditMat(mat); setNaziv(mat.naziv); setJedinica(mat.jedinica_mjere); }
    else { setEditMat(null); setNaziv(''); setJedinica('1 ml'); }
    setSifra(mat?.sifra || '');
    setKategorija(mat?.kategorija || '');
    setBrend(mat?.brend || '');
    setPrag(mat?.min_kolicina ? String(mat.min_kolicina) : '');
    setNabavna(mat?.nabavna_cijena ? String(mat.nabavna_cijena) : '');
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!naziv) return;
    setSaving(true);
    const extra = {
      sifra: sifra.trim() || null,
      kategorija: kategorija.trim() || undefined,
      brend: brend.trim() || null,
      min_kolicina: Number(prag.replace(',', '.')) || 0,
      nabavna_cijena: Number(nabavna.replace(',', '.')) || 0,
    };
    // Stanje (trenutna_kolicina) se ne mijenja ovdje — ide kroz nabavku i popis.
    if (editMat) await updateMaterial(editMat.id, { naziv, jedinica_mjere: jedinica, ...extra });
    else await createMaterial({ naziv, jedinica_mjere: jedinica, trenutna_kolicina: 0, ...extra } as Omit<Material, 'id'>);
    setSaving(false);
    setFormOpen(false);
  }

  async function handleDelete(mat: Material) {
    if (!(await potvrdi(`Obrisati materijal „${mat.naziv}”?`, { potvrdi: 'Obriši materijal', opasno: true }))) return;
    await deleteMaterial(mat.id);
  }

  async function loadUsageReport() {
    setLoadingUsage(true);
    const { data } = await supabase
      .from('material_usage')
      .select('id, datum, kolicina, material_id, ljekar_id, patient_id')
      .gte('datum', dateFrom)
      .lte('datum', dateTo)
      .order('datum', { ascending: false });

    const rows: UsageRow[] = (data || []).map((u: any) => {
      const mat = materials.find((m) => m.id === u.material_id);
      const doc = doctors.find((d) => d.id === u.ljekar_id);
      const pat = patients.find((p) => p.id === u.patient_id);
      return {
        id: u.id, datum: u.datum, kolicina: Number(u.kolicina),
        material_naziv: mat?.naziv || '—', material_jedinica: mat?.jedinica_mjere || '',
        ljekar_ime: doc ? `${doc.titula || 'Dr'} ${doc.ime} ${doc.prezime}` : '—',
        patient_ime: pat ? `${pat.ime} ${pat.prezime}` : '—',
      };
    }).filter((r) => {
      if (filterMaterial && !r.material_naziv.toLowerCase().includes(filterMaterial.toLowerCase())) return false;
      if (filterDoctor && !r.ljekar_ime.toLowerCase().includes(filterDoctor.toLowerCase())) return false;
      return true;
    });

    setUsageData(rows);
    setLoadingUsage(false);
  }

  useEffect(() => { if (tab === 'izvjestaj') loadUsageReport(); }, [tab, dateFrom, dateTo, filterMaterial, filterDoctor]);

  const usageSummary = useMemo(() => {
    const map: Record<string, { naziv: string; jedinica: string; total: number; vrijednost: number }> = {};
    for (const u of usageData) {
      if (!map[u.material_naziv]) {
        const mat = materials.find((m) => m.naziv === u.material_naziv);
        map[u.material_naziv] = {
          naziv: u.material_naziv,
          jedinica: u.material_jedinica,
          total: 0,
          vrijednost: 0,
        };
        // prodji kroz sve rows for this material, compute
        void mat;
      }
      map[u.material_naziv].total += u.kolicina;
      const mat = materials.find((m) => m.naziv === u.material_naziv);
      if (mat) map[u.material_naziv].vrijednost += u.kolicina * (Number(mat.nabavna_cijena) || 0);
    }
    return Object.values(map).sort((a, b) => b.total - a.total);
  }, [usageData, materials]);

  // ====== EXPORT (PDF + Excel) ======
  function buildExport(): ReportExport {
    const subtitle = `Period: ${dateFrom} — ${dateTo}${filterMaterial ? ` | Materijal: ${filterMaterial}` : ''}${filterDoctor ? ` | Ljekar: ${filterDoctor}` : ''}`;
    const totalVrijednost = usageSummary.reduce((s, r) => s + r.vrijednost, 0);

    return {
      title: 'Izvještaj utroška materijala',
      subtitle,
      sheets: [
        {
          name: 'Ukupno po materijalu',
          columns: [
            { key: 'naziv',      label: 'Materijal' },
            { key: 'total',      label: 'Količina', format: 'number' },
            { key: 'jedinica',   label: 'Jedinica' },
            { key: 'vrijednost', label: `Vrijednost (${VALUTA})`, format: 'currency' },
          ],
          rows: [
            ...usageSummary.map((s) => ({
              naziv: s.naziv,
              total: Number(s.total.toFixed(2)),
              jedinica: s.jedinica,
              vrijednost: Number(s.vrijednost.toFixed(2)),
            })),
            {
              naziv: 'UKUPNO',
              total: '',
              jedinica: '',
              vrijednost: Number(totalVrijednost.toFixed(2)),
            },
          ],
        },
        {
          name: 'Detaljan izvjestaj',
          columns: [
            { key: 'datum',    label: 'Datum' },
            { key: 'material', label: 'Materijal' },
            { key: 'kolicina', label: 'Količina', format: 'number' },
            { key: 'jedinica', label: 'Jedinica' },
            { key: 'pacijent', label: 'Pacijent' },
            { key: 'ljekar',   label: 'Ljekar' },
          ],
          rows: usageData.map((u) => ({
            datum: u.datum,
            material: u.material_naziv,
            kolicina: Number(u.kolicina.toFixed(2)),
            jedinica: u.material_jedinica,
            pacijent: u.patient_ime,
            ljekar: u.ljekar_ime,
          })),
        },
      ],
    };
  }

  function handleExportExcel() {
    exportToExcel(buildExport());
  }

  function handlePrintPdf() {
    printToPdf(buildExport());
  }

  return (
    <div>
      {tab === 'katalog' && (
        <div className="flex items-center justify-end mb-4">
          <Button onClick={() => openForm()}><Plus size={16} /> Dodaj materijal</Button>
        </div>
      )}

      <div className="-mx-3 md:mx-0 px-3 md:px-0 overflow-x-auto mb-6">
      <div className="flex gap-1 bg-border/60 rounded-xl p-1 w-max md:w-fit">
        {([
          { key: 'lager' as const, label: 'Lager', icon: Boxes },
          { key: 'katalog' as const, label: 'Katalog', icon: Package },
          { key: 'kretanja' as const, label: 'Kretanja', icon: History },
          { key: 'popis' as const, label: 'Popis', icon: ClipboardCheck },
          { key: 'norme' as const, label: 'Norme po usluzi', icon: FlaskConical },
          { key: 'izvjestaj' as const, label: 'Izvještaj utroška', icon: BarChart3 },
        ]).map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`px-4 py-2 text-sm font-medium rounded-md transition-colors flex items-center gap-2 whitespace-nowrap
              ${tab === t.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700'}`}>
            <t.icon size={16} /> {t.label}
          </button>
        ))}
      </div>
      </div>

      {tab === 'lager' && <StockTab />}
      {tab === 'kretanja' && <MovementsTab materials={materials} />}
      {tab === 'popis' && <CountTab />}
      {tab === 'norme' && <NormsTab materials={materials} />}

      {tab === 'katalog' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" />
            <input type="text" placeholder="Pretraži materijale..." value={search} onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-10 pr-3 py-2 border border-control rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-focus" />
          </div>
          <Card padding={false}>
            <div className="px-6 py-3 border-b border-border bg-gray-50 flex items-center justify-between">
              <span className="text-xs font-semibold text-gray-500 uppercase">Naziv</span>
              <span className="text-xs font-semibold text-gray-500 uppercase">Jedinica</span>
            </div>
            <div className="divide-y divide-border max-h-[600px] overflow-y-auto">
              {filteredMaterials.map((mat) => (
                <div key={mat.id} className="px-6 py-3 flex items-center justify-between hover:bg-gray-50">
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-gray-900">{mat.naziv}</span>
                    {(mat.sifra || mat.kategorija || mat.brend) && (
                      <span className="block text-xs text-gray-500">{[mat.sifra, mat.kategorija, mat.brend].filter(Boolean).join(' · ')}</span>
                    )}
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-gray-500">{mat.jedinica_mjere}</span>
                    <button onClick={() => openForm(mat)} className="p-1.5 text-gray-500 hover:text-primary-700 rounded-lg"><Edit size={14} /></button>
                    <button onClick={() => handleDelete(mat)} className="p-1.5 text-gray-500 hover:text-red-600 rounded-lg"><Trash2 size={14} /></button>
                  </div>
                </div>
              ))}
              {filteredMaterials.length === 0 && <p className="px-6 py-8 text-sm text-gray-500 text-center">Nema materijala</p>}
            </div>
          </Card>
        </div>
      )}

      {tab === 'izvjestaj' && (
        <div className="space-y-6">
          <Card>
            <div className="flex flex-wrap gap-4 items-end justify-between">
              <div className="flex flex-wrap gap-4 items-end">
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Od</label>
                  <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)}
                    className="px-3 py-2 border border-control rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-focus" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Do</label>
                  <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)}
                    className="px-3 py-2 border border-control rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-focus" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Materijal</label>
                  <input type="text" placeholder="Svi" value={filterMaterial} onChange={(e) => setFilterMaterial(e.target.value)}
                    className="px-3 py-2 border border-control rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-focus" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1">Ljekar</label>
                  <input type="text" placeholder="Svi" value={filterDoctor} onChange={(e) => setFilterDoctor(e.target.value)}
                    className="px-3 py-2 border border-control rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-focus" />
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  onClick={handlePrintPdf}
                  disabled={usageData.length === 0}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-white border border-gray-300 text-gray-700 hover:bg-gray-50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title="Štampaj izvještaj kao PDF"
                >
                  <Printer size={13} /> PDF
                </button>
                <button
                  onClick={handleExportExcel}
                  disabled={usageData.length === 0}
                  className="flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-gray-900 text-white hover:bg-gray-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title="Preuzmi izvještaj kao Excel"
                >
                  <Download size={13} /> Excel
                </button>
              </div>
            </div>
          </Card>

          {usageSummary.length > 0 && (
            <Card>
              <h3 className="text-sm font-semibold text-gray-500 uppercase tracking-[0.08em] mb-3">Ukupan utrošak po materijalu</h3>
              <div className="space-y-2">
                {usageSummary.map((s) => (
                  <div key={s.naziv} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                    <span className="text-sm font-medium text-gray-900">{s.naziv}</span>
                    <span className="text-sm font-bold text-purple-700">{s.total} {s.jedinica}</span>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card padding={false}>
            <div className="px-6 py-3 border-b border-border bg-gray-50 flex items-center gap-4 text-xs font-semibold text-gray-500 uppercase">
              <span className="w-24">Datum</span>
              <span className="flex-1">Materijal</span>
              <span className="w-20 text-center">Količina</span>
              <span className="w-36">Pacijent</span>
              <span className="w-36">Ljekar</span>
            </div>
            {loadingUsage ? (
              <div className="flex items-center justify-center py-12"><Loader2 size={24} className="animate-spin text-gray-500" /></div>
            ) : usageData.length === 0 ? (
              <p className="px-6 py-8 text-sm text-gray-500 text-center">Nema podataka za odabrani period</p>
            ) : (
              <div className="divide-y divide-border max-h-[500px] overflow-y-auto">
                {usageData.map((u) => (
                  <div key={u.id} className="px-6 py-3 flex items-center gap-4 hover:bg-gray-50">
                    <span className="text-sm text-gray-600 w-24">{u.datum}</span>
                    <span className="text-sm font-medium text-gray-900 flex-1">{u.material_naziv}</span>
                    <span className="text-sm font-bold text-purple-700 w-20 text-center">{u.kolicina} {u.material_jedinica}</span>
                    <span className="text-sm text-gray-600 w-36 truncate">{u.patient_ime}</span>
                    <span className="text-sm text-gray-600 w-36 truncate">{u.ljekar_ime}</span>
                  </div>
                ))}
              </div>
            )}
            {usageData.length > 0 && (
              <div className="px-6 py-3 border-t border-border bg-gray-50 text-xs text-gray-500">Prikazano {usageData.length} zapisa</div>
            )}
          </Card>
        </div>
      )}

      <Modal isOpen={formOpen} onClose={() => setFormOpen(false)} title={editMat ? 'Izmijeni materijal' : 'Novi materijal'} size="sm">
        <form onSubmit={handleSave} className="space-y-4">
          <Input label="Naziv *" value={naziv} onChange={(e) => setNaziv(e.target.value)} required />
          <Input label="Jedinica mjere" value={jedinica} onChange={(e) => setJedinica(e.target.value)} placeholder="1 ml" />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Šifra" value={sifra} onChange={(e) => setSifra(e.target.value)} />
            <Input label="Kategorija" value={kategorija} onChange={(e) => setKategorija(e.target.value)} placeholder="npr. Fileri" />
            <Input label="Brend" value={brend} onChange={(e) => setBrend(e.target.value)} />
            <Input label={`Nabavna cijena (${VALUTA})`} inputMode="decimal" value={nabavna} onChange={(e) => setNabavna(e.target.value)} />
          </div>
          <Input label="Upozori kad stanje padne na" inputMode="decimal" value={prag} onChange={(e) => setPrag(e.target.value)} placeholder="npr. 5" />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setFormOpen(false)}>Otkaži</Button>
            <Button type="submit" disabled={!naziv || saving}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {editMat ? 'Sačuvaj' : 'Dodaj'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
