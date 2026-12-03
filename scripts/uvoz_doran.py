"""Uvoz Doran Clinic (stari softver alpinmd) u bazu Ordinacija, klinika 'doran'.

Pokretanje:  python3 -I uvoz_doran.py <folder Doran Clinic> <repo Ordinacija>            (probni prolaz)
             python3 -I uvoz_doran.py <folder Doran Clinic> <repo Ordinacija> --upisi    (upis u bazu)

ID-jevi su deterministički (uuid5 od starog ID-ja), pa ponovni uvoz ažurira iste redove (upsert po id).
"""
import csv, json, re, sys, uuid, datetime as dt, urllib.request, urllib.error
from collections import Counter, defaultdict

IZVOR, REPO = sys.argv[1], sys.argv[2]
UPISI = '--upisi' in sys.argv
KLINIKA = 'doran'
NS = uuid.uuid5(uuid.NAMESPACE_URL, 'ordinacija/doran-clinic/uvoz')
# Granica prošlo/buduće = dan izvoza iz starog softvera (poslije njega tretmani nisu u izvozu).
# Pri ponovnom izvozu na dan prelaska postaviti na datum tog izvoza.
DATUM_IZVOZA = dt.datetime(2026, 11, 30)


def U(*dijelovi):
    return str(uuid.uuid5(NS, ':'.join(str(d) for d in dijelovi)))


def citaj(p):
    with open(f'{IZVOR}/{p}', encoding='utf-8-sig', newline='') as f:
        return list(csv.DictReader(f))


def cist(s):
    return re.sub(r'\s+', ' ', (s or '').strip())


def datum(s):
    s = cist(s)
    for f in ('%d.%m.%Y %H:%M', '%d.%m.%Y'):
        try:
            return dt.datetime.strptime(s, f)
        except ValueError:
            pass
    return None


def zid(d):  # zidni sat zapisan kao UTC — isto kao termini u aplikaciji
    return d.strftime('%Y-%m-%dT%H:%M:00+00:00')


def iznos(s):
    s = cist(s)
    if not s:
        return 0.0
    if ',' in s:
        s = s.replace('.', '').replace(',', '.')
    return float(s)


# ---------------- ulaz ----------------
B = '01_izvoz_stari_softver/'
pacijenti = {r['id']: r for r in citaj(B + 'doran_pacijenti.csv')}
spajanje = {r['stari_id']: r for r in citaj('03_priprema_za_uvoz/pacijenti_spajanje_duplikata.csv')}
anamneza = {r['patientId']: r for r in citaj(B + 'doran_anamneza.csv')}
termini = citaj(B + 'doran_termini_istorija.csv')
intervencije = citaj(B + 'doran_intervencije.csv')
# Stari izvoz nalaza ima kolonu viška i pomjerena zaglavlja (provjereno 3.12.2026):
# 'laboratoryResults' je zapravo anamneza (žalbe pacijenta), 'employee' je status/napomena,
# a ljekar je u posljednjoj koloni bez zaglavlja (popunjena u svim redovima).
with open(f'{IZVOR}/' + B + 'doran_nalazi_i_misljenja.csv', encoding='utf-8-sig', newline='') as _f:
    _r = list(csv.reader(_f))
nalazi = [{'id': x[0], 'patientId': x[1], 'number': x[3], 'date': x[4], 'finding': x[5], 'therapy': x[6],
           'anamneza': x[8], 'status': x[9], 'employee': x[10]} for x in _r[1:]]
uplate = citaj(B + 'doran_uplate.csv')
cjenovnik = citaj('02_sifarnici/doran_cjenovnik_usluga.csv')
kategorije = citaj('02_sifarnici/doran_kategorije_usluga.csv')
kor_akt = citaj('02_sifarnici/doran_korisnici_aktivni.csv')
kor_deakt = citaj('02_sifarnici/doran_korisnici_deaktivirani.csv')
paketi = citaj('02_sifarnici/doran_prodati_paketi.csv')

osoba_od = {sid: r['osoba_id'] for sid, r in spajanje.items()}
pid = lambda stari: U('pacijent', osoba_od[stari]) if stari in osoba_od else None

# ---------------- ustanova, sobe ----------------
EST = U('ustanova')
ustanova = [{'id': EST, 'naziv': 'Doran Clinic', 'kratki_naziv': 'Doran', 'klinika_id': KLINIKA, 'uvoz_id': 'doran'}]
sobe = [{'id': U('soba', n), 'naziv': n, 'tip': 'ordinacija', 'aktivan': True, 'establishment_id': EST,
         'klinika_id': KLINIKA, 'uvoz_id': f'resurs:{n}'} for n in ('Laseri', 'Kozmetologija', 'Telo')]
