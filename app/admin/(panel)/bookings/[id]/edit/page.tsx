'use client';

import { useCallback, useEffect, useState } from 'react';
import { PageHeader } from '@/components/admin/AdminShell';
import { BookingForm } from '@/components/admin/BookingForm';
import { PaymentsCard } from '@/components/admin/PaymentsCard';
import { api } from '@/components/ui';

export default function EditBookingPage({ params }: { params: { id: string } }) {
  const [data, setData] = useState<any>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => api(`/api/admin/bookings/${params.id}`).then(setData).catch((e) => setError(e.message)), [params.id]);
  useEffect(() => { load(); }, [load]);

  return (
    <>
      <PageHeader title={data ? `Edit ${data.booking.ref}` : 'Edit booking'} subtitle="Change date or slot here to reschedule — the guest is notified on WhatsApp" />
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data && <div className="mb-5 max-w-xl"><PaymentsCard bookingId={data.booking.id} payments={data.payments} total={data.booking.total} paid={data.booking.amount_paid} status={data.booking.status} role={data.role} onChange={load} /></div>}
      {data ? <BookingForm bookingId={data.booking.id} initial={data.input} amountPaid={data.booking.amount_paid}
        booked={{ start: data.booking.slot_start, end: data.booking.slot_end, short: !!data.booking.short_slot, discount: data.booking.short_discount }} /> : !error && <div className="skeleton h-96" />}
    </>
  );
}
