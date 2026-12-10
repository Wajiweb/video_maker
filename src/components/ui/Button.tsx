import type { ButtonHTMLAttributes, ReactNode } from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'tertiary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary: 'border-brand bg-brand text-on-brand hover:bg-brand-hi',
  secondary: 'border-line-strong bg-surface-3 text-fg hover:bg-surface-4',
  tertiary: 'border-line bg-surface-2 text-fg-2 hover:bg-surface-4 hover:text-fg',
  ghost: 'border-transparent bg-transparent text-fg-2 hover:bg-surface-3 hover:text-fg',
  danger: 'border-err/45 bg-err text-on-brand hover:bg-err/85',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'px-2.5 py-1.5 text-xs max-sm:min-h-10',
  md: 'px-3.5 py-2 text-sm max-sm:min-h-11',
  lg: 'px-5 py-2.5 text-sm max-sm:min-h-11',
};

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  children?: ReactNode;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-2 rounded-sm border font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...rest}
    >
      {children}
    </button>
  );
}
