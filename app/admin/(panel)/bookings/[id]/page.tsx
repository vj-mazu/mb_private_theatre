'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import {
  Pencil, CalendarClock, Lock, XCircle, MessageCircle, Trash2, RotateCcw, ShieldCheck, ExternalLink, Printer,
} from 'lucide-react';
import { StatusBadge } from '@/components/admin/StatusBadge';
import { CloseBookingModal } from '@/components/admin/CloseBookingModal';
import { PaymentModal, PaymentsCard } from '@/components/admin/PaymentsCard';
import { Badge, Button, Field, Input, Modal, Select, Textarea, api, cn, useConfirm, useToast } from '@/components/ui';
import { PAYMENT_METHODS, SOURCES, chargedQty, formatDate, formatStamp, inr, policyRefund } from '@/lib/booking-rules';

export default function BookingDetail({ params }: { params: { id: string } }) {
  const toast = useToast();
  const ask = useConfirm();
  const [d, setD] = useState<any>(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState<'' | 'advance' | 'cancel' | 'close' | 'whatsapp' | 'shot'>('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => api(`/api/admin/bookings/${params.id}`).then(setD).catch((e) => setError(e.message)), [params.id]);
  useEffect(() => { load(); }, [load]);

  async function act(body: Record<string, unknown>, msg: string) {
    setBusy(true);
    try {
      const r = await api(`/api/admin/bookings/${params.id}`, { method: 'POST', json: body });
      toast(r?.whatsapp === 'not_configured' ? `${msg} (WhatsApp API not configured)` : msg);
      setModal('');
      await load();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!d) return <div className="space-y-4"><div className="skeleton h-20" /><div className="skeleton h-80" /></div>;

  const b = d.booking;
  const balance = b.total - b.amount_paid;
  const open = ['awaiting_payment', 'payment_review', 'confirmed'].includes(b.status);

  return (
    <>

      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-mono text-2xl font-bold tracking-tight">{b.ref}</h1>
            <StatusBadge status={b.status} />
            {b.is_deleted && <Badge tone="red">Deleted</Badge>}
          </div>
          <p className="mt-1 text-sm font-semibold text-navy">
            Booked by {b.created_by === 'customer' ? 'the customer on the website' : b.created_by}
            <span className="font-normal text-navy-soft"> · {formatStamp(b.created_at)}</span>
          </p>
          <p className="mt-1 text-sm text-navy-soft">
            {formatDate(b.booking_date, { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' })} · {b.slot_label} · {b.theatre_name}, {b.branch_name}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {b.status === 'payment_review' && <Button onClick={() => setModal('shot')}><ShieldCheck className="h-4 w-4" />Verify payment</Button>}
          {b.status === 'awaiting_payment' && <Button onClick={() => setModal('advance')} loading={busy}><ShieldCheck className="h-4 w-4" />Advance received</Button>}
          {open && <Link href={`/admin/bookings/${b.id}/edit`}><Button variant="secondary"><Pencil className="h-4 w-4" />Edit</Button></Link>}
          {open && <Link href={`/admin/bookings/${b.id}/edit`}><Button variant="secondary"><CalendarClock className="h-4 w-4" />Reschedule</Button></Link>}
          {b.status === 'confirmed' && <Button variant="dark" onClick={() => setModal('close')}><Lock className="h-4 w-4" />Complete booking</Button>}
          {b.status === 'completed' && <Button variant="secondary" onClick={() => act({ action: 'reopen' }, 'Booking reopened')}><RotateCcw className="h-4 w-4" />Reopen</Button>}
          <Button variant="secondary" onClick={() => setModal('whatsapp')}><MessageCircle className="h-4 w-4" />WhatsApp</Button>
          <a href={d.ticketPath || `/ticket/${b.ref}`} target="_blank" rel="noreferrer"><Button variant="secondary"><Printer className="h-4 w-4" />Ticket</Button></a>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <section className="card p-5">
            <h2 className="mb-4 font-sans text-sm font-bold">Guest & celebration</h2>
            <div className="flex flex-col-reverse gap-5 sm:flex-row sm:items-start">
            <dl className="grid min-w-0 flex-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <Item label="Special person" value={b.special_person_name || '—'} />
              <Item label="Occasion" value={b.occasion || '—'} />
              {b.age_number && <Item label="Age / Anniversary number" value={b.age_number} />}
              <Item label="Customer name" value={b.customer_name} />
              <Item label="Phone / WhatsApp" value={`${b.phone}${b.whatsapp && b.whatsapp !== b.phone ? ` · ${b.whatsapp}` : ''}`} />
              <Item label="Package" value={`${b.package_name} · ${b.guests} guests`} />
              {(b.package_includes || []).length > 0 && <Item label={`Included in ${b.package_name}`} value={b.package_includes.join(' · ')} wide />}
              <Item label="Cake" value={b.cake_name || '—'} />
              <Item label="Booking via" value={SOURCES.find((s) => s.value === b.source)?.label || b.source} />
              <Item label="Entered by" value={`${b.created_by === 'customer' ? 'Customer (website)' : b.created_by} · ${formatStamp(b.created_at)}`} />
              {b.notes && <Item label="Notes" value={b.notes} wide />}
              {b.cancel_reason && <Item label="Cancel reason" value={b.cancel_reason} wide />}
              {b.status === 'cancelled' && b.amount_paid > 0 && <Item label="Refund" value={`${inr(b.refund_amount || 0)} of ${inr(b.amount_paid)} paid`} />}
            </dl>
            {b.theatre_image && (
              <figure className="shrink-0 sm:w-56">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={b.theatre_image} alt={`${b.theatre_name} room`} className="aspect-[4/3] w-full rounded-xl border border-line object-cover" />
                <figcaption className="mt-1.5 text-center text-xs font-semibold">{b.theatre_name} · {b.branch_name}</figcaption>
              </figure>
            )}
            </div>
          </section>

          <section className="card overflow-hidden">
            <h2 className="px-5 pt-5 font-sans text-sm font-bold">Bill</h2>
            <table className="mt-3 w-full text-sm">
              <tbody className="divide-y divide-line">
                <BillRow label={`${b.package_name === 'Custom' ? 'Custom (room only)' : `${b.package_name} package`}`} value={b.base_amount} />
                {b.extra_persons > 0 && <BillRow label={`Extra persons × ${b.extra_persons}`} value={b.extra_person_amount} />}
                {b.extra_hours > 0 && <BillRow label={`Extra hours × ${b.extra_hours}`} value={b.extra_hour_amount} />}
                {b.cake_name && <BillRow label={`Cake · ${b.cake_name}`} value={b.cake_amount} zeroLabel="Included" />}
                {(b.items || []).map((it: any, i: number) => <BillRow key={i} label={`${it.name}${it.qty > 1 ? ` × ${it.qty}` : ''}${it.entry ? ' (free entry)' : it.kind === 'custom' ? ' (custom)' : ' (extra)'}`} value={it.price * chargedQty(it)} zeroLabel="Included" />)}
                {b.discount > 0 && <BillRow label={`Discount${b.coupon_code ? ` (${b.coupon_code})` : ''}`} value={-b.discount} />}
              </tbody>
              <tfoot className="bg-cream">
                <BillRow label="Total" value={b.total} strong />
                <BillRow label="Paid" value={b.amount_paid} />
                <BillRow label="Balance" value={balance} strong />
              </tfoot>
            </table>
          </section>
        </div>

        <div className="space-y-6">
          {b.payment_screenshot && (
            <section className="card p-5">
              <h2 className="mb-3 font-sans text-sm font-bold">Payment screenshot</h2>
              <button onClick={() => setModal('shot')} className="block w-full overflow-hidden rounded-xl border border-line">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={b.payment_screenshot} alt="Payment screenshot" className="max-h-72 w-full object-contain transition hover:opacity-90" />
              </button>
            </section>
          )}

          <PaymentsCard bookingId={b.id} payments={d.payments} total={b.total} paid={b.amount_paid} status={b.status} role={d.role} onChange={load} />

          <section className="card p-5">
            <h2 className="mb-3 font-sans text-sm font-bold">History</h2>
            <ol className="space-y-3 border-l border-line pl-4">
              {d.events.map((e: any) => (
                <li key={e.id} className="relative text-sm">
                  <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-brand-400" />
                  <p className="font-medium capitalize">{e.action.replace(/_/g, ' ').replace('status ', '')}</p>
                  <p className="text-xs text-navy-soft">{e.actor} · {formatStamp(e.created_at)}</p>
                  {e.details?.from && <p className="text-xs text-navy-soft">{e.details.from} → {e.details.to}</p>}
                  {e.details?.was != null && <p className="text-xs text-navy-soft">{inr(e.details.was)}{e.details.now != null ? ` → ${inr(e.details.now)}` : ' removed'}</p>}
                </li>
              ))}
            </ol>
          </section>

          <div className="flex flex-wrap gap-2">
            {open && <Button variant="ghost" size="sm" onClick={() => setModal('cancel')}><XCircle className="h-4 w-4" />Cancel booking</Button>}
            {d.role === 'admin' && (!b.is_deleted
              ? <Button variant="ghost" size="sm" className="text-red-600" onClick={async () => (await ask({ title: 'Delete booking?', message: 'The slot is freed. You can restore it later from "Show deleted bookings".', confirmLabel: 'Delete', danger: true })) && act({ action: 'delete' }, 'Booking deleted')}><Trash2 className="h-4 w-4" />Delete</Button>
              : <Button variant="ghost" size="sm" onClick={() => act({ action: 'restore' }, 'Booking restored')}><RotateCcw className="h-4 w-4" />Restore</Button>)}
          </div>
        </div>
      </div>

      <PaymentModal open={modal === 'advance'} onClose={() => setModal('')} busy={busy} title="Advance received" hint="Amount the guest paid to confirm the slot"
        initial={{ amount: Math.min(d.advanceDefault || 500, Math.max(0, b.total - b.amount_paid)), method: 'upi', note: '' }} split limit={Math.max(0, b.total - b.amount_paid)}
        onSubmit={(p) => act({ action: 'confirm', upi: p.upi || 0, cash: p.cash || 0, note: p.note }, 'Booking confirmed')} />
      <CancelModal open={modal === 'cancel'} onClose={() => setModal('')} busy={busy} paid={b.amount_paid}
        suggested={policyRefund(String(b.booking_date).slice(0, 10), b.slot_label, b.amount_paid)}
        onSubmit={(reason, refund, refund_method) => act({ action: 'cancel', reason, refund, refund_method }, 'Booking cancelled')} />
      <CloseBookingModal open={modal === 'close'} onClose={() => setModal('')} booking={b} input={d.input} onDone={() => { setModal(''); toast('Booking completed'); load(); }} />
      <WhatsAppModal open={modal === 'whatsapp'} onClose={() => setModal('')} busy={busy} messages={d.messages} waLink={d.waLink}
        onSend={(kind, text) => act({ action: 'whatsapp', kind, text }, 'WhatsApp message sent')} />

      <Modal open={modal === 'shot'} onClose={() => setModal('')} title="Verify advance payment" size="lg"
        footer={b.status === 'payment_review' ? <>
          <Button variant="secondary" onClick={() => setModal('cancel')}>Reject</Button>
          <Button onClick={() => act({ action: 'confirm' }, 'Payment verified — booking confirmed')} loading={busy}>Payment received · Confirm</Button>
        </> : undefined}>
        {b.payment_screenshot ? (
          <>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={b.payment_screenshot} alt="Payment screenshot" className="mx-auto max-h-[65vh] rounded-xl" />
            <a href={b.payment_screenshot} target="_blank" rel="noreferrer" className="mt-3 inline-flex items-center gap-1 text-xs text-brand-700"><ExternalLink className="h-3 w-3" />Open full size</a>
          </>
        ) : <p className="text-sm text-navy-soft">No screenshot uploaded.</p>}
      </Modal>
    </>
  );
}

function Item({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  return (
    <div className={cn(wide && 'sm:col-span-2')}>
      <dt className="text-xs text-navy-soft">{label}</dt>
      <dd className="mt-0.5 whitespace-pre-line font-medium">{value}</dd>
    </div>
  );
}

function BillRow({ label, value, strong, zeroLabel }: { label: string; value: number; strong?: boolean; zeroLabel?: string }) {
  return (
    <tr className={cn(strong && 'font-bold')}>
      <td className="px-5 py-2.5">{label}</td>
      <td className="px-5 py-2.5 text-right tabular-nums">{value === 0 && zeroLabel ? zeroLabel : value < 0 ? `− ${inr(-value)}` : inr(value)}</td>
    </tr>
  );
}

function CancelModal({ open, onClose, busy, paid, suggested, onSubmit }: {
  open: boolean; onClose: () => void; busy: boolean; paid: number; suggested: number; onSubmit: (reason: string, refund: number, method: string) => void;
}) {
  const [reason, setReason] = useState('');
  const [refund, setRefund] = useState(0);
  const [method, setMethod] = useState('upi');
  useEffect(() => { if (open) { setReason(''); setRefund(suggested); setMethod('upi'); } }, [open, suggested]);
  return (
    <Modal open={open} onClose={onClose} title="Cancel booking" size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Keep booking</Button><Button variant="danger" loading={busy} onClick={() => onSubmit(reason, refund, method)}>Cancel booking</Button></>}>
      <div className="space-y-4">
        <Field label="Reason" hint="The slot becomes free again and the guest is informed on WhatsApp.">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <Field label={`Refund amount (₹) · paid ${inr(paid)}`} hint="Filled by the policy: full refund 72 hours or more before the slot, otherwise nothing. Send the money yourself.">
          <Input inputMode="numeric" value={refund} disabled={paid <= 0} onFocus={(e) => e.target.select()}
            onChange={(e) => setRefund(Math.min(paid, Number(e.target.value.replace(/\D/g, '')) || 0))} />
        </Field>
        {refund > 0 && (
          <Field label="Refund paid by" hint="Used on the Revenue page so the Cash and UPI cards show what you really hold.">
            <Select value={method} onChange={(e) => setMethod(e.target.value)}>
              {PAYMENT_METHODS.map((pm) => <option key={pm.value} value={pm.value}>{pm.label}</option>)}
            </Select>
          </Field>
        )}
      </div>
    </Modal>
  );
}

function WhatsAppModal({ open, onClose, busy, messages, waLink, onSend }: {
  open: boolean; onClose: () => void; busy: boolean; messages: any[]; waLink: string; onSend: (kind: string, text?: string) => void;
}) {
  const [text, setText] = useState('');
  return (
    <Modal open={open} onClose={onClose} title="WhatsApp" size="md">
      <div className="grid gap-2 sm:grid-cols-2">
        <Button variant="secondary" loading={busy} onClick={() => onSend('confirmation')}>Send confirmation</Button>
        <Button variant="secondary" loading={busy} onClick={() => onSend('reminder')}>Send reminder</Button>
        <Button variant="secondary" loading={busy} onClick={() => onSend('completed')}>Send final bill</Button>
        <a href={waLink} target="_blank" rel="noreferrer"><Button variant="secondary" className="w-full"><ExternalLink className="h-4 w-4" />Open chat</Button></a>
      </div>
      <div className="mt-4 space-y-2">
        <Field label="Custom message"><Textarea value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Button disabled={!text.trim()} loading={busy} onClick={() => { onSend('custom', text); setText(''); }}>Send message</Button>
      </div>
      <h3 className="mt-6 text-xs font-semibold text-navy-soft">Sent messages</h3>
      <ul className="mt-2 divide-y divide-line text-sm">
        {messages.length === 0 && <li className="py-2 text-navy-soft">None yet</li>}
        {messages.map((m) => (
          <li key={m.id} className="flex items-center justify-between gap-2 py-2">
            <span className="capitalize">{m.kind.replace('_', ' ')}</span>
            <span className="flex items-center gap-2">
              <Badge tone={m.status === 'sent' ? 'green' : m.status === 'failed' ? 'red' : 'amber'}>{m.status.replace('_', ' ')}</Badge>
              <span className="text-xs text-navy-faint">{formatStamp(m.created_at)}</span>
            </span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
