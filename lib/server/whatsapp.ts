import 'server-only';
import { q, one } from './db';
import { addDays, chargedQty, formatDate, inr, todayIST, type BookingItem } from '../booking-rules';
import { MESSAGE_FORMATS, fillMessage } from '../message-formats';
import { ticketPath } from './ticket-key';

/**
 * Official Meta WhatsApp Cloud API.
 *
 * Env:
 *   WHATSAPP_TOKEN            permanent system-user access token
 *   WHATSAPP_PHONE_NUMBER_ID  sender phone-number id from Meta dashboard
 *   WHATSAPP_API_VERSION      optional, default v21.0
 *   WHATSAPP_TEMPLATE_LANG    optional, default en
 *   WHATSAPP_TEMPLATE_<KIND>  optional approved template name per kind
 *                             (CONFIRMATION, RECEIVED, RESCHEDULE, CANCELLATION, REMINDER, COMPLETED, ADMIN_ALERT, ENQUIRY_ALERT, DAILY_REPORT, TOMORROW_LIST).
 *                             The variables each template takes are listed in docs/WHATSAPP_TEMPLATES.md.
 *   WHATSAPP_REPORT_NUMBER    the number that gets the 3 AM daily report and the 10 PM list of tomorrow's bookings (lib/server/reports.ts)
 *   WHATSAPP_ADMIN_NUMBER     optional fallback for team alerts. Each branch's alerts (payment to verify, copies of the
 *                             confirmation and final bill, enquiries) go to that branch's phone number shown on the website.
 *
 * Without a template, the same wording is sent as plain text. Meta only delivers plain text
 * inside the 24-hour customer service window, so templates are recommended.
 */

export type MessageKind = 'confirmation' | 'received' | 'reschedule' | 'cancellation' | 'reminder' | 'completed' | 'custom' | 'admin_alert' | 'enquiry_alert' | 'daily_report' | 'tomorrow_list';

/** Team reports: sent with their own ready-made variables (not a booking) to the report number. */
const REPORT_KINDS: MessageKind[] = ['daily_report', 'tomorrow_list'];

