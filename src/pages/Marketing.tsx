import { useState, useEffect, useMemo } from 'react';
import {
  Megaphone, Users, Tags, Plus, Send, Trash2, Edit, Upload,
  CheckCircle, XCircle, Loader2, ChevronLeft, X,
  Type as TypeIcon, Square, Image as ImageIcon, Video, Layers } from 'lucide-react';
import EmailKampanja from '../components/marketing/EmailKampanja';
import Card from '../components/ui/Card';
import Button from '../components/ui/Button';
import Input from '../components/ui/Input';
import Tabs from '../components/ui/Tabs';
import Stat from '../components/ui/Stat';
import Badge, { type BadgeTon } from '../components/ui/Badge';
import Pretraga from '../components/ui/Pretraga';
import GlavnaRadnja from '../components/layout/GlavnaRadnja';
import { useDialog } from '../components/ui/useDialog';
import { supabase } from '../lib/supabase';
import {
  isOmniConfigured, estimateSmsParts, sendCampaign, estimateCampaignCost,
  loadOmniConfigFromDb, type ChannelMode,
} from '../lib/omniService';
import { potvrdi, obavijesti } from '../components/ui/dijalozi';
import Textarea from '../components/ui/Textarea';

// ============================================================
// Tipovi
// ============================================================
type MarketingTab = 'kontakti' | 'grupe' | 'nova_kampanja' | 'kampanje' | 'izvjestaj' | 'email';

interface Contact {
  id: string;
  ime: string;
  prezime: string | null;
  telefon: string;
  email: string | null;
  tags: string[] | null;
  napomena: string | null;
  created_at: string;
}

interface Group {
  id: string;
  naziv: string;
  tip: 'staticka' | 'dinamicka';
  filter_json: any;
  napomena: string | null;
  created_at: string;
  members_count?: number;
}

interface Campaign {
  id: string;
  naziv: string;
  channel_mode: ChannelMode;
  sms_text: string | null;
  viber_text: string | null;
  viber_caption: string | null;
  viber_action_url: string | null;
  viber_image_url: string | null;
  viber_video_url: string | null;
  viber_type: string | null;
  target_type: string;
  status: string;
  total_recipients: number;
  sent_viber: number;
  sent_sms: number;
  delivered_count: number;
  viber_delivered_count: number;
  sms_delivered_count: number;
  seen_count: number;
  clicked_count: number;
  fallback_count: number;
  failed_count: number;
  cost_estimation: number | null;
  cost_actual: number | null;
  scheduled_at: string | null;
  sent_at: string | null;
  created_at: string;
  error: string | null;
}

interface PatientLite {
  id: string;
  ime: string;
  prezime: string;
  telefon: string | null;
  grad: string | null;
  datum_rodjenja: string | null;
  tagovi: string[] | null;
}

const TON_KAMPANJE: Record<string, BadgeTon> = {
  draft: 'neutral',
  scheduled: 'info',
  sending: 'warning',
  completed: 'success',
  failed: 'danger',
  cancelled: 'neutral',
};

const statusLabels: Record<string, string> = {
  draft: 'Nacrt',
  scheduled: 'Zakazana',
  sending: 'Šalje se',
  completed: 'Završena',
  failed: 'Neuspješna',
  cancelled: 'Otkazana',
};

const NACIN_SLANJA: Record<string, string> = {
  sms: 'Samo SMS',
  viber: 'Samo Viber',
  viber_then_sms: 'Viber, pa SMS',
};

const ISPORUKA_NAZIV: Record<string, string> = {
  delivered: 'Isporučeno',
  sent: 'Poslato',
  submitted: 'Poslato',
  pending: 'Na čekanju',
  failed: 'Neuspjelo',
  expired: 'Isteklo',
  blocked: 'Blokirano',
  rejected: 'Odbijeno',
  undelivered: 'Neisporučeno',
  not_viber_user: 'Nema Viber',
  no_suitable_device: 'Nema uređaj',
};

function tonIsporuke(dlr: string): BadgeTon {
  if (dlr === 'delivered' || dlr === 'sent' || dlr === 'submitted') return 'success';
  if (dlr === 'pending') return 'warning';
  return 'danger';
}

function nazivKanala(kanal: string) {
  return kanal === 'viber' ? 'Viber' : kanal === 'sms' ? 'SMS' : kanal;
}

/** Oblik imenice uz broj: 1 kampanja, 2 kampanje, 5 kampanja. */
function oblik(n: number, jedan: string, nekoliko: string, mnogo: string) {
  const d = n % 10;
  const s = n % 100;
  if (d === 1 && s !== 11) return jedan;
  if (d >= 2 && d <= 4 && (s < 12 || s > 14)) return nekoliko;
  return mnogo;
}

const datumVrijeme = (iso: string) => new Date(iso).toLocaleString('sr-Latn-ME', { dateStyle: 'short', timeStyle: 'short' });

const OZNAKA = 'text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-600';
const POLJE = 'min-h-10 px-3 py-2 border border-control rounded-xl text-sm bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-focus';
const IKONA_OSNOVA = 'inline-flex items-center justify-center size-9 rounded-lg transition-colors focus:outline-none focus-visible:ring-2';
const IKONA_DUGME = `${IKONA_OSNOVA} text-gray-600 hover:bg-border/50 hover:text-gray-900 focus-visible:ring-focus`;
const IKONA_BRISI = `${IKONA_OSNOVA} text-gray-600 hover:bg-danger-surface hover:text-danger-ink focus-visible:ring-red-500`;
const NASLOV_KARTICE = 'text-base font-semibold text-gray-900';
const PRAZNO = 'px-6 py-12 text-center';
/** Dugme-izbor (jedna od nekoliko opcija u formi). */
const izbor = (aktivno: boolean) => `min-h-10 px-3 py-2 rounded-xl text-sm border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
  aktivno ? 'bg-primary-50 border-primary-200 text-primary-800 font-medium' : 'bg-white border-border text-gray-900 hover:bg-background'}`;
const MALI_IZBOR = 'min-h-8 px-1.5 text-[13px] border border-control rounded-lg bg-white text-gray-900 focus:outline-none focus:ring-2 focus:ring-focus';

// ============================================================
// MAIN
// ============================================================
export default function Marketing() {
  const [tab, setTab] = useState<MarketingTab>('kampanje');
  const [omniOk, setOmniOk] = useState(isOmniConfigured());
  const [omniChecked, setOmniChecked] = useState(false);

  // Provjeri Omni konfiguraciju u bazi (za slucaj da localStorage nije popunjen — novi uredjaj)
  useEffect(() => {
    (async () => {
      if (!isOmniConfigured()) {
        await loadOmniConfigFromDb();
      }
      setOmniOk(isOmniConfigured());
      setOmniChecked(true);
    })();
  }, []);

  return (
    <div>
      {omniChecked && !omniOk && (
        <div role="status" className="bg-warning-surface text-warning-ink rounded-xl px-4 py-3 mb-4 flex items-start gap-2.5 text-sm">
          <Megaphone size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
          <p>
            Viber kampanje ne mogu da se šalju jer Omni Messaging nije podešen. Unesite pristupne podatke u <strong>Podešavanja → Viber (Omni)</strong>.
          </p>
        </div>
      )}

      {tab === 'nova_kampanja' ? (
        <div className="mb-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('kampanje')}
            className="inline-flex items-center gap-1 min-h-10 -ml-2 px-2 text-sm font-medium text-gray-600 hover:text-gray-900 rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
          >
            <ChevronLeft size={16} aria-hidden="true" />
            Kampanje
          </button>
          <span className="text-gray-600" aria-hidden="true">/</span>
          <h2 className={NASLOV_KARTICE}>Nova kampanja</h2>
        </div>
      ) : (
        <>
          {(tab === 'kampanje' || tab === 'izvjestaj') && (
            <GlavnaRadnja className="mb-3">
              <Button onClick={() => setTab('nova_kampanja')}>
                <Plus size={16} aria-hidden="true" />
                Nova kampanja
              </Button>
            </GlavnaRadnja>
          )}
          <Tabs
            label="Marketing"
            active={tab}
            onChange={setTab}
            tabs={[
              { id: 'kampanje', label: 'Kampanje' },
              { id: 'izvjestaj', label: 'Izvještaj' },
              { id: 'email', label: 'Email' },
              { id: 'kontakti', label: 'Kontakti' },
              { id: 'grupe', label: 'Grupe' },
            ]}
          />
        </>
      )}

      {tab === 'kontakti' && <KontaktiTab />}
      {tab === 'grupe' && <GrupeTab />}
      {tab === 'nova_kampanja' && <NovaKampanjaTab onDone={() => setTab('kampanje')} />}
      {tab === 'kampanje' && <KampanjeTab onNova={() => setTab('nova_kampanja')} />}
      {tab === 'izvjestaj' && <IzvjestajTab />}
      {tab === 'email' && <EmailKampanja />}
    </div>
  );
}

// ============================================================
// Tabela kampanja — ista na tabu Kampanje i u Izvještaju
// ============================================================
const BROJEVI_KAMPANJE: { naziv: string; opis: string; vrijednost: (c: Campaign) => number; lose?: boolean }[] = [
  { naziv: 'Poslato', opis: 'Ukupno primalaca', vrijednost: (c) => c.total_recipients || 0 },
  { naziv: 'Viber', opis: 'Isporučeno preko Vibera', vrijednost: (c) => c.viber_delivered_count || 0 },
  { naziv: 'Viđeno', opis: 'Primalac je otvorio Viber poruku', vrijednost: (c) => c.seen_count || 0 },
  { naziv: 'Klik', opis: 'Klik na link u poruci', vrijednost: (c) => c.clicked_count || 0 },
  { naziv: 'Na SMS', opis: 'Prebačeno sa Vibera na SMS', vrijednost: (c) => c.fallback_count || 0 },
  { naziv: 'SMS', opis: 'Isporučeno kao SMS', vrijednost: (c) => c.sms_delivered_count || 0 },
  { naziv: 'Neuspjelo', opis: 'Poruka nije isporučena', vrijednost: (c) => c.failed_count || 0, lose: true },
];

