interface SegmentiProps<T extends string | number> {
  opcije: readonly { id: T; label: string; count?: number }[];
  value: T;
  onChange: (id: T) => void;
  /** Naziv grupe za čitače ekrana (npr. „Period”). */
  label: string;
  className?: string;
}

/** Izbor jedne od nekoliko vrijednosti u istom redu (period, vrsta, prikaz). Izgled kao Tabs, ali mijenja filter, ne stranicu. */
export default function Segmenti<T extends string | number>({ opcije, value, onChange, label, className = '' }: SegmentiProps<T>) {
  return (
    <div role="group" aria-label={label} className={`inline-flex max-w-full overflow-x-auto gap-1 bg-border/60 rounded-xl p-1 ${className}`}>
      {opcije.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-8 px-3 text-sm font-medium rounded-md transition-colors whitespace-nowrap
            focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
            ${value === o.id ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-600 hover:text-gray-900'}`}
        >
          {o.label}
          {o.count !== undefined && <span className="ms-1.5 text-xs text-gray-500 tabular-nums">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}
