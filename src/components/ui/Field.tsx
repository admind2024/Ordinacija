import type { ReactNode } from 'react';

// Zajednicki izgled polja za unos (Input, Select, Textarea).
export const poljeKlase = `w-full min-h-10 px-3 py-2 border rounded-xl text-sm transition-colors
  bg-white border-control
  focus:outline-none focus:ring-2 focus:ring-focus focus:border-primary-500
  placeholder:text-gray-400
  disabled:bg-gray-50 disabled:text-gray-500`;

export const poljeGreska = 'border-danger focus:ring-danger';

interface FieldProps {
  id: string;
  label?: string;
  error?: string;
  children: ReactNode;
}

/** Oznaka iznad polja i poruka greske ispod, povezana sa poljem preko `${id}-greska`. */
export default function Field({ id, label, error, children }: FieldProps) {
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-gray-700 mb-1">
          {label}
        </label>
      )}
      {children}
      {error && <p id={`${id}-greska`} className="mt-1 text-xs text-danger">{error}</p>}
    </div>
  );
}
