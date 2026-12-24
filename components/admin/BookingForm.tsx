'use client';

import { useEffect, useMemo, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Minus, Plus, Trash2, Check } from 'lucide-react';
import { Button, Field, Input, Select, Textarea, api, cn, useToast } from '@/components/ui';
import { CakeWeight } from '@/components/booking/CakeWeight';
import { SignInAgain } from '@/components/admin/SignInAgain';
import { TimeField } from '@/components/admin/TimeField';
import { DateInput } from '@/components/DateInput';
import {
  SOURCES, addMonths, customExtraHours, addonForBranch, addonItem, entryChoices, entryItem, forBranch, includedGuests, packageBase, priceTiers, phoneDigits, isValidPhone, cakeCharge, chargedQty, kgLabel, computeQuote, durationLabel, formatDate, inr, isSlotExpired, shortPackagePrice, shortSlotDiscount, slotLabel, todayIST, type BookingItem,
} from '@/lib/booking-rules';

type Catalog = any;
type Custom = { name: string; price: number | ''; qty: number };

interface BookingFormValue {
  branch_id: number; theatre_id: number; slot_id: number; booking_date: string;
  customer_name: string; phone: string; whatsapp: string; email: string; special_person_name: string; occasion: string; age_number?: string;
  package_id: number | null; guests: number; cake_id: number | null; cake_kg: number; extra_hours?: number; addons: { addon_id: number; qty: number }[];
  custom_items: { name: string; price: number; qty: number }[]; coupon_code: string; discount: number; source: string;
  advance: number; payment_method: string; notes: string; entry_addon_id?: number | null;
  /** New bookings: the advance by how it was paid (fill one or both). */
  advance_upi?: number; advance_cash?: number;
  /** A team-chosen start/end ("HH:MM") instead of a usual slot. */
  custom_start?: string; custom_end?: string;
}

