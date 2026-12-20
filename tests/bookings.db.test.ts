// Real booking tests on a SEPARATE database (<your database>_test). Your real bookings are never touched.
// Needs PostgreSQL running and DATABASE_URL (from .env.local or the environment). Skipped when there is no database.
import test, { after, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { slotSpan, addDays, todayIST } from '../lib/booking-rules.ts';

const root = path.resolve(import.meta.dirname, '..');

function baseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  let url = process.env.DATABASE_URL || '';
  const env = path.join(root, '.env.local');
  if (!url && existsSync(env)) url = readFileSync(env, 'utf8').match(/^DATABASE_URL=(.*)$/m)?.[1]?.trim().replace(/^"|"$/g, '') || '';
  if (!url) return '';
  const u = new URL(url);
  u.pathname = `/${decodeURIComponent(u.pathname.slice(1))}_test`;
  return u.toString();
}

const TEST_URL = baseUrl();
const skip = !TEST_URL ? 'no DATABASE_URL: database tests skipped' : false;

let m: typeof import('../lib/server/bookings.ts');
let occupancy: typeof import('../lib/server/occupancy.ts');
let revenue: typeof import('../lib/server/revenue.ts');
let expenses: typeof import('../lib/server/expenses.ts');
let db: typeof import('../lib/server/db.ts');

const STAFF = { kind: 'staff', name: 'Test staff', role: 'admin', branch_id: null } as const;
const CUSTOMER = { kind: 'customer' } as const;
const DATE = addDays(todayIST(), 10);

// A theatre, two neighbouring slots too close together for +1 hour, a third slot, and its cheapest package.
let fx: { branch: number; theatre: number; first: number; second: number; other: number; firstEnd: number; secondStart: number;
  pkg: number; price: number; guests: number; extraHour: number };

const form = (over: Record<string, unknown> = {}) => ({
  branch_id: fx.branch, theatre_id: fx.theatre, slot_id: fx.first, booking_date: DATE, customer_name: 'Test Guest',
  phone: '9876543210', package_id: fx.pkg, guests: fx.guests, advance: 1, ...over, // team bookings need an advance; the website ignores it
});

before(async () => {
  if (skip) return;
  assert.match(new URL(TEST_URL).pathname, /_test$/, 'tests must only ever use a *_test database');
  // Build/refresh the test database exactly like the real setup does.
  const setup = spawnSync(process.execPath, ['scripts/db-setup.js'], {
    cwd: root, encoding: 'utf8', env: { ...process.env, DATABASE_URL: TEST_URL, DATABASE_SSL: 'false' },
  });
  assert.equal(setup.status, 0, `db-setup failed:\n${setup.stdout}\n${setup.stderr}`);

  process.env.DATABASE_URL = TEST_URL;
  process.env.DATABASE_SSL = 'false';
  delete process.env.WHATSAPP_TOKEN; // never send real WhatsApp messages from tests
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  delete process.env.WHATSAPP_ADMIN_NUMBER;
  db = await import('../lib/server/db.ts');
  m = await import('../lib/server/bookings.ts');
  occupancy = await import('../lib/server/occupancy.ts');
  revenue = await import('../lib/server/revenue.ts');
  expenses = await import('../lib/server/expenses.ts');

  const theatres = await db.q<any>(`SELECT t.id, t.branch_id, t.base_capacity, t.extra_hour_price FROM theatres t
    JOIN branches b ON b.id=t.branch_id WHERE t.is_active AND b.is_active ORDER BY t.id`);
  for (const t of theatres) {
    const slots = (await db.q<any>('SELECT id, start_time, end_time FROM slots WHERE theatre_id=$1 AND is_active', [t.id]))
      .map((s) => ({ id: s.id, ...slotSpan(s.start_time, s.end_time) })).sort((a, b) => a.start - b.start);
    const pkg = await db.one<any>(`SELECT pp.package_id, pp.price FROM package_prices pp JOIN packages p ON p.id=pp.package_id
      WHERE pp.theatre_id=$1 AND p.is_active ORDER BY pp.price LIMIT 1`, [t.id]);
    if (!pkg || slots.length < 3) continue;
    const i = slots.findIndex((s, k) => k < slots.length - 1 && slots[k + 1].start - s.end < 60 + 15);
    if (i < 0) continue;
    const other = slots.find((s) => s.id !== slots[i].id && s.id !== slots[i + 1].id)!;
    fx = { branch: t.branch_id, theatre: t.id, first: slots[i].id, second: slots[i + 1].id, other: other.id,
      firstEnd: slots[i].end, secondStart: slots[i + 1].start, pkg: pkg.package_id, price: pkg.price,
      guests: t.base_capacity, extraHour: t.extra_hour_price };
    break;
  }
  assert.ok(fx, 'the test database needs an active theatre with 3+ slots and a package');
});

