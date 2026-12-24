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

// ---- Custom times (the team picks any start and end). Test room: 5:00-7:00 PM, 7:15-9:15 PM, 9:30-11:00 PM. ----
const custom = (r: { theatre: number }, start: string, end: string, over: Record<string, unknown> = {}) =>
  roomForm(r, { slot_id: 0, custom_start: start, custom_end: end, phone: '9000000010', ...over });

test('custom time: stored exactly as picked, filed under the closest usual slot, priced like the same length slot', { skip }, async () => {
  const r = await shortRoom();
  const long = await m.createBooking(custom(r, '16:00', '18:30'), STAFF); // 2½ hours: plain price + 1 started extra hour (₹750)
  let full = await m.getBooking({ id: long.id });
  assert.deepEqual([full.slot_id, full.slot_start, full.slot_end, full.custom_time, full.extra_hours], [r.five, '16:00', '18:30', true, 1]);
  assert.equal(full.slot_label, '4:00 PM – 6:30 PM', 'the label shows exactly the picked time, not "+1 hr" on top');
  assert.equal(full.total, 2200 + 750);
  assert.equal(full.short_slot, false);
  await m.setStatus(long.id, 'cancelled', 'test');

  const ninety = await m.createBooking(custom(r, '17:00', '18:30'), STAFF); // 1½ hours before 9 PM: ₹300 less
  full = await m.getBooking({ id: ninety.id });
  assert.deepEqual([full.total, full.short_slot, full.short_discount], [1900, true, 300]);
  await m.setStatus(ninety.id, 'cancelled', 'test');

  const hour = await m.createBooking(custom(r, '17:00', '18:00'), STAFF); // 1 hour: ₹400 less
  full = await m.getBooking({ id: hour.id });
  assert.deepEqual([full.total, full.short_discount], [1800, 400]);
  await m.setStatus(hour.id, 'cancelled', 'test');

  const night = await m.createBooking(custom(r, '21:30', '23:00'), STAFF); // starts at 9 PM or later: no discount
  full = await m.getBooking({ id: night.id });
  assert.deepEqual([full.total, full.short_discount], [2200, 0]);
});

test('custom time: the website cannot book one, and extra hours do not go with it', { skip }, async () => {
  const r = await shortRoom();
  await assert.rejects(m.createBooking(custom(r, '17:00', '18:30'), CUSTOMER), /only be booked by the team/);
  await assert.rejects(m.createBooking(custom(r, '17:00', '18:30', { extra_hours: 1 }), STAFF), /Extra hours/);
  await assert.rejects(m.createBooking(roomForm(r, { slot_id: 0 }), STAFF), /time slot/);
  await assert.rejects(m.createBooking(custom(r, '17:00', ''), STAFF), /both the start and the end|end time/);
});

test('custom time: free slots around it re-split, the website sees it at once, and nothing overlaps', { skip }, async () => {
  const r = await shortRoom();
  const b = await m.createBooking(custom(r, '18:00', '20:00'), STAFF); // carried by 5:00 PM (60 min from 6:00); 7:15 PM is 75 min away
  const day = await occupancy.daySchedule([r.theatre], DATE);
  const five = day.find((x) => x.id === r.five)!, seven = day.find((x) => x.id === r.seven)!, late = day.find((x) => x.id === r.late)!;
  assert.deepEqual([five.status, five.start, five.end], ['booked', 18 * 60, 20 * 60]);
  // 7:15 PM slot moves after the custom booking (8:15 PM) and, with the closing slot fixed, becomes a 1-hour slot 8:15 - 9:15 PM.
  assert.deepEqual([seven.status, seven.short, seven.start, seven.end], ['open', true, 20 * 60 + 15, 21 * 60 + 15]);
  assert.equal(late.status, 'open');
  assert.equal(late.shifted, false);
  // A website guest books that short slot: 1 hour before 9 PM = ₹400 less.
  const guest = await m.createBooking(roomForm(r, { slot_id: r.seven, phone: '9000000011' }), CUSTOMER);
  assert.equal(guest.total, 2200 - 400);
  assert.ok(b.id);
});

