import 'server-only';
import { q } from './db';
import { todayIST } from '../booking-rules';

/**
 * Revenue report for a date range (by booking date). Revenue is the money actually received (advance + final payment), so later
 * price or package changes never alter past figures. It comes from CLOSED (completed) bookings, plus the part of a cancelled
 * booking's money that was NOT refunded (a kept advance is real income).
 */
export async function revenueReport(from: string, to: string, branch?: number, today = todayIST()) {
  const params: unknown[] = [from, to];
  // Money kept from the booking: everything paid on a closed booking; for a cancelled one, what was paid minus what was refunded.
  const KEPT = `(CASE WHEN bk.status = 'cancelled' THEN GREATEST(bk.amount_paid - bk.refund_amount, 0) ELSE bk.amount_paid END)`;
  let where = `NOT bk.is_deleted AND bk.booking_date BETWEEN $1 AND $2
    AND (bk.status = 'completed' OR (bk.status = 'cancelled' AND bk.amount_paid > bk.refund_amount))`;
  if (branch) { params.push(branch); where += ` AND bk.branch_id = $3`; }

  // Advances held on bookings that are not closed: coming up, or the booking date passed and it was never closed (guest did not come).
  // Not revenue - shown separately.
  const advParams: unknown[] = [from, to, today];
  let advWhere = `NOT bk.is_deleted AND bk.status IN ('confirmed','payment_review') AND bk.amount_paid > 0 AND bk.booking_date BETWEEN $1 AND $2`;
  if (branch) { advParams.push(branch); advWhere += ` AND bk.branch_id = $4`; }

  const group = (expr: string) => q(
    `SELECT ${expr} AS label, count(*) FILTER (WHERE bk.status = 'completed')::int AS bookings, COALESCE(sum(${KEPT}),0)::int AS revenue, COALESCE(sum(${KEPT}),0)::int AS collected
     FROM bookings bk JOIN theatres t ON t.id=bk.theatre_id JOIN branches br ON br.id=bk.branch_id
     WHERE ${where} GROUP BY 1 ORDER BY revenue DESC`, params);

  // Every booking made for these dates (not deleted, not cancelled), whatever its status, versus the ones closed (completed).
  const regParams: unknown[] = [from, to];
  let regWhere = `NOT is_deleted AND status <> 'cancelled' AND booking_date BETWEEN $1 AND $2`;
  if (branch) { regParams.push(branch); regWhere += ` AND branch_id = $3`; }

  // Money received in these dates, advances included: every payment on a confirmed or closed booking, by the day it was
  // received (India time). Unverified website payments and cancelled bookings are left out.
  const recParams: unknown[] = [from, to];
  let recWhere = `NOT bk.is_deleted AND bk.status IN ('confirmed','completed','cancelled') AND (bk.status <> 'cancelled' OR bk.refund_amount = 0 OR bk.refund_method <> '') AND (pm.created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date`;
  if (branch) { recParams.push(branch); recWhere += ` AND bk.branch_id = $3`; }
  // Refunds paid back in these dates, by how they were paid. Older cancellations without a method are not counted here.
  const refParams: unknown[] = [from, to];
  let refWhere = `NOT bk.is_deleted AND bk.status = 'cancelled' AND bk.refund_amount > 0 AND bk.refund_method <> '' AND (bk.refunded_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date`;
  if (branch) { refParams.push(branch); refWhere += ` AND bk.branch_id = $3`; }
  // Bookings completed (closed) in these dates, by the day they were closed (India time).
  const closedParams: unknown[] = [from, to];
  let closedWhere = `NOT is_deleted AND status = 'completed' AND (closed_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date`;
  if (branch) { closedParams.push(branch); closedWhere += ` AND branch_id = $3`; }
  const expParams: unknown[] = [from, to];
  let expWhere = 'spent_on BETWEEN $1::date AND $2::date';
  if (branch) { expParams.push(branch); expWhere += ' AND branch_id = $3'; }

  // What the money received was for: taken when a booking was completed ('completed'), paid on a booking the guest made
  // on the website ('website'), or any other payment before completion ('advance'). Same payments as `received`.
  const BUCKET = `CASE WHEN pm.kind = 'final' THEN 'completed' WHEN bk.created_by = 'customer' THEN 'website' ELSE 'advance' END`;

  const [[totals], [advances], daily, byBranch, byTheatre, bySource, byPackage, methods, [registered], paidIn, [expenses], refunds, paidInByBranch, refundsByBranch, buckets, bucketCounts, [closedCount]] = await Promise.all([
    q<any>(`SELECT count(*) FILTER (WHERE bk.status='completed')::int AS bookings, COALESCE(sum(${KEPT}),0)::int AS revenue, COALESCE(sum(${KEPT}),0)::int AS collected,
              COALESCE(sum(bk.discount) FILTER (WHERE bk.status='completed'),0)::int AS discounts,
              COALESCE(sum(bk.items_amount + bk.cake_amount) FILTER (WHERE bk.status='completed'),0)::int AS addons,
              count(*) FILTER (WHERE bk.status='completed')::int AS closed,
              COALESCE(sum(${KEPT}) FILTER (WHERE bk.status='cancelled'),0)::int AS cancelled_kept,
              count(*) FILTER (WHERE bk.status='cancelled')::int AS cancelled_count
            FROM bookings bk WHERE ${where}`, params),
    q<any>(`SELECT
              COALESCE(sum(bk.amount_paid) FILTER (WHERE bk.booking_date >= $3), 0)::int AS upcoming,
              count(*) FILTER (WHERE bk.booking_date >= $3)::int AS upcoming_count,
              COALESCE(sum(bk.amount_paid) FILTER (WHERE bk.booking_date < $3), 0)::int AS no_show,
              count(*) FILTER (WHERE bk.booking_date < $3)::int AS no_show_count
            FROM bookings bk WHERE ${advWhere}`, advParams),
    q(`SELECT bk.booking_date AS date, count(*) FILTER (WHERE bk.status = 'completed')::int AS bookings, COALESCE(sum(${KEPT}),0)::int AS revenue, COALESCE(sum(${KEPT}),0)::int AS collected
       FROM bookings bk WHERE ${where} GROUP BY 1 ORDER BY 1`, params),
    group('br.name'),
    group(`t.name || ' · ' || br.name`),
    group('bk.source'),
    group('bk.package_name'),
    q(`SELECT pm.method AS label, count(*)::int AS payments, COALESCE(sum(pm.amount),0)::int AS amount
       FROM payments pm JOIN bookings bk ON bk.id=pm.booking_id WHERE ${where} GROUP BY 1 ORDER BY amount DESC`, params),
    q<any>(`SELECT count(*)::int AS registered FROM bookings WHERE ${regWhere}`, regParams),
    q<any>(`SELECT pm.method AS label, count(*)::int AS payments, COALESCE(sum(pm.amount),0)::int AS amount
            FROM payments pm JOIN bookings bk ON bk.id = pm.booking_id WHERE ${recWhere} GROUP BY 1`, recParams),
    q<any>(`SELECT COALESCE(sum(amount),0)::int AS total, count(*)::int AS entries FROM expenses WHERE ${expWhere}`, expParams),
    q<any>(`SELECT bk.refund_method AS label, count(*)::int AS payments, COALESCE(sum(bk.refund_amount),0)::int AS amount
            FROM bookings bk WHERE ${refWhere} GROUP BY 1`, refParams),
    q<any>(`SELECT br.name AS label, COALESCE(sum(pm.amount),0)::int AS amount
            FROM payments pm JOIN bookings bk ON bk.id = pm.booking_id JOIN branches br ON br.id = bk.branch_id WHERE ${recWhere} GROUP BY 1`, recParams),
    q<any>(`SELECT br.name AS label, COALESCE(sum(bk.refund_amount),0)::int AS amount
            FROM bookings bk JOIN branches br ON br.id = bk.branch_id WHERE ${refWhere} GROUP BY 1`, refParams),
    q<any>(`SELECT ${BUCKET} AS bucket, pm.method, COALESCE(sum(pm.amount),0)::int AS amount
            FROM payments pm JOIN bookings bk ON bk.id = pm.booking_id WHERE ${recWhere} GROUP BY 1, 2`, recParams),
    q<any>(`SELECT ${BUCKET} AS bucket, count(DISTINCT bk.id)::int AS bookings
            FROM payments pm JOIN bookings bk ON bk.id = pm.booking_id WHERE ${recWhere} GROUP BY 1`, recParams),
    q<any>(`SELECT count(*)::int AS n FROM bookings WHERE ${closedWhere}`, closedParams),
  ]);
  // Money received, split by what it was for and how it was paid. Refunds are shown on their own, so
  // advance + completed + website - refunds = total received, and every UPI / cash rupee is in exactly one place.
  const part = (bucket: string) => {
    const rows = buckets.filter((r: any) => r.bucket === bucket);
    const by = (m: string) => rows.filter((r: any) => r.method === m).reduce((a: number, r: any) => a + r.amount, 0);
    return { upi: by('upi'), cash: by('cash'), total: rows.reduce((a: number, r: any) => a + r.amount, 0),
      bookings: bucketCounts.find((r: any) => r.bucket === bucket)?.bookings ?? 0 };
  };
  const refundBy = (m: string) => refunds.filter((r: any) => r.label === m).reduce((a: number, r: any) => a + r.amount, 0);
  const collected = {
    advance: part('advance'),
    // "bookings" here is how many were completed in these dates (one paid in full before the day has no final payment).
    completed: { ...part('completed'), bookings: closedCount?.n ?? 0 },
    website: part('website'),
    refunds: { upi: refundBy('upi'), cash: refundBy('cash'), total: refunds.reduce((a: number, r: any) => a + r.amount, 0) },
  };
  // Money received per branch (payments minus refunds), the same rule as `received`.
  const perBranch = new Map<string, number>();
  for (const r of paidInByBranch) perBranch.set(r.label, (perBranch.get(r.label) || 0) + r.amount);
  for (const r of refundsByBranch) perBranch.set(r.label, (perBranch.get(r.label) || 0) - r.amount);
  // Money in minus refunds paid back, per method.
  const byMethod = new Map<string, { label: string; payments: number; amount: number }>();
  for (const r of paidIn) byMethod.set(r.label, { label: r.label, payments: r.payments, amount: r.amount });
  for (const r of refunds) {
    const m = byMethod.get(r.label) ?? { label: r.label, payments: 0, amount: 0 };
    m.amount -= r.amount;
    byMethod.set(r.label, m);
  }
  const received = Array.from(byMethod.values());
  const receivedTotal = received.reduce((a, r) => a + r.amount, 0);
  return {
    totals, advances, daily, byBranch, byTheatre, bySource, byPackage, methods, registered: registered?.registered ?? 0,
    received: { methods: received, total: receivedTotal },
    receivedByBranch: Array.from(perBranch, ([label, amount]) => ({ label, amount })),
    expenses: expenses?.total ?? 0,
    net: (totals?.revenue ?? 0) - (expenses?.total ?? 0),
    collected,
    // Total revenue on the Revenue tab = all money received in these dates (refunds taken out), minus expenses.
    netReceived: receivedTotal - (expenses?.total ?? 0),
  };
}
