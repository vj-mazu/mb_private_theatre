'use client';

import { Calendar } from 'lucide-react';
import { cn } from '@/components/ui';

/** "2026-12-08" -> "08/12/2026" */
const shown = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v.split('-').reverse().join('/') : '');

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value'> & { value: string };

/**
 * A date box that always reads DD/MM/YYYY. A plain date input follows the language of the visitor's computer
 * (often MM/DD/YYYY) and a page cannot change that, so the real input lies invisibly on top and only
 * supplies the calendar; the text underneath is ours.
 */
export function DateInput({ className, value, ...rest }: Props) {
  // The caller's own height / width wins; otherwise the box is standard height and fills its column.
  const has = (prefix: string) => (className || '').split(' ').some((c) => c.startsWith(prefix));
  const open = (el: HTMLInputElement) => { try { el.showPicker(); } catch { /* older browsers open it themselves */ } };
  return (
    <span className={cn('relative flex min-w-[9.5rem] items-center justify-between gap-2 rounded-xl border border-line bg-white px-3.5 text-sm text-navy transition-colors focus-within:border-brand-400 focus-within:ring-4 focus-within:ring-brand-100', has('h-') ? '' : 'h-10', has('w-') ? '' : 'w-full', className)}>
      <span className={cn('tabular-nums', !value && 'text-navy-faint')}>{shown(value) || 'DD/MM/YYYY'}</span>
      <Calendar className="h-4 w-4 shrink-0 text-navy-soft" />
      <input type="date" value={value} {...rest}
        onClick={(e) => open(e.currentTarget)}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(e.currentTarget); } }}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
    </span>
  );
}