function TabelaKampanja({ campaigns, onOpen, onCancel, onDelete }: {
  campaigns: Campaign[];
  onOpen: (id: string) => void;
  onCancel?: (id: string, e: React.MouseEvent) => void;
  onDelete?: (id: string, e: React.MouseEvent) => void;
}) {
  const imaRadnje = !!(onCancel || onDelete);
  const radnje = (c: Campaign) => (
    <>
      {onCancel && (c.status === 'scheduled' || c.status === 'sending') && (
        <button type="button" onClick={(e) => onCancel(c.id, e)} className={IKONA_DUGME} title="Otkaži kampanju" aria-label={`Otkaži kampanju ${c.naziv}`}>
          <XCircle size={16} aria-hidden="true" />
        </button>
      )}
      {onDelete && (
        <button type="button" onClick={(e) => onDelete(c.id, e)} className={IKONA_BRISI} title="Obriši kampanju" aria-label={`Obriši kampanju ${c.naziv}`}>
          <Trash2 size={16} aria-hidden="true" />
        </button>
      )}
    </>
  );

  return (
    <>
      {/* Računar: tabela */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full min-w-[800px] text-sm">
          <thead>
            <tr className="border-b border-border">
              <th scope="col" className="px-4 py-2.5 text-left">Kampanja</th>
              <th scope="col" className="px-2 py-2.5 text-left">Status</th>
              {BROJEVI_KAMPANJE.map((b) => (
                <th key={b.naziv} scope="col" className="px-2 py-2.5 text-right" title={b.opis}>{b.naziv}</th>
              ))}
              <th scope="col" className="px-2 py-2.5 text-right">Napravljena</th>
              {imaRadnje && <th scope="col" className="pl-1 pr-3 py-2.5"><span className="sr-only">Radnje</span></th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {campaigns.map((c) => (
              <tr key={c.id} className="hover:bg-background cursor-pointer" onClick={() => onOpen(c.id)}>
                <td className="px-4 py-2.5 max-w-[18rem]">
                  <button
                    type="button"
                    onClick={(e) => { e.stopPropagation(); onOpen(c.id); }}
                    className="block max-w-full text-left font-medium text-gray-900 truncate rounded hover:text-primary-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                  >
                    {c.naziv}
                  </button>
                  <p className="text-[13px] text-gray-600 truncate">{NACIN_SLANJA[c.channel_mode] ?? c.channel_mode}</p>
                  {c.error && <p className="text-[13px] text-danger-ink truncate" title={c.error}>{c.error}</p>}
                </td>
                <td className="px-2 py-2.5">
                  <Badge ton={TON_KAMPANJE[c.status] ?? 'neutral'}>{statusLabels[c.status] || c.status}</Badge>
                </td>
                {BROJEVI_KAMPANJE.map((b) => {
                  const v = b.vrijednost(c);
                  return (
                    <td key={b.naziv} className={`px-2 py-2.5 text-right tabular-nums ${b.lose && v > 0 ? 'text-danger-ink font-medium' : v === 0 ? 'text-gray-600' : 'text-gray-900'}`}>{v}</td>
                  );
                })}
                <td className="px-2 py-2.5 text-right text-[13px] text-gray-600 whitespace-nowrap tabular-nums">{datumVrijeme(c.created_at)}</td>
                {imaRadnje && (
                  <td className="pl-1 pr-3 py-1.5">
                    <div className="flex justify-end gap-1">{radnje(c)}</div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Telefon: kartice */}
      <ul className="md:hidden divide-y divide-border">
        {campaigns.map((c) => (
          <li key={c.id} className="px-4 py-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => onOpen(c.id)}
                  className="block max-w-full text-left text-sm font-semibold text-gray-900 truncate rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                >
                  {c.naziv}
                </button>
                <p className="text-[13px] text-gray-600">{NACIN_SLANJA[c.channel_mode] ?? c.channel_mode} · {datumVrijeme(c.created_at)}</p>
                {c.error && <p className="text-[13px] text-danger-ink">{c.error}</p>}
              </div>
              <Badge ton={TON_KAMPANJE[c.status] ?? 'neutral'} className="shrink-0">{statusLabels[c.status] || c.status}</Badge>
            </div>
            <dl className="mt-2.5 grid grid-cols-4 gap-1.5 text-center">
              {BROJEVI_KAMPANJE.map((b) => {
                const v = b.vrijednost(c);
                return (
                  <div key={b.naziv} className="rounded-lg bg-background px-1 py-1.5">
                    <dt className="text-[11px] text-gray-600 truncate">{b.naziv}</dt>
                    <dd className={`text-sm font-semibold tabular-nums ${b.lose && v > 0 ? 'text-danger-ink' : 'text-gray-900'}`}>{v}</dd>
                  </div>
                );
              })}
            </dl>
            {imaRadnje && <div className="mt-2 flex justify-end gap-1">{radnje(c)}</div>}
          </li>
        ))}
      </ul>
    </>
  );
}

// ============================================================
// TAB: IZVJESTAJ — objedinjeni izvjestaj svih poruka (kampanje + notifikacije)
// ============================================================

interface UnifiedMessage {
  id: string;
  source: 'kampanja' | 'podsjetnik' | 'potvrda' | 'otkazivanje' | 'potvrdjivanje' | 'test' | 'kontrola' | 'post_procedura';
  source_label: string;
  datum: string;
  primalac: string;
  telefon: string;
  kanal: string;
  status: string;
  viber_dlr: string | null;
  viber_message_status: string | null;
  sms_dlr: string | null;
  fallbacked: boolean;
  clicked: boolean;
  error: string | null;
  tekst: string | null;
  campaign_id?: string | null;
  /** Izracunat DLR za prikaz u Izvjestaju (uzima u obzir Omni DLR + rakunat status). */
  display_dlr: string;
}

/**
 * Finalni DLR prikaz po Omni semantici + rakunat-u:
 * - Ako je Viber DLR dostupan, on je primarni (ukljucuje i pending/expired/failed...)
 * - Ako je samo SMS DLR, mapiraj submitted -> delivered (rakunat gateway accepted)
 * - Ako nijedno, ali row ima `sent` status (SMS kroz rakunat), prikazi `sent`
 * - Ako je `failed`, prikazi `failed`
 * - Fallback: `pending`
 */
function computeDisplayDlr(m: {
  viber_dlr: string | null;
  sms_dlr: string | null;
  status: string;
  fallbacked: boolean;
  kanal: string;
}): string {
  // Viber kanal dominira ako postoji
  if (m.viber_dlr) {
    if (m.viber_dlr === 'delivered') return 'delivered';
    if (m.viber_dlr === 'pending') {
      // Ako je fallback vec prosao i SMS submitted, nije vise pending
      if (m.fallbacked && (m.sms_dlr === 'delivered' || m.sms_dlr === 'submitted')) return 'delivered';
      return 'pending';
    }
    // Failed/expired/blocked/not_viber_user/no_suitable_device
    if (m.fallbacked && (m.sms_dlr === 'delivered' || m.sms_dlr === 'submitted')) return 'delivered';
    return m.viber_dlr;
  }
  // SMS kroz Omni
  if (m.sms_dlr) {
    if (m.sms_dlr === 'delivered' || m.sms_dlr === 'submitted') return 'delivered';
    if (m.sms_dlr === 'pending') return 'pending';
    return m.sms_dlr;
  }
  // Nema DLR-a — SMS kroz rakunat ili failed
  if (m.status === 'failed') return 'failed';
  if (m.status === 'sent' || m.status === 'delivered') return 'sent';
  return 'pending';
}

function IzvjestajTab() {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [recipients, setRecipients] = useState<any[]>([]);
  const [notifs, setNotifs] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [sourceFilter, setSourceFilter] = useState<'sve' | 'kampanja' | 'podsjetnik' | 'potvrda' | 'test'>('sve');
  const [channelFilter, setChannelFilter] = useState<'sve' | 'viber' | 'sms'>('sve');

  async function load() {
    setLoading(true);

    // 1. Kampanje
    let cq = supabase.from('campaigns').select('*').order('created_at', { ascending: false });
    if (dateFrom) cq = cq.gte('created_at', `${dateFrom}T00:00:00`);
    if (dateTo) cq = cq.lte('created_at', `${dateTo}T23:59:59`);
    const { data: camps, error: campsErr } = await cq;
    if (campsErr) console.error('[Izvjestaj] campaigns error:', campsErr);
    setCampaigns((camps || []) as Campaign[]);

    // 2. Campaign recipients za hronoloski feed
    const ids = (camps || []).map((c: any) => c.id);
    if (ids.length > 0) {
      const { data: recs, error: recsErr } = await supabase
        .from('campaign_recipients')
        .select('id, campaign_id, ime, telefon, channel_used, viber_dlr, viber_message_status, sms_dlr, fallbacked, clicked, error, created_at')
        .in('campaign_id', ids)
        .order('created_at', { ascending: false });
      if (recsErr) console.error('[Izvjestaj] campaign_recipients error:', recsErr);
      setRecipients(recs || []);
    } else {
      setRecipients([]);
    }

    // 3. Notifikacije (podsjetnici, potvrde, test poruke, itd. — sve osim campaign recipient-a)
    let nq = supabase
      .from('notifications')
      .select('id, tip, kanal, status, sadrzaj, patient_ime, patient_telefon, error, datum_slanja, channel_used, viber_dlr, viber_message_status, sms_dlr, fallbacked, omni_sending_id')
      .order('datum_slanja', { ascending: false });
    if (dateFrom) nq = nq.gte('datum_slanja', `${dateFrom}T00:00:00`);
    if (dateTo) nq = nq.lte('datum_slanja', `${dateTo}T23:59:59`);
    const { data: nsData, error: nsErr } = await nq;
    let ns: any[] = nsData || [];
    if (nsErr) {
      // Fallback: ako neka kolona fali (npr. prije migracije), ucitaj minimalan set kolona
      console.error('[Izvjestaj] notifications error, retrying with minimal columns:', nsErr);
      let fallback = supabase
        .from('notifications')
        .select('id, tip, kanal, status, sadrzaj, patient_ime, patient_telefon, error, datum_slanja')
        .order('datum_slanja', { ascending: false });
      if (dateFrom) fallback = fallback.gte('datum_slanja', `${dateFrom}T00:00:00`);
      if (dateTo) fallback = fallback.lte('datum_slanja', `${dateTo}T23:59:59`);
      const { data: ns2, error: ns2Err } = await fallback;
      if (ns2Err) console.error('[Izvjestaj] notifications fallback error:', ns2Err);
      ns = (ns2 || []) as any[];
    }
    setNotifs(ns);

    setLoading(false);
  }

  useEffect(() => { load(); }, [dateFrom, dateTo]);

  // Objedinjen hronoloski feed
  const unifiedMessages = useMemo<UnifiedMessage[]>(() => {
    const campaignMap = new Map(campaigns.map((c) => [c.id, c]));

    const fromRecipients: UnifiedMessage[] = recipients.map((r: any) => {
      const camp = campaignMap.get(r.campaign_id);
      const kanal = r.channel_used || '—';
      const fallbacked = !!r.fallbacked;
      const status = r.viber_dlr === 'delivered' || r.sms_dlr === 'delivered' || r.sms_dlr === 'submitted' ? 'sent' : (r.viber_dlr || r.sms_dlr || 'pending');
      return {
        id: `cr-${r.id}`,
        source: 'kampanja',
        source_label: camp ? `Kampanja: ${camp.naziv}` : 'Kampanja',
        datum: r.created_at,
        primalac: r.ime,
        telefon: r.telefon,
        kanal,
        status,
        viber_dlr: r.viber_dlr,
        viber_message_status: r.viber_message_status,
        sms_dlr: r.sms_dlr,
        fallbacked,
        clicked: !!r.clicked,
        error: r.error,
        tekst: camp?.viber_text || camp?.sms_text || null,
        campaign_id: r.campaign_id,
        display_dlr: computeDisplayDlr({ viber_dlr: r.viber_dlr, sms_dlr: r.sms_dlr, status, fallbacked, kanal }),
      };
    });

    const fromNotifs: UnifiedMessage[] = notifs.map((n: any) => {
      const kanal = n.channel_used || n.kanal || '—';
      const fallbacked = !!n.fallbacked;
      return {
        id: `n-${n.id}`,
        source: n.tip as any,
        source_label: n.tip === 'podsjetnik' ? 'Podsjetnik'
          : n.tip === 'potvrda' ? 'Potvrda termina'
          : n.tip === 'otkazivanje' ? 'Otkazivanje'
          : n.tip === 'potvrdjivanje' ? 'Potvrda statusa'
          : n.tip === 'test' ? 'Test poruka'
          : n.tip,
        datum: n.datum_slanja,
        primalac: n.patient_ime || '—',
        telefon: n.patient_telefon || '—',
        kanal,
        status: n.status,
        viber_dlr: n.viber_dlr,
        viber_message_status: n.viber_message_status,
        sms_dlr: n.sms_dlr,
        fallbacked,
        clicked: false,
        error: n.error,
        tekst: n.sadrzaj,
        display_dlr: computeDisplayDlr({ viber_dlr: n.viber_dlr, sms_dlr: n.sms_dlr, status: n.status, fallbacked, kanal }),
      };
    });

    return [...fromRecipients, ...fromNotifs]
      .filter((m) => {
        if (sourceFilter !== 'sve' && m.source !== sourceFilter) return false;
        if (channelFilter !== 'sve' && m.kanal !== channelFilter) return false;
        return true;
      })
      .sort((a, b) => new Date(b.datum).getTime() - new Date(a.datum).getTime());
  }, [campaigns, recipients, notifs, sourceFilter, channelFilter]);

  // Ukupna statistika PREKO OBA izvora (kampanje + notifikacije)
  const stats = useMemo(() => {
    const all = unifiedMessages;
    const total = all.length;
    // Delivered = display_dlr == 'delivered' ili 'sent' (SMS kroz rakunat — gateway accepted)
    const viberDelivered = all.filter((m) => m.kanal === 'viber' && m.display_dlr === 'delivered').length;
    const smsDelivered = all.filter((m) => m.kanal === 'sms' && (m.display_dlr === 'delivered' || m.display_dlr === 'sent')).length;
    const seen = all.filter((m) => m.viber_message_status === 'seen').length;
    const clicked = all.filter((m) => m.clicked).length;
    const fallback = all.filter((m) => m.fallbacked).length;
    const notViberUser = all.filter((m) => m.viber_dlr === 'not_viber_user').length;
    const noSuitableDevice = all.filter((m) => m.viber_dlr === 'no_suitable_device').length;
    const blocked = all.filter((m) => m.viber_dlr === 'blocked').length;
    const expired = all.filter((m) => m.viber_dlr === 'expired').length;
    const failed = all.filter((m) => m.viber_dlr === 'failed').length;

    return {
      total, viberDelivered, smsDelivered, seen, clicked, fallback,
      viberFailReasons: { notViberUser, noSuitableDevice, blocked, expired, failed },
    };
  }, [unifiedMessages]);

  const pct = (num: number, denom: number) => denom > 0 ? Math.round((num / denom) * 100) : 0;

  const prikazane = unifiedMessages.slice(0, 300);

  return (
    <div className="space-y-4">
      {/* Period */}
      <div className="flex flex-wrap items-end gap-3">
        <label className="block">
          <span className={`${OZNAKA} block mb-1`}>Od</span>
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={POLJE} />
        </label>
        <label className="block">
          <span className={`${OZNAKA} block mb-1`}>Do</span>
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={POLJE} />
        </label>
        <Button variant="secondary" onClick={load}>Osvježi</Button>
        {(dateFrom || dateTo) && (
          <Button variant="ghost" onClick={() => { setDateFrom(''); setDateTo(''); }}>Cijeli period</Button>
        )}
      </div>

      {loading ? (
        <Card><p role="status" className="py-8 text-center text-sm text-gray-600">Učitavam izvještaj…</p></Card>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-3">
            <Stat naslov="Poslato" vrijednost={stats.total} ton="teal" opis="poruka ukupno" />
            <Stat naslov="Viber isporučeno" vrijednost={stats.viberDelivered} opis={`${pct(stats.viberDelivered, stats.total)}% poslatih`} />
            <Stat naslov="Viđeno" vrijednost={stats.seen} opis={`${pct(stats.seen, stats.viberDelivered)}% isporučenih`} />
            <Stat naslov="Klik na link" vrijednost={stats.clicked} opis={`${pct(stats.clicked, stats.viberDelivered)}% isporučenih`} />
            <Stat naslov="Prešlo na SMS" vrijednost={stats.fallback} opis={`${pct(stats.fallback, stats.total)}% poslatih`} />
            <Stat naslov="SMS isporučeno" vrijednost={stats.smsDelivered} opis="kao SMS poruka" />
          </div>

          {/* Zašto Viber nije isporučen */}
          <Card>
            <h3 className={NASLOV_KARTICE}>Zašto Viber poruka nije isporučena</h3>
            <dl className="mt-3 grid grid-cols-2 sm:grid-cols-5 gap-2">
              {[
                { label: 'Nema Viber', value: stats.viberFailReasons.notViberUser },
                { label: 'Nema odgovarajući uređaj', value: stats.viberFailReasons.noSuitableDevice },
                { label: 'Blokirao poruke', value: stats.viberFailReasons.blocked, lose: true },
                { label: 'Isteklo', value: stats.viberFailReasons.expired },
                { label: 'Greška pri slanju', value: stats.viberFailReasons.failed, lose: true },
              ].map((r) => (
                <div key={r.label} className="rounded-xl bg-background px-3 py-2.5">
                  <dt className="text-[13px] text-gray-600">{r.label}</dt>
                  <dd className={`text-xl font-semibold tabular-nums ${r.lose && r.value > 0 ? 'text-danger-ink' : 'text-gray-900'}`}>{r.value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-[13px] text-gray-600 mt-3 max-w-[70ch]">
              Kod kampanja „Viber, pa SMS” poruka se u ovim slučajevima sama šalje kao SMS. Koliko ih je tako poslato piše na pločici „Prešlo na SMS”.
            </p>
          </Card>

          {/* Sve poruke: kampanje, podsjetnici, potvrde, probne */}
          <Card padding={false} className="overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex flex-wrap items-center gap-x-3 gap-y-2">
              <h3 className={`${NASLOV_KARTICE} w-full sm:w-auto sm:me-auto`}>
                Sve poruke
                <span className="ms-2 text-sm font-normal text-gray-600 tabular-nums">{unifiedMessages.length}</span>
              </h3>
              <select
                aria-label="Vrsta poruke"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value as any)}
                className={`${POLJE} flex-1 sm:flex-initial`}
              >
                <option value="sve">Sve vrste</option>
                <option value="kampanja">Kampanje</option>
                <option value="podsjetnik">Podsjetnici</option>
                <option value="potvrda">Potvrde</option>
                <option value="test">Probne poruke</option>
              </select>
              <select
                aria-label="Kanal"
                value={channelFilter}
                onChange={(e) => setChannelFilter(e.target.value as any)}
                className={`${POLJE} flex-1 sm:flex-initial`}
              >
                <option value="sve">Svi kanali</option>
                <option value="viber">Viber</option>
                <option value="sms">SMS</option>
              </select>
            </div>
            {unifiedMessages.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-gray-600">Nema poruka za izabrani period i filtere.</p>
            ) : (
              <>
                {/* Računar: tabela */}
                <div className="hidden md:block max-h-[500px] overflow-auto">
                  <table className="w-full min-w-[820px] text-sm">
                    <thead>
                      <tr>
                        {['Vrijeme', 'Primalac', 'Telefon', 'Kanal', 'Isporuka', 'Izvor'].map((h) => (
                          <th key={h} scope="col" className="sticky top-0 z-10 bg-surface px-4 py-2.5 text-left shadow-[inset_0_-1px_0_var(--color-border)]">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {prikazane.map((m) => (
                        <tr key={m.id} className="hover:bg-background">
                          <td className="px-4 py-2 text-[13px] text-gray-600 whitespace-nowrap tabular-nums">{datumVrijeme(m.datum)}</td>
                          <td className="px-4 py-2 font-medium text-gray-900 max-w-[12rem] truncate">{m.primalac}</td>
                          <td className="px-4 py-2 text-gray-600 whitespace-nowrap tabular-nums">{m.telefon}</td>
                          <td className="px-4 py-2 whitespace-nowrap text-gray-900">
                            {nazivKanala(m.kanal)}
                            {m.fallbacked && <span className="text-[13px] text-gray-600"> umjesto Vibera</span>}
                          </td>
                          <td className="px-4 py-2">
                            <span className="flex flex-wrap gap-1">
                              <Badge ton={tonIsporuke(m.display_dlr)}>{ISPORUKA_NAZIV[m.display_dlr] ?? m.display_dlr}</Badge>
                              {m.viber_message_status === 'seen' && <Badge ton="brand">Viđeno</Badge>}
                              {m.clicked && <Badge ton="info">Klik</Badge>}
                            </span>
                          </td>
                          <td className="px-4 py-2 max-w-[18rem]">
                            {m.campaign_id ? (
                              <button
                                type="button"
                                onClick={() => setSelectedId(m.campaign_id!)}
                                className="block max-w-full text-left text-primary-700 truncate rounded hover:text-primary-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus"
                              >
                                {m.source_label}
                              </button>
                            ) : (
                              <span className="block text-gray-900 truncate">{m.source_label}</span>
                            )}
                            {m.error && <span className="block text-[13px] text-danger-ink truncate" title={m.error}>{m.error}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Telefon: kartice */}
                <ul className="md:hidden divide-y divide-border">
                  {prikazane.map((m) => (
                    <li key={m.id} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium text-gray-900 truncate">{m.primalac}</p>
                        <Badge ton={tonIsporuke(m.display_dlr)} className="shrink-0">{ISPORUKA_NAZIV[m.display_dlr] ?? m.display_dlr}</Badge>
                      </div>
                      <p className="text-[13px] text-gray-600 mt-0.5">
                        {m.campaign_id ? (
                          <button type="button" onClick={() => setSelectedId(m.campaign_id!)} className="text-primary-700 rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-focus">
                            {m.source_label}
                          </button>
                        ) : m.source_label}
                        <span aria-hidden="true"> · </span>
                        {nazivKanala(m.kanal)}{m.fallbacked ? ' umjesto Vibera' : ''}
                        {m.viber_message_status === 'seen' && <> · viđeno</>}
                      </p>
                      <p className="flex justify-between gap-2 text-[13px] text-gray-600 tabular-nums">
                        <span className="truncate">{m.telefon}</span>
                        <span className="shrink-0">{datumVrijeme(m.datum)}</span>
                      </p>
                      {m.error && <p className="text-[13px] text-danger-ink mt-1">{m.error}</p>}
                    </li>
                  ))}
                </ul>

                {unifiedMessages.length > 300 && (
                  <p className="px-4 py-2.5 text-center text-[13px] text-gray-600 border-t border-border">
                    Prikazano je prvih 300 od {unifiedMessages.length} poruka. Suzite period da vidite ostale.
                  </p>
                )}
              </>
            )}
          </Card>

          {/* Kampanje u periodu */}
          <Card padding={false} className="overflow-hidden">
            <div className="px-4 py-3 border-b border-border">
              <h3 className={NASLOV_KARTICE}>Kampanje u periodu</h3>
            </div>
            {campaigns.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-gray-600">Nema kampanja u izabranom periodu.</p>
            ) : (
              <TabelaKampanja campaigns={campaigns} onOpen={setSelectedId} />
            )}
          </Card>
        </>
      )}

      {selectedId && <CampaignDetails campaignId={selectedId} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

// ============================================================
// TAB: KONTAKTI
// ============================================================
function KontaktiTab() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [importing, setImporting] = useState(false);

  async function load() {
    setLoading(true);
    const { data } = await supabase.from('contacts').select('*').order('created_at', { ascending: false });
    setContacts((data || []) as Contact[]);
    setLoading(false);
  }

  useEffect(() => {
    load();
  }, []);

  async function handleDelete(id: string) {
    if (!(await potvrdi('Obrisati ovaj kontakt?', { potvrdi: 'Obriši kontakt', opasno: true }))) return;
    await supabase.from('contacts').delete().eq('id', id);
    load();
  }

  function handleEdit(c: Contact) {
    setEditing(c);
    setShowForm(true);
  }

  async function handleCsvImport(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      const header = lines[0].split(',').map((h) => h.trim().toLowerCase());

      const idxIme = header.findIndex((h) => h === 'ime' || h === 'first_name' || h === 'name');
      const idxPrezime = header.findIndex((h) => h === 'prezime' || h === 'last_name' || h === 'surname');
      const idxTelefon = header.findIndex((h) => h === 'telefon' || h === 'phone' || h === 'broj');
      const idxEmail = header.findIndex((h) => h === 'email' || h === 'e-mail');
      const idxTags = header.findIndex((h) => h === 'tags' || h === 'tagovi');

      if (idxTelefon < 0 || idxIme < 0) {
        void obavijesti('CSV mora imati kolone "ime" i "telefon".');
        return;
      }

      const rows = lines.slice(1).map((line) => {
        const cols = line.split(',').map((c) => c.trim());
        return {
          ime: cols[idxIme] || '',
          prezime: idxPrezime >= 0 ? cols[idxPrezime] || null : null,
          telefon: cols[idxTelefon] || '',
          email: idxEmail >= 0 ? cols[idxEmail] || null : null,
          tags: idxTags >= 0 && cols[idxTags] ? cols[idxTags].split(';').map((t) => t.trim()).filter(Boolean) : [],
        };
      }).filter((r) => r.ime && r.telefon);

      if (rows.length === 0) {
        void obavijesti('Nema validnih redova u CSV fajlu.');
        return;
      }

      const { error } = await supabase.from('contacts').insert(rows);
      if (error) {
        void obavijesti('Greška pri uvozu: ' + error.message);
      } else {
        void obavijesti(`Uvezeno ${rows.length} kontakata.`);
        load();
      }
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.ime.toLowerCase().includes(q) ||
        (c.prezime || '').toLowerCase().includes(q) ||
        c.telefon.includes(q),
    );
  }, [contacts, search]);

  const trazi = search.trim();

  return (
    <div className="space-y-3">
      <GlavnaRadnja className="mb-1">
        <label className="inline-flex items-center justify-center gap-2 min-h-10 px-4 py-2 text-sm font-medium rounded-xl bg-white text-gray-900 border border-border hover:bg-background transition-colors cursor-pointer focus-within:ring-2 focus-within:ring-focus focus-within:ring-offset-2">
          {importing ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Upload size={16} aria-hidden="true" />}
          Uvezi CSV
          <input type="file" accept=".csv" className="sr-only" onChange={handleCsvImport} />
        </label>
        <Button onClick={() => { setEditing(null); setShowForm(true); }}>
          <Plus size={16} aria-hidden="true" /> Novi kontakt
        </Button>
      </GlavnaRadnja>

      <div className="flex flex-wrap items-center gap-3">
        <Pretraga value={search} onChange={setSearch} placeholder="Ime, prezime ili telefon" oznaka="Pretraga kontakata" className="w-full sm:w-80" />
        <p className="text-sm text-gray-600 ms-auto tabular-nums">{filtered.length} {oblik(filtered.length, 'kontakt', 'kontakta', 'kontakata')}</p>
      </div>

      <Card padding={false} className="overflow-hidden">
        {loading ? (
          <p role="status" className="py-10 text-center text-sm text-gray-600">Učitavam kontakte…</p>
        ) : filtered.length === 0 ? (
          <div className={PRAZNO}>
            <Users size={28} strokeWidth={1.5} className="mx-auto mb-3 text-gray-600" aria-hidden="true" />
            <p className="text-sm font-semibold text-gray-900">{trazi ? `Nema kontakata za „${trazi}”` : 'Još nema kontakata'}</p>
            <p className="text-[13px] text-gray-600 mt-1">
              {trazi ? 'Provjerite kako je ime napisano ili pretražite po telefonu.' : 'Dodajte kontakt ručno ili uvezite CSV fajl sa kolonama „ime” i „telefon”.'}
            </p>
          </div>
        ) : (
          <>
            {/* Računar: tabela */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th scope="col" className="px-4 py-2.5 text-left">Ime i prezime</th>
                    <th scope="col" className="px-4 py-2.5 text-left">Telefon</th>
                    <th scope="col" className="px-4 py-2.5 text-left">Email</th>
                    <th scope="col" className="px-4 py-2.5 text-left">Oznake</th>
                    <th scope="col" className="px-4 py-2.5"><span className="sr-only">Radnje</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filtered.map((c) => (
                    <tr key={c.id} className="hover:bg-background">
                      <td className="px-4 py-2 max-w-[18rem]">
                        <p className="font-medium text-gray-900 truncate">{c.ime} {c.prezime}</p>
                        {c.napomena && <p className="text-[13px] text-gray-600 truncate" title={c.napomena}>{c.napomena}</p>}
                      </td>
                      <td className="px-4 py-2 text-gray-900 whitespace-nowrap tabular-nums">{c.telefon}</td>
                      <td className="px-4 py-2 text-gray-600 max-w-[16rem] truncate">{c.email || '—'}</td>
                      <td className="px-4 py-2">
                        <span className="flex flex-wrap gap-1">
                          {(c.tags || []).map((t) => <Badge key={t}>{t}</Badge>)}
                        </span>
                      </td>
                      <td className="px-4 py-1.5">
                        <div className="flex justify-end gap-1">
                          <button type="button" onClick={() => handleEdit(c)} className={IKONA_DUGME} title="Uredi" aria-label={`Uredi kontakt ${c.ime} ${c.prezime || ''}`}>
                            <Edit size={16} aria-hidden="true" />
                          </button>
                          <button type="button" onClick={() => handleDelete(c.id)} className={IKONA_BRISI} title="Obriši" aria-label={`Obriši kontakt ${c.ime} ${c.prezime || ''}`}>
                            <Trash2 size={16} aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Telefon: redovi */}
            <ul className="md:hidden divide-y divide-border">
              {filtered.map((c) => (
                <li key={c.id} className="px-4 py-3 flex items-center gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-gray-900 truncate">{c.ime} {c.prezime}</p>
                    <p className="text-[13px] text-gray-600 truncate tabular-nums">{c.telefon}{c.email ? ` · ${c.email}` : ''}</p>
                    {(c.tags || []).length > 0 && (
                      <span className="mt-1 flex flex-wrap gap-1">{(c.tags || []).map((t) => <Badge key={t}>{t}</Badge>)}</span>
                    )}
                  </div>
                  <button type="button" onClick={() => handleEdit(c)} className={`${IKONA_DUGME} size-10`} aria-label={`Uredi kontakt ${c.ime} ${c.prezime || ''}`}>
                    <Edit size={16} aria-hidden="true" />
                  </button>
                  <button type="button" onClick={() => handleDelete(c.id)} className={`${IKONA_BRISI} size-10`} aria-label={`Obriši kontakt ${c.ime} ${c.prezime || ''}`}>
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>

      {showForm && (
        <ContactForm
          contact={editing}
          onClose={() => { setShowForm(false); setEditing(null); }}
          onSaved={() => { setShowForm(false); setEditing(null); load(); }}
        />
      )}
    </div>
  );
}

function ContactForm({ contact, onClose, onSaved }: { contact: Contact | null; onClose: () => void; onSaved: () => void }) {
  const panel = useDialog<HTMLDivElement>(true, onClose);
  const [ime, setIme] = useState(contact?.ime || '');
  const [prezime, setPrezime] = useState(contact?.prezime || '');
  const [telefon, setTelefon] = useState(contact?.telefon || '');
  const [email, setEmail] = useState(contact?.email || '');
  const [tagsStr, setTagsStr] = useState((contact?.tags || []).join(', '));
  const [napomena, setNapomena] = useState(contact?.napomena || '');
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!ime || !telefon) return;
    setSaving(true);
    const payload = {
      ime, prezime: prezime || null, telefon, email: email || null,
      tags: tagsStr.split(',').map((t) => t.trim()).filter(Boolean),
      napomena: napomena || null,
      updated_at: new Date().toISOString(),
    };
    if (contact) {
      await supabase.from('contacts').update(payload).eq('id', contact.id);
    } else {
      await supabase.from('contacts').insert(payload);
    }
    setSaving(false);
    onSaved();
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div ref={panel} role="dialog" aria-modal="true" tabIndex={-1} aria-label={contact ? 'Uredi kontakt' : 'Novi kontakt'} className="bg-white rounded-2xl shadow-xl max-w-md w-full p-6 space-y-4 focus:outline-none">
        <h3 className="text-lg font-semibold text-gray-900">{contact ? 'Uredi kontakt' : 'Novi kontakt'}</h3>
        <Input label="Ime *" value={ime} onChange={(e) => setIme(e.target.value)} />
        <Input label="Prezime" value={prezime} onChange={(e) => setPrezime(e.target.value)} />
        <Input label="Telefon *" value={telefon} onChange={(e) => setTelefon(e.target.value)} placeholder="+38267..." />
        <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Input label="Oznake (odvojene zarezima)" value={tagsStr} onChange={(e) => setTagsStr(e.target.value)} />
        <div>
          <Textarea label="Napomena"
            value={napomena}
            onChange={(e) => setNapomena(e.target.value)}
            rows={2}
          />
        </div>
        <div className="flex gap-2 justify-end pt-2">
          <Button variant="secondary" onClick={onClose}>Otkaži</Button>
          <Button onClick={handleSave} disabled={!ime || !telefon || saving}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : 'Sačuvaj'}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// TAB: GRUPE
// ============================================================
function GrupeTab() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);

  async function load() {
    setLoading(true);
    const { data } = await supabase.from('contact_groups').select('*').order('created_at', { ascending: false });
    setGroups((data || []) as Group[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function handleDelete(id: string) {
    if (!(await potvrdi('Obrisati ovu grupu?', { potvrdi: 'Obriši grupu', opasno: true }))) return;
    await supabase.from('contact_groups').delete().eq('id', id);
    load();
  }

  return (
    <div className="space-y-3">
      <GlavnaRadnja className="mb-1">
        <Button onClick={() => setShowForm(true)}>
          <Plus size={16} aria-hidden="true" /> Nova grupa
        </Button>
      </GlavnaRadnja>

      <Card padding={false} className="overflow-hidden">
        {loading ? (
          <p role="status" className="py-10 text-center text-sm text-gray-600">Učitavam grupe…</p>
        ) : groups.length === 0 ? (
          <div className={PRAZNO}>
            <Tags size={28} strokeWidth={1.5} className="mx-auto mb-3 text-gray-600" aria-hidden="true" />
            <p className="text-sm font-semibold text-gray-900">Još nema grupa</p>
            <p className="text-[13px] text-gray-600 mt-1">Grupa je skup primalaca kojem se kampanja šalje odjednom.</p>
            <Button className="mt-4" onClick={() => setShowForm(true)}>
              <Plus size={16} aria-hidden="true" /> Nova grupa
            </Button>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {groups.map((g) => (
              <li key={g.id} className="px-4 py-3 flex items-center gap-3">
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-gray-900 truncate">{g.naziv}</p>
                  <p className="text-[13px] text-gray-600 truncate">
                    {g.tip === 'staticka' ? 'Fiksna lista primalaca' : 'Primaoci se biraju filterom pri svakom slanju'}
                    {g.napomena && ` · ${g.napomena}`}
                  </p>
                </div>
                <Badge ton={g.tip === 'staticka' ? 'neutral' : 'brand'} className="shrink-0">{g.tip === 'staticka' ? 'Statička' : 'Dinamička'}</Badge>
                <button type="button" onClick={() => handleDelete(g.id)} className={`${IKONA_BRISI} size-10 md:size-9`} title="Obriši grupu" aria-label={`Obriši grupu ${g.naziv}`}>
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {showForm && <GroupForm onClose={() => setShowForm(false)} onSaved={() => { setShowForm(false); load(); }} />}
    </div>
  );
}

function GroupForm({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const panel = useDialog<HTMLDivElement>(true, onClose);
  const [naziv, setNaziv] = useState('');
  const [tip, setTip] = useState<'staticka' | 'dinamicka'>('staticka');
  const [napomena, setNapomena] = useState('');
  const [saving, setSaving] = useState(false);

  // Static: izabrani pacijenti + contacts
  const [patients, setPatients] = useState<PatientLite[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [selectedPatientIds, setSelectedPatientIds] = useState<Set<string>>(new Set());
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(new Set());
  const [memberSearch, setMemberSearch] = useState('');

  // Dynamic: filter
  const [grad, setGrad] = useState('');
  const [yearFrom, setYearFrom] = useState('');
  const [yearTo, setYearTo] = useState('');
  const [tagFilter, setTagFilter] = useState('');

  useEffect(() => {
    (async () => {
      const { data: p } = await supabase.from('patients').select('id, ime, prezime, telefon, grad, datum_rodjenja, tagovi').not('telefon', 'is', null).limit(500);
      setPatients((p || []) as PatientLite[]);
      const { data: c } = await supabase.from('contacts').select('*').limit(500);
      setContacts((c || []) as Contact[]);
    })();
  }, []);

  const filteredPatients = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return patients;
    return patients.filter((p) => `${p.ime} ${p.prezime}`.toLowerCase().includes(q) || (p.telefon || '').includes(q));
  }, [patients, memberSearch]);

  const filteredContacts = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter((c) => `${c.ime} ${c.prezime || ''}`.toLowerCase().includes(q) || c.telefon.includes(q));
  }, [contacts, memberSearch]);

  async function handleSave() {
    if (!naziv) return;
    setSaving(true);

    if (tip === 'dinamicka') {
      const filter: any = {};
      if (grad) filter.grad = grad;
      if (yearFrom) filter.year_from = parseInt(yearFrom);
      if (yearTo) filter.year_to = parseInt(yearTo);
      if (tagFilter) filter.tagovi = tagFilter.split(',').map((t) => t.trim()).filter(Boolean);

      await supabase.from('contact_groups').insert({
        naziv, tip: 'dinamicka', filter_json: filter, napomena: napomena || null,
      });
    } else {
      const { data: grp } = await supabase.from('contact_groups').insert({
        naziv, tip: 'staticka', napomena: napomena || null,
      }).select('id').single();

      if (grp?.id) {
        const members = [
          ...Array.from(selectedPatientIds).map((pid) => ({ group_id: grp.id, patient_id: pid, contact_id: null })),
          ...Array.from(selectedContactIds).map((cid) => ({ group_id: grp.id, patient_id: null, contact_id: cid })),
        ];
        if (members.length > 0) {
          await supabase.from('contact_group_members').insert(members);
        }
      }
    }

    setSaving(false);
    onSaved();
  }

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div ref={panel} role="dialog" aria-modal="true" tabIndex={-1} aria-label="Nova grupa" className="bg-white rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto overscroll-contain p-6 space-y-4 focus:outline-none">
        <h3 className="text-lg font-semibold text-gray-900">Nova grupa</h3>
        <Input label="Naziv *" value={naziv} onChange={(e) => setNaziv(e.target.value)} />
        <div>
          <p className="block text-sm font-medium text-gray-700 mb-1">Tip grupe</p>
          <div className="flex gap-2">
            {([
              ['staticka', 'Statička', 'Fiksna lista koju birate sada'],
              ['dinamicka', 'Dinamička', 'Filter koji se primjenjuje pri svakom slanju'],
            ] as const).map(([vrijednost, naziv, opis]) => (
              <button
                key={vrijednost}
                type="button"
                aria-pressed={tip === vrijednost}
                onClick={() => setTip(vrijednost)}
                className={`flex-1 px-4 py-2.5 rounded-xl text-left border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
                  ${tip === vrijednost ? 'bg-primary-50 border-primary-200' : 'bg-white border-border hover:bg-background'}`}
              >
                <span className={`block text-sm font-semibold ${tip === vrijednost ? 'text-primary-800' : 'text-gray-900'}`}>{naziv}</span>
                <span className="block text-[13px] text-gray-600">{opis}</span>
              </button>
            ))}
          </div>
        </div>

        {tip === 'staticka' && (
          <div className="space-y-3">
            <Input
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Pretražite pacijente i kontakte"
            />
            <p className="text-[13px] text-gray-600 tabular-nums" aria-live="polite">
              Izabrano: {selectedPatientIds.size} {oblik(selectedPatientIds.size, 'pacijent', 'pacijenta', 'pacijenata')} i {selectedContactIds.size} {oblik(selectedContactIds.size, 'kontakt', 'kontakta', 'kontakata')}
            </p>
            <div className="border border-border rounded-xl max-h-60 overflow-y-auto overscroll-contain">
              <div className={`sticky top-0 px-3 py-2 bg-background ${OZNAKA}`}>Pacijenti ({filteredPatients.length})</div>
              {filteredPatients.slice(0, 100).map((p) => (
                <label key={p.id} className="flex items-center gap-2.5 min-h-9 px-3 text-sm text-gray-900 cursor-pointer hover:bg-background">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary-700"
                    checked={selectedPatientIds.has(p.id)}
                    onChange={(e) => {
                      const s = new Set(selectedPatientIds);
                      if (e.target.checked) s.add(p.id); else s.delete(p.id);
                      setSelectedPatientIds(s);
                    }}
                  />
                  {p.ime} {p.prezime} <span className="text-[13px] text-gray-600 tabular-nums">{p.telefon}</span>
                </label>
              ))}
              <div className={`sticky top-0 px-3 py-2 bg-background ${OZNAKA}`}>Kontakti ({filteredContacts.length})</div>
              {filteredContacts.slice(0, 100).map((c) => (
                <label key={c.id} className="flex items-center gap-2.5 min-h-9 px-3 text-sm text-gray-900 cursor-pointer hover:bg-background">
                  <input
                    type="checkbox"
                    className="size-4 accent-primary-700"
                    checked={selectedContactIds.has(c.id)}
                    onChange={(e) => {
                      const s = new Set(selectedContactIds);
                      if (e.target.checked) s.add(c.id); else s.delete(c.id);
                      setSelectedContactIds(s);
                    }}
                  />
                  {c.ime} {c.prezime || ''} <span className="text-[13px] text-gray-600 tabular-nums">{c.telefon}</span>
                </label>
              ))}
            </div>
          </div>
        )}

        {tip === 'dinamicka' && (
          <div className="space-y-3">
            <p className="text-[13px] text-gray-600">
              Filter bira pacijente svaki put kad se kampanja pokrene. Polje koje ostavite prazno se ne uzima u obzir.
            </p>
            <Input label="Grad" value={grad} onChange={(e) => setGrad(e.target.value)} placeholder="npr. Nikšić" />
            <div className="grid grid-cols-2 gap-3">
              <Input label="Godište od" type="number" value={yearFrom} onChange={(e) => setYearFrom(e.target.value)} placeholder="1960" />
              <Input label="Godište do" type="number" value={yearTo} onChange={(e) => setYearTo(e.target.value)} placeholder="2010" />
            </div>
            <Input label="Oznake (odvojene zarezima)" value={tagFilter} onChange={(e) => setTagFilter(e.target.value)} placeholder="vip, dugogodišnji" />
          </div>
        )}

        <div>
          <Textarea label="Napomena" value={napomena} onChange={(e) => setNapomena(e.target.value)} rows={2} />
        </div>

        <div className="flex gap-2 justify-end">
          <Button variant="secondary" onClick={onClose}>Otkaži</Button>
          <Button onClick={handleSave} disabled={!naziv || saving}>
            {saving ? <Loader2 size={16} className="animate-spin" /> : 'Sačuvaj grupu'}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// Viber bubble preview — simulira kako ce poruka izgledati u Viber-u
// ============================================================
function ViberPreview({ viberType = 'text_image_button', text, caption, actionUrl, imageUrl, videoUrl }: {
  viberType?: 'text_only' | 'text_button' | 'text_image_button' | 'video_text' | 'media_only';
  text: string;
  caption?: string;
  actionUrl?: string;
  imageUrl?: string;
  videoUrl?: string;
}) {
  const showText = viberType !== 'media_only';
  const showButton = viberType === 'text_button' || viberType === 'text_image_button';
  const showImage = viberType === 'text_image_button' || (viberType === 'media_only' && !videoUrl);
  const showVideo = viberType === 'video_text' || (viberType === 'media_only' && !!videoUrl);

  const hasButton = showButton && !!(caption && actionUrl);
  const hasImage = showImage && !!imageUrl;
  const hasVideo = showVideo && !!videoUrl;
  const isEmpty = (!showText || !text) && !hasImage && !hasButton && !hasVideo;

  return (
    <div>
      <p className={`${OZNAKA} mb-2`}>Kako će poruka izgledati u Viberu</p>

      {/* Telefon mockup */}
      <div className="bg-gradient-to-b from-purple-100 to-purple-50 rounded-2xl p-4 border border-purple-200">
        {/* Header — avatar + sender name */}
        <div className="flex items-center gap-2 mb-3 pb-2 border-b border-purple-200">
          <div className="w-8 h-8 rounded-full bg-purple-600 flex items-center justify-center text-white text-xs font-bold">
            V
          </div>
          <div>
            <p className="text-xs font-semibold text-gray-800">Ordinacija</p>
            <p className="text-xs text-gray-600">Poslovni nalog</p>
          </div>
        </div>

        {isEmpty ? (
          <p className="py-8 text-center text-[13px] text-gray-600">
            Popunite polja poruke i ovdje ćete vidjeti kako izgleda.
          </p>
        ) : (
          <div className="bg-white rounded-xl shadow-sm max-w-[280px] overflow-hidden">
            {/* Image (poster) */}
            {hasImage && (
              <div className="aspect-video bg-gray-100 relative">
                <img
                  src={imageUrl}
                  alt="Viber poster"
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLImageElement).style.display = 'none';
                    const fallback = (e.target as HTMLImageElement).nextElementSibling as HTMLElement | null;
                    if (fallback) fallback.style.display = 'flex';
                  }}
                />
                <div className="absolute inset-0 hidden items-center justify-center text-xs text-gray-600 bg-gray-100">
                  Slika se ne učitava
                </div>
              </div>
            )}

            {/* Video */}
            {hasVideo && (
              <div className="aspect-video bg-black relative">
                <video
                  src={videoUrl}
                  controls
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLVideoElement).style.display = 'none';
                    const fallback = (e.target as HTMLVideoElement).nextElementSibling as HTMLElement | null;
                    if (fallback) fallback.style.display = 'flex';
                  }}
                />
                <div className="absolute inset-0 hidden items-center justify-center text-xs text-gray-400 bg-gray-800">
                  Video se ne učitava
                </div>
              </div>
            )}

            {/* Text */}
            {showText && text && (
              <div className="px-3 py-2">
                <p className="text-sm text-gray-900 whitespace-pre-wrap leading-snug">{text}</p>
              </div>
            )}

            {/* Button */}
            {hasButton && (
              <div className="px-3 pb-3">
                <div className="bg-purple-600 text-white text-center text-sm font-medium py-2 rounded-lg">
                  {caption}
                </div>
                <p className="text-xs text-gray-600 text-center mt-1 truncate">{actionUrl}</p>
              </div>
            )}

            {/* Timestamp (as Viber shows) */}
            <div className="px-3 pb-2 text-right">
              <span className="text-xs text-gray-600">
                {new Date().toLocaleTimeString('sr-Latn-ME', { hour: '2-digit', minute: '2-digit' })}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Cena estimate info */}
      <p className="text-[13px] text-gray-600 mt-2">
        Viber poruka košta oko 0,003 € i može imati do 1000 znakova. Čeka se na isporuku 5 minuta kad postoji SMS zamjena, inače 60 minuta.
      </p>
    </div>
  );
}

// ============================================================
// TAB: NOVA KAMPANJA (wizard)
// ============================================================
type ViberType = 'text_only' | 'text_button' | 'text_image_button' | 'video_text' | 'media_only';

const VIBER_TYPES: Array<{ value: ViberType; label: string; icon: any; needsText: boolean; needsButton: boolean; needsImage: boolean; needsVideo: boolean }> = [
  { value: 'text_only',         label: 'Samo tekst',         icon: TypeIcon,  needsText: true,  needsButton: false, needsImage: false, needsVideo: false },
  { value: 'text_button',       label: 'Tekst i dugme',     icon: Square,    needsText: true,  needsButton: true,  needsImage: false, needsVideo: false },
  { value: 'text_image_button', label: 'Tekst, slika i dugme', icon: ImageIcon, needsText: true, needsButton: true, needsImage: true, needsVideo: false },
  { value: 'video_text',        label: 'Video i tekst',      icon: Video,     needsText: true,  needsButton: false, needsImage: false, needsVideo: true  },
  { value: 'media_only',        label: 'Samo slika',        icon: Layers,    needsText: false, needsButton: false, needsImage: true,  needsVideo: false },
];

function NovaKampanjaTab({ onDone }: { onDone: () => void }) {
  const [naziv, setNaziv] = useState('');
  const [channelMode, setChannelMode] = useState<ChannelMode>('viber_then_sms');
  const [smsText, setSmsText] = useState('');
  const [smsSender, setSmsSender] = useState('');
  const [viberType, setViberType] = useState<ViberType>('text_image_button');
  const [viberText, setViberText] = useState('');
  const [viberCaption, setViberCaption] = useState('');
  const [viberActionUrl, setViberActionUrl] = useState('');
  const [viberImageUrl, setViberImageUrl] = useState('');
  const [viberVideoUrl, setViberVideoUrl] = useState('');

  const [targetType, setTargetType] = useState<'svi_pacijenti' | 'grupa' | 'rucni' | 'filter'>('svi_pacijenti');
  const [groups, setGroups] = useState<Group[]>([]);
  const [targetGroupId, setTargetGroupId] = useState<string>('');

  const [patients, setPatients] = useState<PatientLite[]>([]);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [selectedPatients, setSelectedPatients] = useState<Set<string>>(new Set());
  const [selectedContacts, setSelectedContacts] = useState<Set<string>>(new Set());
  const [memberSearch, setMemberSearch] = useState('');
  // Per-recipient kanal override: id -> 'sms' | 'viber' | default (kampanjin channelMode)
  const [recipientChannels, setRecipientChannels] = useState<Map<string, 'sms' | 'viber'>>(new Map());

  // Filter
  const [filterGrad, setFilterGrad] = useState('');
  const [filterYearFrom, setFilterYearFrom] = useState('');
  const [filterYearTo, setFilterYearTo] = useState('');
  const [filterTags, setFilterTags] = useState('');

  // Scheduling
  const [sendMode, setSendMode] = useState<'now' | 'later'>('now');
  const [scheduledAt, setScheduledAt] = useState('');

  const [estimating, setEstimating] = useState(false);
  const [estimate, setEstimate] = useState<{ total: number; cost: number } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{ success: boolean; error?: string; sending_id?: string } | null>(null);

  useEffect(() => {
    (async () => {
      const { data: g } = await supabase.from('contact_groups').select('*').order('naziv');
      setGroups((g || []) as Group[]);
      const { data: p } = await supabase.from('patients').select('id, ime, prezime, telefon, grad, datum_rodjenja, tagovi').not('telefon', 'is', null).limit(500);
      setPatients((p || []) as PatientLite[]);
      const { data: c } = await supabase.from('contacts').select('*').limit(500);
      setContacts((c || []) as Contact[]);
    })();
  }, []);

  const smsInfo = useMemo(() => estimateSmsParts(smsText), [smsText]);

  function renderPersonalizedPreview(tpl: string): string {
    return tpl.replaceAll('{ime}', 'Marko').replaceAll('{prezime}', 'Petrovic').replaceAll('{ime_prezime}', 'Marko Petrovic');
  }

  async function handleSubmit() {
    if (!naziv) return void obavijesti('Naziv kampanje je obavezan');

    if (channelMode !== 'sms') {
      const cfg = VIBER_TYPES.find((t) => t.value === viberType)!;
      if (cfg.needsText && !viberText) return void obavijesti('Viber tekst je obavezan za ovaj tip poruke');
      if (cfg.needsButton && (!viberCaption || !viberActionUrl)) return void obavijesti('Caption i Action URL su obavezni za tip sa dugmetom');
      if (cfg.needsImage && !viberImageUrl) return void obavijesti('Image URL je obavezan za ovaj tip poruke');
      if (cfg.needsVideo && !viberVideoUrl) return void obavijesti('Video URL je obavezan za ovaj tip poruke');
      if (viberType === 'media_only' && !viberImageUrl && !viberVideoUrl) return void obavijesti('Za Media only treba Image URL ili Video URL');
    }

    if (channelMode !== 'viber' && !smsText) return void obavijesti('SMS tekst je obavezan (fallback ili primarni)');
    if (sendMode === 'later' && !scheduledAt) return void obavijesti('Izaberite datum i vrijeme zakazivanja');

    setSubmitting(true);
    setSubmitResult(null);

    const transactionId = `camp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const targetRucniIds = targetType === 'rucni'
      ? { patient_ids: Array.from(selectedPatients), contact_ids: Array.from(selectedContacts) }
      : null;
    const targetFilter = targetType === 'filter'
      ? {
          grad: filterGrad || undefined,
          year_from: filterYearFrom ? parseInt(filterYearFrom) : undefined,
          year_to: filterYearTo ? parseInt(filterYearTo) : undefined,
          tagovi: filterTags ? filterTags.split(',').map((t) => t.trim()).filter(Boolean) : undefined,
        }
      : null;

    const { data: inserted, error } = await supabase
      .from('campaigns')
      .insert({
        naziv,
        channel_mode: channelMode,
        sms_text: smsText || null,
        sms_sender: smsSender || null,
        viber_type: viberType,
        viber_text: viberText || null,
        viber_caption: viberCaption || null,
        viber_action_url: viberActionUrl || null,
        viber_image_url: viberImageUrl || null,
        viber_video_url: viberVideoUrl || null,
        target_type: targetType,
        target_group_id: targetType === 'grupa' ? targetGroupId || null : null,
        target_rucni_ids: targetRucniIds,
        target_filter: targetFilter,
        scheduled_at: sendMode === 'later' ? new Date(scheduledAt).toISOString() : null,
        status: 'draft',
        omni_transaction_id: transactionId,
      })
      .select('id')
      .single();

    if (error || !inserted) {
      setSubmitting(false);
      setSubmitResult({ success: false, error: error?.message || 'Greska' });
      return;
    }

    // Pokreni slanje
    const result = await sendCampaign(inserted.id);
    setSubmitResult(result);
    setSubmitting(false);

    if (result.success) {
      setTimeout(() => onDone(), 1500);
    }
  }

  async function handleEstimate() {
    if (!naziv) return void obavijesti('Unesi naziv prvo');
    setEstimating(true);
    setEstimate(null);

    // Kreiraj privremenu kampanju za estimate
    const transactionId = `est-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const { data: inserted } = await supabase
      .from('campaigns')
      .insert({
        naziv: `${naziv} (estimate)`,
        channel_mode: channelMode,
        sms_text: smsText || null,
        viber_text: viberText || null,
        target_type: targetType,
        target_group_id: targetType === 'grupa' ? targetGroupId || null : null,
        target_rucni_ids: targetType === 'rucni' ? { patient_ids: Array.from(selectedPatients), contact_ids: Array.from(selectedContacts) } : null,
        target_filter: targetType === 'filter' ? {
          grad: filterGrad || undefined,
          year_from: filterYearFrom ? parseInt(filterYearFrom) : undefined,
          year_to: filterYearTo ? parseInt(filterYearTo) : undefined,
          tagovi: filterTags ? filterTags.split(',').map((t) => t.trim()).filter(Boolean) : undefined,
        } : null,
        status: 'draft',
        omni_transaction_id: transactionId,
      })
      .select('id')
      .single();

    if (!inserted) { setEstimating(false); return; }

    const result = await estimateCampaignCost(inserted.id);
    await supabase.from('campaigns').delete().eq('id', inserted.id);

    if (result.success) {
      setEstimate({ total: result.total_recipients || 0, cost: result.cost_estimation || 0 });
    } else {
      void obavijesti('Greška pri procjeni: ' + result.error);
    }
    setEstimating(false);
  }

  return (
    <div className="w-full space-y-6">
      {/* 1. Naziv + kanal */}
      <Card>
        <h3 className="text-base font-semibold text-gray-900 mb-4">1. Osnovno</h3>
        <div className="space-y-4">
          <Input label="Naziv kampanje *" value={naziv} onChange={(e) => setNaziv(e.target.value)} placeholder="npr. Proljećna akcija" />
          <div>
            <p className="block text-sm font-medium text-gray-700 mb-1">Način slanja</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {([
                { v: 'sms' as const, t: 'Samo SMS', d: 'Stiže svima koji imaju broj telefona' },
                { v: 'viber' as const, t: 'Samo Viber', d: 'Može slika, dugme i link' },
                { v: 'viber_then_sms' as const, t: 'Viber, pa SMS', d: 'Preporučeno: SMS ide ako Viber ne prođe' },
              ]).map((opt) => (
                <button
                  key={opt.v}
                  type="button"
                  aria-pressed={channelMode === opt.v}
                  onClick={() => setChannelMode(opt.v)}
                  className={`${izbor(channelMode === opt.v)} text-left`}
                >
                  <span className="block font-medium">{opt.t}</span>
                  <span className="block text-[13px] font-normal text-gray-600">{opt.d}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      </Card>

      {/* 2. Poruka */}
      <Card>
        <h3 className="text-base font-semibold text-gray-900 mb-4">2. Poruka</h3>
        <p className="text-[13px] text-gray-600 mb-3">
          U tekstu možete pisati <code>{'{ime}'}</code>, <code>{'{prezime}'}</code> ili <code>{'{ime_prezime}'}</code>. Svaki primalac na tom mjestu vidi svoje ime.
        </p>

        {channelMode !== 'sms' && (
          <div className="space-y-4 mb-4">
            {/* Viber type selector — 5 kartica kao u Omni composer-u */}
            <div>
              <p className="block text-sm font-medium text-gray-700 mb-2">Vrsta Viber poruke</p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {VIBER_TYPES.map((t) => (
                  <button
                    key={t.value}
                    type="button"
                    aria-pressed={viberType === t.value}
                    onClick={() => setViberType(t.value)}
                    className={`px-2 py-3 rounded-xl text-center border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
                      viberType === t.value
                        ? 'bg-primary-50 border-primary-200'
                        : 'bg-white border-border hover:bg-background'
                    }`}
                  >
                    <t.icon size={22} strokeWidth={1.75} className={`mx-auto mb-1 ${viberType === t.value ? 'text-primary-700' : 'text-gray-600'}`} aria-hidden="true" />
                    <span className={`block text-[13px] ${viberType === t.value ? 'font-semibold text-primary-800' : 'text-gray-900'}`}>{t.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                {(() => {
                  const cfg = VIBER_TYPES.find((t) => t.value === viberType)!;
                  return (
                    <>
                      {cfg.needsText && (
                        <div>
                          <Textarea label="Viber tekst *"
                            value={viberText}
                            onChange={(e) => setViberText(e.target.value)}
                            rows={4}
                            maxLength={1000}
                            placeholder="Poštovani/a {ime}, pozivamo vas…"
                          />
                          <p className="text-[13px] text-gray-600 mt-1 tabular-nums">{viberText.length} / 1000 znakova</p>
                        </div>
                      )}
                      {cfg.needsButton && (
                        <>
                          <Input label="Tekst dugmeta *" value={viberCaption} onChange={(e) => setViberCaption(e.target.value)} placeholder="Rezerviši termin" />
                          <Input label="Link dugmeta *" value={viberActionUrl} onChange={(e) => setViberActionUrl(e.target.value)} placeholder="https://..." />
                        </>
                      )}
                      {cfg.needsImage && (
                        <Input label="Link slike *" value={viberImageUrl} onChange={(e) => setViberImageUrl(e.target.value)} placeholder="https://.../slika.jpg" />
                      )}
                      {cfg.needsVideo && (
                        <Input label="Link videa *" value={viberVideoUrl} onChange={(e) => setViberVideoUrl(e.target.value)} placeholder="https://.../video.mp4" />
                      )}
                      {viberType === 'media_only' && !cfg.needsImage && !cfg.needsVideo && (
                        <Input label="Link slike *" value={viberImageUrl} onChange={(e) => setViberImageUrl(e.target.value)} placeholder="https://.../slika.jpg" />
                      )}
                    </>
                  );
                })()}
              </div>

              {/* Viber preview */}
              <ViberPreview
                viberType={viberType}
                text={renderPersonalizedPreview(viberText)}
                caption={viberCaption}
                actionUrl={viberActionUrl}
                imageUrl={viberImageUrl}
                videoUrl={viberVideoUrl}
              />
            </div>
          </div>
        )}

        {channelMode !== 'viber' && (
          <div className="space-y-3">
            <Input label="Pošiljalac SMS-a (do 11 slova i cifara)" value={smsSender} onChange={(e) => setSmsSender(e.target.value)} placeholder="Ordinacija" maxLength={11} />
            <div>
              <Textarea
                label={channelMode === 'viber_then_sms' ? 'SMS tekst (šalje se ako Viber ne prođe)' : 'SMS tekst *'}
                value={smsText}
                onChange={(e) => setSmsText(e.target.value)}
                rows={3}
                placeholder="Poštovani/a {ime}, …"
              />
              <p className="text-[13px] text-gray-600 mt-1 tabular-nums">
                {smsInfo.chars} {oblik(smsInfo.chars, 'znak', 'znaka', 'znakova')} · naplaćuje se kao {smsInfo.parts} {oblik(smsInfo.parts, 'SMS', 'SMS-a', 'SMS-ova')} · {smsInfo.encoding.toUpperCase()}
              </p>
            </div>
            {smsText && (
              <div className="bg-background rounded-xl px-4 py-3">
                <p className={`${OZNAKA} mb-1`}>Kako će SMS izgledati</p>
                <p className="text-sm text-gray-900 whitespace-pre-wrap">{renderPersonalizedPreview(smsText)}</p>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* 3. Target */}
      <Card>
        <h3 className="text-base font-semibold text-gray-900 mb-4">3. Kome šaljemo</h3>
        <div className="space-y-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {([
              { v: 'svi_pacijenti' as const, t: 'Svi pacijenti' },
              { v: 'grupa' as const, t: 'Grupa' },
              { v: 'rucni' as const, t: 'Ručni izbor' },
              { v: 'filter' as const, t: 'Filter' },
            ]).map((opt) => (
              <button
                key={opt.v}
                type="button"
                aria-pressed={targetType === opt.v}
                onClick={() => setTargetType(opt.v)}
                className={izbor(targetType === opt.v)}
              >
                {opt.t}
              </button>
            ))}
          </div>

          {targetType === 'grupa' && (
            <select
              value={targetGroupId}
              onChange={(e) => setTargetGroupId(e.target.value)}
              aria-label="Grupa primalaca"
              className={`w-full ${POLJE}`}
            >
              <option value="">Izaberite grupu</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>{g.naziv} ({g.tip === 'staticka' ? 'statička' : 'dinamička'})</option>
              ))}
            </select>
          )}

          {targetType === 'rucni' && (
            <div className="space-y-2">
              <Pretraga value={memberSearch} onChange={setMemberSearch} placeholder="Pretražite po imenu" oznaka="Pretraga pacijenata i kontakata" />
              <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] text-gray-600">
                <span className="tabular-nums" aria-live="polite">Izabrano: {selectedPatients.size} {oblik(selectedPatients.size, 'pacijent', 'pacijenta', 'pacijenata')} i {selectedContacts.size} {oblik(selectedContacts.size, 'kontakt', 'kontakta', 'kontakata')}</span>
                <span>Kanal „Auto” prati kampanju: {NACIN_SLANJA[channelMode]}</span>
              </div>
              <div className="border border-border rounded-xl max-h-72 overflow-y-auto overscroll-contain">
                {/* Header */}
                <div className={`px-3 py-2 bg-surface border-b border-border flex items-center gap-2 sticky top-0 z-10 ${OZNAKA}`}>
                  <span className="w-5" />
                  <span className="flex-1">Ime</span>
                  <span className="hidden sm:block w-28 text-center">Telefon</span>
                  <span className="w-20 text-center">Kanal</span>
                </div>

                {/* Pacijenti */}
                <div className={`px-3 py-1.5 bg-background ${OZNAKA}`}>Pacijenti</div>
                {patients
                  .filter((p) => !memberSearch || `${p.ime} ${p.prezime}`.toLowerCase().includes(memberSearch.toLowerCase()))
                  .slice(0, 50)
                  .map((p) => {
                    const checked = selectedPatients.has(p.id);
                    const ch = recipientChannels.get(p.id);
                    return (
                      <div key={p.id} className={`flex items-center gap-2 min-h-10 px-3 text-sm hover:bg-background ${checked ? 'bg-primary-50/50' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const s = new Set(selectedPatients);
                            if (e.target.checked) s.add(p.id); else { s.delete(p.id); recipientChannels.delete(p.id); setRecipientChannels(new Map(recipientChannels)); }
                            setSelectedPatients(s);
                          }}
                          aria-label={`${p.ime} ${p.prezime}`}
                          className="size-4 accent-primary-700"
                        />
                        <span className="flex-1 min-w-0 py-1.5">
                          <span className="block truncate text-gray-900">{p.ime} {p.prezime}</span>
                          <span className="block sm:hidden text-[13px] text-gray-600 tabular-nums truncate">{p.telefon}</span>
                        </span>
                        <span className="hidden sm:block w-28 text-center text-[13px] text-gray-600 tabular-nums truncate">{p.telefon}</span>
                        <div className="w-20 flex justify-center">
                          {checked && (
                            <select
                              value={ch || ''}
                              onChange={(e) => {
                                const m = new Map(recipientChannels);
                                if (e.target.value) m.set(p.id, e.target.value as 'sms' | 'viber');
                                else m.delete(p.id);
                                setRecipientChannels(m);
                              }}
                              aria-label="Kanal za ovog primaoca"
                              className={MALI_IZBOR}
                            >
                              <option value="">Auto</option>
                              <option value="sms">SMS</option>
                              <option value="viber">Viber</option>
                            </select>
                          )}
                        </div>
                      </div>
                    );
                  })}

                {/* Kontakti */}
                <div className={`px-3 py-1.5 bg-background ${OZNAKA}`}>Kontakti</div>
                {contacts
                  .filter((c) => !memberSearch || `${c.ime} ${c.prezime || ''}`.toLowerCase().includes(memberSearch.toLowerCase()))
                  .slice(0, 50)
                  .map((c) => {
                    const checked = selectedContacts.has(c.id);
                    const ch = recipientChannels.get(c.id);
                    return (
                      <div key={c.id} className={`flex items-center gap-2 min-h-10 px-3 text-sm hover:bg-background ${checked ? 'bg-primary-50/50' : ''}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            const s = new Set(selectedContacts);
                            if (e.target.checked) s.add(c.id); else { s.delete(c.id); recipientChannels.delete(c.id); setRecipientChannels(new Map(recipientChannels)); }
                            setSelectedContacts(s);
                          }}
                          aria-label={`${c.ime} ${c.prezime || ''}`}
                          className="size-4 accent-primary-700"
                        />
                        <span className="flex-1 min-w-0 py-1.5">
                          <span className="block truncate text-gray-900">{c.ime} {c.prezime || ''}</span>
                          <span className="block sm:hidden text-[13px] text-gray-600 tabular-nums truncate">{c.telefon}</span>
                        </span>
                        <span className="hidden sm:block w-28 text-center text-[13px] text-gray-600 tabular-nums truncate">{c.telefon}</span>
                        <div className="w-20 flex justify-center">
                          {checked && (
                            <select
                              value={ch || ''}
                              onChange={(e) => {
                                const m = new Map(recipientChannels);
                                if (e.target.value) m.set(c.id, e.target.value as 'sms' | 'viber');
                                else m.delete(c.id);
                                setRecipientChannels(m);
                              }}
                              aria-label="Kanal za ovog primaoca"
                              className={MALI_IZBOR}
                            >
                              <option value="">Auto</option>
                              <option value="sms">SMS</option>
                              <option value="viber">Viber</option>
                            </select>
                          )}
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {targetType === 'filter' && (
            <div className="space-y-3 bg-background p-4 rounded-xl">
              <Input label="Grad" value={filterGrad} onChange={(e) => setFilterGrad(e.target.value)} />
              <div className="grid grid-cols-2 gap-3">
                <Input label="Godište od" type="number" value={filterYearFrom} onChange={(e) => setFilterYearFrom(e.target.value)} />
                <Input label="Godište do" type="number" value={filterYearTo} onChange={(e) => setFilterYearTo(e.target.value)} />
              </div>
              <Input label="Oznake (odvojene zarezima)" value={filterTags} onChange={(e) => setFilterTags(e.target.value)} />
            </div>
          )}

          <div className="flex flex-wrap gap-x-3 gap-y-2 items-center">
            <Button variant="secondary" onClick={handleEstimate} disabled={estimating || !naziv}>
              {estimating ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : 'Izračunaj broj primalaca'}
            </Button>
            {estimate && (
              <span className="text-sm text-gray-900 tabular-nums" role="status">
                <strong>{estimate.total}</strong> {oblik(estimate.total, 'primalac', 'primaoca', 'primalaca')} · trošak oko {estimate.cost.toFixed(2)} €
              </span>
            )}
          </div>
        </div>
      </Card>

      {/* 4. Scheduling */}
      <Card>
        <h3 className="text-base font-semibold text-gray-900 mb-4">4. Vrijeme slanja</h3>
        <div className="flex flex-wrap gap-2 mb-3">
          <button type="button" aria-pressed={sendMode === 'now'} onClick={() => setSendMode('now')} className={izbor(sendMode === 'now')}>
            Pošalji odmah
          </button>
          <button type="button" aria-pressed={sendMode === 'later'} onClick={() => setSendMode('later')} className={izbor(sendMode === 'later')}>
            Zakaži za kasnije
          </button>
        </div>
        {sendMode === 'later' && (
          <input
            type="datetime-local"
            aria-label="Datum i vrijeme slanja"
            value={scheduledAt}
            onChange={(e) => setScheduledAt(e.target.value)}
            className={POLJE}
          />
        )}
      </Card>

      {/* Submit */}
      <div className="flex flex-wrap gap-x-3 gap-y-2 items-center">
        <Button onClick={handleSubmit} disabled={submitting}>
          {submitting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
          {sendMode === 'now' ? 'Pošalji kampanju' : 'Zakaži kampanju'}
        </Button>
        {submitResult && (
          <p role={submitResult.success ? 'status' : 'alert'} className={`flex items-center gap-2 text-sm font-medium ${submitResult.success ? 'text-success-ink' : 'text-danger-ink'}`}>
            {submitResult.success ? <CheckCircle size={16} aria-hidden="true" /> : <XCircle size={16} aria-hidden="true" />}
            {submitResult.success
              ? `Kampanja je pokrenuta.${submitResult.sending_id ? ` Oznaka slanja: ${submitResult.sending_id}` : ''}`
              : `Kampanja nije poslata: ${submitResult.error}`}
          </p>
        )}
      </div>
    </div>
  );
}

// ============================================================
// TAB: KAMPANJE (lista + detalji)
// ============================================================
function KampanjeTab({ onNova }: { onNova: () => void }) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    const { data } = await supabase.from('campaigns').select('*').order('created_at', { ascending: false });
    setCampaigns((data || []) as Campaign[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  async function handleCancel(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!(await potvrdi('Otkazati ovu kampanju?', { opis: 'Ako je već zakazana kod Omni-ja, možda je već obrađena.', potvrdi: 'Otkaži kampanju', odustani: 'Ne otkazuj', opasno: true }))) return;
    await supabase.from('campaigns').update({ status: 'cancelled' }).eq('id', id);
    load();
  }

  async function handleDelete(id: string, e: React.MouseEvent) {
    e.stopPropagation();
    if (!(await potvrdi('Obrisati kampanju?', { opis: 'Brišu se i svi njeni primaoci. Ovo se ne može poništiti.', potvrdi: 'Obriši kampanju', opasno: true }))) return;
    await supabase.from('campaigns').delete().eq('id', id);
    load();
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3">
        <p className="text-sm text-gray-600 me-auto tabular-nums">{campaigns.length} {oblik(campaigns.length, 'kampanja', 'kampanje', 'kampanja')}</p>
        <Button variant="secondary" size="sm" onClick={load}>Osvježi</Button>
      </div>

      <Card padding={false} className="overflow-hidden">
        {loading ? (
          <p role="status" className="py-10 text-center text-sm text-gray-600">Učitavam kampanje…</p>
        ) : campaigns.length === 0 ? (
          <div className={PRAZNO}>
            <Megaphone size={28} strokeWidth={1.5} className="mx-auto mb-3 text-gray-600" aria-hidden="true" />
            <p className="text-sm font-semibold text-gray-900">Još nema kampanja</p>
            <p className="text-[13px] text-gray-600 mt-1">Kampanja šalje istu poruku grupi primalaca preko Vibera ili SMS-a.</p>
            <Button className="mt-4" onClick={onNova}>
              <Plus size={16} aria-hidden="true" /> Nova kampanja
            </Button>
          </div>
        ) : (
          <TabelaKampanja campaigns={campaigns} onOpen={setSelectedId} onCancel={handleCancel} onDelete={handleDelete} />
        )}
      </Card>

      {selectedId && <CampaignDetails campaignId={selectedId} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

function CampaignDetails({ campaignId, onClose }: { campaignId: string; onClose: () => void }) {
  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [recipients, setRecipients] = useState<any[]>([]);

  useEffect(() => {
    (async () => {
      const { data: c } = await supabase.from('campaigns').select('*').eq('id', campaignId).maybeSingle();
      setCampaign(c as Campaign);
      const { data: r } = await supabase.from('campaign_recipients').select('*').eq('campaign_id', campaignId).order('created_at');
      setRecipients(r || []);
    })();
  }, [campaignId]);

  const panel = useDialog<HTMLDivElement>(!!campaign, onClose);

  if (!campaign) return null;

  const ukupnoPrimalaca = recipients.length;
  const poStatusu = Object.entries(recipients.reduce((acc: Record<string, number>, r: any) => {
    const k = r.viber_dlr || 'nema_dlr';
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {})) as [string, number][];
  const bojaStatusa = (k: string) =>
    k === 'delivered' ? 'bg-success-ink'
    : k === 'pending' ? 'bg-warning-ink'
    : k === 'nema_dlr' ? 'bg-gray-300'
    : k === 'not_viber_user' || k === 'no_suitable_device' ? 'bg-gray-500'
    : 'bg-danger-ink';
  const nazivStatusa = (k: string) => (k === 'nema_dlr' ? 'Bez Viber statusa' : ISPORUKA_NAZIV[k] ?? k);

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4">
      <div ref={panel} role="dialog" aria-modal="true" tabIndex={-1} aria-label={campaign.naziv} className="bg-white rounded-2xl shadow-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto overscroll-contain p-5 md:p-6 space-y-4 focus:outline-none">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-lg font-semibold text-gray-900">{campaign.naziv}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-gray-600">
              <Badge ton={TON_KAMPANJE[campaign.status] ?? 'neutral'}>{statusLabels[campaign.status] || campaign.status}</Badge>
              {NACIN_SLANJA[campaign.channel_mode] ?? campaign.channel_mode}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{datumVrijeme(campaign.created_at)}</span>
            </p>
            {campaign.error && <p className="mt-1 text-[13px] text-danger-ink">{campaign.error}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Zatvori" className={`${IKONA_DUGME} -mr-1.5 shrink-0`}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {BROJEVI_KAMPANJE.map((b) => {
            const v = b.vrijednost(campaign);
            return (
              <div key={b.naziv} className="rounded-xl bg-background px-3 py-2.5" title={b.opis}>
                <dt className="text-[13px] text-gray-600">{b.naziv === 'Poslato' ? 'Primalaca' : b.naziv === 'Viber' ? 'Viber isporučeno' : b.naziv === 'SMS' ? 'SMS isporučeno' : b.naziv === 'Na SMS' ? 'Prešlo na SMS' : b.naziv}</dt>
                <dd className={`text-xl font-semibold tabular-nums ${b.lose && v > 0 ? 'text-danger-ink' : 'text-gray-900'}`}>{v}</dd>
              </div>
            );
          })}
          <div className="rounded-xl bg-background px-3 py-2.5">
            <dt className="text-[13px] text-gray-600">Procijenjen trošak</dt>
            <dd className="text-xl font-semibold tabular-nums text-gray-900">{campaign.cost_estimation ? `${Number(campaign.cost_estimation).toFixed(2)} €` : '—'}</dd>
          </div>
        </dl>

        {/* Viber isporuka po statusu */}
        {ukupnoPrimalaca > 0 && (
          <div>
            <p className={`${OZNAKA} mb-2`}>Viber isporuka po statusu</p>
            <div className="flex h-3 gap-0.5 rounded-full overflow-hidden" aria-hidden="true">
              {poStatusu.map(([k, v]) => (
                <div key={k} className={bojaStatusa(k)} style={{ width: `${(v / ukupnoPrimalaca) * 100}%` }} />
              ))}
            </div>
            <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-[13px] text-gray-600">
              {poStatusu.map(([k, v]) => (
                <li key={k} className="flex items-center gap-1.5 tabular-nums">
                  <span className={`size-2.5 rounded-full ${bojaStatusa(k)}`} aria-hidden="true" />
                  {nazivStatusa(k)}: <span className="font-medium text-gray-900">{v}</span> ({Math.round((v / ukupnoPrimalaca) * 100)}%)
                </li>
              ))}
            </ul>
          </div>
        )}

        {campaign.viber_text && (
          <div className="bg-background rounded-xl px-4 py-3">
            <p className={`${OZNAKA} mb-1`}>Viber poruka</p>
            <p className="text-sm text-gray-900 whitespace-pre-wrap">{campaign.viber_text}</p>
          </div>
        )}
        {campaign.sms_text && (
          <div className="bg-background rounded-xl px-4 py-3">
            <p className={`${OZNAKA} mb-1`}>SMS poruka</p>
            <p className="text-sm text-gray-900 whitespace-pre-wrap">{campaign.sms_text}</p>
          </div>
        )}

        <div className="border border-border rounded-xl overflow-hidden">
          {recipients.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-gray-600">Ova kampanja još nema primalaca.</p>
          ) : (
            <div className="max-h-96 overflow-auto overscroll-contain">
              <table className="w-full min-w-[520px] text-sm">
                <thead>
                  <tr>
                    {['Primalac', 'Telefon', 'Kanal', 'Isporuka'].map((h) => (
                      <th key={h} scope="col" className="sticky top-0 bg-surface px-4 py-2.5 text-left shadow-[inset_0_-1px_0_var(--color-border)]">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {recipients.map((r) => {
                    const dlr = r.viber_dlr === 'delivered' ? 'delivered' : (r.sms_dlr || r.viber_dlr);
                    return (
                      <tr key={r.id}>
                        <td className="px-4 py-2 font-medium text-gray-900 max-w-[14rem] truncate">{r.ime}</td>
                        <td className="px-4 py-2 text-gray-600 whitespace-nowrap tabular-nums">{r.telefon}</td>
                        <td className="px-4 py-2 text-gray-900 whitespace-nowrap">
                          {r.channel_used ? nazivKanala(r.channel_used) : '—'}
                          {r.fallbacked && <span className="text-[13px] text-gray-600"> umjesto Vibera</span>}
                        </td>
                        <td className="px-4 py-2">
                          {dlr ? <Badge ton={tonIsporuke(dlr)}>{ISPORUKA_NAZIV[dlr] ?? dlr}</Badge> : <span className="text-gray-600">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
