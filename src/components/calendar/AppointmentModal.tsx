import { useState, useMemo, useRef, useEffect } from 'react';
import { format, addMinutes } from 'date-fns';
import { X } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import Input from '../ui/Input';
import { useCalendar } from '../../contexts/CalendarContext';
import { usePatients } from '../../contexts/PatientsContext';
import { supabase } from '../../lib/supabase';
import { loadRaspored, provjeriDostupnost, type RasporedPodaci } from '../../lib/schedule';
import { loadNorme, type Norma } from '../../lib/lager';
import { blokadaOrdinacije } from '../../lib/events';
import type { Appointment, AppointmentService } from '../../types';
import { iznosSaKodom } from '../../lib/brend';
import { potvrdi, obavijesti } from '../ui/dijalozi';
import Select from '../ui/Select';
import Textarea from '../ui/Textarea';

interface AppointmentModalProps {
  isOpen: boolean;
  onClose: () => void;
  editAppointment?: Appointment | null;
  defaultDate?: Date;
  defaultTime?: string;
  // Predpopunjavanje (npr. zakazivanje sa liste cekanja)
  defaultPatientId?: string;
  defaultDoctorId?: string;
  defaultServiceId?: string;
  onCreated?: (appointment: Appointment) => void;
}

const durations = [15, 20, 30, 45, 60, 90, 120];

