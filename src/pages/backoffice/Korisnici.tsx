import { useCallback, useEffect, useMemo, useState } from 'react';
import { CreditCard, KeyRound, Plus, Search, Users } from 'lucide-react';
import Card from '../../components/ui/Card';
import Button from '../../components/ui/Button';
import Badge from '../../components/ui/Badge';
import Modal from '../../components/ui/Modal';
import Poruka from '../../components/backoffice/Poruka';
import { supabase } from '../../lib/supabase';
import { KLINIKA } from '../../lib/brend';
import { normalizujKarticu, postaviPristup, pregledPristupa, type Pristup } from '../../lib/pristup';
import { useAuth } from '../../contexts/AuthContext';
import type { User, UserRole } from '../../types';

// Backoffice → Korisnici: admin dodaje radnike, dodjeljuje im ličnu šifru i karticu za prijavu.

const ULOGE: { v: UserRole; naziv: string }[] = [
  { v: 'recepcija', naziv: 'Recepcija' },
  { v: 'ljekar', naziv: 'Ljekar' },
  { v: 'menadzer', naziv: 'Menadžer' },
  { v: 'marketing', naziv: 'Marketing' },
  { v: 'admin', naziv: 'Administrator' },
];
const nazivUloge = (u: string) => ULOGE.find((x) => x.v === u)?.naziv || u;
const POLJE = 'w-full min-h-10 px-3 py-2 border border-control rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-focus disabled:bg-gray-50 disabled:text-gray-500';