beforeEach(async () => {
  if (skip) return;
  await db.q('DELETE FROM expenses; DELETE FROM payments; DELETE FROM booking_events; DELETE FROM whatsapp_messages; DELETE FROM bookings; DELETE FROM slot_blocks;');
  await db.q("DELETE FROM coupons WHERE code LIKE 'TEST%'");
});

after(async () => {
  if (skip || !db) return;
  await (globalThis as any).mbPool?.end();
});

const slotOf = async (id: number) => (await occupancy.daySchedule([fx.theatre], DATE)).find((s) => s.id === id)!;

test('a website booking waits for payment and charges the package price', { skip }, async () => {
  const b = await m.createBooking(form(), CUSTOMER);
  assert.equal(b.status, 'awaiting_payment');
  assert.ok(b.hold_expires_at, 'the slot is held for a limited time');
  assert.equal(b.total, fx.price);
  assert.equal(b.amount_paid, 0);
});

test('ticket numbers count up per branch (01, 02, ...) and each one is unique', { skip }, async () => {
  const a = await m.createBooking(form(), CUSTOMER);
  const b = await m.createBooking(form({ slot_id: fx.second }), CUSTOMER);
  const num = (ref: string) => Number(ref.split('-')[1]);
  assert.match(a.ref, /^MB[A-Z0-9]{1,3}-\d{2,}$/);
  assert.equal(a.ref.split('-')[0], b.ref.split('-')[0]);
  assert.equal(num(b.ref), num(a.ref) + 1);
});

test('the price is always worked out by the server: a guest cannot give themselves a discount or advance', { skip }, async () => {
  const b = await m.createBooking(form({ discount: 5000, advance: 5000 }), CUSTOMER);
  assert.equal(b.discount, 0);
  assert.equal(b.amount_paid, 0);
  assert.equal(b.total, fx.price);
});

