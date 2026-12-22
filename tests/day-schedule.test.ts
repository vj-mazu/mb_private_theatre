import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDay, GAP_MIN, type Occ } from '../lib/day-schedule.ts';

// Times are minutes from midnight: 12:00 PM = 720.
const slot = (id: number, start: string, end: string) => ({ id, start_time: start, end_time: end });
const booking = (id: number, start: number, end: number): Occ => ({ start, end, bookingId: id, kind: 'booking' });
const day = (slots: ReturnType<typeof slot>[], booked: [number, Occ][] = [], blocks: { slotId: number | null }[] = []) =>
  Object.fromEntries(buildDay(slots, new Map(booked), blocks, 1).map((s) => [s.id, s]));

const THREE = [slot(1, '12:00', '15:00'), slot(2, '15:30', '18:30'), slot(3, '21:00', '23:59')];

test('an empty day: every slot is open at its normal time and can take up to 2 extra hours (not the last slot)', () => {
  const d = day(THREE);
  for (const id of [1, 2, 3]) {
    assert.equal(d[id].status, 'open');
    assert.equal(d[id].shifted, false);
    assert.equal(d[id].maxExtra, id === 3 ? 0 : 2, 'the last slot (closing time) takes no extra hours');
  }
  assert.equal(d[1].start, 720);
});

test('a booking with +1 hour moves the next free slot to start 15 minutes after it', () => {
  const d = day(THREE, [[1, booking(11, 720, 960)]]); // 12:00 PM - 4:00 PM
  assert.equal(d[1].status, 'booked');
  assert.equal(d[2].status, 'open');
  assert.equal(d[2].shifted, true);
  assert.equal(d[2].start, 960 + GAP_MIN); // 4:15 PM
  assert.equal(d[2].end, 960 + GAP_MIN + 180); // still 3 hours long
  assert.equal(d[3].start, 21 * 60, 'the later slot keeps its time');
});

test('extra hours are blocked when the next slot is already booked', () => {
  const d = day(THREE, [[2, booking(12, 930, 1110)]]);
  assert.equal(d[1].status, 'open');
  assert.equal(d[1].maxExtra, 0);
});

test('only 1 extra hour is allowed when there is room for exactly 1', () => {
  const slots = [slot(1, '12:00', '15:00'), slot(2, '16:30', '19:30')];
  const d = day(slots, [[2, booking(12, 990, 1170)]]); // next booking at 4:30 PM
  assert.equal(d[1].maxExtra, 1); // 3:00 PM + 1 hr + 15 min gap = 4:15 PM, fits; +2 hrs does not
});

test('a moved slot that no longer fits in full becomes a short slot in the time left', () => {
  const slots = [slot(1, '12:00', '15:00'), slot(2, '15:30', '18:30'), slot(3, '19:00', '22:00'), slot(4, '22:30', '01:30')];
  const d = day(slots, [[1, booking(11, 720, 960)]]);
  assert.equal(d[2].status, 'open'); // 4:15 PM - 7:15 PM
  // 3 hours no longer fit before the 10:30 PM last slot: 7:30 PM - 9:00 PM is sold as a 1½-hour slot.
  assert.deepEqual([d[3].status, d[3].short, d[3].start, d[3].end], ['open', true, 1170, 1260]);
  assert.equal(d[4].status, 'open');
  assert.equal(d[4].shifted, false);
});

test('the last slot of the day never moves past its normal end: if pushed, only a short slot fits', () => {
  const slots = [slot(1, '12:00', '15:00'), slot(2, '15:30', '18:30')];
  const d = day(slots, [[1, booking(11, 720, 960)]]);
  // Pushed to 4:15 PM, it must still end by 6:30 PM: a 1½-hour slot 4:15 - 5:45 PM.
  assert.deepEqual([d[2].status, d[2].short, d[2].start, d[2].end], ['open', true, 975, 1065]);
});

test('a blocked slot cannot be booked and stops extra hours before it', () => {
  const d = day(THREE, [], [{ slotId: 2 }]);
  assert.equal(d[2].status, 'blocked');
  assert.equal(d[1].maxExtra, 0);
  assert.equal(d[3].status, 'open');
});

test('blocking the whole day blocks every slot', () => {
  const d = day(THREE, [], [{ slotId: null }]);
  for (const id of [1, 2, 3]) assert.equal(d[id].status, 'blocked');
});

test('after a cancellation the free slots go back to their normal times', () => {
  const withExtra = day(THREE, [[1, booking(11, 720, 960)]]);
  assert.equal(withExtra[2].shifted, true);
  const cancelled = day(THREE); // cancelled bookings are left out of the schedule
  assert.equal(cancelled[2].shifted, false);
  assert.equal(cancelled[2].start, 930); // back to 3:30 PM
});

