// Shared (client + server) booking rules: time formatting, slot expiry and price calculation.

export const IST = 'Asia/Kolkata';

export function todayIST(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "18:30" -> "6:30 PM" */
export function to12h(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  const hour = h % 24;
  return `${hour % 12 || 12}:${String(m).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/**
 * A time typed by hand -> "HH:MM" (24 h). Accepts "9", "930", "9:30", "9.30 pm", "9:30PM", "21:30", "0930", "00:30".
 * 1-12 with no AM/PM and no leading zero is refused ("Add AM or PM"), so a booking is never saved at a guessed time.
 */
export function parseTypedTime(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  const text = String(raw || '').trim().toLowerCase().replace(/\./g, ':').replace(/\s+/g, ' ');
  const m = /^(\d{1,2})(?::?(\d{2}))?\s?(a|p)?m?$/.exec(text);
  if (!m) return { ok: false, error: 'Type a time like 9:30 AM or 21:30' };
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (min > 59) return { ok: false, error: 'Minutes must be 00 to 59' };
  if (m[3]) {
    if (h < 1 || h > 12) return { ok: false, error: 'With AM or PM, the hour is 1 to 12' };
    h = m[3] === 'p' ? (h === 12 ? 12 : h + 12) : (h === 12 ? 0 : h);
  } else if (h >= 1 && h <= 12 && !m[1].startsWith('0')) {
    return { ok: false, error: 'Add AM or PM (for example 9:30 PM), or type 24-hour time like 21:30' };
  } else if (h > 23) return { ok: false, error: 'Hour must be 0 to 23' };
  return { ok: true, value: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` };
}

export function slotLabel(start: string, end: string, extraHours = 0): string {
  if (!extraHours) return `${to12h(start)} – ${to12h(end)}`;
  const [h, m] = end.split(':').map(Number);
  const mins = (h * 60 + m + extraHours * 60) % 1440;
  const newEnd = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  return `${to12h(start)} – ${to12h(newEnd)} (+${extraHours} hr${extraHours > 1 ? 's' : ''})`;
}

/** A guest can extend a slot by up to this many hours (if the following time is free). */
export const MAX_EXTRA_HOURS = 2;

/** A custom time up to this long costs the plain package price; each started hour beyond it is an extra hour (the room's extra-hour price). */
export const CUSTOM_BASE_MINUTES = 120;

/** Extra hours a custom start/end ("HH:MM") is billed: each started hour beyond CUSTOM_BASE_MINUTES (at most MAX_EXTRA_HOURS). */
export function customExtraHours(start: string, end: string): number {
  const s = slotSpan(start, end, 0);
  return Math.min(MAX_EXTRA_HOURS, Math.max(0, Math.ceil((s.end - s.start - CUSTOM_BASE_MINUTES) / 60)));
}

/**
 * Short slot lengths (minutes), longest first. When an earlier booking's extra hours push a slot so it no longer fits,
 * the free time left (15 min gap on both sides) is offered as the longest of these that fits.
 */
export const SHORT_SLOT_MINUTES = [90, 60];

/** Any slot of 1½ hours or less (a fixed one in the timetable, or one squeezed by extra hours) is a short slot. */
export const isShortLength = (minutes: number) => minutes <= SHORT_SLOT_MINUTES[0];

/** Short slots that start at or after this time (9:00 PM, business-day minutes) get no discount. */
const SHORT_DISCOUNT_UNTIL_MIN = 21 * 60;

interface ShortDiscountRates { short_slot_discount: number; short_slot_discount_90?: number | null }

/**
 * ₹ off every package for a short slot (the room-only Custom price never changes):
 * a slot of up to 1 hour gets the theatre's 1-hour amount, up to 1½ hours the 1½-hour amount.
 * Slots starting at 9:00 PM or later (including after midnight) get nothing. Not short = 0.
 */
export function shortSlotDiscount(t: ShortDiscountRates, start: string, end: string, short: boolean): number {
  if (!short || !start || !end) return 0;
  if (dayMinutes(start) >= SHORT_DISCOUNT_UNTIL_MIN) return 0;
  const [a, b] = [start, end].map((x) => x.split(':').map(Number)).map(([h, m]) => h * 60 + m);
  const mins = ((b - a) % 1440 + 1440) % 1440;
  const amount = mins <= 60 ? t.short_slot_discount : (t.short_slot_discount_90 ?? t.short_slot_discount);
  return Math.max(0, Math.round(Number(amount) || 0));
}

/** Package price after a short-slot discount. */
export const shortPackagePrice = (price: number, discount: number) => Math.max(0, price - Math.max(0, discount || 0));

