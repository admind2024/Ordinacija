import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowLeft, Building2, Clock, Copy, DatabaseBackup, FileText, History, PieChart, ReceiptText, Truck, UserCog, X, type LucideIcon } from 'lucide-react';
import Header from '../layout/Header';
import { useAuth } from '../../contexts/AuthContext';
import type { UserRole } from '../../types';
import { BREND } from '../../lib/brend';

// Backoffice je poseban dio aplikacije za administraciju i finansije:
// nabavka i troškovi (ulazne fakture, dobavljači...) i kontrola (log akcija, izvoz, duplikati...).
// Ima svoj meni; glavni meni ordinacije ovdje se ne prikazuje.

interface StavkaMenija {
  naziv: string;
  putanja: string;
  ikona: LucideIcon;
  uloge: UserRole[];
}

interface GrupaMenija {
  naziv: string;
  stavke: StavkaMenija[];
}

const backofficeMeni: GrupaMenija[] = [
  {
    naziv: 'Prodaja',
    stavke: [
      { naziv: 'Fakture', putanja: '/backoffice/fakture', ikona: ReceiptText, uloge: ['admin', 'menadzer'] },
      { naziv: 'Pravna lica', putanja: '/backoffice/pravna-lica', ikona: Building2, uloge: ['admin', 'menadzer'] },
    ],
  },
  {
    naziv: 'Nabavka i troškovi',
    stavke: [
      { naziv: 'Troškovi i zarada', putanja: '/backoffice/troskovi', ikona: PieChart, uloge: ['admin', 'menadzer'] },
      { naziv: 'Ulazne fakture', putanja: '/backoffice/ulazne-fakture', ikona: FileText, uloge: ['admin', 'menadzer'] },
      { naziv: 'Dobavljači', putanja: '/backoffice/dobavljaci', ikona: Truck, uloge: ['admin', 'menadzer'] },
    ],
  },
  {
    naziv: 'Kontrola',
    stavke: [
      { naziv: 'Korisnici', putanja: '/backoffice/korisnici', ikona: UserCog, uloge: ['admin'] },
      { naziv: 'Radno vrijeme', putanja: '/backoffice/radno-vrijeme', ikona: Clock, uloge: ['admin', 'menadzer'] },
      { naziv: 'Korisničke akcije', putanja: '/backoffice/akcije', ikona: History, uloge: ['admin', 'menadzer'] },
      { naziv: 'Duplikati pacijenata', putanja: '/backoffice/duplikati', ikona: Copy, uloge: ['admin', 'menadzer'] },
      { naziv: 'Izvoz podataka', putanja: '/backoffice/izvoz', ikona: DatabaseBackup, uloge: ['admin'] },
    ],
  },
];

export default function BackofficeLayout() {
  const { user } = useAuth();
  const [mobilniOtvoren, setMobilniOtvoren] = useState(false);
  const [akcijeCilj, setAkcijeCilj] = useState<HTMLElement | null>(null);
  const location = useLocation();

  useEffect(() => {
    setMobilniOtvoren(false);
  }, [location.pathname]);

  const sveStavke = backofficeMeni.flatMap((g) => g.stavke);
  const trenutna = sveStavke.find((s) => location.pathname.startsWith(s.putanja));

  return (
    <div className="min-h-screen bg-background">
      {mobilniOtvoren && (
        <div
          onClick={() => setMobilniOtvoren(false)}
          className="md:hidden fixed inset-0 z-40 bg-black/50 backdrop-blur-sm"
          aria-hidden="true"
        />
      )}

      {/* Meni stoji na podlozi stranice, kao glavni meni; na telefonu je fioka sa sjenkom */}
      <aside
        className={`print:hidden fixed left-0 top-0 h-full w-[85vw] max-w-[280px] md:w-[232px] bg-background text-gray-900 z-50 flex flex-col
          max-md:shadow-xl motion-safe:transition-transform duration-300 safe-top safe-bottom
          ${mobilniOtvoren ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}
        aria-label="Backoffice meni"
      >
        <div className="flex items-center justify-between gap-2 shrink-0 pt-5 pb-3 ps-6 pe-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <img src={BREND.logo} alt="" className="h-7 w-7 object-contain shrink-0" />
            <div className="min-w-0 leading-tight">
              <p className="text-base font-semibold tracking-tight truncate">Backoffice</p>
              <p className="text-xs text-gray-600 truncate">{BREND.kratkiNaziv}</p>
            </div>
          </div>
          <button
            onClick={() => setMobilniOtvoren(false)}
            className="md:hidden p-2 -me-2 text-gray-600 hover:text-gray-900 rounded-lg"
            aria-label="Zatvori meni"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <div className="px-3.5 pb-1">
          <NavLink
            to="/"
            className="flex items-center gap-2.5 h-11 md:h-9 px-2.5 rounded-[10px] text-[13.5px] font-medium text-gray-900 bg-white border border-border hover:bg-gray-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <ArrowLeft size={17} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
            Nazad u ordinaciju
          </NavLink>
        </div>

        <nav className="flex-1 overflow-y-auto overscroll-contain px-3.5 pb-3" aria-label="Backoffice">
          {backofficeMeni.map((grupa) => {
            const vidljive = grupa.stavke.filter((s) => user && s.uloge.includes(user.uloga));
            if (!vidljive.length) return null;
            return (
              <div key={grupa.naziv}>
                <p className="px-2.5 pt-3 pb-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600">{grupa.naziv}</p>
                <ul className="flex flex-col gap-px" aria-label={grupa.naziv}>
                  {vidljive.map((s) => (
                    <li key={s.putanja}>
                      <NavLink
                        to={s.putanja}
                        className={({ isActive }) =>
                          `flex items-center gap-2.5 h-11 md:h-8 px-2.5 rounded-[10px] text-[13.5px] transition-colors
                          focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                            isActive ? 'bg-border/70 text-gray-900 font-semibold' : 'text-gray-600 hover:bg-border/40 hover:text-gray-900'
                          }`
                        }
                      >
                        <s.ikona size={17} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
                        <span className="truncate">{s.naziv}</span>
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </nav>
      </aside>

      <div className="md:ml-[232px] print:ml-0">
        <div className="print:hidden">
        <Header sectionName={trenutna?.naziv || 'Backoffice'} onOpenMenu={() => setMobilniOtvoren(true)} akcijeRef={setAkcijeCilj} />
        </div>
        <main className="p-3 md:ps-[18px] md:pe-8 md:pt-0 pb-[calc(2rem+env(safe-area-inset-bottom))] md:pb-7 print:p-0">
          <Outlet context={{ akcijeCilj }} />
        </main>
      </div>
    </div>
  );
}
