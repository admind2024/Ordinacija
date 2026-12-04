import { useState, useMemo } from 'react';
import { Plus, Edit, Trash2, Clock, Loader2, Save } from 'lucide-react';
import Card from '../components/ui/Card';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Modal from '../components/ui/Modal';
import { useCalendar } from '../contexts/CalendarContext';
import type { Service, ServiceCategory } from '../types';
import { VALUTA, iznosSaKodom } from '../lib/brend';
import { potvrdi, obavijesti } from '../components/ui/dijalozi';
import Select from '../components/ui/Select';
import PageHeader from '../components/ui/PageHeader';
import Pretraga from '../components/ui/Pretraga';
import Stat from '../components/ui/Stat';

export default function Services() {
  const {
    services, serviceCategories,
    createService, updateService, deleteService,
    createServiceCategory, updateServiceCategory, deleteServiceCategory,
  } = useCalendar();

  const [svcFormOpen, setSvcFormOpen] = useState(false);
  const [editSvc, setEditSvc] = useState<Service | null>(null);
  const [catFormOpen, setCatFormOpen] = useState(false);
  const [editCat, setEditCat] = useState<ServiceCategory | null>(null);

  // Service form state
  const [svcNaziv, setSvcNaziv] = useState('');
  const [svcCijena, setSvcCijena] = useState('');
  const [svcTrajanje, setSvcTrajanje] = useState('30');
  const [svcKategorija, setSvcKategorija] = useState('');
  const [svcSaving, setSvcSaving] = useState(false);

  // Category form state
  const [catNaziv, setCatNaziv] = useState('');
  const [catSaving, setCatSaving] = useState(false);

  function openSvcForm(svc?: Service) {
    if (svc) {
      setEditSvc(svc);
      setSvcNaziv(svc.naziv);
      setSvcCijena(String(svc.cijena));
      setSvcTrajanje(String(svc.trajanje));
      setSvcKategorija(svc.kategorija_id);
    } else {
      setEditSvc(null);
      setSvcNaziv('');
      setSvcCijena('');
      setSvcTrajanje('30');
      setSvcKategorija(serviceCategories[0]?.id || '');
    }
    setSvcFormOpen(true);
  }

  function openCatForm(cat?: ServiceCategory) {
    if (cat) {
      setEditCat(cat);
      setCatNaziv(cat.naziv);
    } else {
      setEditCat(null);
      setCatNaziv('');
    }
    setCatFormOpen(true);
  }

  async function handleSaveSvc(e: React.FormEvent) {
    e.preventDefault();
    if (!svcNaziv || !svcCijena) return;
    setSvcSaving(true);
    const data = {
      naziv: svcNaziv,
      cijena: Number(svcCijena),
      trajanje: Number(svcTrajanje) || 30,
      kategorija_id: svcKategorija,
      aktivan: true,
    };
    if (editSvc) {
      await updateService(editSvc.id, data);
    } else {
      await createService(data as Omit<Service, 'id'>);
    }
    setSvcSaving(false);
    setSvcFormOpen(false);
  }

  async function handleDeleteSvc(svc: Service) {
    if (!(await potvrdi(`Obrisati uslugu „${svc.naziv}”?`, { potvrdi: 'Obriši uslugu', opasno: true }))) return;
    await deleteService(svc.id);
  }

  async function handleSaveCat(e: React.FormEvent) {
    e.preventDefault();
    if (!catNaziv) return;
    setCatSaving(true);
    if (editCat) {
      await updateServiceCategory(editCat.id, { naziv: catNaziv });
    } else {
      await createServiceCategory({ naziv: catNaziv, redoslijed: serviceCategories.length + 1 });
    }
    setCatSaving(false);
    setCatFormOpen(false);
  }

  async function handleDeleteCat(cat: ServiceCategory) {
    const hasServices = services.some((s) => s.kategorija_id === cat.id);
    if (hasServices) {
      void obavijesti('Ne možete obrisati kategoriju koja ima usluge. Prvo premjestite ili obrišite usluge.');
      return;
    }
    if (!(await potvrdi(`Obrisati kategoriju „${cat.naziv}”?`, { potvrdi: 'Obriši kategoriju', opasno: true }))) return;
    await deleteServiceCategory(cat.id);
  }

  const [searchQuery, setSearchQuery] = useState('');

  const filteredServices = useMemo(() => {
    if (!searchQuery) return services;
    const q = searchQuery.toLowerCase();
    return services.filter((s) => s.naziv.toLowerCase().includes(q));
  }, [services, searchQuery]);

  const grouped = serviceCategories.map((cat) => ({
    ...cat,
    items: filteredServices.filter((s) => s.kategorija_id === cat.id),
  })).filter((cat) => !searchQuery || cat.items.length > 0);

  const uncategorized = filteredServices.filter((s) => !serviceCategories.find((c) => c.id === s.kategorija_id));

  return (
    <div>
      <PageHeader
        title="Artikli i cjenovnik"
        subtitle="Usluge, kategorije i cijene"
        actions={
          <>
            <Button variant="secondary" onClick={() => openCatForm()}>
              <Plus size={16} /> Nova kategorija
            </Button>
            <Button onClick={() => openSvcForm()}>
              <Plus size={16} /> Nova usluga
            </Button>
          </>
        }
      />

      <Pretraga
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Naziv usluge"
        oznaka="Pretraga usluga"
        className="max-w-sm mb-4"
      />

      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 mb-5">
        <Stat naslov="Usluga" vrijednost={services.length} />
        <Stat naslov="Kategorija" vrijednost={serviceCategories.length} />
        <Stat
          className="col-span-2 sm:col-span-1"
          naslov="Prosječna cijena"
          vrijednost={iznosSaKodom(services.length > 0 ? services.reduce((s, svc) => s + svc.cijena, 0) / services.length : 0, 0)}
          ton="teal"
        />
      </div>

      {/* Kategorije sa uslugama */}
      <div className="space-y-4">
        {grouped.map((cat) => (
          <Card key={cat.id} padding={false}>
            <div className="ps-[18px] pe-3 md:ps-6 md:pe-4 py-3 border-b border-border flex items-center justify-between gap-3">
              <div className="flex items-baseline gap-2.5 min-w-0">
                <h3 className="text-base font-semibold text-gray-900 truncate">{cat.naziv}</h3>
                <span className="text-[13px] text-gray-600 tabular-nums shrink-0">{cat.items.length}</span>
              </div>
              <div className="flex gap-0.5 shrink-0">
                <button onClick={() => openCatForm(cat)} className={IKONA_DUGME} aria-label={`Izmijeni kategoriju ${cat.naziv}`} title="Izmijeni kategoriju">
                  <Edit size={15} aria-hidden="true" />
                </button>
                <button onClick={() => handleDeleteCat(cat)} className={`${IKONA_DUGME} hover:text-danger-ink hover:bg-danger-surface`} aria-label={`Obriši kategoriju ${cat.naziv}`} title="Obriši kategoriju">
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
            {cat.items.length === 0 ? (
              <p className="px-[18px] md:px-6 py-4 text-sm text-gray-600">U ovoj kategoriji još nema usluga.</p>
            ) : (
              <div className="divide-y divide-border">
                {cat.items.map((svc) => (
                  <div key={svc.id} className="ps-[18px] pe-3 md:ps-6 md:pe-4 py-2.5 flex items-center gap-3 md:gap-4">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900">{svc.naziv}</p>
                      <div className="flex items-center gap-3 mt-0.5">
                        <span className="text-[13px] text-gray-600 flex items-center gap-1 tabular-nums">
                          <Clock size={12} aria-hidden="true" /> {svc.trajanje} min
                        </span>
                      </div>
                    </div>
                    <span className="text-sm font-semibold text-gray-900 tabular-nums whitespace-nowrap">{iznosSaKodom(svc.cijena, 2)}</span>
                    <div className="flex gap-0.5 shrink-0">
                      <button onClick={() => openSvcForm(svc)} className={IKONA_DUGME} aria-label={`Izmijeni uslugu ${svc.naziv}`} title="Izmijeni">
                        <Edit size={15} aria-hidden="true" />
                      </button>
                      <button onClick={() => handleDeleteSvc(svc)} className={`${IKONA_DUGME} hover:text-danger-ink hover:bg-danger-surface`} aria-label={`Obriši uslugu ${svc.naziv}`} title="Obriši">
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ))}

        {uncategorized.length > 0 && (
          <Card padding={false}>
            <div className="px-[18px] md:px-6 py-3.5 border-b border-border">
              <h3 className="text-base font-semibold text-gray-900">Bez kategorije</h3>
            </div>
            <div className="divide-y divide-border">
              {uncategorized.map((svc) => (
                <div key={svc.id} className="ps-[18px] pe-3 md:ps-6 md:pe-4 py-2.5 flex items-center gap-3 md:gap-4">
                  <div className="flex-1 min-w-0"><p className="text-sm font-medium text-gray-900">{svc.naziv}</p></div>
                  <span className="text-sm font-semibold text-gray-900 tabular-nums whitespace-nowrap">{iznosSaKodom(svc.cijena, 2)}</span>
                  <div className="flex gap-0.5 shrink-0">
                    <button onClick={() => openSvcForm(svc)} className={IKONA_DUGME} aria-label={`Izmijeni uslugu ${svc.naziv}`} title="Izmijeni"><Edit size={15} aria-hidden="true" /></button>
                    <button onClick={() => handleDeleteSvc(svc)} className={`${IKONA_DUGME} hover:text-danger-ink hover:bg-danger-surface`} aria-label={`Obriši uslugu ${svc.naziv}`} title="Obriši"><Trash2 size={15} aria-hidden="true" /></button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* Modal za uslugu */}
      <Modal isOpen={svcFormOpen} onClose={() => setSvcFormOpen(false)} title={editSvc ? 'Izmijeni uslugu' : 'Nova usluga'} size="md">
        <form onSubmit={handleSaveSvc} className="space-y-4">
          <Input label="Naziv usluge *" value={svcNaziv} onChange={(e) => setSvcNaziv(e.target.value)} required />
          <div className="grid grid-cols-2 gap-4">
            <Input label={`Cijena (${VALUTA}) *`} type="number" value={svcCijena} onChange={(e) => setSvcCijena(e.target.value)} required />
            <Input label="Trajanje (min)" type="number" value={svcTrajanje} onChange={(e) => setSvcTrajanje(e.target.value)} />
          </div>
          <div>
            <Select label="Kategorija"
              value={svcKategorija}
              onChange={(e) => setSvcKategorija(e.target.value)}
            >
              <option value="">Bez kategorije</option>
              {serviceCategories.map((c) => (
                <option key={c.id} value={c.id}>{c.naziv}</option>
              ))}
            </Select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setSvcFormOpen(false)}>Otkaži</Button>
            <Button type="submit" disabled={!svcNaziv || !svcCijena || svcSaving}>
              {svcSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {editSvc ? 'Sačuvaj' : 'Dodaj'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal za kategoriju */}
      <Modal isOpen={catFormOpen} onClose={() => setCatFormOpen(false)} title={editCat ? 'Izmijeni kategoriju' : 'Nova kategorija'} size="sm">
        <form onSubmit={handleSaveCat} className="space-y-4">
          <Input label="Naziv kategorije *" value={catNaziv} onChange={(e) => setCatNaziv(e.target.value)} required />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" type="button" onClick={() => setCatFormOpen(false)}>Otkaži</Button>
            <Button type="submit" disabled={!catNaziv || catSaving}>
              {catSaving ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
              {editCat ? 'Sačuvaj' : 'Dodaj'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

const IKONA_DUGME = 'inline-flex items-center justify-center size-9 rounded-lg text-gray-600 hover:text-gray-900 hover:bg-background transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
