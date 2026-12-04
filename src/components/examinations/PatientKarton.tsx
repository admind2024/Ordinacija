import { useMemo, useState, useEffect } from 'react';
import { format, parseISO } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import {
  ArrowLeft, Phone, Mail, MapPin, Calendar, Clock, FileText,
  AlertCircle, Printer, Plus, Trash2, Pill, ClipboardList, History,
  Package, Stethoscope, Check,
  ListChecks,
} from 'lucide-react';
import PlanTretmana from '../patients/PlanTretmana';
import { useDialog } from '../ui/useDialog';
import type { Patient, Appointment, Doctor, Examination, Material } from '../../types';
import { APPOINTMENT_STATUS_LABELS, APPOINTMENT_STATUS_COLORS } from '../../types';
import { supabase } from '../../lib/supabase';
import ExaminationForm from './ExaminationForm';
import { useCalendar } from '../../contexts/CalendarContext';
import Button from '../ui/Button';
import HealthAlert from '../patients/HealthAlert';
import { loadZdravlje, type ZdravstveniPodaci } from '../../lib/karton';
import { predloziGrupe, opisZona } from '../../lib/zoneTretmana';

interface UsedMaterial {
  id: string;
  material_id: string;
  naziv: string;
  kolicina: number;
  jedinica: string;
}

interface PatientKartonProps {
  patient: Patient;
  loggedDoctor: Doctor;
  allDoctors: Doctor[];
  materials: Material[];
  appointments: Appointment[];              // svi termini ovog pacijenta (kod ovog doktora ili ukupno)
  exams: Examination[];                     // sve examinations ovog pacijenta
  selectedAppointment: Appointment | null;  // trenutni (obicno danasnji) termin za pregled
  currentExam: Examination | null;          // exam vezan za selectedAppointment ako postoji
  usedMaterials: UsedMaterial[];
  saving: boolean;
  onBack: () => void;
  onSelectAppointment: (apt: Appointment) => void;
  onSaveExam: (data: Partial<Examination>, finish: boolean, print?: boolean) => Promise<void>;
  onPrintExam: (exam: Examination) => void;
  onEmailExam?: (exam: Examination) => Promise<void>;
  onAddMaterial: (materialId: string, kolicina: number) => void;
  onRemoveMaterial: (usageId: string) => void;
}

// Ranija evidencija procedura (uvezena prije prelaska na MOA) — samo medicinski dio, bez cijena
interface RanijaProcedura {
  id: string;
  datum: string | null;
  procedura: string | null;
  doctor_name: string | null;
  napomena: string | null;
}

type NavKey = 'pregled' | 'istorija' | 'plan' | 'dijagnoze' | 'terapija' | 'materijali' | 'napomene';

const NAV_ITEMS: { id: NavKey; label: string; icon: typeof History; dot: string }[] = [
  { id: 'pregled',    label: 'Trenutni pregled', icon: Stethoscope,   dot: 'bg-primary-500' },
  { id: 'istorija',   label: 'Istorija posjeta', icon: History,       dot: 'bg-blue-400' },
  { id: 'plan',       label: 'Plan tretmana',    icon: ListChecks,    dot: 'bg-emerald-400' },
  { id: 'dijagnoze',  label: 'Dijagnoze',        icon: ClipboardList, dot: 'bg-indigo-400' },
  { id: 'terapija',   label: 'Terapija',         icon: Pill,          dot: 'bg-amber-400' },
  { id: 'materijali', label: 'Materijali',       icon: Package,       dot: 'bg-purple-400' },
  { id: 'napomene',   label: 'Napomene',         icon: FileText,      dot: 'bg-gray-400' },
];

