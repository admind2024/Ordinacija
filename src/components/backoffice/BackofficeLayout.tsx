import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { ArrowLeft, Clock, Copy, DatabaseBackup, FileText, History, PieChart, Truck, X, type LucideIcon } from 'lucide-react';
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

      <aside
        className={`print:hidden fixed left-0 top-0 h-full w-[85vw] max-w-[280px] md:w-60 bg-sidebar text-white z-50 flex flex-col
          motion-safe:transition-transform duration-300 safe-top safe-bottom
          ${mobilniOtvoren ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}`}
        aria-label="Backoffice meni"
      >
        <div className="h-16 px-4 flex items-center justify-between gap-3 border-b border-white/10 shrink-0">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-[0.14em] text-white/55">{BREND.kratkiNaziv}</p>
            <p className="font-semibold text-sm truncate">Backoffice</p>
          </div>
          <button
            onClick={() => setMobilniOtvoren(false)}
            className="md:hidden p-2 -mr-2 text-white/70 hover:text-white"
            aria-label="Zatvori meni"
          >
            <X size={20} />
          </button>
        </div>

        <div className="px-2 pt-3">
          <NavLink
            to="/"
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm text-gray-300 hover:bg-sidebar-hover hover:text-white transition-colors"
          >
            <ArrowLeft size={18} className="shrink-0" />
            Nazad u ordinaciju
          </NavLink>
        </div>

        <nav className="flex-1 overflow-y-auto py-3">
          {backofficeMeni.map((grupa) => {
            const vidljive = grupa.stavke.filter((s) => user && s.uloge.includes(user.uloga));
            if (!vidljive.length) return null;
            return (
              <div key={grupa.naziv} className="px-2 mb-5">
                <p className="px-3 mb-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-white/45">{grupa.naziv}</p>
                <ul className="space-y-1">
                  {vidljive.map((s) => (
                    <li key={s.putanja}>
                      <NavLink
                        to={s.putanja}
                        className={({ isActive }) =>
                          `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm transition-colors ${
                            isActive ? 'bg-primary-700 text-white' : 'text-gray-300 hover:bg-sidebar-hover hover:text-white'
                          }`
                        }
                      >
                        <s.ikona size={18} className="shrink-0" />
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

      <div className="md:ml-60 print:ml-0">
        <div className="print:hidden">
        <Header sectionName={`Backoffice · ${trenutna?.naziv || ''}`.replace(/ · $/, '')} onOpenMenu={() => setMobilniOtvoren(true)} />
        </div>
        <main className="p-3 md:p-6 pb-[calc(2rem+env(safe-area-inset-bottom))]">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