soba_id = {s['naziv']: s['id'] for s in sobe}

# ---------------- osoblje ----------------
korisnici = {}
for r in kor_akt:
    korisnici[cist(f"{r['Ime']} {r['Prezime']}")] = (r, True)
for r in kor_deakt:
    korisnici.setdefault(cist(f"{r['Ime']} {r['Prezime']}"), (r, False))
imena = Counter()
for r in termini:
    imena[cist(r['employee'])] += 1
for r in intervencije:
    imena[cist(r['employee'])] += 1
for r in nalazi:
    imena[cist(r['employee'])] += 1
imena.pop('', None)
ljekari, ljekar_id = [], {}
for ime in sorted(imena):
    k, aktivan = korisnici.get(ime, (None, False))
    dio = ime.split(' ', 1)
    tit = cist(k['Titula / zvanje']) if k else ''
    d = {'id': U('ljekar', ime), 'ime': dio[0], 'prezime': dio[1] if len(dio) > 1 else '-',
         'titula': ('Dr' if tit.lower() in ('dr', 'dr.') else tit) or None, 'aktivan': aktivan,
         'establishment_id': EST, 'klinika_id': KLINIKA, 'uvoz_id': f'radnik:{ime}'}
    ljekari.append(d)
    ljekar_id[ime] = d['id']
NEPOZNAT = U('ljekar', '__nepoznat__')
ljekari.append({'id': NEPOZNAT, 'ime': 'Nepoznat', 'prezime': 'ljekar (stari softver)', 'aktivan': False,
                'establishment_id': EST, 'klinika_id': KLINIKA, 'uvoz_id': 'radnik:__nepoznat__'})

# ---------------- kategorije i usluge ----------------
kat_id, kat_rows = {}, []
naz_kat = [cist(r['Kategorija']) for r in kategorije] + [cist(r['Kategorija']) for r in cjenovnik]
for i, n in enumerate(dict.fromkeys(x for x in naz_kat if x)):
    kat_id[n] = U('kategorija', n)
    kat_rows.append({'id': kat_id[n], 'naziv': n, 'redoslijed': i + 1, 'establishment_id': EST,
                     'klinika_id': KLINIKA, 'uvoz_id': f'kategorija:{n}'})
usluge = []
for r in cjenovnik:
    tr = cist(r['Trajanje (u minutama)'])
    usluge.append({'id': U('usluga', r['Šifra']), 'naziv': cist(r['Naziv']), 'kategorija_id': kat_id.get(cist(r['Kategorija'])),
                   'cijena': iznos(r['Cena (RSD)']), 'trajanje': int(float(tr)) if tr else 30, 'aktivan': True,
                   'establishment_id': EST, 'klinika_id': KLINIKA, 'uvoz_id': f"usluga:{r['Šifra']}"})

# ---------------- pacijenti (spojeni po osobi) ----------------
grupe = defaultdict(list)
for sid, r in spajanje.items():
    grupe[r['osoba_id']].append(sid)
pac_rows = []
for osoba, sidovi in grupe.items():
    glavni = next(s for s in sidovi if spajanje[s]['glavni_karton'] == 'Da')
    karte = [pacijenti[glavni]] + [pacijenti[s] for s in sidovi if s != glavni]
    prvo = lambda polje: next((cist(k[polje]) for k in karte if cist(k[polje])), '')
    rodj = datum(prvo('birthday'))
    pol = {'žensko': 'zenski', 'muško': 'muski'}.get(cist(karte[0]['gender']).lower())
    brojevi = sorted({cist(k['chartNr']) for k in karte}, key=lambda x: int(x) if x.isdigit() else 0)
    nap = [f"Uvezeno iz starog softvera (Doran Clinic). Karton br. {cist(karte[0]['chartNr'])}"
           + (f" (spojeni kartoni: {', '.join(b for b in brojevi if b != cist(karte[0]['chartNr']))})" if len(brojevi) > 1 else '') + '.']
    for s in sidovi:
        upoz = cist(anamneza.get(s, {}).get('warning', ''))
        if upoz:
            nap.append(f'Upozorenje iz anamneze: {upoz}')
    pac_rows.append({
        'id': U('pacijent', osoba), 'ime': cist(karte[0]['firstName']) or '-', 'prezime': cist(karte[0]['lastName']) or '-',
        'datum_rodjenja': rodj.strftime('%Y-%m-%d') if rodj else None, 'pol': pol,
        'jmbg': prvo('socialSecurityNr') or None, 'ime_roditelja': prvo('parentName') or None,
        'telefon': prvo('telMobile') or prvo('telHome') or '', 'email': prvo('email') or None,
        'adresa': prvo('address') or None, 'napomena': '\n'.join(nap), 'tagovi': ['uvoz'],
        'klinika_id': KLINIKA, 'uvoz_id': f'osoba:{osoba}'})

