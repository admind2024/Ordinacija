import {
  NACINI, NAZIV_DRZAVE, datum, napomenaOslobodjenja, novac, qrSlika, zbir,
  type Faktura, type Stavka,
} from '../../lib/fakture';

// A4 faktura za ekran i štampu (štampa = „Sačuvaj kao PDF" u dijalogu pregledača).
// Raspored prati A4 fakturu Dinera (concertpos-main/docs/API_INTEGRACIJA.md, A13), ali u bojama klinike.
// Fiskalni dio:
//   CG — QR (link za provjeru na CIS-u), IKOF i JIKR;
//   RS — QR i žurnal fiskalnog računa doslovno kako ga je vratio PFR (ne sastavlja se sam).

const fmtKol = (n: number) => n.toLocaleString('sr-Latn', { maximumFractionDigits: 3 });
const fmtPct = (n: number) => `${n.toLocaleString('sr-Latn', { maximumFractionDigits: 2 })}%`;

export default function FakturaDokument({ faktura, stavke }: { faktura: Faktura; stavke: Stavka[] }) {
  const p = faktura.prodavac || ({} as Faktura['prodavac']);
  const k = faktura.kupac || ({} as Faktura['kupac']);
  const z = zbir(stavke);
  // Izdatu fakturu prikazujemo sa iznosima koje je prijavio fiskalni servis.
  const ukupno = faktura.status === 'nacrt' ? z.ukupno : Number(faktura.ukupno);
  const imaPopust = stavke.some((s) => s.popust_pct > 0);
  const oslobodjenje = stavke.some((s) => s.pdv_stopa === 0) ? napomenaOslobodjenja(faktura.pdv_oslobodjenje) : null;
  const odg = (faktura.fiskal_odgovor || {}) as { journal?: string | null; verificationQRCode?: string | null };
  const rs = faktura.fiskal_servis === 'dinero_rs';
  const fiskalizovana = faktura.status === 'fiskalizovana' || faktura.status === 'probna';
  const nacin = NACINI.find((n) => n.id === faktura.nacin_placanja)?.naziv || faktura.nacin_placanja;

  return (
    <article className="faktura-a4 relative mx-auto w-full max-w-[210mm] bg-white text-[11.5px] leading-snug text-gray-900 shadow-sm ring-1 ring-border rounded-xl p-[12mm] print:max-w-none print:rounded-none print:p-0 print:shadow-none print:ring-0">
      <style>{'@media print { @page { size: A4; margin: 14mm 14mm 16mm; } }'}</style>

      {faktura.status === 'nacrt' && (
        <p aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-[38%] text-center text-7xl font-bold tracking-widest text-gray-900/[0.06] -rotate-12 select-none">NACRT</p>
      )}

      {/* Zaglavlje: izdavalac */}
      <header className="flex items-start justify-between gap-6 border-b border-gray-200 pb-4">
        <div className="min-w-0">
          <p className="text-base font-semibold">{p.naziv}</p>
          <p className="text-gray-600">{[p.adresa, p.grad].filter(Boolean).join(', ')}</p>
          <p className="text-gray-600">PIB: {p.pib || '—'}{p.pdv_broj ? ` · PDV: ${p.pdv_broj}` : ''}</p>
          {(p.telefon || p.email) && <p className="text-gray-600">{[p.telefon, p.email].filter(Boolean).join(' · ')}</p>}
        </div>
        {p.logo_url && <img src={p.logo_url} alt="" className="h-14 max-w-[45mm] object-contain shrink-0" />}
      </header>

      <div className="flex items-end justify-between gap-4 pt-5 pb-4">
        <h2 className="text-2xl font-bold tracking-tight text-primary-700">FAKTURA</h2>
        <p className="rounded-lg bg-gray-100 px-3 py-1.5 text-sm font-semibold tabular-nums">
          {faktura.broj ? `br. ${faktura.broj}` : 'Nacrt — broj se dodjeljuje pri izdavanju'}
        </p>
      </div>

      {/* Kupac i detalji */}
      <div className="grid grid-cols-2 gap-4">
        <section className="rounded-lg bg-gray-50 p-3">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-1">Kupac</h3>
          <p className="font-semibold">{k.naziv}</p>
          {k.adresa && <p>{k.adresa}</p>}
          <p>{[k.grad, k.drzava ? NAZIV_DRZAVE[k.drzava] : null].filter(Boolean).join(', ')}</p>
          <p>PIB: {k.pib || '—'}</p>
          {k.pdv_broj && <p>PDV: {k.pdv_broj}</p>}
          {k.email && <p className="text-gray-600">{k.email}</p>}
        </section>
        <section className="rounded-lg bg-gray-50 p-3">
          <h3 className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-1">Detalji</h3>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5">
            <dt className="text-gray-600">Datum izdavanja</dt><dd className="tabular-nums">{datum(faktura.datum_izdavanja)}</dd>
            <dt className="text-gray-600">Datum prometa</dt><dd className="tabular-nums">{datum(faktura.datum_prometa || faktura.datum_izdavanja)}</dd>
            <dt className="text-gray-600">Rok plaćanja</dt><dd className="tabular-nums">{datum(faktura.rok_placanja)}</dd>
            <dt className="text-gray-600">Mjesto izdavanja</dt><dd>{p.grad || '—'}</dd>
            <dt className="text-gray-600">Način plaćanja</dt><dd>{nacin}</dd>
          </dl>
        </section>
      </div>

      {/* Stavke */}
      <table className="mt-5 w-full border-collapse text-[10.5px]">
        <thead>
          <tr className="bg-primary-700 text-white print:[-webkit-print-color-adjust:exact] print:[print-color-adjust:exact]">
            <th className="px-1.5 py-1.5 text-start font-medium">#</th>
            <th className="px-1.5 py-1.5 text-start font-medium">Opis</th>
            <th className="px-1.5 py-1.5 text-start font-medium">Jed.</th>
            <th className="px-1.5 py-1.5 text-end font-medium">Kol.</th>
            <th className="px-1.5 py-1.5 text-end font-medium">Cijena bez PDV</th>
            {imaPopust && <th className="px-1.5 py-1.5 text-end font-medium">Popust</th>}
            <th className="px-1.5 py-1.5 text-end font-medium">Osnovica</th>
            <th className="px-1.5 py-1.5 text-end font-medium">PDV %</th>
            <th className="px-1.5 py-1.5 text-end font-medium">PDV</th>
            <th className="px-1.5 py-1.5 text-end font-medium">Ukupno</th>
          </tr>
        </thead>
        <tbody>
          {stavke.map((s, i) => (
            <tr key={s.id || i} className="border-b border-gray-200 break-inside-avoid">
              <td className="px-1.5 py-1.5 tabular-nums text-gray-500">{i + 1}</td>
              <td className="px-1.5 py-1.5 font-medium">{s.naziv}</td>
              <td className="px-1.5 py-1.5">{s.jedinica}</td>
              <td className="px-1.5 py-1.5 text-end tabular-nums">{fmtKol(s.kolicina)}</td>
              <td className="px-1.5 py-1.5 text-end tabular-nums whitespace-nowrap">{novac(s.cijena)}</td>
              {imaPopust && <td className="px-1.5 py-1.5 text-end tabular-nums">{s.popust_pct ? fmtPct(s.popust_pct) : '—'}</td>}
              <td className="px-1.5 py-1.5 text-end tabular-nums whitespace-nowrap">{novac(s.osnovica)}</td>
              <td className="px-1.5 py-1.5 text-end tabular-nums">{fmtPct(s.pdv_stopa)}</td>
              <td className="px-1.5 py-1.5 text-end tabular-nums whitespace-nowrap">{novac(s.pdv)}</td>
              <td className="px-1.5 py-1.5 text-end tabular-nums whitespace-nowrap font-semibold">{novac(s.ukupno)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* PDV pregled i zbir */}
      <div className="mt-4 grid grid-cols-[1fr_auto] gap-6 items-start break-inside-avoid">
        <table className="w-full max-w-[100mm] border-collapse text-[10.5px]">
          <thead>
            <tr className="border-b border-gray-300 text-gray-600">
              <th className="py-1 text-start font-medium">Stopa PDV-a</th>
              <th className="py-1 text-end font-medium">Osnovica</th>
              <th className="py-1 text-end font-medium">PDV</th>
              <th className="py-1 text-end font-medium">Ukupno</th>
            </tr>
          </thead>
          <tbody>
            {z.poStopama.map((r) => (
              <tr key={r.stopa} className="border-b border-gray-100">
                <td className="py-1">{fmtPct(r.stopa)}</td>
                <td className="py-1 text-end tabular-nums">{novac(r.osnovica)}</td>
                <td className="py-1 text-end tabular-nums">{novac(r.pdv)}</td>
                <td className="py-1 text-end tabular-nums">{novac(r.ukupno)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <dl className="min-w-[62mm] grid grid-cols-[1fr_auto] gap-x-4 gap-y-1">
          <dt className="text-gray-600">Iznos bez PDV-a</dt><dd className="text-end tabular-nums">{novac(z.iznos_bez_popusta)}</dd>
          {z.popust > 0 && <><dt className="text-gray-600">Popust</dt><dd className="text-end tabular-nums">−{novac(z.popust)}</dd></>}
          <dt className="text-gray-600">Osnovica</dt><dd className="text-end tabular-nums">{novac(z.osnovica)}</dd>
          <dt className="text-gray-600">PDV</dt><dd className="text-end tabular-nums">{novac(z.pdv)}</dd>
          <div className="col-span-2 mt-1 flex items-center justify-between gap-4 rounded-lg bg-primary-50 px-3 py-2 text-primary-800 print:[print-color-adjust:exact]">
            <dt className="font-semibold">Za uplatu</dt>
            <dd className="text-base font-bold tabular-nums">{novac(ukupno)}</dd>
          </div>
        </dl>
      </div>

      {/* Uplata, oslobođenje, napomena */}
      <div className="mt-5 grid grid-cols-2 gap-4 break-inside-avoid">
        {faktura.nacin_placanja === 'virman' && (
          <section>
            <h3 className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-1">Podaci za uplatu</h3>
            <p>Žiro račun: <span className="tabular-nums">{p.ziro_racun || '—'}</span></p>
            {p.banka && <p>Banka: {p.banka}</p>}
            <p>Poziv na broj: <span className="tabular-nums">{faktura.broj || '—'}</span></p>
          </section>
        )}
        {(oslobodjenje || faktura.napomena) && (
          <section>
            {oslobodjenje && (
              <>
                <h3 className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-1">Oslobođenje od PDV-a</h3>
                <p className="mb-2">{oslobodjenje}</p>
              </>
            )}
            {faktura.napomena && (
              <>
                <h3 className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-1">Napomena</h3>
                <p className="whitespace-pre-line">{faktura.napomena}</p>
              </>
            )}
          </section>
        )}
      </div>

      {/* Fiskalni dio */}
      <section className="mt-5 border-t border-gray-200 pt-4 break-inside-avoid">
        {fiskalizovana && !rs && faktura.qr_url && (
          <div className="flex items-start gap-4">
            <img src={qrSlika(faktura.qr_url)} alt="QR kod za provjeru računa na Poreskoj upravi" className="h-[26mm] w-[26mm] shrink-0" />
            <div className="min-w-0 text-[10px]">
              <h3 className="font-semibold uppercase tracking-wider text-gray-500 mb-1">Fiskalni podaci</h3>
              <p className="break-all">IKOF: <span className="font-mono">{faktura.iic}</span></p>
              <p className="break-all">JIKR: <span className="font-mono">{faktura.fic}</span></p>
              {faktura.fiskal_broj && <p className="break-all">Broj računa (CIS): <span className="font-mono">{faktura.fiskal_broj}</span></p>}
              {faktura.status === 'probna' && <p className="mt-1 font-semibold">PROBNI RAČUN — test okruženje, nije prijavljen Poreskoj upravi.</p>}
            </div>
          </div>
        )}
        {fiskalizovana && rs && (
          <div className="flex items-start gap-4">
            {odg.verificationQRCode && (
              <img src={`data:image/gif;base64,${odg.verificationQRCode}`} alt="QR kod za provjeru računa na Poreskoj upravi" className="h-[30mm] w-[30mm] shrink-0" />
            )}
            <div className="min-w-0">
              <h3 className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 mb-1">Fiskalni račun {faktura.fiskal_broj ? `br. ${faktura.fiskal_broj}` : ''}</h3>
              {odg.journal && <pre className="font-mono text-[8.5px] leading-tight whitespace-pre">{odg.journal}</pre>}
              {faktura.status === 'probna' && <p className="mt-1 font-semibold">PROBNI RAČUN — nalog je u test režimu, nije prijavljen Poreskoj upravi.</p>}
            </div>
          </div>
        )}
        {!fiskalizovana && (
          <p className="text-gray-600">
            {faktura.status === 'nacrt'
              ? 'Nacrt fakture. Nije izdata ni fiskalizovana i ne predaje se kupcu.'
              : 'Faktura je izdata, ali još nije fiskalizovana. Ne predaje se kupcu dok ne dobije fiskalne podatke.'}
          </p>
        )}
      </section>

      <footer className="mt-10 grid grid-cols-2 gap-12 text-center text-gray-600 break-inside-avoid">
        <div className="border-t border-gray-300 pt-1">Fakturu izdao</div>
        <div className="border-t border-gray-300 pt-1">Fakturu primio</div>
      </footer>
    </article>
  );
}