export default function AppointmentModal({
  isOpen,
  onClose,
  editAppointment,
  defaultDate,
  defaultTime,
  defaultPatientId,
  defaultDoctorId,
  defaultServiceId,
  onCreated,
}: AppointmentModalProps) {
  const { createAppointment, updateAppointment, doctors, rooms, services, materials, appointments } = useCalendar();
  const { patients, updatePatient } = usePatients();
  const isEdit = !!editAppointment;

  // Raspored rada (radno vrijeme + odsustva) za upozorenje pri zakazivanju
  const [raspored, setRaspored] = useState<RasporedPodaci | null>(null);
  useEffect(() => {
    loadRaspored().then(setRaspored).catch(() => setRaspored(null));
  }, []);
  // Norme utroska po usluzi — materijali se predlazu cim se usluga doda
  const [norme, setNorme] = useState<Norma[]>([]);
  useEffect(() => {
    loadNorme().then(setNorme).catch(() => setNorme([]));
  }, []);

  const [patientSearch, setPatientSearch] = useState('');
  // Pol pacijenta se bira uz svaki termin (obavezan, jer bira sliku za zone tretmana u kartonu).
  // Prazno = ostaje pol upisan u podacima pacijenta; izbor se upisuje i u podatke pacijenta.
  const [polIzbor, setPolIzbor] = useState<'' | 'zenski' | 'muski' | 'ostalo'>('');
  const [selectedPatientId, setSelectedPatientId] = useState(editAppointment?.patient_id || defaultPatientId || '');
  const [doctorId, setDoctorId] = useState(editAppointment?.doctor_id || defaultDoctorId || doctors[0]?.id || '');
  const [roomId, setRoomId] = useState(editAppointment?.room_id || rooms[0]?.id || '');
  const [datum, setDatum] = useState(() => {
    if (editAppointment) {
      const d = new Date(editAppointment.pocetak);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }
    if (defaultDate) return format(defaultDate, 'yyyy-MM-dd');
    return format(new Date(), 'yyyy-MM-dd');
  });
  const [vrijeme, setVrijeme] = useState(() => {
    if (editAppointment) {
      const d = new Date(editAppointment.pocetak);
      return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    return defaultTime || '09:00';
  });
  const [trajanje, setTrajanje] = useState(() => {
    if (editAppointment) {
      const mins = Math.round(
        (new Date(editAppointment.kraj).getTime() - new Date(editAppointment.pocetak).getTime()) / 60000
      );
      return mins;
    }
    const svc = defaultServiceId ? services.find((s) => s.id === defaultServiceId) : undefined;
    return svc?.trajanje || 30;
  });
  const [selectedServices, setSelectedServices] = useState<AppointmentService[]>(() => {
    if (editAppointment) return editAppointment.services || [];
    const svc = defaultServiceId ? services.find((s) => s.id === defaultServiceId) : undefined;
    if (!svc) return [];
    const pop = patients.find((p) => p.id === defaultPatientId)?.popust || 0;
    return [{
      id: `as-${Date.now()}`,
      appointment_id: '',
      service_id: svc.id,
      naziv: svc.naziv,
      cijena: svc.cijena,
      kolicina: 1,
      popust: pop,
      ukupno: svc.cijena * (1 - pop / 100),
    }];
  });
  const [napomena, setNapomena] = useState(editAppointment?.napomena ?? '');
  const [showPatientList, setShowPatientList] = useState(false);
  // Pretraga usluga
  const [serviceSearch, setServiceSearch] = useState('');
  const [showServiceList, setShowServiceList] = useState(false);
  const serviceSearchRef = useRef<HTMLInputElement>(null);
  // Materijali
  const [selectedMaterials, setSelectedMaterials] = useState<{ material_id: string; naziv: string; kolicina: number; jedinica: string }[]>([]);

  function addMaterial(materialId: string) {
    const mat = materials.find((m) => m.id === materialId);
    if (!mat || selectedMaterials.find((m) => m.material_id === materialId)) return;
    setSelectedMaterials((prev) => [...prev, { material_id: mat.id, naziv: mat.naziv, kolicina: 1, jedinica: mat.jedinica_mjere }]);
  }

  function removeMaterial(materialId: string) {
    setSelectedMaterials((prev) => prev.filter((m) => m.material_id !== materialId));
  }

  function updateMaterialQty(materialId: string, qty: number) {
    setSelectedMaterials((prev) => prev.map((m) => m.material_id === materialId ? { ...m, kolicina: Math.max(0.1, qty) } : m));
  }

  const filteredPatients = useMemo(() => {
    if (!patientSearch) return patients.slice(0, 5);
    const q = patientSearch.toLowerCase();
    return patients.filter(
      (p) =>
        p.ime.toLowerCase().includes(q) ||
        p.prezime.toLowerCase().includes(q) ||
        p.telefon.includes(q)
    );
  }, [patientSearch, patients]);

  const selectedPatient = patients.find((p) => p.id === selectedPatientId);
  const polTermina = polIzbor || selectedPatient?.pol || '';
  const faliPol = !!selectedPatient && !polTermina;

  const filteredServiceResults = useMemo(() => {
    // Pretraga bez obzira na kvacice i redoslijed rijeci; lista prikazuje SVE usluge (skroluje se).
    const norm = (t: string) =>
      t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
    const rijeci = norm(serviceSearch).split(/\s+/).filter(Boolean);
    const already = new Set(selectedServices.map((s) => s.service_id));
    return services
      .filter((s) => {
        if (already.has(s.id)) return false;
        const naziv = norm(s.naziv);
        return rijeci.every((r) => naziv.includes(r));
      })
      .sort((a, b) => a.naziv.localeCompare(b.naziv, undefined, { sensitivity: 'base', numeric: true }));
  }, [serviceSearch, services, selectedServices]);

  const ukupnaCijena = selectedServices.reduce((sum, s) => sum + s.ukupno, 0);

  function addService(serviceId: string) {
    const svc = services.find((s) => s.id === serviceId);
    if (!svc) return;
    const already = selectedServices.find((s) => s.service_id === serviceId);
    if (already) return;

    const newSvc: AppointmentService = {
      id: `as-${Date.now()}`,
      appointment_id: '',
      service_id: serviceId,
      naziv: svc.naziv,
      cijena: svc.cijena,
      kolicina: 1,
      popust: selectedPatient?.popust || 0,
      ukupno: svc.cijena * (1 - (selectedPatient?.popust || 0) / 100),
    };
    setSelectedServices((prev) => [...prev, newSvc]);
    if (selectedServices.length === 0) {
      setTrajanje(svc.trajanje);
    }
    const zaUslugu = norme.filter((n) => n.service_id === serviceId);
    if (zaUslugu.length) {
      setSelectedMaterials((prev) => {
        const next = prev.map((m) => ({ ...m }));
        for (const n of zaUslugu) {
          const mat = materials.find((m) => m.id === n.material_id);
          if (!mat) continue;
          const postoji = next.find((m) => m.material_id === n.material_id);
          if (postoji) postoji.kolicina += n.kolicina;
          else next.push({ material_id: mat.id, naziv: mat.naziv, kolicina: n.kolicina, jedinica: mat.jedinica_mjere });
        }
        return next;
      });
    }
  }

  function removeService(serviceId: string) {
    setSelectedServices((prev) => prev.filter((s) => s.service_id !== serviceId));
  }

  function updateServiceDiscount(serviceId: string, discount: number) {
    setSelectedServices((prev) => prev.map((s) => {
      if (s.service_id !== serviceId) return s;
      const pop = Math.max(0, Math.min(100, discount));
      return { ...s, popust: pop, ukupno: s.cijena * s.kolicina * (1 - pop / 100) };
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPatientId || !doctorId || !roomId) return;
    if (faliPol) return;

    const pocetak = new Date(`${datum}T${vrijeme}:00`);
    const kraj = addMinutes(pocetak, trajanje);

    // Provjera: da li je ordinacija/oprema vec zauzeta u ovom intervalu?
    // Ne moze se istovremeno rezervisati ista prostorija za dva termina.
    // Editovani termin i otkazani termini se iskljucuju.
    const conflicts = appointments.filter((a) => {
      if (a.room_id !== roomId) return false;
      if (a.status === 'otkazan') return false;
      if (editAppointment && a.id === editAppointment.id) return false;
      const aStart = new Date(a.pocetak).getTime();
      const aEnd = new Date(a.kraj).getTime();
      // Preklapanje: NE(novi.kraj <= postojeci.start) I NE(novi.start >= postojeci.kraj)
      return !(kraj.getTime() <= aStart || pocetak.getTime() >= aEnd);
    });

    if (conflicts.length > 0) {
      const roomName = rooms.find((r) => r.id === roomId)?.naziv || 'ova prostorija';
      const prvi = conflicts[0];
      const prviPacijent = patients.find((p) => p.id === prvi.patient_id);
      const prviStart = format(new Date(prvi.pocetak), 'HH:mm');
      const prviEnd = format(new Date(prvi.kraj), 'HH:mm');
      const pacijentIme = prviPacijent ? `${prviPacijent.ime} ${prviPacijent.prezime}` : '(nepoznat pacijent)';
      void obavijesti(
        `${roomName} je već zauzeta u ovom intervalu.\n\n` +
          `${prviStart}–${prviEnd}: ${pacijentIme}` +
          (conflicts.length > 1 ? `\n(+ još ${conflicts.length - 1} preklapanje)` : '') +
          `\n\nIzaberi drugu prostoriju ili drugo vrijeme.`,
      );
      return;
    }

    // Interni dogadjaj (servis aparata, sastanak) koji blokira ordinaciju
    const blokada = await blokadaOrdinacije(roomId, pocetak, kraj);
    if (blokada) {
      const roomName = rooms.find((r) => r.id === roomId)?.naziv || 'Ordinacija';
      void obavijesti(`${roomName} je u tom periodu blokirana: ${blokada.naslov} (${format(new Date(blokada.pocetak), 'HH:mm')}–${format(new Date(blokada.kraj), 'HH:mm')}).`);
      return;
    }

    // Radno vrijeme i odsustva: samo upozorenje, recepcija moze svjesno zakazati i van rasporeda.
    const nedostupan = raspored ? provjeriDostupnost(doctorId, pocetak, kraj, raspored) : null;
    if (nedostupan && !(await potvrdi('Ipak zakazati termin?', { opis: nedostupan, potvrdi: 'Zakaži termin' }))) return;

    if (selectedPatient && polIzbor && polIzbor !== selectedPatient.pol) await updatePatient(selectedPatientId, { pol: polIzbor });

    if (isEdit && editAppointment) {
      updateAppointment(editAppointment.id, {
        patient_id: selectedPatientId,
        doctor_id: doctorId,
        room_id: roomId,
        pocetak: pocetak.toISOString(),
        kraj: kraj.toISOString(),
        napomena: napomena || undefined,
        services: selectedServices,
      });
      // Sacuvaj materijale
      if (selectedMaterials.length > 0) {
        for (const mat of selectedMaterials) {
          await supabase.from('material_usage').insert({
            appointment_id: editAppointment.id,
            material_id: mat.material_id,
            kolicina: mat.kolicina,
            ljekar_id: doctorId,
            patient_id: selectedPatientId,
            datum: datum,
          });
        }
      }
    } else {
      const newAppointment = {
        patient_id: selectedPatientId,
        doctor_id: doctorId,
        room_id: roomId,
        pocetak: pocetak.toISOString(),
        kraj: kraj.toISOString(),
        status: 'zakazan' as const,
        napomena: napomena || undefined,
        services: selectedServices,
      };
      const created = await createAppointment(newAppointment);
      if (created) onCreated?.(created);

      // Sacuvaj materijale
      if (created && selectedMaterials.length > 0) {
        for (const mat of selectedMaterials) {
          await supabase.from('material_usage').insert({
            appointment_id: created.id,
            material_id: mat.material_id,
            kolicina: mat.kolicina,
            ljekar_id: doctorId,
            patient_id: selectedPatientId,
            datum: datum,
          });
        }
      }

    }
    onClose();
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={isEdit ? 'Izmijeni termin' : 'Novi termin'} size="lg">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Pacijent */}
        <div className="relative">
          <label className="block text-sm font-medium text-gray-700 mb-1">Pacijent *</label>
          {selectedPatient ? (
            <div className="flex items-center justify-between bg-primary-50 border border-primary-200 rounded-lg px-3 py-2">
              <span className="text-sm font-medium text-primary-800">
                {selectedPatient.ime} {selectedPatient.prezime} — {selectedPatient.telefon}
              </span>
              <button
                type="button"
                onClick={() => {
                  setSelectedPatientId('');
                  setPatientSearch('');
                  setPolIzbor('');
                }}
                className="text-primary-700 hover:text-primary-800 text-sm"
              >
                Promijeni
              </button>
            </div>
          ) : (
            <>
              <input
                type="text"
                placeholder="Pretražite po imenu ili telefonu..."
                value={patientSearch}
                onChange={(e) => {
                  setPatientSearch(e.target.value);
                  setShowPatientList(true);
                }}
                onFocus={() => setShowPatientList(true)}
                className="w-full min-h-10 px-3 py-2 border border-control rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-focus"
              />
              {showPatientList && (
                <div className="absolute z-10 w-full mt-1 bg-surface border border-border rounded-xl shadow-lg max-h-48 overflow-y-auto">
                  {filteredPatients.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setSelectedPatientId(p.id);
                        if (p.pol) setPolIzbor('');
                        setShowPatientList(false);
                        setPatientSearch('');
                      }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-gray-50 flex justify-between"
                    >
                      <span className="font-medium">{p.ime} {p.prezime}</span>
                      <span className="text-gray-600">{p.telefon}</span>
                    </button>
                  ))}
                  {filteredPatients.length === 0 && (
                    <p className="px-3 py-2 text-sm text-gray-600">Nema rezultata</p>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Pol se vidi odmah po otvaranju forme, i prije izbora pacijenta. */}
        <div>
          <Select
            label="Pol pacijenta *"
            value={polTermina}
            onChange={(e) => setPolIzbor(e.target.value as '' | 'zenski' | 'muski' | 'ostalo')}
            required
            aria-describedby="pol-pacijenta-pomoc"
          >
            <option value="">Izaberite…</option>
            <option value="zenski">Ženski</option>
            <option value="muski">Muški</option>
            <option value="ostalo">Ostalo</option>
          </Select>
          <p id="pol-pacijenta-pomoc" className="mt-1 text-[13px] text-gray-600">
            Po polu karton bira sliku za zone tretmana. Izbor se upisuje i u podatke pacijenta.
          </p>
        </div>

        {/* Doktor i Ordinacija */}
        <div className="grid grid-cols-2 gap-4">
          <div>
            <Select label="Doktor *"
              value={doctorId}
              onChange={(e) => setDoctorId(e.target.value)}
            >
              {doctors.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.titula} {d.ime} {d.prezime}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <Select label="Ordinacija / Oprema *"
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.naziv}
                </option>
              ))}
            </Select>
          </div>
        </div>

        {/* Datum, Vrijeme, Trajanje */}
        <div className="grid grid-cols-3 gap-4">
          <Input
            label="Datum *"
            type="date"
            value={datum}
            onChange={(e) => setDatum(e.target.value)}
            required
          />
          <Input
            label="Vrijeme *"
            type="time"
            value={vrijeme}
            onChange={(e) => setVrijeme(e.target.value)}
            required
          />
          <div>
            <Select label="Trajanje *"
              value={trajanje}
              onChange={(e) => setTrajanje(Number(e.target.value))}
            >
              {durations.map((d) => (
                <option key={d} value={d}>{d} min</option>
              ))}
            </Select>
          </div>
        </div>

        {/* Usluge */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Usluge</label>
          <div className="relative">
            <input
              ref={serviceSearchRef}
              type="text"
              value={serviceSearch}
              onChange={(e) => { setServiceSearch(e.target.value); setShowServiceList(true); }}
              onFocus={() => setShowServiceList(true)}
              onBlur={() => setTimeout(() => setShowServiceList(false), 150)}
              placeholder="Pretraži uslugu..."
              className="w-full min-h-10 px-3 py-2 border border-control rounded-xl text-sm bg-white focus:outline-none focus:ring-2 focus:ring-focus"
            />
            {showServiceList && (
              <div className="absolute z-50 left-0 right-0 bottom-full mb-1 bg-white border border-border rounded-xl shadow-lg max-h-52 overflow-y-auto">
                {filteredServiceResults.length > 0 ? (
                  filteredServiceResults.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onMouseDown={() => {
                        addService(s.id);
                        setServiceSearch('');
                        setShowServiceList(false);
                      }}
                      className="w-full text-left px-3 py-2 text-sm hover:bg-primary-50 flex items-center justify-between gap-2"
                    >
                      <span className="font-medium text-gray-800">{s.naziv}</span>
                      <span className="text-xs text-gray-600 shrink-0">{iznosSaKodom(s.cijena)} · {s.trajanje} min</span>
                    </button>
                  ))
                ) : (
                  <p className="px-3 py-2 text-sm text-gray-600">Nema rezultata</p>
                )}
              </div>
            )}
          </div>

          {selectedServices.length > 0 && (
            <div className="mt-2 space-y-1">
              {selectedServices.map((svc) => (
                <div key={svc.id} className="flex items-center justify-between bg-background rounded-lg px-3 py-2 gap-2">
                  <span className="text-sm flex-1 min-w-0 truncate">{svc.naziv}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        value={svc.popust}
                        onChange={(e) => updateServiceDiscount(svc.service_id, Number(e.target.value))}
                        className="w-14 min-h-8 px-1.5 border border-control rounded-lg text-[13px] text-center tabular-nums bg-white focus:outline-none focus:ring-2 focus:ring-focus"
                        aria-label={`Popust u procentima za ${svc.naziv}`}
                        title="Popust %"
                      />
                      <span className="text-[13px] text-gray-600" aria-hidden="true">%</span>
                    </div>
                    <span className="text-sm font-medium w-20 text-right">{iznosSaKodom(svc.ukupno, 2)}</span>
                    <button
                      type="button"
                      onClick={() => removeService(svc.service_id)}
                      title="Ukloni uslugu"
                      aria-label={`Ukloni uslugu ${svc.naziv}`}
                      className="inline-flex items-center gap-1 min-h-8 px-2.5 rounded-lg border border-border bg-white text-danger-ink text-[13px] font-medium hover:bg-danger-surface transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    >
                      <X size={13} aria-hidden="true" /> Ukloni
                    </button>
                  </div>
                </div>
              ))}
              <div className="flex justify-end pt-2 border-t border-border">
                <span className="text-sm font-semibold">Ukupno: {iznosSaKodom(ukupnaCijena, 2)}</span>
              </div>
            </div>
          )}
        </div>

        {/* Materijali */}
        <div>
          <Select label="Utrošeni materijali"
            onChange={(e) => {
              if (e.target.value) addMaterial(e.target.value);
              e.target.value = '';
            }}
            defaultValue=""
          >
            <option value="">+ Dodaj materijal...</option>
            {materials.map((m) => (
              <option key={m.id} value={m.id}>{m.naziv} ({m.jedinica_mjere})</option>
            ))}
          </Select>

          {selectedMaterials.length > 0 && (
            <div className="mt-2 space-y-1">
              {selectedMaterials.map((mat) => (
                <div key={mat.material_id} className="flex items-center justify-between bg-background rounded-lg px-3 py-2 gap-2">
                  <span className="text-sm text-gray-900 flex-1 min-w-0 truncate">{mat.naziv}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    <input
                      type="number"
                      min={0.1}
                      step={0.1}
                      value={mat.kolicina}
                      onChange={(e) => updateMaterialQty(mat.material_id, Number(e.target.value))}
                      className="w-16 min-h-8 px-1.5 border border-control rounded-lg text-[13px] text-center tabular-nums bg-white focus:outline-none focus:ring-2 focus:ring-focus"
                      aria-label={`Količina za ${mat.naziv}`}
                    />
                    <span className="text-[13px] text-gray-600">{mat.jedinica}</span>
                    <button
                      type="button"
                      onClick={() => removeMaterial(mat.material_id)}
                      title="Ukloni materijal"
                      aria-label={`Ukloni materijal ${mat.naziv}`}
                      className="inline-flex items-center gap-1 min-h-8 px-2.5 rounded-lg border border-border bg-white text-danger-ink text-[13px] font-medium hover:bg-danger-surface transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    >
                      <X size={13} aria-hidden="true" /> Ukloni
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Napomena */}
        <div>
          <Textarea label="Napomena"
            value={napomena}
            onChange={(e) => setNapomena(e.target.value)}
            rows={2} className="resize-none"
            placeholder="Interna bilješka..."
          />
        </div>

        {/* Dugmad */}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" type="button" onClick={onClose}>
            Otkaži
          </Button>
          <Button type="submit" disabled={!selectedPatientId}>
            {isEdit ? 'Sačuvaj izmjene' : 'Zakaži termin'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