export default function PatientKarton(props: PatientKartonProps) {
  const {
    patient, loggedDoctor, allDoctors, materials, appointments, exams,
    selectedAppointment, currentExam, usedMaterials, saving,
    onBack, onSelectAppointment, onSaveExam, onPrintExam, onEmailExam, onAddMaterial, onRemoveMaterial,
  } = props;

  const { jedinicaNaziv } = useCalendar();

  // Default nav: ako postoji selektovan termin (obicno danas), otvori pregled; inace istorija
  const [nav, setNav] = useState<NavKey>(selectedAppointment ? 'pregled' : 'istorija');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [selectedMaterialId, setSelectedMaterialId] = useState('');
  const [materialQty, setMaterialQty] = useState('1');
  const godine = patient.datum_rodjenja
    ? Math.floor((Date.now() - new Date(patient.datum_rodjenja).getTime()) / (365.25 * 24 * 3600 * 1000))
    : null;

  const initials = `${patient.ime?.[0] || ''}${patient.prezime?.[0] || ''}`.toUpperCase();
  const polLabel = patient.pol === 'muski' ? 'M' : patient.pol === 'zenski' ? 'Ž' : '—';

  // Appointments sortirani desc
  const sortedAppointments = useMemo(() =>
    [...appointments].sort((a, b) => parseISO(b.pocetak).getTime() - parseISO(a.pocetak).getTime()),
    [appointments],
  );

  // Stats (ljekar vidi istoriju, ne finansije — dug se ovdje namjerno ne prikazuje)
  const brojPosjeta = appointments.filter((a) => a.status === 'zavrsen').length;
  const brojZakazanih = appointments.filter((a) => a.status === 'zakazan' || a.status === 'potvrdjen').length;
  const posljednjaPosjeta = sortedAppointments.find((a) => a.status === 'zavrsen');

  const aptServices = useMemo(() => selectedAppointment?.services || [], [selectedAppointment]);

  function handleAddMaterialClick() {
    if (!selectedMaterialId) return;
    const qty = parseFloat(materialQty);
    if (!qty || qty <= 0) return;
    onAddMaterial(selectedMaterialId, qty);
    setSelectedMaterialId('');
    setMaterialQty('1');
  }

  const activeNavLabel = NAV_ITEMS.find((n) => n.id === nav)?.label || '';
  // Bez Escape: zatvaranje kartona tokom pregleda ide samo preko dugmeta Nazad.
  const okvir = useDialog<HTMLDivElement>(true);

  // Ranije procedure pacijenta iz stare evidencije — dio istorije koji ljekar treba da vidi
  const [ranije, setRanije] = useState<RanijaProcedura[]>([]);
  useEffect(() => {
    let alive = true;
    supabase
      .from('procedure_log')
      .select('id, datum, procedura, doctor_name, napomena')
      .eq('patient_id', patient.id)
      .order('datum', { ascending: false })
      .then(({ data }) => { if (alive) setRanije((data || []) as RanijaProcedura[]); });
    return () => { alive = false; };
  }, [patient.id]);

  // Alergije i faktori rizika — ljekar ih mora vidjeti prije procedure
  const [zdravlje, setZdravlje] = useState<ZdravstveniPodaci | null>(null);
  useEffect(() => {
    let alive = true;
    loadZdravlje(patient.id).then((d) => { if (alive) setZdravlje(d); }).catch(() => {});
    return () => { alive = false; };
  }, [patient.id]);

  return (
    // Fixed full-screen overlay preko cijele aplikacije (uklj. lijevi meni)
    <div ref={okvir} role="dialog" aria-modal="true" tabIndex={-1} aria-label="Karton pacijenta" className="fixed inset-0 z-50 bg-white grid grid-cols-[240px_1fr] focus:outline-none">
      {/* ================= SIDEBAR (tamni, kao glavni meni) ================= */}
      <aside className="bg-sidebar text-white flex flex-col overflow-y-auto">
        {/* Back + patient header */}
        <div className="px-4 pt-4 pb-5 border-b border-white/10">
          <button
            onClick={onBack}
            className="flex items-center gap-2 text-sm text-white/70 hover:text-white mb-5 font-medium"
          >
            <ArrowLeft size={15} /> Nazad
          </button>

          <div className="w-14 h-14 rounded-full bg-white/15 backdrop-blur text-white flex items-center justify-center font-bold text-lg mb-3">
            {initials || '?'}
          </div>
          <h2 className="text-base font-semibold text-white leading-tight break-words">
            {patient.ime} {patient.prezime}
          </h2>
          <p className="text-xs text-white/60 mt-1">
            {patient.datum_rodjenja
              ? new Date(patient.datum_rodjenja).toLocaleDateString('sr-Latn-ME')
              : '—'}
            {godine !== null && <> · {godine} god.</>}
            {polLabel !== '—' && <> · {polLabel}</>}
          </p>

          {loggedDoctor && (
            <p className="text-xs text-white/40 mt-2">
              Dr. {loggedDoctor.ime} {loggedDoctor.prezime}
            </p>
          )}
        </div>

        {/* Napomena warning */}
        {patient.napomena && (
          <div className="mx-3 mt-3 px-3 py-2.5 bg-amber-500/15 border border-amber-500/20 rounded-lg flex items-start gap-2">
            <AlertCircle size={14} className="text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-wider font-semibold text-amber-300 mb-0.5">Napomena</p>
              <p className="text-xs text-amber-100 leading-snug">{patient.napomena}</p>
            </div>
          </div>
        )}

        {/* Info grid */}
        <div className="px-4 py-3 mt-3 border-b border-white/10">
          {[
            ['Telefon', patient.telefon],
            ['Email', patient.email || '—'],
            ['Grad', patient.grad || '—'],
            ['JMBG', patient.jmbg || '—'],
            ['Osiguranje', patient.osiguranje || '—'],
          ].map(([k, v]) => (
            <div key={k} className="flex justify-between items-center py-1 text-xs">
              <span className="text-white/40">{k}</span>
              <span className="font-semibold text-white text-right max-w-[130px] truncate" title={String(v)}>
                {v}
              </span>
            </div>
          ))}
        </div>

        {/* Tagovi */}
        {patient.tagovi.length > 0 && (
          <div className="px-4 py-3 border-b border-white/10 flex flex-wrap gap-1.5">
            {patient.tagovi.map((t) => (
              <span key={t} className="px-2 py-0.5 text-xs font-medium bg-white/10 text-white/80 rounded-full">
                {t}
              </span>
            ))}
          </div>
        )}

        {/* Kontakt quick links */}
        <div className="px-4 py-3 border-b border-white/10 space-y-2">
          {patient.telefon && (
            <a href={`tel:${patient.telefon}`} className="flex items-center gap-2 text-xs text-primary-300 hover:text-white">
              <Phone size={12} /> Pozovi
            </a>
          )}
          {patient.email && (
            <a href={`mailto:${patient.email}`} className="flex items-center gap-2 text-xs text-primary-300 hover:text-white">
              <Mail size={12} /> Email
            </a>
          )}
          {(patient.adresa || patient.grad) && (
            <div className="flex items-center gap-2 text-xs text-white/50">
              <MapPin size={12} />
              <span className="truncate">{patient.adresa ? `${patient.adresa}, ` : ''}{patient.grad || ''}</span>
            </div>
          )}
        </div>

        {/* Nav — isti stil kao glavni sidebar */}
        <nav className="flex-1 px-2 py-3">
          <div className="text-xs uppercase tracking-wider text-white/30 font-semibold mb-2 px-3">
            Sadržaj kartona
          </div>
          {NAV_ITEMS.map((item) => {
            const active = nav === item.id;
            const disabled = item.id === 'pregled' && !selectedAppointment;
            return (
              <button
                key={item.id}
                onClick={() => !disabled && setNav(item.id)}
                disabled={disabled}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors mb-0.5 ${
                  active
                    ? 'bg-primary-700 text-white font-semibold'
                    : disabled
                      ? 'text-white/20 cursor-not-allowed'
                      : 'text-gray-300 hover:bg-sidebar-hover hover:text-white'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full ${item.dot}`} />
                {item.label}
              </button>
            );
          })}
        </nav>
      </aside>

      {/* ================= MAIN ================= */}
      <main className="flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between shrink-0 bg-white">
          <div>
            <h3 className="text-base font-semibold text-gray-900">{activeNavLabel}</h3>
            <p className="text-xs text-gray-500 mt-0.5">
              {nav === 'pregled' && (selectedAppointment
                ? `Termin ${format(parseISO(selectedAppointment.pocetak), 'dd.MM.yyyy. HH:mm')}`
                : 'Nema odabranog termina')}
              {nav === 'istorija' && `${appointments.length} termina${ranije.length ? ` · ${ranije.length} iz ranije evidencije` : ''}`}
              {nav === 'dijagnoze' && `${exams.filter((e) => e.nalaz).length} dijagnoza`}
              {nav === 'terapija' && `${exams.filter((e) => e.terapija).length} terapija`}
              {nav === 'materijali' && `${usedMaterials.length} utrosenih`}
              {nav === 'plan' && 'Šta pacijent treba da uradi sljedeće'}
              {nav === 'napomene' && (patient.napomena ? '1 napomena' : 'Nema napomena')}
            </p>
          </div>
          <div className="flex gap-2">
            {currentExam && currentExam.status === 'zavrsen' && (
              <Button variant="secondary" size="sm" onClick={() => onPrintExam(currentExam)}>
                <Printer size={13} /> Štampaj izvještaj
              </Button>
            )}
            {nav === 'pregled' && currentExam && onEmailExam && (
              <SlanjeNalaza email={patient.email} onPosalji={() => onEmailExam(currentExam)} />
            )}
          </div>
        </div>

        {/* KPI strip */}
        <div className="px-6 py-3 border-b border-border grid grid-cols-4 gap-3 shrink-0 bg-gray-50/50">
          <KpiCell icon={<Calendar size={14} className="text-blue-600" />} label="Posjeta" value={brojPosjeta} />
          <KpiCell icon={<Clock size={14} className="text-amber-600" />} label="Zakazano" value={brojZakazanih} />
          <KpiCell icon={<ClipboardList size={14} className="text-primary-700" />} label="Dijagnoza" value={exams.filter((e) => e.nalaz).length} />
          <KpiCell icon={<History size={14} className="text-indigo-600" />} label="Posljednja posjeta" value={posljednjaPosjeta ? format(parseISO(posljednjaPosjeta.pocetak), 'dd.MM.yyyy.') : '—'} />
        </div>

        {zdravlje && (zdravlje.alergije.length > 0 || zdravlje.rizici.some((r) => r.aktivan)) && (
          <div className="px-6 pt-3 shrink-0"><HealthAlert data={zdravlje} /></div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {nav === 'pregled' && (
            <PregledView
              selectedAppointment={selectedAppointment}
              currentExam={currentExam}
              aptServices={aptServices}
              pol={patient.pol}
              saving={saving}
              onSaveExam={onSaveExam}
              doctorId={loggedDoctor.id}
              previousExam={
                [...exams]
                  .filter((e) => e.status === 'zavrsen' && e.id !== currentExam?.id)
                  .sort((a, b) => (a.datum < b.datum ? 1 : -1))[0] || null
              }
            />
          )}

          {nav === 'istorija' && (
            <IstorijaView
              appointments={sortedAppointments}
              exams={exams}
              ranije={ranije}
              jedinicaNaziv={jedinicaNaziv}
              loggedDoctorId={loggedDoctor.id}
              doctors={allDoctors}
              expanded={expanded}
              setExpanded={setExpanded}
              onSelectAppointment={(apt) => { onSelectAppointment(apt); setNav('pregled'); }}
            />
          )}

          {nav === 'dijagnoze' && <DijagnozeView exams={exams} doctors={allDoctors} />}
          {nav === 'terapija' && <TerapijaView exams={exams} doctors={allDoctors} />}

          {nav === 'materijali' && (
            <MaterijaliView
              currentExam={currentExam}
              materials={materials}
              usedMaterials={usedMaterials}
              selectedMaterialId={selectedMaterialId}
              setSelectedMaterialId={setSelectedMaterialId}
              materialQty={materialQty}
              setMaterialQty={setMaterialQty}
              onAdd={handleAddMaterialClick}
              onRemove={onRemoveMaterial}
            />
          )}

          {nav === 'plan' && <PlanTretmana patientId={patient.id} defaultDoctorId={loggedDoctor?.id} />}
          {nav === 'napomene' && <NapomeneView napomena={patient.napomena ?? null} />}
        </div>
      </main>
    </div>
  );
}

// ====================================================================
// KPI cell
// ====================================================================
function KpiCell({ icon, label, value, color }: { icon: React.ReactNode; label: string; value: string | number; color?: string }) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="w-8 h-8 rounded-lg bg-white border border-gray-200 flex items-center justify-center shrink-0">
        {icon}
      </div>
      <div className="min-w-0">
        <p className="text-xs text-gray-500 uppercase tracking-wider">{label}</p>
        <p className={`text-sm font-bold ${color || 'text-gray-900'} truncate`}>{value}</p>
      </div>
    </div>
  );
}

// ====================================================================
// Na dnevnom redu — sta je zakazano za termin. Ljekar stiklira uradjeno; bez cijena.
// Stikliranje se pamti na ovom uredjaju (localStorage), ne mijenja termin ni naplatu.
// ====================================================================
function AgendaPanel({ apt, services }: { apt: Appointment; services: any[] }) {
  const zavrsen = apt.status === 'zavrsen';
  const kljuc = `moa_agenda_${apt.id}`;
  const [uradjeno, setUradjeno] = useState<Record<string, boolean>>(() => {
    try { return JSON.parse(localStorage.getItem(kljuc) || '{}'); } catch { return {}; }
  });

  function toggle(id: string) {
    if (zavrsen) return;
    setUradjeno((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem(kljuc, JSON.stringify(next)); } catch { /* bez pamcenja */ }
      return next;
    });
  }

  const idOf = (s: any, i: number) => String(s.id || i);
  const jeUradjeno = (id: string) => zavrsen || !!uradjeno[id];
  const n = services.length;
  const broj = services.filter((s, i) => jeUradjeno(idOf(s, i))).length;
  // Sljedeci korak = prva usluga koja jos nije uradjena
  const sljedeciIdx = services.findIndex((s, i) => !jeUradjeno(idOf(s, i)));
  const trajanjeMin = apt.kraj
    ? Math.round((parseISO(apt.kraj).getTime() - parseISO(apt.pocetak).getTime()) / 60000)
    : 0;

  return (
    <div className="bg-white border border-border rounded-2xl overflow-hidden">
      {/* Zaglavlje */}
      <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3">
        <div className="min-w-0">
          <h3 className="text-base font-semibold text-gray-900 leading-tight">Na dnevnom redu</h3>
          <p className="text-xs text-gray-500 mt-0.5 truncate">
            {format(parseISO(apt.pocetak), 'EEEE, dd.MM.yyyy.', { locale: sr })}
            {' · '}
            {format(parseISO(apt.pocetak), 'HH:mm')}
            {apt.kraj && `–${format(parseISO(apt.kraj), 'HH:mm')}`}
            {trajanjeMin > 0 && ` · ${trajanjeMin} min`}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {n > 0 && (
            <span className="text-xs px-2.5 py-1 rounded-lg font-semibold bg-accent-100 text-accent-800">
              {broj} od {n}
            </span>
          )}
          <span
            className="text-xs px-2.5 py-1 rounded-full font-bold uppercase tracking-wider"
            style={{
              backgroundColor: (APPOINTMENT_STATUS_COLORS[apt.status] || '#888') + '20',
              color: APPOINTMENT_STATUS_COLORS[apt.status] || '#888',
            }}
          >
            {APPOINTMENT_STATUS_LABELS[apt.status]}
          </span>
        </div>
      </div>

      {/* Koraci — klik oznacava uradjeno */}
      {n > 0 ? (
        <ol className="px-2 pb-2">
          {services.map((s, i) => {
            const id = idOf(s, i);
            const done = jeUradjeno(id);
            const sljedeci = !done && i === sljedeciIdx;
            return (
              <li key={id} className="relative">
                {i < n - 1 && (
                  <span aria-hidden="true" className="absolute left-[25px] top-[42px] bottom-[-8px] w-0.5 rounded-full bg-gray-200" />
                )}
                <button
                  type="button"
                  onClick={() => toggle(id)}
                  disabled={zavrsen}
                  aria-pressed={done}
                  className={`relative w-full flex items-start gap-3.5 px-3 py-2.5 rounded-xl text-left transition-colors ${
                    zavrsen ? 'cursor-default' : 'hover:bg-gray-50'
                  }`}
                >
                  <span
                    className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-xs font-bold transition-colors ${
                      done
                        ? 'bg-primary-700 text-white'
                        : sljedeci
                          ? 'bg-accent-100 text-accent-800 ring-2 ring-accent-300'
                          : 'bg-gray-100 text-gray-600'
                    }`}
                  >
                    {done ? <Check size={15} strokeWidth={3} /> : i + 1}
                  </span>
                  <span className="min-w-0 flex-1 pt-0.5">
                    <span
                      className={`block text-[15px] leading-snug ${
                        done ? 'text-gray-500 line-through' : sljedeci ? 'font-semibold text-gray-900' : 'text-gray-800'
                      }`}
                    >
                      {s.naziv}{s.kolicina > 1 ? ` × ${s.kolicina}` : ''}
                    </span>
                    <span
                      className={`block text-xs mt-0.5 font-medium ${
                        done ? 'text-primary-700' : sljedeci ? 'text-accent-700' : 'text-gray-500'
                      }`}
                    >
                      {done ? 'Urađeno' : sljedeci ? 'Sljedeće' : 'Na čekanju'}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="px-5 pb-4 text-xs text-gray-500">Za ovaj termin nije upisana usluga.</p>
      )}

      {apt.napomena && (
        <div className="px-5 py-3 border-t border-amber-100 bg-amber-50 flex items-start gap-2.5">
          <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
          <p className="text-sm text-amber-900">
            <strong>Napomena uz termin:</strong> {apt.napomena}
          </p>
        </div>
      )}
    </div>
  );
}

// ====================================================================
// Pregled view (form za aktivni termin)
// ====================================================================
function PregledView({
  selectedAppointment, currentExam, aptServices, pol, saving, onSaveExam, doctorId, previousExam,
}: {
  pol?: string | null;
  doctorId: string;
  previousExam: Examination | null;
  selectedAppointment: Appointment | null;
  currentExam: Examination | null;
  aptServices: any[];
  saving: boolean;
  onSaveExam: (data: Partial<Examination>, finish: boolean, print?: boolean) => Promise<void>;
}) {
  // Grupe zona prema zakazanim uslugama; uredjaj se prepoznaje po kategoriji usluge.
  const { services, serviceCategories } = useCalendar();
  const predlozeneGrupeZona = useMemo(() => {
    const kategorije = new Map(serviceCategories.map((k) => [k.id, k.naziv]));
    const kategorijaUsluge = new Map(services.map((s) => [s.id, kategorije.get(s.kategorija_id)]));
    return predloziGrupe(aptServices.map((s) => ({ naziv: s.naziv, kategorija: kategorijaUsluge.get(s.service_id) })));
  }, [aptServices, services, serviceCategories]);

  if (!selectedAppointment) {
    return <EmptyState icon={<Stethoscope size={40} />} label="Nema aktivnog termina. Izaberi termin iz Istorije posjeta." />;
  }

  return (
    <div className="px-6 py-5 space-y-5">
      <AgendaPanel apt={selectedAppointment} services={aptServices} />

      {/* Form */}
      <div className="bg-white border border-border rounded-xl p-4">
        <div className="flex items-center gap-2 mb-4">
          <FileText size={16} className="text-primary-700" />
          <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
            {currentExam ? (currentExam.status === 'zavrsen' ? 'Završen pregled' : 'Nastavi pregled') : 'Novi pregled'}
          </h3>
          {currentExam?.status === 'zavrsen' && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-semibold">Završen</span>
          )}
        </div>
        <ExaminationForm
          key={currentExam?.id || selectedAppointment.id}
          initialData={currentExam || undefined}
          onSave={onSaveExam}
          saving={saving}
          doctorId={doctorId}
          previousExam={previousExam}
          pol={pol}
          predlozeneGrupeZona={predlozeneGrupeZona}
        />
      </div>
    </div>
  );
}

// ====================================================================
// Istorija view (grupisano po godinama)
// ====================================================================
function IstorijaView({
  appointments, exams, ranije, jedinicaNaziv, loggedDoctorId, doctors, expanded, setExpanded, onSelectAppointment,
}: {
  jedinicaNaziv: (id?: string | null) => string;
  appointments: Appointment[];
  exams: Examination[];
  ranije: RanijaProcedura[];
  loggedDoctorId: string;
  doctors: Doctor[];
  expanded: Record<string, boolean>;
  setExpanded: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  onSelectAppointment: (apt: Appointment) => void;
}) {
  // Pregledi koji nisu vezani ni za jedan prikazani termin — i oni su dio istorije
  const aptIds = new Set(appointments.map((a) => a.id));
  const preglediBezTermina = exams.filter((e) => !e.appointment_id || !aptIds.has(e.appointment_id));

  if (appointments.length === 0 && preglediBezTermina.length === 0 && ranije.length === 0) {
    return <EmptyState icon={<Calendar size={40} />} label="Nema istorije za ovog pacijenta" />;
  }

  const byYear = appointments.reduce<Record<string, Appointment[]>>((acc, a) => {
    const y = String(parseISO(a.pocetak).getFullYear());
    if (!acc[y]) acc[y] = [];
    acc[y].push(a);
    return acc;
  }, {});
  const years = Object.keys(byYear).sort((a, b) => Number(b) - Number(a));

  return (
    <div className="px-6 py-5">
      {years.map((y) => (
        <div key={y} className="mb-6">
          <div className="text-xs uppercase tracking-[0.08em] text-gray-500 font-semibold pb-2 mb-3 border-b border-border">
            {y}
          </div>
          <div className="space-y-2.5">
            {byYear[y].map((apt) => {
              const doctor = doctors.find((d) => d.id === apt.doctor_id);
              const exam = exams.find((e) => e.appointment_id === apt.id);
              const isOpen = !!expanded[apt.id];
              const dt = parseISO(apt.pocetak);
              const dan = format(dt, 'dd');
              const mj = format(dt, 'MMM', { locale: sr });
              const doctorLabel = doctor ? `${doctor.titula || ''} ${doctor.ime} ${doctor.prezime}`.trim() : '—';
              const naslov = apt.services && apt.services.length > 0
                ? apt.services.map((s) => s.naziv).join(', ')
                : 'Termin';
              const trajanje = exam?.trajanje_min ? ` · ⏱ ${exam.trajanje_min} min` : '';
              const kratko = `${format(dt, 'HH:mm')} · ${doctorLabel}${trajanje}`;

              return (
                <div key={apt.id} className="grid grid-cols-[48px_1fr] gap-3">
                  <div className="text-center pt-2">
                    <div className="text-xl font-bold text-gray-900 leading-none">{dan}</div>
                    <div className="text-xs text-gray-500 uppercase mt-1">{mj}</div>
                  </div>

                  <div
                    onClick={() => setExpanded((prev) => ({ ...prev, [apt.id]: !prev[apt.id] }))}
                    className={`bg-white border rounded-xl px-4 py-3 cursor-pointer transition-all ${
                      isOpen ? 'border-gray-300 shadow-sm' : 'border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span
                        className="text-xs font-semibold px-2 py-0.5 rounded-full uppercase tracking-wider"
                        style={{
                          backgroundColor: (APPOINTMENT_STATUS_COLORS[apt.status] || '#888') + '20',
                          color: APPOINTMENT_STATUS_COLORS[apt.status] || '#888',
                        }}
                      >
                        {APPOINTMENT_STATUS_LABELS[apt.status]}
                      </span>
                      <span className="flex items-center gap-2 text-xs text-gray-500">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-50 text-accent-800 border border-accent-200 font-medium">
                          <MapPin size={10} /> {jedinicaNaziv(apt.establishment_id)}
                        </span>
                        {doctorLabel}
                      </span>
                    </div>
                    <div className="text-sm font-semibold text-gray-900 mb-1">{naslov}</div>
                    <div className="text-xs text-gray-500">{kratko}</div>

                    {isOpen && (
                      <div className="mt-3 pt-3 border-t border-border">
                        {apt.napomena && (
                          <div className="bg-gray-50 rounded-lg px-3 py-2 mb-3 text-xs text-gray-700">
                            <p><strong className="text-gray-900">Napomena uz termin:</strong> {apt.napomena}</p>
                          </div>
                        )}
                        {exam ? (
                          <div className="mb-3"><ExamReadOnly exam={exam} /></div>
                        ) : (
                          <p className="text-xs text-gray-500 mb-3">Za ovaj termin nije upisan pregled.</p>
                        )}

                        {apt.services && apt.services.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mb-3">
                            {apt.services.map((s, i) => (
                              <span key={i} className="text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-100">
                                {s.naziv}
                              </span>
                            ))}
                          </div>
                        )}

                        {apt.doctor_id === loggedDoctorId && (
                          <button
                            onClick={(e) => { e.stopPropagation(); onSelectAppointment(apt); }}
                            className="text-xs font-semibold text-primary-700 hover:text-primary-800 inline-flex items-center gap-1"
                          >
                            Otvori pregled za ovaj termin →
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ))}

      {preglediBezTermina.length > 0 && (
        <div className="mb-6">
          <div className="text-xs uppercase tracking-[0.08em] text-gray-500 font-semibold pb-2 mb-3 border-b border-border">
            Pregledi bez termina
          </div>
          <div className="space-y-2.5">
            {preglediBezTermina.map((e) => {
              const doctor = doctors.find((d) => d.id === e.doctor_id);
              const doctorLabel = doctor ? `${doctor.titula || ''} ${doctor.ime} ${doctor.prezime}`.trim() : '—';
              return (
                <div key={e.id} className="bg-white border border-gray-200 rounded-xl px-4 py-3">
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-sm font-semibold text-gray-900">
                      {e.datum ? format(parseISO(e.datum), 'dd.MM.yyyy.') : '—'}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-gray-500">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent-50 text-accent-800 border border-accent-200 font-medium">
                        <MapPin size={10} /> {jedinicaNaziv(e.establishment_id)}
                      </span>
                      {doctorLabel}
                    </span>
                  </div>
                  <ExamReadOnly exam={e} />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {ranije.length > 0 && (
        <div className="mb-6">
          <div className="text-xs uppercase tracking-[0.08em] text-gray-500 font-semibold pb-2 mb-3 border-b border-border">
            Ranija evidencija ({ranije.length})
          </div>
          <div className="space-y-2">
            {ranije.map((r) => (
              <div key={r.id} className="bg-white border border-gray-200 rounded-xl px-4 py-2.5">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-semibold text-gray-900">{r.procedura || 'Procedura'}</span>
                  <span className="text-xs text-gray-500 whitespace-nowrap">
                    {r.datum ? format(parseISO(r.datum), 'dd.MM.yyyy.') : '—'}
                  </span>
                </div>
                {(r.doctor_name || r.napomena) && (
                  <p className="text-xs text-gray-500 mt-0.5">
                    {[r.doctor_name, r.napomena].filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ====================================================================
// Cijeli pregled, samo za citanje (istorija — vide ga svi ljekari, mijenja samo autor)
// ====================================================================
function ExamReadOnly({ exam }: { exam: Examination }) {
  const polja: [string, string | undefined][] = [
    ['Razlog dolaska / anamneza', exam.razlog_dolaska],
    ['Klinički nalaz', exam.nalaz],
    ['Rezultati (laboratorijski i RTG)', exam.rezultati],
    ['Terapija', exam.terapija],
    ['Zone tretmana', opisZona(exam.zone_tretmana)],
    ['Preporuke', exam.preporuke],
    ['Kontrolni pregled', exam.kontrolni_pregled],
    ['Napomena', exam.napomena],
  ];
  const popunjena = polja.filter(([, v]) => v && v.trim());
  return (
    <div className="bg-gray-50 rounded-lg px-3 py-2 text-xs text-gray-700 space-y-1.5">
      <p className="text-xs uppercase tracking-wider font-semibold text-gray-500">
        {exam.status === 'zavrsen' ? 'Završen pregled' : 'Pregled u toku (nacrt)'}
        {exam.trajanje_min ? ` · ${exam.trajanje_min} min` : ''}
      </p>
      {popunjena.length === 0 ? (
        <p className="text-gray-500">Pregled nema upisanih podataka.</p>
      ) : (
        popunjena.map(([naziv, v]) => (
          <p key={naziv} className="whitespace-pre-wrap">
            <strong className="text-gray-900">{naziv}:</strong> {v}
          </p>
        ))
      )}
    </div>
  );
}

// ====================================================================
// Dijagnoze view
// ====================================================================
function DijagnozeView({ exams, doctors }: { exams: Examination[]; doctors: Doctor[] }) {
  const withDx = exams.filter((e) => e.nalaz);
  if (withDx.length === 0) {
    return <EmptyState icon={<ClipboardList size={40} />} label="Nema zabilježenih dijagnoza" />;
  }
  return (
    <div className="px-6 py-5 space-y-2.5">
      {withDx.map((e) => {
        const doctor = doctors.find((d) => d.id === e.doctor_id);
        return (
          <div key={e.id} className="bg-white border border-gray-200 rounded-xl px-4 py-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 uppercase tracking-wider">
                Dijagnoza
              </span>
              <span className="text-xs text-gray-500">
                {new Date(e.datum).toLocaleDateString('sr-Latn-ME')}
              </span>
            </div>
            <p className="text-sm text-gray-900 mb-1 whitespace-pre-wrap">{e.nalaz}</p>
            <p className="text-xs text-gray-500">
              {doctor ? `${doctor.titula || ''} ${doctor.ime} ${doctor.prezime}`.trim() : '—'}
            </p>
          </div>
        );
      })}
    </div>
  );
}

// ====================================================================
// Terapija view
// ====================================================================
function TerapijaView({ exams, doctors }: { exams: Examination[]; doctors: Doctor[] }) {
  const withTx = exams.filter((e) => e.terapija);
  if (withTx.length === 0) {
    return <EmptyState icon={<Pill size={40} />} label="Nema zabilježenih terapija" />;
  }
  return (
    <div className="px-6 py-5 space-y-2.5">
      {withTx.map((e) => {
        const doctor = doctors.find((d) => d.id === e.doctor_id);
        return (
          <div key={e.id} className="bg-white border border-gray-200 rounded-xl px-4 py-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 uppercase tracking-wider">
                Terapija
              </span>
              <span className="text-xs text-gray-500">
                {new Date(e.datum).toLocaleDateString('sr-Latn-ME')}
              </span>
            </div>
            <p className="text-sm text-gray-900 mb-1 whitespace-pre-wrap">{e.terapija}</p>
            <p className="text-xs text-gray-500">
              {doctor ? `${doctor.titula || ''} ${doctor.ime} ${doctor.prezime}`.trim() : '—'}
            </p>
          </div>
        );
      })}
    </div>
  );
}

// ====================================================================
// Materijali view
// ====================================================================
function MaterijaliView({
  currentExam, materials, usedMaterials,
  selectedMaterialId, setSelectedMaterialId, materialQty, setMaterialQty,
  onAdd, onRemove,
}: {
  currentExam: Examination | null;
  materials: Material[];
  usedMaterials: UsedMaterial[];
  selectedMaterialId: string;
  setSelectedMaterialId: (v: string) => void;
  materialQty: string;
  setMaterialQty: (v: string) => void;
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  if (!currentExam) {
    return <EmptyState icon={<Package size={40} />} label="Materijali se unose tek kad se otvori pregled za termin." />;
  }

  return (
    <div className="px-6 py-5">
      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <div className="flex gap-2 mb-3">
          <select
            value={selectedMaterialId}
            onChange={(e) => setSelectedMaterialId(e.target.value)}
            className="flex-1 px-3 py-2.5 border border-control rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-focus bg-gray-50"
          >
            <option value="">Odaberi materijal...</option>
            {materials.map((m) => (
              <option key={m.id} value={m.id}>{m.naziv} ({m.jedinica_mjere})</option>
            ))}
          </select>
          <input
            type="number"
            min="0.1"
            step="0.1"
            value={materialQty}
            onChange={(e) => setMaterialQty(e.target.value)}
            className="w-20 px-3 py-2.5 border border-control rounded-lg text-sm text-center focus:outline-none focus:ring-2 focus:ring-focus bg-gray-50"
            placeholder="Kol."
          />
          <Button size="sm" onClick={onAdd} disabled={!selectedMaterialId}>
            <Plus size={14} /> Dodaj
          </Button>
        </div>

        {usedMaterials.length === 0 ? (
          <p className="text-sm text-gray-500 text-center py-6">Nema unesenih materijala</p>
        ) : (
          <div className="space-y-1.5">
            {usedMaterials.map((um) => (
              <div key={um.id} className="flex items-center justify-between bg-primary-50 rounded-lg px-3 py-2.5">
                <span className="text-sm text-primary-800 font-medium">{um.naziv}</span>
                <div className="flex items-center gap-3">
                  <span className="text-sm font-semibold text-primary-900">{um.kolicina} {um.jedinica}</span>
                  <button onClick={() => onRemove(um.id)} className="text-gray-500 hover:text-red-500 transition-colors">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// ====================================================================
// Napomene view
// ====================================================================
function NapomeneView({ napomena }: { napomena: string | null }) {
  if (!napomena) {
    return <EmptyState icon={<FileText size={40} />} label="Nema napomena za ovog pacijenta" />;
  }
  return (
    <div className="px-6 py-5">
      <div className="bg-white border border-gray-200 rounded-xl p-4">
        <p className="text-sm text-gray-700 whitespace-pre-wrap leading-relaxed">{napomena}</p>
      </div>
    </div>
  );
}

// ====================================================================
// Empty state
// ====================================================================
function EmptyState({ icon, label }: { icon: React.ReactNode; label: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-gray-300">
      <div className="mb-3">{icon}</div>
      <p className="text-sm text-gray-500 max-w-md text-center px-6">{label}</p>
    </div>
  );
}

/** "Pošalji mejlom" sa potvrdom u liniji (bez iskačućeg prozora). */
function SlanjeNalaza({ email, onPosalji }: { email?: string | null; onPosalji: () => Promise<void> }) {
  const [stanje, setStanje] = useState<'' | 'potvrda' | 'salje' | 'poslato'>('');
  const [greska, setGreska] = useState('');
  if (!email) return <span className="text-xs text-gray-500 self-center" title="Upišite email u karton pacijenta">Nema emaila</span>;
  if (stanje === 'poslato') return <span className="text-xs text-emerald-700 self-center">Poslato na {email}</span>;
  if (stanje === 'potvrda' || stanje === 'salje') {
    return (
      <span className="inline-flex items-center gap-2 text-xs">
        <span className="text-gray-600">Poslati na {email}?</span>
        <Button size="sm" loading={stanje === 'salje'} onClick={async () => {
          setStanje('salje'); setGreska('');
          try { await onPosalji(); setStanje('poslato'); } catch (e) { setGreska(e instanceof Error ? e.message : 'Nije poslato'); setStanje(''); }
        }}>Pošalji</Button>
        <Button size="sm" variant="ghost" onClick={() => setStanje('')}>Ne</Button>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2">
      <Button variant="secondary" size="sm" onClick={() => setStanje('potvrda')}><Mail size={13} /> Pošalji mejlom</Button>
      {greska && <span className="text-xs text-danger">{greska}</span>}
    </span>
  );
}
