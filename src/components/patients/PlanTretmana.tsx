import { useCallback, useEffect, useState } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import { CalendarPlus, Check, ListPlus, Trash2, X } from 'lucide-react';
import Button from '../ui/Button';
import AppointmentModal from '../calendar/AppointmentModal';
import { useCalendar } from '../../contexts/CalendarContext';
import { useAuth } from '../../contexts/AuthContext';
import {
  NAZIV_STATUSA_PLANA, dodajPlan, izmijeniPlan, obrisiPlan, oznaciUradjen, ucitajPlan, type PlaniraniTretman,
} from '../../lib/planTretmana';
import IconButton from '../ui/IconButton';

// Plan tretmana u kartonu pacijenta i kod ljekara u pregledu.
// Serija (npr. 3 × Morpheus na 4 sedmice): "Urađen" povećava brojač i sam planira sljedeći.

const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl bg-white text-sm focus:outline-none focus:ring-2 focus:ring-focus';
const datumSr = (d: string | null) => (d ? format(parseISO(d), 'dd.MM.yyyy.') : 'bez roka');
const ZA_KOLIKO = [
  { dana: 7, naziv: 'za 1 sedmicu' }, { dana: 14, naziv: 'za 2 sedmice' }, { dana: 28, naziv: 'za 4 sedmice' },
  { dana: 42, naziv: 'za 6 sedmica' }, { dana: 90, naziv: 'za 3 mjeseca' }, { dana: 180, naziv: 'za 6 mjeseci' }, { dana: 365, naziv: 'za godinu' },
];

