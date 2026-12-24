'use client';

import { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button, Field, Input, Modal, Select, api, cn, useConfirm, useToast } from '@/components/ui';
import { PAYMENT_METHODS, formatStamp, inr } from '@/lib/booking-rules';

export interface PaymentValue { amount: number; method: string; note: string; upi?: number; cash?: number }

/**
 * "Add payment" and "Advance received" (split): an amount from UPI and an amount from Cash, fill one or both.
 * "Correct payment" (not split): one saved payment, so one amount and its payment type.
 */
export function PaymentModal({ open, onClose, title, hint, initial, busy, onSubmit, split = false, limit }: {
  open: boolean; onClose: () => void; title: string; hint?: string; initial: PaymentValue; busy: boolean; onSubmit: (p: PaymentValue) => void; split?: boolean;
  /** What the guest still owes: saving more than this asks first. */
  limit?: number;
}) {
  const ask = useConfirm();
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [upi, setUpi] = useState('');
  const [cash, setCash] = useState('');
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!open) return;
    setAmount(initial.amount ? String(initial.amount) : ''); setMethod(initial.method); setNote(initial.note);
    // Most guests pay by UPI, so the suggested amount starts there.
    setUpi(initial.amount ? String(initial.amount) : ''); setCash('');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const u = Number(upi) || 0, c = Number(cash) || 0;
  const n = split ? u + c : Number(amount);
  const digits = (e: React.ChangeEvent<HTMLInputElement>) => e.target.value.replace(/\D/g, '');
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!(n > 0)}
        onClick={async () => {
          // More than the balance is usually the same money typed in both boxes: ask before saving it.
          if (limit !== undefined && n > limit && !(await ask({ title: 'More than the balance?', message: `You are recording ${inr(n)} but the balance is ${inr(Math.max(0, limit))}. Save it anyway?`, confirmLabel: 'Save anyway' }))) return;
          onSubmit(split ? { amount: n, method: '', note, upi: u, cash: c } : { amount: n, method, note });
        }}>Save</Button></>}>
      <div className="space-y-4">
        {split ? (
          <>
            <Field label="Amount received from UPI (₹)" hint={hint}><Input autoFocus inputMode="numeric" placeholder="0" value={upi} onChange={(e) => setUpi(digits(e))} /></Field>
            <Field label="Amount received from Cash (₹)" hint="Fill both if the guest paid part UPI, part cash"><Input inputMode="numeric" placeholder="0" value={cash} onChange={(e) => {
              // Typing a cash amount takes it off the suggested UPI amount, so the same money is not counted twice.
              const v = digits(e);
              setCash(v);
              if (initial.amount) setUpi(String(Math.max(0, initial.amount - (Number(v) || 0))));
            }} /></Field>
            <p className={cn('rounded-lg px-3 py-2 text-xs font-medium', limit !== undefined && n > limit ? 'bg-red-50 text-red-700 ring-1 ring-red-200' : 'bg-cream text-navy-soft')}>
              Total {inr(n)}{u > 0 && c > 0 ? ` (UPI ${inr(u)} + Cash ${inr(c)})` : ''}
              {limit !== undefined && n > limit ? ` · ${inr(n - Math.max(0, limit))} more than the balance: check the amounts` : ''}
            </p>
          </>
        ) : (
          <>
            <Field label="Amount (₹)" hint={hint}><Input autoFocus inputMode="numeric" value={amount} onChange={(e) => setAmount(digits(e))} /></Field>
            <Field label="Payment type"><Select value={method} onChange={(e) => setMethod(e.target.value)}>{PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</Select></Field>
          </>
        )}
        <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. 2nd payment, balance on event day" /></Field>
      </div>
    </Modal>
  );
}

/**
 * Every payment on a booking (advance, later payments, final payment) with the running balance.
 * Staff can add a payment, including one that was forgotten; only an admin can correct or delete one.
 */
