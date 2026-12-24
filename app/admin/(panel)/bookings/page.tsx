'use client';

import { DateInput } from '@/components/DateInput';
import Link from 'next/link';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Download, PlusCircle, Search, ChevronLeft, ChevronRight, ChevronUp, ChevronDown, ImageIcon, Phone, MessageCircle } from 'lucide-react';
import { PageHeader } from '@/components/admin/AdminShell';
import { StatusBadge } from '@/components/admin/StatusBadge';
import { Button, Input, Select, Empty, api, cn } from '@/components/ui';
import { SOURCES, STATUS_META, addDays, formatDate, inr, todayIST } from '@/lib/booking-rules';

/** Table columns: label and the sort key the server understands. */
const COLUMNS: [string, string][] = [
  ['Date & time', 'date'], ['Booking ID', 'ref'], ['Customer', 'customer'], ['Booked by', 'booked_by'], ['Special person', 'special'],
  ['Theatre', 'theatre'], ['Package', 'package'], ['Total', 'total'], ['Paid', 'paid'], ['Balance', 'balance'], ['Status', 'status'], ['Source', 'source'],
];

const defaultDirFor = (when: string) => (['today', 'tomorrow', 'upcoming'].includes(when) ? 'asc' : 'desc');

const digits = (p: string) => String(p || '').replace(/\D/g, '').slice(-10);
const followUp = (b: any) => `https://wa.me/91${digits(b.whatsapp || b.phone)}?text=${encodeURIComponent(`Hi ${b.customer_name}, this is Movie Bash. You were booking ${b.theatre_name} (${b.branch_name}) on ${formatDate(b.booking_date)}. Can we help you complete the booking?`)}`;

export default function BookingsPage() {
  return <Suspense><Bookings /></Suspense>;
}

