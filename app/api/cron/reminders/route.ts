import { q } from '@/lib/server/db';
import { getBooking } from '@/lib/server/bookings';
import { sendWhatsApp } from '@/lib/server/whatsapp';
import { addDays, todayIST } from '@/lib/booking-rules';
import { ok, route } from '@/lib/server/api';
import { requireCron } from '@/lib/server/cron';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Automatic reminder, run every evening at 8:30 PM India time (Vercel cron, or the server's crontab on Hostinger):
 * every confirmed booking for tomorrow gets the reminder once. Off until CRON_SECRET is set.
 */
export const GET = route(async (req: Request) => {
  requireCron(req, 'Automatic reminders');

  const tomorrow = addDays(todayIST(), 1);
  // A booking that already got a reminder in the last 20 hours is skipped, so a second run never sends twice.
  const rows = await q<{ id: number }>(
    `SELECT b.id FROM bookings b
     WHERE b.booking_date = $1 AND b.status = 'confirmed' AND NOT b.is_deleted
       AND NOT EXISTS (SELECT 1 FROM whatsapp_messages w WHERE w.booking_id = b.id AND w.kind = 'reminder'
                       AND w.status = 'sent' AND w.created_at > now() - interval '20 hours')
     ORDER BY b.slot_start NULLS LAST, b.id`, [tomorrow]);

  let sent = 0, failed = 0;
  for (const { id } of rows) {
    const b = await getBooking({ id });
    if (!b) continue;
    const r = await sendWhatsApp({ to: b.whatsapp || b.phone, kind: 'reminder', booking: b });
    if (r.status === 'sent') sent++; else failed++;
  }
  return ok({ date: tomorrow, bookings: rows.length, sent, failed });
});
