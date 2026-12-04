import { format } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import { ChevronLeft, ChevronRight, Plus, Filter, CalendarOff } from 'lucide-react';
import { useCalendar, type CalendarView } from '../../contexts/CalendarContext';
import Button from '../ui/Button';
import Segmenti from '../ui/Segmenti';
import GlavnaRadnja from '../layout/GlavnaRadnja';

const viewLabels: Record<CalendarView, string> = {
  day: 'Dan',
  week: 'Sedmica',
  month: 'Mjesec',
  agenda: 'Agenda',
};

interface CalendarToolbarProps {
  onNewAppointment: () => void;
  onNewEvent?: () => void;
  onToggleFilters: () => void;
  filtersOpen: boolean;
}

export default function CalendarToolbar({ onNewAppointment, onNewEvent, onToggleFilters, filtersOpen }: CalendarToolbarProps) {
  const { selectedDate, view, setView, goToToday, goForward, goBack } = useCalendar();

  function getDateLabel() {
    switch (view) {
      case 'day':
        return format(selectedDate, 'EEEE, d. MMMM yyyy.', { locale: sr });
      case 'week': {
        const start = new Date(selectedDate);
        start.setDate(start.getDate() - start.getDay() + 1);
        const end = new Date(start);
        end.setDate(end.getDate() + 6);
        if (start.getMonth() === end.getMonth()) {
          return `${format(start, 'd.')} - ${format(end, 'd. MMMM yyyy.', { locale: sr })}`;
        }
        return `${format(start, 'd. MMM', { locale: sr })} - ${format(end, 'd. MMM yyyy.', { locale: sr })}`;
      }
      case 'month':
        return format(selectedDate, 'MMMM yyyy.', { locale: sr });
      case 'agenda':
        return format(selectedDate, 'MMMM yyyy.', { locale: sr });
    }
  }

  const strelica = 'inline-flex items-center justify-center size-10 md:size-9 rounded-lg text-gray-600 hover:bg-border/50 hover:text-gray-900 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus';

  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
      {/* Navigacija kroz datume */}
      <div className="flex items-center gap-1 md:gap-1.5 min-w-0 flex-1 basis-56">
        <Button variant="secondary" size="sm" onClick={goToToday} className="min-h-10 md:min-h-9">
          Danas
        </Button>
        <div className="flex items-center">
          <button onClick={goBack} className={strelica} aria-label="Prethodni period">
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <button onClick={goForward} className={strelica} aria-label="Sljedeći period">
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
        <h2 className="text-[15px] md:text-xl font-semibold tracking-[-0.01em] text-gray-900 truncate first-letter:uppercase" aria-live="polite">
          {getDateLabel()}
        </h2>
      </div>

      {/* Glavne radnje: na računaru u zaglavlju aplikacije, na telefonu ovdje */}
      <GlavnaRadnja className="shrink-0">
        {onNewEvent && (
          <Button variant="secondary" onClick={onNewEvent} title="Sastanak, edukacija, servis aparata" aria-label="Novi događaj">
            <CalendarOff size={16} aria-hidden="true" />
            <span className="hidden sm:inline">Događaj</span>
          </Button>
        )}
        <Button onClick={onNewAppointment}>
          <Plus size={16} aria-hidden="true" />
          Novi termin
        </Button>
      </GlavnaRadnja>

      {/* Filteri, pa izbor prikaza — na telefonu izbor prikaza ide u svoj red da stanu sve četiri opcije */}
      <button
        type="button"
        onClick={onToggleFilters}
        aria-expanded={filtersOpen}
        className={`ml-auto md:ml-0 inline-flex items-center justify-center gap-2 min-h-10 px-3.5 text-sm font-medium rounded-xl border transition-colors
          focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2
          ${filtersOpen ? 'bg-primary-50 border-primary-200 text-primary-800' : 'bg-white border-border text-gray-900 hover:bg-gray-50'}`}
      >
        <Filter size={16} aria-hidden="true" />
        Filteri
      </button>
      <div className="w-full md:w-auto">
        <Segmenti
          label="Prikaz kalendara"
          value={view}
          onChange={setView}
          opcije={(Object.keys(viewLabels) as CalendarView[]).map((v) => ({ id: v, label: viewLabels[v] }))}
        />
      </div>
    </div>
  );
}
