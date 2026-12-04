import { useState } from 'react';
import { format, parseISO, differenceInMinutes } from 'date-fns';
import { X, Phone, Edit, Trash2, Banknote } from 'lucide-react';
import { useCalendar } from '../../contexts/CalendarContext';
import { usePatients } from '../../contexts/PatientsContext';
import { APPOINTMENT_STATUS_LABELS, APPOINTMENT_STATUS_COLORS, type AppointmentStatus, type Appointment } from '../../types';
import Button from '../ui/Button';
import { useDialog } from '../ui/useDialog';
import PaymentForm from '../billing/PaymentForm';
import { iznosSaKodom } from '../../lib/brend';
import { potvrdi, obavijesti } from '../ui/dijalozi';

interface AppointmentPopoverProps {
  appointment: Appointment;
  onClose: () => void;
  onEdit: (appointment: Appointment) => void;
}

const statusOptions: AppointmentStatus[] = [
  'zakazan', 'potvrdjen', 'stigao', 'u_toku', 'zavrsen', 'otkazan', 'nije_dosao',
];

export default function AppointmentPopover({ appointment, onClose, onEdit }: AppointmentPopoverProps) {
  const { updateAppointmentStatus, deleteAppointment, doctors, rooms } = useCalendar();
  const { patients } = usePatients();
  const [showPayment, setShowPayment] = useState(false);
  const panel = useDialog<HTMLDivElement>(true, onClose);
  const patient = patients.find((p) => p.id === appointment.patient_id);
  const doctor = doctors.find((d) => d.id === appointment.doctor_id);
  const room = rooms.find((r) => r.id === appointment.room_id);
  const duration = differenceInMinutes(parseISO(appointment.kraj), parseISO(appointment.pocetak));

  function handleStatusChange(newStatus: AppointmentStatus) {
    updateAppointmentStatus(appointment.id, newStatus);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/20" onClick={onClose}>
      <div
        ref={panel}
        role="dialog" aria-modal="true" tabIndex={-1}
        aria-label="Detalji termina"
        className="bg-surface rounded-2xl shadow-2xl border border-border w-[calc(100vw-2rem)] max-w-96 max-h-[80vh] overflow-y-auto overscroll-contain focus:outline-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border">
          <div className="flex items-center gap-2">
            <span
              className="w-3 h-3 rounded-full"
              style={{ backgroundColor: APPOINTMENT_STATUS_COLORS[appointment.status] }}
            />
            <span className="text-sm font-medium text-gray-900">
              {APPOINTMENT_STATUS_LABELS[appointment.status]}
            </span>
          </div>
          <button onClick={onClose} aria-label="Zatvori" className="inline-flex items-center justify-center size-9 -mr-1.5 rounded-lg text-gray-600 hover:bg-border/50 hover:text-gray-900 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* Sadrzaj */}
        <div className="p-4 space-y-3">
          {/* Pacijent */}
          {patient && (
            <div>
              <p className="text-base font-semibold text-gray-900">
                {patient.ime} {patient.prezime}
              </p>
              <a
                href={`tel:${patient.telefon}`}
                className="flex items-center gap-1 text-sm text-primary-700 hover:text-primary-800"
              >
                <Phone size={14} aria-hidden="true" />
                {patient.telefon}
              </a>
            </div>
          )}

          {/* Detalji */}
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <span className="text-gray-600">Datum:</span>
              <p className="font-medium">{format(parseISO(appointment.pocetak), 'dd.MM.yyyy.')}</p>
            </div>
            <div>
              <span className="text-gray-600">Vrijeme:</span>
              <p className="font-medium">
                {format(parseISO(appointment.pocetak), 'HH:mm')} - {format(parseISO(appointment.kraj), 'HH:mm')}
              </p>
            </div>
            <div>
              <span className="text-gray-600">Trajanje:</span>
              <p className="font-medium">{duration} min</p>
            </div>
            {room && (
              <div>
                <span className="text-gray-600">Ordinacija:</span>
                <p className="font-medium">{room.naziv}</p>
              </div>
            )}
          </div>

          {/* Ljekar */}
          {doctor && (
            <div className="text-sm">
              <span className="text-gray-600">Ljekar:</span>
              <p className="font-medium">{doctor.titula} {doctor.ime} {doctor.prezime}</p>
            </div>
          )}

          {/* Usluge */}
          {appointment.services && appointment.services.length > 0 && (
            <div className="text-sm">
              <span className="text-gray-600">Usluge:</span>
              {appointment.services.map((svc) => (
                <div key={svc.id} className="flex justify-between mt-1">
                  <span>{svc.naziv}</span>
                  <span className="font-medium">{iznosSaKodom(svc.ukupno)}</span>
                </div>
              ))}
            </div>
          )}

          {/* Napomena */}
          {appointment.napomena && (
            <p className="text-sm bg-warning-surface text-warning-ink rounded-lg px-3 py-2">{appointment.napomena}</p>
          )}

          {/* Status promjena */}
          <div role="group" aria-label="Promijeni status">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600">
              Promijeni status
            </p>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {statusOptions.map((s) => (
                <button
                  key={s}
                  type="button"
                  aria-pressed={appointment.status === s}
                  onClick={() => handleStatusChange(s)}
                  className={`min-h-8 px-3 text-[13px] font-medium rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-1
                    ${appointment.status === s
                      ? 'text-white'
                      : 'bg-background text-gray-600 hover:bg-border/60 hover:text-gray-900'
                    }`}
                  style={
                    appointment.status === s
                      ? { backgroundColor: APPOINTMENT_STATUS_COLORS[s] }
                      : undefined
                  }
                >
                  {APPOINTMENT_STATUS_LABELS[s]}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Akcije */}
        <div className="flex items-center gap-2 px-4 py-3 border-t border-border bg-background rounded-b-2xl">
          {appointment.services && appointment.services.length > 0 && (
            <Button size="sm" onClick={() => setShowPayment(true)}>
              <Banknote size={14} />
              Naplata
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => onEdit(appointment)}>
            <Edit size={14} />
            Izmijeni
          </Button>
          <Button
            variant="dangerQuiet"
            size="sm"
            className="ml-auto"
            onClick={async () => {
              if (!(await potvrdi('Obrisati ovaj termin?', { potvrdi: 'Obriši termin', opasno: true }))) return;
              const result = await deleteAppointment(appointment.id);
              if (!result.success) {
                void obavijesti(`Ne mogu da obrišem termin.\n${result.error || ''}`);
                return;
              }
              onClose();
            }}
          >
            <Trash2 size={14} />
            Obriši
          </Button>
        </div>

        {/* Payment modal */}
        {showPayment && (
          <PaymentForm
            isOpen={showPayment}
            onClose={() => setShowPayment(false)}
            appointment={appointment}
          />
        )}
      </div>
    </div>
  );
}
