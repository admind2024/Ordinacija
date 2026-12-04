import type { ButtonHTMLAttributes, ReactNode } from 'react';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'dangerQuiet' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  children: ReactNode;
  loading?: boolean;
}

const variants = {
  primary: 'bg-primary-700 text-white hover:bg-primary-800 focus-visible:ring-focus',
  secondary: 'bg-white text-gray-900 border border-border hover:bg-gray-50 focus-visible:ring-focus',
  danger: 'bg-red-600 text-white hover:bg-red-700 focus-visible:ring-red-500',
  // Opasna radnja koja nije glavna na ekranu: tiho dugme sa crvenim tekstom.
  dangerQuiet: 'bg-white text-danger-ink border border-border hover:bg-danger-surface focus-visible:ring-red-500',
  ghost: 'text-gray-600 hover:bg-gray-100 focus-visible:ring-gray-500',
};

const sizes = {
  sm: 'min-h-8 px-3 py-1 text-sm rounded-[10px]',
  md: 'min-h-10 px-4 py-2 text-sm rounded-xl',
  lg: 'min-h-12 px-6 py-3 text-base rounded-xl',
};

export default function Button({
  variant = 'primary',
  size = 'md',
  children,
  loading,
  disabled,
  className = '',
  ...props
}: ButtonProps) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 font-medium border border-transparent
        transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2
        disabled:opacity-50 disabled:cursor-not-allowed
        ${variants[variant]} ${sizes[size]} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading && (
        <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
      )}
      {children}
    </button>
  );
}