test('a guest already booked at a moved time keeps that time when the earlier booking is cancelled', () => {
  // Slot 2 was booked at its moved time (4:15 PM - 7:15 PM); the 12:00 PM booking was then cancelled.
  const d = day(THREE, [[2, booking(12, 975, 1155)]]);
  assert.equal(d[2].status, 'booked');
  assert.equal(d[2].start, 975);
  assert.equal(d[1].status, 'open');
  assert.equal(d[1].start, 720);
  assert.equal(d[1].maxExtra, 1); // 3:00 PM + 1 hr + 15 min = 4:15 PM, exactly fits
});

// Celebration Theater, Electronic City: 7:00 - 9:00 PM, 9:15 - 11:15 PM, 11:30 PM - 1:00 AM.
const CELEBRATION = [slot(12, '19:00', '21:00'), slot(13, '21:15', '23:15'), slot(14, '23:30', '01:00')];
const LATE = booking(14, 1410, 1500); // 11:30 PM - 1:00 AM booked

test('short slot: 1½ hours free between bookings gives a 1-hour slot (15 min gap each side)', () => {
  const d = day(CELEBRATION, [[12, booking(12, 1140, 1320)], [14, LATE]]); // 7:00 - 10:00 PM (+1 hr)
  assert.equal(d[13].status, 'open');
  assert.equal(d[13].short, true);
  assert.equal(d[13].start, 22 * 60 + 15); // 10:15 PM
  assert.equal(d[13].end, 23 * 60 + 15); // 11:15 PM, then 15 min before the 11:30 PM booking
  assert.equal(d[13].maxExtra, 0, 'no extra hours on a short slot');
});

test('short slot: 2 hours free between bookings gives a 1½-hour slot', () => {
  const slots = [slot(12, '19:00', '21:00'), slot(13, '21:15', '23:15'), slot(14, '23:45', '01:00')];
  const d = day(slots, [[12, booking(12, 1140, 1305)], [14, booking(14, 1425, 1500)]]); // ends 9:45 PM; next 11:45 PM
  assert.deepEqual([d[13].status, d[13].short, d[13].end - d[13].start], ['open', true, 90]);
});

test('short slot: less than 1½ hours free means not available', () => {
  const d = day(CELEBRATION, [[12, booking(12, 1140, 1350)], [14, LATE]]); // runs to 10:30 PM; only 1 hr free
  assert.equal(d[13].status, 'unavailable');
  assert.equal(d[13].short, false);
});

test('a normal day has no short slots', () => {
  const d = day(CELEBRATION, [[14, LATE]]);
  for (const id of [12, 13]) assert.equal(d[id].short, false);
});

test('a fixed 1-hour or 1½-hour slot in the timetable is a short slot; 2-hour slots are not', () => {
  // Couple Theater, Electronic City: 2:30 - 4:30 PM, 5:00 - 6:00 PM, 6:30 - 8:30 PM, 11:00 PM - 1:00 AM; Celebration's 11:30 PM - 1:00 AM.
  const d = day([slot(3, '14:30', '16:30'), slot(4, '17:00', '18:00'), slot(5, '18:30', '20:30'), slot(9, '23:30', '01:00')]);
  assert.deepEqual([d[3].short, d[4].short, d[5].short, d[9].short], [false, true, false, true]);
  assert.equal(d[4].maxExtra, 2, 'a fixed short slot can still take extra time (free slots after it move)');
});

// ---------- custom times (the team picks any start and end) ----------
import { planCustomTime, CUSTOM_MIN_MINUTES } from '../lib/day-schedule.ts';

// The real timetables (db/seed.json.gz): theatre 1 = Couple Theater EC; theatre 2 = BTM; theatre 3 closes at 00:45.
const T1 = [slot(1, '10:00', '12:00'), slot(2, '12:15', '14:15'), slot(3, '14:30', '16:30'), slot(4, '17:00', '18:00'), slot(5, '18:30', '20:30'), slot(6, '20:45', '22:45'), slot(7, '23:00', '01:00')];
const T2 = [slot(1, '09:30', '11:30'), slot(2, '12:00', '14:00'), slot(3, '14:30', '16:30'), slot(4, '16:45', '18:45'), slot(5, '19:00', '21:00'), slot(6, '21:15', '23:15'), slot(7, '23:30', '01:00')];
const T3 = [slot(1, '10:00', '12:00'), slot(2, '12:30', '14:30'), slot(3, '15:00', '17:00'), slot(4, '18:00', '20:00'), slot(5, '20:30', '22:30'), slot(6, '22:45', '00:45')];
const hm = (t: string) => { const [h, m] = t.split(':').map(Number); const x = h * 60 + m; return x < 300 ? x + 1440 : x; };
/** The day after a custom booking: the carrying slot is booked at the custom time; every other slot is rebuilt around it. */
function withCustom(slots: ReturnType<typeof slot>[], from: string, to: string, others: [number, Occ][] = []) {
  const plan = planCustomTime(slots, others.map(([id, o]) => ({ slotId: id, start: o.start, end: o.end })), [], from, to);
  assert.equal(plan.ok, true, plan.ok ? '' : plan.error);
  if (!plan.ok) throw new Error();
  const d = day(slots, [...others, [plan.slotId, booking(99, plan.start, plan.end)]]);
  return { plan, d };
}

