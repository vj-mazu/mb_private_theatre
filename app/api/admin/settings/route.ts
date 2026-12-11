import { q, audit } from '@/lib/server/db';
import { DEFAULT_SETTINGS, loadSettings } from '@/lib/server/catalog';
import { whatsappConfigured } from '@/lib/server/whatsapp';
import { HttpError, ok, route, requireStaff } from '@/lib/server/api';
import { invalidateContent } from '@/lib/server/cache';

export const dynamic = 'force-dynamic';

export const GET = route(async () => {
  await requireStaff('admin');
  return ok({ settings: await loadSettings(), whatsapp: { configured: whatsappConfigured() } });
});

/** Links and photos in settings must be a path on this site or an https:// address (never javascript: etc.). */
const SAFE_URL = /^(\/(?![/\\])\S*|https:\/\/\S+)$/i;
const LINK_FIELDS: [string, string][] = [['business', 'instagram'], ['business', 'facebook'], ['business', 'youtube'], ['story', 'image']];

function checkLinks(body: any) {
  for (const [group, key] of LINK_FIELDS) {
    const v = body?.[group]?.[key];
    if (typeof v === 'string' && v.trim() && !SAFE_URL.test(v.trim())) throw new HttpError(400, `${group} ${key}: links must start with https://`);
  }
  const images = body?.hero?.images;
  if (images !== undefined && (!Array.isArray(images) || images.some((x: unknown) => typeof x !== 'string' || !SAFE_URL.test(x)))) {
    throw new HttpError(400, 'Hero photos must be uploaded images');
  }
  const reels = body?.reels?.urls;
  if (reels !== undefined && (!Array.isArray(reels) || reels.some((x: unknown) => typeof x !== 'string' || (x.trim() && !SAFE_URL.test(x.trim()))))) {
    throw new HttpError(400, 'Reel URLs must start with https://');
  }
  const customImg = body?.custom_package?.image_url;
  if (typeof customImg === 'string' && customImg.trim() && !SAFE_URL.test(customImg.trim())) {
    throw new HttpError(400, 'Custom package image must be a valid URL');
  }
  if (body?.booking?.hold_minutes !== undefined) {
    const m = Number(body.booking.hold_minutes);
    if (!Number.isFinite(m) || m < 5 || m > 120) throw new HttpError(400, 'Hold minutes must be between 5 and 120');
  }
  if (body?.booking?.slot_cutoff_minutes !== undefined) {
    const c = Number(body.booking.slot_cutoff_minutes);
    if (!Number.isFinite(c) || c < 0 || c > 180) throw new HttpError(400, 'Slot cutoff minutes must be between 0 and 180');
  }
  if (body?.booking?.max_months_ahead !== undefined) {
    const n = Number(body.booking.max_months_ahead);
    if (!Number.isInteger(n) || n < 1 || n > 24) throw new HttpError(400, 'Booking months ahead must be between 1 and 24');
  }
  if (body?.payment?.advance_amount !== undefined) {
    const a = Number(body.payment.advance_amount);
    if (!Number.isFinite(a) || a < 0 || a > 50000) throw new HttpError(400, 'Advance amount must be between ₹0 and ₹50,000');
  }
}

export const PUT = route(async (req: Request) => {
  const s = await requireStaff('admin');
  const body = await req.json();
  checkLinks(body);
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (!body[key] || typeof body[key] !== 'object') continue;
    await q(`INSERT INTO settings (key, value, updated_at) VALUES ($1,$2,now())
             ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_at=now()`, [key, JSON.stringify(body[key])]);
  }
  invalidateContent();
  await audit(s.name, 'update', 'settings', '', Object.keys(body));
  return ok(await loadSettings());
});
