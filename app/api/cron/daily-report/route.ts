import { addDays, isRealDate, todayIST } from '@/lib/booking-rules';
import { ok, route, HttpError } from '@/lib/server/api';
import { requireCron } from '@/lib/server/cron';
import { reportNumber, sendDailyReport } from '@/lib/server/reports';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Every day at 3:00 AM India time (the day closes at 1 AM): WhatsApp the day before's report to WHATSAPP_REPORT_NUMBER.
 * `?date=YYYY-MM-DD` sends another day (the same message is never sent twice within 20 hours).
 */
export const GET = route(async (req: Request) => {
  requireCron(req, 'Daily reports');
  if (!reportNumber()) throw new HttpError(503, 'Daily reports are off (set WHATSAPP_REPORT_NUMBER)');
  const date = new URL(req.url).searchParams.get('date') || addDays(todayIST(), -1);
  if (!isRealDate(date)) throw new HttpError(400, 'Choose a valid date');
  return ok(await sendDailyReport(date));
});
