import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composeText } from '../lib/server/whatsapp.ts';

const booking = {
  id: 1, ref: 'MBEC-01', customer_name: 'Test', phone: '9876543210', whatsapp: '9876543210', booking_date: '2026-12-15',
  slot_label: '11:30 AM – 2:00 PM', theatre_name: 'Celebration Theater', branch_name: 'Electronic City', total: 5047, amount_paid: 500,
};

test('a booking with a discount shows the discount next to the total in the confirmation', () => {
  const text = composeText('confirmation', { ...booking, discount: 500 });
  assert.match(text, /Total: ₹5,047 \(after ₹500 discount\)/);
});

test('no discount: the total line is unchanged', () => {
  const text = composeText('confirmation', { ...booking, discount: 0 });
  assert.match(text, /Total: ₹5,047\n/);
});

test('closing a booking: the final bill lists every extra with its price, the discount, total, paid and balance', () => {
  const text = composeText('completed', {
    ...booking, discount: 500, total: 6047, amount_paid: 6047, advance_paid: 500, package_name: 'Kids Premium', extra_persons: 2, cake_name: 'White Forest · 500 g',
    extra_hours: 1, extra_hour_amount: 1000,
    items: [
      { kind: 'addon', name: 'DSLR Photography', price: 1500, qty: 1 },
      { kind: 'custom', name: 'Extra balloons', price: 300, qty: 2 },
    ],
  });
  assert.match(text, /BOOKING COMPLETED/);
  assert.match(text, /Package: Kids Premium \(\+2 extra person\)/);
  assert.match(text, /Add-ons: DSLR Photography ₹1,500, Extra balloons ×2 ₹600, 1 extra hour\(s\) ₹1,000/);
  assert.match(text, /Discount: ₹500\nTotal: ₹6,047\nAdvance Paid: ₹500\nBalance Paid: ₹5,547\nBalance Due: ₹0/);
});

test('final bill with no discount says None', () => {
  assert.match(composeText('completed', { ...booking, discount: 0 }), /Discount: None/);
});

test('a cake the guest pays for, and a custom item such as a custom cake, show their price', () => {
  const b = { ...booking, cake_name: 'Custom Photo Cake · 1 kg', cake_amount: 1200, items: [{ kind: 'custom' as const, name: 'Custom cake', price: 800, qty: 1 }] };
  const confirmation = composeText('confirmation', b);
  assert.match(confirmation, /Cake: Custom Photo Cake · 1 kg ₹1,200/);
  assert.match(confirmation, /Add-ons: \*Custom cake ₹800\*/);
  assert.match(composeText('completed', b), /Cake: Custom Photo Cake · 1 kg ₹1,200/);
});

test('confirmation carries the booking notes (guest or team); empty notes show a dash', () => {
  assert.match(composeText('confirmation', { ...booking, notes: 'Name on cake: Happy Birthday Priya' }), /Add-ons: .*\nNotes: Name on cake: Happy Birthday Priya\n/);
  assert.match(composeText('confirmation', { ...booking, notes: '' }), /\nNotes: —\n/);
});

