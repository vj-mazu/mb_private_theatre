import 'server-only';
import crypto from 'crypto';
import { HttpError } from './api';

/** Scheduled jobs (Vercel cron, or the server's crontab) call with `Authorization: Bearer <CRON_SECRET>`. Off until CRON_SECRET is set. */
export function requireCron(req: Request, what: string) {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) throw new HttpError(503, `${what} are off (set CRON_SECRET to turn them on)`);
  const got = Buffer.from(req.headers.get('authorization') || '');
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) throw new HttpError(401, 'Not allowed');
}
