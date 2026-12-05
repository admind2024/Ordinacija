import { useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Check, CheckCircle, Loader2, ShoppingBag, Printer, X, Copy, Plus } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { srLatn as sr } from 'date-fns/locale';
import TemplatePicker from './TemplatePicker';
import ZoneTretmana, { ZoneKartica, type ZoneIzPosjete } from './ZoneTretmana';
import Button from '../ui/Button';
import Modal from '../ui/Modal';
import { useDialog } from '../ui/useDialog';
import type { Examination, AppointmentService } from '../../types';

interface ExaminationFormProps {
  initialData?: Partial<Examination>;
  onSave: (data: Partial<Examination>, finish: boolean, print?: boolean) => Promise<void>;
  saving?: boolean;
  appointmentServices?: AppointmentService[];
  appointmentNapomena?: string;
  doctorId?: string;
  previousExam?: Partial<Examination> | null; // posljednji zavrseni pregled pacijenta
  pol?: string | null; // pol pacijenta, bira figuru za zone tretmana
  predlozeneGrupeZona?: string[]; // grupe zona koje odgovaraju zakazanim uslugama
  vrh?: ReactNode; // sadrzaj na vrhu kartice nalaza (dnevni red termina)
  bocno?: ReactNode; // dodatne kartice u koloni sa strane
  zoneRanije?: ZoneIzPosjete[]; // zone iz ranijih posjeta, za karticu sa figurom
  onSvePosjete?: () => void; // otvara istoriju posjeta
  brojPosjeta?: number;
  // Mjesto u zaglavlju kartona za dugmad Sacuvaj / Zavrsi pregled. Bez njega dugmad stoje na dnu forme;
  // null znaci da zaglavlje jos nije spremno.
  akcijeCilj?: HTMLElement | null;
}