export default function PlanTretmana({ patientId, defaultDoctorId }: { patientId: string; defaultDoctorId?: string | null }) {
  const { services, sviLjekari } = useCalendar();
  const { user } = useAuth();
  const [plan, setPlan] = useState<PlaniraniTretman[]>([]);
  const [forma, setForma] = useState(false);
  const [serviceId, setServiceId] = useState('');
  const [naziv, setNaziv] = useState('');
  const [za, setZa] = useState(format(addDays(new Date(), 28), 'yyyy-MM-dd'));
  const [broj, setBroj] = useState('1');
  const [razmak, setRazmak] = useState('28');
  const [napomena, setNapomena] = useState('');
  const [zakazi, setZakazi] = useState<PlaniraniTretman | null>(null);
  const [greska, setGreska] = useState('');
  const [prikaziGotove, setPrikaziGotove] = useState(false);

  const osvjezi = useCallback(async () => {
    try { setPlan(await ucitajPlan(patientId)); } catch (e) { setGreska(e instanceof Error ? e.message : 'Plan nije učitan.'); }
  }, [patientId]);
  useEffect(() => { void osvjezi(); }, [osvjezi]);

  async function sacuvaj() {
    setGreska('');
    const usluga = services.find((s) => s.id === serviceId);
    const ime = (usluga?.naziv || naziv).trim();
    if (!ime) return setGreska('Izaberite uslugu ili upišite šta se planira.');
    try {
      await dodajPlan({
        patient_id: patientId, service_id: usluga?.id || null, naziv: ime, doctor_id: defaultDoctorId || null,
        planirano_za: za || null, broj_tretmana: Math.max(1, Number(broj) || 1), razmak_dana: Number(broj) > 1 ? Number(razmak) || null : null,
        napomena: napomena || null, planirao_user_id: user?.id || null,
      });
      setForma(false); setServiceId(''); setNaziv(''); setNapomena(''); setBroj('1');
      await osvjezi();
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Plan nije sačuvan.');
    }
  }

  async function akcija(fn: () => Promise<unknown>) {
    try { await fn(); await osvjezi(); } catch (e) { setGreska(e instanceof Error ? e.message : 'Izmjena nije sačuvana.'); }
  }

  const aktivni = plan.filter((p) => p.status === 'planiran' || p.status === 'zakazan');
  const gotovi = plan.filter((p) => p.status === 'zavrsen' || p.status === 'otkazan');
  const danas = format(new Date(), 'yyyy-MM-dd');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-gray-600">{aktivni.length ? `${aktivni.length} u planu` : 'Nema planiranih tretmana.'}</p>
        {!forma && <Button size="sm" onClick={() => setForma(true)}><ListPlus size={15} /> Planiraj tretman</Button>}
      </div>

      {forma && (
        <div className="rounded-lg border border-border bg-gray-50/60 p-4 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="text-sm sm:col-span-2"><span className="block text-gray-700 font-medium mb-1">Usluga</span>
              <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={POLJE}>
                <option value="">— upišite ispod ili izaberite —</option>
                {services.map((s) => <option key={s.id} value={s.id}>{s.naziv}</option>)}
              </select></label>
            {!serviceId && (
              <label className="text-sm sm:col-span-2"><span className="block text-gray-700 font-medium mb-1">Ili opis</span>
                <input value={naziv} onChange={(e) => setNaziv(e.target.value)} placeholder="npr. kontrola posle filera" className={POLJE} /></label>
            )}
            <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Kada (okvirno)</span>
              <input type="date" value={za} min={danas} onChange={(e) => setZa(e.target.value)} className={POLJE} /></label>
            <div className="text-sm"><span className="block text-gray-700 font-medium mb-1">Brzo</span>
              <div className="flex flex-wrap gap-1.5">
                {ZA_KOLIKO.slice(0, 5).map((z) => (
                  <button key={z.dana} type="button" onClick={() => setZa(format(addDays(new Date(), z.dana), 'yyyy-MM-dd'))}
                    className="px-2 py-1 rounded-md border border-border bg-white text-xs text-gray-700 hover:bg-gray-50">{z.naziv}</button>
                ))}
              </div></div>
            <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Broj tretmana u seriji</span>
              <input type="number" min={1} max={20} value={broj} onChange={(e) => setBroj(e.target.value)} className={POLJE} /></label>
            {Number(broj) > 1 && (
              <label className="text-sm"><span className="block text-gray-700 font-medium mb-1">Razmak između tretmana (dana)</span>
                <input type="number" min={1} value={razmak} onChange={(e) => setRazmak(e.target.value)} className={POLJE} /></label>
            )}
            <label className="text-sm sm:col-span-2"><span className="block text-gray-700 font-medium mb-1">Napomena</span>
              <input value={napomena} onChange={(e) => setNapomena(e.target.value)} className={POLJE} /></label>
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setForma(false)}>Odustani</Button>
            <Button size="sm" onClick={() => void sacuvaj()}>Sačuvaj plan</Button>
          </div>
        </div>
      )}

      {greska && <p className="text-sm text-danger" role="alert">{greska}</p>}

      {aktivni.length > 0 && (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {aktivni.map((p) => {
            const kasni = p.status === 'planiran' && p.planirano_za && p.planirano_za < danas;
            const ljekar = sviLjekari.find((d) => d.id === p.doctor_id);
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-3 px-3 py-2.5">
                <div className="flex-1 min-w-[12rem]">
                  <p className="text-sm text-gray-900">{p.naziv}{p.broj_tretmana > 1 && <span className="text-gray-500"> · {p.uradjeno + 1}. od {p.broj_tretmana}</span>}</p>
                  <p className={`text-xs ${kasni ? 'text-red-700' : 'text-gray-500'}`}>
                    {NAZIV_STATUSA_PLANA[p.status]} · {datumSr(p.planirano_za)}{kasni ? ' (prošao rok)' : ''}{ljekar ? ` · ${ljekar.ime} ${ljekar.prezime}` : ''}{p.napomena ? ` · ${p.napomena}` : ''}
                  </p>
                </div>
                {p.status === 'planiran' && <Button size="sm" variant="secondary" onClick={() => setZakazi(p)}><CalendarPlus size={14} /> Zakaži</Button>}
                <Button size="sm" variant="ghost" onClick={() => void akcija(() => oznaciUradjen(p))}><Check size={14} /> Urađen</Button>
                <button onClick={() => void akcija(() => izmijeniPlan(p.id, { status: 'otkazan' }))} className="p-1.5 text-gray-500 hover:text-gray-700 rounded" aria-label="Otkaži iz plana" title="Otkaži"><X size={15} /></button>
              </li>
            );
          })}
        </ul>
      )}

      {gotovi.length > 0 && (
        <div>
          <button onClick={() => setPrikaziGotove(!prikaziGotove)} className="text-sm text-primary-700 hover:underline">
            {prikaziGotove ? 'Sakrij' : 'Prikaži'} završene i otkazane ({gotovi.length})
          </button>
          {prikaziGotove && (
            <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
              {gotovi.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2 text-sm text-gray-600">
                  <span className="flex-1">{p.naziv}{p.broj_tretmana > 1 ? ` · ${p.uradjeno}/${p.broj_tretmana}` : ''}</span>
                  <span>{NAZIV_STATUSA_PLANA[p.status]}</span>
                  <IconButton onClick={() => void akcija(() => obrisiPlan(p.id))} size="sm" ton="danger" aria-label="Obriši iz plana"><Trash2 size={14} /></IconButton>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {zakazi && (
        <AppointmentModal
          isOpen
          onClose={() => setZakazi(null)}
          defaultDate={zakazi.planirano_za ? parseISO(zakazi.planirano_za) : undefined}
          defaultPatientId={zakazi.patient_id}
          defaultDoctorId={zakazi.doctor_id || undefined}
          defaultServiceId={zakazi.service_id || undefined}
          onCreated={(apt) => { void akcija(() => izmijeniPlan(zakazi.id, { status: 'zakazan', appointment_id: apt.id })); setZakazi(null); }}
        />
      )}
    </div>
  );
}
