import { Search } from 'lucide-react';

interface PretragaProps {
  value: string;
  onChange: (vrijednost: string) => void;
  placeholder?: string;
  /** Naziv polja za čitače ekrana kad nema vidljive oznake. */
  oznaka?: string;
  id?: string;
  className?: string;
}

/** Polje za pretragu u novom stilu: bijelo, visine 40px, tiha ivica. */
export default function Pretraga({ value, onChange, placeholder = 'Pretraži…', oznaka = 'Pretraga', id, className = '' }: PretragaProps) {
  return (
    <div className={`relative ${className}`}>
      <Search size={16} strokeWidth={1.75} className="absolute start-3.5 top-1/2 -translate-y-1/2 text-gray-500 pointer-events-none" aria-hidden="true" />
      <input
        id={id}
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={oznaka}
        className="w-full h-10 ps-10 pe-3 rounded-xl border border-control bg-white text-base md:text-sm text-gray-900 placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-focus focus:border-primary-500 [&::-webkit-search-cancel-button]:appearance-none"
      />
    </div>
  );
}