# ---------------- termini ----------------
tretman_dan = defaultdict(list)  # (pacijent, dan) -> radnici
for r in intervencije:
    d = datum(r['dateTreatment'])
    if d and pid(r['patientId']):
        tretman_dan[(pid(r['patientId']), d.date())].append(cist(r['employee']))
term_rows, status_br = [], Counter()
termin_dana = {}
for r in termini:
    if r['status'] != 'OPENED' or not pid(r['patientId']):
        continue
    poc, kraj = datum(r['start']), datum(r['end'])
    if not poc:
        continue
    if not kraj or kraj <= poc:
        kraj = poc + dt.timedelta(minutes=30)
    p = pid(r['patientId'])
    if poc >= DATUM_IZVOZA:
        st = 'zakazan'
    elif (p, poc.date()) in tretman_dan:
        st = 'zavrsen'
    else:
        st = 'nije_dosao'
    status_br[st] += 1
    rid = U('termin', r['id'])
    term_rows.append({'id': rid, 'patient_id': p, 'doctor_id': ljekar_id.get(cist(r['employee']), NEPOZNAT),
                      'room_id': soba_id.get(cist(r['resource'])), 'pocetak': zid(poc), 'kraj': zid(kraj), 'status': st,
                      'napomena': cist(r['note']) or None, 'establishment_id': EST, 'klinika_id': KLINIKA,
                      'uvoz_id': f"termin:{r['id']}"})
    termin_dana.setdefault((p, poc.date()), rid)

# ---------------- nalazi -> pregledi ----------------
preg_rows, bez_ljekara = [], 0
for r in nalazi:
    d = datum(r['date'])
    p = pid(r['patientId'])
    if not d or not p:
        continue
    ime = cist(r['employee']) or next(iter(tretman_dan.get((p, d.date()), [])), '')
    lid = ljekar_id.get(ime)
    if not lid:
        bez_ljekara += 1
        lid = NEPOZNAT
    preg_rows.append({'id': U('nalaz', r['id']), 'patient_id': p, 'doctor_id': lid, 'datum': d.strftime('%Y-%m-%d'),
                      'appointment_id': termin_dana.get((p, d.date())), 'razlog_dolaska': (r['anamneza'] or '').strip() or None,
                      'nalaz': '\n'.join(x for x in [(r['finding'] or '').strip(), (r['status'] or '').strip()] if x) or None,
                      'terapija': (r['therapy'] or '').strip() or None,
                      'napomena': f"Nalaz br. {cist(r['number'])} iz starog softvera" if cist(r['number']) else None,
                      'status': 'zavrsen', 'establishment_id': EST, 'klinika_id': KLINIKA, 'uvoz_id': f"nalaz:{r['id']}"})

# ---------------- tretmani -> ranije procedure ----------------
# U starom softveru 'employee' kod intervencije je osoba koja je stavku UPISALA, ne ko je radio
# (npr. Tamara Stojiljković na pultu upisuje naplatu za doktore; provjereno u programu 3.12.2026).
# Ljekar je onaj ko je tog dana pacijentu potpisao nalaz; bez nalaza ostaje onaj ko je upisao.
nalaz_dan = defaultdict(set)
for r in nalazi:
    d, p, ime = datum(r['date']), pid(r['patientId']), cist(r['employee'])
    if d and p and ime:
        nalaz_dan[(p, d.date())].add(ime)


def ljekar_tretmana(p, d, upisao):
    n = nalaz_dan.get((p, d.date()), set()) if d and p else set()
    if len(n) == 1:
        return next(iter(n))
    if upisao in n or not n:
        return upisao
    return sorted(n)[0]


proc_rows = []
for r in intervencije:
    d = datum(r['dateTreatment'])
    kol = iznos(r['quantity']) or 1
    upisao = cist(r['employee'])
    ljekar = ljekar_tretmana(pid(r['patientId']), d, upisao)
    nap = [f'Količina: {kol:g}'] if kol != 1 else []
    if upisao and upisao != ljekar:
        nap.append(f'Upisao/la: {upisao}')
    proc_rows.append({'id': U('intervencija', r['id']), 'patient_id': pid(r['patientId']), 'doctor_name': ljekar or None,
                      'datum': d.strftime('%Y-%m-%d') if d else None, 'procedura': cist(r['note']) or 'Tretman',
                      'cijena': round(iznos(r['price']) * kol, 2),
                      'napomena': ' · '.join(nap) or None, 'izvor': 'Doran Clinic (stari softver)',
                      'klinika_id': KLINIKA, 'uvoz_id': f"intervencija:{r['id']}"})