test('custom time: a slot that overlaps the custom time cannot be booked from the website', { skip }, async () => {
  const r = await shortRoom();
  await m.createBooking(custom(r, '17:00', '19:00'), STAFF);
  await assert.rejects(m.createBooking(roomForm(r, { slot_id: r.five, phone: '9000000012' }), CUSTOMER), /just booked|not available/);
  // 7:15 PM starts 15 minutes after the custom booking ends: free.
  const ok = await m.createBooking(roomForm(r, { slot_id: r.seven, phone: '9000000013' }), CUSTOMER);
  assert.ok(ok.id);
});

test('custom time: 15 minutes must stay clear of other bookings', { skip }, async () => {
  const r = await shortRoom();
  await m.createBooking(custom(r, '17:00', '19:00'), STAFF);
  await assert.rejects(m.createBooking(custom(r, '19:10', '21:00', { phone: '9000000014' }), STAFF), /15 minutes/);
  const ok = await m.createBooking(custom(r, '19:15', '21:00', { phone: '9000000015' }), STAFF);
  assert.ok(ok.id);
  await assert.rejects(m.createBooking(custom(r, '17:30', '18:30', { phone: '9000000016' }), STAFF), /another booking|usual slots/);
});

test('custom time: must end by the room closes (23:00) and last at least an hour', { skip }, async () => {
  const r = await shortRoom();
  await assert.rejects(m.createBooking(custom(r, '22:00', '23:30'), STAFF), /closes at 11:00 PM/);
  await assert.rejects(m.createBooking(custom(r, '17:00', '17:45'), STAFF), /at least 60 minutes/);
  const ok = await m.createBooking(custom(r, '22:00', '23:00'), STAFF);
  assert.ok(ok.id);
});

test('custom time: two bookings at the same moment, only one wins', { skip }, async () => {
  const r = await shortRoom();
  const results = await Promise.allSettled([
    m.createBooking(custom(r, '17:00', '19:00', { phone: '9000000017' }), STAFF),
    m.createBooking(custom(r, '18:00', '20:00', { phone: '9000000018' }), STAFF),
    m.createBooking(roomForm(r, { slot_id: r.five, phone: '9000000019' }), CUSTOMER),
  ]);
  assert.equal(results.filter((x) => x.status === 'fulfilled').length, 1);
});

test('custom time: editing keeps or changes the time, and the form round-trip does not revert it', { skip }, async () => {
  const r = await shortRoom();
  const b = await m.createBooking(custom(r, '17:00', '18:30'), STAFF);
  let full = await m.getBooking({ id: b.id });
  // Closing / editing sends the booking back as form input: the custom time must come back with it.
  const input = { ...m.bookingToInput(full), advance: 0 };
  assert.deepEqual([input.custom_start, input.custom_end], ['17:00', '18:30']);
  await m.updateBooking(b.id, input, STAFF);
  full = await m.getBooking({ id: b.id });
  assert.deepEqual([full.slot_start, full.slot_end, full.custom_time, full.total], ['17:00', '18:30', true, 1900]);
  // Changing only the end time is a real change (not "same time").
  await m.updateBooking(b.id, { ...input, custom_end: '19:00' }, STAFF);
  full = await m.getBooking({ id: b.id });
  assert.deepEqual([full.slot_end, full.slot_label, full.total], ['19:00', '5:00 PM – 7:00 PM', 2200]);
  // Switching back to a usual slot.
  await m.updateBooking(b.id, { ...input, custom_start: '', custom_end: '', slot_id: r.seven }, STAFF);
  full = await m.getBooking({ id: b.id });
  assert.deepEqual([full.custom_time, full.slot_id, full.slot_start, full.slot_end], [false, r.seven, '19:15', '21:15']);
  // The booking can move to a custom time that overlaps its own old one.
  await m.updateBooking(b.id, { ...input, custom_start: '19:00', custom_end: '21:00', slot_id: r.seven }, STAFF);
  full = await m.getBooking({ id: b.id });
  assert.deepEqual([full.custom_time, full.slot_start, full.slot_end], [true, '19:00', '21:00']);
});

