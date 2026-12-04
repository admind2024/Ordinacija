import { useEffect, useRef } from 'react';
import { format, startOfWeek, addDays, parseISO, differenceInMinutes, isSameDay } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import { useCalendar } from '../../contexts/CalendarContext';
import AppointmentCard from './AppointmentCard';
import type { Appointment } from '../../types';

const HOUR_START = 7;
const HOUR_END = 23;
const SLOT_HEIGHT = 48; // px per 30 min
const HOUR_HEIGHT = SLOT_HEIGHT * 2;
const TOTAL_HOURS = HOUR_END - HOUR_START;

/**
 * Termini koji se vremenski preklapaju (npr. dva ljekara u isto vrijeme) dobijaju svaki svoju traku,
 * da se kartice ne crtaju jedna preko druge.
 */
function rasporediUTrake(termini: Appointment[]): Map<string, { traka: number; traka_ukupno: number }> {
  const raspored = new Map<string, { traka: number; traka_ukupno: number }>();
  const poredani = termini
    .map((t) => ({ id: t.id, od: parseISO(t.pocetak).getTime(), do: parseISO(t.kraj).getTime() }))
    .sort((a, b) => a.od - b.od || a.do - b.do);

  let grupa: { id: string; traka: number }[] = [];
  let krajeviTraka: number[] = [];
  let krajGrupe = -Infinity;
  const zatvoriGrupu = () => {
    for (const g of grupa) raspored.set(g.id, { traka: g.traka, traka_ukupno: krajeviTraka.length });
    grupa = [];
    krajeviTraka = [];
  };

  for (const t of poredani) {
    if (t.od >= krajGrupe) zatvoriGrupu();
    let traka = krajeviTraka.findIndex((kraj) => kraj <= t.od);
    if (traka === -1) traka = krajeviTraka.length;
    krajeviTraka[traka] = t.do;
    grupa.push({ id: t.id, traka });
    krajGrupe = Math.max(krajGrupe, t.do);
  }
  zatvoriGrupu();
  return raspored;
}

interface WeekViewProps {
  onAppointmentClick: (appointment: Appointment, e: React.MouseEvent) => void;
  onSlotClick: (date: Date, time: string) => void;
}

