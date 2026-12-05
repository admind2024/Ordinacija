import { useState, useEffect, useMemo } from 'react';
import { ClipboardCheck, Plus, Trash2, Copy, Check, BarChart3, Star, ExternalLink } from 'lucide-react';
import Card from '../components/ui/Card';
import Button from '../components/ui/Button';
import Modal from '../components/ui/Modal';
import Input from '../components/ui/Input';
import { supabase } from '../lib/supabase';
import { potvrdi, obavijesti } from '../components/ui/dijalozi';
import Textarea from '../components/ui/Textarea';
import GlavnaRadnja from '../components/layout/GlavnaRadnja';
import Tabs from '../components/ui/Tabs';
import Badge from '../components/ui/Badge';
import Select from '../components/ui/Select';
import EmptyState from '../components/ui/EmptyState';
import { oblik } from '../lib/oblik';

/**
 * Anketa (Survey) modul — kreiranje i pregled anketa za pacijente.
 *
 * Tabele (kreirace se migracija):
 *   surveys:          id, naziv, opis, pitanja (JSONB), aktivan, created_at
 *   survey_responses: id, survey_id, patient_id, patient_ime, odgovori (JSONB), created_at
 */

type SurveyTab = 'liste' | 'odgovori' | 'postavke';

interface SurveyQuestion {
  id: string;
  text: string;
  type: 'rating' | 'text' | 'yesno' | 'stars' | 'choice' | 'nps';
  options?: string[];
  required?: boolean;
}

interface Survey {
  id: string;
  naziv: string;
  opis: string | null;
  pitanja: SurveyQuestion[];
  aktivan: boolean;
  created_at: string;
}

interface SurveyResponse {
  id: string;
  survey_id: string;
  patient_ime: string | null;
  odgovori: Record<string, any>;
  created_at: string;
}

const OZNAKA = 'text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600';
const IKONA_OSNOVA = 'inline-flex items-center justify-center size-9 rounded-lg transition-colors focus:outline-none focus-visible:ring-2';
const IKONA_DUGME = `${IKONA_OSNOVA} text-gray-600 hover:bg-border/50 hover:text-gray-900 focus-visible:ring-focus`;
const IKONA_BRISI = `${IKONA_OSNOVA} text-gray-600 hover:bg-danger-surface hover:text-danger-ink focus-visible:ring-red-500`;
/** Kako izgleda polje za odgovor u pregledu ankete (samo prikaz, ne klikće se). */
const PRIMJER_POLJA = 'inline-flex items-center justify-center rounded-lg border border-border bg-white text-sm text-gray-600';

const TIP_PITANJA: Record<SurveyQuestion['type'], string> = {
  rating: 'Ocjena od 1 do 10',
  nps: 'Preporuka od 1 do 10',
  stars: 'Zvjezdice od 1 do 5',
  yesno: 'Da ili ne',
  choice: 'Izbor jednog odgovora',
  text: 'Slobodan tekst',
};

const jeDa = (a: unknown) => a === 'da' || a === true;
const jeNe = (a: unknown) => a === 'ne' || a === false;

/** Odgovor pacijenta ispisan riječima, prema vrsti pitanja. */
function ispisOdgovora(q: SurveyQuestion, odgovor: unknown) {
  if (q.type === 'stars') return `${odgovor} od 5`;
  if (q.type === 'nps' || q.type === 'rating') return `${odgovor} od 10`;
  if (jeDa(odgovor)) return 'Da';
  if (jeNe(odgovor)) return 'Ne';
  return String(odgovor);
}

const procenat = (dio: number, cjelina: number) => (cjelina > 0 ? Math.round((dio / cjelina) * 100) : 0);

/** Vodoravna traka udjela. Broj uvijek stoji pored nje kao tekst. */
function Traka({ udio }: { udio: number }) {
  return (
    <div className="h-2 rounded-full bg-border overflow-hidden" aria-hidden="true">
      <div className="h-full rounded-full bg-primary-600" style={{ width: `${Math.max(0, Math.min(100, udio))}%` }} />
    </div>
  );
}

