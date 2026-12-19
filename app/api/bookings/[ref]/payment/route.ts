import { one } from '@/lib/server/db';
import { getBooking, recordEvent, releaseExpiredHolds } from '@/lib/server/bookings';
import { saveUpload } from '@/lib/server/files';
import { sendWhatsApp, teamNumber } from '@/lib/server/whatsapp';
import { ok, route, HttpError } from '@/lib/server/api';
import { rateLimit } from '@/lib/server/rate-limit';
import { ticketKeyOk } from '@/lib/server/ticket-key';

/** Customer uploads the advance-payment screenshot; booking moves to "verify payment". */
export const POST = route(async (req: Request, { params }: { params: { ref: string } }) => {
  rateLimit(req, 'payment-upload', 6, 60_000);
  if (!ticketKeyOk(params.ref, new URL(req.url).searchParams.get('k'))) throw new HttpError(404, 'Booking not found');
  await releaseExpiredHolds();
  const booking = await getBooking({ ref: params.ref.toUpperCase() });
  if (!booking || booking.is_deleted) throw new HttpError(404, 'Booking not found');
  if (booking.status === 'cancelled') throw new HttpError(410, 'This booking hold has expired. Please book again.');
  if (!['awaiting_payment', 'payment_review'].includes(booking.status)) throw new HttpError(409, 'Payment is already verified for this booking');

  const url = await saveUpload(await req.formData(), 'screenshot', { maxSide: 1600, quality: 85 });
  // The old status is read under a row lock, so two quick uploads can't both count as the first one.
  const updated = await one<{ was: string }>(
    `UPDATE bookings b SET payment_screenshot=$2, status='payment_review', hold_expires_at=NULL, updated_at=now()
     FROM (SELECT id, status FROM bookings WHERE id=$1 FOR UPDATE) old
     WHERE b.id=old.id AND old.status IN ('awaiting_payment','payment_review') RETURNING old.status AS was`, [booking.id, url]);
  if (!updated) throw new HttpError(409, 'This booking can no longer accept a payment screenshot');
  // The guest is told once that the booking is pending (the confirmation follows when staff approve it),
  // and the venue is alerted to verify. A replaced screenshot only alerts the venue.
  const [, fresh] = await Promise.all([
    recordEvent(booking.id, 'customer', 'payment_uploaded', { screenshot: url }),
    getBooking({ id: booking.id }),
  ]);
  if (fresh) {
    const team = await teamNumber({ phone: fresh.branch_phone });
    await Promise.all([
      updated.was === 'awaiting_payment' ? sendWhatsApp({ to: fresh.whatsapp || fresh.phone, kind: 'received', booking: fresh }) : null,
      team ? sendWhatsApp({ to: team, kind: 'admin_alert', booking: fresh }) : null,
    ]);
  }
  return ok({ status: 'payment_review' });
});
