import { getCatalog } from '@/lib/server/catalog';
import { q } from '@/lib/server/db';
import { ok, route, requireStaff } from '@/lib/server/api';

export const dynamic = 'force-dynamic';

export const GET = route(async (req: Request) => {
  const { settings, ...catalog } = await getCatalog();
  let { cakes, addons, theatres } = catalog as { cakes: any[]; addons: any[]; theatres: any[] };
  // Staff editing or closing an older booking also need cakes/add-ons that were switched off since (shown as "hidden").
  if (new URL(req.url).searchParams.get('all') === '1') {
    await requireStaff();
    const [oldCakes, oldAddons, oldPrices] = await Promise.all([
      q('SELECT id, name, image_url, price, branch_id FROM cakes WHERE NOT is_active ORDER BY sort_order, id'),
      q('SELECT id, category, name, description, price, price_tiers, branch_prices, branch_id, image_url FROM addons WHERE NOT is_active ORDER BY sort_order, id'),
      q('SELECT package_id, theatre_id, price, original_price FROM package_prices WHERE hidden'),
    ]);
    // Prices no longer sold (marked `hidden`), so bookings made on them can still be edited and completed.
    theatres = theatres.map((t: any) => ({ ...t, prices: { ...t.prices, ...Object.fromEntries(oldPrices.filter((p: any) => p.theatre_id === t.id)
      .map((p: any) => [p.package_id, { price: p.price, original_price: p.original_price, hidden: true }])) } }));
    cakes = [...cakes, ...oldCakes.map((c: any) => ({ ...c, name: `${c.name} (hidden)` }))];
    addons = [...addons, ...oldAddons.map((a: any) => ({ ...a, name: `${a.name} (hidden)` }))];
  }
  // Only public settings leave the server.
  return ok({ ...catalog, theatres, cakes, addons, settings: { business: settings.business, payment: settings.payment, booking: settings.booking } });
});