test('custom 9:00 - 11:00 on a room that opens at 10:00 is filed under the 10:00 slot; the rest of the day is untouched', () => {
  const { plan, d } = withCustom(T1, '09:00', '11:00');
  assert.equal(plan.slotId, 1);
  assert.deepEqual([d[1].status, d[1].start, d[1].end], ['booked', hm('09:00'), hm('11:00')]);
  for (const id of [2, 3, 4, 5, 6, 7]) assert.equal(d[id].shifted, false, `slot ${id} keeps its time`);
  assert.equal(d[2].start, hm('12:15'));
});

test('custom 11:00 - 13:00 on BTM: the slot with the closest start carries it and the 9:30 slot becomes a 1-hour slot before it', () => {
  const { plan, d } = withCustom(T2, '11:00', '13:00');
  assert.equal(plan.slotId, 2, '12:00 is 60 min from 11:00; 9:30 is 90 min');
  assert.deepEqual([d[1].status, d[1].short, d[1].start, d[1].end], ['open', true, hm('09:30'), hm('10:30')]); // 15 min clear before 11:00
  assert.equal(d[1].maxExtra, 0);
  assert.equal(d[3].start, hm('14:30'), 'later slots are not moved when there is no overlap');
});

test('custom 22:30 - 00:30 on theatre 1: the 20:45 slot is cut to 1½ hours and the closing slot is carried', () => {
  const { plan, d } = withCustom(T1, '22:30', '00:30');
  assert.equal(plan.slotId, 7);
  assert.deepEqual([d[6].status, d[6].short, d[6].start, d[6].end], ['open', true, hm('20:45'), hm('22:15')]);
  assert.equal(d[7].status, 'booked');
  assert.equal(d[5].start, hm('18:30'));
});

test('custom time in the last slot: the evenings before it split into the slots that still fit', () => {
  // 8:00 PM - midnight on theatre 1 (4 hours, the longest) carried by 20:45; the 18:30 - 20:30 slot must now end 15 min before 8:00 PM.
  const { d } = withCustom(T1, '20:00', '00:00');
  // 75 minutes are left before 7:45 PM (15 min before the custom time): a 1-hour slot fits, 1½ hours do not.
  assert.deepEqual([d[5].status, d[5].short, d[5].start, d[5].end], ['open', true, hm('18:30'), hm('19:30')]);
  assert.equal(d[7].status, 'unavailable', 'the closing slot is inside the custom booking');
});

test('a free slot that runs into a custom booking is never left open (website could double-book it)', () => {
  const { d } = withCustom(T2, '17:30', '19:30');
  for (const id of Object.keys(d).map(Number)) {
    if (d[id].status === 'open') {
      const clash = d[id].start < hm('19:30') + GAP_MIN && d[id].end + GAP_MIN > hm('17:30');
      assert.equal(clash, false, `slot ${id} ${d[id].start}-${d[id].end} overlaps the custom booking`);
    }
  }
});

test('after a custom booking ends late, the next free slot moves later (never earlier) and keeps 15 minutes', () => {
  const { d } = withCustom(T2, '12:30', '15:30');
  assert.equal(d[3].status === 'open' ? d[3].start : -1, hm('15:45'));
  assert.ok(d[3].shifted);
  assert.ok(d[4].status === 'unavailable' || d[4].start >= d[3].end + GAP_MIN || d[4].short);
});

test('the day never runs past closing: a custom time may not end after the last slot', () => {
  assert.equal(planCustomTime(T3, [], [], '22:30', '01:30').ok, false, 'theatre 3 closes at 00:45');
  assert.equal(planCustomTime(T3, [], [], '22:45', '00:45').ok, true);
  assert.equal(planCustomTime(T1, [], [], '23:00', '01:00').ok, true);
  assert.equal(planCustomTime(T1, [], [], '23:00', '01:15').ok, false);
});

