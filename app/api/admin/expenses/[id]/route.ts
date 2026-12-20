import { ok, route, requireStaff } from '@/lib/server/api';
import { deleteExpense, updateExpense } from '@/lib/server/expenses';
import { expenseSchema } from '../schema';

export const dynamic = 'force-dynamic';

export const PATCH = route(async (req: Request, { params }: { params: { id: string } }) => {
  const s = await requireStaff();
  await updateExpense(s, Number(params.id), expenseSchema.parse(await req.json()));
  return ok();
});

export const DELETE = route(async (_req: Request, { params }: { params: { id: string } }) => {
  const s = await requireStaff();
  await deleteExpense(s, Number(params.id));
  return ok();
});