export function PaymentsCard({ bookingId, payments, total, paid, status, role, onChange }: {
  bookingId: number; payments: any[]; total: number; paid: number; status: string; role: string; onChange: () => void;
}) {
  const toast = useToast();
  const ask = useConfirm();
  const [modal, setModal] = useState<null | { id?: number; value: PaymentValue }>(null);
  const [busy, setBusy] = useState(false);
  const balance = total - paid;
  const canAdd = ['payment_review', 'confirmed', 'completed'].includes(status);

  async function save(p: PaymentValue) {
    setBusy(true);
    try {
      await api(`/api/admin/bookings/${bookingId}`, { method: 'POST', json: modal?.id
        ? { action: 'payment_edit', payment_id: modal.id, amount: p.amount, method: p.method, note: p.note }
        : { action: 'payment', upi: p.upi || 0, cash: p.cash || 0, note: p.note } });
      toast(modal?.id ? 'Payment updated' : 'Payment recorded');
      setModal(null);
      onChange();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(p: any) {
    if (!(await ask({ title: 'Delete this payment?', message: `${inr(p.amount)} will be taken off the amount paid.`, confirmLabel: 'Delete', danger: true }))) return;
    try {
      await api(`/api/admin/bookings/${bookingId}`, { method: 'POST', json: { action: 'payment_delete', payment_id: p.id } });
      toast('Payment deleted');
      onChange();
    } catch (e: any) {
      toast(e.message, 'error');
    }
  }

  return (
    <section className="card p-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-sans text-sm font-bold">Payments</h2>
        {canAdd && <Button size="sm" variant="secondary" onClick={() => setModal({ value: { amount: Math.max(0, balance), method: 'cash', note: '' } })}><Plus className="h-4 w-4" />Add payment</Button>}
      </div>
      {payments.length === 0 && <p className="text-sm text-navy-soft">{status === 'awaiting_payment' ? 'Not paid yet. Press "Advance received" when the money comes.' : 'No payments recorded yet.'}</p>}
      <ul className="divide-y divide-line">
        {payments.map((p: any) => (
          <li key={p.id} className="flex items-start justify-between gap-2 py-2 text-sm">
            <span className="min-w-0">
              <span className="font-medium">{inr(p.amount)}</span>
              <span className="text-navy-soft"> · {PAYMENT_METHODS.find((m) => m.value === p.method)?.label || p.method}{p.note ? ` · ${p.note}` : ''}</span>
              <span className="block text-xs text-navy-faint">{formatStamp(p.created_at)}{p.recorded_by ? ` · ${p.recorded_by}` : ''}</span>
            </span>
            {role === 'admin' && (
              <span className="flex shrink-0 items-center">
                <button type="button" aria-label="Edit payment" onClick={() => setModal({ id: p.id, value: { amount: p.amount, method: p.method, note: p.note || '' } })} className="rounded-lg p-1.5 text-navy-soft hover:bg-cream-deep"><Pencil className="h-3.5 w-3.5" /></button>
                <button type="button" aria-label="Delete payment" onClick={() => remove(p)} className="rounded-lg p-1.5 text-navy-soft hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
              </span>
            )}
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-1 border-t border-dashed border-line pt-3 text-sm">
        <div className="flex justify-between"><dt className="text-navy-soft">Total</dt><dd className="tabular-nums">{inr(total)}</dd></div>
        <div className="flex justify-between"><dt className="text-navy-soft">Paid so far</dt><dd className="tabular-nums">{inr(paid)}</dd></div>
        <div className="flex justify-between font-bold"><dt>Balance</dt><dd className="tabular-nums">{inr(balance)}</dd></div>
      </dl>
      <PaymentModal open={!!modal} onClose={() => setModal(null)} busy={busy} onSubmit={save} title={modal?.id ? 'Correct payment' : 'Add payment'} split={!modal?.id} limit={modal?.id ? undefined : Math.max(0, balance)}
        hint={`Balance ${inr(balance)}`} initial={modal?.value ?? { amount: 0, method: 'cash', note: '' }} />
    </section>
  );
}
