import { useId, type SelectHTMLAttributes } from 'react';
import Field, { poljeKlase, poljeGreska } from './Field';

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
}

/** Padajuci meni u istom stilu kao Input. Opcije idu kao djeca (<option>). */
export default function Select({ label, error, id, className = '', children, ...props }: SelectProps) {
  const autoId = useId();
  const selectId = id || autoId;

  return (
    <Field id={selectId} label={label} error={error}>
      <select
        id={selectId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${selectId}-greska` : undefined}
        className={`${poljeKlase} ${error ? poljeGreska : ''} ${className}`}
        {...props}
      >
        {children}
      </select>
    </Field>
  );
}
