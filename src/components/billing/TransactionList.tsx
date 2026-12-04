import { useState, useEffect } from 'react';
import { format } from 'date-fns';
import { FileText, CreditCard, Receipt } from 'lucide-react';
import Card from '../ui/Card';
import Stat from '../ui/Stat';
import Segmenti from '../ui/Segmenti';
import { supabase } from '../../lib/supabase';
import { METODA_LABELS } from '../../lib/payments';
import { iznos, iznosSaKodom } from '../../lib/brend';

interface ExamWithServices {
  id: string;
  patient_id: string;
  doctor_id: string;
  datum: string;
  appointment_id?: string;
  status: string;
  patient?: { ime: string; prezime: string };
  doctor?: { ime: string; prezime: string; titula?: string };
  services: { naziv: string; kolicina: number; ukupno: number }[];
  total: number;
}

interface PaymentRow {
  id: string;
  appointment_id: string;
  iznos: number;
  metoda: string;
  datum: string;
  fiskalni_status: string | null;
  fiskalizovano: boolean;
  patient_ime?: string;
}

interface DebtSummary {
  totalDug: number;
  aktivnihDuznika: number;
}


export default function TransactionList() {
  const [exams, setExams] = useState<ExamWithServices[]>([]);
  const [paymentsList, setPaymentsList] = useState<PaymentRow[]>([]);
  const [debtSummary, setDebtSummary] = useState<DebtSummary>({ totalDug: 0, aktivnihDuznika: 0 });
  const [loading, setLoading] = useState(true);
  const [period, setPeriod] = useState<'danas' | 'sedmica' | 'mjesec' | 'sve'>('mjesec');
  const [paymentFilter, setPaymentFilter] = useState<'sve' | 'fiskal' | 'nefiskal'>('sve');

  useEffect(() => {
    loadData();
  }, [period]);

  async function loadData() {
    setLoading(true);

    // Date filter
    const now = new Date();
    let dateFrom: string | null = null;
    if (period === 'danas') dateFrom = format(now, 'yyyy-MM-dd');
    else if (period === 'sedmica') {
      const d = new Date(now); d.setDate(d.getDate() - 7);
      dateFrom = format(d, 'yyyy-MM-dd');
    } else if (period === 'mjesec') {
      const d = new Date(now); d.setMonth(d.getMonth() - 1);
      dateFrom = format(d, 'yyyy-MM-dd');
    }

    // Load completed exams with appointment services
    let query = supabase.from('examinations')
      .select('id, patient_id, doctor_id, datum, appointment_id, status, patient:patients(ime, prezime), doctor:doctors(ime, prezime, titula)')
      .eq('status', 'zavrsen')
      .order('datum', { ascending: false });

    if (dateFrom) query = query.gte('datum', dateFrom);

    const { data: examData } = await query;

    // For each exam, load appointment services
    const enriched: ExamWithServices[] = [];
    for (const exam of (examData || [])) {
      let services: { naziv: string; kolicina: number; ukupno: number }[] = [];
      let total = 0;

      if (exam.appointment_id) {
        const { data: svcData } = await supabase
          .from('appointment_services')
          .select('naziv, kolicina, ukupno')
          .eq('appointment_id', exam.appointment_id);
        services = (svcData || []).map((s: any) => ({
          naziv: s.naziv,
          kolicina: Number(s.kolicina) || 1,
          ukupno: Number(s.ukupno) || 0,
        }));
        total = services.reduce((sum, s) => sum + s.ukupno, 0);
      }

      enriched.push({
        ...exam,
        patient: exam.patient as any,
        doctor: exam.doctor as any,
        services,
        total,
      });
    }
    setExams(enriched);

    // Load actual payments in period (iz payments tabele)
    let pQuery = supabase
      .from('payments')
      .select('id, appointment_id, iznos, metoda, datum, fiskalni_status, appointment:appointments(patient:patients(ime, prezime))')
      .order('datum', { ascending: false });
    if (dateFrom) pQuery = pQuery.gte('datum', dateFrom);
    const { data: paysData } = await pQuery;
    const paysList: PaymentRow[] = (paysData || []).map((p: any) => {
      const metoda = p.metoda || '';
      const isFiskal = metoda.endsWith('_fiskalni') || p.fiskalni_status === 'success' || p.fiskalni_status === 'done';
      return {
        id: p.id,
        appointment_id: p.appointment_id,
        iznos: Number(p.iznos) || 0,
        metoda,
        datum: p.datum,
        fiskalni_status: p.fiskalni_status,
        fiskalizovano: isFiskal,
        patient_ime: p.appointment?.patient
          ? `${p.appointment.patient.ime} ${p.appointment.patient.prezime}`
          : undefined,
      };
    });
    setPaymentsList(paysList);

    // Load debt summary
    const { data: debts } = await supabase.from('dugovanja')
      .select('preostalo, patient_id')
      .eq('status', 'aktivan');
    const totalDug = (debts || []).reduce((sum, d) => sum + Number(d.preostalo), 0);
    const aktivnihDuznika = new Set((debts || []).map(d => d.patient_id)).size;
    setDebtSummary({ totalDug, aktivnihDuznika });

    setLoading(false);
  }

  const totalFakturisano = exams.reduce((sum, e) => sum + e.total, 0);
  // Stvarno naplaceno iz payments tabele (ne procjena)
  const totalNaplaceno = paymentsList.reduce((sum, p) => sum + p.iznos, 0);

  // Podjela: fiskalizovano vs bez fiskala
  const fiskalPayments = paymentsList.filter((p) => p.fiskalizovano);
  const neFiskalPayments = paymentsList.filter((p) => !p.fiskalizovano);
  const totalFiskal = fiskalPayments.reduce((sum, p) => sum + p.iznos, 0);
  const totalNeFiskal = neFiskalPayments.reduce((sum, p) => sum + p.iznos, 0);

  const examCount = exams.length;
  const paymentCount = paymentsList.length;

  if (loading) return <div className="text-center py-16 text-gray-500">Učitavanje...</div>;

  const filteredPayments = paymentFilter === 'fiskal'
    ? fiskalPayments
    : paymentFilter === 'nefiskal'
      ? neFiskalPayments
      : paymentsList;

  return (
    <div className="space-y-4 md:space-y-5">
      <Segmenti
        label="Period"
        value={period}
        onChange={setPeriod}
        opcije={[
          { id: 'danas', label: 'Danas' },
          { id: 'sedmica', label: 'Sedmica' },
          { id: 'mjesec', label: 'Mjesec' },
          { id: 'sve', label: 'Sve' },
        ]}
      />

      {/* Zbirovi: 2 po redu na telefonu, 3 pa 6 na računaru */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Stat naslov="Fakturisano" vrijednost={iznos(totalFakturisano, 0)} opis={`${examCount} ${oblik(examCount, 'pregled', 'pregleda', 'pregleda')}`} />
        <Stat naslov="Naplaćeno" vrijednost={iznos(totalNaplaceno, 0)} opis={`${paymentCount} ${oblik(paymentCount, 'uplata', 'uplate', 'uplata')}`} ton="zelena" />
        <Stat naslov="Fiskalizovano" vrijednost={iznos(totalFiskal, 0)} opis={`${fiskalPayments.length} ${oblik(fiskalPayments.length, 'uplata', 'uplate', 'uplata')}`} />
        <Stat naslov="Bez fiskala" vrijednost={iznos(totalNeFiskal, 0)} opis={`${neFiskalPayments.length} ${oblik(neFiskalPayments.length, 'uplata', 'uplate', 'uplata')}`} ton={totalNeFiskal > 0 ? 'zuta' : 'bez'} />
        <Stat naslov="Dug" vrijednost={iznos(debtSummary.totalDug, 0)} opis={`${debtSummary.aktivnihDuznika} ${oblik(debtSummary.aktivnihDuznika, 'dužnik', 'dužnika', 'dužnika')}`} ton={debtSummary.totalDug > 0 ? 'crvena' : 'bez'} />
        <Stat naslov="Prosjek" vrijednost={iznos(examCount > 0 ? totalFakturisano / examCount : 0, 0)} opis="po pregledu" />
      </div>

      {/* Lista zavrsenih pregleda sa cijenama */}
      <Card padding={false}>
        <div className="px-[18px] md:px-6 py-4 border-b border-border flex items-baseline justify-between gap-3">
          <h3 className="text-base font-semibold text-gray-900">Završeni pregledi</h3>
          <span className="text-[13px] text-gray-600 tabular-nums">{exams.length} {oblik(exams.length, 'pregled', 'pregleda', 'pregleda')}</span>
        </div>
        <div className="divide-y divide-border max-h-[500px] overflow-y-auto">
          {exams.length === 0 ? (
            <p className="px-6 py-10 text-sm text-gray-600 text-center">Nema završenih pregleda u ovom periodu.</p>
          ) : (
            exams.map((exam) => (
              <div key={exam.id} className="px-[18px] md:px-6 py-3 flex items-center gap-3 md:gap-4">
                <div aria-hidden="true" className="size-10 bg-primary-50 rounded-full flex items-center justify-center shrink-0">
                  <FileText size={17} className="text-primary-700" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900">
                    {exam.patient ? `${exam.patient.ime} ${exam.patient.prezime}` : 'Nepoznat'}
                  </p>
                  <p className="text-xs text-gray-500">
                    {exam.doctor ? `${exam.doctor.titula || 'Dr'} ${exam.doctor.ime} ${exam.doctor.prezime}` : ''}
                    {exam.services.length > 0 && ` — ${exam.services.map(s => s.naziv).join(', ')}`}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  {exam.total > 0 ? (
                    <p className="text-sm font-semibold text-gray-900 tabular-nums">{iznosSaKodom(exam.total, 2)}</p>
                  ) : (
                    <p className="text-sm text-gray-500 tabular-nums">{iznosSaKodom(0, 0)}</p>
                  )}
                  <p className="text-xs text-gray-500 tabular-nums">{exam.datum}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Lista stvarnih uplata iz payments tabele sa filterom fiskal/bez */}
      <Card padding={false}>
        <div className="px-4 md:px-6 py-3 md:py-4 border-b border-border">
          <div className="flex items-baseline justify-between mb-3 flex-wrap gap-2">
            <h3 className="text-base font-semibold text-gray-900">Uplate</h3>
            <span className="text-[13px] text-gray-600 tabular-nums">
              {filteredPayments.length} uplata · {iznos(filteredPayments.reduce((s, p) => s + p.iznos, 0), 2)}
            </span>
          </div>
          <Segmenti
            label="Vrsta uplate"
            value={paymentFilter}
            onChange={setPaymentFilter}
            opcije={[
              { id: 'sve', label: 'Sve', count: paymentsList.length },
              { id: 'fiskal', label: 'Fiskalne', count: fiskalPayments.length },
              { id: 'nefiskal', label: 'Bez fiskala', count: neFiskalPayments.length },
            ]}
          />
        </div>
        <div className="divide-y divide-border max-h-[500px] overflow-y-auto">
          {filteredPayments.length === 0 ? (
            <p className="px-4 md:px-6 py-10 text-sm text-gray-600 text-center">Nema uplata u ovom periodu.</p>
          ) : (
            filteredPayments.map((p) => (
              <div key={p.id} className="px-3 md:px-6 py-3 flex items-center gap-3">
                <div className={`w-9 h-9 md:w-10 md:h-10 rounded-full flex items-center justify-center shrink-0 ${
                  p.fiskalizovano ? 'bg-success-surface' : 'bg-warning-surface'
                }`}>
                  {p.fiskalizovano ? (
                    <Receipt size={16} className="text-success-ink" aria-hidden="true" />
                  ) : (
                    <CreditCard size={16} className="text-warning-ink" aria-hidden="true" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{p.patient_ime || 'Nepoznat pacijent'}</p>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-xs text-gray-500">{METODA_LABELS[p.metoda.replace('_fiskalni', '')] || p.metoda.replace('_fiskalni', '')}</span>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${
                      p.fiskalizovano ? 'bg-success-surface text-success-ink' : 'bg-warning-surface text-warning-ink'
                    }`}>
                      {p.fiskalizovano ? 'Fiskalna' : 'Bez fiskala'}
                    </span>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-semibold text-gray-900 tabular-nums">{iznos(p.iznos, 2)}</p>
                  <p className="text-xs text-gray-500 tabular-nums">{format(new Date(p.datum), 'dd.MM. HH:mm')}</p>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>
    </div>
  );
}

/** Oblik imenice uz broj: 1 uplata, 2 uplate, 5 uplata. */
function oblik(n: number, jedan: string, par: string, vise: string): string {
  const d = n % 10, dd = n % 100;
  if (d === 1 && dd !== 11) return jedan;
  if (d >= 2 && d <= 4 && (dd < 12 || dd > 14)) return par;
  return vise;
}
