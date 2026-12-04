import { useMemo, useState, useEffect } from 'react';
import { format, parseISO } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import {
  ArrowLeft, Edit, Trash2, Phone, Mail, MapPin, Calendar,
  Tag, Clock, User, FileText, Wallet, Stethoscope, AlertCircle,
} from 'lucide-react';
import PlanTretmana from './PlanTretmana';
import KartonAkcije from './KartonAkcije';
import HealthAlert from './HealthAlert';
import HealthPanel from './HealthPanel';
import DocumentsPanel from './DocumentsPanel';
import MessagesPanel from './MessagesPanel';
import { loadZdravlje, type ZdravstveniPodaci } from '../../lib/karton';
import Button from '../ui/Button';
import Card from '../ui/Card';
import Stat from '../ui/Stat';
import type { Patient, Appointment } from '../../types';
import { useCalendar } from '../../contexts/CalendarContext';
import { usePatients } from '../../contexts/PatientsContext';
import { APPOINTMENT_STATUS_LABELS, APPOINTMENT_STATUS_COLORS } from '../../types';
import { supabase } from '../../lib/supabase';
import { iznos } from '../../lib/brend';

interface PatientCardProps {
  patient: Patient;
  appointments: Appointment[];
  onBack: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

type TabKey = 'info' | 'zdravlje' | 'istorija' | 'plan' | 'dokumenta' | 'poruke' | 'finansije' | 'dugovanja' | 'napomene';

interface DebtRow {
  id: string;
  iznos: number;
  preostalo: number;
  opis: string | null;
  datum_nastanka: string;
  status: string;
  napomena: string | null;
}

interface ExamRow {
  id: string;
  datum: string;
  doctor_id: string;
  dijagnoza: string | null;
  terapija: string | null;
  appointment_id: string | null;
}

export default function PatientCard({ patient, appointments, onBack, onEdit, onDelete }: PatientCardProps) {
  // Jedinice se ne mijesaju: istorija (termini i pregledi) je samo iz aktivne jedinice.
  // Ljekari i ordinacije svih jedinica sluze samo za prikaz imena.
  const { sviLjekari: doctors, sveOrdinacije: rooms, jedinicaNaziv, aktivnaJedinicaId } = useCalendar();
  const { debtsByPatient, paidByPatient } = usePatients();
  const [tab, setTab] = useState<TabKey>('info');
  // Alergije/rizici/dijagnoze — ucitavamo odmah zbog upozorenja na vrhu kartona
  const [zdravlje, setZdravlje] = useState<ZdravstveniPodaci | null>(null);
  const [zdravljeError, setZdravljeError] = useState('');
  const [zdravljeVer, setZdravljeVer] = useState(0);
  useEffect(() => {
    let alive = true;
    loadZdravlje(patient.id)
      .then((d) => { if (alive) { setZdravlje(d); setZdravljeError(''); } })
      .catch((e) => { if (alive) setZdravljeError('Zdravstveni podaci nisu učitani: ' + (e?.message || '')); });
    return () => { alive = false; };
  }, [patient.id, zdravljeVer]);
  const [debts, setDebts] = useState<DebtRow[]>([]);
  const [exams, setExams] = useState<ExamRow[]>([]);

  const patientAppointments = useMemo(() =>
    appointments
      .filter((a) => a.patient_id === patient.id)
      .sort((a, b) => parseISO(b.pocetak).getTime() - parseISO(a.pocetak).getTime()),
    [appointments, patient.id],
  );

  const totalUsluga = useMemo(() =>
    patientAppointments.reduce(
      (sum, a) => sum + (a.services?.reduce((s, svc) => s + svc.ukupno, 0) || 0), 0,
    ),
    [patientAppointments],
  );

  const brojPosjeta = patientAppointments.filter((a) => a.status === 'zavrsen').length;
  const brojZakazanih = patientAppointments.filter((a) => a.status === 'zakazan' || a.status === 'potvrdjen').length;
  const prvaPosjeta = patientAppointments.length > 0
    ? format(parseISO(patientAppointments[patientAppointments.length - 1].pocetak), 'dd.MM.yyyy.')
    : '—';

  const ukupnoDug = debtsByPatient.get(patient.id) || 0;
  const ukupnoPlaceno = paidByPatient.get(patient.id) || 0;

  const godine = patient.datum_rodjenja
    ? Math.floor((Date.now() - new Date(patient.datum_rodjenja).getTime()) / (365.25 * 24 * 3600 * 1000))
    : null;

  // Fetch dugovanja i examinations kad se tab otvori
  useEffect(() => {
    if (tab === 'dugovanja' && debts.length === 0) {
      supabase
        .from('dugovanja')
        .select('*')
        .eq('patient_id', patient.id)
        .order('created_at', { ascending: false })
        .then(({ data }) => setDebts((data || []) as DebtRow[]));
    }
    if (tab === 'istorija' && exams.length === 0) {
      supabase
        .from('examinations')
        .select('id, datum, doctor_id, dijagnoza, terapija, appointment_id')
        .eq('patient_id', patient.id) // filter aktivne jedinice dodaje supabase omotac
        .order('datum', { ascending: false })
        .then(({ data }) => setExams((data || []) as ExamRow[]));
    }
  }, [tab, patient.id, debts.length, exams.length]);

  // Promjena jedinice: pregledi se ponovo ucitavaju za novu jedinicu.
  const [jedinicaPregleda, setJedinicaPregleda] = useState(aktivnaJedinicaId);
  if (jedinicaPregleda !== aktivnaJedinicaId) {
    setJedinicaPregleda(aktivnaJedinicaId);
    setExams([]);
  }

  const tagColors: Record<string, string> = {
    VIP: 'bg-warning-surface text-warning-ink',
    Redovan: 'bg-success-surface text-success-ink',
    Djeca: 'bg-info-surface text-info-ink',
    Problematican: 'bg-danger-surface text-danger-ink',
  };

  const initials = `${patient.ime?.[0] || ''}${patient.prezime?.[0] || ''}`.toUpperCase();
  const pol = patient.pol === 'muski' ? 'Muški' : patient.pol === 'zenski' ? 'Ženski' : patient.pol ? 'Ostalo' : '';

  const tabovi: { key: TabKey; label: string }[] = [
    { key: 'info',      label: 'Osnovno' },
    { key: 'zdravlje',  label: 'Zdravlje' },
    { key: 'istorija',  label: 'Istorija' },
    { key: 'plan',      label: 'Plan tretmana' },
    { key: 'dokumenta', label: 'Dokumenta' },
    { key: 'poruke',    label: 'Poruke' },
    { key: 'finansije', label: 'Finansije' },
    { key: 'dugovanja', label: 'Dugovanja' },
    { key: 'napomene',  label: 'Napomene' },
  ];

  return (
    <div className="space-y-4 md:space-y-5">
      {/* Zaglavlje pacijenta: svijetlo, na podlozi stranice, kao u kartonu. */}
      <div className="flex flex-wrap items-start gap-x-4 gap-y-3">
        <button
          onClick={onBack}
          aria-label="Nazad na listu pacijenata"
          className="inline-flex items-center justify-center size-10 shrink-0 rounded-xl border border-border bg-white text-gray-600 hover:bg-gray-50 hover:text-gray-900 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        >
          <ArrowLeft size={18} aria-hidden="true" />
        </button>

        <div className="flex items-center gap-3 md:gap-4 min-w-0 flex-1 basis-64">
          <div
            aria-hidden="true"
            className="size-12 md:size-16 rounded-full shrink-0 flex items-center justify-center text-base md:text-xl font-semibold text-primary-800 bg-[radial-gradient(120%_120%_at_30%_20%,var(--color-primary-50),var(--color-primary-200))]"
          >
            {initials || '?'}
          </div>
          <div className="min-w-0">
            <h2 className="text-xl md:text-[1.75rem] font-bold tracking-[-0.02em] leading-[1.15] text-gray-900 break-words">
              {patient.ime} {patient.prezime}
            </h2>
            <div className="flex items-center gap-x-2 gap-y-0.5 mt-1 flex-wrap text-sm text-gray-600">
              {godine !== null && <span>{godine} god.</span>}
              {pol && (
                <>
                  {godine !== null && <span aria-hidden="true" className="text-control">·</span>}
                  <span>{pol}</span>
                </>
              )}
              {patient.telefon && (
                <>
                  {(godine !== null || pol) && <span aria-hidden="true" className="hidden sm:inline text-control">·</span>}
                  <a href={`tel:${patient.telefon}`} className="inline-flex items-center gap-1 tabular-nums text-gray-900 hover:text-primary-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus rounded">
                    <Phone size={13} aria-hidden="true" /> {patient.telefon}
                  </a>
                </>
              )}
            </div>
            {(patient.tagovi.length > 0 || patient.popust > 0) && (
              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                {patient.tagovi.map((tag) => (
                  <span key={tag} className={`px-2 py-0.5 rounded-full text-xs font-medium ${tagColors[tag] || 'bg-neutral-surface text-neutral-ink'}`}>
                    {tag}
                  </span>
                ))}
                {patient.popust > 0 && (
                  <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-success-surface text-success-ink">
                    Popust {patient.popust}%
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 ms-auto">
          <KartonAkcije patient={patient} />
          <Button variant="secondary" onClick={onEdit}>
            <Edit size={15} aria-hidden="true" /> Izmijeni
          </Button>
          <Button variant="secondary" onClick={onDelete} className="text-danger-ink hover:bg-danger-surface">
            <Trash2 size={15} aria-hidden="true" /> Obriši
          </Button>
        </div>
      </div>

      <HealthAlert data={zdravlje} />

      {/* Brojevi pacijenta */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Stat naslov="Posjeta" vrijednost={brojPosjeta} opis={prvaPosjeta !== '—' ? `Prva ${prvaPosjeta}` : 'Još nema termina'} />
        <Stat naslov="Zakazano" vrijednost={brojZakazanih} opis={brojZakazanih > 0 ? 'Predstojeći termini' : 'Nema zakazanih'} ton={brojZakazanih > 0 ? 'teal' : 'bez'} />
        <Stat naslov="Ukupno usluga" vrijednost={iznos(totalUsluga, 0)} />
        <Stat naslov="Uplaćeno" vrijednost={iznos(ukupnoPlaceno, 0)} ton={ukupnoPlaceno > 0 ? 'zelena' : 'bez'} />
        <Stat
          naslov="Dugovanje"
          vrijednost={iznos(ukupnoDug, 0)}
          opis={ukupnoDug > 0 ? 'Čeka naplatu' : 'Nema duga'}
          ton={ukupnoDug > 0 ? 'crvena' : 'bez'}
          className="col-span-2 lg:col-span-1"
        />
      </div>

      {/* Tabovi — vodoravno klizanje na telefonu */}
      <div className="-mx-4 md:mx-0 px-4 md:px-0 overflow-x-auto">
        <div role="tablist" aria-label="Dijelovi kartona pacijenta" className="flex gap-1 bg-border/60 rounded-xl p-1 w-max md:w-fit">
          {tabovi.map((t) => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={`min-h-9 px-3 md:px-3.5 text-sm font-medium rounded-[9px] transition-colors whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus ${
                tab === t.key ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Tab: Osnovno */}
      {tab === 'info' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card>
            <h3 className="text-[11px] font-semibold text-gray-600 uppercase tracking-[0.08em] mb-3">Lični podaci</h3>
            <div className="space-y-2 text-sm">
              {patient.datum_rodjenja ? (
                <InfoRow icon={<Calendar size={14} />} label="Datum rođenja"
                  value={`${new Date(patient.datum_rodjenja).toLocaleDateString('sr-Latn-ME')}${godine !== null ? ` (${godine} god.)` : ''}`} />
              ) : null}
              {patient.pol && (
                <InfoRow icon={<User size={14} />} label="Pol"
                  value={patient.pol === 'muski' ? 'Muški' : patient.pol === 'zenski' ? 'Ženski' : 'Ostalo'} />
              )}
              {patient.ime_roditelja && (
                <InfoRow icon={<User size={14} />} label="Ime roditelja" value={patient.ime_roditelja} />
              )}
              {patient.jmbg && (
                <InfoRow icon={<Tag size={14} />} label="JMBG" value={patient.jmbg} />
              )}
            </div>
          </Card>

          <Card>
            <h3 className="text-[11px] font-semibold text-gray-600 uppercase tracking-[0.08em] mb-3">Kontakt</h3>
            <div className="space-y-2 text-sm">
              <a href={`tel:${patient.telefon}`} className="flex items-center gap-2 text-primary-700 hover:text-primary-800">
                <Phone size={14} /> {patient.telefon}
              </a>
              {patient.email && (
                <a href={`mailto:${patient.email}`} className="flex items-center gap-2 text-primary-700 hover:text-primary-800">
                  <Mail size={14} /> {patient.email}
                </a>
              )}
              {(patient.adresa || patient.grad) && (
                <div className="flex items-center gap-2 text-gray-600">
                  <MapPin size={14} className="text-gray-500" />
                  {patient.adresa ? `${patient.adresa}, ` : ''}{patient.grad || ''}
                </div>
              )}
            </div>
          </Card>

          {(patient.izvor_preporuke || patient.osiguranje) && (
            <Card>
              <h3 className="text-[11px] font-semibold text-gray-600 uppercase tracking-[0.08em] mb-3">Dodatno</h3>
              <div className="space-y-2 text-sm">
                {patient.izvor_preporuke && (
                  <InfoRow icon={<Tag size={14} />} label="Izvor preporuke"
                    value={patient.izvor_preporuke + (patient.detalji_preporuke ? ` — ${patient.detalji_preporuke}` : '')} />
                )}
                {patient.osiguranje && (
                  <InfoRow icon={<FileText size={14} />} label="Osiguranje" value={patient.osiguranje} />
                )}
              </div>
            </Card>
          )}
        </div>
      )}

      {/* Tab: Istorija */}
      {tab === 'istorija' && (
        <Card padding={false}>
          <div className="px-[18px] md:px-6 py-4 border-b border-border">
            <h3 className="text-base font-semibold text-gray-900">Istorija termina i pregleda</h3>
            <p className="text-[13px] text-gray-600 mt-0.5">{patientAppointments.length} termina ukupno</p>
          </div>
          {patientAppointments.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Calendar size={32} className="text-control mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm text-gray-600">Još nema termina za ovog pacijenta.</p>
            </div>
          ) : (
            <div className="divide-y divide-border max-h-[600px] overflow-y-auto">
              {patientAppointments.map((apt) => {
                const doctor = doctors.find((d) => d.id === apt.doctor_id);
                const room = rooms.find((r) => r.id === apt.room_id);
                const exam = exams.find((e) => e.appointment_id === apt.id);
                const total = apt.services?.reduce((s, svc) => s + svc.ukupno, 0) || 0;
                return (
                  <div key={apt.id} className="px-[18px] md:px-6 py-4">
                    <div className="flex items-start justify-between gap-3 mb-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Clock size={14} className="text-gray-600 shrink-0" aria-hidden="true" />
                        <span className="text-sm font-semibold text-gray-900">
                          {format(parseISO(apt.pocetak), 'EEEE, dd.MM.yyyy. HH:mm', { locale: sr })}
                        </span>
                      </div>
                      <span
                        className="text-xs px-2 py-0.5 rounded-full font-medium"
                        style={{
                          backgroundColor: APPOINTMENT_STATUS_COLORS[apt.status] + '20',
                          color: APPOINTMENT_STATUS_COLORS[apt.status],
                        }}
                      >
                        {APPOINTMENT_STATUS_LABELS[apt.status]}
                      </span>
                    </div>
                    <div className="flex items-center gap-x-3 gap-y-1 flex-wrap text-[13px] text-gray-600 mb-2">
                      {doctor && (
                        <span className="flex items-center gap-1">
                          <Stethoscope size={11} />
                          {doctor.titula} {doctor.ime} {doctor.prezime}
                        </span>
                      )}
                      {room && <span>· {room.naziv}</span>}
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-neutral-surface text-neutral-ink font-medium text-xs">
                        <MapPin size={10} /> {jedinicaNaziv(apt.establishment_id)}
                      </span>
                      {total > 0 && (
                        <span className="ms-auto font-semibold text-gray-900 tabular-nums">{iznos(total, 2)}</span>
                      )}
                    </div>
                    {apt.services && apt.services.length > 0 && (
                      <div className="flex flex-wrap gap-1 mb-2">
                        {apt.services.map((s, i) => (
                          <span key={i} className="text-xs px-2 py-0.5 rounded-full bg-primary-50 text-primary-800">
                            {s.naziv}
                          </span>
                        ))}
                      </div>
                    )}
                    {exam && (
                      <div className="mt-2 px-3 py-2 bg-background rounded-lg text-[13px] space-y-1">
                        {exam.dijagnoza && (
                          <p><strong className="text-gray-700">Dijagnoza:</strong> <span className="text-gray-600">{exam.dijagnoza}</span></p>
                        )}
                        {exam.terapija && (
                          <p><strong className="text-gray-700">Terapija:</strong> <span className="text-gray-600">{exam.terapija}</span></p>
                        )}
                      </div>
                    )}
                    {apt.napomena && (
                      <p className="text-[13px] text-gray-600 mt-1">Napomena: {apt.napomena}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* Tab: Finansije */}
      {tab === 'finansije' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card>
            <h3 className="text-[11px] font-semibold text-gray-600 uppercase tracking-[0.08em] mb-3">Sumarni pregled</h3>
            <div className="space-y-3">
              <FinRow label="Ukupna vrijednost usluga" value={totalUsluga} />
              <FinRow label="Ukupno uplaćeno" value={ukupnoPlaceno} colorPositive />
              <FinRow label="Prvobitni saldo" value={patient.pocetno_stanje} />
              <FinRow label="Aktivno dugovanje" value={ukupnoDug} colorNegative />
              {patient.popust > 0 && (
                <div className="flex items-center justify-between pt-2 border-t border-border">
                  <span className="text-sm text-gray-600">Stalni popust</span>
                  <span className="text-sm font-semibold text-success-ink tabular-nums">{patient.popust}%</span>
                </div>
              )}
            </div>
          </Card>
          <Card>
            <h3 className="text-[11px] font-semibold text-gray-600 uppercase tracking-[0.08em] mb-3">Prva posjeta</h3>
            <div className="flex items-center gap-3 text-sm">
              <Calendar size={16} className="text-gray-500" />
              <span className="text-gray-700">{prvaPosjeta}</span>
            </div>
            <p className="text-[13px] text-gray-600 mt-4">
              Za detaljan pregled pojedinačnih uplata i dugovanja, otvorite tab <strong>Dugovanja</strong> ili stranicu <strong>Dugovanja</strong> u meniju.
            </p>
          </Card>
        </div>
      )}

      {/* Tab: Dugovanja */}
      {tab === 'dugovanja' && (
        <Card padding={false}>
          <div className="px-[18px] md:px-6 py-4 border-b border-border flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-gray-900">Dugovanja pacijenta</h3>
              <p className="text-[13px] text-gray-600 mt-0.5">
                Ukupno aktivno: <strong className="text-danger-ink tabular-nums">{iznos(ukupnoDug, 2)}</strong>
              </p>
            </div>
          </div>
          {debts.length === 0 ? (
            <div className="px-6 py-12 text-center">
              <Wallet size={32} className="text-control mx-auto mb-2" aria-hidden="true" />
              <p className="text-sm text-gray-600">Nema zabilježenih dugovanja.</p>
            </div>
          ) : (
            <div className="divide-y divide-border">
              {debts.map((d) => {
                const isActive = d.status === 'aktivan';
                return (
                  <div key={d.id} className="px-[18px] md:px-6 py-3 flex items-center gap-3 md:gap-4">
                    <div aria-hidden="true" className={`w-2 h-2 rounded-full shrink-0 ${isActive ? 'bg-danger-ink' : 'bg-success-ink'}`} />
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-gray-900">{d.opis || '—'}</p>
                      <p className="text-xs text-gray-500">
                        {new Date(d.datum_nastanka).toLocaleDateString('sr-Latn-ME')}
                        {d.napomena && ` · ${d.napomena}`}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={`text-sm font-semibold tabular-nums ${isActive ? 'text-danger-ink' : 'text-gray-600'}`}>
                        {iznos(Number(d.preostalo), 2)}
                      </p>
                      <p className="text-xs text-gray-500">od {iznos(Number(d.iznos), 2)}</p>
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${isActive ? 'bg-danger-surface text-danger-ink' : 'bg-success-surface text-success-ink'}`}>
                      {isActive ? 'Aktivan' : 'Plaćen'}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {tab === 'zdravlje' && (
        <HealthPanel patientId={patient.id} data={zdravlje} error={zdravljeError} onChanged={() => setZdravljeVer((v) => v + 1)} />
      )}
      {tab === 'plan' && <Card><PlanTretmana patientId={patient.id} /></Card>}
      {tab === 'dokumenta' && <DocumentsPanel patientId={patient.id} />}
      {tab === 'poruke' && <MessagesPanel patientId={patient.id} />}

      {/* Tab: Napomene */}
      {tab === 'napomene' && (
        <Card>
          <h3 className="text-[11px] font-semibold text-gray-600 uppercase tracking-[0.08em] mb-3">Napomene</h3>
          {patient.napomena ? (
            <p className="text-sm text-gray-700 whitespace-pre-wrap">{patient.napomena}</p>
          ) : (
            <div className="flex items-center gap-2 text-sm text-gray-500">
              <AlertCircle size={14} />
              Nema napomena za ovog pacijenta
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function InfoRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2 text-gray-600">
      <span className="text-gray-500 mt-0.5">{icon}</span>
      <div className="flex-1 min-w-0">
        <p className="text-xs text-gray-500">{label}</p>
        <p className="text-sm">{value}</p>
      </div>
    </div>
  );
}

function FinRow({ label, value, colorPositive, colorNegative }: { label: string; value: number; colorPositive?: boolean; colorNegative?: boolean }) {
  const color = colorPositive ? 'text-success-ink' : colorNegative && value > 0 ? 'text-danger-ink' : 'text-gray-900';
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-gray-600">{label}</span>
      <span className={`text-sm font-semibold tabular-nums ${color}`}>{iznos(value, 2)}</span>
    </div>
  );
}