/** `booked`: the booking's stored time and short-slot discount when editing (kept while date, room, slot and extra hours stay the same). */
export function BookingForm({ initial, bookingId, amountPaid = 0, booked: bookedTime }: {
  initial?: BookingFormValue; bookingId?: number; amountPaid?: number; booked?: { start: string; end: string; short: boolean; discount?: number | null };
}) {
  const router = useRouter();
  const toast = useToast();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const [cat, setCat] = useState<Catalog | null>(null);
  const [booked, setBooked] = useState<string[]>([]);
  const [blocked, setBlocked] = useState<string[]>([]);
  const [extraMax, setExtraMax] = useState<Record<string, number>>({});
  const [times, setTimes] = useState<Record<string, { start: string; end: string; shifted: boolean; short?: boolean }>>({});
  const liveAt = (tid: number, s: any) => times[`${tid}:${s.id}`] || { start: s.start_time as string, end: s.end_time as string, shifted: false, short: false };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [signIn, setSignIn] = useState(false); // signed out while filling the form: sign in here, the form keeps its details

  const [v, setV] = useState<BookingFormValue>(initial || {
    branch_id: 0, theatre_id: 0, slot_id: 0, booking_date: todayIST(),
    customer_name: '', phone: '', whatsapp: '', email: '', special_person_name: '', occasion: '', age_number: '',
    package_id: null, guests: 0, cake_id: null, cake_kg: 0.5, extra_hours: 0, addons: [], custom_items: [], coupon_code: '', discount: 0,
    source: 'walkin', advance: 0, payment_method: 'upi', advance_upi: 0, advance_cash: 0, notes: '',
  });
  // Custom time: the customer wants a start/end that is not one of the usual slots. The server checks it live and files it under the closest usual slot.
  const [customOn, setCustomOn] = useState(!!initial?.custom_start);
  const [customCheck, setCustomCheck] = useState<{ ok: boolean; error?: string; label?: string; length?: string; short?: boolean; start?: string; end?: string } | null>(null);
  const [customs, setCustoms] = useState<Custom[]>(initial?.custom_items?.length ? initial.custom_items : []);
  const set = <K extends keyof BookingFormValue>(k: K, val: BookingFormValue[K]) => setV((s) => ({ ...s, [k]: val }));
  // "Other" occasion: staff type the occasion themselves (also used when an existing booking has a custom one).
  const [otherOccasion, setOtherOccasion] = useState(false);
  useEffect(() => {
    if (cat && v.occasion && !cat.occasions.some((o: any) => o.name === v.occasion)) setOtherOccasion(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cat]);

  useEffect(() => {
    api(bookingId ? '/api/catalog?all=1' : '/api/catalog').then((c) => {
      setCat(c);
      setV((s) => {
        if (s.branch_id) return s;
        const branch = c.branches[0];
        const theatre = c.theatres.find((t: any) => t.branch_id === branch?.id);
        return { ...s, branch_id: branch?.id || 0, theatre_id: theatre?.id || 0, guests: theatre?.base_capacity || 2, package_id: c.packages[0]?.id ?? null };
      });
    }).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (!v.branch_id || !v.booking_date) return;
    api(`/api/availability?branch=${v.branch_id}&date=${v.booking_date}${bookingId ? `&exclude=${bookingId}` : ''}`)
      .then((d) => {
        const em = d.extraMax || {};
        setBooked(d.booked); setBlocked(d.blocked || []); setExtraMax(em); setTimes(d.times || {});
        setV((s) => {
          if (!s.slot_id || !s.extra_hours) return s;
          const cap = em[`${s.theatre_id}:${s.slot_id}`];
          return typeof cap === 'number' && s.extra_hours > cap ? { ...s, extra_hours: cap } : s;
        });
      }).catch(() => setBooked([]));
  }, [v.branch_id, v.booking_date, bookingId]);

  useEffect(() => {
    setCustomCheck(null);
    if (!customOn || !v.theatre_id || !v.booking_date || !v.custom_start || !v.custom_end) return;
    let live = true;
    const t = setTimeout(() => {
      api(`/api/admin/custom-time?theatre=${v.theatre_id}&date=${v.booking_date}&start=${v.custom_start}&end=${v.custom_end}${bookingId ? `&exclude=${bookingId}` : ''}`)
        .then((r) => { if (live) setCustomCheck(r); }).catch((e) => { if (live) setCustomCheck({ ok: false, error: e.message }); });
    }, 350);
    return () => { live = false; clearTimeout(t); };
  }, [customOn, v.theatre_id, v.booking_date, v.custom_start, v.custom_end, bookingId, booked.length]);

  const theatres = useMemo(() => cat?.theatres.filter((t: any) => t.branch_id === v.branch_id) || [], [cat, v.branch_id]);
  const theatre = theatres.find((t: any) => t.id === v.theatre_id);
  const pkg = cat?.packages.find((p: any) => p.id === v.package_id);
  // Editing without changing date, room, slot or extra hours keeps the booked time and its short-slot price (as the server does).
  const sameTime = !!(bookingId && initial && bookedTime?.start) && !customOn && !initial?.custom_start && v.booking_date === initial!.booking_date && v.theatre_id === initial!.theatre_id
    && v.slot_id === initial!.slot_id && (v.extra_hours || 0) === (initial!.extra_hours || 0);
  const at = (tid: number, s: any) => (sameTime && tid === initial!.theatre_id && s.id === initial!.slot_id
    ? { start: bookedTime!.start, end: bookedTime!.end, shifted: false, short: bookedTime!.short } : liveAt(tid, s));
  const chosen = customOn ? undefined : theatre?.slots.find((x: any) => x.id === v.slot_id);
  const short = theatre && chosen ? !!at(theatre.id, chosen).short : false;
  // ₹ off packages for a short slot (1 h / 1½ h before 9 PM). An unchanged booking keeps the amount it was given.
  const slotDiscount = (t: any, s: any) => {
    if (sameTime && t.id === initial!.theatre_id && s.id === initial!.slot_id && bookedTime?.discount != null) return Number(bookedTime.discount);
    const x = at(t.id, s);
    return shortSlotDiscount(t, x.start, x.end, !!x.short);
  };
  // A custom time is priced like a slot of the same length: up to 1 hour / 1½ hours get that room's short-slot amount (not from 9 PM).
  const sameCustom = !!(bookingId && initial?.custom_start) && customOn && v.custom_start === initial.custom_start && v.custom_end === initial.custom_end
    && v.booking_date === initial.booking_date && v.theatre_id === initial.theatre_id;
  const customDiscount = !theatre || !customOn || !customCheck?.ok ? 0
    : sameCustom && bookedTime?.discount != null ? Number(bookedTime.discount)
    : shortSlotDiscount(theatre, customCheck.start!, customCheck.end!, !!customCheck.short);
  // Hours beyond 2 are billed as extra hours at the room's price (same as the server).
  const customHours = customOn && customCheck?.ok ? customExtraHours(customCheck.start!, customCheck.end!) : 0;
  const discount = customOn ? customDiscount : theatre && chosen ? slotDiscount(theatre, chosen) : 0;
  const pkgPrice = pkg && theatre && theatre.prices[pkg.id] ? packageBase(shortPackagePrice(theatre.prices[pkg.id].price, discount), pkg, v.guests) : undefined;
  const included = theatre ? includedGuests(pkg, theatre) : 0;
  // Packages this room sells; an older booking also keeps its own, even if no longer sold.
  const sold = (p: any) => !!theatre?.prices[p.id] && (!theatre.prices[p.id].hidden || (p.id === initial?.package_id && theatre.id === initial?.theatre_id));
  useEffect(() => {
    if (theatre && pkg && !sold(pkg)) set('package_id', cat.packages.find(sold)?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theatre?.id, pkg?.id]);
  // Guest count follows the room and package, like the website: a new room starts at its included guests; a package
  // change moves the count only if staff had not typed their own. A saved booking opens with what was booked.
  const guestDefault = theatre ? Math.min(theatre.max_capacity, included) : 0;
  const lastDefault = useRef<{ theatre: number; guests: number } | null>(null);
  useEffect(() => {
    if (!theatre) return;
    const prev = lastDefault.current;
    lastDefault.current = { theatre: theatre.id, guests: guestDefault };
    if (!prev && bookingId) return;
    setV((s) => (!prev || prev.theatre !== theatre.id || s.guests === prev.guests ? { ...s, guests: guestDefault } : s));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [theatre?.id, guestDefault]);
  // This branch's add-ons at its own prices; a saved booking also keeps the ones it already has.
  const addons = useMemo(() => {
    const had = initial && v.branch_id === initial.branch_id ? [...initial.addons.map((a) => a.addon_id), initial.entry_addon_id] : [];
    return (cat?.addons || []).filter((a: any) => forBranch(a, v.branch_id) || had.includes(a.id)).map((a: any) => addonForBranch(a, v.branch_id));
  }, [cat, v.branch_id, initial]);
  const cake = cat?.cakes.find((c: any) => c.id === v.cake_id);
  const extraPersons = theatre ? Math.max(0, v.guests - included) : 0;
  // The price covers its own number of people (BTM): staff enter the real guest count, not just the extras.
  const countGuests = !!(pkg ? pkg.included_guests || pkg.couple_discount : theatre?.custom_guests);

  const choices = entryChoices<any>(pkg, addons);
  const entry = choices.find((a) => a.id === v.entry_addon_id);
  const items: BookingItem[] = [
    ...(entry ? [entryItem(entry)] : []),
    ...v.addons.flatMap((a) => {
      const ad = addons.find((x: any) => x.id === a.addon_id);
      const line = ad ? addonItem(ad, a.qty) : null;
      return line ? [line] : [];
    }),
    ...customs.filter((c) => c.name && c.price !== '').map((c) => ({ kind: 'custom' as const, name: c.name, price: Number(c.price), qty: c.qty })),
  ];
  const quote = theatre ? computeQuote({
    basePrice: pkg ? pkgPrice ?? 0 : theatre.base_price, includesCake: false, baseCapacity: included,
    extraPersonPrice: theatre.extra_person_price, guests: v.guests, cakePrice: cakeCharge(cake, v.cake_kg || 0.5, !!pkg?.includes_cake), items, discount: v.discount,
    extraHours: customOn ? customHours : v.extra_hours || 0, extraHourPrice: theatre.extra_hour_price,
  }) : null;
  const advanceTotal = (v.advance_upi || 0) + (v.advance_cash || 0);
  const paid = bookingId ? amountPaid : advanceTotal;

  function pickBranch(id: number) {
    const t = cat.theatres.find((x: any) => x.branch_id === id);
    // Drop a cake or add-on the other branch does not offer, so nothing hidden gets billed.
    const offered = (list: any[], itemId: number) => forBranch(list.find((x: any) => x.id === itemId) || {}, id);
    setV((s) => ({ ...s, branch_id: id, theatre_id: t?.id || 0, slot_id: 0, extra_hours: 0, guests: t?.base_capacity || 2,
      cake_id: s.cake_id && offered(cat.cakes, s.cake_id) ? s.cake_id : null, addons: s.addons.filter((a) => offered(cat.addons, a.addon_id)) }));
  }
  function pickTheatre(id: number) {
    const t = cat.theatres.find((x: any) => x.id === id);
    setV((s) => ({ ...s, theatre_id: id, slot_id: 0, extra_hours: 0, guests: t.base_capacity }));
  }
  function addonQty(id: number, delta: number) {
    setV((s) => {
      const cur = s.addons.find((a) => a.addon_id === id);
      const qty = (cur?.qty || 0) + delta;
      const rest = s.addons.filter((a) => a.addon_id !== id);
      return { ...s, addons: qty > 0 ? [...rest, { addon_id: id, qty }] : rest };
    });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (v.special_person_name.trim().length < 2) return setError("Enter the special person's name (at least 2 characters)");
    if (!isValidPhone(v.whatsapp)) return setError('Enter a valid 10-digit WhatsApp mobile number');
    if (v.phone.trim() && !isValidPhone(v.phone)) return setError('Calling phone must be a valid 10-digit mobile number');
    if (customOn) {
      if (!v.custom_start || !v.custom_end) return setError('Choose the start and end time');
      if (customCheck && !customCheck.ok) return setError(customCheck.error || 'This custom time is not available');
      if (!customCheck) return setError('Checking the custom time, try again in a moment');
    } else if (!v.slot_id) return setError('Choose a time slot');
    if (otherOccasion && v.occasion.trim().length < 2) return setError('Type the occasion');
    if (!bookingId && quote && quote.total >= 1 && advanceTotal < 1) return setError('Enter the advance received in UPI or Cash (at least ₹1)');
    if (!bookingId && quote && advanceTotal > quote.total) return setError(`The advance (${inr(advanceTotal)}) is more than the booking total (${inr(quote.total)})`);
    if (pkg && pkgPrice === undefined) return setError(`${pkg.name} has no price for ${theatre?.name}. Choose Custom or set a price in Packages.`);
    const payload = {
      ...v,
      custom_start: customOn ? v.custom_start : '', custom_end: customOn ? v.custom_end : '', extra_hours: customOn ? 0 : v.extra_hours,
      customer_name: v.customer_name.trim() || v.special_person_name.trim(),
      phone: v.phone.trim() || v.whatsapp.trim(),
      custom_items: customs.filter((c) => c.name.trim() && c.price !== '').map((c) => ({ ...c, price: Number(c.price) })),
      ...(bookingId ? {} : { advance: advanceTotal, advance_upi: v.advance_upi || 0, advance_cash: v.advance_cash || 0 }),
    };
    setBusy(true);
    try {
      if (bookingId) {
        await api(`/api/admin/bookings/${bookingId}`, { method: 'PUT', json: payload });
        toast('Booking updated');
        router.push(`/admin/bookings/${bookingId}`);
      } else {
        const r = await api<{ id: number; ref: string }>('/api/admin/bookings', { method: 'POST', json: payload });
        toast(`Booking ${r.ref} created`);
        router.push(`/admin/bookings/${r.id}`);
      }
      router.refresh();
    } catch (err: any) {
      if (err.status === 401) { setSignIn(true); setError('You were signed out. Sign in again; the booking details are kept.'); }
      else setError(err.message);
      setBusy(false);
    }
  }

  if (!cat) return <div className="grid gap-4 lg:grid-cols-3"><div className="skeleton h-96 lg:col-span-2" /><div className="skeleton h-64" /></div>;

  return (
    <>
    <form onSubmit={submit} className="grid grid-cols-1 items-start gap-6 lg:grid-cols-3">
      <div className="space-y-5 lg:col-span-2">
        <Section n={1} title="Guest">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Special person's name" required><Input minLength={2} value={v.special_person_name} onChange={(e) => set('special_person_name', e.target.value)} required /></Field>
            <Field label="WhatsApp number" required><Input type="tel" inputMode="numeric" value={v.whatsapp} onChange={(e) => set('whatsapp', phoneDigits(e.target.value))} placeholder="10-digit mobile" required /></Field>
            <Field label="Calling phone (if different)"><Input type="tel" inputMode="numeric" value={v.phone} onChange={(e) => set('phone', phoneDigits(e.target.value))} placeholder="Same as WhatsApp if blank" /></Field>
            <Field label="Occasion">
              <Select value={otherOccasion ? 'Other' : v.occasion} onChange={(e) => {
                const other = e.target.value === 'Other';
                setOtherOccasion(other);
                set('occasion', other ? '' : e.target.value);
              }}>
                <option value="">Select occasion</option>
                {cat.occasions.filter((o: any) => o.name !== 'Kids Birthday').map((o: any) => <option key={o.id}>{o.name}</option>)}
                <option>Other</option>
              </Select>
            </Field>
            {otherOccasion && (
              <Field label="Occasion (type it)" required>
                <Input autoFocus maxLength={60} value={v.occasion} onChange={(e) => set('occasion', e.target.value)} placeholder="e.g. Retirement party" />
              </Field>
            )}
            <Field label="Age / Anniversary number (optional)"><Input inputMode="numeric" maxLength={20} value={v.age_number || ''} onChange={(e) => set('age_number', e.target.value)} placeholder="e.g. 25" /></Field>
            <Field label="Booked by (if different)" hint="Leave empty to use special person's name">
              <Input value={v.customer_name} onChange={(e) => set('customer_name', e.target.value)} />
            </Field>
          </div>
        </Section>

        <Section n={2} title="Branch, theatre & timing">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="Branch">
              <Select value={v.branch_id} onChange={(e) => pickBranch(Number(e.target.value))}>
                {cat.branches.map((b: any) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </Select>
            </Field>
            <Field label="Private theatre">
              <Select value={v.theatre_id} onChange={(e) => pickTheatre(Number(e.target.value))}>
                {theatres.map((t: any) => <option key={t.id} value={t.id}>{t.name} ({t.base_capacity}–{t.max_capacity} guests)</option>)}
              </Select>
            </Field>
            <Field label="Date"><DateInput min={bookingId ? undefined : todayIST()} max={addMonths(todayIST(), cat.settings?.booking?.max_months_ahead || 6)} value={v.booking_date} onChange={(e) => setV((x) => ({ ...x, booking_date: e.target.value, slot_id: 0, extra_hours: 0 }))} /></Field>
          </div>
          <p className="mb-2 mt-4 text-xs font-semibold text-navy-soft">Timings</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {theatre?.slots.map((s: any) => {
              const isBlocked = blocked.includes(`${theatre.id}:${s.id}`);
              const taken = booked.includes(`${theatre.id}:${s.id}`) || isBlocked;
              const started = isSlotExpired(v.booking_date, at(theatre.id, s).start, 0, now);
              const active = !customOn && v.slot_id === s.id;
              return (
                <button type="button" key={s.id} disabled={taken} onClick={() => { setCustomOn(false); setV((x) => ({ ...x, slot_id: s.id, extra_hours: 0, custom_start: '', custom_end: '' })); }}
                  className={cn('rounded-xl border px-3 py-2.5 text-left text-sm transition-all duration-200',
                    active ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-200' : 'border-line bg-white hover:border-brand-300',
                    taken && 'cursor-not-allowed bg-cream-deep text-navy-faint line-through hover:border-line')}>
                  <span className="font-semibold">{isBlocked && at(theatre.id, s).shifted ? slotLabel(s.start_time, s.end_time) : slotLabel(at(theatre.id, s).start, at(theatre.id, s).end)}</span>
                  {!taken && slotDiscount(theatre, s) > 0 && <span className="block text-xs font-semibold text-amber-600 no-underline">{durationLabel(at(theatre.id, s).start, at(theatre.id, s).end)} · packages {inr(slotDiscount(theatre, s))} less</span>}
                  <span className="block text-xs text-navy-soft">{isBlocked ? (at(theatre.id, s).shifted ? 'Not available · previous booking extended' : 'Unavailable') : taken ? 'Booked' : started ? 'Expired' : 'Available'}</span>
                </button>
              );
            })}
          </div>
          <div className="mt-3 rounded-xl border border-dashed border-brand-300 bg-brand-50/40 p-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={customOn} className="h-4 w-4"
                onChange={(e) => { setCustomOn(e.target.checked); setV((x) => ({ ...x, slot_id: 0, extra_hours: 0, custom_start: e.target.checked ? x.custom_start : '', custom_end: e.target.checked ? x.custom_end : '' })); }} />
              Custom time <span className="font-normal text-navy-soft">— the guest wants a time that is not in the list. Type it or pick from the list.</span>
            </label>
            {customOn && (
              <div className="mt-3">
                <div className="grid grid-cols-2 gap-3">
                  <Field label="From"><TimeField value={v.custom_start || ''} onChange={(x) => set('custom_start', x)} /></Field>
                  <Field label="To"><TimeField value={v.custom_end || ''} onChange={(x) => set('custom_end', x)} /></Field>
                </div>
                <p className={cn('mt-2 text-sm font-semibold', customCheck?.ok ? 'text-green-700' : customCheck ? 'text-red-600' : 'text-navy-soft')}>
                  {!v.custom_start || !v.custom_end ? 'Choose the start and end time.'
                    : !customCheck ? 'Checking…'
                    : customCheck.ok ? `✓ ${customCheck.label} · ${customCheck.length}${discount > 0 ? ` · packages ${inr(discount)} less` : ''}${customHours > 0 && theatre ? ` · ${customHours} extra hour${customHours > 1 ? 's' : ''} ${inr(customHours * theatre.extra_hour_price)}` : ''}`
                    : customCheck.error}
                </p>
                <p className="mt-1 text-xs text-navy-soft">Keeps 15 minutes before and after the other bookings and ends by closing time. Once saved, the other slots of the day adjust on their own.</p>
              </div>
            )}
          </div>
        </Section>

        <Section n={3} title="Package or custom">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {[...cat.packages.filter(sold), null].map((p: any) => {
              const listed = p ? theatre?.prices[p.id]?.price : theatre?.base_price;
              const price = p && listed !== undefined ? packageBase(shortPackagePrice(listed, discount), p, v.guests) : listed;
              const active = (p?.id ?? null) === v.package_id;
              return (
                <button type="button" key={p?.id ?? 'custom'} onClick={() => set('package_id', p?.id ?? null)} disabled={p && price === undefined}
                  className={cn('rounded-xl border p-3 text-left transition-all duration-200 disabled:opacity-40',
                    active ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-200' : 'border-line bg-white hover:border-brand-300')}>
                  <span className="flex items-center justify-between text-sm font-semibold">{p ? p.name : 'Custom'}{active && <Check className="h-4 w-4 text-brand-600" />}</span>
                  <span className="block text-xs text-navy-soft">{p ? (p.includes_cake ? 'Cake included' : p.tagline) : 'Room only'}</span>
                  <span className="mt-1 block font-bold tabular-nums">{price !== undefined ? inr(price) : 'No price'}{p && discount > 0 && listed !== undefined && <span className="ml-1.5 text-xs font-normal text-navy-faint line-through">{inr(listed)}</span>}</span>
                </button>
              );
            })}
          </div>
          {choices.length > 0 && (
            <div className="mt-4 rounded-xl bg-cream px-4 py-3">
              <p className="text-sm font-semibold">Free entry <span className="text-xs font-normal text-navy-soft">· included in {pkg.name}</span></p>
              <div className="mt-2 flex flex-wrap gap-2">
                {choices.map((a) => (
                  <button type="button" key={a.id} aria-pressed={entry?.id === a.id} onClick={() => set('entry_addon_id', a.id)}
                    className={cn('rounded-xl border px-3 py-2 text-sm font-medium transition', entry?.id === a.id ? 'border-brand-500 bg-brand-50 ring-2 ring-brand-200' : 'border-line bg-white hover:border-brand-300')}>{a.name}</button>
                ))}
              </div>
            </div>
          )}
          {theatre && countGuests && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cream px-4 py-3">
              <div>
                <p className="text-sm font-semibold">Guests</p>
                <p className="text-xs text-navy-soft">{included} included · {inr(theatre.extra_person_price)} per extra{pkg?.couple_discount ? ` · ${inr(pkg.couple_discount)} off for 2 guests` : ''} · website max {theatre.max_capacity}</p>
              </div>
              <Stepper editable min={1} value={v.guests} onChange={(n) => set('guests', Math.max(1, n))} max={STAFF_MAX_GUESTS} />
            </div>
          )}
          {theatre && !countGuests && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cream px-4 py-3">
              <div>
                <p className="text-sm font-semibold">Extra persons</p>
                <p className="text-xs text-navy-soft">{included} included · {inr(theatre.extra_person_price)} per extra · no limit for staff (website max {theatre.max_capacity})</p>
              </div>
              <Stepper editable value={extraPersons} onChange={(n) => set('guests', included + n)} max={STAFF_MAX_GUESTS - included} />
            </div>
          )}
          {theatre && v.slot_id > 0 && !customOn && (() => {
            const max = extraMax[`${theatre.id}:${v.slot_id}`] ?? 0;
            const slot = theatre.slots.find((x: any) => x.id === v.slot_id);
            return (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cream px-4 py-3">
                <div>
                  <p className="text-sm font-semibold">Extra hours</p>
                  <p className="text-xs text-navy-soft">
                    {short && max === 0 && slot && at(theatre.id, slot).shifted ? 'Short slot — no extra time possible' : max > 0 ? `${inr(theatre.extra_hour_price)} per hour · up to ${max} available` : 'Next slot is booked — no extra time possible'}
                    {(v.extra_hours || 0) > 0 && slot && ` · ends ${slotLabel(at(theatre.id, slot).start, at(theatre.id, slot).end, v.extra_hours).split('– ')[1]}`}
                  </p>
                </div>
                <Stepper value={Math.min(v.extra_hours || 0, max)} onChange={(n) => set('extra_hours', n)} max={max} />
              </div>
            );
          })()}
        </Section>

        <Section n={4} title="Cake flavour" note={pkg?.includes_cake ? '500 g included in package' : 'Charged extra with Custom'}>
          {cake && <div className="mb-3"><CakeWeight compact kg={v.cake_kg || 0.5} onChange={(kg) => set('cake_kg', kg)} pricePer500={cake.price} includedInPackage={!!pkg?.includes_cake} /></div>}
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
            <button type="button" onClick={() => set('cake_id', null)}
              className={cn('flex aspect-square items-center justify-center rounded-xl border text-xs font-medium transition', v.cake_id === null ? 'border-brand-500 bg-brand-50' : 'border-line bg-white')}>
              No cake
            </button>
            {cat.cakes.filter((c: any) => forBranch(c, v.branch_id) || c.id === initial?.cake_id).map((c: any) => (
              <button type="button" key={c.id} onClick={() => set('cake_id', c.id)} title={c.name}
                className={cn('overflow-hidden rounded-xl border bg-white text-left transition-all duration-200', v.cake_id === c.id ? 'border-brand-500 ring-2 ring-brand-200' : 'border-line hover:border-brand-300')}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={c.image_url} alt="" className="aspect-square w-full object-cover" loading="lazy" />
                <span className="block truncate px-1.5 py-1 text-[11px] font-medium">{c.name}</span>
              </button>
            ))}
          </div>
        </Section>

        <Section n={5} title="Extra add-ons" note="Charged on top of the package">
          {pkg && (
            <div className="mb-3 rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
              <p className="text-xs font-semibold text-emerald-800">Included in {pkg.name} (no charge)</p>
              <p className="mt-1 text-xs leading-relaxed text-emerald-900">{(pkg.includes as string[]).join(' · ')}</p>
            </div>
          )}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {addons.map((a: any) => {
              const qty = v.addons.find((x) => x.addon_id === a.id)?.qty || 0;
              const tiers = priceTiers(a);
              return (
                <div key={a.id} className={cn('flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition', tiers.length > 0 && 'sm:col-span-2', qty ? 'border-brand-400 bg-brand-50' : 'border-line bg-white')}>
                  <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{a.name}</p><p className="text-xs text-navy-soft">{tiers.length ? `from ${inr(tiers[0].price)}` : inr(a.price)}</p></div>
                  {tiers.length
                    ? <TierSelect tiers={tiers} value={qty} onChange={(n) => addonQty(a.id, n - qty)} />
                    : <Stepper value={qty} onChange={(n) => addonQty(a.id, n - qty)} max={20} />}
                </div>
              );
            })}
          </div>
        </Section>

        <Section n={6} title="Custom extras" note="Any item with your own name and amount">
          <div className="space-y-2">
            {customs.map((c, i) => (
              <div key={i} className="grid grid-cols-[1fr_110px_70px_36px] gap-2">
                <Input placeholder="Item name" value={c.name} onChange={(e) => setCustoms((s) => s.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <Input placeholder="Amount" inputMode="numeric" value={c.price} onChange={(e) => setCustoms((s) => s.map((x, j) => (j === i ? { ...x, price: e.target.value === '' ? '' : Number(e.target.value.replace(/\D/g, '')) } : x)))} />
                <Input aria-label="Quantity" inputMode="numeric" value={c.qty} onChange={(e) => setCustoms((s) => s.map((x, j) => (j === i ? { ...x, qty: Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1) } : x)))} />
                <button type="button" onClick={() => setCustoms((s) => s.filter((_, j) => j !== i))} className="rounded-lg text-navy-soft hover:bg-red-50 hover:text-red-600" aria-label="Remove"><Trash2 className="mx-auto h-4 w-4" /></button>
              </div>
            ))}
            <Button type="button" variant="secondary" size="sm" onClick={() => setCustoms((s) => [...s, { name: '', price: '', qty: 1 }])}><Plus className="h-4 w-4" />Add item</Button>
          </div>
        </Section>

        <Section n={7} title="Payment & source">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Discount (₹)"><Input inputMode="numeric" value={v.discount || ''} onChange={(e) => set('discount', Number(e.target.value.replace(/\D/g, '')) || 0)} /></Field>
            {!bookingId && <span className="hidden sm:block" />}
            {!bookingId && (
              <Field label="Advance received from UPI (₹)" hint="Fill one or both">
                <Input inputMode="numeric" placeholder="0" value={v.advance_upi || ''} onChange={(e) => set('advance_upi', Number(e.target.value.replace(/\D/g, '')) || 0)} />
              </Field>
            )}
            {!bookingId && (
              <Field label="Advance received from Cash (₹)" hint={advanceTotal > 0 ? `Advance total ${inr(advanceTotal)}` : 'At least ₹1 in all'}>
                <Input inputMode="numeric" placeholder="0" value={v.advance_cash || ''} onChange={(e) => set('advance_cash', Number(e.target.value.replace(/\D/g, '')) || 0)} />
              </Field>
            )}
            <Field label="Booking via">
              <Select value={v.source} onChange={(e) => set('source', e.target.value)}>
                {SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </Select>
            </Field>
            <Field label="Notes" className="sm:col-span-2"><Textarea value={v.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Decoration theme, name on cake, special requests…" /></Field>
          </div>
        </Section>
      </div>

      <aside className="card sticky top-20 p-5 lg:top-6">
        <h2 className="font-sans text-sm font-bold">Summary</h2>
        {theatre && (
          <p className="mt-1 text-xs text-navy-soft">
            {formatDate(v.booking_date)} · {customOn ? (customCheck?.ok ? customCheck.label : 'Custom time') : theatre.slots.find((s: any) => s.id === v.slot_id) ? slotLabel(at(theatre.id, theatre.slots.find((s: any) => s.id === v.slot_id)).start, at(theatre.id, theatre.slots.find((s: any) => s.id === v.slot_id)).end, v.extra_hours || 0) : 'No slot yet'}
            <br />{theatre.name}
          </p>
        )}
        {quote && (
          <dl className="mt-4 space-y-2 text-sm">
            <Row label={pkg ? `${pkg.name} package` : 'Custom (room)'} value={inr(quote.base)} />
            {quote.extraPersons > 0 && <Row label={`Extra persons × ${quote.extraPersons}`} value={inr(quote.extraPersonAmount)} />}
            {quote.extraHours > 0 && <Row label={`Extra hours × ${quote.extraHours}`} value={inr(quote.extraHourAmount)} />}
            {cake && <Row label={`Cake · ${cake.name} (${kgLabel(v.cake_kg || 0.5)})`} value={quote.cakeAmount ? inr(quote.cakeAmount) : 'Included'} />}
            {items.map((it, i) => <Row key={i} label={`${it.name}${it.qty > 1 ? ` × ${it.qty}` : ''}`} value={chargedQty(it) ? inr(it.price * chargedQty(it)) : 'Included'} />)}
            {quote.discount > 0 && <Row label="Discount" value={`− ${inr(quote.discount)}`} />}
            <div className="my-3 border-t border-dashed border-line" />
            <Row label="Total amount" value={inr(quote.total)} strong />
            <Row label={bookingId ? 'Paid so far' : 'Advance'} value={inr(paid)} />
            <Row label="Balance" value={inr(Math.max(0, quote.total - paid))} strong />
          </dl>
        )}
        {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <Button type="submit" size="lg" className="mt-5 w-full" loading={busy}>{bookingId ? 'Save changes' : 'Confirm booking'}</Button>
        {!bookingId && <p className="mt-2 text-center text-xs text-navy-faint">Confirmation is sent on WhatsApp automatically</p>}
      </aside>
    </form>
    <SignInAgain open={signIn} onDone={() => { setSignIn(false); setError(''); toast('Signed in. Press the button again to save.'); }} onClose={() => setSignIn(false)} />
    </>
  );
}

function Section({ n, title, note, children }: { n: number; title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="card p-5">
      <div className="mb-4 flex items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-2.5 font-sans text-sm font-bold">
          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-navy text-[11px] text-cream">{n}</span>{title}
        </h2>
        {note && <span className="text-xs text-navy-soft">{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cn('flex justify-between gap-3', strong && 'text-base font-bold')}>
      <dt className={cn('min-w-0 truncate', !strong && 'text-navy-soft')}>{label}</dt>
      <dd className="shrink-0 tabular-nums">{value}</dd>
    </div>
  );
}

/** Pick one pack of a pack-priced add-on (e.g. fog: 1 pot ₹399 … 5 pots ₹1,500), or none. */
export function TierSelect({ tiers, value, onChange }: { tiers: { qty: number; price: number; label: string }[]; value: number; onChange: (qty: number) => void }) {
  return (
    <Select aria-label="Option" value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-48 max-w-[60%] shrink-0">
      <option value={0}>None</option>
      {tiers.map((t) => <option key={t.qty} value={t.qty}>{t.label} · {inr(t.price)}</option>)}
    </Select>
  );
}

/** Staff may book any group size (e.g. 40 guests); this only stops typos. */
export const STAFF_MAX_GUESTS = 500;

/** `editable`: the number can also be typed (for large groups). */
export function Stepper({ value, onChange, max, min = 0, editable = false }: { value: number; onChange: (n: number) => void; max: number; min?: number; editable?: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label="Decrease"
        className="flex h-10 w-10 items-center justify-center rounded-lg border sm:h-8 sm:w-8 border-line bg-white transition hover:border-brand-400 disabled:opacity-40"><Minus className="h-3.5 w-3.5" /></button>
      {editable
        ? <input aria-label="Number" inputMode="numeric" value={value} onFocus={(e) => e.target.select()}
            onChange={(e) => { const n = Number(e.target.value.replace(/\D/g, '')) || 0; onChange(Math.min(max, Math.max(min, n))); }}
            className="h-10 w-12 rounded-lg sm:h-8 border border-line bg-white text-center text-sm font-semibold tabular-nums focus:border-brand-400 focus:outline-none" />
        : <span className="w-7 text-center text-sm font-semibold tabular-nums">{value}</span>}
      <button type="button" onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label="Increase"
        className="flex h-10 w-10 items-center justify-center rounded-lg border sm:h-8 sm:w-8 border-line bg-white transition hover:border-brand-400 disabled:opacity-40"><Plus className="h-3.5 w-3.5" /></button>
    </div>
  );
}
