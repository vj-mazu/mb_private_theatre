import 'server-only';
import { q } from './db';
import { revenueReport } from './revenue';
import { guestNames, sendWhatsApp } from './whatsapp';
import { MESSAGE_FORMATS, fillMessage } from '../message-formats';
import { PAYMENT_METHODS, addDays, dayMinutes, formatDate, inr, todayIST } from '../booking-rules';

/**
 * The two team reports, sent on WhatsApp to WHATSAPP_REPORT_NUMBER:
 *  - 3:00 AM  daily report for yesterday: money received (by payment type and branch), bookings, revenue, expenses, profit.
 *             It uses revenueReport(), the same figures as the Revenue tab.
 *  - 10:00 PM tomorrow's bookings, one message per branch (more than one when the list is long), with branch totals.
 * The wording is in lib/message-formats.ts (daily_report, tomorrow_list) and docs/WHATSAPP_TEMPLATES.md.
 */

export const reportNumber = () => (process.env.WHATSAPP_REPORT_NUMBER || '').trim();

const money = (n: number) => (n < 0 ? `−${inr(-n)}` : inr(n));
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Variables of the daily report for one day (a day that ran past midnight is still that day's: payments are counted by India date). */
export async function dailyReportVars(day: string): Promise<string[]> {
  const [r, branches] = await Promise.all([revenueReport(day, day), q<{ name: string; label: string }>("SELECT name, COALESCE(NULLIF(message_name,''), name) AS label FROM branches WHERE is_active ORDER BY id")]);
  const label = (v: string) => PAYMENT_METHODS.find((p) => p.value === v)?.label || v;
  const byType = [...PAYMENT_METHODS.map((p) => p.value), ...r.received.methods.map((m: any) => m.label)]
    .filter((v, i, all) => all.indexOf(v) === i)
    .map((v) => ({ v, amount: r.received.methods.find((m: any) => m.label === v)?.amount || 0 }))
    .filter((m) => m.amount !== 0);
  const branchAmount = (name: string) => r.receivedByBranch.find((b: any) => b.label === name)?.amount || 0;
  const registered = r.registered || 0;
  const closed = r.totals?.bookings || 0;
  return [
    formatDate(day),
    money(r.received.total),
    byType.map((m) => `${label(m.v)} ${money(m.amount)}`).join(' · ') || 'Nothing received',
    branches.map((b) => `${b.label} ${money(branchAmount(b.name))}`).join(' · ') || '—',
    registered === 0 ? 'No bookings' : `${plural(registered, 'booking')}: ${closed} closed, ${Math.max(0, registered - closed)} not closed yet`,
    money(r.totals?.revenue || 0),
    money(r.expenses || 0),
    money(r.net || 0),
  ];
}

/** Longest list text (characters) in one message: Meta allows 1024 in all, and the rest of the message takes about 400. */
const LIST_LIMIT = 560;

interface Row { branch: string; theatre: string; slot_label: string; start: string; name: string; phone: string; occasion: string; age: string; total: number; paid: number; verify: boolean }

/** One entry per message to send: a branch's list (split in parts when long) with its totals. */
export async function tomorrowListMessages(day: string): Promise<{ branch: string; vars: string[] }[]> {
  const [branches, found] = await Promise.all([
    q<{ id: number; name: string; label: string }>("SELECT id, name, COALESCE(NULLIF(message_name,''), name) AS label FROM branches WHERE is_active ORDER BY id"),
    q<any>(`SELECT br.name AS branch, t.name AS theatre, bk.slot_label, COALESCE(NULLIF(bk.slot_start,''), s.start_time) AS start,
              bk.customer_name, bk.special_person_name, bk.phone, bk.occasion, bk.age_number, bk.total, bk.amount_paid, bk.status
            FROM bookings bk JOIN theatres t ON t.id = bk.theatre_id JOIN branches br ON br.id = bk.branch_id JOIN slots s ON s.id = bk.slot_id
            WHERE bk.booking_date = $1 AND NOT bk.is_deleted AND bk.status IN ('confirmed','payment_review')`, [day]),
  ]);
  const rows: Row[] = found.map((b: any) => ({
    branch: b.branch, theatre: b.theatre, slot_label: b.slot_label, start: b.start, name: guestNames(b).slice(0, 34),
    phone: String(b.phone || '').trim(), occasion: String(b.occasion || '').trim().slice(0, 30), age: String(b.age_number || '').trim().slice(0, 20),
    total: Number(b.total), paid: Number(b.amount_paid), verify: b.status === 'payment_review',
  }));
  const sum = (list: Row[]) => ({ total: list.reduce((a, b) => a + b.total, 0), paid: list.reduce((a, b) => a + b.paid, 0) });
  const all = sum(rows);
  const allText = `${plural(rows.length, 'booking')} · Total ${inr(all.total)} · Balance ${inr(all.total - all.paid)}`;
  const date = formatDate(day);

  const out: { branch: string; vars: string[] }[] = [];
  for (const b of branches) {
    const mine = rows.filter((r) => r.branch === b.name).sort((x, y) => dayMinutes(x.start) - dayMinutes(y.start) || x.theatre.localeCompare(y.theatre));
    const s = sum(mine);
    const totals = `Total ${inr(s.total)} · Advance received ${inr(s.paid)} · Balance to collect ${inr(s.total - s.paid)}`;
    const lines = mine.map((r, i) => `${i + 1}) ${r.slot_label}, ${r.theatre}, ${r.name}${r.phone ? `, ${r.phone}` : ''}${r.occasion ? `, ${r.occasion}` : ''}${r.age ? `, Age/Anniv ${r.age}` : ''}, total ${inr(r.total)}, balance ${inr(r.total - r.paid)}${r.verify ? ', payment to verify' : ''}`);
    // Parts that fit one message (the lines are joined by " · " once WhatsApp has flattened the line breaks).
    const parts: string[][] = [];
    for (const line of lines) {
      const last = parts[parts.length - 1];
      if (last && last.join(' · ').length + 3 + line.length <= LIST_LIMIT) last.push(line); else parts.push([line]);
    }
    if (!parts.length) parts.push(['No bookings for this branch']);
    parts.forEach((part, i) => out.push({
      branch: b.name,
      vars: [date, parts.length > 1 ? `${b.label} (part ${i + 1} of ${parts.length})` : b.label, String(mine.length), part.join('\n'), totals, allText],
    }));
  }
  return out;
}

/** Sends once: the same message already delivered to this number in the last 20 hours is skipped (a second cron run, a retry). */
async function sendOnce(to: string, kind: 'daily_report' | 'tomorrow_list', vars: string[]) {
  const body = fillMessage(MESSAGE_FORMATS[kind], vars);
  const dup = await q<{ id: number }>(
    `SELECT id FROM whatsapp_messages WHERE kind=$1 AND status='sent' AND body=$2 AND created_at > now() - interval '20 hours' AND right(to_phone, 10) = right($3, 10) LIMIT 1`,
    [kind, body, to.replace(/\D/g, '')]);
  if (dup.length) return { status: 'skipped', error: 'Already sent' };
  return sendWhatsApp({ to, kind, vars });
}

export async function sendDailyReport(day = addDays(todayIST(), -1)) {
  const to = reportNumber();
  const r = await sendOnce(to, 'daily_report', await dailyReportVars(day));
  return { date: day, messages: [r.status] };
}

export async function sendTomorrowList(day = addDays(todayIST(), 1)) {
  const to = reportNumber();
  const messages: string[] = [];
  for (const m of await tomorrowListMessages(day)) messages.push((await sendOnce(to, 'tomorrow_list', m.vars)).status);
  return { date: day, messages };
}
