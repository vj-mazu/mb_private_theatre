'use client';

import { useEffect, useId, useState } from 'react';
import { Input } from '@/components/ui';
import { parseTypedTime, to12h } from '@/lib/booking-rules';

/** Every 15 minutes from 6:00 AM to 1:00 AM, as the list to scroll through. */
const OPTIONS = (() => {
  const out: string[] = [];
  for (let m = 6 * 60; m <= 25 * 60; m += 15) out.push(to12h(`${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`));
  return out;
})();

/**
 * A time that can be typed ("9:30 pm", "21:30", "930p") or picked from a scrolling list (the arrow in the box).
 * `value` and `onChange` use "HH:MM" (24 h), or '' while the typed time is not complete or not valid.
 */
export function TimeField({ value, onChange }: { value: string; onChange: (hhmm: string) => void }) {
  const listId = useId();
  const shown = value ? to12h(value) : '';
  const [text, setText] = useState(shown);
  const [focused, setFocused] = useState(false);
  const [error, setError] = useState('');
  // A value set from outside (an existing booking opening) shows in the box; typing is never overwritten.
  useEffect(() => { if (!focused) { setText(shown); setError(''); } }, [shown, focused]);

  function typed(next: string) {
    setText(next);
    if (!next.trim()) { setError(''); return onChange(''); }
    const r = parseTypedTime(next);
    if (r.ok) { setError(''); onChange(r.value); } else onChange('');
  }
  function finish() {
    setFocused(false);
    if (!text.trim()) { setError(''); return onChange(''); }
    const r = parseTypedTime(text);
    if (r.ok) { setText(to12h(r.value)); setError(''); onChange(r.value); } else { setError(r.error); onChange(''); }
  }

  return (
    <div>
      <Input type="text" inputMode="text" autoComplete="off" list={listId} value={text} placeholder="e.g. 9:30 AM or 21:30"
        onFocus={() => setFocused(true)} onChange={(e) => typed(e.target.value)} onBlur={finish}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); finish(); } }} />
      <datalist id={listId}>{OPTIONS.map((o) => <option key={o} value={o} />)}</datalist>
      {error && <p className="mt-1 text-xs font-semibold text-red-600">{error}</p>}
    </div>
  );
}
