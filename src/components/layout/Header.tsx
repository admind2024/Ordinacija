import { useAuth } from '../../contexts/AuthContext';
import { useCalendar } from '../../contexts/CalendarContext';
import { Menu, Building2 } from 'lucide-react';
import RadnoVrijemeDugme from './RadnoVrijemeDugme';
import { BREND } from '../../lib/brend';

interface HeaderProps {
  sectionName?: string;
  onOpenMenu?: () => void;
  /** Stranica sama ispisuje naslov (Početna): ovdje ostaje samo za čitače ekrana. */
  tihNaslov?: boolean;
  /** Element u koji stranica upisuje svoju radnju (createPortal). */
  akcijeRef?: (el: HTMLElement | null) => void;
}

export default function Header({ sectionName = BREND.kratkiNaziv, onOpenMenu, tihNaslov, akcijeRef }: HeaderProps) {
  const { user } = useAuth();
  const { establishments, aktivnaJedinicaId, aktivnaJedinica, mozeBiratiJedinicu, setAktivnaJedinica } = useCalendar();

  if (!user) return null;

  // Na telefonu tanka ljepljiva traka; na racunaru red sa krupnim naslovom stranice, na podlozi stranice.
  // Korisnik i odjava su u meniju.
  return (
    <header
      className={`sticky top-0 z-20 h-14 bg-background/85 backdrop-blur-sm flex items-center justify-between gap-2 px-2 xs:px-3 safe-top safe-left safe-right
        md:static md:h-auto md:bg-transparent md:backdrop-blur-none md:items-end md:gap-5 md:ps-[18px] md:pe-8 ${tihNaslov ? 'md:mt-4 md:mb-1' : 'md:mt-6 md:mb-4'}`}
    >
      <div className="flex items-center gap-2 xs:gap-3 min-w-0 flex-1">
        {/* Hamburger — samo na mobilnom */}
        <button
          onClick={onOpenMenu}
          className="md:hidden p-2 -ml-0.5 text-gray-600 active:text-gray-900 rounded-lg active:bg-gray-100 transition-colors shrink-0"
          aria-label="Otvori meni"
        >
          <Menu size={22} />
        </button>
        <h1 className={`text-base font-semibold text-gray-900 truncate ${tihNaslov ? 'md:sr-only' : 'md:text-[2.125rem] md:font-bold md:tracking-[-0.025em] md:leading-[1.12] md:overflow-visible md:whitespace-normal'}`}>{sectionName}</h1>
      </div>

      <div className="flex items-center gap-1.5 xs:gap-2 shrink-0">
        <div ref={akcijeRef} className="contents" />
        {/* Poslovna jedinica: admin bira, radnik samo vidi svoju */}
        {establishments.length > 1 && (
          mozeBiratiJedinicu ? (
            <label className="flex items-center gap-1.5 text-sm">
              <Building2 size={16} className="text-gray-600 shrink-0 hidden xs:block" aria-hidden="true" />
              <span className="sr-only">Poslovna jedinica</span>
              <select
                value={aktivnaJedinicaId}
                onChange={(e) => setAktivnaJedinica(e.target.value)}
                className="h-10 pl-3 border border-border bg-white text-gray-900 font-medium rounded-xl text-sm max-w-[9.5rem] xs:max-w-[12rem] focus:outline-none focus:ring-2 focus:ring-focus"
              >
                {establishments.map((e) => (
                  <option key={e.id} value={e.id}>{e.kratki_naziv || e.naziv}</option>
                ))}
              </select>
            </label>
          ) : (
            <span className="inline-flex items-center gap-1.5 h-10 px-3 rounded-xl border border-border bg-white text-gray-900 text-sm font-medium max-w-[12rem] truncate">
              <Building2 size={15} className="text-gray-600 shrink-0" aria-hidden="true" />
              {aktivnaJedinica?.kratki_naziv || aktivnaJedinica?.naziv}
            </span>
          )
        )}

        <RadnoVrijemeDugme />
      </div>
    </header>
  );
}
