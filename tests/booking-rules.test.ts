import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  isRealDate,
  addonForBranch,
  addonItem,
  shortPackagePrice,
  shortSlotDiscount,
  cakeCharge,
  chargedQty,
  computeQuote,
  couponDiscount,
  dayMinutes,
  isSlotExpired,
  isValidPhone,
  phoneDigits,
  slotLabel,
  slotStartMs, policyRefund } from '../lib/booking-rules.ts';

test('phoneDigits and isValidPhone handle Indian mobile formats', () => {
  assert.equal(phoneDigits('+91 99029-23656'), '9902923656');
  assert.equal(phoneDigits('09876543210'), '9876543210');
  assert.equal(isValidPhone('9876543210'), true);
  assert.equal(isValidPhone('5876543210'), false);
  assert.equal(isValidPhone('98765'), false);
});

test('slotStartMs and isSlotExpired handle single-digit hours and after-midnight rollover', () => {
  const nineAm = slotStartMs('2026-12-01', '9:00');
  const nineAmPadded = slotStartMs('2026-12-01', '09:00');
  assert.equal(Number.isFinite(nineAm), true);
  assert.equal(nineAm, nineAmPadded);

  assert.equal(dayMinutes('00:30') >= 1440, true);
  const midnightSlot = slotStartMs('2026-12-01', '00:30');
  assert.equal(midnightSlot > nineAm, true);
  assert.equal(isSlotExpired('2026-12-01', '09:00', 15, nineAm + 16 * 60_000), true);
  assert.equal(isSlotExpired('2026-12-01', '09:00', 15, nineAm + 10 * 60_000), false);
  assert.equal(slotLabel('10:00', '13:00', 1), '10:00 AM – 2:00 PM (+1 hr)');
});

test('cakeCharge calculates 500g included vs custom and extra 500g steps', () => {
  const cake = { price: 499 };
  assert.equal(cakeCharge(cake, 0.5, true), 0);
  assert.equal(cakeCharge(cake, 1.0, true), 499);
  assert.equal(cakeCharge(cake, 0.5, false), 499);
  assert.equal(cakeCharge(cake, 1.0, false), 998);
  assert.equal(cakeCharge(null, 1.0, false), 0);
});

test('addonItem and chargedQty handle per-piece and pack-tier pricing', () => {
  const perPiece = { id: 1, name: 'Candle', price: 100 };
  assert.deepEqual(addonItem(perPiece, 3), { kind: 'addon', addon_id: 1, name: 'Candle', price: 100, qty: 3 });
  assert.equal(chargedQty({ kind: 'addon', name: 'Candle', price: 100, qty: 3, included: 1 }), 2);

  const tiered = { id: 2, name: 'Fog', price: 499, price_tiers: [{ qty: 2, price: 499, label: '2 pots' }, { qty: 4, price: 899, label: '4 pots' }] };
  assert.deepEqual(addonItem(tiered, 4), { kind: 'addon', addon_id: 2, name: 'Fog · 4 pots', price: 899, qty: 1, option: 4 });
  assert.equal(addonItem(tiered, 3), null);
});

test('computeQuote caps extra hours, avoids negative totals, and matches components', () => {
  const q = computeQuote({
    basePrice: 1499,
    includesCake: false,
    baseCapacity: 2,
    extraPersonPrice: 150,
    guests: 4,
    cakePrice: 499,
    items: [{ kind: 'addon', name: 'Fog', price: 499, qty: 1 }],
    discount: 200,
    extraHours: 5, // capped at MAX_EXTRA_HOURS = 2
    extraHourPrice: 500,
  });
  assert.equal(q.extraPersons, 2);
  assert.equal(q.extraPersonAmount, 300);
  assert.equal(q.extraHours, 2);
  assert.equal(q.extraHourAmount, 1000);
  assert.equal(q.subtotal, 1499 + 300 + 1000 + 499 + 499);
  assert.equal(q.total, q.subtotal - 200);
});

test('couponDiscount computes flat and percent discounts accurately', () => {
  assert.equal(couponDiscount({ discount_type: 'flat', value: 200 }, 1500), 200);
  assert.equal(couponDiscount({ discount_type: 'percent', value: 15 }, 2000), 300);
});

