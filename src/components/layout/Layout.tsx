import { useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar, { navigation } from './Sidebar';
import Header from './Header';
import BottomNav from './BottomNav';
import { BREND } from '../../lib/brend';

export default function Layout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  // Mjesto u zaglavlju u koje stranica upisuje svoju glavnu radnju (npr. Novi termin na Pocetnoj)
  const [akcijeCilj, setAkcijeCilj] = useState<HTMLElement | null>(null);
  const location = useLocation();

  // Zatvori mobile drawer pri promjeni rute
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // Pronađi naziv trenutne sekcije
  const currentNav = navigation.find((n) =>
    n.path === '/'
      ? location.pathname === '/'
      : location.pathname.startsWith(n.path)
  );
  const sectionName = currentNav?.name || BREND.kratkiNaziv;

  return (
    <div className="min-h-screen bg-background">
      <Sidebar
        collapsed={collapsed}
        setCollapsed={setCollapsed}
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      {/* Main content — na mobilnom full-width, na desktopu offset za sidebar */}
      <div className={`motion-safe:transition-[margin] duration-300 ${collapsed ? 'md:ml-16' : 'md:ml-[232px]'}`}>
        <Header
          sectionName={sectionName}
          onOpenMenu={() => setMobileOpen(true)}
          tihNaslov={location.pathname === '/'}
          akcijeRef={setAkcijeCilj}
        />

        {/* Donji padding = BottomNav visina + safe-area na mobilnom; obicno na desktopu */}
        <main className="p-3 md:ps-[18px] md:pe-8 md:pt-0 pb-[calc(5rem+env(safe-area-inset-bottom))] md:pb-7">
          <Outlet context={{ akcijeCilj }} />
        </main>
      </div>

      <BottomNav />
    </div>
  );
}
