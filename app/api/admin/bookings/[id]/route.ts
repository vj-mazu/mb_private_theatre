import { z } from 'zod';
import { one, q, tx } from '@/lib/server/db';
import { addPayments, changePayment, bookingToInput, getBooking, recordEvent, setStatus, updateBooking } from '@/lib/server/bookings';
import { getSettings } from '@/lib/server/catalog';
import { ticketPath } from '@/lib/server/ticket-key';
import { composeText, sendConfirmation, sendWhatsApp, sendWithAdminCopy, waLink, type MessageKind } from '@/lib/server/whatsapp';
import { ok, route, requireStaff, HttpError } from '@/lib/server/api';
import type { Session } from '@/lib/server/auth';

export const dynamic = 'force-dynamic';
type Ctx = { params: { id: string } };

function parseId(id: string) {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, 'Invalid booking id');
  return n;
}

async function load(id: string, s: Session) {
  const b = await getBooking({ id: parseId(id) });
  if (!b) throw new HttpError(404, 'Booking not found');
  if (s.role === 'staff' && s.branch_id && b.branch_id !== s.branch_id) throw new HttpError(403, 'This booking belongs to another branch');
  return b;
}

export const GET = route(async (_req: Request, { params }: Ctx) => {
  const s = await requireStaff();
  const b = await load(params.id, s);
  const [payments, events, messages] = await Promise.all([
    q('SELECT * FROM payments WHERE booking_id=$1 ORDER BY created_at', [b.id]),
    q('SELECT * FROM booking_events WHERE booking_id=$1 ORDER BY created_at DESC', [b.id]),
    q('SELECT id, kind, status, error, created_at FROM whatsapp_messages WHERE booking_id=$1 ORDER BY created_at DESC', [b.id]),
  ]);
  return ok({ booking: b, ticketPath: ticketPath(b.ref), input: bookingToInput(b), payments, events, messages, waLink: waLink(b.whatsapp || b.phone, composeText('confirmation', b)), role: s.role, advanceDefault: (await getSettings()).payment.advance_amount });
});

/** Full edit (also used for reschedule). */
export const PUT = route(async (req: Request, { params }: Ctx) => {
  const s = await requireStaff();
  await load(params.id, s);
  const row = await updateBooking(Number(params.id), await req.json(), { kind: 'staff', name: s.name, role: s.role, branch_id: s.branch_id });
  return ok(row);
});

const actionSchema = z.discriminatedUnion('action', [
  // "upi" + "cash" give the amount paid each way (a split payment is two payments); "advance"/"amount" + "method" is the older single form.
  z.object({ action: z.literal('confirm'), advance: z.coerce.number().int().min(0).optional(), method: z.enum(['upi', 'cash']).optional(),
    upi: z.coerce.number().int().min(0).optional(), cash: z.coerce.number().int().min(0).optional(), note: z.string().optional().default('') }),
  z.object({ action: z.literal('payment'), amount: z.coerce.number().int().positive().optional(), method: z.enum(['upi', 'cash']).optional(),
    upi: z.coerce.number().int().min(0).optional(), cash: z.coerce.number().int().min(0).optional(), note: z.string().optional().default('') }),
  z.object({ action: z.literal('payment_edit'), payment_id: z.coerce.number().int().positive(), amount: z.coerce.number().int().positive(), method: z.enum(['upi', 'cash']), note: z.string().optional().default('') }),
  z.object({ action: z.literal('payment_delete'), payment_id: z.coerce.number().int().positive() }),
  z.object({
    action: z.literal('close'),
    package_id: z.coerce.number().int().positive().nullable().optional(),
    guests: z.coerce.number().int().min(1).max(500).optional(), // staff: no room limit (large groups)
    extra_hours: z.coerce.number().int().min(0).max(2).optional(),
    addons: z.array(z.object({ addon_id: z.coerce.number().int(), qty: z.coerce.number().int().min(1).max(20) })).max(40),
    custom_items: z.array(z.object({ name: z.string().min(1).max(80), price: z.coerce.number().int().min(0).max(1000000), qty: z.coerce.number().int().min(1).max(50) })).max(30),
    discount: z.coerce.number().int().min(0),
    final_amount: z.coerce.number().int().min(0).optional().default(0),
    method: z.enum(['upi', 'cash']).optional().default('upi'),
    final_upi: z.coerce.number().int().min(0).optional(),
    final_cash: z.coerce.number().int().min(0).optional(),
    notes: z.string().optional(),
  }),
  z.object({ action: z.literal('cancel'), reason: z.string().trim().min(2, 'Enter a reason'), refund: z.coerce.number().int().min(0).default(0), refund_method: z.enum(['upi', 'cash']).default('upi') }),
  z.object({ action: z.literal('reopen') }),
  z.object({ action: z.literal('delete') }),
  z.object({ action: z.literal('restore') }),
  z.object({ action: z.literal('whatsapp'), kind: z.enum(['confirmation', 'reminder', 'reschedule', 'cancellation', 'completed', 'custom']), text: z.string().optional() }),
]);

