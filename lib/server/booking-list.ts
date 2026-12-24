import 'server-only';
import { q } from './db';
import { isRealDate } from '../booking-rules';
import type { Session } from './auth';

interface ListFilters {
  q?: string; status?: string; branch?: string; source?: string; from?: string; to?: string;
  page?: number; per?: number; deleted?: boolean; staff?: string;
  /** Column to sort by (a key of SORTS) and its direction. Default: date, newest first. */
  sort?: string; dir?: 'asc' | 'desc';
}

export function parseFilters(url: string): ListFilters {
  const sp = new URL(url).searchParams;
  const rawBranch = sp.get('branch') || '';
  const rawFrom = sp.get('from') || '';
  const rawTo = sp.get('to') || '';
  return {
    q: sp.get('q') || undefined,
    status: sp.get('status') || undefined,
    branch: /^\d+$/.test(rawBranch) ? rawBranch : undefined,
    source: sp.get('source') || undefined,
    from: isRealDate(rawFrom) ? rawFrom : undefined,
    to: isRealDate(rawTo) ? rawTo : undefined,
    page: Math.min(100_000, Math.max(1, Math.floor(Number(sp.get('page')) || 1))),
    per: Math.min(200, Math.max(10, Math.floor(Number(sp.get('per')) || 25))),
    deleted: sp.get('deleted') === '1',
    staff: sp.get('staff') || undefined,
    sort: sp.get('sort') || undefined,
    dir: sp.get('dir') === 'asc' ? 'asc' : sp.get('dir') === 'desc' ? 'desc' : undefined,
  };
}

/** Website guests who reached the payment page and did not pay (still holding the slot, or the hold ran out), last 30 days. */
const UNPAID = "(bk.status = 'awaiting_payment' OR (bk.status = 'cancelled' AND bk.cancel_reason = 'Payment not completed in time')) AND bk.created_at > now() - interval '30 days'";

function where(f: ListFilters, s: Session) {
  const cond: string[] = [f.deleted ? 'bk.is_deleted' : 'NOT bk.is_deleted'];
  const params: unknown[] = [];
  const add = (sql: string, v: unknown) => { params.push(v); cond.push(sql.replace('?', `$${params.length}`)); };

  if (s.role === 'staff' && s.branch_id) add('bk.branch_id = ?', s.branch_id);
  else if (f.branch) add('bk.branch_id = ?', Number(f.branch));
  if (f.status === 'active') cond.push("bk.status IN ('payment_review','confirmed')");
  else if (f.status === 'unpaid') cond.push(UNPAID);
  else if (f.status) add('bk.status = ?', f.status);
  // A website guest who opened the payment page and left has an unpaid hold, not a booking yet: it only appears
  // here once the screenshot is sent, unless you filter by "Awaiting payment" or search for it.
  else if (!f.q) cond.push("bk.status <> 'awaiting_payment'");
  if (f.source) add('bk.source = ?', f.source);
  if (f.staff) add('bk.created_by = ?', f.staff);
  if (f.from) add('bk.booking_date >= ?', f.from);
  if (f.to) add('bk.booking_date <= ?', f.to);
  if (f.q) {
    params.push(`%${f.q.trim()}%`);
    const i = params.length;
    cond.push(`(bk.ref ILIKE $${i} OR bk.customer_name ILIKE $${i} OR bk.phone ILIKE $${i} OR bk.special_person_name ILIKE $${i})`);
  }
  return { sql: cond.join(' AND '), params };
}

/** Start time as HH:MM, so 9:30 AM sorts before 10:00 AM (the label text does not). */
const START = "COALESCE(NULLIF(bk.slot_start,''), (SELECT s.start_time FROM slots s WHERE s.id=bk.slot_id))";

/** The columns the bookings list can be sorted by. Only these fixed expressions ever reach the SQL. */
const SORTS: Record<string, string> = {
  date: 'bk.booking_date',
  ref: 'bk.ref',
  customer: 'lower(bk.customer_name)',
  booked_by: 'lower(bk.created_by)',
  special: 'lower(bk.special_person_name)',
  theatre: 'lower(t.name)',
  package: 'lower(bk.package_name)',
  total: 'bk.total',
  paid: 'bk.amount_paid',
  balance: '(bk.total - bk.amount_paid)',
  status: 'bk.status',
  source: 'bk.source',
};

/** Sorted column first; then date (same direction) and start time, so the order is stable from page to page. */
function orderBy(f: ListFilters) {
  const dir = f.dir === 'asc' ? 'ASC' : 'DESC';
  const col = SORTS[f.sort || 'date'] || SORTS.date;
  const lead = col === SORTS.date ? '' : `${col} ${dir}, `;
  return `${lead}bk.booking_date ${col === SORTS.date ? dir : 'ASC'}, ${START} ASC, bk.id ${dir}`;
}

const SELECT = `SELECT bk.id, bk.ref, bk.booking_date, bk.slot_label, bk.customer_name, bk.phone, bk.whatsapp, bk.special_person_name,
  bk.occasion, bk.age_number, bk.package_name, bk.guests, bk.extra_persons, bk.extra_hours, bk.cake_name, bk.items, bk.discount, bk.total, bk.amount_paid,
  bk.status, bk.source, bk.payment_screenshot, bk.notes, bk.created_at, bk.created_by, bk.branch_id, bk.theatre_id,
  t.name AS theatre_name, br.name AS branch_name
  FROM bookings bk JOIN theatres t ON t.id=bk.theatre_id JOIN branches br ON br.id=bk.branch_id`;

export async function listBookings(f: ListFilters, s: Session) {
  const w = where(f, s);
  const per = f.per || 25;
  const offset = ((f.page || 1) - 1) * per;
  const [rows, [{ count }], [sums], [{ unpaid }]] = await Promise.all([
    q(`${SELECT} WHERE ${w.sql} ORDER BY ${orderBy(f)} LIMIT ${per} OFFSET ${offset}`, w.params),
    q<{ count: number }>(`SELECT count(*)::int AS count FROM bookings bk WHERE ${w.sql}`, w.params),
    q<any>(`SELECT COALESCE(sum(total),0)::int AS total, COALESCE(sum(amount_paid),0)::int AS paid FROM bookings bk WHERE ${w.sql} AND bk.status <> 'cancelled'`, w.params),
    q<{ unpaid: number }>(`SELECT count(*)::int AS unpaid FROM bookings bk WHERE NOT bk.is_deleted AND ${UNPAID}${s.role === 'staff' && s.branch_id ? ' AND bk.branch_id = $1' : ''}`, s.role === 'staff' && s.branch_id ? [s.branch_id] : []),
  ]);
  return { rows, total: count, page: f.page || 1, per, sums: s.role === 'admin' ? sums : null, unpaid };
}

export async function exportBookings(f: ListFilters, s: Session) {
  const w = where(f, s);
  return q(`${SELECT} WHERE ${w.sql} ORDER BY ${orderBy(f)} LIMIT 20000`, w.params);
}