export default function SurveyPage() {
  const [tab, setTab] = useState<SurveyTab>('liste');
  const [surveys, setSurveys] = useState<Survey[]>([]);
  const [responses, setResponses] = useState<SurveyResponse[]>([]);
  const [loading, setLoading] = useState(true);

  // Create/Edit form
  const [formOpen, setFormOpen] = useState(false);
  const [editSurvey, setEditSurvey] = useState<Survey | null>(null);
  const [formNaziv, setFormNaziv] = useState('');
  const [formOpis, setFormOpis] = useState('');
  const [formPitanja, setFormPitanja] = useState<SurveyQuestion[]>([]);
  const [saving, setSaving] = useState(false);

  // Preview
  const [previewSurvey, setPreviewSurvey] = useState<Survey | null>(null);
  // Anketa čiji je link upravo kopiran (kratka potvrda na dugmetu)
  const [kopirano, setKopirano] = useState<string | null>(null);

  // SMS šablon
  const DEFAULT_SMS = 'Hvala na posjeti MOA klinici! Molimo ocijenite vase iskustvo (30 sek): {link}';
  const [smsTemplate, setSmsTemplate] = useState(DEFAULT_SMS);
  const [smsSaving, setSmsSaving] = useState(false);
  const [smsSaved, setSmsSaved] = useState(false);

  // Default: prva anketa umjesto 'all' — da statistika odmah radi
  const [selectedSurveyId, setSelectedSurveyId] = useState<string>('');

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    const [{ data: s }, { data: r }, { data: settings }] = await Promise.all([
      supabase.from('surveys').select('*').order('created_at', { ascending: false }),
      supabase.from('survey_responses').select('*').order('created_at', { ascending: false }),
      supabase.from('reminder_settings').select('message_templates').limit(1).maybeSingle(),
    ]);
    const surveyList = (s || []) as Survey[];
    setSurveys(surveyList);
    setResponses((r || []) as SurveyResponse[]);
    if (!selectedSurveyId && surveyList.length > 0) {
      setSelectedSurveyId(surveyList[0].id);
    }
    // Ucitaj SMS sablon — prvo nova lokacija sms.anketa, pa fallback na stari survey_sms
    const tmpl = settings?.message_templates?.sms?.anketa || settings?.message_templates?.survey_sms;
    if (tmpl) setSmsTemplate(tmpl);
    setLoading(false);
  }

  async function saveSmsTemplate() {
    setSmsSaving(true);
    // Dohvati trenutni message_templates objekt
    const { data: current } = await supabase
      .from('reminder_settings')
      .select('id, message_templates')
      .limit(1)
      .maybeSingle();
    // Pisi u obje lokacije: novu (sms.anketa / viber.anketa) i staru (survey_sms) za backward compat
    const existing = current?.message_templates || {};
    const templates = {
      ...existing,
      survey_sms: smsTemplate,
      sms: { ...(existing.sms || {}), anketa: smsTemplate },
      viber: { ...(existing.viber || {}), anketa: smsTemplate },
    };
    if (current?.id) {
      await supabase.from('reminder_settings').update({ message_templates: templates }).eq('id', current.id);
    }
    setSmsSaving(false);
    setSmsSaved(true);
    setTimeout(() => setSmsSaved(false), 2500);
  }

  function openCreate() {
    setEditSurvey(null);
    setFormNaziv('');
    setFormOpis('');
    setFormPitanja([
      { id: crypto.randomUUID(), text: 'Kako ocjenjujete naš tretman?', type: 'rating' },
      { id: crypto.randomUUID(), text: 'Da li biste preporučili našu kliniku?', type: 'yesno' },
      { id: crypto.randomUUID(), text: 'Vaš komentar ili sugestija:', type: 'text' },
    ]);
    setFormOpen(true);
  }

  function openEdit(survey: Survey) {
    setEditSurvey(survey);
    setFormNaziv(survey.naziv);
    setFormOpis(survey.opis || '');
    setFormPitanja(survey.pitanja || []);
    setFormOpen(true);
  }

  function addQuestion(type: SurveyQuestion['type']) {
    const defaults: Record<string, string> = {
      rating: 'Ocijenite nas od 1 do 10:',
      text: 'Vaš komentar:',
      yesno: 'Da li ste zadovoljni tretmanom?',
    };
    setFormPitanja((prev) => [...prev, { id: crypto.randomUUID(), text: defaults[type], type }]);
  }

  function updateQuestion(id: string, text: string) {
    setFormPitanja((prev) => prev.map((q) => (q.id === id ? { ...q, text } : q)));
  }

  function removeQuestion(id: string) {
    setFormPitanja((prev) => prev.filter((q) => q.id !== id));
  }

  async function handleSave() {
    if (!formNaziv || formPitanja.length === 0) return;
    setSaving(true);

    const payload = {
      naziv: formNaziv,
      opis: formOpis || null,
      pitanja: formPitanja,
      aktivan: true,
    };

    if (editSurvey) {
      await supabase.from('surveys').update(payload).eq('id', editSurvey.id);
    } else {
      await supabase.from('surveys').insert(payload);
    }

    setSaving(false);
    setFormOpen(false);
    loadData();
  }

  async function handleDelete(id: string) {
    if (!(await potvrdi('Obrisati anketu?', { opis: 'Brišu se i svi njeni odgovori.', potvrdi: 'Obriši anketu', opasno: true }))) return;
    await supabase.from('survey_responses').delete().eq('survey_id', id);
    await supabase.from('surveys').delete().eq('id', id);
    loadData();
  }

  async function toggleActive(survey: Survey) {
    await supabase.from('surveys').update({ aktivan: !survey.aktivan }).eq('id', survey.id);
    setSurveys((prev) => prev.map((s) => (s.id === survey.id ? { ...s, aktivan: !s.aktivan } : s)));
  }

  function getSurveyLink(survey: Survey) {
    return `${window.location.origin}/anketa/${survey.id}`;
  }

  async function copyLink(survey: Survey) {
    try {
      await navigator.clipboard.writeText(getSurveyLink(survey));
      setKopirano(survey.id);
      setTimeout(() => setKopirano((id) => (id === survey.id ? null : id)), 2000);
    } catch {
      void obavijesti('Link nije kopiran. Označite ga i kopirajte ručno: ' + getSurveyLink(survey));
    }
  }

  function openLink(survey: Survey) {
    window.open(getSurveyLink(survey), '_blank');
  }

  const filteredResponses = useMemo(() => {
    if (!selectedSurveyId || selectedSurveyId === 'all') return responses;
    return responses.filter((r) => r.survey_id === selectedSurveyId);
  }, [responses, selectedSurveyId]);

  // Statistika — koristi selektovanu anketu, ili prvu ako je "all"
  const statsSurvey = useMemo(() => {
    if (selectedSurveyId && selectedSurveyId !== 'all') {
      return surveys.find((s) => s.id === selectedSurveyId) || null;
    }
    return surveys.length > 0 ? surveys[0] : null;
  }, [surveys, selectedSurveyId]);

  const responseStats = useMemo(() => {
    if (filteredResponses.length === 0 || !statsSurvey) return null;
    const survey = statsSurvey;

    const questionStats = survey.pitanja.map((q) => {
      const answers = filteredResponses
        .map((r) => r.odgovori[q.id])
        .filter((a) => a != null);

      // Stars (1-5) ili Rating (1-10) ili NPS (1-10) — numeric average
      if (q.type === 'stars' || q.type === 'rating' || q.type === 'nps') {
        const nums = answers.map(Number).filter((n) => !isNaN(n));
        const avg = nums.length > 0 ? nums.reduce((s, n) => s + n, 0) / nums.length : 0;
        const max = q.type === 'stars' ? 5 : 10;
        return { question: q.text, type: q.type, avg: avg.toFixed(1), max, count: nums.length };
      }
      // Choice — breakdown po opcijama
      if (q.type === 'choice') {
        const breakdown: Record<string, number> = {};
        for (const a of answers) {
          const key = String(a);
          breakdown[key] = (breakdown[key] || 0) + 1;
        }
        return { question: q.text, type: q.type, breakdown, count: answers.length };
      }
      // YesNo
      if (q.type === 'yesno') {
        const da = answers.filter(jeDa).length;
        const ne = answers.filter(jeNe).length;
        return { question: q.text, type: q.type, da, ne, count: answers.length };
      }
      // Text
      return { question: q.text, type: q.type, count: answers.length, answers };
    });

    return { total: filteredResponses.length, questionStats };
  }, [filteredResponses, surveys, selectedSurveyId]);

  const brojOdgovora = (n: number) => `${n} ${oblik(n, 'odgovor', 'odgovora', 'odgovora')}`;
  const dugmeNova = <Button onClick={openCreate}><Plus size={16} aria-hidden="true" /> Nova anketa</Button>;

  return (
    <div>
      <GlavnaRadnja className="mb-4">{dugmeNova}</GlavnaRadnja>

      <Tabs
        label="Ankete"
        active={tab}
        onChange={setTab}
        tabs={[
          { id: 'liste', label: 'Ankete' },
          { id: 'odgovori', label: 'Odgovori', count: responses.length > 0 ? responses.length : undefined },
          { id: 'postavke', label: 'Poruka pacijentu' },
        ]}
      />

      {loading ? (
        <p role="status" className="text-center py-20 text-gray-600 text-sm">Učitavanje…</p>
      ) : tab === 'postavke' ? (
        /* ====== PORUKA KOJA NOSI LINK NA ANKETU ====== */
        <Card className="max-w-xl">
          <h3 className="text-base font-semibold text-gray-900">Poruka sa linkom na anketu</h3>
          <p className="text-[13px] text-gray-600 mt-1 mb-4">
            Pacijent je dobija 30 minuta poslije završenog pregleda. Na mjestu gdje napišete{' '}
            <code className="rounded bg-background px-1 text-primary-800">{'{link}'}</code> stoji link na anketu.
          </p>
          <Textarea
            label="Tekst poruke"
            value={smsTemplate}
            onChange={(e) => setSmsTemplate(e.target.value)}
            rows={4}
            className="resize-none"
          />
          {!smsTemplate.includes('{link}') && (
            <p role="alert" className="mt-2 text-[13px] text-danger-ink">U poruci nema {'{link}'}, pa pacijent neće dobiti link na anketu.</p>
          )}
          <div className="mt-3 rounded-xl bg-background px-4 py-3">
            <p className={`${OZNAKA} mb-1`}>Kako će poruka izgledati</p>
            <p className="text-sm text-gray-900 whitespace-pre-wrap break-words">
              {smsTemplate.replace('{link}', `${window.location.origin}/anketa/…`)}
            </p>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Button onClick={saveSmsTemplate} loading={smsSaving}>Sačuvaj poruku</Button>
            <Button variant="ghost" onClick={() => setSmsTemplate(DEFAULT_SMS)} disabled={smsTemplate === DEFAULT_SMS}>
              Vrati početni tekst
            </Button>
            <span role="status" className="text-sm font-medium text-success-ink">
              {smsSaved && <span className="inline-flex items-center gap-1.5"><Check size={16} aria-hidden="true" /> Poruka je sačuvana</span>}
            </span>
          </div>
        </Card>
      ) : tab === 'liste' ? (
        /* ====== LISTA ANKETA ====== */
        surveys.length === 0 ? (
          <EmptyState icon={ClipboardCheck} action={dugmeNova}>
            Još nema anketa. Anketa je kratak upitnik koji pacijent dobije poslije pregleda.
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 2xl:grid-cols-3 gap-4">
            {surveys.map((s) => {
              const rCount = responses.filter((r) => r.survey_id === s.id).length;
              return (
                <article key={s.id} className="kartica p-5 flex flex-col">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="min-w-0 text-base font-semibold text-gray-900 break-words">{s.naziv}</h3>
                    <Badge ton={s.aktivan ? 'success' : 'neutral'} className="shrink-0 mt-0.5">{s.aktivan ? 'Aktivna' : 'Isključena'}</Badge>
                  </div>
                  {s.opis && <p className="text-[13px] text-gray-600 mt-1 line-clamp-2">{s.opis}</p>}

                  <p className="text-[13px] text-gray-600 mt-3 mb-4 tabular-nums">
                    {s.pitanja.length} {oblik(s.pitanja.length, 'pitanje', 'pitanja', 'pitanja')}
                    <span aria-hidden="true"> · </span>
                    {rCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => { setSelectedSurveyId(s.id); setTab('odgovori'); }}
                        className="font-medium text-primary-700 rounded hover:text-primary-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                      >
                        {brojOdgovora(rCount)}
                      </button>
                    ) : 'bez odgovora'}
                    <span aria-hidden="true"> · </span>
                    {new Date(s.created_at).toLocaleDateString('sr-Latn-ME')}
                  </p>

                  <div className="mt-auto -mx-1 pt-3 border-t border-border flex flex-wrap items-center gap-1">
                    <Button size="sm" variant="secondary" onClick={() => copyLink(s)} className="mx-1">
                      {kopirano === s.id ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                      {kopirano === s.id ? 'Kopirano' : 'Kopiraj link'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPreviewSurvey(s)}>Pregled</Button>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(s)}>Izmijeni</Button>
                    <Button size="sm" variant="ghost" onClick={() => toggleActive(s)}>{s.aktivan ? 'Isključi' : 'Uključi'}</Button>
                    <span className="ml-auto flex items-center">
                      <button type="button" onClick={() => openLink(s)} className={IKONA_DUGME} title="Otvori anketu u novoj kartici" aria-label={`Otvori anketu ${s.naziv} u novoj kartici`}>
                        <ExternalLink size={16} aria-hidden="true" />
                      </button>
                      <button type="button" onClick={() => handleDelete(s.id)} className={IKONA_BRISI} title="Obriši anketu" aria-label={`Obriši anketu ${s.naziv}`}>
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : (
        /* ====== ODGOVORI ====== */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="w-full sm:w-72">
              <Select aria-label="Anketa" value={selectedSurveyId} onChange={(e) => setSelectedSurveyId(e.target.value)}>
                <option value="all">Sve ankete</option>
                {surveys.map((s) => <option key={s.id} value={s.id}>{s.naziv}</option>)}
              </Select>
            </div>
            <p className="text-sm text-gray-600 tabular-nums" aria-live="polite">{brojOdgovora(filteredResponses.length)}</p>
          </div>

          {filteredResponses.length === 0 ? (
            <EmptyState icon={BarChart3}>
              Još nema odgovora. Stižu kad pacijent popuni anketu sa linka iz poruke.
            </EmptyState>
          ) : (
            <>
              {/* Zbir po pitanjima */}
              {responseStats && statsSurvey && (
                <Card>
                  <h3 className="text-base font-semibold text-gray-900">Zbir po pitanjima</h3>
                  <p className="text-[13px] text-gray-600 mt-0.5 mb-4">{statsSurvey.naziv}</p>
                  <div className="grid gap-3 md:grid-cols-2">
                    {responseStats.questionStats.map((qs: any, i: number) => (
                      <div key={i} className={`rounded-xl bg-background px-4 py-3 ${qs.type === 'text' ? 'md:col-span-2' : ''}`}>
                        <p className="text-sm font-medium text-gray-900 mb-2">{qs.question}</p>

                        {/* Ocjene: prosjek */}
                        {(qs.type === 'stars' || qs.type === 'rating' || qs.type === 'nps') && (
                          qs.count === 0 ? <p className="text-[13px] text-gray-600">Bez ocjena</p> : (
                            <>
                              <p className="flex items-baseline gap-1.5 mb-2">
                                <Star size={16} className="self-center text-accent-600" aria-hidden="true" />
                                <span className="text-2xl font-semibold tracking-[-0.02em] tabular-nums text-gray-900">{qs.avg}</span>
                                <span className="text-[13px] text-gray-600 tabular-nums">od {qs.max} · {qs.count} {oblik(qs.count, 'ocjena', 'ocjene', 'ocjena')}</span>
                              </p>
                              <Traka udio={(Number(qs.avg) / qs.max) * 100} />
                            </>
                          )
                        )}

                        {/* Izbor: koliko je puta izabran koji odgovor */}
                        {qs.type === 'choice' && qs.breakdown && (
                          qs.count === 0 ? <p className="text-[13px] text-gray-600">Bez odgovora</p> : (
                            <ul className="space-y-2">
                              {Object.entries(qs.breakdown as Record<string, number>).map(([opt, cnt]) => (
                                <li key={opt}>
                                  <p className="flex justify-between gap-3 text-sm mb-1">
                                    <span className="text-gray-900 break-words min-w-0">{opt}</span>
                                    <span className="text-gray-600 tabular-nums shrink-0">{cnt} · {procenat(cnt, qs.count)}%</span>
                                  </p>
                                  <Traka udio={procenat(cnt, qs.count)} />
                                </li>
                              ))}
                            </ul>
                          )
                        )}

                        {/* Da ili ne */}
                        {qs.type === 'yesno' && (
                          qs.count === 0 ? <p className="text-[13px] text-gray-600">Bez odgovora</p> : (
                            <>
                              <p className="flex justify-between gap-3 text-sm mb-1 tabular-nums">
                                <span className="text-gray-900"><span className="font-semibold">Da</span> {qs.da} · {procenat(qs.da, qs.da + qs.ne)}%</span>
                                <span className="text-gray-600"><span className="font-semibold">Ne</span> {qs.ne}</span>
                              </p>
                              <Traka udio={procenat(qs.da, qs.da + qs.ne)} />
                            </>
                          )
                        )}

                        {/* Slobodan tekst: šta su pacijenti napisali */}
                        {qs.type === 'text' && (
                          (qs.answers as string[]).filter(Boolean).length === 0 ? <p className="text-[13px] text-gray-600">Bez komentara</p> : (
                            <ul className="space-y-1.5 max-h-48 overflow-y-auto overscroll-contain">
                              {(qs.answers as string[]).filter(Boolean).map((a: string, j: number) => (
                                <li key={j} className="rounded-lg bg-white px-3 py-2 text-sm text-gray-900 whitespace-pre-wrap break-words">{a}</li>
                              ))}
                            </ul>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {/* Pojedinačni odgovori */}
              <Card padding={false} className="overflow-hidden">
                <div className="px-4 md:px-6 py-3 border-b border-border">
                  <h3 className="text-base font-semibold text-gray-900">Pojedinačni odgovori</h3>
                </div>
                <ul className="divide-y divide-border max-h-[600px] overflow-y-auto overscroll-contain">
                  {filteredResponses.map((r) => {
                    const survey = surveys.find((s) => s.id === r.survey_id);
                    return (
                      <li key={r.id} className="px-4 md:px-6 py-4">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mb-2">
                          <span className="text-sm font-medium text-gray-900">{r.patient_ime || 'Bez imena'}</span>
                          {survey && selectedSurveyId === 'all' && <Badge ton="brand">{survey.naziv}</Badge>}
                          <span className="ml-auto text-[13px] text-gray-600 tabular-nums">
                            {new Date(r.created_at).toLocaleString('sr-Latn-ME', { dateStyle: 'short', timeStyle: 'short' })}
                          </span>
                        </div>
                        <dl className="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
                          {survey?.pitanja.map((q) => {
                            const answer = r.odgovori[q.id];
                            if (answer == null) return null;
                            return (
                              <div key={q.id} className="contents">
                                <dt className="text-[13px] text-gray-600 sm:pt-px">{q.text}</dt>
                                <dd className="text-gray-900 whitespace-pre-wrap break-words mb-1.5 sm:mb-0">{ispisOdgovora(q, answer)}</dd>
                              </div>
                            );
                          })}
                        </dl>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            </>
          )}
        </div>
      )}

      {/* Nova anketa / izmjena */}
      <Modal isOpen={formOpen} onClose={() => setFormOpen(false)} title={editSurvey ? 'Izmijeni anketu' : 'Nova anketa'} size="lg">
        <div className="space-y-4">
          <Input label="Naziv ankete *" value={formNaziv} onChange={(e) => setFormNaziv(e.target.value)} placeholder="npr. Zadovoljstvo pregledom" />
          <Textarea label="Opis" value={formOpis} onChange={(e) => setFormOpis(e.target.value)} rows={2} className="resize-none"
            placeholder="npr. Kratka anketa poslije tretmana" />

          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <p className="text-sm font-medium text-gray-700">Pitanja <span className="font-normal text-gray-600 tabular-nums">{formPitanja.length}</span></p>
              <div className="flex flex-wrap gap-1.5" role="group" aria-label="Dodaj pitanje">
                <Button size="sm" variant="secondary" onClick={() => addQuestion('rating')}><Plus size={14} aria-hidden="true" /> Ocjena</Button>
                <Button size="sm" variant="secondary" onClick={() => addQuestion('yesno')}><Plus size={14} aria-hidden="true" /> Da ili ne</Button>
                <Button size="sm" variant="secondary" onClick={() => addQuestion('text')}><Plus size={14} aria-hidden="true" /> Tekst</Button>
              </div>
            </div>
            {formPitanja.length === 0 ? (
              <p className="rounded-xl bg-background px-4 py-6 text-center text-sm text-gray-600">Anketa mora imati bar jedno pitanje. Dodajte ga dugmadima iznad.</p>
            ) : (
              <ol className="space-y-2">
                {formPitanja.map((q, i) => (
                  <li key={q.id} className="flex items-start gap-2 rounded-xl bg-background p-3">
                    <span className="w-5 shrink-0 pt-2.5 text-sm font-medium text-gray-600 tabular-nums" aria-hidden="true">{i + 1}.</span>
                    <div className="flex-1 min-w-0">
                      <Input value={q.text} onChange={(e) => updateQuestion(q.id, e.target.value)} aria-label={`Tekst pitanja ${i + 1}`} />
                      <p className="text-[13px] text-gray-600 mt-1">{TIP_PITANJA[q.type]}</p>
                    </div>
                    <button type="button" onClick={() => removeQuestion(q.id)} className={`${IKONA_BRISI} shrink-0 mt-0.5`} title="Ukloni pitanje" aria-label={`Ukloni pitanje ${i + 1}`}>
                      <Trash2 size={16} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-border">
            <Button variant="secondary" onClick={() => setFormOpen(false)}>Otkaži</Button>
            <Button onClick={handleSave} loading={saving} disabled={!formNaziv || formPitanja.length === 0}>
              {editSurvey ? 'Sačuvaj izmjene' : 'Napravi anketu'}
            </Button>
          </div>
        </div>
      </Modal>

      {/* Pregled pitanja */}
      {previewSurvey && (
        <Modal isOpen onClose={() => setPreviewSurvey(null)} title={previewSurvey.naziv} size="md">
          <div className="space-y-3">
            {previewSurvey.opis && <p className="text-sm text-gray-600">{previewSurvey.opis}</p>}
            <ol className="space-y-3">
              {previewSurvey.pitanja.map((q, i) => (
                <li key={q.id} className="rounded-xl bg-background p-4">
                  <p className="text-sm font-medium text-gray-900">{i + 1}. {q.text}</p>
                  <p className="text-[13px] text-gray-600 mb-2">{TIP_PITANJA[q.type]}</p>
                  <div aria-hidden="true">
                    {(q.type === 'rating' || q.type === 'nps') && (
                      <div className="flex gap-1 flex-wrap">
                        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                          <span key={n} className={`${PRIMJER_POLJA} size-8 tabular-nums`}>{n}</span>
                        ))}
                      </div>
                    )}
                    {q.type === 'stars' && (
                      <div className="flex gap-1 text-gray-600">
                        {[1, 2, 3, 4, 5].map((n) => <Star key={n} size={22} strokeWidth={1.75} />)}
                      </div>
                    )}
                    {q.type === 'yesno' && (
                      <div className="flex gap-2">
                        <span className={`${PRIMJER_POLJA} min-h-9 px-6`}>Da</span>
                        <span className={`${PRIMJER_POLJA} min-h-9 px-6`}>Ne</span>
                      </div>
                    )}
                    {q.type === 'choice' && (
                      <div className="flex gap-2 flex-wrap">
                        {(q.options || []).map((o) => <span key={o} className={`${PRIMJER_POLJA} min-h-9 px-4`}>{o}</span>)}
                      </div>
                    )}
                    {q.type === 'text' && (
                      <span className={`${PRIMJER_POLJA} w-full min-h-16 justify-start items-start px-3 py-2`}>Ovdje pacijent piše odgovor</span>
                    )}
                  </div>
                </li>
              ))}
            </ol>
            <div className="pt-3 border-t border-border">
              <p className={`${OZNAKA} mb-1`}>Link za pacijente</p>
              <p className="text-[13px] text-gray-600 break-all mb-3">{getSurveyLink(previewSurvey)}</p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => copyLink(previewSurvey)}>
                  {kopirano === previewSurvey.id ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                  {kopirano === previewSurvey.id ? 'Kopirano' : 'Kopiraj link'}
                </Button>
                <Button variant="secondary" onClick={() => openLink(previewSurvey)}>
                  <ExternalLink size={16} aria-hidden="true" /> Otvori anketu
                </Button>
              </div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
