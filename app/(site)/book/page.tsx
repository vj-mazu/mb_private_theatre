import { pageMeta } from '@/lib/seo';
import { getCatalog } from '@/lib/server/catalog';
import { BookingFlow } from '@/components/booking/BookingFlow';

export const dynamic = 'force-dynamic';
export const metadata = pageMeta('Book a private theatre', 'Choose your slot, package and cake, and book a Movie Bash private theatre in minutes.', '/book');

export default async function BookPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const { settings, coupons, ...catalog } = await getCatalog();
  return (
    <BookingFlow
      catalog={catalog}
      coupons={coupons}
      cutoffMinutes={settings.booking.slot_cutoff_minutes}
      advance={settings.payment.advance_amount}
      maxMonths={settings.booking.max_months_ahead}
      initial={{ branch: searchParams.branch, theatre: Number(searchParams.theatre) || undefined, occasion: searchParams.occasion }}
    />
  );
}
