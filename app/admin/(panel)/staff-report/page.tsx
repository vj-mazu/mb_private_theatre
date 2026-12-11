'use client';

import { useEffect, useMemo, useState } from 'react';
import { DateInput } from '@/components/DateInput';
import { PageHeader } from '@/components/admin/AdminShell';
import { Empty, api, cn } from '@/components/ui';
import { addDays, formatDate, inr, todayIST } from '@/lib/booking-rules';

const label = (s: string) => (s === 'customer' ? 'Website (customer)' : s);

/** How many bookings each person made, per day or per month, with their full names. */
export default function StaffReportPage() {
  const today = todayIST();
  const [by, setBy] = useState<'day' | 'month'>('day');
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [d, setD] = useState<any>(null);

  function pick(next: 'day' | 'month') {
    setBy(next);
    setFrom(next === 'month' ? `${addDays(`${today.slice(0, 7)}-01`, -335).slice(0, 7)}-01` : `${today.slice(0, 7)}-01`);
    setTo(today);
  }

  useEffect(() => {
    setD(null);
    api(`/api/admin/staff-report?from=${from}&to=${to}&by=${by}`).then(setD).catch((e) => setD({ error: e.message }));
  }, [from, to, by]);

  const { people, periods, cell, totals } = useMemo(() => {
    const rows: any[] = d?.rows || [];
    const people = Array.from(new Set(rows.map((r) => r.staff))).sort((a, b) => (a === 'customer' ? 1 : b === 'customer' ? -1 : a.localeCompare(b)));
    const periods = Array.from(new Set(rows.map((r) => r.period))).sort().reverse();
    const cell = (p: string, s: string) => rows.find((r) => r.period === p && r.staff === s);
    const totals = Object.fromEntries(people.map((s) => [s, rows.filter((r) => r.staff === s).reduce((a, r) => ({ bookings: a.bookings + r.bookings, amount: a.amount + r.amount }), { bookings: 0, amount: 0 })]));
    return { people, periods, cell, totals };
  }, [d]);

  const show = (p: string) => (by === 'month'
    ? new Date(`${p}-01T12:00:00+05:30`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
    : formatDate(p));

  return (
    <>
      <PageHeader title="Staff report" subtitle="Bookings made by each person (cancelled and unpaid ones are not counted)" />
      <div className="card mb-5 flex flex-wrap items-center gap-3 p-3">
        <div className="inline-flex rounded-lg bg-cream-deep p-1">
          {(['day', 'month'] as const).map((k) => (
            <button key={k} onClick={() => pick(k)} className={cn('rounded-md px-4 py-2.5 text-sm font-semibold sm:py-1.5 transition-colors', by === k ? 'bg-navy text-cream' : 'text-navy-soft')}>{k === 'day' ? 'Daily' : 'Monthly'}</button>
          ))}
        </div>
        <DateInput className="w-auto" value={from} max={to} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <span className="text-sm text-navy-soft">to</span>
        <DateInput className="w-auto" value={to} min={from} onChange={(e) => e.target.value && setTo(e.target.value)} />
      </div>

      {!d && <div className="skeleton h-48" />}
      {d?.error && <p className="text-sm text-red-600">{d.error}</p>}
      {d && !d.error && people.length === 0 && <Empty title="No bookings in these dates">Change the dates above.</Empty>}
      {people.length > 0 && (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-cream-deep/70 text-xs font-semibold text-navy-soft">
              <tr>
                <th className="px-4 py-2.5">{by === 'day' ? 'Date' : 'Month'}</th>
                {people.map((s) => <th key={s} className="px-4 py-2.5 text-right">{label(s)}</th>)}
                <th className="px-4 py-2.5 text-right">All</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {periods.map((p) => {
                const all = people.reduce((a, s) => a + (cell(p, s)?.bookings || 0), 0);
                return (
                  <tr key={p} className="bg-white">
                    <td className="whitespace-nowrap px-4 py-2.5 font-medium">{show(p)}</td>
                    {people.map((s) => {
                      const c = cell(p, s);
                      return <td key={s} className="px-4 py-2.5 text-right tabular-nums">{c ? <>{c.bookings}<span className="block text-xs text-navy-faint">{inr(c.amount)}</span></> : <span className="text-navy-faint">–</span>}</td>;
                    })}
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums">{all}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot className="bg-cream font-bold">
              <tr>
                <td className="px-4 py-3">Total</td>
                {people.map((s) => <td key={s} className="px-4 py-3 text-right tabular-nums">{totals[s].bookings}<span className="block text-xs font-normal text-navy-soft">{inr(totals[s].amount)}</span></td>)}
                <td className="px-4 py-3 text-right tabular-nums">{people.reduce((a, s) => a + totals[s].bookings, 0)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </>
  );
}