/**
 * An add-on as sold at one branch: its own price (and pack prices) for that branch when Admin set one,
 * otherwise the normal price. `branch_prices` = { [branchId]: { price?: number, tiers?: { [qty]: price } } }.
 */
export function addonForBranch<T extends { price: number; price_tiers?: unknown; branch_prices?: unknown }>(a: T, branchId: number | null | undefined): T {
  const all = a.branch_prices && typeof a.branch_prices === 'object' ? (a.branch_prices as Record<string, any>) : null;
  const bp = all && branchId != null ? all[String(branchId)] : null;
  if (!bp || typeof bp !== 'object') return a;
  const own = (v: unknown) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) || Number(v) < 0 ? null : Math.round(Number(v)));
  const price = own(bp.price);
  const tiers = Array.isArray(a.price_tiers)
    ? (a.price_tiers as any[]).map((t) => { const p = own(bp.tiers?.[String(t?.qty)]); return p === null ? t : { ...t, price: p }; })
    : a.price_tiers;
  return { ...a, price: price ?? a.price, price_tiers: tiers };
}

/** "1 hour", "1½ hours", "2 hours" for a slot's start/end. */
export function durationLabel(start: string, end: string): string {
  const [a, b] = [start, end].map((t) => t.split(':').map(Number)).map(([h, m]) => h * 60 + m);
  const mins = ((b - a) % 1440 + 1440) % 1440;
  const h = Math.floor(mins / 60);
  const half = mins % 60 === 30 ? '½' : mins % 60 ? ` h ${mins % 60} min` : '';
  return h === 1 && !half ? '1 hour' : `${h}${half} hours`;
}

/**
 * The business day runs past midnight: a slot that starts before this time (e.g. 12:00 AM – 1:00 AM)
 * belongs to the night of the booking date, after the evening slots.
 */
const DAY_ROLLOVER_MIN = 5 * 60;

/** "HH:MM" -> minutes from midnight of the booking date (after-midnight starts count past 1440). */
export function dayMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  const min = h * 60 + m;
  return min < DAY_ROLLOVER_MIN ? min + 1440 : min;
}

interface Span { start: number; end: number }
/** Minutes from midnight of the booking date; slots past midnight continue beyond 1440. */
export function slotSpan(start: string, end: string, extraHours = 0): Span {
  const s = dayMinutes(start);
  let e = dayMinutes(end);
  while (e <= s) e += 1440;
  return { start: s, end: e + Math.max(0, extraHours) * 60 };
}

/** Epoch ms for a slot start on a given IST date (an after-midnight slot starts on the next calendar day). */
export function slotStartMs(date: string, start: string): number {
  const [h = '0', m = '0'] = start.split(':');
  const hhmm = `${h.padStart(2, '0')}:${m.padStart(2, '0')}`;
  const extraDay = dayMinutes(start) >= 1440 ? 86_400_000 : 0;
  return Date.parse(`${date}T${hhmm}:00+05:30`) + extraDay;
}

/** A slot stops being bookable `cutoffMinutes` after it starts. */
export function isSlotExpired(date: string, start: string, cutoffMinutes: number, now: number = Date.now()): boolean {
  return now > slotStartMs(date, start) + cutoffMinutes * 60_000;
}

/** By default "Thu, 10/12/2026": full dates are always day / month / year. */
export function formatDate(date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }): string {
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', { timeZone: IST, ...opts });
}

