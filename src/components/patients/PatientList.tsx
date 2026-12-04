import { useState } from 'react';
import { Plus, ChevronUp, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { usePatients } from '../../contexts/PatientsContext';
import Button from '../ui/Button';
import Pretraga from '../ui/Pretraga';
import GlavnaRadnja from '../layout/GlavnaRadnja';
import type { Patient } from '../../types';
import { iznos } from '../../lib/brend';

interface PatientListProps {
  onSelect: (patient: Patient) => void;
  onNew: () => void;
}

const PAGE_SIZE = 15;

// 1 pacijent, 2–4 pacijenta, 5+ pacijenata
function oblikPacijenata(n: number): string {
  const j = n % 10;
  const st = n % 100;
  if (j === 1 && st !== 11) return 'pacijent';
  if (j >= 2 && j <= 4 && (st < 12 || st > 14)) return 'pacijenta';
  return 'pacijenata';
}

const columns: { key: keyof Patient | 'dug'; label: string; width?: string }[] = [
  { key: 'prezime', label: 'Ime i prezime' },
  { key: 'datum_rodjenja', label: 'Datum rođenja' },
  { key: 'telefon', label: 'Telefon' },
  { key: 'grad', label: 'Grad' },
  { key: 'dug', label: 'Dugovanje' },
  { key: 'tagovi', label: 'Tagovi' },
];

export default function PatientList({ onSelect, onNew }: PatientListProps) {
  const { searchQuery, setSearchQuery, filteredPatients, sortField, sortDir, setSort, debtsByPatient } = usePatients();
  const [page, setPage] = useState(0);

  const totalPages = Math.ceil(filteredPatients.length / PAGE_SIZE);
  const pagePatients = filteredPatients.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  function renderSortIcon(field: keyof Patient | 'dug') {
    if (sortField !== (field as any)) return null;
    return sortDir === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />;
  }

  const tagColors: Record<string, string> = {
    VIP: 'bg-warning-surface text-warning-ink',
    Redovan: 'bg-success-surface text-success-ink',
    Djeca: 'bg-info-surface text-info-ink',
    Problematican: 'bg-danger-surface text-danger-ink',
  };

  return (
    <div>
      {/* Alatna traka: pretraga lijevo, broj pacijenata; "Novi pacijent" je u zaglavlju (na telefonu ovdje) */}
      <div className="flex items-center gap-3 mb-4">
        <Pretraga
          value={searchQuery}
          onChange={(v) => { setSearchQuery(v); setPage(0); }}
          placeholder="Ime, prezime ili telefon"
          oznaka="Pretraga pacijenata"
          className="flex-1 min-w-0 md:max-w-sm"
        />
        <span className="hidden md:inline text-sm text-gray-600 tabular-nums">
          {filteredPatients.length} {oblikPacijenata(filteredPatients.length)}
        </span>
        <GlavnaRadnja className="shrink-0">
          <Button onClick={onNew}>
            <Plus size={16} aria-hidden="true" />
            <span className="hidden sm:inline">Novi pacijent</span>
            <span className="sm:hidden">Novi</span>
          </Button>
        </GlavnaRadnja>
      </div>

      <p className="md:hidden text-xs text-gray-600 mb-2 tabular-nums">{filteredPatients.length} {oblikPacijenata(filteredPatients.length)}</p>

      {/* ====== MOBILE: card-rows ====== */}
      <div className="md:hidden space-y-2">
        {pagePatients.map((patient) => {
          const dug = debtsByPatient.get(patient.id) || 0;
          const initials = `${patient.ime?.[0] || ''}${patient.prezime?.[0] || ''}`.toUpperCase();
          return (
            <button
              key={patient.id}
              onClick={() => onSelect(patient)}
              className="w-full text-left kartica p-3 flex items-center gap-3 active:bg-primary-50 transition-colors"
            >
              <div className="w-10 h-10 rounded-full bg-primary-100 text-primary-700 flex items-center justify-center text-sm font-semibold shrink-0">
                {initials || '?'}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-medium text-sm text-gray-900 truncate">
                    {patient.ime} {patient.prezime}
                  </p>
                  {dug > 0 && (
                    <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-danger-surface text-danger-ink font-semibold text-xs tabular-nums">
                      {iznos(dug, 0)}
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-600 tabular-nums truncate">{patient.telefon || '—'}</p>
                {patient.tagovi.length > 0 && (
                  <div className="flex gap-1 flex-wrap mt-1">
                    {patient.tagovi.slice(0, 3).map((tag) => (
                      <span
                        key={tag}
                        className={`px-1.5 py-0.5 rounded-full text-xs font-medium ${tagColors[tag] || 'bg-neutral-surface text-neutral-ink'}`}
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <ChevronRight size={18} className="text-gray-400 shrink-0" aria-hidden="true" />
            </button>
          );
        })}
        {pagePatients.length === 0 && (
          <p className="text-center py-8 text-sm text-gray-600">Nema pacijenata koji odgovaraju pretrazi.</p>
        )}
      </div>

      {/* ====== DESKTOP: tabela ====== */}
      <div className="hidden md:block kartica overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                {columns.map((col) => (
                  <th
                    key={col.key}
                    onClick={() => col.key !== 'dug' && setSort(col.key as keyof Patient)}
                    className="px-[18px] pt-4 pb-2.5 text-left cursor-pointer hover:text-gray-900 select-none"
                  >
                    <div className="flex items-center gap-1">
                      {col.label}
                      {renderSortIcon(col.key)}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {pagePatients.map((patient) => {
                const dug = debtsByPatient.get(patient.id) || 0;
                const initials = `${patient.ime?.[0] || ''}${patient.prezime?.[0] || ''}`.toUpperCase();
                return (
                  <tr
                    key={patient.id}
                    onClick={() => onSelect(patient)}
                    className="hover:bg-background cursor-pointer transition-colors"
                  >
                    <td className="px-[18px] py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-primary-100 text-primary-800 flex items-center justify-center text-xs font-semibold shrink-0">
                          {initials || '?'}
                        </div>
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 truncate">
                            {patient.ime} {patient.prezime}
                          </p>
                          {patient.email ? (
                            <p className="text-xs text-gray-600 truncate">{patient.email}</p>
                          ) : patient.ime_roditelja ? (
                            <p className="text-xs text-gray-600 truncate">Roditelj: {patient.ime_roditelja}</p>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-[18px] py-3 text-gray-600 whitespace-nowrap tabular-nums">
                      {patient.datum_rodjenja
                        ? new Date(patient.datum_rodjenja).toLocaleDateString('sr-Latn-ME')
                        : '—'}
                    </td>
                    <td className="px-[18px] py-3 text-gray-600 whitespace-nowrap tabular-nums">{patient.telefon}</td>
                    <td className="px-[18px] py-3 text-gray-600">{patient.grad || '—'}</td>
                    <td className="px-[18px] py-3">
                      {dug > 0 ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-danger-surface text-danger-ink font-semibold text-xs tabular-nums">
                          {iznos(dug, 2)}
                        </span>
                      ) : (
                        <span className="text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-[18px] py-3">
                      <div className="flex gap-1 flex-wrap">
                        {patient.tagovi.map((tag) => (
                          <span
                            key={tag}
                            className={`px-2 py-0.5 rounded-full text-xs font-medium ${tagColors[tag] || 'bg-neutral-surface text-neutral-ink'}`}
                          >
                            {tag}
                          </span>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {pagePatients.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-gray-600">
                    Nema pacijenata koji odgovaraju pretrazi.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

      </div>

      {/* Paginacija — isto na telefonu i računaru */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-4 px-1">
          <span className="text-sm text-gray-600 tabular-nums">
            {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, filteredPatients.length)} od {filteredPatients.length}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
              className="w-10 h-10 grid place-items-center rounded-xl border border-border bg-white text-gray-900 hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              aria-label="Prethodna strana"
            >
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
            <span className="text-sm font-medium text-gray-900 px-2 tabular-nums">
              {page + 1} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page === totalPages - 1}
              className="w-10 h-10 grid place-items-center rounded-xl border border-border bg-white text-gray-900 hover:bg-gray-50 disabled:opacity-40 disabled:hover:bg-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              aria-label="Sljedeća strana"
            >
              <ChevronRight size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