export default function ExaminationForm({ initialData, onSave, saving, appointmentServices, appointmentNapomena, doctorId, previousExam, pol, predlozeneGrupeZona, vrh, bocno, zoneRanije, onSvePosjete, brojPosjeta, akcijeCilj }: ExaminationFormProps) {
  const uid = useId();
  const [confirmFinish, setConfirmFinish] = useState(false);
  const potvrdaPanel = useDialog<HTMLDivElement>(confirmFinish, () => { if (!saving) setConfirmFinish(false); });
  const [razlogDolaska, setRazlogDolaska] = useState(initialData?.razlog_dolaska || '');
  const [nalaz, setNalaz] = useState(initialData?.nalaz || '');
  const [rezultati, setRezultati] = useState(initialData?.rezultati || '');
  const [terapija, setTerapija] = useState(initialData?.terapija || '');
  const [preporuke, setPreporuke] = useState(initialData?.preporuke || '');
  const [kontrolniPregled, setKontrolniPregled] = useState(initialData?.kontrolni_pregled || '');
  const [napomena, setNapomena] = useState(initialData?.napomena || '');
  const [zone, setZone] = useState<string[]>(Array.isArray(initialData?.zone_tretmana) ? initialData.zone_tretmana : []);
  // Rezultati i interna napomena se rjedje pisu: polje se vidi tek kad zatreba ili kad vec ima tekst.
  const [prikaziRezultate, setPrikaziRezultate] = useState(!!initialData?.rezultati);
  const [prikaziNapomenu, setPrikaziNapomenu] = useState(!!initialData?.napomena);
  const [otvorenoKlikom, setOtvorenoKlikom] = useState<'' | 'rezultati' | 'napomena'>('');
  const [biranjeZona, setBiranjeZona] = useState(false);
  // Zone i tacke se snimaju cim doktor zatvori prozor (kao nacrt pregleda sa danasnjim datumom).
  const zonePrijeBiranja = useRef<string[]>([]);
  const [zoneSnimljene, setZoneSnimljene] = useState('');
  function otvoriZone() {
    zonePrijeBiranja.current = zone;
    setBiranjeZona(true);
  }
  async function zatvoriZone() {
    setBiranjeZona(false);
    if (JSON.stringify(zone) === JSON.stringify(zonePrijeBiranja.current)) return;
    // Zavrsen pregled se ne snima sam, jer bi ga nacrt vratio u rad.
    if (initialData?.status === 'zavrsen') {
      setZoneSnimljene('nesnimljeno');
      return;
    }
    await onSave(getData(), false);
    setZoneSnimljene(format(new Date(), 'HH:mm'));
  }
  const redNatpisa = 'flex items-center justify-between gap-2 min-h-7 mb-1';

  function getData(): Partial<Examination> {
    return {
      razlog_dolaska: razlogDolaska || undefined,
      nalaz: nalaz || undefined,
      rezultati: rezultati || undefined,
      terapija: terapija || undefined,
      preporuke: preporuke || undefined,
      kontrolni_pregled: kontrolniPregled || undefined,
      napomena: napomena || undefined,
      // Polje se salje samo kad ima zona ili kad se ranije upisane brisu, da pregled bez zona ne zavisi od te kolone.
      zone_tretmana: zone.length ? zone : (initialData?.zone_tretmana?.length ? [] : undefined),
    };
  }

  const natpis = 'text-sm font-semibold text-gray-900';
  const polje = 'w-full px-3 py-2.5 border border-control rounded-xl text-sm leading-relaxed bg-white focus:outline-none focus:ring-2 focus:ring-focus';
  const dodaj = 'flex items-center gap-2.5 w-full min-h-10 px-3 py-2 rounded-xl border border-dashed border-control text-sm font-medium text-gray-600 text-start transition-colors hover:bg-gray-50 hover:text-gray-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus';

  const prethodnaPolja: { key: 'nalaz' | 'terapija' | 'preporuke'; label: string; set: (v: string) => void; cur: string }[] = [
    { key: 'nalaz', label: 'Nalaz', set: setNalaz, cur: nalaz },
    { key: 'terapija', label: 'Terapija', set: setTerapija, cur: terapija },
    { key: 'preporuke', label: 'Preporuke', set: setPreporuke, cur: preporuke },
  ];
  const prethodnaPopunjena = previousExam ? prethodnaPolja.filter((f) => previousExam[f.key]) : [];
  // Prepisuje se samo u prazna polja, da se vec upisani tekst ne dira.
  const zaPrepis = prethodnaPopunjena.filter((f) => !f.cur.trim());

  const dugmeZaglavlja = 'inline-flex items-center gap-2 h-10 rounded-xl text-sm transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:opacity-60 disabled:cursor-not-allowed';
  const akcije = (
    <>
      <button
        type="button"
        onClick={() => onSave(getData(), false)}
        disabled={saving}
        className={`${dugmeZaglavlja} px-3.5 border border-border bg-white font-medium text-gray-900 hover:bg-gray-50`}
      >
        {saving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
        Sačuvaj
      </button>
      <button
        type="button"
        onClick={() => setConfirmFinish(true)}
        disabled={saving}
        className={`${dugmeZaglavlja} px-[18px] border border-transparent bg-primary-700 font-semibold text-white hover:bg-primary-800`}
      >
        <Check size={16} strokeWidth={2.25} aria-hidden="true" />
        Završi pregled
      </button>
    </>
  );

  return (
    <div className="flex flex-col xl:flex-row gap-5 items-start">
      {/* ================= Nalaz ================= */}
      <section aria-label="Nalaz" className="kartica flex-1 min-w-0 w-full px-5 lg:px-6 pt-[22px] pb-6 space-y-[18px]">
        {vrh}

        {/* Usluge iz termina */}
        {appointmentServices && appointmentServices.length > 0 && (
          <div className="bg-info-surface rounded-xl p-3">
            <div className="flex items-center gap-2 mb-2">
              <ShoppingBag size={14} className="text-info-ink" aria-hidden="true" />
              <span className="text-xs font-semibold text-info-ink">Zakazane usluge</span>
            </div>
            <div className="space-y-1">
              {appointmentServices.map((svc) => (
                <div key={svc.id} className="text-sm text-gray-900">
                  {svc.naziv} {svc.kolicina > 1 ? `x${svc.kolicina}` : ''}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Napomena iz zakazivanja */}
        {appointmentNapomena && (
          <div className="bg-warning-surface rounded-xl p-3">
            <p className="text-xs font-semibold text-warning-ink mb-1">Napomena iz zakazivanja</p>
            <p className="text-sm text-gray-900">{appointmentNapomena}</p>
          </div>
        )}

        <div>
          <div className={redNatpisa}>
            <label htmlFor={`${uid}-razlog`} className={natpis}>Razlog dolaska i anamneza</label>
            <TemplatePicker polje="razlog_dolaska" doctorId={doctorId} value={razlogDolaska} onInsert={setRazlogDolaska} />
          </div>
          <textarea
            id={`${uid}-razlog`}
            value={razlogDolaska}
            onChange={(e) => setRazlogDolaska(e.target.value)}
            rows={3}
            placeholder="Zašto je pacijent došao, heteroanamneza, tegobe…"
            className={`${polje} resize-none`}
          />
        </div>

        <div>
          <div className={redNatpisa}>
            <label htmlFor={`${uid}-nalaz`} className={natpis}>Klinički nalaz</label>
            <TemplatePicker polje="nalaz" doctorId={doctorId} value={nalaz} onInsert={setNalaz} />
          </div>
          <textarea
            id={`${uid}-nalaz`}
            value={nalaz}
            onChange={(e) => setNalaz(e.target.value)}
            rows={5}
            placeholder="Pri pregledu svijestan, orjentisan… opis po regijama…"
            className={`${polje} resize-none`}
          />
        </div>

        <div>
          <div className={redNatpisa}>
            <label htmlFor={`${uid}-terapija`} className={natpis}>Terapija</label>
            <TemplatePicker polje="terapija" doctorId={doctorId} value={terapija} onInsert={setTerapija} />
          </div>
          <textarea
            id={`${uid}-terapija`}
            value={terapija}
            onChange={(e) => setTerapija(e.target.value)}
            rows={3}
            placeholder="Prepisana terapija, lijekovi, doziranje…"
            className={`${polje} resize-none`}
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1.7fr_1fr] gap-4 items-start">
          <div>
            <div className={redNatpisa}>
              <label htmlFor={`${uid}-preporuke`} className={natpis}>Preporuke</label>
              <TemplatePicker polje="preporuke" doctorId={doctorId} value={preporuke} onInsert={setPreporuke} />
            </div>
            <textarea
              id={`${uid}-preporuke`}
              value={preporuke}
              onChange={(e) => setPreporuke(e.target.value)}
              rows={2}
              placeholder="Preporuke za pacijenta, njega…"
              className={`${polje} resize-none`}
            />
          </div>
          <div>
            <div className={redNatpisa}>
              <label htmlFor={`${uid}-kontrola`} className={natpis}>Kontrolni pregled</label>
            </div>
            <input
              id={`${uid}-kontrola`}
              type="text"
              value={kontrolniPregled}
              onChange={(e) => setKontrolniPregled(e.target.value)}
              placeholder="npr. za 2 nedjelje"
              className={polje}
            />
          </div>
        </div>

        {/* Rjedja polja: otvaraju se na zahtjev, ili odmah ako vec imaju tekst */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-start">
          {prikaziRezultate ? (
            <div className="md:col-span-2">
              <div className={redNatpisa}>
                <label htmlFor={`${uid}-rezultati`} className={natpis}>Rezultati (laboratorijski i RTG)</label>
                <TemplatePicker polje="rezultati" doctorId={doctorId} value={rezultati} onInsert={setRezultati} />
              </div>
              <textarea
                id={`${uid}-rezultati`}
                value={rezultati}
                onChange={(e) => setRezultati(e.target.value)}
                rows={4}
                autoFocus={otvorenoKlikom === 'rezultati'}
                placeholder="RTG, laboratorijski nalazi, ultrazvuk…"
                className={`${polje} resize-none`}
              />
            </div>
          ) : (
            <button type="button" className={dodaj} onClick={() => { setPrikaziRezultate(true); setOtvorenoKlikom('rezultati'); }}>
              <Plus size={15} aria-hidden="true" /> Rezultati (laboratorijski i RTG)
            </button>
          )}
          {prikaziNapomenu ? (
            <div className="md:col-span-2">
              <div className={redNatpisa}>
                <label htmlFor={`${uid}-napomena`} className={natpis}>
                  Interna napomena <span className="font-normal text-gray-600">(ne štampa se)</span>
                </label>
              </div>
              <textarea
                id={`${uid}-napomena`}
                value={napomena}
                onChange={(e) => setNapomena(e.target.value)}
                rows={2}
                autoFocus={otvorenoKlikom === 'napomena'}
                placeholder="Interne bilješke…"
                className={`${polje} resize-none bg-warning-surface/40`}
              />
            </div>
          ) : (
            <button type="button" className={dodaj} onClick={() => { setPrikaziNapomenu(true); setOtvorenoKlikom('napomena'); }}>
              <Plus size={15} aria-hidden="true" /> Interna napomena
            </button>
          )}
        </div>

        {/* Na kraju popunjavanja: iste radnje kao u zaglavlju, da doktor ne trazi dugme gore */}
        <div className="flex flex-wrap justify-end gap-2 pt-4 border-t border-border">{akcije}</div>
      </section>

      {/* ================= Sa strane: zone, prethodna posjeta i dodaci iz kartona ================= */}
      <aside aria-label="Uz pregled" className="w-full xl:w-[340px] xl:shrink-0 xl:sticky xl:top-1 flex flex-col gap-4">
        <div>
          <ZoneKartica danas={zone} ranije={zoneRanije} pol={pol} predlozeneGrupe={predlozeneGrupeZona} onIzmijeni={otvoriZone} />
          <p role="status" className="empty:hidden mt-1.5 px-1 text-[13px] text-gray-600">
            {zoneSnimljene === 'nesnimljeno'
              ? 'Zone su promijenjene. Sačuvajte pregled da ostanu upisane.'
              : zoneSnimljene && `Zone i tačke sačuvane danas u ${zoneSnimljene}.`}
          </p>
        </div>

        {previousExam && (
          <section aria-labelledby={`${uid}-prethodna`} className="kartica px-5 py-[18px]">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <h4 id={`${uid}-prethodna`} className="text-sm font-semibold text-gray-900">Prethodna posjeta</h4>
              {previousExam.datum && (
                <span className="text-[13px] text-gray-600">
                  {format(parseISO(previousExam.datum), 'd. MMMM', { locale: sr })}
                  {previousExam.doctor?.prezime ? ` · dr ${previousExam.doctor.prezime}` : ''}
                </span>
              )}
            </div>
            {prethodnaPopunjena.length === 0 ? (
              <p className="mt-3 text-[13px] text-gray-600">Prethodni pregled nema upisan nalaz.</p>
            ) : (
              <dl className="mt-3 flex flex-col gap-2.5 text-[13px] leading-snug">
                {prethodnaPopunjena.map((f) => (
                  <div key={f.key}>
                    <dt className="text-xs font-semibold text-gray-600">{f.label}</dt>
                    <dd className="mt-px text-gray-900 whitespace-pre-wrap">{String(previousExam[f.key])}</dd>
                  </div>
                ))}
              </dl>
            )}
            <div className="flex items-center justify-between gap-3 mt-3.5">
              {prethodnaPopunjena.length > 0 && (
                <button
                  type="button"
                  disabled={zaPrepis.length === 0}
                  title={zaPrepis.length === 0 ? 'Polja nalaza su već popunjena' : 'Popunjava prazna polja nalaza'}
                  onClick={() => zaPrepis.forEach((f) => f.set(String(previousExam[f.key])))}
                  className="inline-flex items-center gap-2 h-9 px-3 rounded-[10px] border border-border bg-white text-sm font-medium text-gray-900 whitespace-nowrap transition-colors hover:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-60 disabled:cursor-not-allowed"
                >
                  <Copy size={15} aria-hidden="true" /> Prepiši u nalaz
                </button>
              )}
              {onSvePosjete && (
                <button
                  type="button"
                  onClick={onSvePosjete}
                  className="ms-auto min-h-6 px-1.5 -me-1.5 rounded-md text-[13px] font-medium text-primary-700 whitespace-nowrap transition-colors hover:bg-primary-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  Sve posjete{brojPosjeta ? ` (${brojPosjeta})` : ''}
                </button>
              )}
            </div>
          </section>
        )}
        {bocno}
      </aside>

      {akcijeCilj && createPortal(akcije, akcijeCilj)}

      <Modal isOpen={biranjeZona} onClose={() => void zatvoriZone()} title="Zone tretmana" size="xl">
        <ZoneTretmana bezOkvira vrijednost={zone} onChange={setZone} pol={pol} predlozeneGrupe={predlozeneGrupeZona} />
        <div className="flex justify-end pt-4">
          <Button onClick={() => void zatvoriZone()}>Sačuvaj zone</Button>
        </div>
      </Modal>

      {/* Confirm dialog — zavrsi + opcija stampe */}
      {confirmFinish && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => !saving && setConfirmFinish(false)}>
          <div ref={potvrdaPanel} role="dialog" aria-modal="true" tabIndex={-1} aria-labelledby="zavrsi-pregled-naslov" className="bg-white rounded-xl shadow-xl w-full max-w-md focus:outline-none" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 border-b border-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CheckCircle size={18} className="text-success-ink" />
                <h3 id="zavrsi-pregled-naslov" className="font-semibold text-gray-900">Završi pregled</h3>
              </div>
              <button
                onClick={() => !saving && setConfirmFinish(false)}
                aria-label="Zatvori"
                className="text-gray-600 hover:text-gray-900"
                disabled={saving}
              >
                <X size={18} />
              </button>
            </div>
            <div className="px-5 py-4">
              <p className="text-sm text-gray-700">Želite li da štampate nalaz?</p>
              <p className="text-[13px] text-gray-600 mt-1">Pregled se u oba slučaja čuva i zatvara.</p>
            </div>
            <div className="px-5 py-3 border-t border-border flex flex-wrap gap-2 justify-end">
              <Button
                variant="secondary"
                onClick={async () => { await onSave(getData(), true, false); setConfirmFinish(false); }}
                disabled={saving}
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : null}
                Ne, samo zatvori
              </Button>
              <Button
                onClick={async () => { await onSave(getData(), true, true); setConfirmFinish(false); }}
                disabled={saving}
              >
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Printer size={16} />}
                Da, štampaj i zatvori
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
