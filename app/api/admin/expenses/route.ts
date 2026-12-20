import { z } from 'zod';
import { isRealDate } from '@/lib/booking-rules';
import { ok, route, requireStaff } from '@/lib/server/api';
import { addExpense, listExpenses } from '@/lib/server/expenses';
import { expenseSchema } from './schema';

export const dynamic = 'force-dynamic';

const query = z.object({
  from: z.string().refine(isRealDate, 'Choose a valid date'),
  to: z.string().refine(isRealDate, 'Choose a valid date'),
  branch: z.coerce.number().int().optional(),
});

export const GET = route(async (req: Request) => {
  const s = await requireStaff();
  const p = query.parse(Object.fromEntries(new URL(req.url).searchParams));
  return ok(await listExpenses(s, p.from, p.to, p.branch));
});

export const POST = route(async (req: Request) => {
  const s = await requireStaff();
  const id = await addExpense(s, expenseSchema.parse(await req.json()));
  return ok({ id });
});
