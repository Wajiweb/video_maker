import type { ReactNode } from 'react';
import { cn } from 'cn';

interface CardProps {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}

export function Card({ children, className = '', as: Tag = 'section' }: CardProps) {
  return <Tag className={cn('panel p-4 sm:p-5', className)}>{children}</Tag>;
}
