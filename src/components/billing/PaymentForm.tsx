import { useState, useMemo, useEffect } from 'react';
import { AlertTriangle, Receipt, Tag } from 'lucide-react';
import Modal from '../ui/Modal';
import Button from '../ui/Button';
import { useBilling } from '../../contexts/BillingContext';
import { supabase } from '../../lib/supabase';
import type { Appointment, PaymentMethod, Vaucer } from '../../types';
import { useAuth } from '../../contexts/AuthContext';
import { iskoristiVaucer } from '../../lib/payments';
import VoucherField from './VoucherField';
import { usePatients } from '../../contexts/PatientsContext';
import { BREND, VALUTA, iznosSaKodom } from '../../lib/brend';
import { obavijesti } from '../ui/dijalozi';
import Textarea from '../ui/Textarea';
import { useCalendar } from '../../contexts/CalendarContext';
import { usePrinter } from '../../contexts/PrinterContext';
import { fiscalizeInvoice, loadTeconioCertificate, type FiscalResult } from '../../lib/fiscalService';
import { stavkeZaFiskal, stampajFiskalniRacun, ljekarNaRacunu } from '../../lib/fiskalniRacun';

interface PaymentFormProps {
  isOpen: boolean;
  onClose: () => void;
  appointment: Appointment;
}

