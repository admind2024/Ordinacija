import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { supabase, postaviKorisnikaZaLog } from '../lib/supabase';
import { loadSmsConfigFromDb } from '../lib/smsService';
import { loadReminderSettingsFromDb, setReminderSettings } from '../lib/reminderSettings';
import type { User, UserRole } from '../types';
import { KLINIKA } from '../lib/brend';
import { prijavaKarticom, prijavaLozinkom } from '../lib/pristup';

interface AuthContextType {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  /** Prijava karticom: UID koji je otkucao USB čitač. */
  signInKarticom: (uid: string) => Promise<{ error: string | null }>;
  signOut: () => Promise<void>;
  hasRole: (roles: UserRole | UserRole[]) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const LS_USER_KEY = 'moa_current_user';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  // Restore session from localStorage
  useEffect(() => {
    const saved = localStorage.getItem(LS_USER_KEY);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Sesija korisnika druge klinike (MOA / Doran) ne važi u ovoj aplikaciji.
        if (parsed?.klinika_id && parsed.klinika_id !== KLINIKA) throw new Error('druga klinika');
        postaviKorisnikaZaLog(parsed);
        setUser(parsed);
        // Ako je korisnik vec ulogovan, odmah povuci SMS config
        // i reminder settings iz Supabase — ne cekamo otvaranje stranica.
        void bootstrapUserConfig();
      } catch {
        localStorage.removeItem(LS_USER_KEY);
      }
    }
    setLoading(false);
  }, []);

  async function bootstrapUserConfig() {
    try {
      await loadSmsConfigFromDb();
      const rs = await loadReminderSettingsFromDb();
      if (rs) setReminderSettings(rs);
    } catch (e) {
      console.error('Greska pri ucitavanju SMS/reminder konfiguracije:', e);
    }
  }

  function zavrsiPrijavu(userData: User, nacin: string) {
    postaviKorisnikaZaLog(userData);
    setUser(userData);
    localStorage.setItem(LS_USER_KEY, JSON.stringify(userData));
    void supabase.rpc('zabiljezi_dogadjaj', { p_opis: `Prijava u aplikaciju (${nacin})`, p_tabela: 'prijava' });
    // Odmah nakon login-a povuci SMS config iz baze (kljucno za nove uredjaje)
    void bootstrapUserConfig();
  }

  // Šifru provjerava baza (lična šifra radnika; zajednička samo dok radnik nema ličnu).
  async function signIn(email: string, password: string) {
    const r = await prijavaLozinkom(email, password);
    if (!r.ok || !r.korisnik) return { error: r.greska || 'Prijava nije uspjela.' };
    zavrsiPrijavu(r.korisnik, 'email');
    return { error: null };
  }

  async function signInKarticom(uid: string) {
    const r = await prijavaKarticom(uid);
    if (!r.ok || !r.korisnik) return { error: r.greska || 'Prijava nije uspjela.' };
    zavrsiPrijavu(r.korisnik, 'kartica');
    return { error: null };
  }

  async function signOut() {
    await supabase.rpc('zabiljezi_dogadjaj', { p_opis: 'Odjava iz aplikacije', p_tabela: 'prijava' });
    postaviKorisnikaZaLog(null);
    setUser(null);
    localStorage.removeItem(LS_USER_KEY);
  }

  function hasRole(roles: UserRole | UserRole[]) {
    if (!user) return false;
    const roleArray = Array.isArray(roles) ? roles : [roles];
    return roleArray.includes(user.uloga);
  }

  return (
    <AuthContext.Provider value={{ user, loading, signIn, signInKarticom, signOut, hasRole }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth mora biti koristen unutar AuthProvider-a');
  }
  return context;
}
