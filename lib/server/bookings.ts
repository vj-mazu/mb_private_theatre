import 'server-only';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import { q, one, tx, audit } from './db';
import { getSettings } from './catalog';
import { invalidateContent } from './cache';
import { reserveTime, reserveCustomTime } from './occupancy';
import { sendConfirmation, sendWhatsApp, teamNumber } from './whatsapp';
import { MAX_EXTRA_HOURS, customExtraHours, shortPackagePrice, shortSlotDiscount, addonForBranch, addonItem, entryChoices, entryItem, forBranch, includedGuests, packageBase, priceTiers, isValidPhone, cakeCharge, kgLabel, normalizeKg, CAKE_MAX_KG, CAKE_MIN_KG, computeQuote, couponDiscount, isSlotExpired, slotLabel, todayIST, type BookingItem, addMonths, isRealDate, inr } from '../booking-rules';

export class BookingError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

type Actor = { kind: 'customer' } | { kind: 'staff'; name: string; role: 'admin' | 'staff' | 'manager'; branch_id: number | null };
const actorName = (a: Actor) => (a.kind === 'customer' ? 'customer' : a.name);

const PHONE_MSG = 'Enter a valid 10-digit mobile number';
// Exactly 10 digits (an optional +91 / 0 prefix is accepted); longer numbers are rejected, not truncated.
export function strictPhone(v: string): string {
  const d = String(v || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) return d.slice(2);
  if (d.length === 11 && d.startsWith('0')) return d.slice(1);
  return d; // anything else must already be exactly 10 digits
}
const phone = z.string().transform(strictPhone).refine(isValidPhone, PHONE_MSG);
const optionalPhone = z.string().optional().default('').transform(strictPhone).refine((v) => v === '' || isValidPhone(v), PHONE_MSG);

const bookingInput = z.object({
  branch_id: z.coerce.number().int().positive(),
  theatre_id: z.coerce.number().int().positive(),
  slot_id: z.coerce.number().int().min(0).optional().default(0), // 0 only with a custom time (the server picks the usual slot it is filed under)
  custom_start: z.string().trim().regex(/^\d{1,2}:\d{2}$/, 'Choose the start time').optional().or(z.literal('')).default(''), // team only: "HH:MM"
  custom_end: z.string().trim().regex(/^\d{1,2}:\d{2}$/, 'Choose the end time').optional().or(z.literal('')).default(''),
  booking_date: z.string().refine(isRealDate, 'Choose a valid date'),
  customer_name: z.string().trim().min(2, 'Enter the name').max(80),
  phone,
  whatsapp: optionalPhone,
  email: z.string().trim().max(120).optional().default(''),
  special_person_name: z.string().trim().max(80).optional().default(''),
  occasion: z.string().trim().max(60).optional().default(''),
  age_number: z.string().trim().max(20, 'Age / anniversary number is too long').optional().default(''),
  package_id: z.coerce.number().int().positive().nullable().optional().default(null),
  guests: z.coerce.number().int().min(1).max(500), // the website also checks the room's maximum
  extra_hours: z.coerce.number().int().min(0).max(MAX_EXTRA_HOURS, `At most ${MAX_EXTRA_HOURS} extra hours`).optional().default(0),
  cake_id: z.coerce.number().int().positive().nullable().optional().default(null),
  cake_kg: z.coerce.number().min(CAKE_MIN_KG, 'Cake must be at least 0.5 kg').max(CAKE_MAX_KG, 'Cake can be at most 5 kg')
    .refine((v) => Number.isInteger(v * 2), 'Cake weight must be in 0.5 kg steps').optional().default(0.5),
  addons: z.array(z.object({ addon_id: z.coerce.number().int().positive(), qty: z.coerce.number().int().min(1).max(20) })).max(40).optional().default([]),
  entry_addon_id: z.coerce.number().int().positive().nullable().optional().default(null), // free car / cart entry
  custom_items: z.array(z.object({ name: z.string().trim().min(1).max(80), price: z.coerce.number().int().min(0), qty: z.coerce.number().int().min(1).max(50).default(1) })).max(30).optional().default([]),
  coupon_code: z.string().trim().toUpperCase().max(30).optional().default(''),
  discount: z.coerce.number().int().min(0).optional().default(0), // staff only
  source: z.enum(['website', 'whatsapp', 'phone', 'walkin', 'instagram', 'other']).optional().default('website'),
  advance: z.coerce.number().int().min(0).optional().default(0), // staff only (older single-amount form)
  payment_method: z.enum(['upi', 'cash']).optional().default('upi'),
  // Staff only: the advance split by how it was paid. When either is given, these replace advance + payment_method.
  advance_upi: z.coerce.number().int().min(0).optional(),
  advance_cash: z.coerce.number().int().min(0).optional(),
  notes: z.string().trim().max(1000).optional().default(''),
});
type BookingInput = z.infer<typeof bookingInput>;