test('two guests booking the same slot at the same moment: only one succeeds', { skip }, async () => {
  const results = await Promise.allSettled([m.createBooking(form(), CUSTOMER), m.createBooking(form({ phone: '9876543211' }), CUSTOMER)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.equal(failed.reason.status, 409);
  assert.match(failed.reason.message, /just booked/);
});

test('an extra hour is charged at the room price and moves the next free slot', { skip }, async () => {
  const b = await m.createBooking(form({ extra_hours: 1 }), CUSTOMER);
  assert.equal(b.total, fx.price + fx.extraHour);
  const next = await slotOf(fx.second);
  assert.equal(next.shifted, true);
  assert.equal(next.start, fx.firstEnd + 60 + occupancy.GAP_MIN);
});

test('extra hours are refused when the next slot is already booked', { skip }, async () => {
  await m.createBooking(form({ slot_id: fx.second }), STAFF);
  await assert.rejects(m.createBooking(form({ extra_hours: 1 }), CUSTOMER), /Extra time is not possible/);
  const ok = await m.createBooking(form(), CUSTOMER); // without extra hours it is fine
  assert.equal(ok.status, 'awaiting_payment');
});

test('cancelling a booking with an extra hour puts the next slot back to its normal time', { skip }, async () => {
  const b = await m.createBooking(form({ extra_hours: 1 }), STAFF);
  assert.equal((await slotOf(fx.second)).shifted, true);
  await m.setStatus(b.id, 'cancelled', 'Test staff', { reason: 'test' });
  const next = await slotOf(fx.second);
  assert.equal(next.shifted, false);
  assert.equal(next.start, fx.secondStart);
  assert.equal(next.status, 'open');
  const again = await m.createBooking(form(), CUSTOMER); // the cancelled slot can be booked again
  assert.equal(again.status, 'awaiting_payment');
});

test('a guest who does not pay in time loses the hold and the slot opens again', { skip }, async () => {
  const b = await m.createBooking(form(), CUSTOMER);
  await db.q("UPDATE bookings SET hold_expires_at = now() - interval '1 minute' WHERE id=$1", [b.id]);
  await m.releaseExpiredHolds();
  assert.equal((await m.getBooking({ id: b.id })).status, 'cancelled');
  const again = await m.createBooking(form({ phone: '9876543211' }), CUSTOMER);
  assert.equal(again.status, 'awaiting_payment');
});

test('coupons: the discount is applied, counted once, and given back when the booking is cancelled', { skip }, async () => {
  await db.q("INSERT INTO coupons (code, discount_type, value, min_amount) VALUES ('TEST10', 'percent', 10, 0)");
  const b = await m.createBooking(form({ coupon_code: 'test10' }), CUSTOMER);
  assert.equal(b.discount, Math.round(fx.price * 0.1));
  assert.equal(b.total, fx.price - b.discount);
  const used = async () => (await db.one<any>("SELECT used_count FROM coupons WHERE code='TEST10'")).used_count;
  assert.equal(await used(), 1);
  await m.setStatus(b.id, 'cancelled', 'Test staff', { reason: 'test' });
  assert.equal(await used(), 0);
  await assert.rejects(m.createBooking(form({ coupon_code: 'NOPE99' }), CUSTOMER), /not valid/);
});

test('revenue = closed bookings + money kept from cancellations; advances on open bookings are shown separately', { skip }, async () => {
  const today = todayIST();
  // Completed: 500 advance + 1000 at closing = 1500 revenue.
  const done = await m.createBooking(form({ advance: 500 }), STAFF);
  await m.addPayment(done.id, 1000, 'cash', 'Final payment', 'Test staff');
  await m.setStatus(done.id, 'completed', 'Test staff');
  // Confirmed with an advance, still to come.
  await m.createBooking(form({ slot_id: fx.second, advance: 700 }), STAFF);
  // Confirmed with an advance, but the date has passed and it was never closed (guest did not come).
  const noShow = await m.createBooking(form({ slot_id: fx.other, advance: 300 }), STAFF);
  await db.q('UPDATE bookings SET booking_date=$2 WHERE id=$1', [noShow.id, addDays(today, -3)]);
  // Cancelled with an advance that is kept (not refunded): real income, counted in revenue. Not an "advance held".
  const gone = await m.createBooking(form({ slot_id: fx.other, booking_date: addDays(DATE, 1), advance: 400 }), STAFF);
  await m.setStatus(gone.id, 'cancelled', 'Test staff', { reason: 'test' });
  // Cancelled and fully refunded: nothing kept, so not revenue.
  const refunded = await m.createBooking(form({ slot_id: fx.second, booking_date: addDays(DATE, 2), advance: 250 }), STAFF);
  await m.setStatus(refunded.id, 'cancelled', 'Test staff', { reason: 'test', refund: 250 });
  // Cancelled with half refunded: only the part kept counts.
  const half = await m.createBooking(form({ slot_id: fx.second, booking_date: addDays(DATE, 3), advance: 600 }), STAFF);
  await m.setStatus(half.id, 'cancelled', 'Test staff', { reason: 'test', refund: 200 });

  const r = await revenue.revenueReport(addDays(today, -10), addDays(today, 40), undefined, today);
  assert.equal(r.totals.bookings, 1);            // closed bookings only
  assert.equal(r.totals.cancelled_count, 2);
  assert.equal(r.totals.cancelled_kept, 800);    // 400 kept + (600 - 200) kept; the fully refunded 250 is not counted
  assert.equal(r.totals.revenue, 2300);          // 1500 closed + 800 kept
  assert.equal(r.advances.upcoming, 700);
  assert.equal(r.advances.upcoming_count, 1);
  assert.equal(r.advances.no_show, 300);
  assert.equal(r.advances.no_show_count, 1);
});

test('revenue page: cash and UPI include advances; expenses and net profit follow the dates and branch', { skip }, async () => {
  const today = todayIST();
  // Closed: 500 UPI advance + 1000 cash at closing = 1500 revenue.
  const done = await m.createBooking(form({ advance: 500, payment_method: 'upi' }), STAFF);
  await m.addPayment(done.id, 1000, 'cash', 'Final payment', 'Test staff');
  await m.setStatus(done.id, 'completed', 'Test staff');
  // Still to come: the 700 cash advance is money in hand, so it shows in Cash, but it is not revenue yet.
  await m.createBooking(form({ slot_id: fx.second, advance: 700, payment_method: 'cash' }), STAFF);
  // Cancelled, advance kept: the money stays in the UPI card. A website booking waiting for payment: nothing received yet.
  const gone = await m.createBooking(form({ slot_id: fx.other, booking_date: addDays(DATE, 1), advance: 400, payment_method: 'upi' }), STAFF);
  await m.setStatus(gone.id, 'cancelled', 'Test staff', { reason: 'test' });
  // Cancelled, 300 cash advance with 200 refunded in cash: Cash card keeps only 100.
  const part = await m.createBooking(form({ slot_id: fx.other, booking_date: addDays(DATE, 3), advance: 300, payment_method: 'cash' }), STAFF);
  await m.setStatus(part.id, 'cancelled', 'Test staff', { reason: 'test', refund: 200, refund_method: 'cash' });
  await m.createBooking(form({ slot_id: fx.other, booking_date: addDays(DATE, 2) }), CUSTOMER);

  const admin = { id: 1, name: 'Admin', username: 'admin', role: 'admin', branch_id: null } as const;
  await expenses.addExpense(admin, { spent_on: today, branch_id: fx.branch, name: 'Balloons', amount: 300 });

  const r = await revenue.revenueReport(addDays(today, -10), addDays(today, 40), undefined, today);
  const by = (label: string) => r.received.methods.find((x: any) => x.label === label)?.amount ?? 0;
  assert.equal(by('upi'), 900);
  assert.equal(by('cash'), 1800);                // 1000 + 700 + 300 - 200 refunded
  assert.equal(r.received.total, 2700);
  assert.equal(r.totals.revenue, 2000);          // 1500 closed + 400 kept + 100 kept
  assert.equal(r.expenses, 300);
  assert.equal(r.net, 1700);

  // Another branch sees none of it.
  const otherBranch = await db.one<any>('SELECT id FROM branches WHERE id <> $1 ORDER BY id LIMIT 1', [fx.branch]);
  if (otherBranch) {
    const o = await revenue.revenueReport(addDays(today, -10), addDays(today, 40), otherBranch.id, today);
    assert.equal(o.received.total, 0);
    assert.equal(o.expenses, 0);
  }
});

test('expenses: staff add their own and change them only on the day they added them; admins change anything', { skip }, async () => {
  const today = todayIST();
  const a = { id: 101, name: 'Staff A', username: 'a', role: 'staff', branch_id: null } as const;
  const b = { id: 102, name: 'Staff B', username: 'b', role: 'staff', branch_id: null } as const;
  const admin = { id: 1, name: 'Admin', username: 'admin', role: 'admin', branch_id: null } as const;

  const id = await expenses.addExpense(a, { spent_on: today, branch_id: fx.branch, name: 'Cake', amount: 450 });
  // Staff see only their own entries; the admin sees all.
  assert.equal((await expenses.listExpenses(a, today, today)).rows.length, 1);
  assert.equal((await expenses.listExpenses(b, today, today)).rows.length, 0);
  assert.equal((await expenses.listExpenses(admin, today, today)).rows.length, 1);

  await expenses.updateExpense(a, id, { spent_on: today, branch_id: fx.branch, name: 'Cake (1 kg)', amount: 500 });
  assert.equal((await expenses.listExpenses(admin, today, today)).total, 500);
  // Another staff member cannot touch it.
  await assert.rejects(expenses.deleteExpense(b, id), /only on the day you added/);
  // The next day the staff member can no longer change it; the admin still can.
  await db.q("UPDATE expenses SET created_at = now() - interval '2 days' WHERE id=$1", [id]);
  await assert.rejects(expenses.updateExpense(a, id, { spent_on: today, branch_id: fx.branch, name: 'x', amount: 1 }), /only on the day you added/);
  await expenses.updateExpense(admin, id, { spent_on: today, branch_id: fx.branch, name: 'Cake', amount: 480 });
  await expenses.deleteExpense(admin, id);
  assert.equal((await expenses.listExpenses(admin, today, today)).rows.length, 0);
});

test('expenses: a staff account tied to a branch records only that branch', () => {
  assert.equal(expenses.branchFor({ role: 'staff', branch_id: 2 }, 1), 2);
  assert.equal(expenses.branchFor({ role: 'staff', branch_id: null }, 1), 1);
  assert.equal(expenses.branchFor({ role: 'admin', branch_id: 2 }, 1), 1);
});

// ---- Short slots: a test room with slots 5:00-7:00 PM, 7:15-9:15 PM, 9:30-11:00 PM (1½ h, after 9 PM). ----
// Short-slot discount: ₹400 for up to 1 hour, ₹300 for up to 1½ hours, nothing for slots starting at 9 PM or later.
async function shortRoom() {
  let t = await db.one<any>("SELECT id FROM theatres WHERE name='TEST Short Room Dec'");
  if (!t) {
    t = await db.one<any>(`INSERT INTO theatres (branch_id, name, base_capacity, max_capacity, base_price, extra_person_price, extra_hour_price, short_slot_discount, short_slot_discount_90, sort_order, is_active)
      VALUES ($1,'TEST Short Room Dec',6,12,1699,150,750,400,300,99,true) RETURNING id`, [fx.branch]);
    for (const [a, b] of [['17:00', '19:00'], ['19:15', '21:15'], ['21:30', '23:00']]) {
      await db.q('INSERT INTO slots (theatre_id, start_time, end_time, is_active) VALUES ($1,$2,$3,true)', [t.id, a, b]);
    }
    await db.q('INSERT INTO package_prices (package_id, theatre_id, price) VALUES ($1,$2,2200)', [fx.pkg, t.id]);
  }
  const ids = await db.q<any>('SELECT id, start_time FROM slots WHERE theatre_id=$1', [t.id]);
  const by = (s: string) => ids.find((r) => r.start_time === s).id;
  return { theatre: t.id, five: by('17:00'), seven: by('19:15'), late: by('21:30') };
}
const roomForm = (r: { theatre: number }, over: Record<string, unknown>) => form({ theatre_id: r.theatre, guests: 6, ...over });
/** 5:00 PM booking +1 hour (to 8:00 PM) squeezes the 7:15 slot into 8:15 - 9:15 PM (1 hour, before 9 PM). */
async function squeeze(r: Awaited<ReturnType<typeof shortRoom>>) {
  await m.createBooking(roomForm(r, { slot_id: r.late, phone: '9000000001' }), STAFF);
  return m.createBooking(roomForm(r, { slot_id: r.five, extra_hours: 1, phone: '9000000002' }), STAFF);
}
async function fixedSlot(r: { theatre: number }, start: string, end: string) {
  const row = await db.one<any>('SELECT id FROM slots WHERE theatre_id=$1 AND start_time=$2', [r.theatre, start]);
  return row ?? db.one<any>('INSERT INTO slots (theatre_id, start_time, end_time, is_active) VALUES ($1,$2,$3,true) RETURNING id', [r.theatre, start, end]);
}

test('short slot squeezed to 1 hour before 9 PM: packages ₹400 less', { skip }, async () => {
  const r = await shortRoom();
  await squeeze(r);
  const s = (await occupancy.daySchedule([r.theatre], DATE)).find((x) => x.id === r.seven)!;
  assert.deepEqual([s.status, s.short], ['open', true]);

  const b = await m.createBooking(roomForm(r, { slot_id: r.seven }), CUSTOMER);
  assert.equal(b.total, 2200 - 400);
  const full = await m.getBooking({ id: b.id });
  assert.deepEqual([full.short_slot, full.short_discount], [true, 400]);
  assert.deepEqual([full.slot_start, full.slot_end], ['20:15', '21:15']);
  assert.equal(full.slot_label, '8:15 PM – 9:15 PM');
});

test('short slot: room-only price stays the same and extra hours are refused', { skip }, async () => {
  const r = await shortRoom();
  await squeeze(r);
  await assert.rejects(m.createBooking(roomForm(r, { slot_id: r.seven, extra_hours: 1 }), STAFF), /short slot/);
  const roomOnly = await m.createBooking(roomForm(r, { slot_id: r.seven, package_id: null }), STAFF);
  assert.equal(roomOnly.total, 1699);
});

test('short slot: editing or completing keeps the discount given, even after the long booking is cancelled or rates change', { skip }, async () => {
  const r = await shortRoom();
  const long = await squeeze(r);
  const b = await m.createBooking(roomForm(r, { slot_id: r.seven }), STAFF);
  await m.setStatus(long.id, 'cancelled', 'Test staff', { reason: 'test' });
  await db.q('UPDATE theatres SET short_slot_discount=100 WHERE id=$1', [r.theatre]);
  try {
    const edited = await m.updateBooking(b.id, { ...m.bookingToInput(await m.getBooking({ id: b.id })), customer_name: 'Edited Name' }, STAFF);
    assert.equal(edited.customer_name, 'Edited Name');
    assert.equal(edited.total, 1800);
    const after = await m.getBooking({ id: b.id });
    assert.deepEqual([after.slot_start, after.slot_end, after.short_slot, after.short_discount], ['20:15', '21:15', true, 400]);
  } finally {
    await db.q('UPDATE theatres SET short_slot_discount=400 WHERE id=$1', [r.theatre]);
  }
});

test('normal slots are not affected: full price when nothing is squeezed', { skip }, async () => {
  const r = await shortRoom();
  const b = await m.createBooking(roomForm(r, { slot_id: r.seven }), CUSTOMER);
  assert.equal(b.total, 2200);
  const full = await m.getBooking({ id: b.id });
  assert.deepEqual([full.short_slot, full.short_discount], [false, 0]);
});

test('a fixed 1-hour slot: packages the 1-hour discount less (room only unchanged)', { skip }, async () => {
  const r = await shortRoom();
  const one = await fixedSlot(r, '14:00', '15:00');
  const pkgBooking = await m.createBooking(roomForm(r, { slot_id: one.id }), CUSTOMER);
  assert.equal(pkgBooking.total, 2200 - 400);
  assert.equal((await m.getBooking({ id: pkgBooking.id })).short_slot, true);
  const roomOnly = await m.createBooking(roomForm(r, { slot_id: one.id, package_id: null, booking_date: addDays(DATE, 1) }), STAFF);
  assert.equal(roomOnly.total, 1699);
});

test('a fixed 1½-hour slot before 9 PM: packages the 1½-hour discount less', { skip }, async () => {
  const r = await shortRoom();
  const slot = await fixedSlot(r, '11:00', '12:30');
  const b = await m.createBooking(roomForm(r, { slot_id: slot.id }), CUSTOMER);
  assert.equal(b.total, 2200 - 300);
});

test('no short-slot discount for slots starting at 9 PM or later (fixed 9:30 - 11:00 PM)', { skip }, async () => {
  const r = await shortRoom();
  const b = await m.createBooking(roomForm(r, { slot_id: r.late }), CUSTOMER);
  assert.equal(b.total, 2200);
  const full = await m.getBooking({ id: b.id });
  assert.deepEqual([full.short_slot, full.short_discount], [true, 0]);
});

test('guests: the website keeps the room maximum, staff can book any group size', { skip }, async () => {
  const r = await shortRoom();
  await assert.rejects(m.createBooking(roomForm(r, { slot_id: r.five, guests: 13 }), CUSTOMER), /up to 12 guests/);
  const big = await m.createBooking(roomForm(r, { slot_id: r.five, guests: 40 }), STAFF);
  assert.equal(big.guests, 40);
  assert.equal(big.total, 2200 + (40 - 6) * 150);
});

test('add-on price per branch: the booking charges that branch’s own price, other branches the normal one', { skip }, async () => {
  const a = await db.one<any>(`INSERT INTO addons (category, name, price, price_tiers, branch_prices)
    VALUES ('Extras', 'TEST Branch Addon', 400, $1, $2) RETURNING id`,
    [JSON.stringify([{ qty: 1, price: 400, label: '1 pot' }, { qty: 2, price: 700, label: '2 pots' }]), JSON.stringify({ [fx.branch]: { tiers: { 2: 650 } } })]);
  const b = await db.one<any>(`INSERT INTO addons (category, name, price, branch_prices) VALUES ('Extras', 'TEST Branch Addon B', 399, $1) RETURNING id`,
    [JSON.stringify({ [fx.branch]: { price: 349 }, 999999: { price: 1 } })]);
  try {
    const bk = await m.createBooking(form({ addons: [{ addon_id: a.id, qty: 2 }, { addon_id: b.id, qty: 2 }] }), CUSTOMER);
    assert.equal(bk.items_amount, 650 + 2 * 349);
    assert.equal(bk.total, fx.price + 650 + 698);
    const one = await m.createBooking(form({ slot_id: fx.other, addons: [{ addon_id: a.id, qty: 1 }] }), CUSTOMER);
    assert.equal(one.items_amount, 400, 'no own price for 1 pot: the normal price');
  } finally {
    await db.q("DELETE FROM addons WHERE name LIKE 'TEST Branch Addon%'");
  }
});

test('the same person can book a slot with extra time and then the short slot after it', { skip }, async () => {
  const r = await shortRoom();
  await m.createBooking(roomForm(r, { slot_id: r.late, phone: '9000000001' }), STAFF);
  const same = { phone: '9876543210', customer_name: 'Same Guest' };
  const first = await m.createBooking(roomForm(r, { ...same, slot_id: r.five, extra_hours: 1 }), CUSTOMER); // 5:00 - 8:00 PM
  const second = await m.createBooking(roomForm(r, { ...same, slot_id: r.seven }), CUSTOMER); // 8:15 - 9:15 PM short
  assert.equal(first.status, 'awaiting_payment');
  assert.equal(second.status, 'awaiting_payment');
  assert.equal(second.total, 1800);
  // ...but not the same slot twice.
  await assert.rejects(m.createBooking(roomForm(r, { ...same, slot_id: r.seven }), CUSTOMER), /just booked/);
});

test('bookings open only 6 months ahead (admin can change it); an unreal date is refused', { skip }, async () => {
  const far = addDays(todayIST(), 200);
  await assert.rejects(m.createBooking(form({ booking_date: far }), CUSTOMER), /next 6 months/);
  await assert.rejects(m.createBooking(form({ booking_date: far }), STAFF), /next 6 months/);
  await assert.rejects(m.createBooking(form({ booking_date: '2027-02-30' }), CUSTOMER), /valid date/);
  const kept = await m.createBooking(form({ slot_id: fx.other, booking_date: addDays(todayIST(), 20) }), STAFF);
  // A booking already further ahead than the limit can still be edited while its date stays the same.
  await db.q('UPDATE bookings SET booking_date=$2 WHERE id=$1', [kept.id, far]);
  await m.updateBooking(kept.id, form({ slot_id: fx.other, booking_date: far }), STAFF);
  await assert.rejects(m.updateBooking(kept.id, form({ slot_id: fx.other, booking_date: addDays(far, 1) }), STAFF), /next 6 months/);
});

test('team bookings need an advance of at least ₹1; website bookings do not', { skip }, async () => {
  await assert.rejects(m.createBooking(form({ slot_id: fx.other, booking_date: addDays(DATE, 30), advance: 0 }), STAFF), /advance/);
  const b = await m.createBooking(form({ slot_id: fx.other, booking_date: addDays(DATE, 30), advance: 0 }), CUSTOMER);
  assert.ok(b.id);
});