/** A saved moment as "10/12/2026, 3:45 pm" (India time). */
export const formatStamp = (value: string | number | Date) =>
  new Date(value).toLocaleString('en-IN', { timeZone: IST, day: '2-digit', month: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** A branch's own "Good to know" lines, or the website-wide list when it has none. */
export function visitNotes(branchNotes: unknown, general: string[]): string[] {
  const own = Array.isArray(branchNotes) ? branchNotes.map((n) => String(n).trim()).filter(Boolean) : [];
  return own.length ? own : general;
}

/**
 * Indian mobile numbers: digits only, at most 10. A pasted "+91 98765 43210" or "098765 43210"
 * loses its country/trunk prefix; anything else longer than 10 digits is cut, never silently re-read.
 */
export function phoneDigits(v: string): string {
  let d = String(v || '').replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d.slice(0, 10);
}
export const isValidPhone = (v: string) => /^[6-9]\d{9}$/.test(v);

export const inr = (n: number) => `₹${Math.round(n || 0).toLocaleString('en-IN')}`;

/**
 * `included` = how many of this add-on the package already covers (not charged).
 * `option` = the chosen price option of an add-on sold in fixed packs (e.g. 2 for "Fog entry · 2 pots");
 * such a line is stored as qty 1 at the pack price.
 */
export type BookingItem = { kind: 'addon' | 'custom'; addon_id?: number | null; name: string; price: number; qty: number; included?: number; option?: number; entry?: boolean };

export const chargedQty = (it: BookingItem) => Math.max(0, Math.round(it.qty) - Math.max(0, it.included || 0));

/**
 * A package that lists "car or cart" entry gives one of these two add-ons free, picked by the guest.
 * Empty when the package does not offer it. The picked one is stored as its own line with `entry: true`.
 */
export function entryChoices<T extends { name: string }>(pkg: { includes?: unknown } | null | undefined, addons: T[]): T[] {
  const lines = Array.isArray(pkg?.includes) ? (pkg!.includes as string[]) : [];
  if (!lines.some((l) => /car\s+or\s+(baby\s+)?cart/i.test(l))) return [];
  const found = [/car entry/i, /cart entry/i].map((re) => addons.find((a) => re.test(a.name)));
  return found.filter(Boolean) as T[]; // a branch with only one of the two offers just that one
}

export const entryItem = (a: { id: number; name: string; price: number }): BookingItem =>
  ({ kind: 'addon', addon_id: a.id, name: a.name, price: a.price, qty: 1, included: 1, entry: true });

/** People the price covers: the package's own number, or for Custom (no package) the room's Custom number; else the room's. */
export const includedGuests = (pkg: { included_guests?: number | null } | null | undefined, theatre: { base_capacity: number; custom_guests?: number | null }) =>
  (pkg ? pkg.included_guests : theatre.custom_guests) || theatre.base_capacity;
/** Package price after the couple discount (exactly 2 guests). */
export const packageBase = (price: number, pkg: { couple_discount?: number } | null | undefined, guests: number) => Math.max(0, price - (guests === 2 ? pkg?.couple_discount || 0 : 0));
/** A cake without a branch is offered everywhere. */
export const forBranch = (c: { branch_id?: number | null }, branchId: number) => !c.branch_id || c.branch_id === branchId;

/** A fixed pack price for an add-on, e.g. { qty: 2, price: 699, label: '2 pots' }. */
interface PriceTier { qty: number; price: number; label: string }
interface AddonLike { id: number; name: string; price: number; price_tiers?: unknown }

/** Valid pack prices of an add-on, smallest pack first. Empty = sold per piece at `price`. */
export function priceTiers(a: { price_tiers?: unknown } | null | undefined): PriceTier[] {
  const raw = Array.isArray(a?.price_tiers) ? (a!.price_tiers as any[]) : [];
  const seen = new Set<number>();
  return raw
    .map((t) => ({ qty: Math.round(Number(t?.qty)), price: Math.round(Number(t?.price)), label: String(t?.label ?? '').trim() }))
    .filter((t) => t.qty > 0 && t.price >= 0 && Number.isFinite(t.price) && !seen.has(t.qty) && seen.add(t.qty))
    .map((t) => ({ ...t, label: t.label || `${t.qty}` }))
    .sort((x, y) => x.qty - y.qty);
}

/**
 * The bill line for `qty` of an add-on. For a pack-priced add-on `qty` must be one of its packs
 * (2 pots = ₹699, not 2 × the 1-pot price); returns null when it is not.
 */
export function addonItem(a: AddonLike, qty: number): BookingItem | null {
  const tiers = priceTiers(a);
  if (!tiers.length) return { kind: 'addon', addon_id: a.id, name: a.name, price: a.price, qty };
  const tier = tiers.find((t) => t.qty === qty);
  if (!tier) return null;
  return { kind: 'addon', addon_id: a.id, name: `${a.name} · ${tier.label}`, price: tier.price, qty: 1, option: tier.qty };
}

interface QuoteInput {
  basePrice: number;          // package price for this theatre, or theatre custom price
  includesCake: boolean;      // cake is part of the package
  baseCapacity: number;
  extraPersonPrice: number;
  guests: number;
  cakePrice: number;          // price of chosen cake (0 if none chosen)
  items: BookingItem[];
  discount: number;
  extraHours?: number;
  extraHourPrice?: number;
}

export interface Quote {
  base: number;
  extraPersons: number;
  extraPersonAmount: number;
  extraHours: number;
  extraHourAmount: number;
  cakeAmount: number;
  itemsAmount: number;
  subtotal: number;
  discount: number;
  total: number;
}

export function computeQuote(i: QuoteInput): Quote {
  const extraPersons = Math.max(0, Math.floor(i.guests) - i.baseCapacity);
  const extraPersonAmount = extraPersons * i.extraPersonPrice;
  const cakeAmount = i.includesCake ? 0 : Math.max(0, i.cakePrice);
  const itemsAmount = i.items.reduce((s, it) => s + Math.max(0, Math.round(it.price)) * chargedQty(it), 0);
  const extraHours = Math.min(MAX_EXTRA_HOURS, Math.max(0, Math.round(i.extraHours || 0)));
  const extraHourAmount = extraHours * Math.max(0, i.extraHourPrice || 0);
  const subtotal = i.basePrice + extraPersonAmount + extraHourAmount + cakeAmount + itemsAmount;
  const discount = Math.min(subtotal, Math.max(0, Math.round(i.discount)));
  return { base: i.basePrice, extraPersons, extraPersonAmount, extraHours, extraHourAmount, cakeAmount, itemsAmount, subtotal, discount, total: subtotal - discount };
}

// Cakes are sold in 500 g units: 0.5 kg – 5 kg. Packages include one 500 g unit.
export const CAKE_MIN_KG = 0.5;
export const CAKE_MAX_KG = 5;
export const CAKE_STEP_KG = 0.5;

export function normalizeKg(kg: unknown): number {
  const n = Math.round(Number(kg) * 2) / 2;
  if (!Number.isFinite(n)) return CAKE_MIN_KG;
  return Math.min(CAKE_MAX_KG, Math.max(CAKE_MIN_KG, n));
}
export const kgLabel = (kg: number) => (kg < 1 ? `${kg * 1000} g` : `${kg} kg`);

/** What the guest pays for the cake: price is per 500 g; a package's 500 g is free. */
export function cakeCharge(cake: { price: number } | null | undefined, kg: number, includedInPackage: boolean): number {
  if (!cake) return 0;
  const units = Math.round(normalizeKg(kg) / CAKE_STEP_KG);
  return Math.max(0, units - (includedInPackage ? 1 : 0)) * cake.price;
}

export function couponDiscount(c: { discount_type: string; value: number }, subtotal: number): number {
  return c.discount_type === 'percent' ? Math.round((subtotal * c.value) / 100) : c.value;
}

export const STATUS_META: Record<string, { label: string; tone: 'amber' | 'sky' | 'green' | 'slate' | 'red' }> = {
  awaiting_payment: { label: 'Awaiting payment', tone: 'amber' },
  payment_review: { label: 'Verify payment', tone: 'sky' },
  confirmed: { label: 'Confirmed', tone: 'green' },
  completed: { label: 'Completed', tone: 'slate' },
  cancelled: { label: 'Cancelled', tone: 'red' },
};

export const SOURCES = [
  { value: 'walkin', label: 'Walk-in' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'phone', label: 'Phone call' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'website', label: 'Website' },
  { value: 'other', label: 'Other' },
];

export const PAYMENT_METHODS = [
  { value: 'upi', label: 'UPI' },
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'bank', label: 'Bank transfer' },
];

/**
 * Packages shown as one choice with an Adult / Kids switch: a package named "Kids X" becomes the kids
 * version of the package named "X" (Premium → Kids Premium). Other packages stand alone; a "Kids X"
 * without a matching "X" stays a normal package.
 */
export function groupKidsVariants<T extends { name: string }>(items: T[]): { main: T; kids?: T }[] {
  const mains = items.filter((p) => !items.some((m) => p.name === `Kids ${m.name}`));
  return mains.map((main) => ({ main, kids: items.find((p) => p.name === `Kids ${main.name}`) }));
}

/** True only for a real calendar date written YYYY-MM-DD (30 February is not one). */
export function isRealDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const t = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === date;
}

/** The same day `months` later, or the last day of that month if it is shorter (31 Aug + 6 = 28 Feb). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, lastDay))).toISOString().slice(0, 10);
}

/**
 * Refund by the cancellation policy: everything paid when cancelled at least 72 hours before the slot,
 * nothing after that. Staff can change the amount when cancelling. Times are Indian time.
 */
export function policyRefund(date: string, slotLabel: string, paid: number, now = Date.now()): number {
  const m = /(\d{1,2}):(\d{2})\s*([AP]M)/i.exec(slotLabel);
  const hour = m ? (Number(m[1]) % 12) + (m[3].toUpperCase() === 'PM' ? 12 : 0) : 0;
  const start = Date.parse(`${date}T${String(hour).padStart(2, '0')}:${m ? m[2] : '00'}:00+05:30`);
  return start - now >= 72 * 3600_000 ? paid : 0;
}
