import { useMemo, useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { format, parseISO, startOfWeek, addDays, isSameDay } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import { Printer, CheckCircle, XCircle, Receipt, AlertTriangle, Tag, Plus, ArrowUpRight, ChevronDown, ChevronRight } from 'lucide-react';
import Button from '../components/ui/Button';
import Modal from '../components/ui/Modal';
import { openPrintReport, type FiscalPrintData } from '../components/examinations/PrintReport';
import { fiscalizeInvoice, loadTeconioCertificate, loadFiscalConfig, type FiscalItem, type FiscalResult } from '../lib/fiscalService';
import { usePrinter } from '../contexts/PrinterContext';
import { napraviFiskalniRacun } from '../lib/escpos';
import { useCalendar } from '../contexts/CalendarContext';
import { usePatients } from '../contexts/PatientsContext';
import { supabase } from '../lib/supabase';
import { APPOINTMENT_STATUS_LABELS } from '../types';
import type { Vaucer, AppointmentStatus } from '../types';
import { useAuth } from '../contexts/AuthContext';
import { iskoristiVaucer } from '../lib/payments';
import VoucherField from '../components/billing/VoucherField';
import type { Examination, Patient, Doctor, Establishment } from '../types';
import { BREND, VALUTA, SIMBOL, iznos, iznosSaKodom } from '../lib/brend';
import { loadZdravlje } from '../lib/karton';
import { predloziGrupe } from '../lib/zoneTretmana';
import { SlikaRegije } from '../components/examinations/ZoneTretmana';
import { navigation } from '../components/layout/Sidebar';
import { obavijesti } from '../components/ui/dijalozi';

type FiskalSaUplatom = FiscalResult & { datum?: string; kartica?: boolean };

/** Stavke za fiskalizaciju — iste za slanje u CIS i za štampu računa. */
function stavkeZaFiskal(exam: { appointmentServices?: any[] }): FiscalItem[] {
  return (exam.appointmentServices || []).map((svc: any) => ({
    name: svc.naziv,
    unit: 'kom',
    quantity: Number(svc.kolicina) || 1,
    unitPriceWithVAT: Number(svc.ukupno) / (Number(svc.kolicina) || 1),
    vatRate: 21,
  }));
}

function isLocalToday(isoStr: string): boolean {
  const d = new Date(isoStr);
  const now = new Date();
  return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
}

export default function Dashboard() {
  const { appointments, doctors, aktivnaJedinica, services, serviceCategories } = useCalendar();
  // Podaci ustanove na racunima/stampi = aktivna poslovna jedinica
  useEffect(() => { if (aktivnaJedinica) setEstablishment(aktivnaJedinica); }, [aktivnaJedinica]);
  const { patients } = usePatients();

  const todayAppointments = useMemo(
    () => appointments
      .filter((a) => isLocalToday(a.pocetak))
      .sort((a, b) => new Date(a.pocetak).getTime() - new Date(b.pocetak).getTime()),
    [appointments]
  );

  // Prihod: iz danasnih zavrsenih termina + iz zavrsenih pregleda danas
  const todayCompletedApts = useMemo(
    () => todayAppointments.filter((a) => a.status === 'zavrsen'),
    [todayAppointments]
  );

  const todayRevenue = useMemo(
    () => todayCompletedApts.reduce((sum, a) => sum + (a.services?.reduce((s, svc) => s + svc.ukupno, 0) || 0), 0),
    [todayCompletedApts]
  );

  const realizationRate = useMemo(() => {
    const total = todayAppointments.length;
    const completed = todayCompletedApts.length;
    return total > 0 ? ((completed / total) * 100).toFixed(0) : '0';
  }, [todayAppointments, todayCompletedApts]);

  // Zavrseni pregledi danas — za sestre
  type ExamWithDetails = Examination & { patient?: Patient; doctor?: Doctor; appointmentServices?: any[]; appointmentTotal?: number };
  const [todayExams, setTodayExams] = useState<ExamWithDetails[]>([]);
  const [establishment, setEstablishment] = useState<Establishment | null>(null);
  const [viewExam, setViewExam] = useState<ExamWithDetails | null>(null);

  useEffect(() => {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    supabase.from('examinations')
      .select('*')
      .eq('status', 'zavrsen')
      .gte('datum', todayStr)
      .lte('datum', todayStr)
      .order('updated_at', { ascending: false })
      .then(async ({ data }) => {
        if (!data) return;
        const enriched = await Promise.all(data.map(async (exam: any) => {
          let aptServices: any[] = [];
          let aptTotal = 0;
          if (exam.appointment_id) {
            const { data: svcData } = await supabase
              .from('appointment_services')
              .select('*')
              .eq('appointment_id', exam.appointment_id);
            aptServices = (svcData || []).map((s: any) => ({ ...s, ukupno: Number(s.ukupno) || 0, cijena: Number(s.cijena) || 0, kolicina: Number(s.kolicina) || 1 }));
            aptTotal = aptServices.reduce((sum: number, s: any) => sum + s.ukupno, 0);
          }
          // Fallback: ako nema usluga iz appointment_services, probaj iz appointments
          if (aptTotal === 0 && exam.appointment_id) {
            const apt = appointments.find((a) => a.id === exam.appointment_id);
            if (apt?.services && apt.services.length > 0) {
              aptServices = apt.services;
              aptTotal = apt.services.reduce((sum, s) => sum + s.ukupno, 0);
            }
          }
          return {
            ...exam,
            patient: patients.find((p) => p.id === exam.patient_id),
            doctor: doctors.find((d) => d.id === exam.doctor_id),
            appointmentServices: aptServices,
            appointmentTotal: aptTotal,
          };
        }));
        setTodayExams(enriched);
      });

    // Ucitaj uplate + fiskalne detalje iz payments tabele
    supabase
      .from('payments')
      .select('appointment_id, iznos, metoda, datum, fiskalni_status, fiskalni_broj, fic, iic, qr_code_url')
      .then(({ data }) => {
        const ids = new Set((data || []).map((p: any) => p.appointment_id).filter(Boolean));
        setPaidAppointmentIds(ids);

        // Sumiraj uplaceni iznos po appointment_id (za djelimicne uplate)
        const amounts: Record<string, number> = {};
        for (const p of data || []) {
          const pp: any = p;
          if (pp.appointment_id) {
            amounts[pp.appointment_id] = (amounts[pp.appointment_id] || 0) + (Number(pp.iznos) || 0);
          }
        }
        setPaidAmountByApt(amounts);

        // Fiskalna data po appointment_id za exam-ove koji su fiskalizovani
        const map: Record<string, FiskalSaUplatom> = {};
        for (const p of data || []) {
          const pp: any = p;
          if (pp.fiskalni_status === 'success' && pp.appointment_id) {
            map[pp.appointment_id] = {
              success: true,
              fic: pp.fic,
              iic: pp.iic,
              invoiceNumber: pp.fiskalni_broj,
              qrCodeUrl: pp.qr_code_url,
              datum: pp.datum,
              kartica: String(pp.metoda || '').startsWith('kartica'),
            };
          }
        }
        setFiscalByAppointment(map);
      });
  }, [patients, doctors]);

  function handlePrintExam(exam: ExamWithDetails) {
    if (!exam.patient || !exam.doctor) return;
    // Pokusaj iz state-a (freski fiskal) ILI iz baze (perzistovani po appointment_id)
    const fd = fiscalData[exam.id] || (exam.appointment_id ? fiscalByAppointment[exam.appointment_id] : undefined);
    const fiscal: FiscalPrintData | undefined = fd?.success ? {
      fic: fd.fic,
      iic: fd.iic,
      invoiceNumber: fd.invoiceNumber,
      qrCodeUrl: fd.qrCodeUrl,
      totalWithoutVAT: fd.totals?.totalWithoutVAT,
      totalVAT: fd.totals?.totalVAT,
      totalPrice: fd.totals?.totalPrice,
    } : undefined;
    openPrintReport({
      examination: exam,
      patient: exam.patient,
      doctor: exam.doctor,
      establishment,
      services: exam.appointmentServices as any,
      fiscal,
    });
  }

  // Fiskalizacija
  const [, setFiscalizing] = useState<string | null>(null);
  const [fiscalResult, setFiscalResult] = useState<{ id: string; result: FiscalResult; stampa?: { ok: boolean; tekst: string } } | null>(null);
  const stampac = usePrinter();
  const [stampaPoruka, setStampaPoruka] = useState<{ ok: boolean; tekst: string } | null>(null);

  /** Fiskalni račun na 80 mm štampač. Vraća poruku za recepciju (štampano ili zašto nije). */
  async function stampajFiskalniRacun(exam: ExamWithDetails, fd: FiscalResult, o: { datum: Date; kartica: boolean; kopija?: boolean }) {
    if (!fd.iic || !fd.invoiceNumber) return { ok: false, tekst: 'Račun nema fiskalne podatke za štampu.' };
    if (!stampac.isConnected) return { ok: false, tekst: 'Račun nije odštampan: štampač nije povezan (Podešavanja → Štampač).' };
    const c = loadFiscalConfig();
    const t = fd.totals;
    const podaci = napraviFiskalniRacun({
      firma: {
        naziv: c.sellerName, adresa: c.businessUnitAddress, grad: c.businessUnitTown, pib: c.sellerTIN,
        pj: c.businessUnitCode, enu: c.tcrCode, softver: c.softwareCode, operater: c.operatorCode,
      },
      broj: fd.invoiceNumber, iic: fd.iic, fic: fd.fic, qrUrl: fd.qrCodeUrl, datum: o.datum,
      stavke: stavkeZaFiskal(exam).map((i) => ({ naziv: i.name, kolicina: i.quantity, cijenaSaPdv: i.unitPriceWithVAT, pdvStopa: i.vatRate })),
      nacinPlacanja: o.kartica ? 'CARD' : 'BANKNOTE',
      ukupno: t ? { bezPdv: t.totalWithoutVAT, pdv: t.totalVAT, ukupno: t.totalPrice } : undefined,
      ljekar: exam.doctor ? `${exam.doctor.titula ? `${exam.doctor.titula} ` : ''}${exam.doctor.ime} ${exam.doctor.prezime}` : undefined,
      kopija: o.kopija,
      produkcija: c.isProduction,
    }, stampac.bridgeConfig?.paperWidth ?? 80);
    const ok = await stampac.print(podaci);
    return ok
      ? { ok: true, tekst: o.kopija ? 'Kopija računa je poslata na štampač.' : 'Račun je poslat na štampač.' }
      : { ok: false, tekst: `Račun nije odštampan: ${stampac.lastError ?? 'štampa nije uspjela'}.` };
  }

  async function kopijaRacuna(exam: ExamWithDetails) {
    const fd = fiscalData[exam.id] || (exam.appointment_id ? fiscalByAppointment[exam.appointment_id] : undefined);
    if (!fd?.success) return;
    const uplata = exam.appointment_id ? fiscalByAppointment[exam.appointment_id] : undefined;
    const r = await stampajFiskalniRacun(exam, fd, {
      datum: uplata?.datum ? new Date(uplata.datum) : new Date(),
      kartica: !!uplata?.kartica,
      kopija: true,
    });
    setStampaPoruka(r);
    setTimeout(() => setStampaPoruka(null), 6000);
  }
  const [fiscalData, setFiscalData] = useState<Record<string, FiscalResult>>({});
  // Fiskalni podaci perzistovani u bazi — ucitavaju se po appointment_id
  const [fiscalByAppointment, setFiscalByAppointment] = useState<Record<string, FiskalSaUplatom>>({});
  // Appointment IDs koji imaju uplate u payments tabeli (iz baze, ne memorije)
  const [paidAppointmentIds, setPaidAppointmentIds] = useState<Set<string>>(new Set());
  // Sumiran placen iznos po appointment_id (za djelimicne uplate)
  const [paidAmountByApt, setPaidAmountByApt] = useState<Record<string, number>>({});

  // Payment modal state
  const [payExam, setPayExam] = useState<ExamWithDetails | null>(null);
  const [payAmount, setPayAmount] = useState(0);
  const [payMethod, setPayMethod] = useState<'gotovina' | 'kartica' | 'bon' | 'transfer'>('gotovina');
  const [payVaucer, setPayVaucer] = useState<Vaucer | null>(null);
  const { user } = useAuth();
  // Vaucer i prenos na racun se ne fiskalizuju pri naplati.
  const payMozeFiskal = BREND.fiskalizacija && (payMethod === 'gotovina' || payMethod === 'kartica');
  const [payFiskalizuj, setPayFiskalizuj] = useState(false);
  const [payNapomena, setPayNapomena] = useState('');
  const [paySaving, setPaySaving] = useState(false);
  const [payPopust, setPayPopust] = useState(0);

  // Bruto (bez popusta) i za naplatu (sa popustom) za trenutni payExam
  const payBruto = payExam?.appointmentServices
    ? payExam.appointmentServices.reduce((s: number, svc: any) => s + (Number(svc.cijena) * (Number(svc.kolicina) || 1)), 0)
    : 0;
  const payPopustIznos = payBruto * (payPopust / 100);
  const payZaNaplatu = Math.max(0, payBruto - payPopustIznos);

  function openPayment(exam: ExamWithDetails) {
    const alreadyFiscalized = fiscalData[exam.id]?.success
      || (exam.appointment_id ? fiscalByAppointment[exam.appointment_id]?.success : false);
    if (alreadyFiscalized) {
      setFiscalResult({ id: exam.id, result: { success: false, error: 'Ovaj pregled je vec fiskalizovan!' } });
      setTimeout(() => setFiscalResult(null), 4000);
      return;
    }
    setPayExam(exam);
    // Auto-primijeni stalni popust pacijenta ako ga ima
    const pPopust = exam.patient?.popust || 0;
    setPayPopust(pPopust);
    const bruto = (exam.appointmentServices || []).reduce((s: number, svc: any) => s + (Number(svc.cijena) * (Number(svc.kolicina) || 1)), 0);
    const zaNaplatu = Math.max(0, bruto * (1 - pPopust / 100));
    // Ako je pregled djelimicno placen, predefinisi na ostatak duga
    const vecPlaceno = exam.appointment_id ? (paidAmountByApt[exam.appointment_id] || 0) : 0;
    const ostatak = Math.max(0, zaNaplatu - vecPlaceno);
    setPayAmount(ostatak > 0 ? ostatak : zaNaplatu);
    setPayMethod('gotovina');
    setPayVaucer(null);
    setPayFiskalizuj(false);
    setPayNapomena('');
  }

  async function handlePaySubmit() {
    if (!payExam || payAmount <= 0) return;
    if (payMethod === 'bon') {
      if (!payVaucer) { void obavijesti('Provjerite broj vaučera prije naplate.'); return; }
      if (payAmount > payVaucer.preostalo + 0.001) {
        void obavijesti(`Na vaučeru je ostalo ${iznosSaKodom(payVaucer.preostalo, 2)}. Ostatak naplatite drugim načinom.`);
        return;
      }
    }
    setPaySaving(true);

    // Vaucer skidamo prvi (atomicno u bazi) — ako je u medjuvremenu potrosen, naplata se ne evidentira.
    if (payMethod === 'bon' && payVaucer) {
      try {
        await iskoristiVaucer(payVaucer.id, payAmount, null, user?.id);
      } catch (err) {
        setPaySaving(false);
        void obavijesti('Vaučer nije prihvaćen: ' + (err instanceof Error ? err.message : ''));
        return;
      }
    }

    // Sinhronizuj popust u appointment_services ako se promijenio
    if (payExam.appointmentServices && payExam.appointmentServices.length > 0) {
      for (const svc of payExam.appointmentServices as any[]) {
        const cijena = Number(svc.cijena) || 0;
        const kolicina = Number(svc.kolicina) || 1;
        const novoUkupno = cijena * kolicina * (1 - payPopust / 100);
        await supabase
          .from('appointment_services')
          .update({ popust: payPopust, ukupno: novoUkupno })
          .eq('id', svc.id);
      }
    }

    // Od sada total = payZaNaplatu (bruto - popust)
    const examTotal = payZaNaplatu;
    const remaining = examTotal - payAmount;
    const willCreateDebt = remaining > 0.01;

    // Ako treba fiskalizacija — wrap u try/catch da payment uvijek snimi
    let fiscalResultData: FiscalResult | null = null;
    if (payFiskalizuj && payMozeFiskal) {
      if (!payExam.appointmentServices || payExam.appointmentServices.length === 0) {
        setFiscalResult({ id: payExam.id, result: { success: false, error: 'Nema usluga za fiskalizaciju' } });
        setPaySaving(false);
        return;
      }

      setFiscalizing(payExam.id);
      try {
        await loadTeconioCertificate();

        const items = stavkeZaFiskal(payExam);

        const fiscalMethod = payMethod === 'kartica' ? 'CARD' : 'BANKNOTE';
        fiscalResultData = await fiscalizeInvoice(items, [
          { method: fiscalMethod, amount: payAmount },
        ]);
      } catch (e: any) {
        console.error('Fiskalizacija greska:', e);
        fiscalResultData = { success: false, error: e?.message || 'Greska pri fiskalizaciji' };
      }

      setFiscalizing(null);
      let stampa: { ok: boolean; tekst: string } | undefined;
      if (fiscalResultData.success) {
        stampa = await stampajFiskalniRacun(payExam, fiscalResultData, { datum: new Date(), kartica: payMethod === 'kartica' });
      }
      setFiscalResult({ id: payExam.id, result: fiscalResultData, stampa });

      if (fiscalResultData.success) {
        setFiscalData((prev) => ({ ...prev, [payExam.id]: fiscalResultData! }));
        // Stampaj nakon uspjesne fiskalizacije
        if (payExam.patient && payExam.doctor) {
          setTimeout(() => {
            openPrintReport({
              examination: payExam,
              patient: payExam.patient!,
              doctor: payExam.doctor!,
              establishment,
              services: payExam.appointmentServices as any,
              fiscal: {
                fic: fiscalResultData!.fic,
                iic: fiscalResultData!.iic,
                invoiceNumber: fiscalResultData!.invoiceNumber,
                qrCodeUrl: fiscalResultData!.qrCodeUrl,
                totalWithoutVAT: fiscalResultData!.totals?.totalWithoutVAT,
                totalVAT: fiscalResultData!.totals?.totalVAT,
                totalPrice: fiscalResultData!.totals?.totalPrice,
              },
            });
          }, 500);
        }
      }
      setTimeout(() => setFiscalResult(null), 8000);
    }

    // Snimi uplatu u payments tabelu — UVIJEK, cak i ako fiskalizacija faila
    // (fiskalni_status biljezi rezultat; CHECK constraint dozvoljava: pending/success/failed/offline)
    const fiskalOK = !!fiscalResultData?.success;
    const paymentMethod = !payMozeFiskal
      ? payMethod
      : payFiskalizuj
        ? (payMethod === 'kartica' ? 'kartica_fiskalni' : 'gotovina_fiskalni')
        : payMethod;

    if (payExam.appointment_id) {
      const { data: payRow, error: payError } = await supabase.from('payments').insert({
        appointment_id: payExam.appointment_id,
        iznos: payAmount,
        metoda: paymentMethod,
        napomena: payNapomena || null,
        datum: new Date().toISOString(),
        fiskalni_status: payFiskalizuj && payMozeFiskal ? (fiskalOK ? 'success' : 'failed') : null,
        fiskalni_broj: fiscalResultData?.invoiceNumber || null,
        fic: fiscalResultData?.fic || null,
        iic: fiscalResultData?.iic || null,
        qr_code_url: fiscalResultData?.qrCodeUrl || null,
        vaucer_id: payMethod === 'bon' ? payVaucer?.id : null,
        naplatio_user_id: user?.id || null,
      }).select('id').single();
      if (payRow && payMethod === 'bon' && payVaucer) {
        await supabase.from('vaucer_promjene').update({ payment_id: payRow.id })
          .eq('vaucer_id', payVaucer.id).is('payment_id', null).eq('tip', 'iskoristenje');
      }

      if (payError) {
        console.error('Greska pri snimanju uplate:', payError);
        void obavijesti(`Greška pri snimanju uplate: ${payError.message}`);
      } else {
        // Azuriraj lokalni set za instant prikaz
        setPaidAppointmentIds((prev) => new Set([...prev, payExam.appointment_id!]));
      }
    }

    // Kreiranje dugovanja ako je placeno manje
    if (willCreateDebt && payExam.patient) {
      const serviceNames = payExam.appointmentServices?.map((s: any) => s.naziv).join(', ') || 'Usluge';
      await supabase.from('dugovanja').insert({
        patient_id: payExam.patient.id,
        appointment_id: payExam.appointment_id || null,
        iznos: examTotal,
        preostalo: remaining,
        opis: serviceNames,
        datum_nastanka: new Date().toISOString().slice(0, 10),
        status: 'aktivan',
        napomena: payNapomena || null,
      });
    }

    // Osvjezi prikaz uplacenih iznosa da Dashboard odmah pokaze partial
    if (payExam.appointment_id) {
      setPaidAmountByApt((prev) => ({
        ...prev,
        [payExam.appointment_id!]: (prev[payExam.appointment_id!] || 0) + payAmount,
      }));
    }

    setPaySaving(false);
    setPayExam(null);
  }

  // Ukupno za naplatu danas iz zavrsenih pregleda
  const todayExamsTotal = todayExams.reduce((sum, e) => sum + (e.appointmentTotal || 0), 0);

  // ---------- Početna u novom stilu ----------
  const navigate = useNavigate();
  const { akcijeCilj } = useOutletContext<{ akcijeCilj: HTMLElement | null }>();
  const [sada, setSada] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setSada(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);

  const hour = sada.getHours();
  const greeting = hour < 12 ? 'Dobro jutro' : hour < 18 ? 'Dobar dan' : 'Dobro veče';
  const mozeNa = (path: string) => !!user && navigation.some((n) => n.path === path && n.roles.includes(user.uloga));
  const mozeKarton = mozeNa('/pregled');

  // Otkazani i nedolasci ne ulaze u brojanje dana
  const aktivniDanas = useMemo(
    () => todayAppointments.filter((a) => a.status !== 'otkazan' && a.status !== 'nije_dosao'),
    [todayAppointments],
  );
  const zavrsenoDanas = todayCompletedApts.length;
  const preostaloDanas = aktivniDanas.length - zavrsenoDanas;

  // Sljedeći pacijent: ljekar vidi svoj sljedeći termin, ostali prvi naredni u ordinaciji
  const mojLjekarId = user?.uloga === 'ljekar' ? doctors.find((d) => d.user_id === user.id)?.id : undefined;
  const sljedeci = useMemo(() => {
    const moji = mojLjekarId ? aktivniDanas.filter((a) => a.doctor_id === mojLjekarId) : aktivniDanas;
    return moji.find((a) => a.status !== 'zavrsen' && a.status !== 'u_toku' && new Date(a.kraj) > sada) || null;
  }, [aktivniDanas, mojLjekarId, sada]);
  const sljedeciPacijent = sljedeci ? patients.find((p) => p.id === sljedeci.patient_id) : undefined;
  const sljedeciPacId = sljedeci?.patient_id;
  // Regija zakazane usluge (botoks -> lice, EM Sculpt -> tijelo…), za pravu sliku umjesto crteza
  const grupeSljedeceg = useMemo(() => {
    if (!sljedeci) return [];
    const kategorije = new Map(serviceCategories.map((k) => [k.id, k.naziv]));
    const kategorijaUsluge = new Map(services.map((s) => [s.id, kategorije.get(s.kategorija_id)]));
    return predloziGrupe((sljedeci.services || []).map((s) => ({ naziv: s.naziv, kategorija: kategorijaUsluge.get(s.service_id) })));
  }, [sljedeci, services, serviceCategories]);
  const slikaSljedeceg = grupeSljedeceg.length > 0 ? (
    <SlikaRegije grupe={grupeSljedeceg} pol={sljedeciPacijent?.pol} visinaLica={272} visinaTijela={300} />
  ) : null;

  // Alergije sljedećeg pacijenta — samo onima koji smiju u karton
  const [alergije, setAlergije] = useState<{ id: string; lista: string[] } | null>(null);
  useEffect(() => {
    if (!sljedeciPacId || !mozeKarton) return;
    let ziv = true;
    loadZdravlje(sljedeciPacId)
      .then((z) => { if (ziv) setAlergije({ id: sljedeciPacId, lista: z.alergije.map((a) => a.naziv) }); })
      .catch(() => { /* bez alergija na Početnoj; karton ih prikazuje u cjelosti */ });
    return () => { ziv = false; };
  }, [sljedeciPacId, mozeKarton]);
  const alergijeSljedeceg = alergije && alergije.id === sljedeciPacId ? alergije.lista : [];

  const sljedeciOpis = useMemo(() => {
    if (!sljedeci) return '';
    const pocetakDana = new Date(sada); pocetakDana.setHours(0, 0, 0, 0);
    const ranije = appointments.filter(
      (a) => a.patient_id === sljedeci.patient_id && a.status === 'zavrsen' && new Date(a.pocetak) < pocetakDana,
    );
    const posljednja = ranije.reduce<Date | null>((m, a) => {
      const d = new Date(a.pocetak);
      return !m || d > m ? d : m;
    }, null);
    const rodjen = sljedeciPacijent?.datum_rodjenja ? new Date(sljedeciPacijent.datum_rodjenja) : null;
    let godine: number | null = null;
    if (rodjen && !Number.isNaN(rodjen.getTime())) {
      godine = sada.getFullYear() - rodjen.getFullYear();
      if (sada.getMonth() < rodjen.getMonth() || (sada.getMonth() === rodjen.getMonth() && sada.getDate() < rodjen.getDate())) godine -= 1;
    }
    return [
      godine !== null && godine >= 0 ? `${godine} god.` : null,
      ranije.length === 0 ? 'prva posjeta' : `${ranije.length + 1}. posjeta`,
      posljednja
        ? `posljednja ${posljednja.getDate()}. ${MJESECA[posljednja.getMonth()]}${posljednja.getFullYear() !== sada.getFullYear() ? ` ${posljednja.getFullYear()}.` : ''}`
        : null,
    ].filter(Boolean).join(' · ');
  }, [appointments, sljedeci, sljedeciPacijent, sada]);

  const doTermina = (() => {
    if (!sljedeci) return '';
    if (sljedeci.status === 'stigao') return 'u čekaonici';
    const min = Math.round((new Date(sljedeci.pocetak).getTime() - sada.getTime()) / 60_000);
    if (min > 60) return `za ${Math.floor(min / 60)} h ${min % 60} min`;
    if (min > 0) return `za ${min} min`;
    if (min === 0) return 'sada';
    return `kasni ${-min} min`;
  })();

  // Novi i stalni pacijenti danas
  const pacijentiDanas = useMemo(() => {
    const pocetakDana = new Date(); pocetakDana.setHours(0, 0, 0, 0);
    const danas = new Set(aktivniDanas.map((a) => a.patient_id));
    const stalni = new Set<string>();
    for (const a of appointments) {
      if (a.status === 'zavrsen' && danas.has(a.patient_id) && new Date(a.pocetak) < pocetakDana) stalni.add(a.patient_id);
    }
    return { ukupno: danas.size, novi: danas.size - stalni.size, stalni: stalni.size };
  }, [appointments, aktivniDanas]);

  // Termini po danima ove sedmice
  const sedmica = useMemo(() => {
    const ws = startOfWeek(new Date(), { weekStartsOn: 1 });
    const dani = Array.from({ length: 7 }, (_, i) => {
      const dan = addDays(ws, i);
      return {
        dan,
        broj: appointments.filter((a) => a.status !== 'otkazan' && isSameDay(new Date(a.pocetak), dan)).length,
      };
    });
    const saNedjeljom = dani[6].broj > 0;
    return {
      dani: saNedjeljom ? dani : dani.slice(0, 6),
      ukupno: dani.reduce((s, d) => s + d.broj, 0),
      max: Math.max(1, ...dani.map((d) => d.broj)),
      saNedjeljom,
    };
  }, [appointments]);

  // Prihod tokom dana (zbir po završenim terminima), za liniju na pločici
  const prihodDanas = todayRevenue || todayExamsTotal;
  const prihodKriva = useMemo(() => {
    const zavrseni = [...todayCompletedApts].sort((a, b) => new Date(a.kraj).getTime() - new Date(b.kraj).getTime());
    if (zavrseni.length === 0 || todayRevenue <= 0) return 'M0 46 H160';
    const t0 = new Date(todayAppointments[0].pocetak).getTime();
    const t1 = Math.max(sada.getTime(), new Date(zavrseni[zavrseni.length - 1].kraj).getTime());
    let zbir = 0;
    let d = 'M0 46';
    for (const a of zavrseni) {
      zbir += a.services?.reduce((s, svc) => s + svc.ukupno, 0) || 0;
      const x = Math.min(160, Math.max(0, ((new Date(a.kraj).getTime() - t0) / (t1 - t0 || 1)) * 160));
      d += ` L${x.toFixed(1)} ${(46 - (zbir / todayRevenue) * 38).toFixed(1)}`;
    }
    return `${d} L160 8`;
  }, [todayCompletedApts, todayAppointments, todayRevenue, sada]);

  // Naplata završenih pregleda
  const naplata = todayExams.map((exam) => {
    const aptId = exam.appointment_id || '';
    const placeno = aptId ? (paidAmountByApt[aptId] || 0) : 0;
    const ukupno = exam.appointmentTotal || 0;
    const imaUplatu = aptId ? paidAppointmentIds.has(aptId) : false;
    const dug = Math.max(0, ukupno - placeno);
    const placenoSve = !!fiscalData[exam.id]?.success || (imaUplatu && dug < 0.01);
    const termin = aptId ? appointments.find((a) => a.id === aptId) : undefined;
    return {
      exam, ukupno, placeno, dug, placenoSve,
      djelimicno: imaUplatu && dug >= 0.01 && !placenoSve,
      ceka: ukupno > 0 && !placenoSve,
      vrijeme: termin ? format(new Date(termin.kraj), 'HH:mm') : '',
    };
  });
  const cekaNaplatu = naplata.filter((n) => n.ceka);
  const ostaliPregledi = naplata.filter((n) => !n.ceka);
  const cekaIznos = cekaNaplatu.reduce((s, n) => s + (n.djelimicno ? n.dug : n.ukupno), 0);
  const naplaceni = ostaliPregledi.filter((n) => n.placenoSve && n.ukupno > 0);
  const naplacenoIznos = naplaceni.reduce((s, n) => s + n.ukupno, 0);
  const [ostaliOtvoreni, setOstaliOtvoreni] = useState(false);

  // Raspored danas: traka dana i nekoliko redova oko sadašnjeg trenutka
  const raspon = useMemo(() => {
    let od = 8;
    let kraj = 20;
    for (const a of todayAppointments) {
      const k = new Date(a.kraj);
      od = Math.min(od, new Date(a.pocetak).getHours());
      kraj = Math.max(kraj, Math.ceil(k.getHours() + k.getMinutes() / 60));
    }
    return { od, kraj };
  }, [todayAppointments]);
  const naTraci = (d: Date) =>
    Math.min(100, Math.max(0, ((d.getHours() + d.getMinutes() / 60 - raspon.od) / (raspon.kraj - raspon.od)) * 100));
  const sadaNaTraci = naTraci(sada);
  const sadaUOpsegu = hour >= raspon.od && hour < raspon.kraj;
  const [sviRedovi, setSviRedovi] = useState(false);
  const prviOtvoren = todayAppointments.findIndex((a) => vrstaTermina(a.status) !== 'd' && vrstaTermina(a.status) !== 'x');
  const odReda = sviRedovi ? 0 : Math.max(0, Math.min(
    (prviOtvoren === -1 ? todayAppointments.length : prviOtvoren) - 1,
    todayAppointments.length - REDOVA,
  ));
  const redovi = sviRedovi ? todayAppointments : todayAppointments.slice(odReda, odReda + REDOVA);
  const poslije = todayAppointments.length - (odReda + redovi.length);
  const posljednji = todayAppointments[todayAppointments.length - 1];

  const datumDanas = format(sada, 'EEEE, d. MMMM', { locale: sr });
  const stanjeDana = aktivniDanas.length === 0
    ? 'danas nema zakazanih termina'
    : preostaloDanas > 0
      ? `do kraja dana još ${preostaloDanas} ${oblik(preostaloDanas, 'termin', 'termina', 'termina')}`
      : 'svi današnji termini su završeni';

  const noviTermin = () => navigate('/kalendar', { state: { noviTermin: true } });

  // Osoblje danas sa terminima
  const todayStaff = useMemo(() =>
    doctors
      .filter((d) => todayAppointments.some((a) => a.doctor_id === d.id))
      .map((d) => ({
        ...d,
        aptCount: todayAppointments.filter((a) => a.doctor_id === d.id).length,
        revenue: todayAppointments
          .filter((a) => a.doctor_id === d.id)
          .reduce((s, a) => s + (a.services?.reduce((ss, svc) => ss + svc.ukupno, 0) || 0), 0),
      })),
    [doctors, todayAppointments],
  );

  return (
    <div className="flex flex-col gap-5 md:gap-[22px]">
      {akcijeCilj && createPortal(
        <button type="button" onClick={noviTermin} className={`hidden md:inline-flex ${DUGME_TIHO}`}>
          <Plus size={16} strokeWidth={2} aria-hidden="true" />
          Novi termin
        </button>,
        akcijeCilj,
      )}

      {/* ====== POZDRAV ====== */}
      <div className="flex items-end justify-between gap-3 md:-mt-[38px] md:w-fit md:max-w-[60%]">
        <div className="min-w-0">
          <p className="text-base md:text-lg text-gray-600 leading-[1.3]">{greeting},</p>
          <h2 className="text-[2.5rem] md:text-5xl font-bold tracking-[-0.025em] leading-[1.08] text-gray-900 break-words">
            {user?.ime || BREND.kratkiNaziv}.
          </h2>
          <p className="text-sm md:text-[15px] text-gray-600 mt-1">
            {datumDanas.charAt(0).toUpperCase() + datumDanas.slice(1)} · {stanjeDana}.
          </p>
        </div>
        <button type="button" onClick={noviTermin} className={`md:hidden shrink-0 inline-flex ${DUGME_TIHO}`}>
          <Plus size={16} strokeWidth={2} aria-hidden="true" />
          Novi termin
        </button>
      </div>

      {/* ====== SLJEDEĆI PACIJENT + PLOČICE ====== */}
      <div className="flex flex-col lg:flex-row gap-6 lg:gap-7 lg:items-start">
        <section aria-labelledby="sljedeci-naslov" className="lg:flex-none lg:w-[340px] flex flex-col min-w-0">
          <p id="sljedeci-naslov" className="text-[13px] font-semibold text-gray-600">Sljedeći pacijent</p>
          {sljedeci && slikaSljedeceg ? (
            // Prava slika regije sa zonama zakazane usluge, podaci o terminu pored nje
            <div className="flex items-center gap-4 mt-2">
              <div aria-hidden="true" className="shrink-0 max-w-[60%]">{slikaSljedeceg}</div>
              <dl className="flex-1 min-w-0 flex flex-col gap-4 leading-[1.25]">
                <div>
                  <dt className="text-xs text-gray-600">Usluga</dt>
                  <dd className="text-[15px] font-semibold text-gray-900 tracking-[-0.01em] line-clamp-3 break-words" title={sljedeci.services?.map((s) => s.naziv).join(', ')}>
                    {sljedeci.services?.[0]?.naziv || 'Termin'}
                  </dd>
                  {(sljedeci.services?.length || 0) > 1 && (
                    <dd className="text-xs text-gray-600">i još {sljedeci.services!.length - 1}</dd>
                  )}
                </div>
                <div>
                  <dt className="text-xs text-gray-600">Termin</dt>
                  <dd className="text-xl font-semibold text-gray-900 tracking-[-0.01em] tabular-nums">{format(new Date(sljedeci.pocetak), 'HH:mm')}</dd>
                  <dd className="text-xs text-gray-600">{doTermina}</dd>
                </div>
                {alergijeSljedeceg.length > 0 && (
                  <div>
                    <dt className="text-xs font-semibold text-danger-ink">Alergija</dt>
                    <dd className="text-base font-semibold text-gray-900 tracking-[-0.01em] line-clamp-2 break-words" title={alergijeSljedeceg.join(', ')}>
                      {alergijeSljedeceg[0]}
                    </dd>
                    {alergijeSljedeceg.length > 1 && (
                      <dd className="text-xs text-gray-600">i još {alergijeSljedeceg.length - 1}</dd>
                    )}
                  </div>
                )}
              </dl>
            </div>
          ) : (
          <div className="relative h-[262px] w-full max-w-[340px] mt-1 overflow-hidden">
            <svg aria-hidden="true" width="340" height="262" viewBox="0 0 340 262" className="absolute top-0 left-1/2 -translate-x-1/2 block max-w-none">
              <defs>
                <radialGradient id="pocetna-sjaj" cx="50%" cy="46%" r="50%">
                  <stop offset="0" stopColor="var(--color-primary-100)" stopOpacity="0.95" />
                  <stop offset="0.6" stopColor="var(--color-primary-50)" stopOpacity="0.6" />
                  <stop offset="1" stopColor="var(--color-background)" stopOpacity="0" />
                </radialGradient>
                <linearGradient id="pocetna-glava" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--color-primary-400)" />
                  <stop offset="1" stopColor="var(--color-primary-200)" />
                </linearGradient>
                <linearGradient id="pocetna-ramena" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="var(--color-primary-200)" />
                  <stop offset="0.55" stopColor="var(--color-primary-100)" stopOpacity="0.7" />
                  <stop offset="1" stopColor="var(--color-primary-50)" stopOpacity="0" />
                </linearGradient>
              </defs>
              <g opacity={sljedeci ? 1 : 0.55}>
                <circle cx="170" cy="128" r="150" fill="url(#pocetna-sjaj)" />
                <path d="M146 150 q0 22 -12 28 q-62 16 -74 84 h220 q-12 -68 -74 -84 q-12 -6 -12 -28 z" fill="url(#pocetna-ramena)" />
                <ellipse cx="170" cy="96" rx="46" ry="56" fill="url(#pocetna-glava)" />
              </g>
              {sljedeci && (
                <>
                  <g fill="none" stroke="var(--color-primary-700)" strokeWidth="1" opacity="0.55">
                    <path d="M116 66 H158" />
                    <path d="M208 148 H244" />
                  </g>
                  {[[165, 66], [201, 148]].map(([cx, cy]) => (
                    <g key={cy}>
                      <circle cx={cx} cy={cy} r="11" fill="var(--color-surface)" opacity="0.5" />
                      <circle cx={cx} cy={cy} r="11" fill="none" stroke="var(--color-surface)" strokeWidth="1" />
                      <circle cx={cx} cy={cy} r="4.5" fill="var(--color-surface)" />
                    </g>
                  ))}
                  {alergijeSljedeceg.length > 0 && (
                    <g>
                      <path d="M124 222 H138" fill="none" stroke="var(--color-danger)" strokeWidth="1" opacity="0.6" />
                      <circle cx="149" cy="222" r="11" fill="var(--color-danger-surface)" opacity="0.8" />
                      <circle cx="149" cy="222" r="11" fill="none" stroke="var(--color-danger)" strokeWidth="1" opacity="0.5" />
                      <circle cx="149" cy="222" r="4.5" fill="var(--color-danger)" />
                    </g>
                  )}
                </>
              )}
            </svg>
            {sljedeci && (
              <>
                <div className={`absolute left-0 top-[44px] w-[112px] leading-[1.25]`}>
                  <p className="text-xs text-gray-600">Usluga</p>
                  <p className="text-[15px] font-semibold text-gray-900 tracking-[-0.01em] line-clamp-2" title={sljedeci.services?.map((s) => s.naziv).join(', ')}>
                    {sljedeci.services?.[0]?.naziv || 'Termin'}
                  </p>
                  {(sljedeci.services?.length || 0) > 1 && (
                    <p className="text-xs text-gray-600">i još {sljedeci.services!.length - 1}</p>
                  )}
                </div>
                <div className="absolute right-0 top-[126px] w-[90px] leading-[1.25]">
                  <p className="text-xs text-gray-600">Termin</p>
                  <p className="text-xl font-semibold text-gray-900 tracking-[-0.01em] tabular-nums">{format(new Date(sljedeci.pocetak), 'HH:mm')}</p>
                  <p className="text-xs text-gray-600">{doTermina}</p>
                </div>
                {alergijeSljedeceg.length > 0 && (
                  <div className={`absolute left-0 top-[200px] w-[120px] leading-[1.25]`}>
                    <p className="text-xs font-semibold text-danger-ink">Alergija</p>
                    <p className="text-base font-semibold text-gray-900 tracking-[-0.01em] truncate" title={alergijeSljedeceg.join(', ')}>
                      {alergijeSljedeceg[0]}
                    </p>
                    {alergijeSljedeceg.length > 1 && (
                      <p className="text-xs text-gray-600">i još {alergijeSljedeceg.length - 1}</p>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          )}
          {sljedeci ? (
            <>
              <h3 className="text-2xl font-semibold tracking-[-0.015em] leading-[1.2] text-gray-900 mt-3.5 break-words">
                {sljedeciPacijent ? `${sljedeciPacijent.ime} ${sljedeciPacijent.prezime}` : 'Pacijent'}
              </h3>
              <p className="text-sm text-gray-600 mt-0.5">{sljedeciOpis}</p>
            </>
          ) : (
            <>
              <h3 className="text-2xl font-semibold tracking-[-0.015em] leading-[1.2] text-gray-900 mt-3.5">
                {aktivniDanas.length === 0 ? 'Danas nema termina' : 'Nema više termina danas'}
              </h3>
              <p className="text-sm text-gray-600 mt-0.5">
                {aktivniDanas.length === 0 ? 'Zakažite termin i pojaviće se ovdje.' : 'Naredni termini su u kalendaru.'}
              </p>
              <div className="mt-4">
                <button type="button" onClick={() => navigate('/kalendar')} className={`inline-flex ${DUGME_TIHO}`}>
                  Otvori kalendar
                </button>
              </div>
            </>
          )}
        </section>

        <div className="flex-1 min-w-0 grid grid-cols-2 xl:grid-cols-3 gap-3 md:gap-4 content-start">
          <Plocica
            naslov="Termini danas"
            vrijednost={aktivniDanas.length}
            opis={`${zavrsenoDanas} završeno · ${preostaloDanas} preostalo`}
            podloga={PODLOGA_TEAL}
            onClick={() => navigate('/kalendar')}
          >
            {aktivniDanas.length > 0 && aktivniDanas.length <= 18 ? (
              <div className="flex gap-1">
                {aktivniDanas.map((a) => (
                  <span
                    key={a.id}
                    className={`flex-1 h-2 rounded ${
                      a.status === 'zavrsen' ? 'bg-primary-700' : a.status === 'u_toku' ? 'bg-primary-400' : 'bg-primary-700/20'
                    }`}
                  />
                ))}
              </div>
            ) : (
              <div className="h-2 rounded bg-primary-700/20 overflow-hidden">
                <div className="h-full rounded bg-primary-700" style={{ width: `${aktivniDanas.length ? (zavrsenoDanas / aktivniDanas.length) * 100 : 0}%` }} />
              </div>
            )}
          </Plocica>

          <Plocica
            naslov="Čeka naplatu"
            vrijednost={cijelo(cekaIznos)}
            jedinica={SIMBOL}
            opis={cekaNaplatu.length === 0
              ? 'sve je naplaćeno'
              : `${cekaNaplatu.length} ${oblik(cekaNaplatu.length, 'završen pregled', 'završena pregleda', 'završenih pregleda')}`}
            podloga={PODLOGA_ZUTA}
            onClick={() => document.getElementById('ceka-naplatu')?.scrollIntoView({ block: 'start' })}
          >
            <div className="flex items-center justify-between min-h-7">
              <span className="inline-flex">
                {cekaNaplatu.slice(0, 3).map((n, i) => (
                  <span
                    key={n.exam.id}
                    className={`w-7 h-7 rounded-full bg-surface text-warning-ink grid place-items-center text-[11px] font-semibold shadow-[0_0_0_2px_var(--color-warning-surface)] ${i > 0 ? '-ms-1.5' : ''}`}
                  >
                    {inicijali(n.exam.patient)}
                  </span>
                ))}
              </span>
              {cekaNaplatu.length > 0 && <span className="text-[13px] font-semibold text-warning-ink">Naplati</span>}
            </div>
          </Plocica>

          <Plocica
            naslov="Prihod danas"
            vrijednost={cijelo(prihodDanas)}
            jedinica={SIMBOL}
            opis={`iz ${zavrsenoDanas} ${oblik(zavrsenoDanas, 'završenog termina', 'završena termina', 'završenih termina')}`}
            podloga={PODLOGA_ZELENA}
            onClick={mozeNa('/naplata') ? () => navigate('/naplata') : undefined}
          >
            <svg aria-hidden="true" width="100%" height="52" viewBox="0 0 160 52" preserveAspectRatio="none" className="block">
              <path d={`${prihodKriva} V52 H0 Z`} fill="var(--color-success-ink)" opacity="0.08" />
              <path d={prihodKriva} fill="none" stroke="var(--color-success-ink)" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </svg>
          </Plocica>

          <Plocica
            naslov="Realizacija"
            vrijednost={realizationRate}
            jedinica="%"
            opis={`${zavrsenoDanas} od ${todayAppointments.length} ${oblik(todayAppointments.length, 'termina', 'termina', 'termina')}`}
            onClick={mozeNa('/izvjestaji') ? () => navigate('/izvjestaji') : undefined}
          >
            {/* Cijeli luk stoji unutar okvira crteža (vrh na y=8, debljina 8), pa se vrh ne odsijeca */}
            <svg aria-hidden="true" width="100%" height="64" viewBox="0 0 160 64" className="block">
              <path d="M30 58 A50 50 0 0 1 130 58" fill="none" stroke="var(--color-border)" strokeWidth="8" strokeLinecap="round" />
              {Number(realizationRate) > 0 && (
                <path
                  d="M30 58 A50 50 0 0 1 130 58"
                  pathLength={100}
                  fill="none"
                  stroke="var(--color-primary-700)"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeDasharray={`${Math.min(100, Number(realizationRate))} 100`}
                />
              )}
            </svg>
          </Plocica>

          <Plocica
            naslov="Pacijenata danas"
            vrijednost={pacijentiDanas.ukupno}
            opis={`u ${aktivniDanas.length} ${oblik(aktivniDanas.length, 'terminu', 'termina', 'termina')}`}
            onClick={() => navigate('/pacijenti')}
          >
            <div className="flex items-center gap-2 min-h-7 flex-wrap">
              {pacijentiDanas.novi > 0 && (
                <span className="px-[9px] py-[3px] rounded-full bg-success-surface text-success-ink text-xs font-semibold">
                  {pacijentiDanas.novi} {oblik(pacijentiDanas.novi, 'novi', 'nova', 'novih')}
                </span>
              )}
              {pacijentiDanas.stalni > 0 && (
                <span className="text-[13px] text-gray-600">
                  {pacijentiDanas.stalni} {oblik(pacijentiDanas.stalni, 'stalni', 'stalna', 'stalnih')}
                </span>
              )}
            </div>
          </Plocica>

          <Plocica
            naslov="Ova sedmica"
            vrijednost={sedmica.ukupno}
            opis={`${oblik(sedmica.ukupno, 'termin', 'termina', 'termina')}, pon–${sedmica.saNedjeljom ? 'ned' : 'sub'}`}
            onClick={() => navigate('/kalendar')}
          >
            <div className="flex items-end gap-1.5 h-16">
              {sedmica.dani.map((d, i) => {
                const danas = isSameDay(d.dan, sada);
                return (
                  <div key={i} className="flex-1 flex flex-col items-center justify-end gap-1 h-full">
                    <span
                      className={`w-full rounded-[5px] ${danas ? 'bg-primary-700' : 'bg-primary-100'}`}
                      style={{ height: `${Math.max(4, Math.round((d.broj / sedmica.max) * 44))}px` }}
                    />
                    <span className={`text-[11px] leading-none ${danas ? 'text-gray-900 font-semibold' : 'text-gray-600'}`}>{DANI_SLOVA[i]}</span>
                  </div>
                );
              })}
            </div>
          </Plocica>
        </div>
      </div>

      {/* ====== RASPORED DANAS + ČEKA NAPLATU ====== */}
      <div className="flex flex-col xl:flex-row gap-4 xl:items-stretch">
        <section aria-labelledby="raspored-naslov" className="kartica xl:flex-[1.35] min-w-0 px-4 py-4 md:px-[22px] md:py-5">
          <div className="flex items-center justify-between gap-3">
            <h3 id="raspored-naslov" className="text-base font-semibold text-gray-900">Raspored danas</h3>
            <button
              type="button"
              onClick={() => navigate('/kalendar')}
              className="text-sm font-medium text-primary-700 hover:text-primary-800 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              Cijeli kalendar
            </button>
          </div>

          {todayAppointments.length === 0 ? (
            <p className="text-sm text-gray-600 mt-4">Danas nema zakazanih termina.</p>
          ) : (
            <>
              <div className="relative mt-[30px]" aria-hidden="true">
                <div className="relative h-3 rounded-md bg-neutral-surface">
                  {todayAppointments.map((a) => {
                    const l = naTraci(new Date(a.pocetak));
                    const w = Math.max(0.8, naTraci(new Date(a.kraj)) - l);
                    return (
                      <span
                        key={a.id}
                        className="absolute inset-y-0 rounded-[5px]"
                        style={{ left: `${l}%`, width: `calc(${w}% - 2px)`, background: BOJA_TERMINA[vrstaTermina(a.status)] }}
                      />
                    );
                  })}
                </div>
                {sadaUOpsegu && (
                  <>
                    <span className="absolute -top-2 h-7 w-0.5 -ms-px rounded-[1px] bg-gray-900" style={{ left: `${sadaNaTraci}%` }} />
                    <span
                      className="absolute -top-[30px] -translate-x-1/2 px-2 py-0.5 rounded-full bg-gray-900 text-white text-xs font-semibold tabular-nums whitespace-nowrap"
                      style={{ left: `${Math.min(92, Math.max(8, sadaNaTraci))}%` }}
                    >
                      sada {format(sada, 'HH:mm')}
                    </span>
                  </>
                )}
                <div className="relative h-[18px] mt-2 text-xs text-gray-600 tabular-nums">
                  {Array.from({ length: Math.floor((raspon.kraj - raspon.od) / 2) }, (_, i) => raspon.od + 2 + i * 2)
                    .filter((h) => h < raspon.kraj)
                    .map((h) => (
                      <span key={h} className="absolute -translate-x-1/2" style={{ left: `${((h - raspon.od) / (raspon.kraj - raspon.od)) * 100}%` }}>
                        {String(h).padStart(2, '0')}
                      </span>
                    ))}
                </div>
              </div>

              <ul className="mt-2.5 -mx-2 md:-mx-3 flex flex-col gap-0.5">
                {redovi.map((a) => {
                  const p = patients.find((x) => x.id === a.patient_id);
                  const d = doctors.length > 1 ? doctors.find((x) => x.id === a.doctor_id) : undefined;
                  const vrsta = vrstaTermina(a.status);
                  const jeSljedeci = sljedeci?.id === a.id;
                  const usluga = a.services?.map((s) => s.naziv).join(', ');
                  const stanje = vrsta === 'u' && new Date(a.pocetak) > sada && a.status !== 'stigao'
                    ? 'Slijedi'
                    : a.status === 'zavrsen' ? 'Završeno' : APPOINTMENT_STATUS_LABELS[a.status];
                  return (
                    <li key={a.id} className={`flex items-center gap-2.5 md:gap-3 px-2 md:px-3 py-[9px] rounded-xl text-sm ${jeSljedeci ? 'bg-primary-50/70' : ''}`}>
                      <span className="w-[9px] h-[9px] rounded-full shrink-0" style={{ background: BOJA_TERMINA[vrsta] }} aria-hidden="true" />
                      <span className="w-[92px] shrink-0 text-gray-600 tabular-nums whitespace-nowrap">
                        {format(new Date(a.pocetak), 'HH:mm')}–{format(new Date(a.kraj), 'HH:mm')}
                      </span>
                      <span className="flex-1 min-w-0 sm:truncate" title={[p ? `${p.ime} ${p.prezime}` : '', usluga].filter(Boolean).join(' · ')}>
                        <span className={`block sm:inline truncate font-semibold text-gray-900 ${vrsta === 'x' ? 'line-through decoration-gray-400' : ''}`}>{p ? `${p.ime} ${p.prezime}` : '—'}</span>
                        {(usluga || d) && (
                          <span className="block sm:inline truncate text-gray-600">
                            <span className="hidden sm:inline"> · </span>
                            {[usluga, d ? `${d.titula ? `${d.titula} ` : ''}${d.prezime}` : ''].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </span>
                      {jeSljedeci && doTermina && (
                        <span className="hidden sm:inline px-2 py-0.5 rounded-full bg-primary-100 text-primary-800 text-xs font-semibold whitespace-nowrap">{doTermina}</span>
                      )}
                      <span className={`shrink-0 min-w-[62px] text-end ${vrsta === 'n' ? 'text-primary-700 font-semibold' : 'text-gray-600'}`}>{stanje}</span>
                    </li>
                  );
                })}
              </ul>

              <div className="flex items-center justify-between gap-3 mt-2 text-sm text-gray-600">
                <p>
                  {sviRedovi || poslije <= 0
                    ? `Ukupno danas: ${todayAppointments.length} ${oblik(todayAppointments.length, 'termin', 'termina', 'termina')}.`
                    : `Poslije toga još ${poslije} ${oblik(poslije, 'termin', 'termina', 'termina')}, posljednji u ${format(new Date(posljednji.pocetak), 'HH:mm')}.`}
                </p>
                {todayAppointments.length > REDOVA && (
                  <button
                    type="button"
                    onClick={() => setSviRedovi((v) => !v)}
                    aria-expanded={sviRedovi}
                    className="shrink-0 font-medium text-primary-700 hover:text-primary-800 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    {sviRedovi ? 'Prikaži manje' : 'Prikaži sve'}
                  </button>
                )}
              </div>
            </>
          )}
        </section>

        <section id="ceka-naplatu" aria-labelledby="naplata-naslov" className="kartica xl:flex-1 min-w-0 px-4 py-4 md:px-[22px] md:py-5 scroll-mt-20">
          <div className="flex items-center justify-between gap-3">
            <h3 id="naplata-naslov" className="text-base font-semibold text-gray-900">Čeka naplatu</h3>
            {cekaNaplatu.length > 0 && (
              <span className="px-[9px] py-0.5 rounded-full bg-warning-surface text-warning-ink text-xs font-semibold whitespace-nowrap tabular-nums">
                {cekaNaplatu.length} {oblik(cekaNaplatu.length, 'pregled', 'pregleda', 'pregleda')} · {iznos(cekaIznos, 0)}
              </span>
            )}
          </div>

          {cekaNaplatu.length === 0 ? (
            <p className="text-sm text-gray-600 mt-3">
              {todayExams.length === 0 ? 'Još nema završenih pregleda danas.' : 'Svi današnji pregledi su naplaćeni.'}
            </p>
          ) : (
            <ul className="mt-2">
              {cekaNaplatu.map((n) => (
                <RedNaplate key={n.exam.id} stavka={n} onNalaz={() => setViewExam(n.exam)} onStampa={() => handlePrintExam(n.exam)}>
                  <button
                    type="button"
                    onClick={() => openPayment(n.exam)}
                    className="h-[34px] px-3.5 rounded-[10px] border border-border bg-white text-gray-900 text-sm font-medium hover:bg-gray-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                  >
                    Naplati
                  </button>
                </RedNaplate>
              ))}
            </ul>
          )}

          {ostaliPregledi.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setOstaliOtvoreni((v) => !v)}
                aria-expanded={ostaliOtvoreni}
                className="w-full flex items-center justify-between gap-3 mt-2 pt-3 border-t border-border text-sm text-gray-600 hover:text-gray-900 text-start rounded-b focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                <span>
                  {naplaceni.length > 0
                    ? `Naplaćeno danas: ${naplaceni.length} ${oblik(naplaceni.length, 'pregled', 'pregleda', 'pregleda')} · ${iznos(naplacenoIznos, 0)}`
                    : `Ostali završeni pregledi: ${ostaliPregledi.length}`}
                </span>
                {ostaliOtvoreni ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />}
              </button>
              {ostaliOtvoreni && (
                <ul className="mt-1">
                  {ostaliPregledi.map((n) => (
                    <RedNaplate key={n.exam.id} stavka={n} onNalaz={() => setViewExam(n.exam)} onStampa={() => handlePrintExam(n.exam)}>
                      {BREND.fiskalizacija && (fiscalData[n.exam.id]?.success || (n.exam.appointment_id && fiscalByAppointment[n.exam.appointment_id]?.success)) && (
                        <button
                          type="button"
                          onClick={() => void kopijaRacuna(n.exam)}
                          disabled={stampac.isPrinting}
                          className="w-8 h-8 grid place-items-center rounded-lg text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
                          aria-label={`Štampaj kopiju fiskalnog računa: ${n.exam.patient ? `${n.exam.patient.ime} ${n.exam.patient.prezime}` : 'pacijent'}`}
                          title="Kopija fiskalnog računa (80 mm)"
                        >
                          <Receipt size={16} strokeWidth={1.5} aria-hidden="true" />
                        </button>
                      )}
                      <span className="inline-flex items-center gap-1 text-sm text-gray-600 whitespace-nowrap">
                        {n.placenoSve && n.ukupno > 0
                          ? <><CheckCircle size={15} className="text-success-ink" aria-hidden="true" /> Plaćeno</>
                          : 'Bez iznosa'}
                      </span>
                    </RedNaplate>
                  ))}
                </ul>
              )}
            </>
          )}
        </section>
      </div>

      {/* ====== OSOBLJE DANAS — horizontalni scroll ====== */}
      {todayStaff.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-gray-700 mb-3">Osoblje danas</h3>
          <div className="flex gap-4 overflow-x-auto pb-2">
            {todayStaff.map((d) => (
              <div key={d.id} className="kartica p-4 min-w-[160px] flex flex-col items-center text-center shrink-0">
                {d.slika ? (
                  <img src={d.slika} alt={d.ime} className="w-14 h-14 rounded-full object-cover mb-2" />
                ) : (
                  <div className="w-14 h-14 rounded-full flex items-center justify-center text-white font-bold mb-2" style={{ backgroundColor: d.boja }}>
                    {d.ime.charAt(0)}{d.prezime.charAt(0)}
                  </div>
                )}
                <p className="text-sm font-semibold text-gray-900 truncate w-full">
                  {d.titula ? `${d.titula} ` : ''}{d.ime} {d.prezime.charAt(0)}.
                </p>
                <p className="text-xs text-gray-500">{d.aptCount} termina</p>
                {d.revenue > 0 && <p className="text-xs text-primary-700 font-semibold mt-0.5">{iznos(d.revenue, 0)}</p>}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Fiscal rezultat toast */}
      {fiscalResult && (
        <div className={`fixed bottom-6 right-6 z-50 max-w-sm p-4 rounded-xl shadow-lg border ${
          fiscalResult.result.success
            ? 'bg-green-50 border-green-200'
            : 'bg-red-50 border-red-200'
        }`}>
          <div className="flex items-start gap-3">
            {fiscalResult.result.success ? (
              <CheckCircle size={20} className="text-green-600 shrink-0 mt-0.5" />
            ) : (
              <XCircle size={20} className="text-red-600 shrink-0 mt-0.5" />
            )}
            <div>
              <p className={`text-sm font-medium ${fiscalResult.result.success ? 'text-green-800' : 'text-red-800'}`}>
                {fiscalResult.result.success ? 'Fiskalizacija uspješna!' : 'Fiskalizacija neuspješna'}
              </p>
              {fiscalResult.result.fic && (
                <p className="text-xs text-green-600 mt-1">FIC: {fiscalResult.result.fic}</p>
              )}
              {fiscalResult.result.invoiceNumber && (
                <p className="text-xs text-green-600">Račun: {fiscalResult.result.invoiceNumber}</p>
              )}
              {fiscalResult.result.error && (
                <p className="text-xs text-red-600 mt-1">{fiscalResult.result.error}</p>
              )}
              {fiscalResult.stampa && (
                <p className={`text-xs mt-1 ${fiscalResult.stampa.ok ? 'text-green-700' : 'text-red-700'}`}>{fiscalResult.stampa.tekst}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {stampaPoruka && (
        <div role="status" className={`fixed bottom-6 right-6 z-50 max-w-sm p-4 rounded-xl shadow-lg border text-sm ${
          stampaPoruka.ok ? 'bg-green-50 border-green-200 text-green-800' : 'bg-red-50 border-red-200 text-red-800'
        }`}>
          {stampaPoruka.tekst}
        </div>
      )}

      {/* Payment modal */}
      {payExam && (
        <Modal isOpen onClose={() => setPayExam(null)} title="Naplata" size="md">
          <div className="space-y-4">
            {/* Pacijent */}
            <div className="flex items-center justify-between">
              <p className="font-semibold text-gray-900 text-base">
                {payExam.patient ? `${payExam.patient.ime} ${payExam.patient.prezime}` : 'Pacijent'}
              </p>
              {payExam.patient?.popust && payExam.patient.popust > 0 && (
                <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-100">
                  Stalni popust {payExam.patient.popust}%
                </span>
              )}
            </div>

            {/* Sumarni pregled sa inline popust kontrolom */}
            <div className="bg-gray-50 border border-gray-200 rounded-xl divide-y divide-gray-200">
              {/* Stavke */}
              <div className="px-4 py-3 space-y-1 text-sm">
                {payExam.appointmentServices?.map((svc: any) => (
                  <div key={svc.id} className="flex justify-between text-gray-600">
                    <span className="truncate pr-2">{svc.naziv} {svc.kolicina > 1 ? `x${svc.kolicina}` : ''}</span>
                    <span className="tabular-nums shrink-0">{iznosSaKodom((Number(svc.cijena) * (Number(svc.kolicina) || 1)), 2)}</span>
                  </div>
                ))}
              </div>

              {/* Osnovica */}
              <div className="px-4 py-2 flex justify-between text-sm text-gray-600">
                <span>Osnovica</span>
                <span className="tabular-nums">{iznosSaKodom(payBruto, 2)}</span>
              </div>

              {/* Popust row — subtilan inline input */}
              <div className="px-4 py-2 flex items-center justify-between text-sm group">
                <div className="flex items-center gap-2 text-gray-600">
                  <Tag size={12} className="text-gray-500" />
                  <span>Popust</span>
                  <div className="relative w-14">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={payPopust}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        setPayPopust(val);
                        setPayAmount(Math.max(0, payBruto * (1 - val / 100)));
                      }}
                      className="w-full px-1.5 py-0.5 pr-4 text-right text-sm font-semibold text-gray-900 bg-white border border-control rounded focus:outline-none focus:ring-1 focus:ring-focus focus:border-primary-500 tabular-nums"
                    />
                    <span className="absolute right-1 top-1/2 -translate-y-1/2 text-xs text-gray-500 pointer-events-none">%</span>
                  </div>
                  {payExam.patient?.popust && payExam.patient.popust > 0 && payPopust !== payExam.patient.popust && (
                    <button
                      type="button"
                      onClick={() => {
                        const val = payExam.patient!.popust;
                        setPayPopust(val);
                        setPayAmount(Math.max(0, payBruto * (1 - val / 100)));
                      }}
                      className="text-xs text-primary-700 hover:text-primary-800 underline"
                    >
                      stalni {payExam.patient.popust}%
                    </button>
                  )}
                </div>
                <span className={`tabular-nums ${payPopust > 0 ? 'text-emerald-700 font-medium' : 'text-gray-500'}`}>
                  {payPopust > 0 ? `−${iznosSaKodom(payPopustIznos)}` : '—'}
                </span>
              </div>

              {/* Za naplatu */}
              <div className="px-4 py-3 flex justify-between items-center bg-white rounded-b-xl">
                <span className="text-sm font-semibold text-gray-700">Za naplatu</span>
                <span className="text-lg font-bold text-gray-900 tabular-nums">{iznosSaKodom(payZaNaplatu, 2)}</span>
              </div>
            </div>

            {/* Iznos uplate */}
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-[0.08em] mb-1.5">Koliko pacijent plaća</label>
              <div className="relative">
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(Number(e.target.value))}
                  className="w-full px-3 py-2.5 pr-12 border border-control rounded-lg text-base font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-focus focus:border-primary-500 tabular-nums"
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-500 pointer-events-none">{VALUTA}</span>
              </div>
            </div>

            {/* Nacin placanja — smirenije */}
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-[0.08em] mb-1.5">Način plaćanja</label>
              <div className="grid grid-cols-2 gap-2">
                {([
                  ['gotovina', 'Gotovina'],
                  ['kartica', 'Kartica'],
                  ['bon', 'Vaučer'],
                  ['transfer', 'Prenos na račun'],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={payMethod === id}
                    onClick={() => { setPayMethod(id); if (id === 'bon' || id === 'transfer') setPayFiskalizuj(false); }}
                    className={`px-4 py-2.5 rounded-lg text-sm font-medium border transition-all
                      ${payMethod === id
                        ? 'border-gray-900 bg-gray-900 text-white'
                        : 'border-gray-200 bg-white text-gray-600 hover:border-gray-300'
                      }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {payMethod === 'bon' && (
              <VoucherField
                value={payVaucer}
                onChange={(v) => {
                  setPayVaucer(v);
                  if (v && payAmount > v.preostalo) setPayAmount(v.preostalo);
                }}
              />
            )}

            {/* Fiskalizacija — kompaktniji toggle */}
            {payMozeFiskal && <div
              onClick={() => setPayFiskalizuj(!payFiskalizuj)}
              className={`flex items-center justify-between px-4 py-2.5 rounded-lg border cursor-pointer transition-all
                ${payFiskalizuj
                  ? 'border-amber-300 bg-amber-50/60'
                  : 'border-gray-200 bg-white hover:border-gray-300'
                }`}
            >
              <div className="flex items-center gap-2.5">
                <Receipt size={16} className={payFiskalizuj ? 'text-amber-600' : 'text-gray-500'} />
                <div>
                  <p className={`text-sm font-medium ${payFiskalizuj ? 'text-amber-900' : 'text-gray-700'}`}>
                    Fiskalizacija
                  </p>
                  <p className="text-xs text-gray-500">Izdaj fiskalni račun</p>
                </div>
              </div>
              <div className={`w-9 h-5 rounded-full transition-colors relative ${payFiskalizuj ? 'bg-amber-500' : 'bg-gray-300'}`}>
                <div className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${payFiskalizuj ? 'translate-x-4' : 'translate-x-0.5'}`} />
              </div>
            </div>}

            {/* Upozorenje za dug */}
            {payAmount < payZaNaplatu - 0.01 && payAmount > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
                <AlertTriangle size={16} className="text-red-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold text-red-700">
                    Preostaje dug: {iznosSaKodom((payZaNaplatu - payAmount), 2)}
                  </p>
                  <p className="text-xs text-red-600 mt-0.5">
                    Kreirace se dugovanje za {payExam.patient?.ime} {payExam.patient?.prezime}.
                  </p>
                </div>
              </div>
            )}

            {/* Napomena */}
            <div>
              <label className="block text-xs font-semibold text-gray-500 uppercase tracking-[0.08em] mb-1.5">Napomena (opciono)</label>
              <textarea
                value={payNapomena}
                onChange={(e) => setPayNapomena(e.target.value)}
                rows={2}
                className="w-full px-3 py-2 border border-control rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-focus focus:border-primary-500 resize-none"
                placeholder="Opciona bilješka..."
              />
            </div>

            {/* Dugmad */}
            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <Button variant="secondary" onClick={() => setPayExam(null)}>Otkaži</Button>
              <Button onClick={handlePaySubmit} disabled={paySaving || payAmount <= 0}>
                {paySaving ? 'Obrada...' : `Naplati ${iznosSaKodom(payAmount)}`}
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Modal za pregled nalaza + naplata */}
      {viewExam && (
        <Modal isOpen onClose={() => setViewExam(null)} title="Nalaz pregleda" size="lg">
          <div className="space-y-4 text-sm">
            <div className="bg-gray-50 rounded-lg p-3">
              <p className="font-medium text-gray-900">
                {viewExam.patient ? `${viewExam.patient.ime} ${viewExam.patient.prezime}` : ''}
              </p>
              <p className="text-xs text-gray-500">
                {viewExam.doctor ? `${viewExam.doctor.titula || 'Dr'} ${viewExam.doctor.ime} ${viewExam.doctor.prezime}` : ''}
                {viewExam.datum ? ` — ${format(parseISO(viewExam.datum), 'dd.MM.yyyy.')}` : ''}
              </p>
            </div>

            {/* Usluge i cijena */}
            {viewExam.appointmentServices && viewExam.appointmentServices.length > 0 && (
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-3">
                <p className="text-xs font-semibold text-blue-700 uppercase mb-2">Usluge — za naplatu</p>
                {viewExam.appointmentServices.map((svc: any) => (
                  <div key={svc.id} className="flex justify-between text-sm">
                    <span className="text-blue-800">{svc.naziv} {svc.kolicina > 1 ? `x${svc.kolicina}` : ''}</span>
                    <span className="font-medium text-blue-900">{iznosSaKodom(Number(svc.ukupno), 2)}</span>
                  </div>
                ))}
                <div className="flex justify-between font-bold border-t border-blue-200 pt-1 mt-2 text-sm">
                  <span className="text-blue-800">Ukupno za naplatu</span>
                  <span className="text-blue-900">{iznosSaKodom(viewExam.appointmentTotal, 2)}</span>
                </div>
              </div>
            )}

            {viewExam.razlog_dolaska && (
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase mb-1">Razlog dolaska</p>
                <p className="text-gray-700 whitespace-pre-wrap">{viewExam.razlog_dolaska}</p>
              </div>
            )}
            {viewExam.nalaz && (
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase mb-1">Nalaz / Procedura</p>
                <p className="text-gray-700 whitespace-pre-wrap">{viewExam.nalaz}</p>
              </div>
            )}
            {viewExam.terapija && (
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase mb-1">Terapija</p>
                <p className="text-gray-700 whitespace-pre-wrap">{viewExam.terapija}</p>
              </div>
            )}
            {viewExam.preporuke && (
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase mb-1">Preporuke</p>
                <p className="text-gray-700 whitespace-pre-wrap">{viewExam.preporuke}</p>
              </div>
            )}
            {viewExam.kontrolni_pregled && (
              <div>
                <p className="text-xs font-semibold text-gray-500 uppercase mb-1">Kontrolni pregled</p>
                <p className="text-gray-700">{viewExam.kontrolni_pregled}</p>
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => { setViewExam(null); handlePrintExam(viewExam); }}>
                <Printer size={16} /> Štampaj
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

// ---------- pomoćno za Početnu ----------

const MJESECA = ['januara', 'februara', 'marta', 'aprila', 'maja', 'juna', 'jula', 'avgusta', 'septembra', 'oktobra', 'novembra', 'decembra'];
const DANI_SLOVA = ['P', 'U', 'S', 'Č', 'P', 'S', 'N'];
const REDOVA = 5;

const DUGME_TIHO = 'items-center gap-2 h-10 ps-3.5 pe-4 rounded-xl border border-border bg-white text-gray-900 text-sm font-medium hover:bg-gray-50 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';

const PODLOGA_TEAL = 'bg-[radial-gradient(120%_90%_at_100%_100%,var(--color-primary-100),var(--color-primary-50)_45%,var(--color-surface))]';
const PODLOGA_ZUTA = 'bg-[radial-gradient(120%_90%_at_100%_100%,var(--color-warning-surface),color-mix(in_oklab,var(--color-warning-surface)_45%,var(--color-surface))_50%,var(--color-surface))]';
const PODLOGA_ZELENA = 'bg-[radial-gradient(120%_90%_at_100%_100%,var(--color-success-surface),color-mix(in_oklab,var(--color-success-surface)_45%,var(--color-surface))_50%,var(--color-surface))]';

/** d = završen, n = u toku, u = predstoji, x = otkazan ili nije došao */
type VrstaTermina = 'd' | 'n' | 'u' | 'x';
function vrstaTermina(status: AppointmentStatus): VrstaTermina {
  if (status === 'zavrsen') return 'd';
  if (status === 'u_toku') return 'n';
  if (status === 'otkazan' || status === 'nije_dosao') return 'x';
  return 'u';
}
const BOJA_TERMINA: Record<VrstaTermina, string> = {
  d: 'color-mix(in oklab, var(--color-success) 60%, var(--color-surface))',
  n: 'var(--color-primary-700)',
  u: 'color-mix(in oklab, var(--color-info-ink) 38%, var(--color-surface))',
  x: 'var(--color-gray-300)',
};

/** 1 termin, 2–4 termina, 5+ termina (21 termin, 22 termina…) */
function oblik(n: number, jedan: string, par: string, vise: string): string {
  const j = n % 10;
  const s = n % 100;
  if (j === 1 && s !== 11) return jedan;
  if (j >= 2 && j <= 4 && (s < 12 || s > 14)) return par;
  return vise;
}

const cijelo = (v: number) => Math.round(v).toLocaleString(BREND.locale);
const inicijali = (p?: Patient) => (p ? `${p.ime.charAt(0)}${p.prezime.charAt(0)}`.toUpperCase() : '–');

function Plocica({ naslov, vrijednost, jedinica, opis, podloga = '', onClick, children }: {
  naslov: string;
  vrijednost: string | number;
  jedinica?: string;
  opis: string;
  podloga?: string;
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  const sadrzaj = (
    <>
      <span className="flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-gray-900">{naslov}</span>
        {onClick && <ArrowUpRight size={15} strokeWidth={1.75} className="text-gray-600 shrink-0" aria-hidden="true" />}
      </span>
      <span className="block text-[2rem] md:text-[2.5rem] font-semibold tracking-[-0.025em] leading-[1.1] mt-1.5 tabular-nums text-gray-900">
        {vrijednost}
        {jedinica && <span className="text-base font-medium tracking-normal text-gray-600 ms-1">{jedinica}</span>}
      </span>
      <span className="block text-[13px] text-gray-600 mt-0.5">{opis}</span>
      <span className="block mt-auto pt-2">{children}</span>
    </>
  );
  const klase = `kartica relative flex flex-col text-start min-h-[176px] md:h-[202px] px-3.5 md:px-[18px] py-3.5 md:py-4 overflow-hidden ${podloga}`;
  return onClick ? (
    <button type="button" onClick={onClick} className={`${klase} focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus`}>
      {sadrzaj}
    </button>
  ) : (
    <div className={klase}>{sadrzaj}</div>
  );
}

function RedNaplate({ stavka, onNalaz, onStampa, children }: {
  stavka: {
    exam: { patient?: Patient; appointmentServices?: { naziv: string }[] };
    ukupno: number; placeno: number; dug: number; djelimicno: boolean; ceka: boolean; vrijeme: string;
  };
  onNalaz: () => void;
  onStampa: () => void;
  children: React.ReactNode;
}) {
  const { exam } = stavka;
  const usluge = exam.appointmentServices?.map((s) => s.naziv).join(', ');
  const ime = exam.patient ? `${exam.patient.ime} ${exam.patient.prezime}` : 'Pacijent';
  const fokus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus';
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-[9px]">
      <span
        className={`w-9 h-9 rounded-full grid place-items-center text-xs font-semibold shrink-0 ${
          stavka.ceka ? 'bg-warning-surface text-warning-ink' : 'bg-success-surface text-success-ink'
        }`}
        aria-hidden="true"
      >
        {inicijali(exam.patient)}
      </span>
      <span className="flex-1 min-w-[7rem] leading-[1.3]">
        <button
          type="button"
          onClick={onNalaz}
          title="Pogledaj nalaz"
          className={`block max-w-full text-sm font-semibold text-gray-900 truncate text-start rounded underline-offset-2 hover:underline ${fokus}`}
        >
          {ime}
        </button>
        <span className="block text-[13px] text-gray-600 truncate" title={usluge}>
          {[usluge, stavka.vrijeme].filter(Boolean).join(' · ') || 'Pregled'}
        </span>
      </span>
      {stavka.ukupno > 0 && (
        <span className="text-end leading-[1.3]">
          <span className="block text-sm font-semibold text-gray-900 tabular-nums whitespace-nowrap">
            {iznos(stavka.djelimicno ? stavka.dug : stavka.ukupno, 0)}
          </span>
          {stavka.djelimicno && (
            <span className="block text-xs text-gray-600 tabular-nums whitespace-nowrap">plaćeno {iznos(stavka.placeno, 0)}</span>
          )}
        </span>
      )}
      <span className="flex items-center gap-1.5 ms-auto">
        <button
          type="button"
          onClick={onStampa}
          className={`w-8 h-8 grid place-items-center rounded-lg text-gray-600 hover:text-gray-900 hover:bg-gray-100 transition-colors ${fokus}`}
          aria-label={`Štampaj nalaz: ${ime}`}
          title="Štampaj nalaz"
        >
          <Printer size={16} strokeWidth={1.5} aria-hidden="true" />
        </button>
        {children}
      </span>
    </li>
  );
}
