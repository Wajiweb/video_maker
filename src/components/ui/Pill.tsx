import type { ReactNode } from 'react';

export type PillTone = 'neutral' | 'ok' | 'warn' | 'err' | 'accent';

const TONE_CLASSES: Record<PillTone, string> = {
  neutral: 'border-rule bg-paper-2 text-ink-3',
  ok: 'border-ok/40 bg-ok/10 text-ok',
  warn: 'border-warn/40 bg-warn/10 text-warn',
  err: 'border-err/40 bg-err/10 text-err',
  accent: 'border-accent/40 bg-accent/10 text-accent-ink',
};

interface PillProps {
  tone?: PillTone;
  children: ReactNode;
  className?: string;
}

export function Pill({ tone = 'neutral', children, className = '' }: PillProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-[11px] uppercase tracking-[0.08em] ${TONE_CLASSES[tone]} ${className}`.trim()}
    >
      {children}
    </span>
  );
}
