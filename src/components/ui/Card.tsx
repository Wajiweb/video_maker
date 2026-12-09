import type { ReactNode } from 'react';

interface CardProps {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}

export function Card({ children, className = '', as: Tag = 'section' }: CardProps) {
  return (
    <Tag className={`rounded-md border border-line bg-surface-2 p-4 sm:p-5 ${className}`.trim()}>
      {children}
    </Tag>
  );
}
