import type { ReactNode } from 'react';
import { cn } from 'cn';
import { Badge } from '../shadcn/badge';

export type PillTone = 'neutral' | 'ok' | 'warn' | 'err' | 'accent';

const TONE_CLASSES: Record<PillTone, string> = {
  neutral: 'border-line bg-surface-3 text-fg-3',
  ok: 'border-ok/40 bg-ok/10 text-ok',
  warn: 'border-warn/40 bg-warn/10 text-warn',
  err: 'border-err/40 bg-err/10 text-err',
  accent: 'border-brand/40 bg-brand-soft text-brand',
};

interface PillProps {
  tone?: PillTone;
  children: ReactNode;
  className?: string;
}

export function Pill({ tone = 'neutral', children, className = '' }: PillProps) {
  return (
    <Badge
      variant="outline"
      className={cn('eyebrow gap-1.5 rounded-full px-2.5 py-0.5', TONE_CLASSES[tone], className)}
    >
      {children}
    </Badge>
  );
}
