import { useId, type InputHTMLAttributes } from 'react';
import Field, { poljeKlase, poljeGreska } from './Field';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

export default function Input({ label, error, id, className = '', ...props }: InputProps) {
  const autoId = useId();
  const inputId = id || autoId;

  return (
    <Field id={inputId} label={label} error={error}>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${inputId}-greska` : undefined}
        className={`${poljeKlase} ${error ? poljeGreska : ''} ${className}`}
        {...props}
      />
    </Field>
  );
}
