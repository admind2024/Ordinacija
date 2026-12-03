import { createContext, useContext, useState, useCallback, useEffect, useMemo, useRef, Fragment, type ReactNode } from 'react';
import { addDays, addWeeks, addMonths, isWithinInterval, parseISO } from 'date-fns';
import type { Appointment, AppointmentStatus, Doctor, Room, Service, ServiceCategory, Material, Establishment } from '../types';
import { supabase, postaviJedinicuZaUpite } from '../lib/supabase';
import { useAuth } from './AuthContext';
import { isSmsConfigured, sendSms, stripDiacritics } from '../lib/smsService';
import { getMessage, loadTemplatesFromDb } from '../lib/messageTemplates';

const LS_JEDINICA = 'moa_aktivna_jedinica';

export type CalendarView = 'day' | 'week' | 'month' | 'agenda';
export type ColorSource = 'doctor' | 'status' | 'room';

export interface SmsLogEntry {
  id: string;
  patient: string;
  phone: string;
  text: string;
  status: 'sent' | 'failed';
  error?: string;
  datum: string;
  tip: 'potvrda' | 'podsjetnik' | 'otkazivanje' | 'potvrdjivanje' | 'anketa';
}

interface CalendarFilters {
  doctorIds: string[];
  roomIds: string[];
  colorSource: ColorSource;
}

interface CalendarContextType {
  selectedDate: Date;
  view: CalendarView;
  filters: CalendarFilters;
  appointments: Appointment[];
  doctors: Doctor[];
  rooms: Room[];
  services: Service[];
  serviceCategories: ServiceCategory[];
  materials: Material[];
  // Poslovne jedinice (MOA Podgorica, Bolnica...) i kratki naziv jedinice za prikaz
  establishments: Establishment[];
  jedinicaNaziv: (id?: string | null) => string;
  // Aktivna jedinica: radnik je vezan za svoju, admin je bira u zaglavlju.
  // appointments/doctors/rooms/services/serviceCategories su UVIJEK samo za aktivnu jedinicu.
  aktivnaJedinicaId: string;
  aktivnaJedinica: Establishment | null;
  mozeBiratiJedinicu: boolean;
  setAktivnaJedinica: (id: string) => void;
  // Sve jedinice zajedno — samo za istoriju pacijenta (karton je zajednicki).
  sviTermini: Appointment[];
  sviLjekari: Doctor[];
  sveOrdinacije: Room[];
  loading: boolean;

  setSelectedDate: (date: Date) => void;
  setView: (view: CalendarView) => void;
  goToToday: () => void;
  goForward: () => void;
  goBack: () => void;

  toggleDoctorFilter: (doctorId: string) => void;
  toggleRoomFilter: (roomId: string) => void;
  setColorSource: (source: ColorSource) => void;
  selectAllDoctors: () => void;
  deselectAllDoctors: () => void;

  createAppointment: (appointment: Omit<Appointment, 'id' | 'created_at'>) => Promise<Appointment | null>;
  updateAppointment: (id: string, updates: Partial<Appointment>) => void;
  deleteAppointment: (id: string) => Promise<{ success: boolean; error?: string }>;
  updateAppointmentStatus: (id: string, status: AppointmentStatus) => void;

  getFilteredAppointments: (start: Date, end: Date) => Appointment[];
  getAppointmentColor: (appointment: Appointment) => string;

  smsLog: SmsLogEntry[];
  addSmsLog: (entry: SmsLogEntry) => void;
  refreshSmsLog: () => Promise<void>;

  // Doctor CRUD
  createDoctor: (doctor: Omit<Doctor, 'id'>) => Promise<Doctor | null>;
  updateDoctor: (id: string, updates: Partial<Doctor>) => Promise<void>;
  deleteDoctor: (id: string) => Promise<void>;

