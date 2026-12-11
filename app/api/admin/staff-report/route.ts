import { z } from 'zod';
import { isRealDate } from '@/lib/booking-rules';
import { q } from '@/lib/server/db';
import { ok, route, requireStaff } from '@/lib/server/api';

export const dynamic = 'force-dynamic';

const schema = z.object({
  from: z.string().refine(isRealDate, 'Choose a valid date'),
  to: z.string().refine(isRealDate, 'Choose a valid date'),
  by: z.enum(['day', 'month']).default('day'),
});

/**
 * Bookings made per person per day or month (India time, by the day the booking was entered).
 * Cancelled, deleted and unpaid website holds are left out. Website guests appear as "customer".
 */
export const GET = route(async (req: Request) => {
  await requireStaff('admin');
  const p = schema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const fmt = p.by === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD';
  const rows = await q<{ period: string; staff: string; bookings: number; amount: number }>(
    `SELECT to_char((bk.created_at AT TIME ZONE 'Asia/Kolkata')::date, '${fmt}') AS period, bk.created_by AS staff,
            count(*)::int AS bookings, COALESCE(sum(bk.total), 0)::int AS amount
     FROM bookings bk
     WHERE NOT bk.is_deleted AND bk.status NOT IN ('cancelled', 'awaiting_payment')
       AND (bk.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date
     GROUP BY 1, 2 ORDER BY 1 DESC, 2`, [p.from, p.to]);
  return ok({ rows });
});