type Reserved = { start: string; end: string; startMin: number; short: boolean };
const pad = (t: string) => { const [h, m] = String(t || '').split(':'); return h === undefined || m === undefined ? '' : `${h.padStart(2, '0')}:${m}`; };
/** The booking asks for its own start/end instead of a usual slot. Both or neither must be given. */
function customOf(input: BookingInput, actor: Actor) {
  const start = pad(input.custom_start), end = pad(input.custom_end);
  if (!start && !end) {
    if (!input.slot_id) throw new BookingError('Choose a time slot');
    return null;
  }
  if (actor.kind !== 'staff') throw new BookingError('Custom times can only be booked by the team', 403);
  if (!start || !end) throw new BookingError('Choose both the start and the end time');
  if (input.extra_hours > 0) throw new BookingError('Extra hours are not used with a custom time: set the end time instead');
  return { start, end };
}

/** Ticket numbers count up per branch: MBEC-01, MBEC-02 ... The branch is locked while the number is taken, so two bookings never share one. */
async function nextRef(branchSlug: string, c: PoolClient) {
  const code = branchSlug.split('-').map((p) => p[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'MB';
  const prefix = `MB${code}`;
  await q('SELECT pg_advisory_xact_lock(hashtext($1))', [`ref:${prefix}`], c);
  const r = await one<{ n: number }>(
    `SELECT COALESCE(MAX(substr(ref, $1::int)::int), 0) + 1 AS n FROM bookings WHERE ref LIKE $2 AND ref ~ $3`,
    [prefix.length + 2, `${prefix}-%`, `^${prefix}-[0-9]{2,5}$`], c);
  return `${prefix}-${String(r?.n ?? 1).padStart(2, '0')}`;
}

/** Cancels website holds whose payment window has passed, freeing the slot and any held coupon usage. */
export async function releaseExpiredHolds(ex?: PoolClient) {
  const released = await q<any>(
    `UPDATE bookings SET status='cancelled', cancel_reason='Payment not completed in time', updated_at=now()
     WHERE status='awaiting_payment' AND hold_expires_at IS NOT NULL AND hold_expires_at < now()
     RETURNING id, ref, coupon_code, customer_name, phone, email, occasion, booking_date, slot_label, package_name, total, branch_id, theatre_id`,
    [], ex
  );
  // A guest who reached the payment page and left without paying becomes an enquiry, so the team can call them.
  const alerts: { vars: string[]; branch: string }[] = [];
  for (const r of released) {
    try {
      const info = await one<{ branch: string; room: string }>(
        'SELECT b.name AS branch, t.name AS room FROM branches b, theatres t WHERE b.id=$1 AND t.id=$2', [r.branch_id, r.theatre_id], ex);
      const date = String(r.booking_date instanceof Date ? r.booking_date.toISOString() : r.booking_date).slice(0, 10);
      const [y, m, d] = date.split('-');
      const msg = `Left at the payment page without paying · ${r.ref}
${info?.room || ''}, ${info?.branch || ''} · ${d}/${m}/${y} · ${r.slot_label}
${r.package_name} · ₹${Number(r.total).toLocaleString("en-IN")}`;
      const ins = await one<{ id: number }>(
        `INSERT INTO enquiries (name, phone, email, branch, occasion, preferred_date, message)
         SELECT $1,$2,$3,$4,$5,$6,$7 WHERE NOT EXISTS (SELECT 1 FROM enquiries WHERE message LIKE $8) RETURNING id`,
        [r.customer_name, r.phone, r.email, info?.branch || '', r.occasion, date, msg, `%${r.ref}%`], ex);
      if (ins) alerts.push({ branch: info?.branch || '', vars: [r.customer_name, r.phone, [info?.branch, r.occasion, `${d}/${m}/${y}`].filter(Boolean).join(' · '), msg] });
    } catch (e) { console.error('abandoned-payment enquiry failed', e); }
  }
  for (const a of alerts) {
    try {
      const team = await teamNumber({ name: a.branch });
      if (team) await sendWhatsApp({ to: team, kind: 'enquiry_alert', vars: a.vars, branch: a.branch });
    } catch (e) { console.error(e); }
  }
  const counts = new Map<string, number>();
  for (const r of released) {
    if (r.coupon_code) counts.set(r.coupon_code, (counts.get(r.coupon_code) || 0) + 1);
  }
  for (const [code, n] of Array.from(counts.entries())) {
    await q('UPDATE coupons SET used_count = GREATEST(0, used_count - $2) WHERE code=$1', [code, n], ex);
  }
  if (counts.size) invalidateContent();
}

let lastRelease = 0;
/**
 * The same cleanup, at most every 20 s per server. Callers await it alongside their own reads (not after them),
 * so it adds no extra wait and still finishes before the response (serverless may freeze work left running).
 * Reads are correct even between runs: availability ignores expired holds and admin counts leave unpaid holds out;
 * booking creation still runs the full cleanup inside its own transaction.
 */
export async function releaseExpiredHoldsSoon(): Promise<void> {
  const now = Date.now();
  if (now - lastRelease < 20_000) return;
  lastRelease = now;
  try { await releaseExpiredHolds(); } catch (e) { lastRelease = 0; console.error('releaseExpiredHolds failed', e); }
}

/** `shortDiscount`: ₹ off the package for a short slot (see shortSlotDiscount); the room-only Custom price never changes. */
async function priceBooking(input: BookingInput, actor: Actor, ex: PoolClient, shortDiscount = 0) {
  const theatre = await one<any>(
    `SELECT t.*, b.slug AS branch_slug, b.name AS branch_name FROM theatres t JOIN branches b ON b.id=t.branch_id
     WHERE t.id=$1 AND t.branch_id=$2`, [input.theatre_id, input.branch_id], ex);
  if (!theatre) throw new BookingError('Selected theatre is not available');
  if (actor.kind === 'customer' && !theatre.is_active) throw new BookingError('Selected theatre is not available');
  if (actor.kind === 'staff' && actor.role === 'staff' && actor.branch_id && actor.branch_id !== input.branch_id) {
    throw new BookingError('You can only create bookings for your branch', 403);
  }

  const slot = await one<any>('SELECT * FROM slots WHERE id=$1 AND theatre_id=$2', [input.slot_id, input.theatre_id], ex);
  if (!slot) throw new BookingError('Selected time slot is not available');
  // Staff can enter any number of guests (large groups are arranged directly); the website keeps the room's maximum.
  if (actor.kind === 'customer' && input.guests > theatre.max_capacity) throw new BookingError(`${theatre.name} allows up to ${theatre.max_capacity} guests`);

  let packageName = 'Custom';
  let basePrice = theatre.base_price;
  let includesCake = false;
  let packageIncludes: string[] = [];
  let included = includedGuests(null, theatre);
  if (input.package_id) {
    const pkg = await one<any>(
      `SELECT p.name, p.includes, p.includes_cake, p.included_guests, p.couple_discount, pp.price FROM packages p JOIN package_prices pp ON pp.package_id=p.id AND pp.theatre_id=$2
       WHERE p.id=$1${actor.kind === 'customer' ? ' AND p.is_active AND NOT pp.hidden' : ''}`, [input.package_id, input.theatre_id], ex);
    if (!pkg) throw new BookingError('Selected package is not available for this theatre');
    packageName = pkg.name;
    basePrice = packageBase(shortPackagePrice(pkg.price, shortDiscount), pkg, input.guests);
    included = includedGuests(pkg, theatre);
    includesCake = pkg.includes_cake;
    packageIncludes = Array.isArray(pkg.includes) ? pkg.includes : [];
  } else {
    const custom = (await getSettings()).custom_package;
    if (actor.kind === 'customer' && !custom.enabled) throw new BookingError('Please choose a package');
    packageIncludes = custom.includes;
  }

  let cake: any = null;
  if (input.cake_id) {
    cake = await one<any>(`SELECT id, name, price, branch_id FROM cakes WHERE id=$1${actor.kind === 'customer' ? ' AND is_active' : ''}`, [input.cake_id], ex);
    if (!cake || (actor.kind === 'customer' && !forBranch(cake, input.branch_id))) throw new BookingError('Selected cake is not available');
    cake.label = `${cake.name} · ${kgLabel(normalizeKg(input.cake_kg))}`;
  }
  const cakeKg = cake ? normalizeKg(input.cake_kg) : 0.5;
  const cakePrice = cakeCharge(cake, cakeKg, includesCake);

  const items: BookingItem[] = [];
  if (input.addons.length) {
    const addons = await q<any>(`SELECT id, name, price, price_tiers, branch_prices, branch_id FROM addons WHERE id = ANY($1::int[])${actor.kind === 'customer' ? ' AND is_active' : ''}`, [input.addons.map((a) => a.addon_id)], ex);
    const seen = new Set<number>();
    for (const a of input.addons) {
      const raw = addons.find((x) => x.id === a.addon_id);
      if (!raw || (actor.kind === 'customer' && !forBranch(raw, input.branch_id))) throw new BookingError('One of the selected add-ons is no longer available');
      const found = addonForBranch(raw, input.branch_id); // this branch's own price, when set
      if (seen.has(found.id)) continue; // ignore duplicate lines
      seen.add(found.id);
      // Add-ons are always extras on top of the package (what the package includes is listed separately).
      // Pack-priced add-ons (fog pots) are charged at the pack price for the chosen pack.
      const item = addonItem(found, a.qty);
      if (!item) throw new BookingError(`${found.name}: choose one of ${priceTiers(found).map((t) => t.label).join(', ')}`);
      items.push(item);
    }
  }
  if (input.package_id) {
    const all = await q<any>(`SELECT id, name, price, price_tiers, branch_prices, branch_id FROM addons${actor.kind === 'customer' ? ' WHERE is_active' : ''} ORDER BY is_active DESC, id`, [], ex);
    // This branch's car / cart. Staff may also keep one a booking already has; the chosen one wins over a same-named one.
    const here = all.filter((a) => forBranch(a, input.branch_id) || (actor.kind === 'staff' && a.id === input.entry_addon_id))
      .sort((x, y) => Number(y.id === input.entry_addon_id) - Number(x.id === input.entry_addon_id));
    const choices = entryChoices({ includes: packageIncludes }, here);
    const entry = choices.find((a) => a.id === input.entry_addon_id);
    // Website guests must pick one; staff may leave it (older bookings have no choice stored).
    if (actor.kind === 'customer' && choices.length && !entry) throw new BookingError('Please choose car or cart entry');
    if (entry) items.push(entryItem(addonForBranch(entry, input.branch_id)));
  }
  if (actor.kind === 'staff') {
    for (const c of input.custom_items) items.push({ kind: 'custom', name: c.name, price: c.price, qty: c.qty });
  }

  const pre = computeQuote({
    basePrice, includesCake: false, baseCapacity: included, extraPersonPrice: theatre.extra_person_price,
    guests: input.guests, cakePrice, items, discount: 0, extraHours: input.extra_hours, extraHourPrice: theatre.extra_hour_price,
  });

  let discount = actor.kind === 'staff' ? input.discount : 0;
  let couponCode = '';
  if (input.coupon_code) {
    const c = await one<any>(
      `SELECT * FROM coupons WHERE code=$1 AND is_active AND (expires_on IS NULL OR expires_on >= CURRENT_DATE)
       AND (usage_limit IS NULL OR used_count < usage_limit)`, [input.coupon_code], ex);
    if (!c) throw new BookingError('This coupon code is not valid');
    if (pre.subtotal < c.min_amount) throw new BookingError(`Coupon needs a minimum booking of ₹${c.min_amount}`);
    discount += couponDiscount(c, pre.subtotal);
    couponCode = c.code;
  }

  const quote = computeQuote({
    basePrice, includesCake: false, baseCapacity: included, extraPersonPrice: theatre.extra_person_price,
    guests: input.guests, cakePrice, items, discount, extraHours: input.extra_hours, extraHourPrice: theatre.extra_hour_price,
  });

  return { theatre, slot, packageName, packageIncludes, cake, items, quote, couponCode, shortDiscount };
}

function assertSlotOpen(date: string, start: string, cutoff: number, actor: Actor) {
  if (date < todayIST()) throw new BookingError('This date has already passed');
  if (actor.kind === 'customer' && isSlotExpired(date, start, cutoff)) {
    throw new BookingError('This time slot has already started. Please pick another slot.');
  }
}

function assertWithinWindow(date: string, months: number) {
  if (date > addMonths(todayIST(), months)) throw new BookingError(`Bookings are open only for the next ${months} month${months === 1 ? '' : 's'}`);
}

function uniqueViolation(err: any) {
  return err?.code === '23505' && String(err?.constraint || '').includes('bookings_slot_unique');
}

export async function createBooking(raw: unknown, actor: Actor) {
  const parsed = bookingInput.parse(raw);
  const custom = customOf(parsed, actor);
  const settings = await getSettings();
  assertWithinWindow(parsed.booking_date, settings.booking.max_months_ahead);

  try {
    const booking = await tx(async (c) => {
      await releaseExpiredHolds(c);
      // A custom time is checked first: it also tells which usual slot the booking is filed under.
      let input = parsed;
      let time: Reserved;
      if (custom) {
        const r = await reserveCustomTime(c, parsed.theatre_id, parsed.booking_date, custom.start, custom.end);
        if (!r.ok) throw new BookingError(r.error, 409);
        input = { ...parsed, slot_id: r.slotId, extra_hours: customExtraHours(custom.start, custom.end) }; // hours beyond 2 are billed, the stored time stays as picked
        time = r;
      }
      let p = await priceBooking(input, actor, c);
      if (!custom) {
        const r = await reserveTime(c, input.theatre_id, input.booking_date, input.slot_id, input.extra_hours);
        if (!r.ok) throw new BookingError(r.error, 409);
        time = r;
      }
      const shortDiscount = shortSlotDiscount(p.theatre, time!.start, time!.end, time!.short);
      if (shortDiscount) p = await priceBooking(input, actor, c, shortDiscount);
      assertSlotOpen(input.booking_date, time!.start, settings.booking.slot_cutoff_minutes, actor);

      const isStaff = actor.kind === 'staff';
      // The advance, one payment per way it was paid (half UPI, half cash = two payments).
      const split = input.advance_upi !== undefined || input.advance_cash !== undefined;
      const parts: [string, number][] = !isStaff ? []
        : split ? [['upi', input.advance_upi || 0], ['cash', input.advance_cash || 0]]
          : [[input.payment_method, Math.min(input.advance, p.quote.total)]];
      const advance = parts.reduce((a, [, n]) => a + n, 0);
      // Team bookings need an advance of at least ₹1 (unless a full discount brought the total to ₹0).
      if (isStaff && p.quote.total >= 1 && advance < 1) throw new BookingError('Enter the advance received (at least ₹1)');
      if (split && advance > p.quote.total) throw new BookingError(`The advance (${inr(advance)}) is more than the booking total (${inr(p.quote.total)})`);
      const status = isStaff ? 'confirmed' : 'awaiting_payment';
      const holdExpires = isStaff ? null : new Date(Date.now() + settings.booking.hold_minutes * 60_000);

      let row: any = null;
      for (let attempt = 0; attempt < 3 && !row; attempt++) {
        row = await one<any>(
          `INSERT INTO bookings (ref, branch_id, theatre_id, slot_id, booking_date, slot_label, customer_name, phone, whatsapp, email,
             special_person_name, occasion, package_id, package_name, base_amount, guests, extra_persons, extra_person_amount,
             cake_name, cake_amount, items, items_amount, coupon_code, discount, total, amount_paid, status, source, hold_expires_at, notes, created_by, cake_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32)
           ON CONFLICT (ref) DO NOTHING RETURNING *`,
          [await nextRef(p.theatre.branch_slug, c), input.branch_id, input.theatre_id, input.slot_id, input.booking_date,
            slotLabel(time!.start, time!.end, custom ? 0 : input.extra_hours), input.customer_name, input.phone, input.whatsapp || input.phone, input.email,
            input.special_person_name, input.occasion, input.package_id, p.packageName, p.quote.base, input.guests, p.quote.extraPersons,
            p.quote.extraPersonAmount, p.cake?.label || '', p.quote.cakeAmount, JSON.stringify(p.items), p.quote.itemsAmount,
            p.couponCode, p.quote.discount, p.quote.total, advance, status, isStaff ? input.source : 'website', holdExpires,
            input.notes, actorName(actor), p.cake?.id ?? null], c);
      }
      if (!row) throw new BookingError('Could not generate a booking reference, please retry', 500);
      await q('UPDATE bookings SET cake_kg=$2, package_includes=$3, extra_hours=$4, extra_hour_amount=$5, slot_start=$6, slot_end=$7, short_slot=$8, short_discount=$9, age_number=$10, custom_time=$11 WHERE id=$1',
        [row.id, normalizeKg(input.cake_kg), JSON.stringify(p.packageIncludes), p.quote.extraHours, p.quote.extraHourAmount, time!.start, time!.end, time!.short, shortDiscount, input.age_number, !!custom], c);

      for (const [method, amount] of parts) {
        if (amount > 0) {
          await q("INSERT INTO payments (booking_id, amount, method, note, recorded_by, kind) VALUES ($1,$2,$3,$4,$5,'advance')",
            [row.id, amount, method, 'Advance', actorName(actor)], c);
        }
      }
      if (p.couponCode) {
        const inc = await one('UPDATE coupons SET used_count = used_count + 1 WHERE code=$1 AND (usage_limit IS NULL OR used_count < usage_limit) RETURNING code', [p.couponCode], c);
        if (!inc) throw new BookingError('This coupon has reached its usage limit', 409);
        invalidateContent();
      }
      await q('INSERT INTO booking_events (booking_id, actor, action, details) VALUES ($1,$2,$3,$4)',
        [row.id, actorName(actor), 'created', JSON.stringify({ source: row.source, total: row.total })], c);
      return row;
    });

    if (actor.kind === 'staff') {
      const full = await getBooking({ id: booking.id });
      if (full) await sendConfirmation(full);
    }
    return booking;
  } catch (err) {
    if (uniqueViolation(err)) throw new BookingError('This slot was just booked. Please choose another slot.', 409);
    throw err;
  }
}

/** Staff edit: re-prices the booking from the submitted form (date/slot changes = reschedule). */
export async function updateBooking(id: number, raw: unknown, actor: Extract<Actor, { kind: 'staff' }>) {
  const parsed = bookingInput.parse(raw);
  const custom = customOf(parsed, actor);
  const months = (await getSettings()).booking.max_months_ahead;
  try {
    return await tx(async (c) => {
      const before = await one<any>('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [id], c);
      if (!before) throw new BookingError('Booking not found', 404);
      if (before.is_deleted) throw new BookingError('Deleted bookings cannot be edited');
      if (before.status === 'completed') throw new BookingError('Completed bookings cannot be edited');
      if (before.status === 'cancelled') throw new BookingError('Cancelled bookings cannot be edited');
      // The form's discount is the full discount; a coupon is only applied again when a new code is entered.
      let input = parsed;
      const couponChanged = Boolean(input.coupon_code) && input.coupon_code !== before.coupon_code;
      const couponRemoved = Boolean(before.coupon_code) && !input.coupon_code;
      // Same date, room and time (the same custom start/end, or the same slot and extra hours): the booking keeps its time.
      const sameTime = before.booking_date === input.booking_date && before.theatre_id === input.theatre_id
        && (custom
          ? before.custom_time && pad(before.slot_start) === custom.start && pad(before.slot_end) === custom.end
          : !before.custom_time && before.slot_id === input.slot_id && Number(before.extra_hours) === input.extra_hours);
      if (before.booking_date !== input.booking_date) assertWithinWindow(input.booking_date, months);
      let time: Reserved;
      if (sameTime) {
        // Unchanged time: keep what the guest was given (a moved, short or custom slot stays as booked).
        const s = await one<any>('SELECT start_time, end_time FROM slots WHERE id=$1', [before.slot_id], c);
        time = { start: before.slot_start || s?.start_time, end: before.slot_end || s?.end_time, short: !!before.short_slot, startMin: 0 };
        if (custom) input = { ...input, slot_id: before.slot_id, extra_hours: customExtraHours(custom.start, custom.end) };
      } else if (custom) {
        // Reschedule to a custom time: it must be free of other bookings and blocks (this booking itself is left out).
        const r = await reserveCustomTime(c, input.theatre_id, input.booking_date, custom.start, custom.end, id);
        if (!r.ok) throw new BookingError(r.error, 409);
        input = { ...input, slot_id: r.slotId, extra_hours: customExtraHours(custom.start, custom.end) };
        time = r;
      } else {
        // Reschedule / extension safety: the new time must be free of other bookings and blocks.
        const r = await reserveTime(c, input.theatre_id, input.booking_date, input.slot_id, input.extra_hours, id);
        if (!r.ok) throw new BookingError(r.error, 409);
        time = r;
      }
      // Same time: keep the short-slot discount the guest was given. A new time is priced by today's rules.
      const theatreRates = await one<any>('SELECT short_slot_discount, short_slot_discount_90 FROM theatres WHERE id=$1', [input.theatre_id], c);
      const shortDiscount = sameTime && before.short_discount !== null && before.short_discount !== undefined
        ? Number(before.short_discount)
        : theatreRates ? shortSlotDiscount(theatreRates, time.start, time.end, time.short) : 0;
      const p = await priceBooking({ ...input, coupon_code: couponChanged ? input.coupon_code : '', discount: couponChanged ? 0 : input.discount }, actor, c, shortDiscount);
      const discount = p.quote.discount;
      const total = p.quote.total;
      const couponCode = couponChanged ? p.couponCode : couponRemoved ? '' : before.coupon_code;

      const rescheduled = before.booking_date !== input.booking_date || before.slot_id !== input.slot_id || before.theatre_id !== input.theatre_id
        || before.extra_hours !== input.extra_hours || !sameTime;
      const row = await one<any>(
        `UPDATE bookings SET branch_id=$2, theatre_id=$3, slot_id=$4, booking_date=$5, slot_label=$6, customer_name=$7, phone=$8,
           whatsapp=$9, email=$10, special_person_name=$11, occasion=$12, package_id=$13, package_name=$14, base_amount=$15, guests=$16,
           extra_persons=$17, extra_person_amount=$18, cake_name=$19, cake_amount=$20, items=$21, items_amount=$22,
           coupon_code=$23, discount=$24, total=$25, source=$26, notes=$27, cake_id=$28, updated_at=now()
         WHERE id=$1 RETURNING *`,
        [id, input.branch_id, input.theatre_id, input.slot_id, input.booking_date, slotLabel(time.start, time.end, custom ? 0 : input.extra_hours),
          input.customer_name, input.phone, input.whatsapp || input.phone, input.email, input.special_person_name, input.occasion,
          input.package_id, p.packageName, p.quote.base, input.guests, p.quote.extraPersons, p.quote.extraPersonAmount,
          p.cake?.label || '', p.quote.cakeAmount, JSON.stringify(p.items), p.quote.itemsAmount,
          couponCode, discount, total, input.source, input.notes, p.cake?.id ?? null], c);
      await q('UPDATE bookings SET cake_kg=$2, package_includes=$3, extra_hours=$4, extra_hour_amount=$5, slot_start=$6, slot_end=$7, short_slot=$8, short_discount=$9, age_number=$10, custom_time=$11 WHERE id=$1',
        [id, normalizeKg(input.cake_kg), JSON.stringify(p.packageIncludes), p.quote.extraHours, p.quote.extraHourAmount, time.start, time.end, time.short, shortDiscount, input.age_number, !!custom], c);
      if (couponChanged && couponCode) {
        const inc = await one('UPDATE coupons SET used_count = used_count + 1 WHERE code=$1 AND (usage_limit IS NULL OR used_count < usage_limit) RETURNING code', [couponCode], c);
        if (!inc) throw new BookingError('This coupon has reached its usage limit', 409);
      }
      if ((couponChanged || couponRemoved) && before.coupon_code) {
        await q('UPDATE coupons SET used_count = GREATEST(0, used_count - 1) WHERE code=$1', [before.coupon_code], c);
      }
      if (couponChanged || couponRemoved) invalidateContent();

      await q('INSERT INTO booking_events (booking_id, actor, action, details) VALUES ($1,$2,$3,$4)', [id, actor.name, rescheduled ? 'rescheduled' : 'edited',
        JSON.stringify(rescheduled ? { from: `${before.booking_date} ${before.slot_label}`, to: `${row.booking_date} ${row.slot_label}` } : { total: [before.total, row.total] })], c);
      return { row, rescheduled };
    }).then(async (r) => {
      if (r.rescheduled) {
        const full = await getBooking({ id });
        // Guests hear about changes only once their booking is confirmed (verified).
        if (full && full.status === 'confirmed') await sendWhatsApp({ to: full.whatsapp || full.phone, kind: 'reschedule', booking: full });
      }
      return r.row;
    });
  } catch (err) {
    if (uniqueViolation(err)) throw new BookingError('That slot is already booked', 409);
    throw err;
  }
}

export async function getBooking(where: { id?: number; ref?: string }) {
  const row = await one<any>(
    `SELECT bk.*, t.name AS theatre_name, t.image_url AS theatre_image, br.name AS branch_name, COALESCE(NULLIF(br.message_name,''), br.name) AS branch_message_name, br.address AS branch_address,
            br.map_url, br.phone AS branch_phone, br.visit_notes AS branch_notes,
            (SELECT method FROM payments WHERE booking_id = bk.id ORDER BY created_at DESC LIMIT 1) AS payment_method,
            -- Every payment taken before the booking was completed (a split advance is two payments).
            (SELECT COALESCE(sum(amount), 0) FROM payments WHERE booking_id = bk.id AND kind <> 'final') AS advance_paid
     FROM bookings bk JOIN theatres t ON t.id=bk.theatre_id JOIN branches br ON br.id=bk.branch_id
     WHERE ${where.id ? 'bk.id=$1' : 'bk.ref=$1'}`, [where.id ?? where.ref]);
  return row;
}

export async function recordEvent(bookingId: number, actor: string, action: string, details: unknown = {}) {
  await Promise.all([
    q('INSERT INTO booking_events (booking_id, actor, action, details) VALUES ($1,$2,$3,$4)', [bookingId, actor, action, JSON.stringify(details)]),
    audit(actor, action, 'booking', bookingId, details),
  ]);
}

/** Converts a stored booking back into form input (used by edit + close). */
export function bookingToInput(b: any): BookingInput {
  const items: BookingItem[] = b.items || [];
  return {
    branch_id: b.branch_id, theatre_id: b.theatre_id, slot_id: b.slot_id, booking_date: b.booking_date,
    custom_start: b.custom_time ? b.slot_start : '', custom_end: b.custom_time ? b.slot_end : '',
    customer_name: b.customer_name, phone: b.phone, whatsapp: b.whatsapp, email: b.email,
    special_person_name: b.special_person_name, occasion: b.occasion, age_number: b.age_number || '', package_id: b.package_id, guests: b.guests,
    cake_id: b.cake_id, cake_kg: Number(b.cake_kg) || 0.5, coupon_code: b.coupon_code, discount: b.discount, source: b.source, notes: b.notes,
    advance: 0, payment_method: 'upi', extra_hours: b.custom_time ? 0 : Number(b.extra_hours) || 0, // a custom time's billed hours come from its start/end
    entry_addon_id: items.find((i) => i.entry)?.addon_id ?? null,
    addons: items.filter((i) => i.kind === 'addon' && i.addon_id && !i.entry).map((i) => ({ addon_id: i.addon_id!, qty: i.option ?? i.qty })),
    custom_items: items.filter((i) => i.kind === 'custom').map((i) => ({ name: i.name, price: i.price, qty: i.qty })),
  };
}

/** One payment: how much and how it was paid. */
export type PaymentPart = { method: string; amount: number };

/**
 * Records one payment. `kind` says what it was for: 'final' (the balance) when the booking is being completed, was
 * completed, or the money comes on/after the booking date and is not its first payment; otherwise an 'advance'.
 * Same rule as the labelling of older payments in db/schema.sql.
 */
export async function addPayment(bookingId: number, amount: number, method: string, note: string, by: string, kind?: 'advance' | 'final') {
  await addPayments(bookingId, [{ method, amount }], note, by, kind);
}

/** Records the payment parts given (e.g. half UPI and half cash) together: all of them are saved, or none. Zero parts are skipped. */
export async function addPayments(bookingId: number, parts: PaymentPart[], note: string, by: string, kind?: 'advance' | 'final') {
  const given = parts.filter((x) => x.amount !== 0);
  if (!given.length) throw new BookingError('Enter the amount received');
  for (const x of given) {
    if (!Number.isFinite(x.amount) || x.amount <= 0) throw new BookingError('Enter a valid amount');
    if (x.method !== 'upi' && x.method !== 'cash') throw new BookingError('Payment method must be UPI or Cash');
  }
  const total = given.reduce((a, x) => a + Math.round(x.amount), 0);
  await tx(async (c) => {
    const b = await one<any>('SELECT status, booking_date::text AS booking_date FROM bookings WHERE id=$1 FOR UPDATE', [bookingId], c);
    if (!b) throw new BookingError('Booking not found', 404);
    const hasPaid = !!(await one('SELECT 1 FROM payments WHERE booking_id=$1 LIMIT 1', [bookingId], c));
    const onTheDay = hasPaid && todayIST() >= String(b.booking_date).slice(0, 10);
    const k = kind ?? (b.status === 'completed' || onTheDay ? 'final' : 'advance');
    for (const x of given) {
      await q('INSERT INTO payments (booking_id, amount, method, note, recorded_by, kind) VALUES ($1,$2,$3,$4,$5,$6)', [bookingId, Math.round(x.amount), x.method, note, by, k], c);
    }
    await q('UPDATE bookings SET amount_paid = amount_paid + $2, updated_at=now() WHERE id=$1', [bookingId, total], c);
  });
  for (const x of given) await recordEvent(bookingId, by, 'payment_added', { amount: Math.round(x.amount), method: x.method, note });
}

/**
 * Corrects (patch) or deletes (null) one payment and moves the booking's paid amount by the difference,
 * so a booking whose older payments were never listed keeps its total.
 */
export async function changePayment(bookingId: number, paymentId: number, patch: { amount: number; method: string; note: string } | null, by: string) {
  let was: any;
  await tx(async (c) => {
    await one('SELECT id FROM bookings WHERE id=$1 FOR UPDATE', [bookingId], c);
    was = await one<any>('SELECT * FROM payments WHERE id=$1 AND booking_id=$2 FOR UPDATE', [paymentId, bookingId], c);
    if (!was) throw new BookingError('Payment not found', 404);
    if (patch) {
      if (patch.method !== 'upi' && patch.method !== 'cash') throw new BookingError('Payment method must be UPI or Cash');
      const amount = Math.round(patch.amount);
      await q('UPDATE payments SET amount=$2, method=$3, note=$4 WHERE id=$1', [paymentId, amount, patch.method, patch.note], c);
      await q('UPDATE bookings SET amount_paid = GREATEST(0, amount_paid + $2), updated_at=now() WHERE id=$1', [bookingId, amount - was.amount], c);
    } else {
      await q('DELETE FROM payments WHERE id=$1', [paymentId], c);
      await q('UPDATE bookings SET amount_paid = GREATEST(0, amount_paid - $2), updated_at=now() WHERE id=$1', [bookingId, was.amount], c);
    }
  });
  await recordEvent(bookingId, by, patch ? 'payment_edited' : 'payment_deleted', { was: was.amount, ...(patch ? { now: Math.round(patch.amount) } : {}) });
}

const VALID_STATUSES = new Set(['awaiting_payment', 'payment_review', 'confirmed', 'completed', 'cancelled']);

export async function setStatus(bookingId: number, status: string, by: string, extra: Record<string, unknown> = {}) {
  if (!VALID_STATUSES.has(status)) throw new BookingError('Invalid booking status');
  await tx(async (c) => {
    const before = await one<any>('SELECT status, coupon_code FROM bookings WHERE id=$1 FOR UPDATE', [bookingId], c);
    if (!before) throw new BookingError('Booking not found', 404);
    const params: unknown[] = [bookingId, status];
    const sets = ['status=$2', 'updated_at=now()', 'hold_expires_at=NULL'];
    if (status === 'completed') { params.push(by); sets.push('closed_at=now()', `closed_by=$${params.length}`); }
    if (status === 'cancelled') {
      params.push(String(extra.reason || '')); sets.push(`cancel_reason=$${params.length}`);
      const refund = Number(extra.refund) || 0;
      params.push(refund); sets.push(`refund_amount=$${params.length}`);
      if (refund > 0) {
        params.push(['upi', 'cash'].includes(String(extra.refund_method)) ? String(extra.refund_method) : 'upi');
        sets.push(`refund_method=$${params.length}`, 'refunded_at=now()');
      }
    }
    await q(`UPDATE bookings SET ${sets.join(', ')} WHERE id=$1`, params, c);
    if (status === 'cancelled' && before.status !== 'cancelled' && before.coupon_code) {
      await q('UPDATE coupons SET used_count = GREATEST(0, used_count - 1) WHERE code=$1', [before.coupon_code], c);
      invalidateContent();
    }
  });
  await recordEvent(bookingId, by, `status_${status}`, extra);
}