  // Service CRUD
  createService: (service: Omit<Service, 'id'>) => Promise<Service | null>;
  updateService: (id: string, updates: Partial<Service>) => Promise<void>;
  deleteService: (id: string) => Promise<void>;

  // Material CRUD
  createMaterial: (material: Omit<Material, 'id'>) => Promise<Material | null>;
  updateMaterial: (id: string, updates: Partial<Material>) => Promise<void>;
  deleteMaterial: (id: string) => Promise<void>;

  // Service Category CRUD
  createServiceCategory: (cat: Omit<ServiceCategory, 'id'>) => Promise<ServiceCategory | null>;
  updateServiceCategory: (id: string, updates: Partial<ServiceCategory>) => Promise<void>;
  deleteServiceCategory: (id: string) => Promise<void>;

  refreshData: () => Promise<void>;
}

const CalendarContext = createContext<CalendarContextType | undefined>(undefined);

// Supabase vraća najviše 1000 redova po upitu — termine učitavamo u stranama da nijedan ne ispadne
// (Doran ima hiljade termina iz starog softvera; bez ovoga bi stizali samo najstariji).
const TERMIN_SELECT = '*, appointment_services(*), patient:patients(ime, prezime, telefon)';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function ucitajSveTermine(): Promise<{ data: any[] | null; error: unknown }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const svi: any[] = [];
  for (let od = 0; ; od += 1000) {
    const r = await supabase.from('appointments').select(TERMIN_SELECT)
      .order('pocetak', { ascending: true }).order('id', { ascending: true })
      .range(od, od + 999);
    if (r.error) return { data: od === 0 ? null : svi, error: r.error };
    svi.push(...(r.data || []));
    if (!r.data || r.data.length < 1000) break;
  }
  return { data: svi, error: null };
}