test('custom time: cancelling it puts the slots back to their usual times', { skip }, async () => {
  const r = await shortRoom();
  const b = await m.createBooking(custom(r, '18:00', '20:00'), STAFF);
  assert.equal((await occupancy.daySchedule([r.theatre], DATE)).find((x) => x.id === r.seven)!.shifted, true);
  await m.setStatus(b.id, 'cancelled', 'test');
  const seven = (await occupancy.daySchedule([r.theatre], DATE)).find((x) => x.id === r.seven)!;
  assert.deepEqual([seven.status, seven.shifted, seven.short, seven.start], ['open', false, false, 19 * 60 + 15]);
});

// ---- Team reports (daily revenue at 3 AM, tomorrow's bookings at 10 PM) ----
test('daily report: the figures are the Revenue tab figures, per branch and per payment type', { skip }, async () => {
  const reports = await import('../lib/server/reports.ts');
  const today = todayIST();
  const b = await m.createBooking(form({ booking_date: today, advance: 500, payment_method: 'cash', phone: '9000000031' }), STAFF);
  await m.addPayment(b.id, 300, 'upi', 'more', 'Test');
  await m.createBooking(form({ booking_date: today, slot_id: fx.other, advance: 200, payment_method: 'upi', phone: '9000000032' }), STAFF);
  const v = await reports.dailyReportVars(today);
  const rev = await revenue.revenueReport(today, today);
  assert.equal(v.length, 8);
  assert.equal(v[1], `₹${rev.received.total.toLocaleString('en-IN')}`);
  assert.equal(rev.received.total, 1000);
  assert.match(v[2], /Cash ₹500/);
  assert.match(v[2], /UPI ₹500/);
  const branchSum = rev.receivedByBranch.reduce((a: number, x: any) => a + x.amount, 0);
  assert.equal(branchSum, rev.received.total, 'the branches add up to the total');
  assert.match(v[4], /2 bookings: 0 closed, 2 not closed yet/);
});

