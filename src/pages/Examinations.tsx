import { useState, useEffect, useCallback, useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { format } from 'date-fns';

import { Users, ChevronRight } from 'lucide-react';
import DoctorLogin from '../components/ui/DoctorLogin';
import Stat from '../components/ui/Stat';
import Badge, { type BadgeTon } from '../components/ui/Badge';
import Button from '../components/ui/Button';
import Segmenti from '../components/ui/Segmenti';
import Pretraga from '../components/ui/Pretraga';
import PatientKarton from '../components/examinations/PatientKarton';
import { openPrintReport, napraviIzvjestajHtml } from '../components/examinations/PrintReport';
import { posaljiEmail } from '../lib/email';
import { useCalendar } from '../contexts/CalendarContext';
import { usePatients } from '../contexts/PatientsContext';
import { supabase } from '../lib/supabase';
import { obavijesti } from '../components/ui/dijalozi';
import { APPOINTMENT_STATUS_LABELS } from '../types';
import type { Appointment, AppointmentStatus, Doctor, Examination, Patient, Establishment } from '../types';

const TON_STATUSA: Record<AppointmentStatus, BadgeTon> = {
  zakazan: 'warning',
  potvrdjen: 'info',
  stigao: 'brand',
  u_toku: 'brand',
  zavrsen: 'success',
  otkazan: 'neutral',
  nije_dosao: 'danger',
};

interface UsedMaterial {
  id: string;
  material_id: string;
  naziv: string;
  kolicina: number;
  jedinica: string;
}

interface DoctorPatient {
  patient_id: string;
  ime: string;
  prezime: string;
  telefon?: string;
  lastAppointment: string;
  todayAppointment?: Appointment;
  appointmentCount: number;
  bezTerminaKodLjekara?: boolean; // pronadjen pretragom, nema termin kod prijavljenog ljekara
}

// Poredjenje bez kvacica i velikih slova
const norm = (t: string) =>
  t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();

interface TodayTermin {
  appointment: Appointment;
  patient_id: string;
  ime: string;
  prezime: string;
  telefon?: string;
  time: string;
  services: string;
  total: number;
  status: string;
  done: boolean;
}

export default function Examinations() {
  return (
    <DoctorLogin>
      {(loggedDoctor) => <ExaminationsContent loggedDoctor={loggedDoctor} />}
    </DoctorLogin>
  );
}

function ExaminationsContent({ loggedDoctor }: { loggedDoctor: Doctor }) {
  const { appointments, doctors, materials, updateAppointmentStatus, sviLjekari, aktivnaJedinica } = useCalendar();
  // Zaglavlje stampanog nalaza = aktivna poslovna jedinica
  useEffect(() => { if (aktivnaJedinica) setEstablishment(aktivnaJedinica); }, [aktivnaJedinica]);
  const { patients: allPatients } = usePatients();

  const [selectedPatientId, setSelectedPatientId] = useState<string | null>(null);
  const [selectedAppointment, setSelectedAppointment] = useState<Appointment | null>(null);
  const [patient, setPatient] = useState<Patient | null>(null);
  const [patientExams, setPatientExams] = useState<Examination[]>([]);
  const [currentExam, setCurrentExam] = useState<Examination | null>(null);
  const [establishment, setEstablishment] = useState<Establishment | null>(null);
  const [saving, setSaving] = useState(false);
  const [usedMaterials, setUsedMaterials] = useState<UsedMaterial[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showOnlyToday, setShowOnlyToday] = useState(true);
  const [patientAppointments, setPatientAppointments] = useState<Appointment[]>([]);

  const today = new Date();
  const todayStr = format(today, 'yyyy-MM-dd');
  const [completedExamAptIds, setCompletedExamAptIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    supabase.from('examinations')
      .select('appointment_id')
      .eq('status', 'zavrsen')
      .eq('datum', todayStr)
      .then(({ data }) => {
        const ids = new Set((data || []).map((e: any) => e.appointment_id).filter(Boolean));
        setCompletedExamAptIds(ids);
      });
  }, [todayStr]);

  // Izvuci sve pacijente ovog doktora iz appointmenta
  const doctorPatients = useMemo(() => {
    const patientMap = new Map<string, DoctorPatient>();

    const doctorApts = appointments.filter((apt) => apt.doctor_id === loggedDoctor.id && apt.status !== 'otkazan');

    for (const apt of doctorApts) {
      const p = apt.patient as any;
      if (!p || !apt.patient_id) continue;

      const existing = patientMap.get(apt.patient_id);
      const aptDate = new Date(apt.pocetak);
      const aptDateStr = `${aptDate.getFullYear()}-${String(aptDate.getMonth() + 1).padStart(2, '0')}-${String(aptDate.getDate()).padStart(2, '0')}`;
      const isToday = aptDateStr === todayStr && apt.status !== 'nije_dosao' && !completedExamAptIds.has(apt.id);

      if (existing) {
        existing.appointmentCount++;
        if (apt.pocetak > existing.lastAppointment) {
          existing.lastAppointment = apt.pocetak;
        }
        if (isToday && !existing.todayAppointment) {
          existing.todayAppointment = apt;
        }
      } else {
        patientMap.set(apt.patient_id, {
          patient_id: apt.patient_id,
          ime: p.ime || '',
          prezime: p.prezime || '',
          telefon: p.telefon,
          lastAppointment: apt.pocetak,
          todayAppointment: isToday ? apt : undefined,
          appointmentCount: 1,
        });
      }
    }

    return Array.from(patientMap.values());
  }, [appointments, loggedDoctor.id, todayStr, completedExamAptIds]);

  // Danasnji raspored — sve appointment-e ovog doktora za danas sortirane po vremenu
  const todayAppointments = useMemo<TodayTermin[]>(() => {
    const result: TodayTermin[] = [];
    const doctorApts = appointments.filter((apt) => apt.doctor_id === loggedDoctor.id);

    for (const apt of doctorApts) {
      const aptDate = new Date(apt.pocetak);
      const aptDateStr = `${aptDate.getFullYear()}-${String(aptDate.getMonth() + 1).padStart(2, '0')}-${String(aptDate.getDate()).padStart(2, '0')}`;
      if (aptDateStr !== todayStr) continue;

      const p = apt.patient as any;
      if (!p || !apt.patient_id) continue;

      const services = (apt.services || []).map((s) => s.naziv).join(', ');
      const total = (apt.services || []).reduce((s, svc) => s + svc.ukupno, 0);
      const time = `${String(aptDate.getHours()).padStart(2, '0')}:${String(aptDate.getMinutes()).padStart(2, '0')}`;

      result.push({
        appointment: apt,
        patient_id: apt.patient_id,
        ime: p.ime || '',
        prezime: p.prezime || '',
        telefon: p.telefon,
        time,
        services,
        total,
        status: apt.status,
        done: completedExamAptIds.has(apt.id) || apt.status === 'zavrsen',
      });
    }

    return result.sort((a, b) => a.time.localeCompare(b.time));
  }, [appointments, loggedDoctor.id, todayStr, completedExamAptIds]);

  // Filter i sortiranje
  const filteredPatients = useMemo(() => {
    const q = norm(searchQuery);
    let list: DoctorPatient[];

    if (q) {
      // Pretraga ide kroz SVE pacijente ustanove (ne samo one sa terminom kod ovog ljekara),
      // da ljekar moze otvoriti karton i istoriju bilo kog pacijenta.
      const moji = new Map(doctorPatients.map((p) => [p.patient_id, p]));
      const rijeci = q.split(/\s+/).filter(Boolean);
      const cifre = searchQuery.replace(/\D/g, '');
      list = allPatients
        .filter((p) => {
          const ime = norm(`${p.ime || ''} ${p.prezime || ''}`);
          if (rijeci.every((r) => ime.includes(r))) return true;
          return cifre.length >= 3 && (p.telefon || '').replace(/\D/g, '').includes(cifre);
        })
        .map((p) => moji.get(p.id) || {
          patient_id: p.id,
          ime: p.ime || '',
          prezime: p.prezime || '',
          telefon: p.telefon,
          lastAppointment: '',
          appointmentCount: 0,
          bezTerminaKodLjekara: true,
        });
    } else {
      list = showOnlyToday ? doctorPatients.filter((p) => !!p.todayAppointment) : doctorPatients;
    }

    // Danas na vrhu, pa pacijenti ovog ljekara po zadnjem terminu, pa ostali abecedno
    return [...list].sort((a, b) => {
      if (a.todayAppointment && !b.todayAppointment) return -1;
      if (!a.todayAppointment && b.todayAppointment) return 1;
      if (!!a.bezTerminaKodLjekara !== !!b.bezTerminaKodLjekara) return a.bezTerminaKodLjekara ? 1 : -1;
      if (a.bezTerminaKodLjekara) return `${a.ime} ${a.prezime}`.localeCompare(`${b.ime} ${b.prezime}`);
      return b.lastAppointment.localeCompare(a.lastAppointment);
    });
  }, [doctorPatients, allPatients, searchQuery, showOnlyToday]);

  const zavrsenoDanas = todayAppointments.filter((t) => t.done).length;
  const trazi = searchQuery.trim();

  const loadPatientData = useCallback(async (patientId: string, apt?: Appointment) => {
    setSelectedPatientId(patientId);
    setSelectedAppointment(apt || null);
    setCurrentExam(null);
    setUsedMaterials([]);

    const { data: patientData } = await supabase
      .from('patients')
      .select('*')
      .eq('id', patientId)
      .single();
    setPatient(patientData as Patient);

    const { data: exams } = await supabase
      .from('examinations')
      .select('*')
      .eq('patient_id', patientId) // samo aktivna jedinica (filter dodaje supabase omotac)
      .order('datum', { ascending: false });
    setPatientExams((exams || []) as Examination[]);

    // Istorija: svi termini ovog pacijenta u aktivnoj jedinici, kod svih ljekara (bez otkazanih)
    const aptList = appointments.filter(
      (a) => a.patient_id === patientId && a.status !== 'otkazan'
    ).sort((a, b) => b.pocetak.localeCompare(a.pocetak));
    setPatientAppointments(aptList);

    // Ako ima danas termin, ucitaj exam za njega
    if (apt) {
      const existingExam = (exams || []).find((e: any) => e.appointment_id === apt.id);
      if (existingExam) {
        setCurrentExam(existingExam as Examination);
        const { data: usageData } = await supabase
          .from('material_usage')
          .select('*, material:materials(naziv, jedinica_mjere)')
          .eq('examination_id', existingExam.id);
        setUsedMaterials((usageData || []).map((u: any) => ({
          id: u.id,
          material_id: u.material_id,
          naziv: u.material?.naziv || '',
          kolicina: Number(u.kolicina),
          jedinica: u.material?.jedinica_mjere || 'kom',
        })));
      }
    }
  }, [appointments, loggedDoctor.id]);

  // Sa Pocetne ("Otvori karton") stizemo sa pacijentom i terminom: otvori karton odmah
  const location = useLocation();
  const navigate = useNavigate();
  const ulaz = location.state as { patientId?: string; appointmentId?: string } | null;
  const ulazPacijent = ulaz?.patientId;
  const ulazTermin = ulaz?.appointmentId;
  useEffect(() => {
    if (!ulazPacijent) return;
    const apt = ulazTermin ? appointments.find((a) => a.id === ulazTermin) : undefined;
    if (ulazTermin && !apt && appointments.length === 0) return; // termini se jos ucitavaju
    void loadPatientData(ulazPacijent, apt);
    navigate(location.pathname, { replace: true, state: null });
  }, [ulazPacijent, ulazTermin, appointments, loadPatientData, navigate, location.pathname]);


  async function handleSave(data: Partial<Examination>, finish: boolean, print: boolean = false) {
    if (!selectedAppointment || !patient) return;
    setSaving(true);

    const now = new Date();
    // Pocetak pregleda: ako vec postoji, koristi postojeci, inace stamp sad.
    const zapoceto = currentExam?.zapoceto_u || now.toISOString();
    // Trajanje se racuna samo kad se pregled zavrsi.
    const trajanje = finish
      ? Math.max(1, Math.round((now.getTime() - new Date(zapoceto).getTime()) / 60000))
      : (currentExam?.trajanje_min ?? null);

    const payload: any = {
      ...data,
      patient_id: patient.id,
      doctor_id: selectedAppointment.doctor_id,
      appointment_id: selectedAppointment.id,
      establishment_id: selectedAppointment.establishment_id || aktivnaJedinica?.id,
      datum: todayStr,
      status: finish ? 'zavrsen' : 'draft',
      zapoceto_u: zapoceto,
      trajanje_min: trajanje,
      updated_at: now.toISOString(),
    };

    // Upis pregleda. Ako baza jos nema kolonu za zone tretmana, pregled se cuva bez zona i to se javi,
    // da nalaz ne propadne zbog jednog polja.
    let zoneNisuSacuvane = false;
    const upisi = async (p: typeof payload) => (currentExam
      ? supabase.from('examinations').update(p).eq('id', currentExam.id).select().single()
      : supabase.from('examinations').insert(p).select().single());
    let odgovor = await upisi(payload);
    if (odgovor.error && payload.zone_tretmana !== undefined
      && (odgovor.error.code === 'PGRST204' || odgovor.error.code === '42703' || /zone_tretmana/.test(odgovor.error.message || ''))) {
      const bezZona = { ...payload };
      delete bezZona.zone_tretmana;
      odgovor = await upisi(bezZona);
      zoneNisuSacuvane = !odgovor.error;
    }

    let savedExam: Examination | null = null;
    if (currentExam) {
      const updated = odgovor.data;
      if (updated) {
        savedExam = updated as Examination;
        setCurrentExam(savedExam);
        setPatientExams((prev) =>
          prev.map((e) => (e.id === currentExam.id ? savedExam! : e))
        );
      }
    } else {
      const inserted = odgovor.data;
      if (inserted) {
        savedExam = inserted as Examination;
        setCurrentExam(savedExam);
        setPatientExams((prev) => [savedExam!, ...prev]);
      }
    }

    if (zoneNisuSacuvane) {
      void obavijesti('Zone tretmana nisu sačuvane', 'Pregled je sačuvan bez zona, jer baza još nema polje za njih. Javite administratoru, pa upišite zone ponovo.');
    }

    // Ako je zatrazeno stampanje, odstampaj prije zatvaranja kartona
    if (finish && print && savedExam) {
      handlePrint(savedExam);
    }

    // Kad se pregled zavrsi, postavi appointment status na 'zavrsen'
    if (finish && selectedAppointment) {
      updateAppointmentStatus(selectedAppointment.id, 'zavrsen');

      // Zakazi anketa SMS za 30 minuta — upisuje u queue, edge function salje
      if (patient?.telefon && patient.telefon !== '000' && patient.telefon.length >= 6) {
        (async () => {
          try {
            const { data: activeSurvey } = await supabase
              .from('surveys')
              .select('id')
              .eq('aktivan', true)
              .limit(1)
              .maybeSingle();

            if (activeSurvey) {
              const scheduledAt = new Date(Date.now() + 30 * 60 * 1000).toISOString(); // 30 min od sad
              await supabase.from('survey_sms_queue').insert({
                patient_id: patient.id,
                appointment_id: selectedAppointment.id,
                survey_id: activeSurvey.id,
                patient_ime: `${patient.ime} ${patient.prezime}`,
                patient_telefon: patient.telefon,
                scheduled_at: scheduledAt,
                status: 'pending',
              });
            }
          } catch (e) {
            console.error('Anketa queue greska:', e);
          }
        })();
      }

      // Zatvori karton i vrati na listu pacijenata nakon kratke pauze
      setTimeout(() => {
        setSelectedPatientId(null);
        setSelectedAppointment(null);
        setCurrentExam(null);
        setPatient(null);
        setPatientExams([]);
        setPatientAppointments([]);
        setUsedMaterials([]);
      }, 800);
    }

    setSaving(false);
  }

  async function handleEmail(exam: Examination) {
    if (!patient?.email) throw new Error('Pacijent nema email u kartonu.');
    const doc = doctors.find((d) => d.id === exam.doctor_id);
    if (!doc) throw new Error('Ljekar nije pronađen.');
    const html = napraviIzvjestajHtml({
      examination: exam, patient, doctor: doc, establishment,
      services: selectedAppointment?.services?.length ? selectedAppointment.services : undefined,
    });
    const datum = exam.datum ? exam.datum.slice(0, 10).split('-').reverse().join('.') : '';
    await posaljiEmail({
      to: patient.email, subject: `Specijalistički izvještaj${datum ? ` od ${datum}.` : ''}`,
      html, cijeliDokument: true, patient_id: patient.id, appointment_id: exam.appointment_id || undefined, tip: 'nalaz',
    });
  }

  function handlePrint(exam: Examination) {
    if (!patient || !establishment) return;
    const doc = doctors.find((d) => d.id === exam.doctor_id);
    if (!doc) return;
    openPrintReport({
      examination: exam,
      patient,
      doctor: doc,
      establishment,
      services: selectedAppointment?.services?.length ? selectedAppointment.services : undefined,
    });
  }

  async function addMaterialFromKarton(materialId: string, kolicina: number) {
    if (!currentExam || !selectedAppointment) return;
    const mat = materials.find((m) => m.id === materialId);
    if (!mat) return;

    const { data } = await supabase.from('material_usage').insert({
      examination_id: currentExam.id,
      appointment_id: selectedAppointment.id,
      material_id: mat.id,
      kolicina,
      ljekar_id: selectedAppointment.doctor_id,
      patient_id: patient?.id,
      datum: new Date().toISOString().slice(0, 10),
    }).select().single();

    if (data) {
      setUsedMaterials((prev) => [...prev, {
        id: data.id,
        material_id: mat.id,
        naziv: mat.naziv,
        kolicina,
        jedinica: mat.jedinica_mjere,
      }]);
    }
  }

  async function handleRemoveMaterial(usageId: string) {
    await supabase.from('material_usage').delete().eq('id', usageId);
    setUsedMaterials((prev) => prev.filter((m) => m.id !== usageId));
  }

  function selectAppointmentForExam(apt: Appointment) {
    setSelectedAppointment(apt);
    setCurrentExam(null);
    setUsedMaterials([]);
    const existingExam = patientExams.find((e) => e.appointment_id === apt.id);
    if (existingExam) {
      setCurrentExam(existingExam);
      supabase
        .from('material_usage')
        .select('*, material:materials(naziv, jedinica_mjere)')
        .eq('examination_id', existingExam.id)
        .then(({ data: usageData }) => {
          setUsedMaterials((usageData || []).map((u: any) => ({
            id: u.id,
            material_id: u.material_id,
            naziv: u.material?.naziv || '',
            kolicina: Number(u.kolicina),
            jedinica: u.material?.jedinica_mjere || 'kom',
          })));
        });
    }
  }

  return (
    <div className="print:hidden">
      {/* ====== BROJEVI ZA DANAS ====== */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Stat naslov="Danas zakazano" vrijednost={todayAppointments.length} ton="teal" opis={todayAppointments.length === 0 ? 'Nema termina za danas' : 'u vašem rasporedu'} />
        <Stat naslov="Završeno" vrijednost={zavrsenoDanas} ton={zavrsenoDanas > 0 ? 'zelena' : 'bez'} opis="pregleda danas" />
        <Stat naslov="Preostalo" vrijednost={todayAppointments.length - zavrsenoDanas} opis="do kraja dana" />
        <Stat naslov="Moji pacijenti" vrijednost={doctorPatients.length} opis="ukupno do sada" />
      </div>

      {/* Pretraga je na vrhu: traži među svim pacijentima ordinacije, rezultati se prikazuju odmah ispod */}
      <Pretraga
        value={searchQuery}
        onChange={setSearchQuery}
        placeholder="Pretraži sve pacijente — ime ili telefon"
        oznaka="Pretraga svih pacijenata po imenu ili telefonu"
        className="mb-5 md:max-w-md"
      />

      {/* ====== RASPORED ZA DANAS ====== */}
      {todayAppointments.length > 0 && !trazi && (
        <section className="mb-6" aria-labelledby="pregled-danas">
          <h3 id="pregled-danas" className="text-base font-semibold text-gray-900 mb-2 px-1">
            Raspored za danas
          </h3>
          <div className="kartica divide-y divide-border overflow-hidden">
            {todayAppointments.map((t) => (
              <button
                key={t.appointment.id}
                type="button"
                onClick={() => loadPatientData(t.patient_id, t.appointment)}
                className="w-full text-left px-4 py-3 min-h-14 flex items-center gap-3 md:gap-4 hover:bg-background transition-colors
                  focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus"
              >
                <span className={`w-12 shrink-0 text-[15px] font-semibold tabular-nums ${t.done ? 'text-gray-600' : 'text-gray-900'}`}>{t.time}</span>
                <span className="size-9 rounded-full bg-primary-100 text-primary-800 flex items-center justify-center text-xs font-semibold shrink-0" aria-hidden="true">
                  {t.ime.charAt(0)}{t.prezime.charAt(0)}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold text-gray-900 truncate">{t.ime} {t.prezime}</span>
                  {t.services && <span className="block text-[13px] text-gray-600 truncate">{t.services}</span>}
                </span>
                <Badge ton={t.done ? 'success' : TON_STATUSA[t.status as AppointmentStatus] ?? 'neutral'} className="shrink-0">
                  {t.done ? 'Završen' : APPOINTMENT_STATUS_LABELS[t.status as AppointmentStatus] ?? t.status}
                </Badge>
                <ChevronRight size={16} className="text-gray-500 shrink-0 hidden sm:block" aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* ====== PACIJENTI ====== */}
      <section aria-labelledby="pregled-pacijenti">
        <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h3 id="pregled-pacijenti" className="text-base font-semibold text-gray-900 px-1 me-auto">
            {trazi ? 'Rezultati pretrage' : 'Moji pacijenti'}
            <span className="ms-2 text-sm font-normal text-gray-600 tabular-nums">{filteredPatients.length}</span>
          </h3>
          {!trazi && (
            <Segmenti
              label="Koji pacijenti"
              value={showOnlyToday ? 'danas' : 'svi'}
              onChange={(v) => setShowOnlyToday(v === 'danas')}
              opcije={[{ id: 'danas', label: 'Samo danas' }, { id: 'svi', label: 'Svi' }]}
            />
          )}
        </div>

        {filteredPatients.length === 0 ? (
          <div className="kartica text-center px-6 py-12">
            <Users size={28} strokeWidth={1.5} className="mx-auto mb-3 text-gray-500" aria-hidden="true" />
            <p className="text-sm font-semibold text-gray-900">
              {trazi ? `Nema pacijenata za „${trazi}”` : showOnlyToday ? 'Danas nemate zakazanih pacijenata' : 'Još nemate pacijenata'}
            </p>
            <p className="text-[13px] text-gray-600 mt-1">
              {trazi
                ? 'Provjerite kako je ime napisano ili pretražite po telefonu.'
                : showOnlyToday ? 'Svi vaši pacijenti su pod „Svi”.' : 'Pacijent se pojavljuje ovdje kad mu se zakaže termin kod vas.'}
            </p>
            {!trazi && showOnlyToday && doctorPatients.length > 0 && (
              <Button variant="secondary" size="sm" className="mt-4" onClick={() => setShowOnlyToday(false)}>Prikaži sve pacijente</Button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {filteredPatients.map((dp) => {
              const hasToday = !!dp.todayAppointment;
              return (
                <button
                  key={dp.patient_id}
                  type="button"
                  onClick={() => loadPatientData(dp.patient_id, dp.todayAppointment)}
                  className="kartica text-left px-4 py-3 flex items-center gap-3 min-w-0 transition-shadow hover:shadow-md
                    focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  <span className="size-10 rounded-full bg-primary-100 text-primary-800 flex items-center justify-center text-[13px] font-semibold shrink-0" aria-hidden="true">
                    {dp.ime.charAt(0)}{dp.prezime.charAt(0)}
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-gray-900 truncate">{dp.ime} {dp.prezime}</span>
                      {hasToday && <Badge ton="brand" className="shrink-0">Danas</Badge>}
                    </span>
                    <span className="block text-[13px] text-gray-600 truncate tabular-nums">
                      {dp.telefon || 'Bez telefona'}
                      <span aria-hidden="true"> · </span>
                      {dp.bezTerminaKodLjekara
                        ? 'bez termina kod vas'
                        : `${dp.appointmentCount} ${dp.appointmentCount === 1 ? 'termin' : 'termina'}`}
                    </span>
                  </span>
                  <ChevronRight size={16} className="text-gray-500 shrink-0" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* ================= FULL-SCREEN KARTON ================= */}
      {/* Prikazuje se preko cijele aplikacije (uklj. lijevi meni) kad je pacijent odabran. */}
      {selectedPatientId && patient && (
        <PatientKarton
          patient={patient}
          loggedDoctor={loggedDoctor}
          allDoctors={sviLjekari}
          materials={materials}
          appointments={patientAppointments}
          exams={patientExams}
          selectedAppointment={selectedAppointment}
          currentExam={currentExam}
          usedMaterials={usedMaterials}
          saving={saving}
          nazadNatpis="Pregledi"
          onBack={() => {
            setSelectedPatientId(null);
            setSelectedAppointment(null);
            setCurrentExam(null);
            setPatient(null);
            setPatientExams([]);
            setPatientAppointments([]);
            setUsedMaterials([]);
          }}
          onSelectAppointment={selectAppointmentForExam}
          onSaveExam={handleSave}
          onPrintExam={handlePrint}
          onEmailExam={handleEmail}
          onAddMaterial={addMaterialFromKarton}
          onRemoveMaterial={handleRemoveMaterial}
        />
      )}
    </div>
  );
}
