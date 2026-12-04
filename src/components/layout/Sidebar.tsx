import { NavLink } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import {
  CalendarDays,
  Users,
  CreditCard,
  BarChart3,
  Stethoscope,
  Settings,
  Megaphone,
  ClipboardCheck,
  Wallet,
  LayoutDashboard,
  Package,
  Building2,
  ClipboardList,
  ListOrdered,
  CalendarClock,
  CalendarRange,
  StickyNote,
  Ticket,
  Briefcase,
  X,
} from 'lucide-react';
import { BREND } from '../../lib/brend';

// Redoslijed prati cjeline: svakodnevni rad s pacijentima, pa novac, organizacija, marketing i uprava.
// `grupa` je naslov cjeline u meniju; prazna grupa (Početna) stoji bez naslova.
export const navigation = [
  { name: 'Početna', path: '/', icon: LayoutDashboard, grupa: '', roles: ['admin', 'menadzer', 'recepcija', 'ljekar'] },
  { name: 'Kalendar', path: '/kalendar', icon: CalendarDays, grupa: 'Ordinacija', roles: ['admin', 'menadzer', 'recepcija', 'ljekar'] },
  { name: 'Termini', path: '/termini', icon: CalendarRange, grupa: 'Ordinacija', roles: ['admin', 'menadzer', 'recepcija'] },
  { name: 'Pacijenti', path: '/pacijenti', icon: Users, grupa: 'Ordinacija', roles: ['admin', 'menadzer', 'recepcija', 'ljekar'] },
  { name: 'Pregled', path: '/pregled', icon: ClipboardList, grupa: 'Ordinacija', roles: ['admin', 'menadzer', 'ljekar'] },
  { name: 'Naplata', path: '/naplata', icon: CreditCard, grupa: 'Finansije', roles: ['admin', 'menadzer', 'recepcija'] },
  { name: 'Cjenovnik', path: '/cjenovnik', icon: ListOrdered, grupa: 'Finansije', roles: ['admin', 'menadzer'] },
  { name: 'Vaučeri', path: '/vauceri', icon: Ticket, grupa: 'Finansije', roles: ['admin', 'menadzer', 'recepcija'] },
  { name: 'Dugovanja', path: '/dugovanja', icon: Wallet, grupa: 'Finansije', roles: ['admin', 'menadzer', 'recepcija'] },
  { name: 'Izvještaji', path: '/izvjestaji', icon: BarChart3, grupa: 'Finansije', roles: ['admin', 'menadzer'] },
  { name: 'Raspored', path: '/raspored', icon: CalendarClock, grupa: 'Organizacija', roles: ['admin', 'menadzer', 'recepcija'] },
  { name: 'Osoblje', path: '/ljekari', icon: Stethoscope, grupa: 'Organizacija', roles: ['admin', 'menadzer'] },
  { name: 'Materijali', path: '/materijali', icon: Package, grupa: 'Organizacija', roles: ['admin', 'menadzer', 'ljekar'] },
  { name: 'Oglasna tabla', path: '/oglasna-tabla', icon: StickyNote, grupa: 'Organizacija', roles: ['admin', 'menadzer', 'recepcija', 'ljekar', 'marketing'] },
  { name: 'Ankete', path: '/ankete', icon: ClipboardCheck, grupa: 'Komunikacija', roles: ['admin', 'menadzer', 'recepcija'] },
  { name: 'Marketing', path: '/marketing', icon: Megaphone, grupa: 'Komunikacija', roles: ['admin', 'menadzer', 'marketing'] },
  { name: 'Backoffice', path: '/backoffice', icon: Briefcase, grupa: 'Uprava', roles: ['admin', 'menadzer'] },
  { name: 'Ustanova', path: '/ustanova', icon: Building2, grupa: 'Uprava', roles: ['admin'] },
  { name: 'Podešavanja', path: '/podesavanja', icon: Settings, grupa: 'Uprava', roles: ['admin'] },
];

interface SidebarProps {
  collapsed: boolean;
  setCollapsed: (v: boolean) => void;
  mobileOpen: boolean;
  onMobileClose: () => void;
}

export default function Sidebar({ collapsed, mobileOpen, onMobileClose }: SidebarProps) {
  const { user } = useAuth();

  const visibleNav = navigation.filter(
    (item) => user && item.roles.includes(user.uloga)
  );

  // Stavke po cjelinama, redom kojim su navedene; cjelina bez vidljivih stavki se ne prikazuje.
  const grupe: { naziv: string; stavke: typeof visibleNav }[] = [];
  for (const item of visibleNav) {
    const g = grupe.find((x) => x.naziv === item.grupa);
    if (g) g.stavke.push(item);
    else grupe.push({ naziv: item.grupa, stavke: [item] });
  }

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          onClick={onMobileClose}
          className="md:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-sm transition-opacity"
          aria-hidden="true"
        />
      )}

      <aside
        className={`
          fixed left-0 top-0 h-full bg-sidebar text-white z-50 flex flex-col motion-safe:transition-transform duration-300 safe-top safe-bottom
          ${collapsed ? 'md:w-16' : 'md:w-60'}
          w-[85vw] max-w-[280px]
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        `}
      >
        {/* Logo + mobile close */}
        <div className={`flex items-center h-16 border-b border-white/10 shrink-0 ${collapsed ? 'md:justify-center md:px-2' : 'px-4'} justify-between gap-3 px-4`}>
          <div className={`flex items-center ${collapsed ? 'md:gap-0' : 'gap-3'} gap-3 min-w-0`}>
            <img
              src={BREND.logoMeni}
              alt={BREND.kratkiNaziv}
              className={`object-contain shrink-0 ${collapsed ? 'md:h-9' : 'h-11'} h-11`}
            />
            <span className={`font-semibold text-sm truncate ${collapsed ? 'md:hidden' : ''}`}>{BREND.kratkiNaziv}</span>
          </div>
          {/* Mobile close button */}
          <button
            onClick={onMobileClose}
            className="md:hidden p-2 -mr-2 text-white/70 hover:text-white"
            aria-label="Zatvori meni"
          >
            <X size={20} />
          </button>
        </div>

        {/* Navigacija */}
        <nav className="flex-1 py-4 overflow-y-auto overscroll-contain" aria-label="Glavni meni">
          {grupe.map((g, i) => (
            <div key={g.naziv || 'pocetna'} className={i > 0 ? 'mt-4' : ''}>
              {g.naziv && (
                <>
                  <p className={`px-5 mb-1.5 text-xs font-medium uppercase tracking-[0.12em] text-white/60 ${collapsed ? 'md:hidden' : ''}`}>
                    {g.naziv}
                  </p>
                  {/* Skupljen meni: umjesto naslova tanka linija razdvaja cjeline */}
                  <div className={`hidden mx-3 mb-2 border-t border-white/15 ${collapsed ? 'md:block' : ''}`} aria-hidden="true" />
                </>
              )}
              <ul className="space-y-1 px-2" aria-label={g.naziv || undefined}>
                {g.stavke.map((item) => (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      end={item.path === '/'}
                      onClick={onMobileClose}
                      className={({ isActive }) =>
                        `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors
                        ${isActive
                          ? 'bg-primary-700 text-white'
                          : 'text-gray-300 hover:bg-sidebar-hover hover:text-white'
                        }`
                      }
                      title={collapsed ? item.name : undefined}
                    >
                      <item.icon size={20} className="shrink-0" />
                      <span className={collapsed ? 'md:hidden' : ''}>{item.name}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

      </aside>
    </>
  );
}