test('tomorrow list: one entry per branch, sorted by time, with branch totals; cancelled and unpaid holds are left out', { skip }, async () => {
  const reports = await import('../lib/server/reports.ts');
  const a = await m.createBooking(form({ phone: '9000000041', advance: 500 }), STAFF);
  const c = await m.createBooking(form({ slot_id: fx.other, phone: '9000000042', advance: 100 }), STAFF);
  await m.setStatus(c.id, 'cancelled', 'test');
  await m.createBooking(form({ slot_id: fx.second, phone: '9000000043' }), CUSTOMER); // awaiting payment: not listed
  const msgs = await reports.tomorrowListMessages(DATE);
  const here = msgs.filter((x) => x.vars[3].includes('1)'));
  assert.equal(here.length, 1);
  const full = await m.getBooking({ id: a.id });
  assert.match(here[0].vars[3], new RegExp(`^1\\) ${full.slot_label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  assert.ok(!here[0].vars[3].includes('2)'));
  assert.equal(here[0].vars[2], '1');
  assert.match(here[0].vars[4], /Advance received ₹500/);
  assert.equal(msgs.length, (await db.q('SELECT 1 FROM branches WHERE is_active')).length, 'every branch gets a message, even without bookings');
  for (const x of msgs) assert.equal(x.vars.length, 6);
});

test('tomorrow list: a long branch list is split in parts that each fit one message', { skip }, async () => {
  const reports = await import('../lib/server/reports.ts');
  const r = await shortRoom();
  for (let i = 0; i < 3; i++) {
    for (const slot of [r.five, r.seven, r.late]) {
      await m.createBooking(roomForm(r, { slot_id: slot, booking_date: addDays(DATE, 40 + i), phone: `90000001${i}${slot % 10}`, special_person_name: 'A very long celebration name here', advance: 100 }), STAFF);
    }
  }
  // 9 bookings on three different days: pile them onto one day with custom times to reach the limit.
  const day = addDays(DATE, 60);
  for (const [s, e] of [['17:00', '18:00'], ['18:15', '19:15'], ['19:30', '20:30'], ['20:45', '21:45']]) {
    await m.createBooking(roomForm(r, { slot_id: 0, custom_start: s, custom_end: e, booking_date: day, phone: '9000000099', advance: 100 }), STAFF);
  }
  const msgs = (await reports.tomorrowListMessages(day)).filter((x) => x.vars[3].includes('1)'));
  assert.ok(msgs.length >= 1);
  for (const x of msgs) assert.ok(x.vars[3].replace(/\n/g, ' · ').length <= 600, 'one message stays under the WhatsApp limit');
});

test('tomorrow list: 21 bookings in one branch all go out, in parts, none lost or repeated', { skip }, async () => {
  const reports = await import('../lib/server/reports.ts');
  const day = addDays(DATE, 80);
  for (let n = 1; n <= 7; n++) {
    let t = await db.one<any>('SELECT id FROM theatres WHERE name=$1', [`TEST Many Room ${n}`]);
    if (!t) {
      t = await db.one<any>(`INSERT INTO theatres (branch_id, name, base_capacity, max_capacity, base_price, extra_person_price, extra_hour_price, sort_order, is_active)
        VALUES ($1,$2,6,12,1699,150,750,90,true) RETURNING id`, [fx.branch, `TEST Many Room ${n}`]);
      for (const [a, b] of [['10:00', '12:00'], ['12:15', '14:15'], ['14:30', '16:30']]) await db.q('INSERT INTO slots (theatre_id, start_time, end_time, is_active) VALUES ($1,$2,$3,true)', [t.id, a, b]);
      await db.q('INSERT INTO package_prices (package_id, theatre_id, price) VALUES ($1,$2,2200)', [fx.pkg, t.id]);
    }
    for (const sl of await db.q<any>('SELECT id FROM slots WHERE theatre_id=$1', [t.id])) {
      await m.createBooking(form({ theatre_id: t.id, guests: 6, slot_id: sl.id, booking_date: day, phone: `9000${n}0${sl.id % 100}`.padEnd(10, '1').slice(0, 10), customer_name: `Guest number ${n}`, special_person_name: 'A long celebration name', age_number: '25', advance: 100 }), STAFF);
    }
  }
  const msgs = (await reports.tomorrowListMessages(day)).filter((x) => x.vars[3].includes(') TEST') === false && /Many Room/.test(x.vars[3]));
  assert.ok(msgs.length >= 2, 'a long list is split in parts');
  const lines = msgs.flatMap((x) => x.vars[3].split('\n')).filter((l) => /Many Room/.test(l));
  assert.equal(lines.length, 21, 'every booking is in some part');
  assert.equal(new Set(lines).size, 21, 'no booking is repeated');
  msgs.forEach((x, i) => { assert.ok(x.vars[3].replace(/\n/g, ' · ').length <= 600); assert.match(x.vars[1], new RegExp(`part ${i + 1} of ${msgs.length}`)); });
});

test('report messages: sent with their own variables, recorded once, and a repeat is skipped', { skip }, async () => {
  const reports = await import('../lib/server/reports.ts');
  const wa = await import('../lib/server/whatsapp.ts');
  process.env.WHATSAPP_REPORT_NUMBER = '9876500123'; // a dummy number (the real one lives in the server's .env)
  const r1 = await reports.sendDailyReport(todayIST());
  assert.deepEqual(r1.messages, ['not_configured']); // no WhatsApp keys in tests: nothing really sent
  const logged = await db.q<any>("SELECT kind, to_phone, body FROM whatsapp_messages WHERE kind='daily_report'");
  assert.equal(logged.length, 1);
  assert.equal(logged[0].to_phone, '919876500123');
  assert.match(logged[0].body, /DAILY REPORT/);
  assert.ok(!logged[0].body.includes('{{'), 'every variable is filled');
  assert.ok(wa.whatsappConfigured() === false);
  delete process.env.WHATSAPP_REPORT_NUMBER;
});

test('custom time: two short custom bookings share one long usual slot, in order, 15 minutes apart', { skip }, async () => {
  const r = await shortRoom();
  const a = await m.createBooking(custom(r, '17:00', '18:00', { phone: '9000000051' }), STAFF);
  const b = await m.createBooking(custom(r, '18:15', '19:15', { phone: '9000000052' }), STAFF); // 5:00-7:00 PM slot already carries the first
  const fa = await m.getBooking({ id: a.id }), fb = await m.getBooking({ id: b.id });
  assert.deepEqual([fa.slot_id, fb.slot_id], [r.five, r.five]);
  assert.deepEqual([fb.slot_start, fb.slot_end], ['18:15', '19:15']);
  // The day: both are shown as booked at their own times; the 7:15 PM slot is pushed 15 minutes after the second.
  const day = await occupancy.daySchedule([r.theatre], DATE);
  assert.equal(day.find((x) => x.id === r.five)!.status, 'booked');
  const seven = day.find((x) => x.id === r.seven)!;
  assert.ok(seven.status !== 'open' || seven.start >= 19 * 60 + 15 + 15, `the 7:15 PM slot must clear the second booking: ${seven.start}`);
  // A third custom booking cannot sit on top of either.
  await assert.rejects(m.createBooking(custom(r, '17:30', '18:30', { phone: '9000000053' }), STAFF), /15 minutes|another booking/);
  // Cancelling the first leaves the second in place (it now carries the slot) and frees its time.
  await m.setStatus(a.id, 'cancelled', 'test');
  const again = await occupancy.daySchedule([r.theatre], DATE);
  assert.equal(again.find((x) => x.id === r.five)!.status, 'booked');
  const free = await m.createBooking(custom(r, '17:00', '18:00', { phone: '9000000054' }), STAFF);
  assert.ok(free.id);
});

test('custom time: hours beyond 2 are billed as extra hours, the picked time stays exact, edit and close keep the total', { skip }, async () => {
  const r = await shortRoom();
  assert.equal((await db.one<any>('SELECT extra_hour_price FROM theatres WHERE id=$1', [r.theatre])).extra_hour_price, 750);
  const exactly2 = await m.createBooking(custom(r, '17:00', '19:00', { phone: '9000000061' }), STAFF);
  assert.equal((await m.getBooking({ id: exactly2.id })).total, 2200, 'exactly 2 hours: plain price');
  await m.setStatus(exactly2.id, 'cancelled', 'test');

  const four = await m.createBooking(custom(r, '17:00', '21:00', { phone: '9000000062' }), STAFF); // 4 hours = base + 2 extra hours
  let full = await m.getBooking({ id: four.id });
  assert.deepEqual([full.extra_hours, full.total, full.slot_start, full.slot_end, full.slot_label], [2, 2200 + 2 * 750, '17:00', '21:00', '5:00 PM – 9:00 PM']);
  // The day shows exactly 5:00 - 9:00 PM (the billed hours are not added to the time a second time).
  const day = await occupancy.daySchedule([r.theatre], DATE);
  const carried = day.find((x) => x.id === r.five)!;
  assert.deepEqual([carried.status, carried.start, carried.end], ['booked', 17 * 60, 21 * 60]);
  // Edit / close round trip: the form input has no extra hours for a custom time, the total is still the same.
  const input = { ...m.bookingToInput(full), advance: 0 };
  assert.equal(input.extra_hours, 0);
  await m.updateBooking(four.id, input, STAFF);
  full = await m.getBooking({ id: four.id });
  assert.deepEqual([full.extra_hours, full.total, full.slot_end], [2, 2200 + 2 * 750, '21:00']);
  // Longer than 4 hours is refused.
  await m.setStatus(four.id, 'cancelled', 'test');
  await assert.rejects(m.createBooking(custom(r, '17:00', '22:00', { phone: '9000000063' }), STAFF), /at most 4 hours/);
  // 3 hours 15 minutes: the started hour counts (2 extra hours).
  const odd = await m.createBooking(custom(r, '17:00', '20:15', { phone: '9000000064' }), STAFF);
  assert.deepEqual([(await m.getBooking({ id: odd.id })).extra_hours], [2]);
});

test('messages: the number and the branch message name come from the booking; reports use the message name and tag the number', { skip }, async () => {
  const reports = await import('../lib/server/reports.ts');
  const wa = await import('../lib/server/whatsapp.ts');
  const branch = await db.one<any>('SELECT name, message_name FROM branches WHERE id=$1', [fx.branch]);
  await db.q("UPDATE branches SET message_name='Test Road, Test Area' WHERE id=$1", [fx.branch]);
  try {
    const b = await m.createBooking(form({ age_number: '30', phone: '9000000071', advance: 100 }), STAFF);
    const full = await m.getBooking({ id: b.id });
    assert.equal(full.age_number, '30');
    assert.equal(full.branch_message_name, 'Test Road, Test Area');
    const text = wa.composeText('confirmation', full);
    assert.match(text, /Branch: Test Road, Test Area\n/);
    assert.match(text, /Age \/ Anniversary: 30\n/);
    const msg = (await reports.tomorrowListMessages(DATE)).find((x) => x.vars[1] === 'Test Road, Test Area');
    assert.ok(msg, 'the list header uses the message name');
    assert.match(msg!.vars[3], /Age\/Anniv 30/);
    assert.match((await reports.dailyReportVars(todayIST()))[3], /Test Road, Test Area ₹/);
    // Empty message name: the branch's own name.
    await db.q("UPDATE branches SET message_name='' WHERE id=$1", [fx.branch]);
    assert.equal((await m.getBooking({ id: b.id })).branch_message_name, branch.name);
  } finally {
    await db.q('UPDATE branches SET message_name=$2 WHERE id=$1', [fx.branch, branch.message_name]);
  }
});

// ---- Split payments (half UPI, half cash), the Revenue tab's split, sorting, and the admin login (Dec 2026) ----
test('a new booking can take its advance part UPI, part cash: two advance payments, and the advance is their sum', { skip }, async () => {
  const b = await m.createBooking(form({ advance: 0, advance_upi: 300, advance_cash: 200 }), STAFF);
  assert.equal(b.amount_paid, 500);
  const pays = await db.q<any>('SELECT method, amount, kind FROM payments WHERE booking_id=$1 ORDER BY method', [b.id]);
  assert.deepEqual(pays.map((p) => [p.method, p.amount, p.kind]), [['cash', 200, 'advance'], ['upi', 300, 'advance']]);
  assert.equal(Number((await m.getBooking({ id: b.id })).advance_paid), 500, 'the WhatsApp bill shows the whole advance');
  // Only UPI given: one payment. More than the total: refused, not trimmed.
  const one = await m.createBooking(form({ slot_id: fx.second, advance_upi: 400 }), STAFF);
  assert.deepEqual((await db.q<any>('SELECT method FROM payments WHERE booking_id=$1', [one.id])).map((p) => p.method), ['upi']);
  await assert.rejects(m.createBooking(form({ slot_id: fx.other, advance_upi: fx.price, advance_cash: 1 }), STAFF), /more than the booking total/);
  await assert.rejects(m.createBooking(form({ slot_id: fx.other, advance_upi: 0, advance_cash: 0 }), STAFF), /at least ₹1/);
});

test('a final payment split UPI + cash is saved as two final payments, all or nothing', { skip }, async () => {
  const b = await m.createBooking(form({ advance_upi: 100 }), STAFF);
  await m.addPayments(b.id, [{ method: 'upi', amount: 250 }, { method: 'cash', amount: 150 }], 'Final payment on completion', 'Test staff', 'final');
  await m.setStatus(b.id, 'completed', 'Test staff');
  const pays = await db.q<any>('SELECT method, amount, kind FROM payments WHERE booking_id=$1 ORDER BY id', [b.id]);
  assert.deepEqual(pays.map((p) => [p.method, p.amount, p.kind]), [['upi', 100, 'advance'], ['upi', 250, 'final'], ['cash', 150, 'final']]);
  assert.equal((await m.getBooking({ id: b.id })).amount_paid, 500);
  // A bad part saves nothing.
  await assert.rejects(m.addPayments(b.id, [{ method: 'upi', amount: 50 }, { method: 'card', amount: 50 }], 'x', 'Test staff'));
  assert.equal((await m.getBooking({ id: b.id })).amount_paid, 500);
  // Added after completion = final; added while still open (before the day) = advance.
  await m.addPayment(b.id, 10, 'cash', 'late', 'Test staff');
  assert.equal((await db.one<any>('SELECT kind FROM payments WHERE booking_id=$1 ORDER BY id DESC LIMIT 1', [b.id])).kind, 'final');
  const later = await m.createBooking(form({ slot_id: fx.second, advance_upi: 100 }), STAFF);
  await m.addPayment(later.id, 200, 'upi', '2nd advance', 'Test staff');
  assert.equal((await db.one<any>('SELECT kind FROM payments WHERE booking_id=$1 ORDER BY id DESC LIMIT 1', [later.id])).kind, 'advance');
});

test('the balance collected on the booking day with "Add payment" (then Complete with nothing more) counts as completed', { skip }, async () => {
  const today = todayIST();
  const b = await m.createBooking(form({ booking_date: today, slot_id: fx.other, advance_upi: 500 }), STAFF);
  await m.addPayments(b.id, [{ method: 'cash', amount: 900 }, { method: 'upi', amount: 300 }], '', 'Test staff');
  await m.setStatus(b.id, 'completed', 'Test staff');
  const kinds = await db.q<any>('SELECT amount, kind FROM payments WHERE booking_id=$1 ORDER BY id', [b.id]);
  assert.deepEqual(kinds.map((p) => [p.amount, p.kind]), [[500, 'advance'], [900, 'final'], [300, 'final']]);
  const r = await revenue.revenueReport(today, today, undefined, today);
  assert.deepEqual([r.collected.advance.total, r.collected.completed.total, r.collected.completed.cash], [500, 1200, 900]);
});

test('revenue split: advance + completed + website - refunds = total received = UPI + cash', { skip }, async () => {
  const today = todayIST();
  // Completed today: 200 UPI + 100 cash advance, then 400 UPI + 300 cash at completion.
  const done = await m.createBooking(form({ advance_upi: 200, advance_cash: 100 }), STAFF);
  await m.addPayments(done.id, [{ method: 'upi', amount: 400 }, { method: 'cash', amount: 300 }], 'Final payment on completion', 'Test staff', 'final');
  await m.setStatus(done.id, 'completed', 'Test staff');
  // A later booking: 300 cash advance, cancelled with 100 refunded in cash.
  const gone = await m.createBooking(form({ slot_id: fx.second, advance_cash: 300 }), STAFF);
  await m.setStatus(gone.id, 'cancelled', 'Test staff', { reason: 'test', refund: 100, refund_method: 'cash' });
  // A website booking, confirmed with a 500 UPI advance.
  const web = await m.createBooking(form({ slot_id: fx.other, phone: '9000000051' }), CUSTOMER);
  await m.setStatus(web.id, 'confirmed', 'Test staff');
  await m.addPayment(web.id, 500, 'upi', 'Advance (verified screenshot)', 'Test staff');
  await expenses.addExpense({ id: 1, name: 'Admin', username: 'admin', role: 'admin', branch_id: null } as const, { spent_on: today, branch_id: fx.branch, name: 'Balloons', amount: 250 });

  const r = await revenue.revenueReport(today, today, undefined, today);
  const c = r.collected;
  assert.deepEqual([c.advance.upi, c.advance.cash, c.advance.total, c.advance.bookings], [200, 400, 600, 2]);
  assert.deepEqual([c.completed.upi, c.completed.cash, c.completed.total, c.completed.bookings], [400, 300, 700, 1]);
  assert.deepEqual([c.website.upi, c.website.cash, c.website.total, c.website.bookings], [500, 0, 500, 1]);
  assert.deepEqual([c.refunds.cash, c.refunds.total], [100, 100]);
  const by = (label: string) => r.received.methods.find((x: any) => x.label === label)?.amount ?? 0;
  assert.equal(r.received.total, 1700);
  assert.equal(c.advance.total + c.completed.total + c.website.total - c.refunds.total, r.received.total);
  assert.equal(by('upi') + by('cash'), r.received.total);
  assert.equal(by('upi'), c.advance.upi + c.completed.upi + c.website.upi - c.refunds.upi);
  assert.equal(by('cash'), c.advance.cash + c.completed.cash + c.website.cash - c.refunds.cash);
  assert.equal(r.netReceived, 1700 - 250);
});

test('bookings list: sorts by the chosen column, both ways, and the date order can run from today forward', { skip }, async () => {
  const list = await import('../lib/server/booking-list.ts');
  const admin = { id: 1, name: 'Admin', username: 'admin', role: 'admin', branch_id: null } as any;
  await m.createBooking(form({ booking_date: addDays(DATE, 2), advance_upi: 300, phone: '9000000061' }), STAFF);
  await m.createBooking(form({ booking_date: DATE, advance_upi: 100, phone: '9000000062' }), STAFF);
  await m.createBooking(form({ booking_date: addDays(DATE, 1), advance_upi: 200, phone: '9000000063' }), STAFF);
  const dates = async (qs: string) => (await list.listBookings(list.parseFilters(`http://x/?${qs}`), admin)).rows.map((b: any) => String(b.booking_date).slice(0, 10));
  const paid = async (qs: string) => (await list.listBookings(list.parseFilters(`http://x/?${qs}`), admin)).rows.map((b: any) => b.amount_paid);
  assert.deepEqual(await dates('sort=date&dir=asc'), [DATE, addDays(DATE, 1), addDays(DATE, 2)]);
  assert.deepEqual(await dates('sort=date&dir=desc'), [addDays(DATE, 2), addDays(DATE, 1), DATE]);
  assert.deepEqual(await dates(''), [addDays(DATE, 2), addDays(DATE, 1), DATE], 'no choice = newest first, as before');
  assert.deepEqual(await paid('sort=paid&dir=asc'), [100, 200, 300]);
  assert.deepEqual(await paid('sort=paid&dir=desc'), [300, 200, 100]);
  // An unknown column cannot reach the SQL: it falls back to the date.
  assert.deepEqual(await dates('sort=1;DROP TABLE bookings&dir=asc'), [DATE, addDays(DATE, 1), addDays(DATE, 2)]);
});

test('server start: older payments get labelled, and a changed admin password is not reset (unless asked)', { skip }, async () => {
  // Payments saved before labels existed: an advance + the completion payment, and a booking whose balance was taken
  // with "Add payment" on the day (no completion note) before it was completed.
  const b = await m.createBooking(form({ advance_upi: 100 }), STAFF);
  await db.q("INSERT INTO payments (booking_id, amount, method, note, recorded_by) VALUES ($1, 50, 'cash', 'Final payment on completion', 'old')", [b.id]);
  const day = await m.createBooking(form({ slot_id: fx.second, booking_date: todayIST(), advance_upi: 500 }), STAFF);
  await db.q("INSERT INTO payments (booking_id, amount, method, note, recorded_by, created_at) VALUES ($1, 900, 'cash', '', 'old', now() + interval '1 second')", [day.id]);
  await db.q("UPDATE bookings SET status='completed', closed_at=now() + interval '2 seconds' WHERE id=$1", [day.id]);
  await db.q("UPDATE payments SET kind='' WHERE booking_id IN ($1, $2)", [b.id, day.id]);
  const setup = (extra: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, ['scripts/db-setup.js'], { cwd: root, encoding: 'utf8',
      env: { ...process.env, DATABASE_URL: TEST_URL, DATABASE_SSL: 'false', ADMIN_USERNAME: 'starttest', ADMIN_PASSWORD: 'start-password-123', ADMIN_PASSWORD_RESET: '', ...extra } });
    assert.equal(r.status, 0, `db-setup failed:\n${r.stdout}\n${r.stderr}`);
    return r.stdout;
  };
  try {
    assert.match(setup(), /created/);
    const kinds = await db.q<any>('SELECT note, kind FROM payments WHERE booking_id=$1 ORDER BY id', [b.id]);
    assert.deepEqual(kinds.map((p) => p.kind), ['advance', 'final']);
    const dayKinds = await db.q<any>('SELECT kind FROM payments WHERE booking_id=$1 ORDER BY created_at, id', [day.id]);
    assert.deepEqual(dayKinds.map((p) => p.kind), ['advance', 'final']);

    await db.q("UPDATE users SET password_hash='changed-in-admin' WHERE username='starttest'");
    assert.match(setup(), /password kept/);
    assert.equal((await db.one<any>("SELECT password_hash FROM users WHERE username='starttest'")).password_hash, 'changed-in-admin');
    assert.match(setup({ ADMIN_PASSWORD_RESET: '1' }), /password reset/);
    assert.notEqual((await db.one<any>("SELECT password_hash FROM users WHERE username='starttest'")).password_hash, 'changed-in-admin');
  } finally {
    await db.q("DELETE FROM users WHERE username='starttest'");
  }
});
