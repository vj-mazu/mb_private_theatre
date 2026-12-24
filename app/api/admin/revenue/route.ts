import { z } from 'zod';
import { isRealDate, todayIST } from '@/lib/booking-rules';
import { HttpError, ok, route, requireStaff } from '@/lib/server/api';
import { canSeeRevenue } from '@/lib/server/auth';
import { revenueReport } from '@/lib/server/revenue';

export const dynamic = 'force-dynamic';

const schema = z.object({
  from: z.string().refine(isRealDate, 'Choose a valid date').optional(),
  to: z.string().refine(isRealDate, 'Choose a valid date').optional(),
  branch: z.coerce.number().int().optional(),
});

export const GET = route(async (req: Request) => {
  const s = await requireStaff();
  if (!canSeeRevenue(s.role)) throw new HttpError(403, 'Only admins and managers can see revenue');
  const p = schema.parse(Object.fromEntries(new URL(req.url).searchParams));
  const today = todayIST();
  const isManager = s.role === 'manager';
  // Managers are locked to today's collection only, even if they change the URL dates.
  const from = isManager ? today : (p.from || today);
  const to = isManager ? today : (p.to || today);
  const report = await revenueReport(from, to, p.branch, today);
  if (isManager) {
    return ok({
      role: s.role,
      today,
      totals: report.totals,
      advances: report.advances,
      registered: report.registered,
      received: report.received,
      receivedByBranch: report.receivedByBranch,
      byBranch: report.byBranch,
      expenses: report.expenses,
      net: report.net,
      collected: report.collected,
      netReceived: report.netReceived,
    });
  }
  return ok({ role: s.role, today, ...report });
});