export default function PaymentForm({ isOpen, onClose, appointment }: PaymentFormProps) {
  const { patients } = usePatients();
  const { user } = useAuth();
  const { addPayment, getAppointmentBalance } = useBilling();
  const { doctors } = useCalendar();
  const stampac = usePrinter();
  const balance = getAppointmentBalance(appointment);
  const patient = patients.find((p) => p.id === appointment.patient_id);

  // Bruto (bez ikakvog popusta) = sum(cijena * kolicina) — ignorise vec primijenjeni popust
  // u svc.ukupno jer omoguci ljekaru da override popusta pri naplati.
  const bruto = useMemo(() =>
    (appointment.services || []).reduce((s, svc) => s + (svc.cijena * (svc.kolicina || 1)), 0),
    [appointment.services],
  );

  // Popust: default = patient.popust (npr. 10%), editabilan u formi
  const [popust, setPopust] = useState<number>(patient?.popust || 0);
  const popustIznos = bruto * (popust / 100);
  // Za naplatu = bruto - popust (umjesto balance.total koji je koristio svc.ukupno koji moze
  // biti zastarjeli popust snimljen pri kreiranju termina).
  const zaNaplatu = Math.max(0, bruto - popustIznos);
  const preostaloZaNaplatu = Math.max(0, zaNaplatu - balance.paid);

  const [iznos, setIznos] = useState(preostaloZaNaplatu > 0 ? preostaloZaNaplatu : 0);
  const [nacinPlacanja, setNacinPlacanja] = useState<'gotovina' | 'kartica' | 'bon' | 'transfer'>('gotovina');
  const [vaucer, setVaucer] = useState<Vaucer | null>(null);
  // Fiskalni račun je uključen sam za gotovinu i karticu; ko ga neće, isključi ga.
  const [fiskalizuj, setFiskalizuj] = useState(true);
  const [napomena, setNapomena] = useState('');
  const [saving, setSaving] = useState(false);
  // Postojeci aktivan dug ovog pacijenta — prikazujemo u crvenom warning-u
  // kako bi recepcija vidjela da ce se novi dug nadovezati na postojeci
  const [existingDebt, setExistingDebt] = useState<number | null>(null);

  useEffect(() => {
    if (!appointment.patient_id) return;
    let cancelled = false;
    (async () => {
      const { data } = await supabase
        .from('dugovanja')
        .select('preostalo')
        .eq('patient_id', appointment.patient_id)
        .eq('status', 'aktivan')
        .order('datum_nastanka', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!cancelled) setExistingDebt(data ? Number(data.preostalo || 0) : 0);
    })();
    return () => { cancelled = true; };
  }, [appointment.patient_id]);

  const remaining = preostaloZaNaplatu - iznos;
  const willCreateDebt = remaining > 0.01;

  // Vaucer i prenos na racun se ne fiskalizuju na ovom mjestu.
  // Fiskalizacija je crnogorska (EFI); klinika bez nje (Doran, Srbija) ne vidi prekidač.
  const mozeFiskal = BREND.fiskalizacija && (nacinPlacanja === 'gotovina' || nacinPlacanja === 'kartica');

  function getPaymentMethod(): PaymentMethod {
    if (nacinPlacanja === 'bon' || nacinPlacanja === 'transfer') return nacinPlacanja;
    if (fiskalizuj && mozeFiskal) {
      return nacinPlacanja === 'kartica' ? 'kartica_fiskalni' : 'gotovina_fiskalni';
    }
    return nacinPlacanja;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (iznos <= 0) return;
    if (nacinPlacanja === 'bon') {
      if (!vaucer) { void obavijesti('Provjerite broj vaučera prije naplate.'); return; }
      if (iznos > vaucer.preostalo + 0.001) {
        void obavijesti(`Na vaučeru je ostalo ${iznosSaKodom(vaucer.preostalo, 2)}. Ostatak naplatite drugim načinom.`);
        return;
      }
    }
    setSaving(true);

    const metoda = getPaymentMethod();

    // Vaucer skidamo prvi (atomicno u bazi) — ako je u medjuvremenu potrosen, naplata se ne evidentira.
    if (nacinPlacanja === 'bon' && vaucer) {
      try {
        await iskoristiVaucer(vaucer.id, iznos, null, user?.id);
      } catch (err) {
        setSaving(false);
        void obavijesti('Vaučer nije prihvaćen: ' + (err instanceof Error ? err.message : ''));
        return;
      }
    }

    // Ako je popust pri naplati drugaciji od onog u appointment_services, sinhronizuj ga u DB
    // tako da buduci izvjestaji i istorija pacijenta prikazuju tacnu vrijednost.
    if (appointment.services && appointment.services.length > 0) {
      const servicesUpdated = appointment.services.map((svc) => ({
        id: svc.id,
        popust,
        ukupno: svc.cijena * (svc.kolicina || 1) * (1 - popust / 100),
      }));
      for (const s of servicesUpdated) {
        await supabase
          .from('appointment_services')
          .update({ popust: s.popust, ukupno: s.ukupno })
          .eq('id', s.id);
      }
    }

    // Fiskalni račun: šalje se poreskoj prije snimanja uplate; uplata se snima i kad fiskalizacija ne uspije.
    const izdajRacun = fiskalizuj && mozeFiskal;
    const fiskalStavke = stavkeZaFiskal(appointment.services, popust);
    let fiskal: FiscalResult | null = null;
    if (izdajRacun) {
      if (fiskalStavke.length === 0) {
        fiskal = { success: false, error: 'Termin nema usluga za fiskalni račun.' };
      } else {
        try {
          await loadTeconioCertificate();
          fiskal = await fiscalizeInvoice(fiskalStavke, [{ method: nacinPlacanja === 'kartica' ? 'CARD' : 'BANKNOTE', amount: iznos }]);
        } catch (err) {
          fiskal = { success: false, error: err instanceof Error ? err.message : 'Greška pri fiskalizaciji' };
        }
      }
    }

    const paymentId = await addPayment({
      id: `pay-${Date.now()}`,
      appointment_id: appointment.id,
      iznos,
      metoda,
      napomena: napomena || undefined,
      datum: new Date().toISOString(),
      fiskalni_status: izdajRacun ? (fiskal?.success ? 'success' : 'failed') : undefined,
      fiskalni_broj: fiskal?.invoiceNumber,
      fic: fiskal?.fic,
      iic: fiskal?.iic,
      qr_code_url: fiskal?.qrCodeUrl,
      vaucer_id: nacinPlacanja === 'bon' ? vaucer?.id : undefined,
      naplatio_user_id: user?.id,
    });
    if (paymentId && nacinPlacanja === 'bon' && vaucer) {
      await supabase.from('vaucer_promjene').update({ payment_id: paymentId })
        .eq('vaucer_id', vaucer.id).is('payment_id', null).eq('tip', 'iskoristenje');
    }

    // Ako je placeno manje od ukupnog — kreiraj/azuriraj dugovanje.
    // Ako pacijent vec ima AKTIVAN dug, merge-uje se na postojeci red
    // (jedan pacijent = jedna aktivna stavka koja se akumulira),
    // umjesto da se pravi novi red po terminu.
    if (willCreateDebt && appointment.patient_id) {
      const serviceNames = appointment.services?.map((s) => s.naziv).join(', ') || 'Usluge';
      const datum = new Date().toLocaleDateString('sr-Latn');
      const opisLine = `${datum}: ${serviceNames} — placeno ${iznos.toFixed(0)}e od ${zaNaplatu.toFixed(0)}e${popust > 0 ? ` (popust ${popust}%)` : ''} (dug +${remaining.toFixed(0)}e)`;

      const { data: existing } = await supabase
        .from('dugovanja')
        .select('id, iznos, preostalo, opis, napomena')
        .eq('patient_id', appointment.patient_id)
        .eq('status', 'aktivan')
        .order('datum_nastanka', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (existing) {
        // Dopuni postojeci aktivan dug
        const novoPreostalo = Number(existing.preostalo || 0) + remaining;
        const noviIznos = Number(existing.iznos || 0) + remaining;
        const noviOpis = existing.opis ? `${existing.opis}\n${opisLine}` : opisLine;
        const novaNapomena = napomena
          ? (existing.napomena ? `${existing.napomena}\n${datum}: ${napomena}` : `${datum}: ${napomena}`)
          : existing.napomena;

        await supabase
          .from('dugovanja')
          .update({
            iznos: noviIznos,
            preostalo: novoPreostalo,
            opis: noviOpis,
            napomena: novaNapomena,
          })
          .eq('id', existing.id);
      } else {
        // Nema aktivnog duga — napravi novi
        await supabase.from('dugovanja').insert({
          patient_id: appointment.patient_id,
          iznos: remaining,
          preostalo: remaining,
          opis: opisLine,
          datum_nastanka: new Date().toISOString().slice(0, 10),
          status: 'aktivan',
          napomena: napomena || null,
        });
      }
    }

    // Štampa računa poslije naplate; recepcija dobija poruku samo kad nešto nije u redu.
    if (izdajRacun && fiskal) {
      if (!fiskal.success) {
        void obavijesti(`Uplata je sačuvana, ali fiskalni račun nije izdat: ${fiskal.error ?? 'nepoznata greška'}.`);
      } else {
        const ljekar = ljekarNaRacunu(doctors.find((d) => d.id === appointment.doctor_id));
        const r = await stampajFiskalniRacun(stampac, fiskalStavke, fiskal, { datum: new Date(), kartica: nacinPlacanja === 'kartica', ljekar });
        if (!r.ok) void obavijesti(`Fiskalni račun ${fiskal.invoiceNumber} je izdat. ${r.tekst} Kopiju možete odštampati sa Početne.`);
      }
    }

    setSaving(false);
    onClose();
  }

  return (
    <Modal isOpen={isOpen} onClose={onClose} title="Naplata" size="md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Pacijent */}
        <div className="flex items-center justify-between">
          <p className="font-semibold text-gray-900 text-base">
            {patient ? `${patient.ime} ${patient.prezime}` : 'Pacijent'}
          </p>
          {patient && patient.popust > 0 && (
            <span className="text-xs px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 font-semibold border border-emerald-100">
              Stalni popust {patient.popust}%
            </span>
          )}
        </div>

        {/* Sumarni pregled sa inline popust kontrolom */}
        <div className="bg-gray-50 border border-gray-200 rounded-xl divide-y divide-gray-200">
          {/* Stavke */}
          {appointment.services && appointment.services.length > 0 && (
            <div className="px-4 py-3 space-y-1 text-sm">
              {appointment.services.map((svc) => (
                <div key={svc.id} className="flex justify-between text-gray-600">
                  <span className="truncate pr-2">{svc.naziv} {svc.kolicina > 1 ? `x${svc.kolicina}` : ''}</span>
                  <span className="tabular-nums shrink-0">{iznosSaKodom((svc.cijena * (svc.kolicina || 1)), 2)}</span>
                </div>
              ))}
            </div>
          )}

          {/* Osnovica */}
          <div className="px-4 py-2 flex justify-between text-sm text-gray-600">
            <span>Osnovica</span>
            <span className="tabular-nums">{iznosSaKodom(bruto, 2)}</span>
          </div>

          {/* Popust — inline suptilan input */}
          <div className="px-4 py-2 flex items-center justify-between text-sm">
            <div className="flex items-center gap-2 text-gray-600">
              <Tag size={12} className="text-gray-500" />
              <span>Popust</span>
              <div className="relative w-14">
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={popust}
                  onChange={(e) => {
                    const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                    setPopust(val);
                    const newZaNaplatu = bruto * (1 - val / 100);
                    const newPreostalo = Math.max(0, newZaNaplatu - balance.paid);
                    setIznos(newPreostalo);
                  }}
                  className="w-full px-1.5 py-0.5 pr-4 text-right text-sm font-semibold text-gray-900 bg-white border border-control rounded focus:outline-none focus:ring-1 focus:ring-focus focus:border-primary-500 tabular-nums"
                />
                <span className="absolute right-1 top-1/2 -translate-y-1/2 text-xs text-gray-500 pointer-events-none">%</span>
              </div>
              {patient && patient.popust > 0 && popust !== patient.popust && (
                <button
                  type="button"
                  onClick={() => {
                    const val = patient.popust;
                    setPopust(val);
                    const newZaNaplatu = bruto * (1 - val / 100);
                    const newPreostalo = Math.max(0, newZaNaplatu - balance.paid);
                    setIznos(newPreostalo);
                  }}
                  className="text-xs text-primary-700 hover:text-primary-800 underline"
                >
                  stalni {patient.popust}%
                </button>
              )}
            </div>
            <span className={`tabular-nums ${popust > 0 ? 'text-emerald-700 font-medium' : 'text-gray-500'}`}>
              {popust > 0 ? `−${iznosSaKodom(popustIznos)}` : '—'}
            </span>
          </div>

          {/* Vec placeno */}
          {balance.paid > 0 && (
            <div className="px-4 py-2 flex justify-between text-sm text-green-600">
              <span>Već plaćeno</span>
              <span className="tabular-nums">−{iznosSaKodom(balance.paid, 2)}</span>
            </div>
          )}

          {/* Za naplatu */}
          <div className="px-4 py-3 flex justify-between items-center bg-white rounded-b-xl">
            <span className="text-sm font-semibold text-gray-700">Za naplatu</span>
            <span className="text-lg font-bold text-gray-900 tabular-nums">{iznosSaKodom(preostaloZaNaplatu, 2)}</span>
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
              value={iznos}
              onChange={(e) => setIznos(Number(e.target.value))}
              required
              className="w-full px-3 py-2.5 pr-12 border border-control rounded-lg text-base font-semibold text-gray-900 focus:outline-none focus:ring-2 focus:ring-focus focus:border-primary-500 tabular-nums"
            />
            <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-gray-500 pointer-events-none">{VALUTA}</span>
          </div>
        </div>

        {/* Nacin placanja */}
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-2">Način plaćanja *</label>
          <div className="grid grid-cols-2 gap-2">
            {([
              ['gotovina', 'Gotovina', 'border-green-500 bg-green-50 text-green-700'],
              ['kartica', 'Kartica', 'border-blue-500 bg-blue-50 text-blue-700'],
              ['bon', 'Vaučer', 'border-accent-500 bg-accent-50 text-accent-800'],
              ['transfer', 'Prenos na račun', 'border-primary-500 bg-primary-50 text-primary-800'],
            ] as const).map(([id, label, active]) => (
              <button
                key={id}
                type="button"
                aria-pressed={nacinPlacanja === id}
                onClick={() => { setNacinPlacanja(id); setFiskalizuj(id === 'gotovina' || id === 'kartica'); }}
                className={`px-4 py-3 rounded-xl text-sm font-medium border-2 transition-all
                  ${nacinPlacanja === id ? active : 'border-gray-200 bg-white text-gray-500 hover:border-gray-300'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {nacinPlacanja === 'bon' && (
          <VoucherField
            value={vaucer}
            onChange={(v) => {
              setVaucer(v);
              if (v && iznos > v.preostalo) setIznos(v.preostalo);
            }}
          />
        )}

        {/* Fiskalizacija toggle */}
        {mozeFiskal && <div
          onClick={() => setFiskalizuj(!fiskalizuj)}
          className={`flex items-center justify-between px-4 py-3 rounded-xl border-2 cursor-pointer transition-all
            ${fiskalizuj
              ? 'border-amber-400 bg-amber-50'
              : 'border-gray-200 bg-white hover:border-gray-300'
            }`}
        >
          <div className="flex items-center gap-3">
            <Receipt size={20} className={fiskalizuj ? 'text-amber-600' : 'text-gray-500'} />
            <div>
              <p className={`text-sm font-medium ${fiskalizuj ? 'text-amber-800' : 'text-gray-700'}`}>
                Fiskalizacija
              </p>
              <p className="text-xs text-gray-500">Izdaj fiskalni račun</p>
            </div>
          </div>
          <div className={`w-11 h-6 rounded-full transition-colors relative ${fiskalizuj ? 'bg-amber-500' : 'bg-gray-300'}`}>
            <div className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${fiskalizuj ? 'translate-x-5' : 'translate-x-0.5'}`} />
          </div>
        </div>}

        {/* Upozorenje za dug */}
        {willCreateDebt && (
          <div className="bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
            <AlertTriangle size={18} className="text-red-500 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-red-700">
                Preostaje dug: {iznosSaKodom(remaining, 2)}
              </p>
              {existingDebt !== null && existingDebt > 0 ? (
                <p className="text-xs text-red-600 mt-0.5">
                  {patient?.ime} {patient?.prezime} već ima aktivan dug <strong>{iznosSaKodom(existingDebt, 2)}</strong> —
                  nadovezuje se na njega (novi ukupan: <strong>{iznosSaKodom((existingDebt + remaining), 2)}</strong>).
                </p>
              ) : (
                <p className="text-xs text-red-600 mt-0.5">
                  Kreirace se novo dugovanje za {patient?.ime} {patient?.prezime} u iznosu od {iznosSaKodom(remaining, 2)}.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Napomena */}
        <div>
          <Textarea label="Napomena"
            value={napomena}
            onChange={(e) => setNapomena(e.target.value)}
            rows={2} className="resize-none"
            placeholder="Opciona bilješka..."
          />
        </div>

        {/* Dugmad */}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" type="button" onClick={onClose}>Otkaži</Button>
          <Button type="submit" disabled={saving}>
            {saving ? 'Obrada...' : `Naplati ${iznosSaKodom(iznos)}`}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