export default function WeekView({ onAppointmentClick, onSlotClick }: WeekViewProps) {
  const { selectedDate, getFilteredAppointments } = useCalendar();

  const weekStart = startOfWeek(selectedDate, { weekStartsOn: 1 });
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const weekEnd = addDays(weekStart, 7);
  const appointments = getFilteredAppointments(weekStart, weekEnd);

  const hours = Array.from({ length: TOTAL_HOURS }, (_, i) => HOUR_START + i);

  const isToday = (date: Date) => isSameDay(date, new Date());

  // Na telefonu se sedmica lista vodoravno — odmah pokaži današnji dan.
  const okvir = useRef<HTMLDivElement>(null);
  const danasnjaKolona = useRef<HTMLDivElement>(null);
  const sedmica = weekStart.getTime();
  useEffect(() => {
    const o = okvir.current;
    const d = danasnjaKolona.current;
    if (!o || !d || o.scrollWidth <= o.clientWidth) return;
    o.scrollLeft = Math.max(0, d.offsetLeft - 52 - 8);
  }, [sedmica]);

  function getAppointmentStyle(apt: Appointment) {
    const start = parseISO(apt.pocetak);
    const startMinutes = start.getHours() * 60 + start.getMinutes();
    const duration = differenceInMinutes(parseISO(apt.kraj), start);
    const topOffset = ((startMinutes - HOUR_START * 60) / 30) * SLOT_HEIGHT;
    const height = (duration / 30) * SLOT_HEIGHT;
    return { top: `${topOffset}px`, height: `${Math.max(height, 20)}px` };
  }

  function getAppointmentsForDay(date: Date) {
    return appointments.filter((apt) => isSameDay(parseISO(apt.pocetak), date));
  }

  return (
    <div className="kartica overflow-hidden isolate">
      <div ref={okvir} className="relative overflow-auto overscroll-x-contain" style={{ maxHeight: 'calc(100vh - 200px)' }}>
        {/* Jedan grid za header + body — borderi su uvijek poravnati. Na telefonu kolone ostaju čitljive i lista se vodoravno. */}
        <div className="grid min-w-[calc(52px+7*5.5rem)] grid-cols-[52px_repeat(7,minmax(5.5rem,1fr))]">
          {/* ====== HEADER ROW (sticky) ====== */}
          <div className="sticky top-0 left-0 z-40 bg-surface border-b border-border border-r border-border" />
          {days.map((day) => (
            <div
              key={`h-${day.toISOString()}`}
              ref={isToday(day) ? danasnjaKolona : undefined}
              className={`sticky top-0 z-30 p-2 text-center border-b border-border border-l border-border
                ${isToday(day) ? 'bg-primary-50' : 'bg-surface'}`}
            >
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600">
                {format(day, 'EEE', { locale: sr })}
              </p>
              <p
                className={`text-lg font-semibold mt-0.5
                  ${isToday(day) ? 'bg-primary-700 text-white w-8 h-8 rounded-full flex items-center justify-center mx-auto' : 'text-gray-900'}`}
              >
                {format(day, 'd')}
              </p>
            </div>
          ))}

          {/* ====== TIME COLUMN ====== */}
          <div className="sticky left-0 z-30 bg-surface border-r border-border">
            {hours.map((hour) => (
              <div
                key={hour}
                className="border-b border-border text-right pr-2 text-xs text-gray-600 flex items-start justify-end"
                style={{ height: `${HOUR_HEIGHT}px` }}
              >
                <span className="relative -top-2 select-none">{String(hour).padStart(2, '0')}:00</span>
              </div>
            ))}
          </div>

          {/* ====== DAY COLUMNS ====== */}
          {days.map((day) => {
            const dayApts = getAppointmentsForDay(day);
            const trake = rasporediUTrake(dayApts);
            return (
              <div
                key={day.toISOString()}
                className={`border-l border-border relative ${isToday(day) ? 'bg-primary-50/30' : ''}`}
              >
                {hours.map((hour) => (
                  <div key={hour} style={{ height: `${HOUR_HEIGHT}px` }}>
                    <div
                      className="border-b border-border h-1/2 hover:bg-primary-50 cursor-pointer transition-colors"
                      onClick={() => onSlotClick(day, `${String(hour).padStart(2, '0')}:00`)}
                    />
                    <div
                      className="border-b border-dashed border-border/60 h-1/2 hover:bg-primary-50 cursor-pointer transition-colors"
                      onClick={() => onSlotClick(day, `${String(hour).padStart(2, '0')}:30`)}
                    />
                  </div>
                ))}

                {dayApts.map((apt) => {
                  const { traka, traka_ukupno } = trake.get(apt.id) ?? { traka: 0, traka_ukupno: 1 };
                  return (
                    <div
                      key={apt.id}
                      style={{ ...getAppointmentStyle(apt), left: `${(traka / traka_ukupno) * 100}%`, width: `${100 / traka_ukupno}%` }}
                      className="absolute px-0.5"
                    >
                      <AppointmentCard
                        appointment={apt}
                        uzak={traka_ukupno > 1}
                        onClick={(a) => onAppointmentClick(a, {} as React.MouseEvent)}
                      />
                    </div>
                  );
                })}

                {isToday(day) && <CurrentTimeIndicator />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function CurrentTimeIndicator() {
  const now = new Date();
  const minutes = now.getHours() * 60 + now.getMinutes();
  const topOffset = ((minutes - HOUR_START * 60) / 30) * SLOT_HEIGHT;

  if (topOffset < 0 || topOffset > TOTAL_HOURS * HOUR_HEIGHT) return null;

  return (
    <div
      className="absolute left-0 right-0 z-20 pointer-events-none"
      style={{ top: `${topOffset}px` }}
    >
      <div className="flex items-center">
        <div className="w-2 h-2 bg-danger rounded-full -ml-1" />
        <div className="flex-1 h-0.5 bg-danger" />
      </div>
    </div>
  );
}