test('shortSlotDiscount: by slot length, nothing from 9 PM, nothing for normal slots', () => {
  const couple = { short_slot_discount: 300, short_slot_discount_90: 200 };
  const room = { short_slot_discount: 400, short_slot_discount_90: 300 };
  assert.equal(shortSlotDiscount(couple, '17:00', '18:00', true), 300);
  assert.equal(shortSlotDiscount(couple, '17:00', '18:30', true), 200);
  assert.equal(shortSlotDiscount(room, '20:15', '21:15', true), 400);
  assert.equal(shortSlotDiscount(room, '19:30', '21:00', true), 300);
  assert.equal(shortSlotDiscount(room, '21:00', '22:00', true), 0, '9:00 PM start: no discount');
  assert.equal(shortSlotDiscount(room, '23:30', '01:00', true), 0, 'late night 1½ h slot');
  assert.equal(shortSlotDiscount(room, '00:15', '01:15', true), 0, 'after midnight counts as night');
  assert.equal(shortSlotDiscount(room, '17:00', '18:00', false), 0, 'not short');
  assert.equal(shortSlotDiscount({ short_slot_discount: 400 }, '17:00', '18:30', true), 400, 'no 1½ h amount: falls back to the 1 h one');
  assert.equal(shortPackagePrice(2800, 300), 2500);
  assert.equal(shortPackagePrice(200, 300), 0);
});

test('addonForBranch: own price / pack prices at a branch, normal price elsewhere', () => {
  const fog = { id: 1, name: 'Fog', price: 399, price_tiers: [{ qty: 1, price: 399, label: '1 pot' }, { qty: 2, price: 699, label: '2 pots' }],
    branch_prices: { 2: { tiers: { 2: 649 } } } };
  assert.deepEqual(addonItem(addonForBranch(fog, 2), 2), { kind: 'addon', addon_id: 1, name: 'Fog · 2 pots', price: 649, qty: 1, option: 2 });
  assert.equal(addonItem(addonForBranch(fog, 2), 1)!.price, 399);
  assert.equal(addonItem(addonForBranch(fog, 1), 2)!.price, 699);
  const bouquet = { id: 5, name: 'Bouquet', price: 399, branch_prices: { 2: { price: 349 } } };
  assert.equal(addonForBranch(bouquet, 2).price, 349);
  assert.equal(addonForBranch(bouquet, 1).price, 399);
  assert.equal(addonForBranch({ ...bouquet, branch_prices: { 2: { price: '' } } }, 2).price, 399, 'blank = normal price');
  assert.equal(addonForBranch({ id: 9, name: 'X', price: 10 }, 2).price, 10);
});

test('only real calendar dates are accepted', () => {
  assert.equal(isRealDate('2028-02-29'), true);
  for (const bad of ['2027-02-29', '2027-02-30', '2026-99-99', '2026-1-1', '']) assert.equal(isRealDate(bad), false, bad);
});

test('adding months stops at the end of a shorter month', () => {
  assert.equal(addMonths('2026-12-10', 6), '2027-06-10');
  assert.equal(addMonths('2026-08-31', 6), '2027-02-28');
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
});

test('refund by policy: all of it 72 hours or more before the slot, nothing later', () => {
  const now = Date.parse('2026-12-10T18:30:00+05:30');
  assert.equal(policyRefund('2026-12-13', '6:30 PM – 8:30 PM', 500, now), 500);
  assert.equal(policyRefund('2026-12-13', '6:00 PM – 8:00 PM', 500, now), 0);
  assert.equal(policyRefund('2026-12-13', '12:30 AM – 2:30 AM', 500, now), 0);
});

import { parseTypedTime } from '../lib/booking-rules.ts';
test('a typed time is understood: 12-hour with AM/PM, 24-hour, with or without a colon', () => {
  const ok = (raw: string, want: string) => assert.deepEqual(parseTypedTime(raw), { ok: true, value: want }, raw);
  ok('9:30 am', '09:30'); ok('9:30AM', '09:30'); ok('9.30 pm', '21:30'); ok('930p', '21:30'); ok('9 pm', '21:00'); ok('9pm', '21:00');
  ok('12 am', '00:00'); ok('12:15 am', '00:15'); ok('12 pm', '12:00'); ok('12:45 PM', '12:45'); ok('1 am', '01:00'); ok('11:59 pm', '23:59');
  ok('21:30', '21:30'); ok('2130', '21:30'); ok('09:30', '09:30'); ok('0930', '09:30'); ok('00:30', '00:30'); ok('13', '13:00'); ok('23:45', '23:45');
  ok('  10:15   PM ', '22:15');
});

test('a typed time that could be morning or evening is refused, never guessed', () => {
  for (const raw of ['9', '9:30', '930', '11:15', '12']) { const r = parseTypedTime(raw); assert.equal(r.ok, false, raw); assert.match(r.ok ? '' : r.error, /AM or PM/, raw); }
});

test('a typed time that is not a time is refused', () => {
  for (const raw of ['', 'abc', '25:00', '24:00', '9:75 pm', '13 pm', '0 pm', '9:3', '99']) assert.equal(parseTypedTime(raw).ok, false, raw);
});