# ---------------- prodati paketi -> plan tretmana ----------------
uplate_po = defaultdict(list)
for r in uplate:
    if pid(r['patientId']):
        uplate_po[pid(r['patientId'])].append(f"{iznos(r['amount']):,.0f} RSD dana {cist(r['datePayment'])}".replace(',', '.'))
plan_rows = []
for i, r in enumerate(paketi):
    p = pid(r['stari_id_pacijenta'])
    if not p:
        continue
    m = re.search(r'(\d+)\s*tretm', r['Naziv'])
    broj = max(int(cist(r['Broj usluga']) or 0), int(m.group(1)) if m else 1)
    uradjeno = int(cist(r['Iskorišćeno']) or 0)
    nap = f"Paket iz starog softvera, kupljen {cist(r['Datum prodaje'])}, cijena {iznos(r['Cena (RSD)']):,.0f} RSD.".replace(',', '.')
    if uplate_po.get(p):
        nap += ' Uplate: ' + '; '.join(uplate_po[p]) + '.'
    plan_rows.append({'id': U('paket', r['stari_id_pacijenta'], i), 'patient_id': p, 'naziv': cist(r['Naziv']),
                      'broj_tretmana': broj, 'uradjeno': min(uradjeno, broj),
                      'status': 'zavrsen' if uradjeno >= broj else 'planiran', 'napomena': nap,
                      'establishment_id': EST, 'klinika_id': KLINIKA, 'uvoz_id': f"paket:{r['stari_id_pacijenta']}:{i}"})

# ---------------- pregled ----------------
print('ustanova', len(ustanova), '| sobe', len(sobe), '| ljekari/osoblje', len(ljekari), '| kategorije', len(kat_rows), '| usluge', len(usluge))
print('pacijenti', len(pac_rows), '| bez telefona', sum(1 for p in pac_rows if not p['telefon']))
print('termini', len(term_rows), dict(status_br))
print('pregledi', len(preg_rows), '| bez poznatog ljekara', bez_ljekara, '| vezani za termin', sum(1 for p in preg_rows if p['appointment_id']))
print('ranije procedure', len(proc_rows), '| ukupno RSD', round(sum(p['cijena'] for p in proc_rows)))
print('paketi -> plan', len(plan_rows))
assert len({p['id'] for p in pac_rows}) == len(pac_rows) == 1411
assert all(p['patient_id'] for p in proc_rows) and all(t['patient_id'] for t in term_rows)

if not UPISI:
    print('Probni prolaz — ništa nije upisano. Za upis dodati --upisi.')
    sys.exit(0)

# ---------------- upis (PostgREST, isti ključ kao aplikacija) ----------------
env = {}
for ime in ('.env', '.env.local'):
    try:
        for l in open(f'{REPO}/{ime}', encoding='utf-8'):
            if '=' in l and not l.lstrip().startswith('#'):
                k, v = l.strip().split('=', 1)
                env[k] = v.strip().strip('"').strip("'")
    except FileNotFoundError:
        pass
URL, KLJUC = env['VITE_SUPABASE_URL'].rstrip('/'), env['VITE_SUPABASE_ANON_KEY']
IME_HEX = 'Uvoz iz starog softvera'.encode('utf-8').hex()


def posalji(tabela, redovi, paket=500):
    for i in range(0, len(redovi), paket):
        dio = redovi[i:i + paket]
        kljucevi = sorted({k for r in dio for k in r})
        tijelo = json.dumps([{k: r.get(k) for k in kljucevi} for r in dio]).encode('utf-8')
        req = urllib.request.Request(f'{URL}/rest/v1/{tabela}', data=tijelo, method='POST', headers={
            'apikey': KLJUC, 'Authorization': f'Bearer {KLJUC}', 'Content-Type': 'application/json',
            'Prefer': 'resolution=merge-duplicates,return=minimal', 'x-moa-klinika': KLINIKA, 'x-moa-ime': IME_HEX})
        try:
            urllib.request.urlopen(req, timeout=120).read()
        except urllib.error.HTTPError as e:
            raise SystemExit(f'{tabela} [{i}]: HTTP {e.code} {e.read()[:500]!r}')
    print(f'  {tabela}: {len(redovi)}')


for tabela, redovi in [('establishments', ustanova), ('rooms', sobe), ('doctors', ljekari),
                       ('service_categories', kat_rows), ('services', usluge), ('patients', pac_rows),
                       ('appointments', term_rows), ('examinations', preg_rows), ('procedure_log', proc_rows),
                       ('planirani_tretmani', plan_rows)]:
    posalji(tabela, redovi)
print('Upis završen.')
