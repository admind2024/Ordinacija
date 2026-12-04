import { format, parseISO, differenceInMinutes } from 'date-fns';
import { Check, CheckCheck, X, CircleSlash, Clock } from 'lucide-react';
import { useCalendar } from '../../contexts/CalendarContext';
import { usePatients } from '../../contexts/PatientsContext';
import { APPOINTMENT_STATUS_LABELS } from '../../types';
import type { Appointment, AppointmentStatus } from '../../types';

interface AppointmentCardProps {
  appointment: Appointment;
  onClick: (appointment: Appointment) => void;
  compact?: boolean;
  /** Uska traka (više termina u isto vrijeme): oznaka statusa ide uz ime, da ne prekrije vrijeme. */
  uzak?: boolean;
}

// Vizualni modifikator po statusu — ne dira boju (ona ide iz getAppointmentColor),
// ali odredjuje opacity i precrtavanje za "pasivne" statuse kako bi recepcija
// odmah vidjela koji su termini zatvoreni.
function getStatusVisual(status: AppointmentStatus): { opacity: number; lineThrough: boolean } {
  switch (status) {
    case 'zavrsen':
      return { opacity: 0.65, lineThrough: false };
    case 'otkazan':
      return { opacity: 0.5, lineThrough: true };
    case 'nije_dosao':
      return { opacity: 0.6, lineThrough: true };
    default:
      return { opacity: 1, lineThrough: false };
  }
}

interface BadgeSpec {
  icon: typeof Check;
  bg: string;
  fg: string;
  title: string;
}

function getStatusBadge(appointment: Appointment): BadgeSpec | null {
  // Potvrdjen (bilo ko potvrdio: recepcija ili pacijent preko linka) — dvostruka zelena kvacica
  if (appointment.status === 'potvrdjen') {
    return { icon: CheckCheck, bg: '#22C55E', fg: '#FFFFFF', title: 'Potvrđen' };
  }
  switch (appointment.status) {
    case 'zakazan':
      return { icon: Clock, bg: '#F97316', fg: '#FFFFFF', title: 'Zakazan — čeka potvrdu' };
    case 'zavrsen':
      return { icon: Check, bg: '#15803D', fg: '#FFFFFF', title: 'Završen' };
    case 'nije_dosao':
      return { icon: CircleSlash, bg: '#9CA3AF', fg: '#FFFFFF', title: 'Nije se pojavio' };
    case 'otkazan':
      return { icon: X, bg: '#EF4444', fg: '#FFFFFF', title: 'Otkazan' };
    default:
      return null;
  }
}

export default function AppointmentCard({ appointment, onClick, compact = false, uzak = false }: AppointmentCardProps) {
  const { getAppointmentColor, doctors } = useCalendar();
  const { patients } = usePatients();
  const color = getAppointmentColor(appointment);
  const patient = patients.find((p) => p.id === appointment.patient_id);
  const doctor = doctors.find((d) => d.id === appointment.doctor_id);
  const duration = differenceInMinutes(parseISO(appointment.kraj), parseISO(appointment.pocetak));
  const timeStr = format(parseISO(appointment.pocetak), 'HH:mm');
  const serviceName = appointment.services?.[0]?.naziv || '';

  const visual = getStatusVisual(appointment.status);
  const badge = getStatusBadge(appointment);

  // Hover tooltip — prikazuje status + sve detalje kad recepcija prevuce preko kartice
  const endTimeStr = format(parseISO(appointment.kraj), 'HH:mm');
  const tooltip = [
    patient ? `${patient.ime} ${patient.prezime}` : '—',
    `Status: ${APPOINTMENT_STATUS_LABELS[appointment.status]}`,
    `${timeStr}–${endTimeStr} (${duration} min)`,
    doctor ? `${doctor.titula ? doctor.titula + ' ' : ''}${doctor.ime} ${doctor.prezime}` : null,
    serviceName ? `Usluga: ${serviceName}` : null,
    appointment.napomena ? `Napomena: ${appointment.napomena}` : null,
  ]
    .filter(Boolean)
    .join('\n');

  if (compact) {
    return (
      <button
        onClick={() => onClick(appointment)}
        title={tooltip}
        className="relative w-full text-left pl-1.5 pr-4 py-0.5 rounded text-xs truncate transition-opacity hover:opacity-80"
        style={{
          backgroundColor: color + '20',
          color,
          borderLeft: `3px solid ${color}`,
          opacity: visual.opacity,
          textDecoration: visual.lineThrough ? 'line-through' : 'none',
        }}
      >
        <span className="font-medium">{timeStr}</span>{' '}
        {patient ? `${patient.ime} ${patient.prezime.charAt(0)}.` : ''}
        {badge && (
          <span
            className="absolute right-0.5 top-1/2 -translate-y-1/2 flex items-center justify-center rounded-full"
            style={{ backgroundColor: badge.bg, color: badge.fg, width: '14px', height: '14px' }}
          >
            <badge.icon size={10} strokeWidth={3} aria-hidden="true" />
          </span>
        )}
      </button>
    );
  }

  return (
    <button
      onClick={() => onClick(appointment)}
      title={tooltip}
      className={`absolute rounded-lg py-1 text-left overflow-hidden cursor-pointer
        transition-shadow hover:shadow-md hover:z-10 border border-transparent hover:border-white/50
        focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
        ${uzak ? 'left-0.5 right-0.5 px-1.5' : 'left-1 right-1 px-2'}`}
      style={{
        backgroundColor: color + '18',
        borderLeftColor: color,
        borderLeftWidth: '3px',
        opacity: visual.opacity,
        textDecoration: visual.lineThrough ? 'line-through' : 'none',
      }}
    >
      {badge && !uzak && (
        <span
          className="absolute top-1 right-1 flex items-center justify-center rounded-full shadow-sm"
          style={{ backgroundColor: badge.bg, color: badge.fg, width: '20px', height: '20px' }}
        >
          <badge.icon size={12} strokeWidth={3} aria-hidden="true" />
        </span>
      )}
      <div className={`flex items-center gap-1 min-w-0 ${badge && !uzak ? 'pr-5' : ''}`}>
        <span className="text-xs font-semibold tabular-nums" style={{ color }}>
          {timeStr}
        </span>
        {duration > 20 && !uzak && (
          <span className="text-xs text-gray-600 truncate">{duration} min</span>
        )}
        {uzak && badge && !(duration > 15 && patient) && <ZnakStatusa badge={badge} />}
      </div>
      {duration > 15 && patient && (
        <p className="flex items-center gap-1 text-xs font-medium text-gray-900">
          {uzak && badge && <ZnakStatusa badge={badge} />}
          <span className="truncate">{patient.ime} {patient.prezime}</span>
        </p>
      )}
      {duration > 30 && serviceName && (
        <p className="text-xs text-gray-600 truncate">{serviceName}</p>
      )}
      {duration > 40 && doctor && (
        <p className="text-xs text-gray-600 truncate">
          {doctor.titula} {doctor.ime} {doctor.prezime.charAt(0)}.
        </p>
      )}
    </button>
  );
}

function ZnakStatusa({ badge }: { badge: BadgeSpec }) {
  return (
    <span
      className="inline-flex items-center justify-center size-3.5 rounded-full shrink-0"
      style={{ backgroundColor: badge.bg, color: badge.fg }}
    >
      <badge.icon size={9} strokeWidth={3} aria-hidden="true" />
    </span>
  );
}
