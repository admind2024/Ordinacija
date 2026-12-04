import { useCallback, useEffect, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { CalendarPlus, ListChecks, Phone, X } from 'lucide-react';
import Card from '../ui/Card';
import Button from '../ui/Button';
import AppointmentModal from '../calendar/AppointmentModal';
import { izmijeniPlan, ucitajZaZakazivanje, type PlaniraniTretman } from '../../lib/planTretmana';

// Recepcija: tretmani iz plana koje treba zakazati (rok prošao ili uskoro), da se pacijent pozove.
type Opseg = 7 | 14 | 30;

export default function PlaniraniZaZakazivanje({ onCountChange }: { onCountChange?: (n: number) => void }) {
  const [opseg, setOpseg] = useState<Opseg>(14);
  const [lista, setLista] = useState<PlaniraniTretman[]>([]);
  const [zakazi, setZakazi] = useState<PlaniraniTretman | null>(null);
  const [ucitava, setUcitava] = useState(true);

  const osvjezi = useCallback(async () => {
    setUcitava(true);
    const l = await ucitajZaZakazivanje(format(addDays(new Date(), opseg), 'yyyy-MM-dd'));
    setLista(l);
    onCountChange?.(l.length);
    setUcitava(false);
  }, [opseg, onCountChange]);
  useEffect(() => { void osvjezi(); }, [osvjezi]);

  const danas = format(new Date(), 'yyyy-MM-dd');

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-600">Tretmani koje su ljekari planirali, a još nisu zakazani. Pozovite pacijenta i zakažite.</p>
        <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5" role="group" aria-label="Rok">
          {([[7, 'Do 7 dana'], [14, 'Do 14 dana'], [30, 'Do 30 dana']] as [Opseg, string][]).map(([v, n]) => (
            <button key={v} onClick={() => setOpseg(v)} className={`px-3 py-1.5 text-sm rounded-md ${opseg === v ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}>{n}</button>
          ))}
        </div>
      </div>
      <Card padding={false} className="overflow-hidden">
        {lista.length ? (
          <ul className="divide-y divide-border">
            {lista.map((p) => {
              const kasni = p.planirano_za && p.planirano_za < danas;
              return (
                <li key={p.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-[14rem]">
                    <p className="text-sm font-medium text-gray-900">{p.patient ? `${p.patient.ime} ${p.patient.prezime}` : 'Pacijent'}</p>
                    <p className="text-sm text-gray-600">{p.naziv}{p.broj_tretmana > 1 ? ` · ${p.uradjeno + 1}. od ${p.broj_tretmana}` : ''}</p>
                    <p className={`text-xs ${kasni ? 'text-red-700' : 'text-gray-500'}`}>
                      {p.planirano_za ? `Planirano za ${format(parseISO(p.planirano_za), 'dd.MM.yyyy.')}${kasni ? ' — prošao rok' : ''}` : 'Bez roka'}{p.napomena ? ` · ${p.napomena}` : ''}
                    </p>
                  </div>
                  {p.patient?.telefon && (
                    <a href={`tel:${p.patient.telefon}`} className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-lg border border-border text-gray-700 hover:bg-gray-50">
                      <Phone size={14} /> {p.patient.telefon}
                    </a>
                  )}
                  <Button size="sm" onClick={() => setZakazi(p)}><CalendarPlus size={14} /> Zakaži</Button>
                  <button onClick={() => void izmijeniPlan(p.id, { status: 'otkazan' }).then(osvjezi)} className="p-2 text-gray-500 hover:text-gray-700 rounded-lg" aria-label="Pacijent ne želi — skini iz plana" title="Ne želi — skini iz plana"><X size={15} /></button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="py-14 text-center text-gray-500">
            <ListChecks className="mx-auto mb-2 text-gray-300" size={30} />
            {ucitava ? 'Učitavanje…' : 'Nema planiranih tretmana za zakazivanje u ovom periodu.'}
          </div>
        )}
      </Card>
      {zakazi && (
        <AppointmentModal
          isOpen
          onClose={() => setZakazi(null)}
          defaultDate={zakazi.planirano_za && zakazi.planirano_za >= danas ? parseISO(zakazi.planirano_za) : undefined}
          defaultPatientId={zakazi.patient_id}
          defaultDoctorId={zakazi.doctor_id || undefined}
          defaultServiceId={zakazi.service_id || undefined}
          onCreated={(apt) => { void izmijeniPlan(zakazi.id, { status: 'zakazan', appointment_id: apt.id }).then(osvjezi); setZakazi(null); }}
        />
      )}
    </div>
  );
}
