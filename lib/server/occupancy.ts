import 'server-only';
import type { PoolClient } from 'pg';
import { q } from './db';
import { slotSpan } from '../booking-rules';
import { buildDay, minToTime, planCustomTime, type DaySlot, type Occ } from '../day-schedule';

export { GAP_MIN, minToTime } from '../day-schedule';
export type { DaySlot } from '../day-schedule';

// A website hold whose payment time has passed no longer takes its slot, even before the cleanup has cancelled it.
const HOLDS_SLOT = `bk.status <> 'cancelled' AND NOT bk.is_deleted
  AND NOT (bk.status = 'awaiting_payment' AND bk.hold_expires_at IS NOT NULL AND bk.hold_expires_at < now())`;

/** Schedules for these theatres on a date (optionally ignoring one booking, e.g. while rescheduling it). */
export async function daySchedule(theatreIds: number[], date: string, excludeBookingId = 0, ex?: PoolClient): Promise<DaySlot[]> {
  if (!theatreIds.length) return [];
  const [slots, bookings, blocks] = await Promise.all([
    q<any>('SELECT id, theatre_id, start_time, end_time FROM slots WHERE theatre_id = ANY($1::int[]) AND is_active', [theatreIds], ex),
    q<any>(`SELECT bk.id, bk.theatre_id, bk.slot_id, bk.extra_hours, bk.custom_time, bk.slot_start, bk.slot_end, s.start_time, s.end_time
            FROM bookings bk JOIN slots s ON s.id = bk.slot_id
            WHERE bk.booking_date=$1 AND bk.theatre_id = ANY($2::int[]) AND ${HOLDS_SLOT} AND bk.id <> $3`,
      [date, theatreIds, excludeBookingId], ex),
    q<any>('SELECT theatre_id, slot_id FROM slot_blocks WHERE block_date=$1 AND theatre_id = ANY($2::int[])', [date, theatreIds], ex),
  ]);
  return assemble(theatreIds, slots, bookings, blocks);
}

/** Every theatre of a branch on a date, in one database round trip (the booking page's availability). */
export async function branchDaySchedule(branchId: number, date: string, excludeBookingId = 0): Promise<DaySlot[]> {
  const [slots, bookings, blocks] = await Promise.all([
    q<any>(`SELECT s.id, s.theatre_id, s.start_time, s.end_time FROM slots s JOIN theatres t ON t.id = s.theatre_id
            WHERE t.branch_id=$1 AND s.is_active ORDER BY s.theatre_id, s.id`, [branchId]),
    q<any>(`SELECT bk.id, bk.theatre_id, bk.slot_id, bk.extra_hours, bk.custom_time, bk.slot_start, bk.slot_end, s.start_time, s.end_time
            FROM bookings bk JOIN slots s ON s.id = bk.slot_id
            WHERE bk.booking_date=$1 AND bk.theatre_id IN (SELECT id FROM theatres WHERE branch_id=$2) AND ${HOLDS_SLOT} AND bk.id <> $3`, [date, branchId, excludeBookingId]),
    q<any>('SELECT sb.theatre_id, sb.slot_id FROM slot_blocks sb JOIN theatres t ON t.id = sb.theatre_id WHERE sb.block_date=$1 AND t.branch_id=$2', [date, branchId]),
  ]);
  const theatreIds = Array.from(new Set<number>(slots.map((s: any) => s.theatre_id)));
  return assemble(theatreIds, slots, bookings, blocks);
}

function assemble(theatreIds: number[], slots: any[], bookings: any[], blocks: any[]): DaySlot[] {
  return theatreIds.flatMap((tid) => {
    const occ = new Map<number, Occ>();
    const extras: Occ[] = [];
    // A usual slot carries one booking; a second custom-timed booking filed under it (two short custom times in one long slot)
    // is an extra obstacle. A normal booking carries its slot first, then custom ones by start time.
    const mine = bookings.filter((x) => x.theatre_id === tid).map((b) => ({ b, span: slotSpan(b.slot_start || b.start_time, b.slot_end || b.end_time, b.custom_time ? 0 : b.extra_hours) }))
      .sort((x, y) => Number(!!x.b.custom_time) - Number(!!y.b.custom_time) || x.span.start - y.span.start);
    for (const { b, span } of mine) {
      const o: Occ = { ...span, bookingId: b.id, kind: 'booking' };
      if (occ.has(b.slot_id)) extras.push(o); else occ.set(b.slot_id, o);
    }
    return buildDay(slots.filter((s) => s.theatre_id === tid), occ, blocks.filter((b) => b.theatre_id === tid).map((b) => ({ slotId: b.slot_id })), tid, extras);
  });
}

