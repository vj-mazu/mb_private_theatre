import { getTicket } from '@/lib/server/ticket';
import { ok, route, HttpError } from '@/lib/server/api';

export const dynamic = 'force-dynamic';

export const GET = route(async (req: Request, { params }: { params: { ref: string } }) => {
  const ticket = await getTicket(params.ref, new URL(req.url).searchParams.get('k'));
  if (!ticket) throw new HttpError(404, 'Booking not found');
  return ok(ticket);
});
