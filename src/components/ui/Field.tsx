import type { ReactNode } from 'react';
import { cn } from 'cn';

interface FieldProps {
  label: string;
  hint?: string;
  htmlFor?: string;
  children: ReactNode;
  className?: string;
}

export function Field({ label, hint, htmlFor, children, className = '' }: FieldProps) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label htmlFor={htmlFor} className="eyebrow text-fg-3">
        {label}
      </label>
      {children}
      {hint ? <p className="text-xs text-fg-3">{hint}</p> : null}
    </div>
  );
}
