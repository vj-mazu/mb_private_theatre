'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Input, cn } from '@/components/ui';
import { parseTypedTime, to12h } from '@/lib/booking-rules';

/** Every 15 minutes from 6:00 AM to 1:00 AM, as the list to scroll through. */
const OPTIONS = (() => {
  const out: { label: string; value: string }[] = [];
  for (let m = 6 * 60; m <= 25 * 60; m += 15) {
    const value = `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    out.push({ label: to12h(value), value });
  }
  return out;
})();

/**
 * A time that can be typed ("9:30 pm", "21:30", "930p") or picked from a scrollable dropdown list.
 * Unlike a browser <datalist>, clicking the box or arrow always shows the full list of times.
 * `value` and `onChange` use "HH:MM" (24 h), or '' while the typed time is not complete or not valid.
 */
export function TimeField({ value, onChange }: { value: string; onChange: (hhmm: string) => void }) {
  const shown = value ? to12h(value) : '';
  const [text, setText] = useState(shown);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const wrapRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Sync only when the external value changes while closed (never wipe validation errors on blur/Enter).
  const prevShownRef = useRef(shown);
  useEffect(() => {
    if (prevShownRef.current !== shown) {
      prevShownRef.current = shown;
      if (!open) { setText(shown); setError(''); }
    }
  }, [shown, open]);

  // Close dropdown on outside click / tap.
  useEffect(() => {
    if (!open) return;
    function onDown(e: PointerEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // Scroll the selected time into view when opened.
  useEffect(() => {
    if (!open || !value || !listRef.current) return;
    const active = listRef.current.querySelector<HTMLElement>('[data-selected="true"]');
    if (active) active.scrollIntoView({ block: 'center' });
  }, [open, value]);

  function typed(next: string) {
    setText(next);
    if (!next.trim()) { setError(''); return onChange(''); }
    const r = parseTypedTime(next);
    if (r.ok) { setError(''); onChange(r.value); } else onChange('');
  }

  function finish() {
    if (!text.trim()) { setError(''); return onChange(''); }
    const r = parseTypedTime(text);
    if (r.ok) { setText(to12h(r.value)); setError(''); onChange(r.value); } else { setError(r.error); onChange(''); }
  }

  function pick(opt: { label: string; value: string }) {
    setText(opt.label);
    setError('');
    setOpen(false);
    onChange(opt.value);
  }

  return (
    <div ref={wrapRef} className="relative">
      <div className="relative">
        <Input
          type="text"
          inputMode="text"
          autoComplete="off"
          value={text}
          placeholder="e.g. 9:30 AM or 21:30"
          className="pr-9"
          onFocus={() => setOpen(true)}
          onChange={(e) => { setOpen(true); typed(e.target.value); }}
          onBlur={() => { setTimeout(() => { if (wrapRef.current && !wrapRef.current.contains(document.activeElement)) { setOpen(false); finish(); } }, 120); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); setOpen(false); finish(); }
            if (e.key === 'Escape') { setOpen(false); }
          }}
        />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Choose time"
          onMouseDown={(e) => { e.preventDefault(); setOpen((v) => !v); }}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-1 text-navy-soft transition hover:bg-cream-deep hover:text-navy"
        >
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </button>
      </div>

      {open && (
        <ul
          ref={listRef}
          role="listbox"
          className="absolute z-40 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border border-line bg-cream-card p-1 shadow-lift"
        >
          {OPTIONS.map((opt) => {
            const selected = opt.value === value;
            return (
              <li key={opt.value} role="option" aria-selected={selected} data-selected={selected}>
                <button
                  type="button"
                  onMouseDown={(e) => { e.preventDefault(); pick(opt); }}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm transition',
                    selected ? 'bg-navy font-semibold text-cream' : 'text-navy hover:bg-cream-deep'
                  )}
                >
                  <span>{opt.label}</span>
                  <span className={cn('text-xs tabular-nums', selected ? 'text-cream/80' : 'text-navy-faint')}>{opt.value}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {error && <p className="mt-1 text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}
