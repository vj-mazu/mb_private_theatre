import { z } from 'zod';
import { checkCustomTime } from '@/lib/server/occupancy';
import { ok, route, requireStaff } from '@/lib/server/api';
import { durationLabel, slotLabel } from '@/lib/booking-rules';

export const dynamic = 'force-dynamic';

const schema = z.object({
  theatre: z.coerce.number().int().positive(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  start: z.string().regex(/^\d{1,2}:\d{2}$/),
  end: z.string().regex(/^\d{1,2}:\d{2}$/),
  exclude: z.coerce.number().int().optional(),
});

/** The booking form's live check of a custom start/end: is it free, 15 minutes clear of other bookings and inside closing time? */
export const GET = route(async (req: Request) => {
  await requireStaff();
  const p = schema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const r = await checkCustomTime(p.theatre, p.date, p.start, p.end, p.exclude ?? 0);
  return ok(r.ok
    ? { ok: true, start: r.start, end: r.end, short: r.short, label: slotLabel(r.start, r.end), length: durationLabel(r.start, r.end) }
    : { ok: false, error: r.error });
});
