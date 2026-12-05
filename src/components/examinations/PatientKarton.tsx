import { useMemo, useState, useEffect } from 'react';
import { format, isToday, parseISO } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import {
  ArrowLeft, Phone, Mail, MapPin, Calendar, FileText, ChevronRight,
  AlertCircle, AlertTriangle, Printer, Plus, Trash2, Pill, ClipboardList, History,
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
import { loadZdravlje, RIZICI, type ZdravstveniPodaci } from '../../lib/karton';
import { predloziGrupe, opisZona } from '../../lib/zoneTretmana';
import { ucitajPlan, type PlaniraniTretman } from '../../lib/planTretmana';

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
  nazadNatpis?: string; // kuda vodi dugme za povratak ("Pregledi", "Pacijenti")
}

// Ranija evidencija procedura (uvezena prije prelaska na MOA) — samo medicinski dio, bez cijena
interface RanijaProcedura {
  id: string;
  datum: string | null;
  procedura: string | null;
  doctor_name: string | null;
  napomena: string | null;
}

const MJESECA = ['januara', 'februara', 'marta', 'aprila', 'maja', 'juna', 'jula', 'avgusta', 'septembra', 'oktobra', 'novembra', 'decembra'];
// 1 godina, 2-4 godine, 5-20 godina, 21 godina, 22-24 godine...
const godinaRijec = (n: number) => (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'godine' : 'godina');
const IKONA_DUGME = 'w-10 h-10 inline-flex items-center justify-center rounded-xl border border-border bg-white text-gray-900 transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2';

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
    nazadNatpis = 'Nazad',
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

  const aptServices = useMemo(() => selectedAppointment?.services || [], [selectedAppointment]);

  function handleAddMaterialClick() {
    if (!selectedMaterialId) return;
    const qty = parseFloat(materialQty);
    if (!qty || qty <= 0) return;
    onAddMaterial(selectedMaterialId, qty);
    setSelectedMaterialId('');
    setMaterialQty('1');
  }

  const pregledNatpis = selectedAppointment && !isToday(parseISO(selectedAppointment.pocetak)) ? 'Pregled' : 'Današnji pregled';
  const navNatpis = (id: NavKey) => (id === 'pregled' ? pregledNatpis : NAV_ITEMS.find((n) => n.id === id)?.label || '');
  const activeNavLabel = navNatpis(nav);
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

  // Plan tretmana: broj u sadrzaju i plocica uz pregled
  const [plan, setPlan] = useState<PlaniraniTretman[]>([]);
  useEffect(() => {
    let alive = true;
    ucitajPlan(patient.id).then((d) => { if (alive) setPlan(d); }).catch(() => {});
    return () => { alive = false; };
  }, [patient.id, nav]);
  const [sviPodaci, setSviPodaci] = useState(false);
  // Mjesto u zaglavlju u koje forma pregleda postavlja dugmad Sacuvaj / Zavrsi pregled.
  const [akcijeCilj, setAkcijeCilj] = useState<HTMLDivElement | null>(null);

  // Alergije i faktori rizika — ljekar ih mora vidjeti prije procedure
  const [zdravlje, setZdravlje] = useState<ZdravstveniPodaci | null>(null);
  useEffect(() => {
    let alive = true;
    loadZdravlje(patient.id).then((d) => { if (alive) setZdravlje(d); }).catch(() => {});
    return () => { alive = false; };
  }, [patient.id]);

  // Brojevi uz stavke sadrzaja (prikazuju se samo kad ih ima)
  const brojevi: Partial<Record<NavKey, number>> = {
    istorija: appointments.length,
    plan: plan.filter((t) => t.status === 'planiran' || t.status === 'zakazan').length,
    dijagnoze: exams.filter((e) => e.nalaz).length,
    terapija: exams.filter((e) => e.terapija).length,
    materijali: usedMaterials.length,
    napomene: patient.napomena ? 1 : 0,
  };
  const alergije = zdravlje?.alergije || [];
  const rizici = (zdravlje?.rizici || []).filter((r) => r.aktivan);

  const podnaslov = (() => {
    if (nav === 'pregled') {
      if (!selectedAppointment) return 'Nema odabranog termina';
      const od = parseISO(selectedAppointment.pocetak);
      const vrijeme = `${format(od, 'HH:mm')}${selectedAppointment.kraj ? `–${format(parseISO(selectedAppointment.kraj), 'HH:mm')}` : ''}`;
      const usluge = aptServices.map((u) => u.naziv).join(', ');
      return `${format(od, 'EEEE, d. MMMM', { locale: sr })} · ${vrijeme}${usluge ? ` · ${usluge}` : ''}${currentExam?.status === 'zavrsen' ? ' · završen' : ''}`;
    }
    if (nav === 'istorija') return `${appointments.length} termina${ranije.length ? ` · ${ranije.length} iz ranije evidencije` : ''}`;
    if (nav === 'dijagnoze') return `${brojevi.dijagnoze} dijagnoza`;
    if (nav === 'terapija') return `${brojevi.terapija} terapija`;
    if (nav === 'materijali') return `${usedMaterials.length} utrošenih`;
    if (nav === 'plan') return 'Šta pacijent treba da uradi sljedeće';
    return patient.napomena ? '1 napomena' : 'Nema napomena';
  })();

  // Uz pregled: zone iz ranijih posjeta (za figuru) i dvije plocice o pacijentu (bez finansija)
  const zoneRanije = [...exams]
    .filter((e) => e.id !== currentExam?.id && e.status === 'zavrsen' && opisZona(e.zone_tretmana))
    .sort((a, b) => (a.datum < b.datum ? 1 : -1))
    .slice(0, 3)
    .map((e) => ({ datum: e.datum, zone: e.zone_tretmana || [] }));
  const prvaPosjeta = sortedAppointments.filter((a) => a.status === 'zavrsen').at(-1);
  const aktivniPlan = plan.filter((t) => t.status !== 'otkazan');
  const planUkupno = aktivniPlan.reduce((n, t) => n + Math.max(1, t.broj_tretmana), 0);
  const planUradjeno = aktivniPlan.reduce((n, t) => n + Math.min(Math.max(1, t.broj_tretmana), t.status === 'zavrsen' ? Math.max(1, t.broj_tretmana) : t.uradjeno), 0);
  const plocica = 'rounded-kartica border border-transparent shadow-kartica px-4 py-3.5 text-start text-gray-900 transition-shadow hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-focus';
  const uzPregled = (
    <div className="flex gap-3">
      <button
        type="button"
        onClick={() => setNav('istorija')}
        className={`${plocica} flex-1 bg-[radial-gradient(120%_90%_at_100%_100%,var(--color-primary-100),var(--color-primary-50)_45%,var(--color-surface))]`}
      >
        <span className="block text-[13px] font-semibold">Posjeta</span>
        <span className="block text-[32px] font-semibold tracking-tight leading-[1.15] tabular-nums">{brojPosjeta}</span>
        <span className="block text-xs text-gray-600">
          {prvaPosjeta ? `od ${MJESECA[parseISO(prvaPosjeta.pocetak).getMonth()]} ${parseISO(prvaPosjeta.pocetak).getFullYear()}.` : 'još nema završenih'}
        </span>
      </button>
      <button
        type="button"
        onClick={() => setNav('plan')}
        className={`${plocica} flex-[1.25] bg-[radial-gradient(120%_90%_at_100%_100%,var(--color-success-surface),var(--color-surface)_75%)]`}
      >
        <span className="block text-[13px] font-semibold">Plan tretmana</span>
        {planUkupno > 0 ? (
          <>
            <span className="block text-[32px] font-semibold tracking-tight leading-[1.15] tabular-nums">
              {planUradjeno}<span className="text-base font-medium tracking-normal text-gray-600"> od {planUkupno}</span>
            </span>
            <span aria-hidden="true" className="flex gap-1 mt-1.5">
              {planUkupno <= 8
                ? Array.from({ length: planUkupno }, (_, i) => (
                    <span key={i} className={`flex-1 h-1.5 rounded-full ${i < planUradjeno ? 'bg-success-ink' : 'bg-success-ink/20'}`} />
                  ))
                : (
                    <span className="flex-1 h-1.5 rounded-full bg-success-ink/20 overflow-hidden">
                      <span className="block h-full rounded-full bg-success-ink" style={{ width: `${(planUradjeno / planUkupno) * 100}%` }} />
                    </span>
                  )}
            </span>
          </>
        ) : (
          <>
            <span className="block text-[32px] font-semibold tracking-tight leading-[1.15] text-gray-500" aria-hidden="true">–</span>
            <span className="block text-xs text-gray-600">još nije napravljen</span>
          </>
        )}
      </button>
    </div>
  );

  // Kontakt i ostali podaci pacijenta; na racunaru u bocnoj koloni, na telefonu na kraju stranice.
  const kontakt = (mjesto: string) => (
          <div className="rounded-2xl bg-white border border-border px-3.5 pt-3.5 pb-3 text-[13px] flex flex-col gap-2">
            {patient.telefon && (
              <a href={`tel:${patient.telefon}`} className="flex items-center gap-2.5 text-gray-900 hover:text-primary-700">
                <Phone size={15} className="shrink-0 text-gray-600" aria-hidden="true" /> {patient.telefon}
              </a>
            )}
            {patient.email && (
              <a href={`mailto:${patient.email}`} className="flex items-center gap-2.5 text-gray-900 hover:text-primary-700 break-all">
                <Mail size={15} className="shrink-0 text-gray-600" aria-hidden="true" /> {patient.email}
              </a>
            )}
            {sviPodaci && (
              <div id={`karton-svi-podaci-${mjesto}`} className="flex flex-col gap-2">
                {(patient.adresa || patient.grad) && (
                  <p className="flex items-start gap-2.5 text-gray-900">
                    <MapPin size={15} className="shrink-0 mt-0.5 text-gray-600" aria-hidden="true" />
                    <span className="min-w-0">{[patient.adresa, patient.grad].filter(Boolean).join(', ')}</span>
                  </p>
                )}
                <dl className="flex flex-col gap-1 text-xs">
                  {([
                    ['Rođen/a', patient.datum_rodjenja ? new Date(patient.datum_rodjenja).toLocaleDateString('sr-Latn-ME') : null],
                    ['JMBG', patient.jmbg],
                    ['Osiguranje', patient.osiguranje],
                    ['Ljekar', `dr ${loggedDoctor.ime} ${loggedDoctor.prezime}`],
                  ] as [string, string | null | undefined][])
                    .filter(([, v]) => v)
                    .map(([k, v]) => (
                      <div key={k} className="flex justify-between gap-3">
                        <dt className="text-gray-600">{k}</dt>
                        <dd className="font-medium text-gray-900 text-end break-all">{v}</dd>
                      </div>
                    ))}
                </dl>
                {patient.tagovi.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {patient.tagovi.map((t) => (
                      <span key={t} className="px-2 py-0.5 text-xs font-medium bg-gray-100 text-gray-700 rounded-full">{t}</span>
                    ))}
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={() => setSviPodaci((v) => !v)}
              aria-expanded={sviPodaci}
              aria-controls={sviPodaci ? `karton-svi-podaci-${mjesto}` : undefined}
              className="flex items-center justify-between mt-0.5 pt-2.5 border-t border-border font-medium text-primary-700 text-start rounded-b-md transition-colors hover:text-primary-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            >
              {sviPodaci ? 'Sakrij podatke' : 'Svi podaci pacijenta'}
              <ChevronRight size={15} aria-hidden="true" className={sviPodaci ? '-rotate-90' : ''} />
            </button>
          </div>
  );

  return (
    // Fixed full-screen overlay preko cijele aplikacije (uklj. lijevi meni)
    <div ref={okvir} role="dialog" aria-modal="true" tabIndex={-1} aria-label="Karton pacijenta" className="fixed inset-0 z-50 bg-background overflow-y-auto overscroll-contain md:overflow-hidden md:grid md:grid-cols-[272px_1fr] focus:outline-none">
      {/* ================= LIJEVA KOLONA: pacijent i sadrzaj kartona ================= */}
      <aside aria-label="Pacijent" className="flex flex-col px-4 pt-4 md:overflow-y-auto md:ps-[22px] md:pe-4 md:pt-[22px] md:pb-5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 self-start min-h-8 px-1.5 -ms-1.5 rounded-lg text-sm font-medium text-gray-600 transition-colors hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
        >
          <ArrowLeft size={16} aria-hidden="true" /> {nazadNatpis}
        </button>

        <div className="flex items-center gap-3.5 mt-3 md:mt-[18px]">
          <span
            aria-hidden="true"
            className="size-12 md:size-16 rounded-full shrink-0 flex items-center justify-center text-xl font-semibold text-primary-800 bg-[radial-gradient(circle_at_30%_25%,var(--color-primary-50),var(--color-primary-200))]"
          >
            {initials || '?'}
          </span>
          <div className="min-w-0">
            <h2 className="text-xl md:text-[22px] font-bold tracking-tight leading-[1.15] text-gray-900 break-words">
              {patient.ime} {patient.prezime}
            </h2>
            <p className="text-sm text-gray-600 mt-[3px]">
              {[polLabel !== '—' ? polLabel : null, godine !== null ? `${godine} ${godinaRijec(godine)}` : null].filter(Boolean).join(' · ') || '—'}
            </p>
          </div>
        </div>

        {/* Alergije i rizici — ljekar ih mora vidjeti prije procedure, na svakoj stavci kartona */}
        {(alergije.length > 0 || rizici.length > 0) && (
          <div role="alert" className="mt-3.5 md:mt-[18px] flex flex-col gap-2">
            {alergije.length > 0 && (
              <div className="flex gap-2.5 px-3 py-2.5 rounded-[14px] bg-danger-surface text-danger-ink">
                <AlertTriangle size={17} className="shrink-0 mt-0.5" aria-hidden="true" />
                <p className="min-w-0 text-sm leading-snug">
                  <span className="block text-xs font-semibold">{alergije.length === 1 ? 'Alergija' : 'Alergije'}</span>
                  <span className="block font-semibold text-gray-900">
                    {alergije.map((a) => (a.tezina === 'teska' ? `${a.naziv} (teška)` : a.naziv)).join(', ')}
                  </span>
                </p>
              </div>
            )}
            {rizici.length > 0 && (
              <div className="flex gap-2.5 px-3 py-2.5 rounded-[14px] bg-warning-surface text-warning-ink">
                <AlertTriangle size={17} className="shrink-0 mt-0.5" aria-hidden="true" />
                <p className="min-w-0 text-sm leading-snug">
                  <span className="block text-xs font-semibold">{rizici.length === 1 ? 'Rizik' : 'Rizici'}</span>
                  <span className="block font-semibold text-gray-900">{rizici.map((r) => RIZICI[r.tip] || r.tip).join(', ')}</span>
                </p>
              </div>
            )}
          </div>
        )}

        {patient.napomena && (
          <p className="mt-3.5 ps-3 border-s-2 border-border text-[13px] text-gray-600">{patient.napomena}</p>
        )}

        <p className="hidden md:block text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600 px-3 pt-[22px] pb-1.5">Karton</p>
        <nav aria-label="Sadržaj kartona" className="flex gap-1.5 mt-4 -mx-4 px-4 pb-1 overflow-x-auto md:flex-col md:gap-0.5 md:mt-0 md:mx-0 md:px-0 md:pb-0 md:overflow-visible">
          {NAV_ITEMS.map((item) => {
            const active = nav === item.id;
            const disabled = item.id === 'pregled' && !selectedAppointment;
            const broj = brojevi[item.id];
            return (
              <button
                key={item.id}
                type="button"
                onClick={(e) => {
                  setNav(item.id);
                  // Na telefonu je sadrzaj vodoravni red: izabrana stavka ostaje u vidu.
                  e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                }}
                disabled={disabled}
                aria-current={active ? 'page' : undefined}
                className={`flex items-center justify-between gap-2.5 h-9 shrink-0 ps-3 pe-2.5 rounded-[10px] text-sm text-start whitespace-nowrap transition-colors max-md:border max-md:border-border max-md:bg-white
                  focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                  active
                    ? 'bg-border/70 text-gray-900 font-semibold'
                    : disabled
                      ? 'text-gray-400 cursor-not-allowed'
                      : 'text-gray-600 hover:bg-border/40 hover:text-gray-900'
                }`}
              >
                <span>{navNatpis(item.id)}</span>
                {!!broj && (
                  <span className="min-w-[22px] px-[7px] py-px rounded-full bg-white border border-border text-xs font-medium text-gray-600 text-center tabular-nums">
                    {broj}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden md:block mt-auto pt-5">{kontakt('bocno')}</div>
      </aside>

      {/* ================= MAIN ================= */}
      <main className="flex flex-col min-w-0 md:overflow-hidden">
        <div className="px-4 pt-5 pb-4 md:ps-3 md:pe-8 md:pt-6 md:pb-5 flex flex-wrap items-end justify-between gap-x-5 gap-y-3 shrink-0">
          <div className="min-w-0 basis-full md:basis-0 md:flex-1">
            <p className="text-sm text-gray-600 first-letter:uppercase truncate" title={podnaslov}>{podnaslov}</p>
            <h3 className="text-[28px] md:text-[34px] font-bold tracking-[-0.025em] leading-[1.12] text-gray-900 mt-0.5">{activeNavLabel}</h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {currentExam && currentExam.status === 'zavrsen' && (
              <button
                type="button"
                onClick={() => onPrintExam(currentExam)}
                aria-label="Štampaj izvještaj"
                title="Štampaj izvještaj"
                className={IKONA_DUGME}
              >
                <Printer size={17} aria-hidden="true" />
              </button>
            )}
            {nav === 'pregled' && currentExam && onEmailExam && (
              <SlanjeNalaza email={patient.email} onPosalji={() => onEmailExam(currentExam)} />
            )}
            {/* Ovdje forma pregleda postavlja Sacuvaj i Zavrsi pregled */}
            <div ref={setAkcijeCilj} className={nav === 'pregled' && selectedAppointment ? 'flex items-center gap-2 md:ms-1.5' : 'hidden'} />
          </div>
        </div>

        {/* Content */}
        <div className="md:flex-1 md:overflow-y-auto">
          {nav === 'pregled' && (
            <PregledView
              selectedAppointment={selectedAppointment}
              currentExam={currentExam}
              aptServices={aptServices}
              pol={patient.pol}
              saving={saving}
              onSaveExam={onSaveExam}
              doctorId={loggedDoctor.id}
              bocno={uzPregled}
              zoneRanije={zoneRanije}
              onSvePosjete={() => setNav('istorija')}
              brojPosjeta={brojPosjeta}
              akcijeCilj={akcijeCilj}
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
        <div className="md:hidden px-4 pb-6">{kontakt('dno')}</div>
      </main>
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

  return (
    <div className="rounded-2xl px-4 pt-3 pb-2.5 bg-[radial-gradient(120%_140%_at_100%_100%,var(--color-primary-100),var(--color-primary-50)_50%,var(--color-background))]">
      <div className="flex items-center justify-between gap-3">
        <h4 className="text-sm font-semibold text-gray-900">Na dnevnom redu</h4>
        {n > 0 && <span className="text-[13px] text-gray-600 tabular-nums">{broj} od {n}</span>}
      </div>

      {/* Koraci — klik oznacava uradjeno */}
      {n > 0 ? (
        <ul className="mt-1.5">
          {services.map((s, i) => {
            const id = idOf(s, i);
            const done = jeUradjeno(id);
            return (
              <li key={id}>
                <button
                  type="button"
                  onClick={() => toggle(id)}
                  disabled={zavrsen}
                  aria-pressed={done}
                  className={`w-full flex items-center gap-2.5 min-h-8 px-1.5 py-1 rounded-lg text-sm text-start transition-colors
                    focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${zavrsen ? 'cursor-default' : 'hover:bg-white/60'}`}
                >
                  <span
                    aria-hidden="true"
                    className={`w-5 h-5 rounded-md shrink-0 flex items-center justify-center ${
                      done ? 'bg-primary-700 text-white' : 'bg-white border-[1.5px] border-gray-500'
                    }`}
                  >
                    {done && <Check size={13} strokeWidth={3} />}
                  </span>
                  <span className={done ? 'text-gray-600 line-through' : 'text-gray-900'}>
                    {s.naziv}{s.kolicina > 1 ? ` × ${s.kolicina}` : ''}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="mt-1.5 pb-1 text-xs text-gray-600">Za ovaj termin nije upisana usluga.</p>
      )}

      {apt.napomena && (
        <p className="mt-2 mb-1 flex items-start gap-2 rounded-xl bg-warning-surface px-3 py-2 text-sm text-gray-900">
          <AlertCircle size={15} className="text-warning-ink shrink-0 mt-0.5" aria-hidden="true" />
          <span><strong>Napomena uz termin:</strong> {apt.napomena}</span>
        </p>
      )}
    </div>
  );
}

// ====================================================================
// Pregled view (form za aktivni termin)
// ====================================================================
function PregledView({
  selectedAppointment, currentExam, aptServices, pol, saving, onSaveExam, doctorId, previousExam, bocno,
  zoneRanije, onSvePosjete, brojPosjeta, akcijeCilj,
}: {
  bocno?: React.ReactNode;
  zoneRanije: { datum: string; zone: string[] }[];
  onSvePosjete: () => void;
  brojPosjeta: number;
  akcijeCilj: HTMLElement | null;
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
    <div className="px-4 pb-7 md:ps-3 md:pe-8">
      <ExaminationForm
        key={currentExam?.id || selectedAppointment.id}
        initialData={currentExam || undefined}
        onSave={onSaveExam}
        saving={saving}
        doctorId={doctorId}
        previousExam={previousExam}
        pol={pol}
        predlozeneGrupeZona={predlozeneGrupeZona}
        bocno={bocno}
        zoneRanije={zoneRanije}
        onSvePosjete={onSvePosjete}
        brojPosjeta={brojPosjeta}
        akcijeCilj={akcijeCilj}
        vrh={<AgendaPanel apt={selectedAppointment} services={aptServices} />}
      />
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
    <div className="px-4 md:px-6 py-5">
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
                    role="button"
                    tabIndex={0}
                    aria-expanded={isOpen}
                    onClick={() => setExpanded((prev) => ({ ...prev, [apt.id]: !prev[apt.id] }))}
                    onKeyDown={(e) => {
                      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
                      e.preventDefault();
                      setExpanded((prev) => ({ ...prev, [apt.id]: !prev[apt.id] }));
                    }}
                    className={`kartica px-4 py-3 cursor-pointer transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                      isOpen ? 'border-primary-200' : 'hover:border-border'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span
                        className="text-xs font-semibold px-2 py-0.5 rounded-full uppercase tracking-[0.08em]"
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
                <div key={e.id} className="kartica px-4 py-3">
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
              <div key={r.id} className="kartica px-4 py-2.5">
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
      <p className="text-xs uppercase tracking-[0.08em] font-semibold text-gray-500">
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
    <div className="px-4 md:px-6 py-5 space-y-2.5">
      {withDx.map((e) => {
        const doctor = doctors.find((d) => d.id === e.doctor_id);
        return (
          <div key={e.id} className="kartica px-4 py-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 uppercase tracking-[0.08em]">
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
    <div className="px-4 md:px-6 py-5 space-y-2.5">
      {withTx.map((e) => {
        const doctor = doctors.find((d) => d.id === e.doctor_id);
        return (
          <div key={e.id} className="kartica px-4 py-3">
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 uppercase tracking-[0.08em]">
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
    <div className="px-4 md:px-6 py-5">
      <div className="kartica p-4">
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
                  <button type="button" onClick={() => onRemove(um.id)} aria-label={`Ukloni materijal ${um.naziv}`} className="w-6 h-6 inline-flex items-center justify-center rounded-md text-gray-500 hover:text-danger transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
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
    <div className="px-4 md:px-6 py-5">
      <div className="kartica p-4">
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
      <button type="button" onClick={() => setStanje('potvrda')} aria-label="Pošalji nalaz mejlom" title="Pošalji nalaz mejlom" className={IKONA_DUGME}><Mail size={17} aria-hidden="true" /></button>
      {greska && <span className="text-xs text-danger">{greska}</span>}
    </span>
  );
}
