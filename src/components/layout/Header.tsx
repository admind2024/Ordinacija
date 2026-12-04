import { useAuth } from '../../contexts/AuthContext';
import { useCalendar } from '../../contexts/CalendarContext';
import { LogOut, User, Menu, PanelLeftClose, PanelLeftOpen, Building2 } from 'lucide-react';
import RadnoVrijemeDugme from './RadnoVrijemeDugme';
import { BREND } from '../../lib/brend';

interface HeaderProps {
  sectionName?: string;
  onOpenMenu?: () => void;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

export default function Header({ sectionName = BREND.kratkiNaziv, onOpenMenu, collapsed, onToggleCollapsed }: HeaderProps) {
  const { user, signOut } = useAuth();
  const { establishments, aktivnaJedinicaId, aktivnaJedinica, mozeBiratiJedinicu, setAktivnaJedinica } = useCalendar();

  if (!user) return null;

  const roleLabels: Record<string, string> = {
    admin: 'Administrator',
    menadzer: 'Menadžer',
    recepcija: 'Recepcija',
    ljekar: 'Ljekar',
    marketing: 'Marketing',
  };

  return (
    <header className="sticky top-0 z-20 h-14 md:h-16 bg-surface border-b border-border flex items-center justify-between gap-2 px-2 xs:px-3 md:px-6 safe-top safe-left safe-right">
      <div className="flex items-center gap-2 xs:gap-3 md:gap-4 min-w-0 flex-1">
        {/* Hamburger — samo na mobilnom */}
        <button
          onClick={onOpenMenu}
          className="md:hidden p-2 -ml-0.5 text-gray-600 active:text-gray-900 rounded-lg active:bg-gray-100 transition-colors shrink-0"
          aria-label="Otvori meni"
        >
          <Menu size={22} />
        </button>
        {/* Collapse toggle — samo desktop */}
        {onToggleCollapsed && (
          <button
            onClick={onToggleCollapsed}
            className="hidden md:inline-flex items-center justify-center w-9 h-9 text-gray-500 hover:text-gray-900 hover:bg-gray-100 rounded-lg transition-colors shrink-0"
            aria-label={collapsed ? 'Proširi meni' : 'Suzi meni'}
            title={collapsed ? 'Proširi meni' : 'Suzi meni'}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        )}
        <h1 className="text-sm xs:text-base md:text-lg font-semibold text-gray-900 truncate md:pl-1">{sectionName}</h1>
      </div>

      <div className="flex items-center gap-1 xs:gap-2 md:gap-4 shrink-0">
        {/* Poslovna jedinica: admin bira, radnik samo vidi svoju */}
        {establishments.length > 1 && (
          mozeBiratiJedinicu ? (
            <label className="flex items-center gap-1.5 text-sm">
              <Building2 size={16} className="text-accent-600 shrink-0 hidden xs:block" aria-hidden="true" />
              <span className="sr-only">Poslovna jedinica</span>
              <select
                value={aktivnaJedinicaId}
                onChange={(e) => setAktivnaJedinica(e.target.value)}
                className="py-1.5 pl-2.5 border border-accent-200 bg-accent-50 text-accent-900 font-medium rounded-lg text-sm max-w-[9.5rem] xs:max-w-[12rem] focus:outline-none focus:ring-2 focus:ring-accent-400"
              >
                {establishments.map((e) => (
                  <option key={e.id} value={e.id}>{e.kratki_naziv || e.naziv}</option>
                ))}
              </select>
            </label>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-accent-200 bg-accent-50 text-accent-900 text-sm font-medium max-w-[12rem] truncate">
              <Building2 size={15} className="text-accent-600 shrink-0" aria-hidden="true" />
              {aktivnaJedinica?.kratki_naziv || aktivnaJedinica?.naziv}
            </span>
          )
        )}

        <RadnoVrijemeDugme />

        {/* Desktop: puno ime + uloga */}
        <div className="hidden md:flex items-center gap-2 text-sm">
          <div className="w-8 h-8 bg-primary-100 text-primary-700 rounded-full flex items-center justify-center">
            <User size={16} />
          </div>
          <div className="text-right">
            <p className="font-medium text-gray-900">{user.ime} {user.prezime}</p>
            <p className="text-xs text-gray-500">{roleLabels[user.uloga] || user.uloga}</p>
          </div>
        </div>

        {/* Mobile: samo inicijali */}
        <div className="md:hidden w-8 h-8 bg-primary-100 text-primary-700 rounded-full flex items-center justify-center text-xs font-semibold">
          {user.ime?.charAt(0)}{user.prezime?.charAt(0)}
        </div>

        <button
          onClick={signOut}
          className="p-2 text-gray-500 hover:text-danger rounded-lg hover:bg-gray-100 transition-colors"
          title="Odjavi se"
          aria-label="Odjavi se"
        >
          <LogOut size={18} />
        </button>
      </div>
    </header>
  );
}
