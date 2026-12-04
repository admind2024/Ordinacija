import { useId, type TextareaHTMLAttributes } from 'react';
import Field, { poljeKlase, poljeGreska } from './Field';

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
}

/** Visestruki unos u istom stilu kao Input. */
export default function Textarea({ label, error, id, className = '', rows = 3, ...props }: TextareaProps) {
  const autoId = useId();
  const areaId = id || autoId;

  return (
    <Field id={areaId} label={label} error={error}>
      <textarea
        id={areaId}
        rows={rows}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${areaId}-greska` : undefined}
        className={`${poljeKlase} ${error ? poljeGreska : ''} ${className}`}
        {...props}
      />
    </Field>
  );
}