export default function Korisnici() {
  const { user: ja } = useAuth();
  const [korisnici, setKorisnici] = useState<User[]>([]);
  // null = funkcije za lične šifre još ne postoje u bazi (migracija nije pokrenuta)
  const [pristup, setPristup] = useState<Map<string, Pristup> | null>(new Map());
  const [pretraga, setPretraga] = useState('');
  const [uredjuje, setUredjuje] = useState<User | 'novi' | null>(null);
  const [poruka, setPoruka] = useState('');
  const [greska, setGreska] = useState('');
  const [ucitava, setUcitava] = useState(true);

  const ucitaj = useCallback(async () => {
    setUcitava(true);
    try {
      const [{ data, error }, p] = await Promise.all([
        supabase.from('users').select('*').order('ime'),
        pregledPristupa(),
      ]);
      if (error) throw new Error(error.message);
      setKorisnici((data || []) as User[]);
      setPristup(p);
    } catch (e) {
      setGreska(e instanceof Error ? e.message : 'Učitavanje nije uspjelo.');
    } finally {
      setUcitava(false);
    }
  }, []);
  useEffect(() => { void ucitaj(); }, [ucitaj]);

  const prikaz = useMemo(() => {
    const q = pretraga.trim().toLowerCase();
    return korisnici.filter((k) => !q || `${k.ime} ${k.prezime} ${k.email}`.toLowerCase().includes(q));
  }, [korisnici, pretraga]);

  return (
    <div className="max-w-7xl space-y-4">
      <Poruka tekst={poruka} onZatvori={() => setPoruka('')} />
      {greska && <Card className="border-red-200 bg-red-50 text-red-700 text-sm">{greska}</Card>}
      {pristup === null && (
        <Card className="border-amber-200 bg-amber-50 text-amber-800 text-sm">
          Lične šifre i kartice još nisu uključene u bazi. Radnike možete dodavati, a svi ulaze zajedničkom šifrom dok se ne pokrene migracija <code>korisnik_pristup</code>.
        </Card>
      )}

      <Card padding={false} className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative flex-1 min-w-[12rem]">
            <span className="sr-only">Pretraga</span>
            <Search size={16} className="absolute start-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true" />
            <input value={pretraga} onChange={(e) => setPretraga(e.target.value)} placeholder="Ime ili email"
              className="w-full ps-9 pe-3 py-1.5 border border-control rounded-lg text-sm" />
          </label>
          <Button size="sm" onClick={() => setUredjuje('novi')}><Plus size={15} /> Novi radnik</Button>
        </div>
      </Card>

      <Card padding={false} className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr>
                <th className="text-start font-medium px-3 py-2.5">Radnik</th>
                <th className="text-start font-medium px-3 py-2.5">Uloga</th>
                <th className="text-start font-medium px-3 py-2.5">Šifra</th>
                <th className="text-start font-medium px-3 py-2.5">Kartica</th>
                <th className="text-start font-medium px-3 py-2.5">Status</th>
              </tr>
            </thead>
            <tbody>
              {prikaz.map((k) => {
                const p = pristup?.get(k.id);
                return (
                  <tr key={k.id} onClick={() => setUredjuje(k)} className="border-t border-border cursor-pointer hover:bg-gray-50">
                    <td className="px-3 py-2.5 min-w-[14rem]">
                      <button type="button" onClick={(e) => { e.stopPropagation(); setUredjuje(k); }} className="block text-start text-gray-900 hover:underline">
                        {k.ime} {k.prezime}{ja?.id === k.id ? ' (vi)' : ''}
                      </button>
                      <span className="block text-xs text-gray-500">{k.email}</span>
                    </td>
                    <td className="px-3 py-2.5 text-gray-700">{nazivUloge(k.uloga)}</td>
                    <td className="px-3 py-2.5">{p?.ima_sifru ? <Badge ton="success">Lična</Badge> : <Badge ton="warning">Zajednička</Badge>}</td>
                    <td className="px-3 py-2.5 text-gray-700 tabular-nums whitespace-nowrap">{p?.kartica_kraj ? `•••• ${p.kartica_kraj}` : '—'}</td>
                    <td className="px-3 py-2.5">{k.aktivan ? <Badge ton="success">Aktivan</Badge> : <Badge>Neaktivan</Badge>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {!ucitava && !prikaz.length && (
          <div className="py-14 text-center text-gray-500">
            <Users className="mx-auto mb-2 text-gray-300" size={32} aria-hidden="true" />
            <p>{korisnici.length ? 'Nijedan radnik ne odgovara pretrazi.' : 'Još nema radnika.'}</p>
          </div>
        )}
        {ucitava && <div className="py-6 text-center text-gray-500">Učitavanje…</div>}
      </Card>

      {uredjuje && (
        <KorisnikForma
          korisnik={uredjuje === 'novi' ? null : uredjuje}
          pristup={uredjuje === 'novi' ? undefined : pristup?.get(uredjuje.id)}
          pristupUkljucen={pristup !== null}
          jaId={ja?.id}
          onClose={() => setUredjuje(null)}
          onSacuvano={(tekst) => { setUredjuje(null); setPoruka(tekst); void ucitaj(); }}
        />
      )}
    </div>
  );
}

function KorisnikForma({ korisnik, pristup, pristupUkljucen, jaId, onClose, onSacuvano }: {
  korisnik: User | null;
  pristup?: Pristup;
  pristupUkljucen: boolean;
  jaId?: string;
  onClose: () => void;
  onSacuvano: (tekst: string) => void;
}) {
  const [ime, setIme] = useState(korisnik?.ime || '');
  const [prezime, setPrezime] = useState(korisnik?.prezime || '');
  const [email, setEmail] = useState(korisnik?.email || '');
  const [uloga, setUloga] = useState<UserRole>(korisnik?.uloga || 'recepcija');
  const [aktivan, setAktivan] = useState(korisnik?.aktivan ?? true);
  const [sifra, setSifra] = useState('');
  const [ukloniSifru, setUkloniSifru] = useState(false);
  const [kartica, setKartica] = useState('');
  const [ukloniKarticu, setUkloniKarticu] = useState(false);
  const [greska, setGreska] = useState('');
  const [cuva, setCuva] = useState(false);
  const jaSam = !!korisnik && korisnik.id === jaId;

  async function sacuvaj(e: React.FormEvent) {
    e.preventDefault();
    setGreska('');
    const em = email.trim().toLowerCase();
    if (!ime.trim() || !prezime.trim()) { setGreska('Upišite ime i prezime.'); return; }
    if (!/^\S+@\S+\.\S+$/.test(em)) { setGreska('Upišite ispravan email. Radnik se njime prijavljuje.'); return; }
    if (sifra && sifra.length < 4) { setGreska('Šifra mora imati najmanje 4 znaka.'); return; }
    const uid = normalizujKarticu(kartica);
    if (kartica && uid.length < 4) { setGreska('Kartica nije pročitana. Kliknite u polje i prislonite je ponovo.'); return; }

    setCuva(true);
    try {
      const polja = { ime: ime.trim(), prezime: prezime.trim(), email: em, uloga, aktivan };
      let id = korisnik?.id;
      if (id) {
        const { error } = await supabase.from('users').update(polja).eq('id', id);
        if (error) throw new Error(error.code === '23505' ? 'Taj email već koristi drugi radnik.' : error.message);
      } else {
        const { data, error } = await supabase.from('users').insert({ ...polja, klinika_id: KLINIKA }).select('id').single();
        if (error) throw new Error(error.code === '23505' ? 'Taj email već koristi drugi radnik.' : error.message);
        id = (data as { id: string }).id;
      }
      if (pristupUkljucen && (sifra || uid || ukloniSifru || ukloniKarticu)) {
        await postaviPristup(id!, {
          sifra: sifra || undefined,
          kartica: uid || undefined,
          ukloniSifru: ukloniSifru && !sifra,
          ukloniKarticu: ukloniKarticu && !uid,
        });
      }
      onSacuvano(korisnik ? `Radnik ${polja.ime} ${polja.prezime} je sačuvan.` : `Radnik ${polja.ime} ${polja.prezime} je dodat.`);
    } catch (err) {
      setGreska(err instanceof Error ? err.message : 'Čuvanje nije uspjelo.');
    } finally {
      setCuva(false);
    }
  }

  return (
    <Modal isOpen onClose={onClose} title={korisnik ? `${korisnik.ime} ${korisnik.prezime}` : 'Novi radnik'} size="md">
      <form onSubmit={sacuvaj} className="space-y-5">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Ime</span>
            <input value={ime} onChange={(e) => setIme(e.target.value)} className={POLJE} autoComplete="off" /></label>
          <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Prezime</span>
            <input value={prezime} onChange={(e) => setPrezime(e.target.value)} className={POLJE} autoComplete="off" /></label>
          <label className="block text-sm sm:col-span-2"><span className="block text-gray-700 font-medium mb-1">Email za prijavu</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className={POLJE} autoComplete="off" /></label>
          <label className="block text-sm"><span className="block text-gray-700 font-medium mb-1">Uloga</span>
            <select value={uloga} onChange={(e) => setUloga(e.target.value as UserRole)} disabled={jaSam} className={POLJE}>
              {ULOGE.map((u) => <option key={u.v} value={u.v}>{u.naziv}</option>)}
            </select></label>
          <label className="flex items-center gap-2 text-sm text-gray-700 sm:pt-6">
            <input type="checkbox" checked={aktivan} onChange={(e) => setAktivan(e.target.checked)} disabled={jaSam} className="h-4 w-4 accent-primary-700" />
            Aktivan (može se prijaviti)
          </label>
        </div>
        {jaSam && <p className="text-xs text-gray-500 -mt-3">Svoju ulogu i status ne možete mijenjati, da ne izgubite pristup.</p>}

        <fieldset className="space-y-4 border-t border-border pt-4" disabled={!pristupUkljucen}>
          <legend className="sr-only">Prijava</legend>
          <div>
            <label className="block text-sm"><span className="flex items-center gap-1.5 text-gray-700 font-medium mb-1"><KeyRound size={15} aria-hidden="true" /> {pristup?.ima_sifru ? 'Nova šifra' : 'Lična šifra'}</span>
              <input type="text" value={sifra} onChange={(e) => setSifra(e.target.value)} className={POLJE} autoComplete="new-password"
                placeholder={pristup?.ima_sifru ? 'Ostavite prazno da ostane ista' : 'Najmanje 4 znaka'} /></label>
            <p className="text-xs text-gray-500 mt-1">
              {pristup?.ima_sifru
                ? 'Radnik ima ličnu šifru i zajednička mu više ne važi.'
                : 'Dok radnik nema ličnu šifru, ulazi zajedničkom. Čim je dobije, zajednička mu prestaje da važi.'}
            </p>
            {pristup?.ima_sifru && !sifra && (
              <label className="flex items-center gap-2 text-sm text-gray-700 mt-2">
                <input type="checkbox" checked={ukloniSifru} onChange={(e) => setUkloniSifru(e.target.checked)} className="h-4 w-4 accent-primary-700" />
                Ukloni ličnu šifru (vraća se zajednička)
              </label>
            )}
          </div>

          <div>
            <label className="block text-sm"><span className="flex items-center gap-1.5 text-gray-700 font-medium mb-1"><CreditCard size={15} aria-hidden="true" /> {pristup?.kartica_kraj ? `Kartica •••• ${pristup.kartica_kraj}` : 'Kartica za prijavu'}</span>
              <input value={kartica} onChange={(e) => setKartica(e.target.value)} className={POLJE} autoComplete="off"
                onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
                placeholder={pristup?.kartica_kraj ? 'Prislonite novu karticu da zamijenite staru' : 'Kliknite ovdje i prislonite karticu na čitač'} /></label>
            {kartica && <p className="text-xs text-gray-500 mt-1">Pročitano: {normalizujKarticu(kartica)}</p>}
            {pristup?.kartica_kraj && !kartica && (
              <label className="flex items-center gap-2 text-sm text-gray-700 mt-2">
                <input type="checkbox" checked={ukloniKarticu} onChange={(e) => setUkloniKarticu(e.target.checked)} className="h-4 w-4 accent-primary-700" />
                Ukloni karticu (izgubljena ili vraćena)
              </label>
            )}
          </div>
        </fieldset>

        {greska && <p role="alert" className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{greska}</p>}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>Odustani</Button>
          <Button type="submit" loading={cuva}>{korisnik ? 'Sačuvaj' : 'Dodaj radnika'}</Button>
        </div>
      </form>
    </Modal>
  );
}