test('custom times need at least an hour, 15 minutes clear of other bookings, and an overlap with a usual slot', () => {
  assert.equal(planCustomTime(T1, [], [], '10:00', '10:30').ok, false);
  assert.equal(CUSTOM_MIN_MINUTES, 60);
  const other = [{ slotId: 2, start: hm('12:15'), end: hm('14:15') }];
  assert.equal(planCustomTime(T1, other, [], '10:00', '12:10').ok, false, 'ends 5 minutes before a booking');
  assert.equal(planCustomTime(T1, other, [], '10:00', '12:00').ok, true, 'exactly 15 minutes clear');
  assert.equal(planCustomTime(T1, other, [], '14:30', '16:00').ok, true);
  assert.equal(planCustomTime(T1, other, [], '14:20', '16:00').ok, false, 'starts 5 minutes after a booking');
  assert.equal(planCustomTime(T1, [], [], '07:00', '08:30').ok, false, 'no usual slot there');
  assert.equal(planCustomTime(T1, [], [{ slotId: 3 }], '14:30', '16:00').ok, false, 'blocked slot');
  assert.equal(planCustomTime(T1, [], [{ slotId: null }], '11:00', '13:00').ok, false, 'whole day blocked');
});

test('extra hours of a booking count: the custom time cannot touch them', () => {
  const stretched = [{ slotId: 1, start: hm('10:00'), end: hm('14:00') }]; // 10:00 - 12:00 plus 2 extra hours
  assert.equal(planCustomTime(T1, stretched, [], '14:05', '16:00').ok, false);
  assert.equal(planCustomTime(T1, stretched, [], '14:15', '16:00').ok, true);
});

test('a slot already booked cannot carry a second booking', () => {
  const other = [{ slotId: 1, start: hm('10:00'), end: hm('12:00') }];
  const plan = planCustomTime(T1, other, [], '12:30', '14:30');
  assert.equal(plan.ok && plan.slotId, 2);
});

test('sweep: for every custom time on every real timetable, no open slot overlaps the booking or another open slot (15 min apart)', () => {
  const all = [T1, T2, T3];
  for (const slots of all) {
    for (let from = 8 * 60; from <= 24 * 60; from += 15) {
      for (let len = 60; len <= 360; len += 15) {
        const f = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
        const plan = planCustomTime(slots, [], [], f(from), f(from + len));
        if (!plan.ok) continue;
        const d = Object.values(day(slots, [[plan.slotId, booking(99, plan.start, plan.end)]]));
        const open = d.filter((x) => x.status === 'open').sort((a, b) => a.start - b.start);
        for (const o of open) {
          assert.ok(o.start >= o.end - 1 ? false : true, 'positive length');
          assert.ok(o.end + GAP_MIN <= plan.start || o.start >= plan.end + GAP_MIN, `custom ${f(from)}+${len}: slot ${o.id} ${o.start}-${o.end} touches it`);
        }
        for (let i = 1; i < open.length; i++) assert.ok(open[i].start >= open[i - 1].end + GAP_MIN, `custom ${f(from)}+${len}: open slots ${open[i - 1].id}/${open[i].id} overlap`);
        const closing = Math.max(...slots.map((x) => hm(x.end_time)));
        for (const o of open) assert.ok(o.end <= Math.max(closing, hm(slots[slots.length - 1].end_time)) , 'nothing past closing');
        for (const o of d) assert.ok(o.start >= (slots.find((x) => x.id === o.id)!.start_time ? hm(slots.find((x) => x.id === o.id)!.start_time) : 0) || o.status === 'booked', 'slots never move earlier');
      }
    }
  }
});

test('two custom times inside one long slot: the second is an extra obstacle, later slots clear it by 15 minutes', () => {
  // Theatre 1: 10:00-12:00 slot carries 10:00-11:00; a second custom booking 11:15-12:15 shares it.
  const first = planCustomTime(T1, [], [], '10:00', '11:00');
  assert.ok(first.ok);
  const firstBooking = { slotId: first.ok ? first.slotId : 0, start: hm('10:00'), end: hm('11:00'), custom: true };
  const second = planCustomTime(T1, [firstBooking], [], '11:15', '12:15');
  assert.deepEqual(second.ok && second.slotId, 1, 'filed under the slot that already carries the first');
  const d = Object.fromEntries(buildDay(T1, new Map([[1, booking(1, hm('10:00'), hm('11:00'))]]), [], 1, [booking(2, hm('11:15'), hm('12:15'))]).map((x) => [x.id, x]));
  assert.equal(d[1].status, 'booked');
  // 12:15 PM slot would start inside the 15-minute gap: moved to 12:30 PM, and the rest follow (never earlier).
  assert.deepEqual([d[2].status, d[2].start, d[2].shifted], ['open', hm('12:30'), true]);
  assert.ok(d[3].start >= d[2].end + GAP_MIN);
});

test('a second custom time that touches a normal booking is still refused', () => {
  const normal = { slotId: 1, start: hm('10:00'), end: hm('12:00'), custom: false };
  assert.equal(planCustomTime(T1, [normal], [], '11:00', '13:00').ok, false);
});
