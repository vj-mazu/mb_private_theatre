import { z } from 'zod';
import { isRealDate } from '@/lib/booking-rules';

/** The four things an expense needs: date, branch, name and amount. */
export const expenseSchema = z.object({
  spent_on: z.string().refine(isRealDate, 'Choose a valid date'),
  branch_id: z.coerce.number().int().positive('Choose a branch'),
  name: z.string().trim().min(1, 'Enter what it was for').max(120),
  amount: z.coerce.number().int('Amount must be a whole number').positive('Enter the amount').max(10_000_000),
});