export function whatsappConfigured() {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

function normalizePhone(phone: string): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

interface BookingForMessage {
  id: number; ref: string; customer_name: string; phone: string; whatsapp: string; booking_date: string; slot_label: string;
  theatre_name: string; branch_name: string; branch_message_name?: string; age_number?: string; total: number; amount_paid: number; advance_paid?: number | null; refund_amount?: number; discount?: number; extra_hour_amount?: number; cake_amount?: number; notes?: string; branch_phone?: string;
  special_person_name?: string; occasion?: string; package_name?: string; extra_persons?: number; extra_hours?: number;
  cake_name?: string; package_includes?: string[]; items?: BookingItem[];
}


function ticketUrl(ref: string) {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://moviebash.in').replace(/\/$/, '');
  return `${base}${ticketPath(ref)}`;
}

function termsUrl() {
  return `${(process.env.NEXT_PUBLIC_APP_URL || 'https://moviebash.in').replace(/\/$/, '')}/terms-and-conditions`;
}

/** "tomorrow, Sat 19/12/2026" / "today, ..." / the plain date, for the reminder. */
export function whenText(bookingDate: string, today = todayIST()) {
  const d = String(bookingDate).slice(0, 10);
  const date = formatDate(d).replace(',', '');
  return d === addDays(today, 1) ? `tomorrow, ${date}` : d === today ? `today, ${date}` : `on ${date}`;
}

function adminBookingUrl(id: number) {
  const base = (process.env.NEXT_PUBLIC_APP_URL || 'https://moviebash.in').replace(/\/$/, '');
  return `${base}/admin/bookings/${id}`;
}

/** "Ravi (for Priya)" when the person who booked and the person celebrated differ; otherwise the one name. */
export function guestNames(b: { customer_name?: string | null; special_person_name?: string | null }) {
  const booker = String(b.customer_name || '').trim();
  const special = String(b.special_person_name || '').trim();
  if (!booker) return special;
  if (!special || booker.toLowerCase() === special.toLowerCase()) return booker;
  return `${booker} (for ${special})`;
}

function params(b: BookingForMessage) {
  return [
    guestNames(b), b.ref, formatDate(b.booking_date), b.slot_label, b.theatre_name, b.branch_message_name || b.branch_name,
    inr(b.total), inr(b.amount_paid), inr(b.total - b.amount_paid), ticketUrl(b.ref),
  ];
}

/** The cake with what it costs when the guest pays for it (a bigger or extra cake); a cake in the package shows no price. */
const cakeText = (b: BookingForMessage) => b.cake_name ? `${b.cake_name}${Number(b.cake_amount) > 0 ? ` ${inr(Number(b.cake_amount))}` : ''}` : '—';

/** Meta refuses a message over 1024 characters; a little is kept spare. */
const MESSAGE_LIMIT = 1000;
const MORE = ' and more (see ticket)';

/** A list cut at a clean point so the result (with "and more") is at most `max` characters. */
const shortList = (list: string[], max: number) => {
  const text = list.join(', ');
  if (text.length <= max) return text || '—';
  const cut = text.lastIndexOf(', ', Math.max(0, max - MORE.length));
  return `${cut > 0 ? text.slice(0, cut) : text.slice(0, Math.max(0, max - MORE.length - 1)).trimEnd()}${MORE}`;
};

/** Customer phone number as the messages show it ('—' when missing). */
const phoneText = (b: BookingForMessage) => {
  const digits = normalizePhone(b.phone || b.whatsapp);
  return digits.length >= 11 ? `+${digits}` : String(b.phone || b.whatsapp || '').trim() || '—';
};

/** Event name / occasion (Birthday, Anniversary, Bride to be, etc.) as the messages show it ('—' when blank). */
const occasionText = (b: BookingForMessage) => String(b.occasion || '').trim().slice(0, 40) || '—';

/** The birthday / anniversary number as the messages show it ('—' when none was given, like the notes and the cake). */
const ageText = (b: BookingForMessage) => String(b.age_number || '').trim().slice(0, 20) || '—';

/** Booking notes as the confirmation shows them. */
const notesText = (b: BookingForMessage) => String(b.notes || '').trim().slice(0, 200) || '—';

/** Confirmation / reschedule with the package details (14 variables; the confirmation adds phone, occasion, notes and age). */
function detailedParams(b: BookingForMessage) {
  const [name, ref, date, time, theatre, branch, total, paid, balance, link] = params(b);
  const items = b.items || [];
  const discount = Number(b.discount) || 0;
  const entry = items.find((i) => i.entry)?.name;
  const extras = [
    ...items.filter((i) => !i.entry && (i.kind === 'addon' || i.kind === 'custom')).map((i) =>
      `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}${i.kind === 'custom' && i.price > 0 ? ` ${inr(i.price * chargedQty(i))}` : ''}`),
    ...(b.extra_hours ? [`${b.extra_hours} extra hour(s)`] : []),
  ];
  const pack = `${b.package_name || 'Custom'}${b.extra_persons ? ` (+${b.extra_persons} extra person)` : ''}`;
  const includes = [...(b.package_includes || []), ...(entry ? [`Free entry: ${entry}`] : [])];
  const head = [name.slice(0, 40), ref, date, time, theatre, branch, pack];
  const tail = [discount > 0 ? `${total} (after ${inr(discount)} discount)` : total, paid, balance, link];
  // Room left in the longest layout (the confirmation, which also carries phone, occasion, notes and age) once everything else is filled in.
  const room = MESSAGE_LIMIT - fillMessage(MESSAGE_FORMATS.confirmation, [head[0], head[1], phoneText(b), occasionText(b), ...head.slice(2), '', cakeText(b), '', notesText(b), ageText(b), ...tail]).length;
  // Add-ons are what the guest paid for, so they get the room first; the package inclusions (also on the ticket) take the rest.
  // In bold (*…*, which WhatsApp shows as bold), so the team and the guest do not miss what was paid for.
  const addOnList = shortList(extras, Math.max(88, room - 62));
  const addOns = extras.length ? `*${addOnList}*` : addOnList;
  const inclusions = shortList(includes, Math.max(60, room - addOns.length));
  return [...head, inclusions, cakeText(b), addOns, ...tail];
}

/** Final bill when a booking is closed: every extra added on the day, with its price, then discount, total, paid and balance. */
function completedParams(b: BookingForMessage) {
  const [name, ref, date, time, theatre, branch, total, paid, balance, link] = params(b);
  const lines = (b.items || []).map((i) => {
    const amount = Math.max(0, Math.round(i.price || 0)) * chargedQty(i);
    return `${i.name}${i.qty > 1 ? ` ×${i.qty}` : ''}${amount > 0 ? ` ${inr(amount)}` : ''}`;
  });
  if (b.extra_hours) lines.push(`${b.extra_hours} extra hour(s)${b.extra_hour_amount ? ` ${inr(b.extra_hour_amount)}` : ''}`);
  const discount = Number(b.discount) || 0;
  const pack = `${b.package_name || 'Custom'}${b.extra_persons ? ` (+${b.extra_persons} extra person)` : ''}`;
  return [
    name.slice(0, 40), ref, date, time, theatre, branch, pack, cakeText(b), shortList(lines, 330),
    discount > 0 ? inr(discount) : 'None', total, paid, balance, link,
  ];
}

/**
 * Variable layouts to try for a booking message, newest first. The next one is used only when Meta says the
 * approved template has a different number of {{n}}: the later ones are for templates approved earlier.
 * The current layouts are listed in docs/WHATSAPP_TEMPLATES.md.
 */
function templateLayouts(kind: MessageKind, b: BookingForMessage): string[][] {
  const full = params(b);
  const [name, ref, date, time, theatre, branch, total, , balance, link] = full;
  const phone = phoneText(b);
  const occasion = occasionText(b);
  const age = ageText(b);
  switch (kind) {
    case 'confirmation': {
      // Newest layout adds phone and occasion after Ticket No (18 variables); older layouts stay as fallbacks for previously approved templates.
      const d = detailedParams(b);
      const notes = notesText(b);
      return [
        [...d.slice(0, 2), phone, occasion, ...d.slice(2, 10), notes, age, ...d.slice(10)],
        [...d.slice(0, 10), notes, age, ...d.slice(10)],
        [...d.slice(0, 10), notes, ...d.slice(10)],
        d,
        full,
      ];
    }
    case 'completed': {
      const c = completedParams(b);
      const totalPaid = Number(b.amount_paid) || 0;
      const adv = Math.max(0, Math.min(Number(b.advance_paid ?? 0) || 0, totalPaid));
      const balancePaid = Math.max(0, totalPaid - adv);
      return [
        // Newest 18-variable layout splits Paid into Advance Paid and Balance Paid.
        [...c.slice(0, 2), phone, occasion, ...c.slice(2, 9), age, ...c.slice(9, 11), inr(adv), inr(balancePaid), ...c.slice(12)],
        // Fallbacks for previously approved templates.
        [...c.slice(0, 2), phone, occasion, ...c.slice(2, 9), age, ...c.slice(9)],
        [...c.slice(0, 9), age, ...c.slice(9)],
        c,
      ];
    }
    case 'reschedule': {
      const d = detailedParams(b);
      return [
        [...d.slice(0, 2), phone, occasion, ...d.slice(2, 10), age, ...d.slice(10)],
        [...d.slice(0, 10), age, ...d.slice(10)],
        d,
        [name, ref, date, time, theatre, branch, link],
        full,
      ];
    }
    case 'received': return [[name, ref, phone, occasion, age, date, time, theatre, branch, link], [name, ref, date, time, theatre, branch, link]];
    case 'cancellation': return [[name, ref, phone, occasion, age, date, branch, inr(b.amount_paid), inr(b.refund_amount || 0)], [name, ref, date, branch, inr(b.amount_paid), inr(b.refund_amount || 0)], [name, ref, date], full];
    case 'reminder': return [[name, whenText(b.booking_date), ref, phone, occasion, age, time, theatre, branch, balance, termsUrl()], [name, whenText(b.booking_date), ref, time, theatre, branch, balance, termsUrl()], [name, ref, time, theatre, branch, balance], full];
    case 'admin_alert': {
      const guest = guestNames(b);
      const waPhone = `+${normalizePhone(b.whatsapp || b.phone)}`;
      const when = `${date} · ${time}`;
      return [
        [ref, guest, waPhone, occasion, age, when, theatre, branch, total, adminBookingUrl(b.id)],
        [ref, guest, waPhone, occasion, when, theatre, branch, total, adminBookingUrl(b.id)],
        [ref, guest, waPhone, occasion, when, `${theatre}, ${branch}`, total, adminBookingUrl(b.id)],
      ];
    }
    default: return [full];
  }
}

/** The message as plain text, in the same wording as the template ('' for custom messages). */
export function composeText(kind: MessageKind, b: BookingForMessage): string {
  return kind === 'custom' ? '' : fillMessage(MESSAGE_FORMATS[kind as keyof typeof MESSAGE_FORMATS], templateLayouts(kind, b)[0]);
}

async function callApi(payload: Record<string, unknown>): Promise<{ ok: boolean; id?: string; error?: string; code?: number }> {
  const version = process.env.WHATSAPP_API_VERSION || 'v21.0';
  try {
    const res = await fetch(`https://graph.facebook.com/${version}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
      cache: 'no-store',
      signal: AbortSignal.timeout(12_000), // never let a slow Meta call hold the booking request
    });
    const json: any = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json?.error?.message || `HTTP ${res.status}`, code: json?.error?.code };
    return { ok: true, id: json?.messages?.[0]?.id };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

/** Meta rejects line breaks, tabs and long runs of spaces inside a template variable. */
const cleanVar = (t: unknown) => String(t).replace(/\s*[\r\n\t]+\s*/g, ' · ').replace(/ {2,}/g, ' ').trim().slice(0, 900) || '—';

/** Sends a WhatsApp message and records it in whatsapp_messages. Never throws. */
export async function sendWhatsApp(opts: { to: string; kind: MessageKind; booking?: BookingForMessage; text?: string; vars?: string[]; branch?: string }) {
  const to = normalizePhone(opts.to);
  // Enquiry alerts also carry the branch ('—' when the guest chose none).
  const report = REPORT_KINDS.includes(opts.kind) && opts.vars ? opts.vars : null;
  const enquiry = !report && opts.vars && [...opts.vars.map((v) => v.slice(0, 550)), opts.branch || '—'];
  const text = opts.booking ? opts.text || composeText(opts.kind, opts.booking)
    : report ? fillMessage(MESSAGE_FORMATS[opts.kind as 'daily_report' | 'tomorrow_list'], report)
    : enquiry ? fillMessage(MESSAGE_FORMATS.enquiry_alert, enquiry) : opts.text || '';
  const template = process.env[`WHATSAPP_TEMPLATE_${opts.kind.toUpperCase()}`];

  let status = 'not_configured';
  let providerId = '';
  let error = 'WhatsApp API is not configured (WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID).';

  if (whatsappConfigured() && to.length >= 11 && text) {
    const layouts = opts.booking ? templateLayouts(opts.kind, opts.booking) : report ? [report] : enquiry && opts.vars ? [enquiry, opts.vars] : [];
    const sendTemplate = (values: string[]) => callApi({
      to, type: 'template',
      template: {
        name: template,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'en' },
        components: [{ type: 'body', parameters: values.map((t) => ({ type: 'text', text: cleanVar(t) })) }],
      },
    });
    const sendText = () => callApi({ to, type: 'text', text: { preview_url: true, body: text } });
    const isTeamAlert = opts.kind === 'admin_alert' || opts.kind === 'enquiry_alert' || REPORT_KINDS.includes(opts.kind);
    let result = template && layouts.length ? await sendTemplate(layouts[0]) : await sendText();
    // 132000 = wrong variable count: the approved template uses another layout.
    for (const values of layouts.slice(1)) {
      if (!template || result.code !== 132000) break;
      result = await sendTemplate(values);
    }
    // A missing or unapproved alert template still gets through if the team number wrote to us in the last 24 hours.
    let templateError = '';
    if (template && layouts.length && !result.ok && isTeamAlert) {
      templateError = `Template "${template}": ${result.error}. Sent as plain text.`;
      result = await sendText();
    }
    status = result.ok ? 'sent' : 'failed';
    providerId = result.id || '';
    // A refused template names itself in the log, so a name or language mismatch is visible at once.
    const lang = process.env.WHATSAPP_TEMPLATE_LANG || 'en';
    error = !result.ok && template && layouts.length && !templateError
      ? `Template "${template}" (language ${lang}): ${result.error}`
      : result.error || templateError;
  } else if (to.length < 11) {
    status = 'failed';
    error = 'Invalid phone number';
  }

  await q(
    'INSERT INTO whatsapp_messages (booking_id, to_phone, kind, body, status, provider_id, error) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [opts.booking?.id ?? null, to, opts.kind, text, status, providerId, error]
  ).catch(() => {});

  return { status, error };
}

/** wa.me link with the same text, used as a manual fallback in admin. */
export function waLink(to: string, text: string) {
  return `https://wa.me/${normalizePhone(to)}?text=${encodeURIComponent(text)}`;
}

/**
 * Confirmation to the guest, plus the same message to the admin number so the team has every confirmed booking in WhatsApp.
 * The admin copy uses the same approved template (no new template needed) and is skipped when the admin is the guest.
 */
export async function sendConfirmation(booking: BookingForMessage) {
  return sendWithAdminCopy('confirmation', booking);
}

/**
 * The team number for a branch: its phone as shown on the website (Admin → Branches), so Electronic City alerts go to the
 * Electronic City number and BTM alerts to the BTM number. Without a branch or a usable number: WHATSAPP_ADMIN_NUMBER.
 */
export async function teamNumber(branch?: { phone?: string | null; name?: string | null }): Promise<string> {
  let phone = String(branch?.phone || '');
  if (!phone && branch?.name) phone = (await one<{ phone: string }>('SELECT phone FROM branches WHERE name=$1', [branch.name]).catch(() => null))?.phone || '';
  return normalizePhone(phone).length >= 11 ? phone : (process.env.WHATSAPP_ADMIN_NUMBER || '');
}

/** Sends a booking message to the guest and the same message to the branch's team number (once, when they differ). */
export async function sendWithAdminCopy(kind: MessageKind, booking: BookingForMessage) {
  const guestTo = booking.whatsapp || booking.phone;
  const adminTo = await teamNumber({ phone: booking.branch_phone });
  const copy = adminTo && normalizePhone(adminTo) !== normalizePhone(guestTo);
  const [guest] = await Promise.all([
    sendWhatsApp({ to: guestTo, kind, booking }),
    copy ? sendWhatsApp({ to: adminTo, kind, booking }) : null,
  ]);
  return guest;
}
