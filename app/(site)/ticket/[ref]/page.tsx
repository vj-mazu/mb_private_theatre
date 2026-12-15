import { visitNotes } from '@/lib/booking-rules';
import { notFound } from 'next/navigation';
import { getTicket } from '@/lib/server/ticket';
import { getSettings } from '@/lib/server/catalog';
import { TicketView } from '@/components/booking/TicketView';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your booking', robots: { index: false } };

export default async function TicketPage({ params, searchParams }: { params: { ref: string }; searchParams: { k?: string } }) {
  const [ticket, settings] = await Promise.all([getTicket(params.ref, searchParams.k), getSettings()]);
  if (!ticket) notFound();
  return <TicketView initial={ticket} payment={settings.payment} whatsapp={settings.business.whatsapp} notes={visitNotes(ticket.branch_notes, settings.visit.notes)} />;
}
