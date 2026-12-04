import { useMemo, useState } from 'react';
import { addDays, differenceInYears, format } from 'date-fns';
import * as XLSX from 'xlsx';
import { Cake, Download } from 'lucide-react';
import Card from '../ui/Card';
import Button from '../ui/Button';
import { usePatients } from '../../contexts/PatientsContext';

// Rođendani pacijenata za izabrani dan ili narednih 7 / 30 dana — za čestitku ili ponudu.
type Opseg = 0 | 7 | 30;

export default function Rodjendani() {
  const { patients } = usePatients();
  const [od, setOd] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [opseg, setOpseg] = useState<Opseg>(0);

  const lista = useMemo(() => {
    const pocetak = new Date(`${od}T12:00:00`);
    const dani = Array.from({ length: opseg + 1 }, (_, i) => addDays(pocetak, i));
    const kljucevi = new Map(dani.map((d) => [format(d, 'MM-dd'), d]));
    return patients
      .filter((p) => p.datum_rodjenja && kljucevi.has(p.datum_rodjenja.slice(5, 10)))
      .map((p) => {
        const dan = kljucevi.get(p.datum_rodjenja!.slice(5, 10))!;
        return { p, dan, puni: differenceInYears(dan, new Date(`${p.datum_rodjenja}T12:00:00`)) };
      })
      .sort((a, b) => a.dan.getTime() - b.dan.getTime() || a.p.prezime.localeCompare(b.p.prezime, 'sr'));
  }, [patients, od, opseg]);

  const bezDatuma = patients.filter((p) => !p.datum_rodjenja).length;

  function izvoz() {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(lista.map(({ p, dan, puni }) => ({
      Rođendan: format(dan, 'dd.MM.yyyy.'), Ime: p.ime, Prezime: p.prezime, 'Puni godina': puni, Telefon: p.telefon || '', Email: p.email || '',
    }))), 'Rođendani');
    XLSX.writeFile(wb, `Rodjendani_${od}${opseg ? `_${opseg}_dana` : ''}.xlsx`);
  }

  return (
    <div className="space-y-4 max-w-4xl">
      <Card padding={false} className="p-4">
        <div className="flex flex-wrap items-center gap-3">
          <input type="date" value={od} onChange={(e) => e.target.value && setOd(e.target.value)} aria-label="Datum" className="px-3 py-2 border border-control rounded-lg text-sm" />
          <div className="flex gap-1 bg-gray-100 rounded-lg p-0.5" role="group" aria-label="Period">
            {([[0, 'Taj dan'], [7, 'Narednih 7 dana'], [30, 'Narednih 30 dana']] as [Opseg, string][]).map(([v, n]) => (
              <button key={v} onClick={() => setOpseg(v)} className={`px-3 py-1.5 text-sm rounded-md ${opseg === v ? 'bg-white shadow-sm text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}>{n}</button>
            ))}
          </div>
          <Button variant="secondary" size="sm" className="ms-auto" onClick={izvoz} disabled={!lista.length}><Download size={15} /> Excel</Button>
        </div>
      </Card>

      <Card padding={false} className="overflow-hidden">
        {lista.length ? (
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-gray-600">
              <tr><th className="text-left font-medium px-4 py-2.5">Rođendan</th><th className="text-left font-medium px-4 py-2.5">Pacijent</th><th className="text-right font-medium px-4 py-2.5">Puni</th><th className="text-left font-medium px-4 py-2.5">Telefon</th><th className="text-left font-medium px-4 py-2.5">Email</th></tr>
            </thead>
            <tbody>
              {lista.map(({ p, dan, puni }) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="px-4 py-2.5 tabular-nums whitespace-nowrap">{format(dan, 'dd.MM.')}</td>
                  <td className="px-4 py-2.5">{p.ime} {p.prezime}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{puni}</td>
                  <td className="px-4 py-2.5 text-gray-600">{p.telefon}</td>
                  <td className="px-4 py-2.5 text-gray-600">{p.email || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="py-12 text-center text-gray-500">
            <Cake className="mx-auto mb-2 text-gray-300" size={30} />
            Nema rođendana u izabranom periodu.
          </div>
        )}
      </Card>
      {bezDatuma > 0 && <p className="text-xs text-gray-500">Kod {bezDatuma} pacijenata datum rođenja nije upisan, pa ih ovaj spisak ne obuhvata.</p>}
    </div>
  );
}
