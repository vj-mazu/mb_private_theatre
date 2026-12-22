import { addDays, isRealDate, todayIST } from '@/lib/booking-rules';
import { ok, route, HttpError } from '@/lib/server/api';
import { requireCron } from '@/lib/server/cron';
import { reportNumber, sendTomorrowList } from '@/lib/server/reports';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Every day at 10:00 PM India time: WhatsApp tomorrow's bookings, branch by branch, with branch totals, to WHATSAPP_REPORT_NUMBER.
 * `?date=YYYY-MM-DD` sends another day.
 */
export const GET = route(async (req: Request) => {
  requireCron(req, 'Booking lists');
  if (!reportNumber()) throw new HttpError(503, 'Booking lists are off (set WHATSAPP_REPORT_NUMBER)');
  const date = new URL(req.url).searchParams.get('date') || addDays(todayIST(), 1);
  if (!isRealDate(date)) throw new HttpError(400, 'Choose a valid date');
  return ok(await sendTomorrowList(date));
});