test('reminder says tomorrow with the date, and links the full terms', () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const d = new Date(`${today}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1);
  const text = composeText('reminder', { ...booking, booking_date: d.toISOString().slice(0, 10) });
  assert.match(text, /Your celebration with us is tomorrow, \w{3} \d{2}\/\d{2}\/\d{4}! 🎉/);
  assert.match(text, /Full terms: https?:\/\/\S+\/terms-and-conditions/);
  assert.match(text, /call or WhatsApp us on \+91 99029 23656/);
});

test('payment screenshot message is titled "PAYMENT TO VERIFY"; cancellation gives the phone number, not "reply"', () => {
  assert.match(composeText('received', booking), /PAYMENT TO VERIFY/);
  const c = composeText('cancellation', booking);
  assert.doesNotMatch(c, /reply to this message/);
  assert.match(c, /call or WhatsApp us on \+91 99029 23656/);
});

test('booked by and special person both appear when they differ', () => {
  for (const kind of ['confirmation', 'reminder', 'completed', 'admin_alert'] as const) {
    assert.match(composeText(kind, { ...booking, customer_name: 'Ravi', special_person_name: 'Priya' }), /Ravi \(for Priya\)/, kind);
  }
  assert.match(composeText('confirmation', { ...booking, customer_name: 'Priya', special_person_name: 'priya ' }), /Hi Priya,/);
});

test('confirmation lists every add-on when there is room, and never goes over the WhatsApp limit', () => {
  const includes = ['500 g pastry cake (12 flavours)', 'Fog entry – 1 pot', 'Premium room decoration', 'Private movie screening',
    'Personalised name board', 'Neon light (Happy Birthday / Anniversary)', 'Photo props', 'LED name letters', 'Balloon arch'];
  const addons = ['Cold Pyro Sparkle Entry', "Kid's Car entry", "Kid's Theme Cutout", 'Bubble Entry', 'Rose petal path', 'DSLR Photography'];
  const order = { ...booking, customer_name: 'Ravi Kumar', special_person_name: 'Priya Sharma', package_name: 'BTM Special', package_includes: includes,
    cake_name: 'Butterscotch · 500 g', notes: 'animal cartoon', items: addons.map((name) => ({ kind: 'addon', name, price: 500, qty: 1 })) };
  const text = composeText('confirmation', order);
  for (const a of addons) assert.ok(text.includes(a), `missing ${a}`);
  assert.ok(text.length <= 1024, `too long: ${text.length}`);

  // Worst case: very long lists and notes still fit, cut with "and more (see ticket)".
  const huge = { ...order, notes: 'x'.repeat(300), package_includes: Array.from({ length: 30 }, (_, i) => `Long inclusion item number ${i}`),
    items: Array.from({ length: 30 }, (_, i) => ({ kind: 'addon', name: `Add-on with a long name ${i}`, price: 100, qty: 1 })) };
  for (const kind of ['confirmation', 'reschedule'] as const) {
    const t = composeText(kind, huge);
    assert.ok(t.length <= 1024, `${kind} too long: ${t.length}`);
    assert.match(t, /and more \(see ticket\)/);
  }
});

test('the birthday / anniversary number is in the confirmation, reschedule and final bill; blank shows a dash', () => {
  for (const kind of ['confirmation', 'reschedule', 'completed'] as const) {
    assert.match(composeText(kind, { ...booking, age_number: '25' }), /\nAge \/ Anniversary: 25\n/, kind);
    assert.match(composeText(kind, { ...booking, age_number: '' }), /\nAge \/ Anniversary: —\n/, kind);
    assert.match(composeText(kind, booking), /\nAge \/ Anniversary: —\n/, kind);
  }
  // It sits with the package details, before the payment summary.
  const t = composeText('confirmation', { ...booking, age_number: '25', notes: 'cake text' });
  assert.ok(t.indexOf('Notes: cake text') < t.indexOf('Age / Anniversary: 25') && t.indexOf('Age / Anniversary: 25') < t.indexOf('Payment Summary'));
});

test('the Branch line shows the branch message name (Hosa Road, Electronic City), or the branch name when none is set', () => {
  for (const kind of ['confirmation', 'reschedule', 'completed', 'reminder', 'received'] as const) {
    assert.match(composeText(kind, { ...booking, branch_message_name: 'Hosa Road, Electronic City' }), /Branch: Hosa Road, Electronic City\n/, kind);
    assert.match(composeText(kind, booking), /Branch: Electronic City\n/, kind);
  }
});

test('with the number and the longer branch name the confirmation still fits one message (1024 characters)', () => {
  const big = { ...booking, occasion: 'Bride to be', age_number: '25', branch_message_name: '9th Main Road, BTM 1st Stage', notes: 'x'.repeat(300), package_includes: Array.from({ length: 30 }, (_, i) => `Long inclusion item number ${i}`),
    items: Array.from({ length: 30 }, (_, i) => ({ kind: 'addon' as const, name: `Add-on with a long name ${i}`, price: 100, qty: 1 })) };
  for (const kind of ['confirmation', 'reschedule', 'completed'] as const) assert.ok(composeText(kind, big).length <= 1024, `${kind}: ${composeText(kind, big).length}`);
});

test('phone, occasion and age appear in all booking WhatsApp messages', () => {
  const fullBooking = { ...booking, phone: '9448548554', whatsapp: '9448548554', occasion: 'Bride to be', age_number: '25' };
  for (const kind of ['confirmation', 'reschedule', 'received', 'cancellation', 'reminder', 'completed'] as const) {
    const text = composeText(kind, fullBooking);
    assert.match(text, /\nPhone: \+919448548554\n/, `${kind} phone`);
    assert.match(text, /\nOccasion: Bride to be\n/, `${kind} occasion`);
    assert.match(text, /\nAge \/ Anniversary: 25\n/, `${kind} age`);
    assert.ok(text.length <= 1024, `${kind} too long: ${text.length}`);
  }
  const alert = composeText('admin_alert', fullBooking);
  assert.match(alert, /\nWhatsApp: \+919448548554\n/);
  assert.match(alert, /\nOccasion: Bride to be\n/);
  assert.match(alert, /\nAge \/ Anniversary: 25\n/);
  // Blank occasion falls back to a dash.
  assert.match(composeText('confirmation', booking), /\nOccasion: —\n/);
});