export function CalendarProvider({ children }: { children: ReactNode }) {
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [view, setView] = useState<CalendarView>('week');
  const [sviTermini, setAppointments] = useState<Appointment[]>([]);
  const [sviLjekari, setDoctors] = useState<Doctor[]>([]);
  const [sveOrdinacije, setRooms] = useState<Room[]>([]);
  const [sveUsluge, setServices] = useState<Service[]>([]);
  const [sviMaterijali, setMaterials] = useState<Material[]>([]);
  const [prvoUcitano, setPrvoUcitano] = useState(false);
  const [establishments, setEstablishments] = useState<Establishment[]>([]);
  const [sveKategorije, setServiceCategories] = useState<ServiceCategory[]>([]);
  const [smsLog, setSmsLog] = useState<SmsLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState<CalendarFilters>({
    doctorIds: [],
    roomIds: [],
    colorSource: 'doctor',
  });

  // ---------------- Poslovne jedinice ----------------
  // Radnik sa upisanom jedinicom vidi samo nju; korisnik bez jedinice (admin) bira aktivnu.
  const { user } = useAuth();
  const [izabranaJedinicaId, setIzabranaJedinicaId] = useState<string>(() => {
    try { return localStorage.getItem(LS_JEDINICA) || ''; } catch { return ''; }
  });
  const maticnaJedinicaId = establishments[0]?.id || '';
  const korisnikJedinicaId = user?.establishment_id || '';
  const mozeBiratiJedinicu = !korisnikJedinicaId;
  const aktivnaJedinicaId = korisnikJedinicaId
    || (establishments.some((e) => e.id === izabranaJedinicaId) ? izabranaJedinicaId : maticnaJedinicaId);
  const aktivnaJedinica = establishments.find((e) => e.id === aktivnaJedinicaId) || null;
  // Svi upiti ka tabelama po jedinici (naplata, dugovanja, lager...) dobijaju ovu jedinicu.
  // Postavlja se u toku rendera, prije nego sto se ekrani ispod montiraju i posalju upite.
  postaviJedinicuZaUpite(aktivnaJedinicaId);

  const setAktivnaJedinica = useCallback((id: string) => {
    setIzabranaJedinicaId(id);
    try { localStorage.setItem(LS_JEDINICA, id); } catch { /* bez pamcenja */ }
  }, []);

  // Zapis bez jedinice pripada maticnoj (prvoj) ustanovi.
  const uAktivnoj = useCallback(
    (x: { establishment_id?: string | null }) => (x.establishment_id || maticnaJedinicaId) === aktivnaJedinicaId,
    [maticnaJedinicaId, aktivnaJedinicaId],
  );
  const appointments = useMemo(() => sviTermini.filter(uAktivnoj), [sviTermini, uAktivnoj]);
  const doctors = useMemo(() => sviLjekari.filter(uAktivnoj), [sviLjekari, uAktivnoj]);
  const rooms = useMemo(() => sveOrdinacije.filter(uAktivnoj), [sveOrdinacije, uAktivnoj]);
  const services = useMemo(() => sveUsluge.filter(uAktivnoj), [sveUsluge, uAktivnoj]);
  const serviceCategories = useMemo(() => sveKategorije.filter(uAktivnoj), [sveKategorije, uAktivnoj]);
  const materials = useMemo(() => sviMaterijali.filter(uAktivnoj), [sviMaterijali, uAktivnoj]);

  // Kad se promijeni jedinica (ili njeno osoblje/ordinacije), filter kalendara pokriva sve iz te jedinice.
  useEffect(() => {
    setFilters((prev) => ({
      ...prev,
      doctorIds: doctors.map((d) => d.id),
      roomIds: rooms.map((r) => r.id),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aktivnaJedinicaId, doctors.length, rooms.length]);

  const fetchData = useCallback(async () => {
    setLoading(true);

    const [doctorsRes, roomsRes, servicesRes, categoriesRes, appointmentsRes, smsLogRes, materialsRes, establishmentsRes] = await Promise.all([
      supabase.from('doctors').select('*').eq('aktivan', true),
      supabase.from('rooms').select('*').eq('aktivan', true),
      supabase.from('services').select('*').eq('aktivan', true),
      supabase.from('service_categories').select('*').order('redoslijed'),
      ucitajSveTermine(),
      supabase.from('notifications').select('*').order('datum_slanja', { ascending: false }).limit(500),
      supabase.from('materials').select('*').eq('aktivan', true).order('naziv'),
      supabase.from('establishments').select('*').order('created_at', { ascending: true }),
    ]);

    // Stalan redoslijed (baza ga ne garantuje): prvo ljekari, pa ostalo osoblje, abecedno po imenu.
    const fetchedDoctors = ((doctorsRes.data || []) as Doctor[]).slice().sort((a, b) => {
      const dr = Number(b.titula === 'Dr') - Number(a.titula === 'Dr');
      if (dr !== 0) return dr;
      return `${a.ime} ${a.prezime}`.localeCompare(`${b.ime} ${b.prezime}`, undefined, { sensitivity: 'base' });
    });
    const fetchedRooms = (roomsRes.data || []) as Room[];

    setEstablishments((establishmentsRes.data || []) as Establishment[]);
    setDoctors(fetchedDoctors);
    setRooms(fetchedRooms);
    setServices((servicesRes.data || []).map((s: any) => ({
      ...s,
      cijena: Number(s.cijena) || 0,
    })) as Service[]);
    setServiceCategories((categoriesRes.data || []) as ServiceCategory[]);
    setMaterials((materialsRes.data || []) as Material[]);

    const aptsWithServices = (appointmentsRes.data || []).map((apt: any) => ({
      ...apt,
      services: (apt.appointment_services || []).map((s: any) => ({
        ...s,
        cijena: Number(s.cijena) || 0,
        popust: Number(s.popust) || 0,
        ukupno: Number(s.ukupno) || 0,
      })),
    }));
    setAppointments(aptsWithServices as Appointment[]);

    // SMS log from notifications table
    const smsEntries: SmsLogEntry[] = (smsLogRes.data || [])
      .filter((n: any) => n.kanal === 'sms')
      .map((n: any) => ({
        id: n.id,
        patient: n.patient_ime || n.patient_id || '',
        phone: n.patient_telefon || '',
        text: n.sadrzaj,
        status: n.status === 'sent' || n.status === 'delivered' ? 'sent' as const : 'failed' as const,
        error: n.error,
        datum: n.datum_slanja,
        tip: n.tip || 'potvrda',
      }));
    setSmsLog(smsEntries);

    // Set filters to include all doctors/rooms
    setFilters((prev) => ({
      ...prev,
      doctorIds: prev.doctorIds.length === 0 ? fetchedDoctors.map((d) => d.id) : prev.doctorIds,
      roomIds: prev.roomIds.length === 0 ? fetchedRooms.map((r) => r.id) : prev.roomIds,
    }));

    setLoading(false);
  }, []);

  useEffect(() => {
    fetchData().finally(() => setPrvoUcitano(true));
    // Osvjezi SMS sablone iz DB-a da SMS potvrde koriste aktuelne template-e
    loadTemplatesFromDb().catch(() => { /* fallback na localStorage/default */ });
  }, [fetchData]);

  // Promjena jedinice: ponovo ucitaj podatke (lager se cita po jedinici).
  const prethodnaJedinica = useRef('');
  useEffect(() => {
    if (!aktivnaJedinicaId) return;
    if (prethodnaJedinica.current && prethodnaJedinica.current !== aktivnaJedinicaId) fetchData();
    prethodnaJedinica.current = aktivnaJedinicaId;
  }, [aktivnaJedinicaId, fetchData]);

  // Auto-refresh appointments svakih 60s da se status (npr. 'potvrdjen' iz
  // javne /p/:token strane) azurira bez rucnog refresha. Pauzira kad je tab
  // sakriven da ne trosimo resurse.
  useEffect(() => {
    let cancelled = false;

    async function pollAppointments() {
      if (document.hidden) return;
      const { data } = await ucitajSveTermine();
      if (cancelled || !data) return;
      const mapped = data.map((apt: any) => ({
        ...apt,
        services: (apt.appointment_services || []).map((s: any) => ({
          ...s,
          cijena: Number(s.cijena) || 0,
          popust: Number(s.popust) || 0,
          ukupno: Number(s.ukupno) || 0,
        })),
      })) as Appointment[];
      setAppointments(mapped);
    }

    const intervalId = window.setInterval(pollAppointments, 60_000);
    const onVisible = () => { if (!document.hidden) pollAppointments(); };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const goToToday = useCallback(() => setSelectedDate(new Date()), []);

  const goForward = useCallback(() => {
    setSelectedDate((prev) => {
      switch (view) {
        case 'day': return addDays(prev, 1);
        case 'week': return addWeeks(prev, 1);
        case 'month': return addMonths(prev, 1);
        case 'agenda': return addWeeks(prev, 1);
      }
    });
  }, [view]);

  const goBack = useCallback(() => {
    setSelectedDate((prev) => {
      switch (view) {
        case 'day': return addDays(prev, -1);
        case 'week': return addWeeks(prev, -1);
        case 'month': return addMonths(prev, -1);
        case 'agenda': return addWeeks(prev, -1);
      }
    });
  }, [view]);

  const toggleDoctorFilter = useCallback((doctorId: string) => {
    setFilters((prev) => ({
      ...prev,
      doctorIds: prev.doctorIds.includes(doctorId)
        ? prev.doctorIds.filter((id) => id !== doctorId)
        : [...prev.doctorIds, doctorId],
    }));
  }, []);

  const toggleRoomFilter = useCallback((roomId: string) => {
    setFilters((prev) => ({
      ...prev,
      roomIds: prev.roomIds.includes(roomId)
        ? prev.roomIds.filter((id) => id !== roomId)
        : [...prev.roomIds, roomId],
    }));
  }, []);

  const setColorSource = useCallback((source: ColorSource) => {
    setFilters((prev) => ({ ...prev, colorSource: source }));
  }, []);

  const selectAllDoctors = useCallback(() => {
    setFilters((prev) => ({ ...prev, doctorIds: doctors.map((d) => d.id) }));
  }, [doctors]);

  const deselectAllDoctors = useCallback(() => {
    setFilters((prev) => ({ ...prev, doctorIds: [] }));
  }, []);

  const createAppointment = useCallback(async (appointment: Omit<Appointment, 'id' | 'created_at'>) => {
    const { services: aptServices, patient, doctor, room, payments, ...aptData } = appointment as any;

    const { data, error } = await supabase
      .from('appointments')
      .insert({ ...aptData, establishment_id: aktivnaJedinicaId || undefined })
      .select()
      .single();

    if (error) {
      console.error('Greska pri kreiranju termina:', error);
      return null;
    }

    // Insert appointment services
    if (aptServices && aptServices.length > 0) {
      const servicesWithAptId = aptServices.map((s: any) => ({
        appointment_id: data.id,
        service_id: s.service_id,
        naziv: s.naziv,
        cijena: s.cijena,
        kolicina: s.kolicina || 1,
        popust: s.popust || 0,
        ukupno: s.ukupno,
      }));

      const { error: svcError } = await supabase.from('appointment_services').insert(servicesWithAptId);
      if (svcError) console.error('Greska pri unosu usluga:', svcError);
    }

    // Ucitaj appointment sa relacijama (patient join) da bi Pregled i ostale stranice
    // odmah vidjele novog pacijenta bez hard refresh-a
    const { data: fullApt } = await supabase
      .from('appointments')
      .select('*, appointment_services(*), patient:patients(ime, prezime, telefon)')
      .eq('id', data.id)
      .single();

    const newApt = fullApt
      ? {
          ...fullApt,
          services: (fullApt.appointment_services || []).map((s: any) => ({
            ...s,
            cijena: Number(s.cijena) || 0,
            popust: Number(s.popust) || 0,
            ukupno: Number(s.ukupno) || 0,
            kolicina: Number(s.kolicina) || 1,
          })),
        } as Appointment
      : { ...data, services: aptServices || [] } as Appointment;

    setAppointments((prev) => [...prev, newApt]);

    // Posalji SMS potvrdu pacijentu (fire-and-forget)
    if (isSmsConfigured()) {
      (async () => {
        try {
          let patientInfo: any = patient;
          if (!patientInfo?.telefon) {
            const { data: pd } = await supabase
              .from('patients')
              .select('ime, prezime, telefon')
              .eq('id', aptData.patient_id)
              .maybeSingle();
            patientInfo = pd;
          }
          if (!patientInfo?.telefon) return;

          const imeIPrezime = `${patientInfo.ime ?? ''} ${patientInfo.prezime ?? ''}`.trim();

          // Dovuci doktora: prvo iz prosledjenog objekta, pa iz state liste,
          // pa kao fallback iz baze — da SMS uvijek ima ime ljekara
          let doctorInfo: any = doctor;
          if (!doctorInfo && aptData.doctor_id) {
            doctorInfo = doctors.find((d) => d.id === aptData.doctor_id);
          }
          if (!doctorInfo && aptData.doctor_id) {
            const { data: dd } = await supabase
              .from('doctors')
              .select('ime, prezime, titula')
              .eq('id', aptData.doctor_id)
              .maybeSingle();
            doctorInfo = dd;
          }
          const doctorName = doctorInfo
            ? `${doctorInfo.titula ?? ''} ${doctorInfo.ime ?? ''} ${doctorInfo.prezime ?? ''}`.trim()
            : undefined;

          const rawText = getMessage('potvrda', 'sms', { imeIPrezime, datum: aptData.pocetak, doctor: doctorName });
          const text = stripDiacritics(rawText);
          const result = await sendSms(patientInfo.telefon, text);

          await supabase.from('notifications').insert({
            patient_id: aptData.patient_id,
            appointment_id: data.id,
            kanal: 'sms',
            status: result.success ? 'sent' : 'failed',
            sadrzaj: text,
            tip: 'potvrda',
            error: result.error || null,
            patient_ime: stripDiacritics(imeIPrezime),
            patient_telefon: patientInfo.telefon,
            datum_slanja: new Date().toISOString(),
          });
        } catch (e) {
          console.error('SMS potvrda greska:', e);
        }
      })();
    }

    return newApt;
  }, []);

  const updateAppointment = useCallback(async (id: string, updates: Partial<Appointment>) => {
    const { services: aptServices, patient, doctor, room, payments, ...updateData } = updates as any;

    const { error } = await supabase
      .from('appointments')
      .update(updateData)
      .eq('id', id);

    if (error) {
      console.error('Greska pri azuriranju termina:', error);
      return;
    }

    // Update services if provided
    if (aptServices) {
      await supabase.from('appointment_services').delete().eq('appointment_id', id);
      if (aptServices.length > 0) {
        const servicesWithAptId = aptServices.map((s: any) => ({
          appointment_id: id,
          service_id: s.service_id,
          naziv: s.naziv,
          cijena: s.cijena,
          kolicina: s.kolicina || 1,
          popust: s.popust || 0,
          ukupno: s.ukupno,
        }));
        await supabase.from('appointment_services').insert(servicesWithAptId);
      }
    }

    setAppointments((prev) =>
      prev.map((apt) => (apt.id === id ? { ...apt, ...updates } : apt))
    );
  }, []);

  const deleteAppointment = useCallback(async (id: string) => {
    const { error } = await supabase
      .from('appointments')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Greska pri brisanju termina:', error);
      return { success: false, error: error.message };
    }

    setAppointments((prev) => prev.filter((apt) => apt.id !== id));
    return { success: true };
  }, []);

  const updateAppointmentStatus = useCallback(async (id: string, status: AppointmentStatus) => {
    const { error } = await supabase
      .from('appointments')
      .update({ status })
      .eq('id', id);

    if (error) {
      console.error('Greska pri azuriranju statusa:', error);
      return;
    }

    setAppointments((prev) =>
      prev.map((apt) => (apt.id === id ? { ...apt, status } : apt))
    );
  }, []);

  const addSmsLog = useCallback(async (entry: SmsLogEntry) => {
    // Save to notifications table
    await supabase.from('notifications').insert({
      patient_id: null,
      kanal: 'sms',
      status: entry.status === 'sent' ? 'sent' : 'failed',
      sadrzaj: entry.text,
      tip: entry.tip,
      error: entry.error,
    });

    setSmsLog((prev) => [entry, ...prev]);
  }, []);

  const refreshSmsLog = useCallback(async () => {
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('kanal', 'sms')
      .order('datum_slanja', { ascending: false })
      .limit(1000);

    const smsEntries: SmsLogEntry[] = (data || []).map((n: any) => ({
      id: n.id,
      patient: n.patient_ime || n.patient_id || '',
      phone: n.patient_telefon || '',
      text: n.sadrzaj,
      status: n.status === 'sent' || n.status === 'delivered' ? ('sent' as const) : ('failed' as const),
      error: n.error,
      datum: n.datum_slanja,
      tip: n.tip || 'potvrda',
    }));
    setSmsLog(smsEntries);
  }, []);

  const getFilteredAppointments = useCallback(
    (start: Date, end: Date) => {
      return appointments.filter((apt) => {
        const aptDate = parseISO(apt.pocetak);
        const inRange = isWithinInterval(aptDate, { start, end });
        const doctorMatch = filters.doctorIds.includes(apt.doctor_id);
        const roomMatch = filters.roomIds.includes(apt.room_id);
        return inRange && doctorMatch && roomMatch;
      });
    },
    [appointments, filters]
  );

  const getAppointmentColor = useCallback(
    (appointment: Appointment) => {
      const { colorSource } = filters;
      if (colorSource === 'doctor') {
        const doctor = doctors.find((d) => d.id === appointment.doctor_id);
        return doctor?.boja || '#6B7280';
      }
      if (colorSource === 'room') {
        const roomObj = rooms.find((r) => r.id === appointment.room_id);
        return roomObj?.boja || '#6B7280';
      }
      const statusColors: Record<string, string> = {
        zakazan: '#F97316',
        potvrdjen: '#22C55E',
        stigao: '#A855F7',
        u_toku: '#06B6D4',
        zavrsen: '#15803D',
        otkazan: '#EF4444',
        nije_dosao: '#9CA3AF',
      };
      return statusColors[appointment.status] || '#6B7280';
    },
    [filters, doctors, rooms]
  );

  // ===== Doctor CRUD =====
  const createDoctor = useCallback(async (doctor: Omit<Doctor, 'id'>) => {
    const { data, error } = await supabase.from('doctors').insert({ ...doctor, establishment_id: aktivnaJedinicaId || undefined }).select().single();
    if (error) { console.error('Greska pri kreiranju ljekara:', error); return null; }
    setDoctors((prev) => [...prev, data as Doctor]);
    return data as Doctor;
  }, []);

  const updateDoctor = useCallback(async (id: string, updates: Partial<Doctor>) => {
    const { error } = await supabase.from('doctors').update(updates).eq('id', id);
    if (error) { console.error('Greska pri azuriranju ljekara:', error); return; }
    setDoctors((prev) => prev.map((d) => (d.id === id ? { ...d, ...updates } : d)));
  }, []);

  const deleteDoctor = useCallback(async (id: string) => {
    const { error } = await supabase.from('doctors').update({ aktivan: false }).eq('id', id);
    if (error) { console.error('Greska pri brisanju ljekara:', error); return; }
    setDoctors((prev) => prev.filter((d) => d.id !== id));
  }, []);

  // ===== Service CRUD =====
  const createService = useCallback(async (service: Omit<Service, 'id'>) => {
    const { data, error } = await supabase.from('services').insert({ ...service, establishment_id: aktivnaJedinicaId || undefined }).select().single();
    if (error) { console.error('Greska pri kreiranju usluge:', error); return null; }
    const svc = { ...data, cijena: Number(data.cijena) || 0 } as Service;
    setServices((prev) => [...prev, svc]);
    return svc;
  }, []);

  const updateService = useCallback(async (id: string, updates: Partial<Service>) => {
    const { error } = await supabase.from('services').update(updates).eq('id', id);
    if (error) { console.error('Greska pri azuriranju usluge:', error); return; }
    setServices((prev) => prev.map((s) => (s.id === id ? { ...s, ...updates } : s)));
  }, []);

  const deleteService = useCallback(async (id: string) => {
    const { error } = await supabase.from('services').update({ aktivan: false }).eq('id', id);
    if (error) { console.error('Greska pri brisanju usluge:', error); return; }
    setServices((prev) => prev.filter((s) => s.id !== id));
  }, []);

  // ===== Material CRUD =====
  const createMaterial = useCallback(async (material: Omit<Material, 'id'>) => {
    const { data, error } = await supabase.from('materials').insert({ ...material, establishment_id: aktivnaJedinicaId || undefined }).select().single();
    if (error) { console.error('Greska pri kreiranju materijala:', error); return null; }
    setMaterials((prev) => [...prev, data as Material]);
    return data as Material;
  }, []);

  const updateMaterial = useCallback(async (id: string, updates: Partial<Material>) => {
    const { error } = await supabase.from('materials').update(updates).eq('id', id);
    if (error) { console.error('Greska pri azuriranju materijala:', error); return; }
    setMaterials((prev) => prev.map((m) => (m.id === id ? { ...m, ...updates } : m)));
  }, []);

  const deleteMaterial = useCallback(async (id: string) => {
    const { error } = await supabase.from('materials').update({ aktivan: false }).eq('id', id);
    if (error) { console.error('Greska pri brisanju materijala:', error); return; }
    setMaterials((prev) => prev.filter((m) => m.id !== id));
  }, []);

  // ===== Service Category CRUD =====
  const createServiceCategory = useCallback(async (cat: Omit<ServiceCategory, 'id'>) => {
    const { data, error } = await supabase.from('service_categories').insert({ ...cat, establishment_id: aktivnaJedinicaId || undefined }).select().single();
    if (error) { console.error('Greska pri kreiranju kategorije:', error); return null; }
    setServiceCategories((prev) => [...prev, data as ServiceCategory]);
    return data as ServiceCategory;
  }, []);

  const updateServiceCategory = useCallback(async (id: string, updates: Partial<ServiceCategory>) => {
    const { error } = await supabase.from('service_categories').update(updates).eq('id', id);
    if (error) { console.error('Greska pri azuriranju kategorije:', error); return; }
    setServiceCategories((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)));
  }, []);

  const deleteServiceCategory = useCallback(async (id: string) => {
    const { error } = await supabase.from('service_categories').delete().eq('id', id);
    if (error) { console.error('Greska pri brisanju kategorije:', error); return; }
    setServiceCategories((prev) => prev.filter((c) => c.id !== id));
  }, []);

  // Automatski SMS podsjetnici rade preko Supabase Edge Function
  // (send-reminders) + pg_cron, ne iz browsera.

  // Kratki naziv jedinice; zapis bez jedinice pripada prvoj (maticnoj) ustanovi.
  const jedinicaNaziv = useCallback((id?: string | null) => {
    const e = establishments.find((x) => x.id === id) || establishments[0];
    return e ? (e.kratki_naziv || e.naziv) : '';
  }, [establishments]);

  return (
    <CalendarContext.Provider
      value={{
        selectedDate, view, filters, appointments,
        doctors, rooms, services, serviceCategories, materials, establishments, jedinicaNaziv, loading,
        aktivnaJedinicaId, aktivnaJedinica, mozeBiratiJedinicu, setAktivnaJedinica,
        sviTermini, sviLjekari, sveOrdinacije,
        setSelectedDate, setView, goToToday, goForward, goBack,
        toggleDoctorFilter, toggleRoomFilter, setColorSource,
        selectAllDoctors, deselectAllDoctors,
        createAppointment, updateAppointment, deleteAppointment, updateAppointmentStatus,
        getFilteredAppointments, getAppointmentColor,
        smsLog, addSmsLog, refreshSmsLog,
        createDoctor, updateDoctor, deleteDoctor,
        createMaterial, updateMaterial, deleteMaterial,
        createService, updateService, deleteService,
        createServiceCategory, updateServiceCategory, deleteServiceCategory,
        refreshData: fetchData,
      }}
    >
      {/* Ekrani se montiraju tek kad je jedinica poznata i ponovo se ucitavaju kad se promijeni,
          da svaki njihov upit ide sa pravom jedinicom. */}
      {prvoUcitano ? (
        <Fragment key={aktivnaJedinicaId || 'bez-jedinice'}>{children}</Fragment>
      ) : (
        <div className="min-h-screen flex items-center justify-center text-sm text-gray-400" aria-busy="true">Učitavanje…</div>
      )}
    </CalendarContext.Provider>
  );
}

export function useCalendar() {
  const context = useContext(CalendarContext);
  if (!context) throw new Error('useCalendar mora biti koristen unutar CalendarProvider-a');
  return context;
}