/**
 * Locks the theatre-day, then confirms the slot is open at its current (possibly shifted) time and can take
 * the requested extra hours. Returns the actual HH:MM start/end to store, or an error message.
 */
export async function reserveTime(c: PoolClient, theatreId: number, date: string, slotId: number, extraHours: number, excludeBookingId = 0)
  : Promise<{ ok: true; start: string; end: string; startMin: number; short: boolean } | { ok: false; error: string }> {
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`booking:${theatreId}:${date}`]);
  const day = await daySchedule([theatreId], date, excludeBookingId, c);
  const slot = day.find((s) => s.id === slotId);
  if (!slot) return { ok: false, error: 'Selected time slot is not available' };
  if (slot.status === 'booked') return { ok: false, error: 'This slot was just booked. Please choose another slot.' };
  if (slot.status === 'blocked') return { ok: false, error: 'This slot is blocked by the venue. Please choose another slot.' };
  if (slot.status === 'unavailable') return { ok: false, error: 'This slot is no longer available because an earlier booking was extended. Please choose another slot.' };
  if (extraHours > slot.maxExtra) {
    return { ok: false, error: slot.maxExtra === 0
      ? (slot.short && slot.shifted ? 'Extra time is not possible for this short slot.' : 'Extra time is not possible for this slot: it is the last slot before closing, or the next slot is already booked.')
      : `Only ${slot.maxExtra} extra hour${slot.maxExtra > 1 ? 's are' : ' is'} possible for this slot — the next slot is booked.` };
  }
  return { ok: true, start: minToTime(slot.start), end: minToTime(slot.end), startMin: slot.start, short: slot.short };
}

type CustomTime = { ok: true; slotId: number; start: string; end: string; startMin: number; short: boolean } | { ok: false; error: string };

/** Reads the room's day and checks a custom start/end (see planCustomTime). `ex` = the transaction when reserving. */
async function planCustom(theatreId: number, date: string, start: string, end: string, excludeBookingId: number, ex?: PoolClient): Promise<CustomTime> {
  const [slots, bookings, blocks] = await Promise.all([
    q<any>('SELECT id, start_time, end_time FROM slots WHERE theatre_id=$1 AND is_active', [theatreId], ex),
    q<any>(`SELECT bk.slot_id, bk.extra_hours, bk.custom_time, bk.slot_start, bk.slot_end, s.start_time, s.end_time
            FROM bookings bk JOIN slots s ON s.id = bk.slot_id
            WHERE bk.booking_date=$1 AND bk.theatre_id=$2 AND ${HOLDS_SLOT} AND bk.id <> $3`, [date, theatreId, excludeBookingId], ex),
    q<any>('SELECT slot_id FROM slot_blocks WHERE block_date=$1 AND theatre_id=$2', [date, theatreId], ex),
  ]);
  const plan = planCustomTime(slots,
    bookings.map((b: any) => ({ slotId: b.slot_id, custom: !!b.custom_time, ...slotSpan(b.slot_start || b.start_time, b.slot_end || b.end_time, b.custom_time ? 0 : b.extra_hours) })),
    blocks.map((b: any) => ({ slotId: b.slot_id })), start, end);
  return plan.ok ? { ok: true, slotId: plan.slotId, start: minToTime(plan.start), end: minToTime(plan.end), startMin: plan.start, short: plan.short } : plan;
}

/** Checks a custom time without reserving it (the booking form's live check). */
export const checkCustomTime = (theatreId: number, date: string, start: string, end: string, excludeBookingId = 0) =>
  planCustom(theatreId, date, start, end, excludeBookingId);

/**
 * Locks the theatre-day (same lock as reserveTime, so a custom booking and a normal one never race), then confirms the custom
 * start/end is free. Returns the usual slot the booking is filed under and the HH:MM start/end to store.
 */
export async function reserveCustomTime(c: PoolClient, theatreId: number, date: string, start: string, end: string, excludeBookingId = 0): Promise<CustomTime> {
  await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`booking:${theatreId}:${date}`]);
  return planCustom(theatreId, date, start, end, excludeBookingId, c);
}
