import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** Obavezno: sta dugme radi ("Obrisi dokument"), ne naziv ikone. */
  'aria-label': string;
  ton?: 'neutral' | 'danger';
  size?: 'sm' | 'md';
  children: ReactNode;
}

const tonovi = {
  neutral: 'hover:text-gray-700 hover:bg-gray-100',
  danger: 'hover:text-danger hover:bg-red-50',
};

const velicine = {
  sm: 'p-1.5 rounded',
  md: 'p-2 rounded-lg',
};

/** Dugme koje ima samo ikonu. */
export default function IconButton({
  ton = 'neutral',
  size = 'md',
  type = 'button',
  className = '',
  children,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center text-gray-500 transition-colors
        focus:outline-none focus-visible:ring-2 focus-visible:ring-focus
        disabled:opacity-30 disabled:cursor-not-allowed
        ${velicine[size]} ${tonovi[ton]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