function Bookings() {
  const router = useRouter();
  const sp = useSearchParams();
  const [data, setData] = useState<any>(null);
  const [branches, setBranches] = useState<any[]>([]);
  const [search, setSearch] = useState(sp.get('q') || '');
  const [staff, setStaff] = useState<any[]>([]);

  const when = sp.get('when') || 'upcoming';
  // Today, Tomorrow and Upcoming read from today towards the future; Past, All and Dates show the newest date first.
  // Clicking a column name sorts by it; clicking it again reverses the order.
  const sort = sp.get('sort') || 'date';
  const defaultDir = sort === 'date' ? defaultDirFor(when) : 'asc';
  const dir = sp.get('dir') === 'asc' || sp.get('dir') === 'desc' ? sp.get('dir')! : defaultDir;
  const params = useMemo(() => {
    const p = new URLSearchParams();
    const today = todayIST();
    if (when === 'today') { p.set('from', today); p.set('to', today); }
    if (when === 'tomorrow') { p.set('from', addDays(today, 1)); p.set('to', addDays(today, 1)); }
    if (when === 'upcoming') p.set('from', today);
    if (when === 'past') p.set('to', addDays(today, -1));
    if (when === 'range') { if (sp.get('from')) p.set('from', sp.get('from')!); if (sp.get('to')) p.set('to', sp.get('to')!); }
    for (const k of ['q', 'status', 'branch', 'source', 'staff', 'page', 'deleted']) if (sp.get(k)) p.set(k, sp.get(k)!);
    p.set('sort', sort);
    p.set('dir', dir);
    return p;
  }, [sp, when, sort, dir]);

  useEffect(() => {
    setData(null);
    api(`/api/admin/bookings?${params}`).then(setData).catch((e) => setData({ error: e.message }));
  }, [params]);
  useEffect(() => { api('/api/admin/crud/branches').then(setBranches).catch(() => {}); api('/api/admin/users').then(setStaff).catch(() => {}); }, []);

  function sortBy(key: string) {
    const next = new URLSearchParams(sp);
    next.set('sort', key);
    next.set('dir', key === sort ? (dir === 'asc' ? 'desc' : 'asc') : key === 'date' ? defaultDirFor(when) : 'asc');
    next.delete('page');
    router.replace(`/admin/bookings?${next}`, { scroll: false });
  }

  function setParam(k: string, v: string) {
    const next = new URLSearchParams(sp);
    if (v) next.set(k, v); else next.delete(k);
    if (k !== 'page') next.delete('page');
    // A new tab starts with its own date order (today first for Today / Tomorrow / Upcoming).
    if (k === 'when') { next.delete('sort'); next.delete('dir'); }
    router.replace(`/admin/bookings?${next}`, { scroll: false });
  }

  useEffect(() => {
    const q = sp.get('q') || '';
    setSearch((cur) => (cur === q ? cur : q));
  }, [sp]);

  useEffect(() => {
    const t = setTimeout(() => { if (search !== (sp.get('q') || '')) setParam('q', search); }, 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const unpaidTab = sp.get('status') === 'unpaid';
  function showUnpaid(on: boolean) {
    const next = new URLSearchParams(sp);
    if (on) { next.set('status', 'unpaid'); next.set('when', 'all'); } else { next.delete('status'); next.delete('when'); }
    next.delete('page');
    router.replace(`/admin/bookings?${next}`, { scroll: false });
  }
  const pages = data?.total ? Math.ceil(data.total / data.per) : 1;
  const page = Number(sp.get('page') || 1);
  const whenTabs = [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['upcoming', 'Upcoming'], ['past', 'Past'], ['all', 'All'], ['range', 'Dates']];

  return (
    <>
      <PageHeader title="Bookings" subtitle={data?.total != null ? `${data.total} booking${data.total === 1 ? '' : 's'}${data.sums ? ` · ${inr(data.sums.total)} booked · ${inr(data.sums.paid)} collected` : ''}` : ' '}
        actions={<>
          <a href={`/api/admin/bookings/export?${params}`}><Button variant="secondary"><Download className="h-4 w-4" />Export Excel</Button></a>
          <Link href="/admin/bookings/new"><Button><PlusCircle className="h-4 w-4" />New booking</Button></Link>
        </>} />

      <div className="card mb-4 space-y-3 p-3">
        <div className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1">
          {whenTabs.map(([k, label]) => (
            <button key={k} onClick={() => setParam('when', k)}
              className={cn('whitespace-nowrap rounded-lg px-3 py-2.5 text-sm font-medium sm:py-1.5 transition-colors duration-200',
                when === k ? 'bg-navy text-cream' : 'text-navy-soft hover:bg-cream-deep')}>{label}</button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => showUnpaid(!unpaidTab)}
            className={cn('inline-flex items-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold transition-colors sm:py-1.5', unpaidTab ? 'border-amber-500 bg-amber-50 text-amber-800' : 'border-line text-navy hover:bg-cream-deep')}>
            Left without paying{data?.unpaid > 0 && <span className="rounded-full bg-amber-500 px-2 py-0.5 text-xs text-white">{data.unpaid}</span>}
          </button>
          <span className="text-xs text-navy-soft">{unpaidTab ? 'Guests who reached the payment page and did not pay (last 30 days). Call or message them.' : 'Guests who started a booking but did not pay'}</span>
        </div>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-navy-faint" />
            <Input className="pl-9" placeholder="Search name, phone or booking ID" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Select value={sp.get('status') || ''} onChange={(e) => setParam('status', e.target.value)}>
            <option value="">All statuses</option>
            {Object.entries(STATUS_META).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            <option value="unpaid">Left without paying</option>
          </Select>
          {!data?.branchScoped && (
            <Select value={sp.get('branch') || ''} onChange={(e) => setParam('branch', e.target.value)}>
              <option value="">All branches</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>
          )}
          {data?.role === 'admin' && (
            <Select value={sp.get('staff') || ''} onChange={(e) => setParam('staff', e.target.value)}>
              <option value="">Booked by: everyone</option>
              <option value="customer">Website (customer)</option>
              {staff.map((u) => <option key={u.id} value={u.name}>{u.name}</option>)}
            </Select>
          )}
          <Select value={sp.get('source') || ''} onChange={(e) => setParam('source', e.target.value)}>
            <option value="">All sources</option>
            {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
        </div>
        {/* Phones have no table header: the same sorting from a list. */}
        <div className="flex gap-2 sm:hidden">
          <Select aria-label="Sort by" className="min-w-0 flex-1" value={sort} onChange={(e) => sortBy(e.target.value)}>
            {COLUMNS.map(([h, key]) => <option key={key} value={key}>Sort: {h}</option>)}
          </Select>
          <Button type="button" variant="secondary" className="shrink-0" onClick={() => sortBy(sort)} aria-label="Reverse order">
            {dir === 'asc' ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}{sort === 'date' ? (dir === 'asc' ? 'Earliest first' : 'Latest first') : (dir === 'asc' ? 'Low → high' : 'High → low')}
          </Button>
        </div>
        {when === 'range' && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <DateInput className="w-auto" value={sp.get('from') || ''} onChange={(e) => setParam('from', e.target.value)} />
            <span className="text-navy-soft">to</span>
            <DateInput className="w-auto" value={sp.get('to') || ''} onChange={(e) => setParam('to', e.target.value)} />
          </div>
        )}
      </div>

      <div className="card overflow-hidden">
        {/* Phones: one card per booking. */}
        <ul className="divide-y divide-line sm:hidden">
          {!data && Array.from({ length: 4 }).map((_, i) => <li key={i} className="p-4"><div className="skeleton h-16" /></li>)}
          {data?.rows?.map((b: any) => {
            const due = b.total - b.amount_paid;
            return (
              <li key={b.id} className="bg-white">
                <Link href={`/admin/bookings/${b.id}`} className="block px-4 py-3 active:bg-brand-50">
                  <span className="flex items-start justify-between gap-3">
                    <span className="min-w-0 truncate font-semibold">{b.customer_name}</span>
                    <StatusBadge status={b.status} />
                  </span>
                  <span className="mt-1 block text-sm text-navy">{formatDate(b.booking_date, { day: 'numeric', month: 'short', weekday: 'short' })} · {b.slot_label}</span>
                  <span className="block text-xs text-navy-soft">{b.theatre_name}, {b.branch_name} · {b.package_name} · {b.guests}p</span>
                  <span className="mt-1 flex items-center justify-between gap-3 text-xs text-navy-soft">
                    <span className="font-mono">{b.ref}</span>
                    <span className="tabular-nums">{inr(b.total)}{due > 0 && b.status !== 'cancelled' && <b className="ml-2 text-amber-700">Due {inr(due)}</b>}</span>
                  </span>
                </Link>
                {unpaidTab && (
                  <p className="flex gap-2 px-4 pb-3">
                    <a href={`tel:+91${digits(b.whatsapp || b.phone)}`} className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line text-sm font-semibold"><Phone className="h-4 w-4" />Call</a>
                    <a href={followUp(b)} target="_blank" rel="noreferrer" className="inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-xl border border-line text-sm font-semibold"><MessageCircle className="h-4 w-4" />WhatsApp</a>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
        <div className="hidden overflow-x-auto sm:block">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="sticky top-0 bg-cream-deep/70 text-xs font-semibold text-navy-soft">
              <tr>
                {COLUMNS.map(([h, key], i) => {
                  const on = sort === key;
                  return (
                    <th key={h} className={cn('whitespace-nowrap px-3 py-2.5', i >= 7 && i <= 9 && 'text-right')} aria-sort={on ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                      <button type="button" onClick={() => sortBy(key)} title={`Sort by ${h.toLowerCase()}`}
                        className={cn('inline-flex items-center gap-1 rounded transition-colors hover:text-navy', on && 'text-navy')}>
                        {h}
                        {on ? (dir === 'asc' ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />)
                          : <ChevronDown className="h-3.5 w-3.5 opacity-25" />}
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {!data && Array.from({ length: 6 }).map((_, i) => (
                <tr key={i}><td colSpan={12} className="px-3 py-3"><div className="skeleton h-5" /></td></tr>
              ))}
              {data?.rows?.map((b: any) => (
                <tr key={b.id} onClick={() => router.push(`/admin/bookings/${b.id}`)} className="cursor-pointer bg-white transition-colors hover:bg-brand-50/60">
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <p className="font-medium">{formatDate(b.booking_date, { day: 'numeric', month: 'short', weekday: 'short' })}</p>
                    <p className="text-xs text-navy-soft">{b.slot_label}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-mono text-xs">{b.ref}</td>
                  <td className="px-3 py-2.5">
                    <p className="max-w-[160px] truncate font-medium">{b.customer_name}</p>
                    <p className="text-xs text-navy-soft">{b.phone}</p>
                    {(b.status === 'awaiting_payment' || b.status === 'cancelled') && b.status !== 'confirmed' && unpaidTab && (
                      <p className="mt-1 flex gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <a href={`tel:+91${digits(b.whatsapp || b.phone)}`} className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-xs font-semibold hover:bg-cream-deep"><Phone className="h-3 w-3" />Call</a>
                        <a href={followUp(b)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-xs font-semibold hover:bg-cream-deep"><MessageCircle className="h-3 w-3" />WhatsApp</a>
                      </p>
                    )}
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="max-w-[150px] truncate text-sm font-medium">{b.created_by === 'customer' ? 'Website' : b.created_by}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="max-w-[140px] truncate">{b.special_person_name || '—'}</p>
                    <p className="text-xs text-navy-soft">{b.occasion}</p>
                  </td>
                  <td className="px-3 py-2.5">
                    <p className="whitespace-nowrap">{b.theatre_name}</p>
                    <p className="whitespace-nowrap text-xs text-navy-soft">{b.branch_name}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">{b.package_name}<span className="text-xs text-navy-soft"> · {b.guests}p</span></td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(b.total)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">{inr(b.amount_paid)}</td>
                  <td className={cn('whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums', b.total - b.amount_paid > 0 && b.status !== 'cancelled' ? 'text-amber-700' : 'text-navy-soft')}>
                    {inr(b.total - b.amount_paid)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <span className="inline-flex items-center gap-1.5"><StatusBadge status={b.status} />{b.payment_screenshot && b.status === 'payment_review' && <ImageIcon className="h-3.5 w-3.5 text-brand-600" />}</span>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 capitalize text-navy-soft">{SOURCES.find((s) => s.value === b.source)?.label || b.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data?.rows?.length === 0 && <div className="p-6"><Empty title="No bookings found">Try a different date range or filter.</Empty></div>}
        {data?.error && <p className="p-6 text-sm text-red-600">{data.error}</p>}
        {data?.total > 0 && (
          <div className="flex items-center justify-between border-t border-line px-4 py-3 text-sm">
            <span className="text-navy-soft">Page {page} of {pages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setParam('page', String(page - 1))}><ChevronLeft className="h-4 w-4" />Prev</Button>
              <Button size="sm" variant="secondary" disabled={page >= pages} onClick={() => setParam('page', String(page + 1))}>Next<ChevronRight className="h-4 w-4" /></Button>
            </div>
          </div>
        )}
      </div>
      {data?.role === 'admin' && (
        <div className="mt-3 text-right">
          <button onClick={() => setParam('deleted', sp.get('deleted') ? '' : '1')} className="text-xs text-navy-faint hover:text-navy">
            {sp.get('deleted') ? '← Back to active bookings' : 'Show deleted bookings'}
          </button>
        </div>
      )}
    </>
  );
}
