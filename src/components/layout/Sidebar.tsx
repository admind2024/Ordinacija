import { useState } from 'react';
import { NavLink, matchPath, useLocation } from 'react-router-dom';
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
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronDown,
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

const ULOGE: Record<string, string> = {
  admin: 'Administrator',
  menadzer: 'Menadžer',
  recepcija: 'Recepcija',
  ljekar: 'Ljekar',
  marketing: 'Marketing',
};

// Cjeline koje je korisnik uvukao pamte se u pregledaču, pa meni ostaje kako ga je ostavio.
const KLJUC_ZATVORENIH = 'meni-zatvorene-grupe';

function procitajZatvorene(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KLJUC_ZATVORENIH) || '[]');
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export default function Sidebar({ collapsed, setCollapsed, mobileOpen, onMobileClose }: SidebarProps) {
  const { user, signOut } = useAuth();
  const { pathname } = useLocation();
  const [zatvorene, setZatvorene] = useState<string[]>(procitajZatvorene);

  function prebaci(naziv: string) {
    setZatvorene((prije) => {
      const nove = prije.includes(naziv) ? prije.filter((x) => x !== naziv) : [...prije, naziv];
      try { localStorage.setItem(KLJUC_ZATVORENIH, JSON.stringify(nove)); } catch { /* privatni režim */ }
      return nove;
    });
  }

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

  const skriveno = collapsed ? 'md:hidden' : '';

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

      {/* Meni stoji na podlozi stranice, bez svoje boje; na mobilnom je fioka sa sjenkom */}
      <aside
        className={`
          fixed left-0 top-0 h-full bg-background text-gray-900 z-50 flex flex-col motion-safe:transition-transform duration-300 safe-top safe-bottom
          max-md:shadow-xl
          ${collapsed ? 'md:w-16' : 'md:w-[232px]'}
          w-[85vw] max-w-[280px]
          ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
        `}
      >
        {/* Logo + mobile close */}
        <div className={`flex items-center justify-between gap-2 shrink-0 pt-5 pb-4 ${collapsed ? 'ps-6 pe-3.5 md:px-0 md:flex-col md:justify-center md:gap-3' : 'ps-6 pe-3.5'}`}>
          <div className="flex items-center gap-2.5 min-w-0">
            <img src={BREND.logo} alt="" className="h-7 w-7 object-contain shrink-0" />
            <span className={`text-base font-semibold tracking-tight truncate ${skriveno}`}>{BREND.kratkiNaziv}</span>
          </div>
          <button
            onClick={onMobileClose}
            className="md:hidden p-2 -me-2 text-gray-600 hover:text-gray-900 rounded-lg"
            aria-label="Zatvori meni"
          >
            <X size={20} />
          </button>
          <button
            onClick={() => setCollapsed(!collapsed)}
            className="hidden md:inline-flex items-center justify-center w-8 h-8 shrink-0 rounded-[10px] text-gray-600 transition-colors hover:bg-border/50 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
            aria-label={collapsed ? 'Proširi meni' : 'Suzi meni'}
            title={collapsed ? 'Proširi meni' : 'Suzi meni'}
          >
            {collapsed ? <PanelLeftOpen size={17} aria-hidden="true" /> : <PanelLeftClose size={17} aria-hidden="true" />}
          </button>
        </div>

        {/* Navigacija */}
        <nav className={`flex-1 pb-2 overflow-y-auto overscroll-contain ${collapsed ? 'px-3.5 md:px-2' : 'px-3.5'}`} aria-label="Glavni meni">
          {grupe.map((g) => {
            const zatvorena = !!g.naziv && zatvorene.includes(g.naziv);
            const imaAktivnu = g.stavke.some((i) => matchPath({ path: i.path, end: i.path === '/' }, pathname));
            const idListe = `meni-grupa-${g.naziv || 'pocetna'}`;
            return (
            <div key={g.naziv || 'pocetna'}>
              {g.naziv && (
                <>
                  {/* Naslov cjeline je dugme: klik uvlači ili izvlači njene stavke */}
                  <button
                    type="button"
                    onClick={() => prebaci(g.naziv)}
                    aria-expanded={!zatvorena}
                    aria-controls={idListe}
                    className={`group w-full flex items-center gap-1.5 mt-2 px-2.5 h-10 md:h-8 rounded-lg text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600 transition-colors hover:text-gray-900 hover:bg-border/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${skriveno}`}
                  >
                    <span className="truncate">{g.naziv}</span>
                    {zatvorena && imaAktivnu && (
                      <>
                        <span className="w-1.5 h-1.5 rounded-full bg-primary-700 shrink-0" aria-hidden="true" title="Otvorena stranica je u ovoj cjelini" />
                        <span className="sr-only">, ovdje je otvorena stranica</span>
                      </>
                    )}
                    <ChevronDown
                      size={14}
                      strokeWidth={2}
                      aria-hidden="true"
                      className={`ms-auto shrink-0 text-gray-500 group-hover:text-gray-900 motion-safe:transition-transform duration-200 ${zatvorena ? '-rotate-90' : ''}`}
                    />
                  </button>
                  {/* Skupljen meni: umjesto naslova tanka linija razdvaja cjeline */}
                  <div className={`hidden mx-2 my-2 border-t border-border ${collapsed ? 'md:block' : ''}`} aria-hidden="true" />
                </>
              )}
              {/* U uskom meniju (samo ikone) sve stavke ostaju vidljive */}
              <ul
                id={idListe}
                className={`${zatvorena ? `hidden ${collapsed ? 'md:flex' : ''}` : 'flex'} flex-col gap-px`}
                aria-label={g.naziv || undefined}
              >
                {g.stavke.map((item) => (
                  <li key={item.path}>
                    <NavLink
                      to={item.path}
                      end={item.path === '/'}
                      onClick={onMobileClose}
                      className={({ isActive }) =>
                        `flex items-center gap-2.5 h-11 md:h-8 px-2.5 rounded-[10px] text-[13.5px] transition-colors
                        focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                        ${collapsed ? 'md:justify-center md:px-0 md:h-9' : ''}
                        ${isActive
                          ? 'bg-border/70 text-gray-900 font-semibold'
                          : 'text-gray-600 hover:bg-border/40 hover:text-gray-900'
                        }`
                      }
                      title={collapsed ? item.name : undefined}
                    >
                      <item.icon size={17} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
                      <span className={skriveno}>{item.name}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
            );
          })}
        </nav>

        {/* Prijavljeni korisnik i odjava */}
        {user && (
          <div className={`shrink-0 pb-4 pt-2 ${collapsed ? 'px-3.5 md:px-2' : 'px-3.5'}`}>
            <div className={`flex items-center gap-2.5 rounded-[14px] bg-white border border-border p-2.5 ${collapsed ? 'md:flex-col md:p-1.5 md:gap-1' : ''}`}>
              <span aria-hidden="true" className="w-8 h-8 rounded-full shrink-0 bg-primary-100 text-primary-800 flex items-center justify-center text-xs font-semibold">
                {user.ime?.charAt(0)}{user.prezime?.charAt(0)}
              </span>
              <div className={`min-w-0 flex-1 leading-tight ${skriveno}`}>
                <p className="text-[13.5px] font-semibold text-gray-900 truncate">{user.ime} {user.prezime}</p>
                <p className="text-xs text-gray-600 truncate">{ULOGE[user.uloga] || user.uloga}</p>
              </div>
              <button
                onClick={signOut}
                className="w-8 h-8 shrink-0 inline-flex items-center justify-center rounded-lg text-gray-600 transition-colors hover:bg-gray-100 hover:text-danger focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                title="Odjavi se"
                aria-label="Odjavi se"
              >
                <LogOut size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </aside>
    </>
  );
}