export const POST = route(async (req: Request, { params }: Ctx) => {
  const s = await requireStaff();
  const b = await load(params.id, s);
  const body = actionSchema.parse(await req.json());
  const staffActor = { kind: 'staff' as const, name: s.name, role: s.role, branch_id: s.branch_id };

  switch (body.action) {
    case 'confirm': {
      const defaultAdv = (await getSettings()).payment.advance_amount;
      await tx(async (c) => {
        const locked = await one<any>('SELECT id, status, amount_paid FROM bookings WHERE id=$1 FOR UPDATE', [b.id], c);
        if (!locked || !['awaiting_payment', 'payment_review'].includes(locked.status)) {
          throw new HttpError(409, 'Booking is already confirmed');
        }
        // The advance, one payment per way it was paid. Nothing given = the usual advance, by UPI (a verified website screenshot).
        const split = body.upi !== undefined || body.cash !== undefined;
        const parts = split ? [{ method: 'upi', amount: body.upi || 0 }, { method: 'cash', amount: body.cash || 0 }]
          : [{ method: body.method ?? 'upi', amount: body.advance ?? defaultAdv }];
        const note = !split && body.advance === undefined ? 'Advance (verified screenshot)' : (body.note || 'Advance received');
        const advance = parts.reduce((a, x) => a + Math.round(x.amount), 0);
        if (advance > 0 && locked.amount_paid === 0) {
          for (const x of parts) {
            if (x.amount > 0) {
              await q("INSERT INTO payments (booking_id, amount, method, note, recorded_by, kind) VALUES ($1,$2,$3,$4,$5,'advance')",
                [b.id, Math.round(x.amount), x.method, note, s.name], c);
            }
          }
          await q('UPDATE bookings SET amount_paid = amount_paid + $2, updated_at=now() WHERE id=$1', [b.id, advance], c);
        }
        await q("UPDATE bookings SET status='confirmed', updated_at=now(), hold_expires_at=NULL WHERE id=$1", [b.id], c);
      });
      // The history entry and the booking lookup do not depend on each other, so they run together.
      const [, fresh] = await Promise.all([recordEvent(b.id, s.name, 'status_confirmed', {}), getBooking({ id: b.id })]);
      const wa = await sendConfirmation(fresh);
      return ok({ whatsapp: wa.status });
    }
    case 'payment':
      // An unpaid website hold is cancelled automatically when its time runs out, so money is only recorded once it is confirmed.
      if (b.status === 'awaiting_payment') throw new HttpError(409, 'Press "Advance received" first: this booking is not confirmed yet');
      if (b.status === 'cancelled') throw new HttpError(409, 'Cancelled bookings cannot take a payment');
      await addPayments(b.id, body.upi !== undefined || body.cash !== undefined
        ? [{ method: 'upi', amount: body.upi || 0 }, { method: 'cash', amount: body.cash || 0 }]
        : [{ method: body.method ?? 'upi', amount: body.amount ?? 0 }], body.note, s.name);
      return ok();
    case 'payment_edit':
      if (s.role !== 'admin') throw new HttpError(403, 'Only admins can correct a payment');
      await changePayment(b.id, body.payment_id, { amount: body.amount, method: body.method, note: body.note }, s.name);
      return ok();
    case 'payment_delete':
      if (s.role !== 'admin') throw new HttpError(403, 'Only admins can delete a payment');
      await changePayment(b.id, body.payment_id, null, s.name);
      return ok();
    case 'close': {
      await tx(async (c) => {
        const locked = await one<any>('SELECT status FROM bookings WHERE id=$1 FOR UPDATE', [b.id], c);
        if (!locked) throw new HttpError(404, 'Booking not found');
        if (locked.status === 'completed') throw new HttpError(409, 'Booking is already completed');
        if (locked.status === 'cancelled') throw new HttpError(409, 'Cancelled bookings cannot be completed');
      });
      const base = bookingToInput(b);
      const input = {
        ...base, addons: body.addons, custom_items: body.custom_items, discount: body.discount, notes: body.notes ?? base.notes,
        package_id: body.package_id === undefined ? base.package_id : body.package_id, guests: body.guests ?? base.guests,
        extra_hours: b.custom_time ? 0 : body.extra_hours ?? base.extra_hours, // a custom time bills its own extra hours from its start/end
      };
      await updateBooking(b.id, input, staffActor);
      // The final payment, one per way it was paid (half UPI, half cash = two payments).
      const finalParts = body.final_upi !== undefined || body.final_cash !== undefined
        ? [{ method: 'upi', amount: body.final_upi || 0 }, { method: 'cash', amount: body.final_cash || 0 }]
        : [{ method: body.method, amount: body.final_amount }];
      if (finalParts.some((x) => x.amount > 0)) await addPayments(b.id, finalParts, 'Final payment on completion', s.name, 'final');
      await setStatus(b.id, 'completed', s.name);
      // The final bill: everything added on the day, the discount, the total and what was paid.
      const done = await getBooking({ id: b.id });
      const wa = await sendWithAdminCopy('completed', done);
      return ok({ whatsapp: wa.status });
    }
    case 'cancel': {
      if (b.status === 'cancelled') throw new HttpError(409, 'Booking is already cancelled');
      if (body.refund > b.amount_paid) throw new HttpError(400, 'Refund cannot be more than the amount paid');
      await setStatus(b.id, 'cancelled', s.name, { reason: body.reason, refund: body.refund, refund_method: body.refund_method });
      const fresh = await getBooking({ id: b.id });
      await sendWhatsApp({ to: fresh.whatsapp || fresh.phone, kind: 'cancellation', booking: fresh });
      return ok();
    }
    case 'reopen':
      if (b.status !== 'completed') throw new HttpError(409, 'Only completed bookings can be reopened');
      await setStatus(b.id, 'confirmed', s.name);
      return ok();
    case 'delete':
      if (s.role !== 'admin') throw new HttpError(403, 'Only admins can delete bookings');
      await tx(async (c) => {
        const locked = await one<any>('SELECT status, coupon_code FROM bookings WHERE id=$1 FOR UPDATE', [b.id], c);
        await q("UPDATE bookings SET is_deleted=true, status=CASE WHEN status IN ('awaiting_payment','payment_review','confirmed') THEN 'cancelled' ELSE status END, updated_at=now() WHERE id=$1", [b.id], c);
        if (locked && ['awaiting_payment', 'payment_review', 'confirmed'].includes(locked.status) && locked.coupon_code) {
          await q('UPDATE coupons SET used_count = GREATEST(0, used_count - 1) WHERE code=$1', [locked.coupon_code], c);
        }
      });
      await recordEvent(b.id, s.name, 'deleted');
      return ok();
    case 'restore':
      if (s.role !== 'admin') throw new HttpError(403, 'Only admins can restore bookings');
      await q('UPDATE bookings SET is_deleted=false, updated_at=now() WHERE id=$1', [b.id]);
      await recordEvent(b.id, s.name, 'restored');
      return ok();
    case 'whatsapp': {
      const res = await sendWhatsApp({ to: b.whatsapp || b.phone, kind: body.kind as MessageKind, booking: b, text: body.kind === 'custom' ? body.text : undefined });
      return ok(res);
    }
  }
});
