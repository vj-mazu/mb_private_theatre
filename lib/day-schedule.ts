import { CUSTOM_BASE_MINUTES, MAX_EXTRA_HOURS, SHORT_SLOT_MINUTES, isShortLength, slotSpan } from './booking-rules';

/** Gap kept after a booking that runs past its scheduled end (extra hours or shifted slot). */
export const GAP_MIN = 15;

export const minToTime = (m: number) => {
  const x = ((m % 1440) + 1440) % 1440;
  return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`;
};

/** 13:05 -> "1:05 PM" (minutes may run past midnight). */
export const time12 = (m: number) => { const x = ((m % 1440) + 1440) % 1440; const h = Math.floor(x / 60); return `${h % 12 || 12}:${String(x % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

export interface DaySlot {
  id: number;
  theatreId: number;
  /** Effective times in minutes from midnight of the booking date (may exceed 1440 after midnight). */
  start: number;
  end: number;
  status: 'open' | 'booked' | 'blocked' | 'unavailable';
  shifted: boolean;
  /** 1½ hours or less: a fixed short slot, or one squeezed by an earlier booking's extra hours. Packages cost less. */
  short: boolean;
  maxExtra: number;
  bookingId?: number;
}

export interface Occ { start: number; end: number; bookingId?: number; kind: 'booking' | 'block' }

/**
 * Builds the day's schedule for one theatre.
 * - Slots follow the configured timetable (its own gaps).
 * - When a booking runs past its scheduled end (extra hours), the following free slots move later
 *   to start GAP_MIN after it, cascading. The last slot of the day never moves.
 * - A moved slot that no longer fits before the next booked/blocked slot (or the fixed last slot) is offered as a short
 *   slot (SHORT_SLOT_MINUTES) in the time left, keeping GAP_MIN on both sides; if not even the shortest fits, it is unavailable.
 * - A free slot can take extra hours only while it ends GAP_MIN before the next booked/blocked time.
 * - The last slot of the day (closing time) takes no extra hours.
 * - `extras` are custom-timed bookings that share a usual slot with another booking (e.g. two 1-hour custom bookings inside one 2-hour slot).
 *   They are fixed obstacles: a slot that starts inside one is moved after it (+GAP_MIN), a slot that runs into one is cut short.
 */
export function buildDay(slots: { id: number; start_time: string; end_time: string }[], bookings: Map<number, Occ>, blocks: { slotId: number | null }[], theatreId: number, extras: Occ[] = []): DaySlot[] {
  const ordered = slots.map((s) => ({ ...s, span: slotSpan(s.start_time, s.end_time, 0) })).sort((a, b) => a.span.start - b.span.start);
  const wholeDay = blocks.some((b) => b.slotId === null);
  const blockedIds = new Set(blocks.filter((b) => b.slotId !== null).map((b) => b.slotId));

  // Fixed obstacles in time order: bookings (actual times incl. extra hours) and blocked slots.
  const fixed: Occ[] = [];
  for (const s of ordered) {
    const b = bookings.get(s.id);
    if (b) fixed.push(b);
    else if (blockedIds.has(s.id)) fixed.push({ ...s.span, kind: 'block' });
  }
  fixed.push(...extras);
  // Obstacles that already pushed the slot being built to a later start are behind it, not ahead.
  let behind: Occ[] = [];
  const nextFixedStart = (after: number) => Math.min(...fixed.filter((f) => f.start >= after && !behind.includes(f)).map((f) => f.start), Infinity);

  const out: DaySlot[] = [];
  let carry = -Infinity; // earliest start for the next free slot
  ordered.forEach((s, idx) => {
    const isLast = idx === ordered.length - 1;
    const duration = s.span.end - s.span.start;
    const booking = bookings.get(s.id);

    if (booking) {
      out.push({ id: s.id, theatreId, start: booking.start, end: booking.end, status: 'booked', shifted: booking.start !== s.span.start, short: false, maxExtra: 0, bookingId: booking.bookingId });
      carry = booking.end > s.span.end ? booking.end + GAP_MIN : -Infinity;
      return;
    }
    if (wholeDay || blockedIds.has(s.id)) {
      out.push({ id: s.id, theatreId, start: s.span.start, end: s.span.end, status: 'blocked', shifted: false, short: false, maxExtra: 0 });
      carry = -Infinity;
      return;
    }

    let start = Math.max(s.span.start, carry);
    behind = [];
    for (let again = true; again;) {
      again = false;
      for (const e of extras) {
        if (!behind.includes(e) && e.start <= start && e.end + GAP_MIN > start) { start = e.end + GAP_MIN; behind.push(e); again = true; }
      }
    }
    const end = start + duration;
    const shifted = start > s.span.start;
    // Next thing this slot must finish before (+gap): next booked/blocked time, or the fixed last slot.
    const lastSlot = ordered[ordered.length - 1];
    let limit = nextFixedStart(s.span.start + 1);
    if (!isLast && !bookings.has(lastSlot.id) && !blockedIds.has(lastSlot.id)) limit = Math.min(limit, lastSlot.span.start);

    // A slot that was not moved only has to clear real bookings/blocks (a custom-timed booking can start inside it);
    // a moved one must also stay clear of the fixed last slot.
    const capNow = shifted ? limit : nextFixedStart(s.span.start + 1);
    if ((isLast && shifted) || end + GAP_MIN > capNow) {
      // The last slot must still end by its normal time (closing); any other slot GAP_MIN before what comes next.
      const room = Math.min(isLast ? s.span.end : Infinity, capNow - GAP_MIN) - start;
      const len = SHORT_SLOT_MINUTES.find((m) => m < duration && m <= room);
      if (len) {
        out.push({ id: s.id, theatreId, start, end: start + len, status: 'open', shifted, short: true, maxExtra: 0 });
        carry = start + len + GAP_MIN;
        return;
      }
      out.push({ id: s.id, theatreId, start, end, status: 'unavailable', shifted, short: false, maxExtra: 0 });
      return; // carry unchanged: the next slot still has to clear the earlier booking
    }

    // Extra hours: only blocked by real bookings/blocks (free slots after it simply move).
    const hardLimit = nextFixedStart(s.span.start + 1);
    let maxExtra = 0;
    // The last slot of the day ends at closing time (1 AM), so it never takes extra hours.
    for (let h = 1; h <= MAX_EXTRA_HOURS && !isLast; h++) {
      if (end + h * 60 + GAP_MIN > hardLimit) break;
      maxExtra = h;
    }
    out.push({ id: s.id, theatreId, start, end, status: 'open', shifted, short: isShortLength(duration), maxExtra });
    carry = shifted ? end + GAP_MIN : -Infinity;
  });
  return out;
}

/** The shortest custom time the team can book (minutes). */
export const CUSTOM_MIN_MINUTES = 60;

type Span = { start: number; end: number };

export type CustomPlan =
  | { ok: true; slotId: number; start: number; end: number; short: boolean }
  | { ok: false; error: string };

/**
 * Checks a team-chosen start/end ("HH:MM") against the day and picks the timetable slot the booking is filed under.
 * - at least CUSTOM_MIN_MINUTES long, and over by this room's closing time (the end of its last slot);
 * - GAP_MIN clear of every other booking (extra hours included) and every blocked slot;
 * - it must overlap one of the room's usual slots: the free one whose usual start is closest to the chosen start
 *   (earlier one on a tie) carries the booking. The other slots it touches are cut short or closed by buildDay,
 *   and the free time on either side is re-split into 1½ h / 1 h slots with GAP_MIN between them.
 * `bookings` / `blocks` are the other bookings (their stored spans) and blocked slots of that room on that date.
 */
export function planCustomTime(
  slots: { id: number; start_time: string; end_time: string }[],
  bookings: { slotId: number; start: number; end: number; custom?: boolean }[],
  blocks: { slotId: number | null }[],
  startHHMM: string, endHHMM: string,
): CustomPlan {
  if (!/^\d{1,2}:\d{2}$/.test(startHHMM || '') || !/^\d{1,2}:\d{2}$/.test(endHHMM || '')) return { ok: false, error: 'Choose the start and end time' };
  const span = slotSpan(startHHMM, endHHMM, 0);
  const minutes = span.end - span.start;
  if (minutes < CUSTOM_MIN_MINUTES) return { ok: false, error: `A custom time must be at least ${CUSTOM_MIN_MINUTES} minutes` };
  const longest = CUSTOM_BASE_MINUTES + MAX_EXTRA_HOURS * 60;
  if (minutes > longest) return { ok: false, error: `A custom time can be at most ${longest / 60} hours (${CUSTOM_BASE_MINUTES / 60} hours plus ${MAX_EXTRA_HOURS} extra)` };
  if (!slots.length) return { ok: false, error: 'This room has no time slots' };
  const spans = slots.map((s) => ({ ...s, span: slotSpan(s.start_time, s.end_time, 0) }));
  const closing = Math.max(...spans.map((s) => s.span.end));
  if (span.end > closing) return { ok: false, error: `This room closes at ${time12(closing)}. The custom time must end by then.` };
  if (blocks.some((b) => b.slotId === null)) return { ok: false, error: 'This day is blocked by the venue' };

  const busy = [
    ...bookings.map((b) => ({ start: b.start, end: b.end, what: 'another booking' })),
    ...spans.filter((s) => blocks.some((b) => b.slotId === s.id)).map((s) => ({ ...s.span, what: 'a blocked slot' })),
  ];
  const clash = busy.find((b) => b.start < span.end + GAP_MIN && b.end + GAP_MIN > span.start);
  if (clash) return { ok: false, error: `This time touches ${clash.what} (${time12(clash.start)} – ${time12(clash.end)}). Keep ${GAP_MIN} minutes between bookings.` };

  const taken = new Set(bookings.map((b) => b.slotId));
  const byCloseness = (a: { span: Span }, b: { span: Span }) => Math.abs(a.span.start - span.start) - Math.abs(b.span.start - span.start) || a.span.start - b.span.start;
  const touched = spans.filter((s) => s.span.start < span.end && s.span.end > span.start);
  // A free usual slot carries the booking. When the slots it touches already carry custom times (two short custom bookings
  // inside one long slot), it is filed under the closest of those and the day schedule treats it as an extra obstacle.
  const carriers = touched.filter((s) => !taken.has(s.id)).sort(byCloseness);
  const shared = touched.filter((s) => taken.has(s.id) && bookings.filter((b) => b.slotId === s.id).every((b) => b.custom)).sort(byCloseness);
  const pick = carriers[0] || shared[0];
  if (!pick) return { ok: false, error: "Choose a time that overlaps one of this room's usual slots" };
  return { ok: true, slotId: pick.id, start: span.start, end: span.end, short: isShortLength(minutes) };
}
