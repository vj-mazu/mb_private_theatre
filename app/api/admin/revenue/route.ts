import { z } from 'zod';
import { isRealDate } from '@/lib/booking-rules';
import { HttpError, ok, route, requireStaff } from '@/lib/server/api';
import { canSeeRevenue } from '@/lib/server/auth';
import { revenueReport } from '@/lib/server/revenue';

export const dynamic = 'force-dynamic';

const schema = z.object({
  from: z.string().refine(isRealDate, 'Choose a valid date'),
  to: z.string().refine(isRealDate, 'Choose a valid date'),
  branch: z.coerce.number().int().optional(),
});

export const GET = route(async (req: Request) => {
  const s = await requireStaff();
  if (!canSeeRevenue(s.role)) throw new HttpError(403, 'Only admins and managers can see revenue');
  const p = schema.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await revenueReport(p.from, p.to, p.branch));
});
