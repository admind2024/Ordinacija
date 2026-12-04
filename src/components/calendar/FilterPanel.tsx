import { useCalendar, type ColorSource } from '../../contexts/CalendarContext';
import Segmenti from '../ui/Segmenti';

const colorSourceLabels: Record<ColorSource, string> = {
  doctor: 'Po doktoru',
  status: 'Po statusu',
  room: 'Po ordinaciji',
};

const OZNAKA = 'text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600';
const TIHA_VEZA = 'min-h-8 px-2 text-[13px] font-medium rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus';

export default function FilterPanel() {
  const {
    filters,
    toggleDoctorFilter,
    toggleRoomFilter,
    setColorSource,
    selectAllDoctors,
    deselectAllDoctors,
    doctors,
    rooms,
  } = useCalendar();

  return (
    <div className="kartica p-4 md:p-5 mb-3 grid gap-x-8 gap-y-5 md:grid-cols-[auto_minmax(0,1fr)]">
      {/* Izvor boje */}
      <div>
        <p className={`${OZNAKA} mb-2`}>Boja termina</p>
        <Segmenti
          label="Boja termina"
          value={filters.colorSource}
          onChange={setColorSource}
          opcije={(Object.keys(colorSourceLabels) as ColorSource[]).map((src) => ({ id: src, label: colorSourceLabels[src] }))}
        />
      </div>

      {/* Ordinacije */}
      <div role="group" aria-label="Ordinacije i oprema">
        <p className={`${OZNAKA} mb-2`}>Ordinacije i oprema</p>
        {rooms.length === 0 ? (
          <p className="text-sm text-gray-600">Nema unesenih ordinacija.</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {rooms.map((room) => {
              const active = filters.roomIds.includes(room.id);
              return (
                <button
                  key={room.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleRoomFilter(room.id)}
                  className={`inline-flex items-center gap-2 min-h-8 px-3 text-[13px] font-medium rounded-full border transition-colors
                    focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                    ${active
                      ? 'bg-primary-50 border-primary-200 text-primary-800'
                      : 'bg-white border-border text-gray-600 hover:bg-background hover:text-gray-900'
                    }`}
                >
                  <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: room.boja }} aria-hidden="true" />
                  {room.naziv}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Ljekari */}
      <div role="group" aria-label="Ljekari" className="md:col-span-2">
        <div className="flex items-center justify-between mb-1">
          <p className={OZNAKA}>Ljekari</p>
          <div className="flex gap-1">
            <button type="button" onClick={selectAllDoctors} className={`${TIHA_VEZA} text-primary-700 hover:bg-primary-50`}>
              Označi sve
            </button>
            <button type="button" onClick={deselectAllDoctors} className={`${TIHA_VEZA} text-gray-600 hover:bg-background hover:text-gray-900`}>
              Poništi
            </button>
          </div>
        </div>
        <div className="grid gap-x-4 sm:grid-cols-2 xl:grid-cols-3">
          {doctors.map((doctor) => (
            <label
              key={doctor.id}
              className="flex items-center gap-2.5 min-h-10 px-2 rounded-lg cursor-pointer hover:bg-background"
            >
              <input
                type="checkbox"
                checked={filters.doctorIds.includes(doctor.id)}
                onChange={() => toggleDoctorFilter(doctor.id)}
                className="size-4 rounded border-control accent-primary-700"
              />
              <span className="size-2.5 rounded-full shrink-0" style={{ backgroundColor: doctor.boja }} aria-hidden="true" />
              <span className="text-sm text-gray-900 min-w-0 truncate">
                {doctor.titula} {doctor.ime} {doctor.prezime}
              </span>
              <span className="text-[13px] text-gray-600 ml-auto shrink-0">{doctor.specijalizacija}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
