import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { cn } from 'cn';
import { Button as ShadcnButton } from '../shadcn/button';

export type ButtonVariant =
  | 'primary'
  | 'cta'
  | 'secondary'
  | 'tertiary'
  | 'ghost'
  | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'border-brand-hi/50 bg-linear-to-b from-brand-hi to-brand text-on-brand shadow-card hover:brightness-110',
  cta: 'cta hover:brightness-105',
  secondary: 'border-line-strong bg-surface-2 text-fg hover:bg-surface-4',
  tertiary: 'border-line bg-surface-2 text-fg-2 hover:bg-surface-3 hover:text-fg',
  ghost: 'border-transparent bg-transparent text-fg-2 hover:bg-surface-3 hover:text-fg',
  danger: 'border-err/50 bg-err text-on-brand hover:bg-err/90',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'max-sm:min-h-10',
  md: 'max-sm:min-h-11',
  lg: 'max-sm:min-h-11',
};

const SHADCN_SIZE: Record<ButtonSize, 'sm' | 'default' | 'lg'> = {
  sm: 'sm',
  md: 'default',
  lg: 'lg',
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
    <ShadcnButton
      type={type}
      variant="ghost"
      size={SHADCN_SIZE[size]}
      className={cn('press border', VARIANT_CLASSES[variant], SIZE_CLASSES[size], className)}
      {...rest}
    >
      {children}
    </ShadcnButton>
  );
}
