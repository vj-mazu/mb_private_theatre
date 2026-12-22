'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { PageHeader } from '@/components/admin/AdminShell';
import { CrudManager, type CrudConfig } from '@/components/admin/CrudManager';
import { CustomPackageCard } from '@/components/admin/CustomPackageCard';
import { Plus, Trash2 } from 'lucide-react';
import { Button, Input, Select, api, cn } from '@/components/ui';
import { inr, priceTiers, slotLabel } from '@/lib/booking-rules';

const TABS = ['Branches', 'Theatres', 'Time slots', 'Packages', 'Cakes', 'Add-ons', 'Occasions'] as const;

export default function CatalogPage() {
  const [tab, setTab] = useState<(typeof TABS)[number]>('Branches');
  const [branches, setBranches] = useState<any[]>([]);
  const [theatres, setTheatres] = useState<any[]>([]);
  const [slotTheatre, setSlotTheatre] = useState<number>(0);

  const refresh = useCallback(() => {
    api('/api/admin/crud/branches').then(setBranches).catch(() => {});
    api('/api/admin/crud/theatres').then((t) => { setTheatres(t); setSlotTheatre((s) => s || t[0]?.id || 0); }).catch(() => {});
  }, []);
  useEffect(refresh, [refresh]);

  const branchName = (id: number) => branches.find((b) => b.id === id)?.name || '';
  const branchOptions = branches.map((b) => ({ value: b.id, label: b.name }));

  const configs: Record<string, CrudConfig> = {
    Branches: {
      entity: 'branches', noun: 'Branch', layout: 'grid',
      defaults: { name: '', slug: '', message_name: '', address: '', phone: '', map_url: '', image_url: '', visit_notes: [], sort_order: 0, is_active: true },
      title: (r) => r.name, subtitle: (r) => r.address, image: (r) => r.image_url,
      fields: [
        { key: 'name', label: 'Branch name', type: 'text', required: true, half: true },
        { key: 'slug', label: 'URL name', type: 'text', hint: 'e.g. electronic-city', required: true, half: true },
        { key: 'message_name', label: 'Name in WhatsApp messages', type: 'text', hint: 'e.g. Hosa Road, Electronic City. Shown on the Branch line of every message. Leave empty to use the branch name.' },
        { key: 'address', label: 'Full address', type: 'textarea' },
        { key: 'phone', label: 'Phone', type: 'text', half: true },
        { key: 'map_url', label: 'Google Maps link', type: 'text', half: true },
        { key: 'sort_order', label: 'Display order', type: 'number', half: true },
        { key: 'image_url', label: 'Photo', type: 'image' },
        { key: 'visit_notes', label: '"Good to know" lines for this branch', type: 'list', hint: 'Shown on the ticket. Leave empty to use the website-wide list (Settings).' },
      ],
    },
    Theatres: {
      entity: 'theatres', noun: 'Theatre', layout: 'grid',
      defaults: { branch_id: branches[0]?.id, name: '', description: '', base_capacity: 2, max_capacity: 6, custom_guests: '', base_price: 1499, extra_person_price: 149, extra_hour_price: 400, short_slot_discount: 400, short_slot_discount_90: 300, image_url: '', images: [], video_url: '', sort_order: 0, is_active: true },
      title: (r) => r.name, image: (r) => r.image_url,
      subtitle: (r) => <>{branchName(r.branch_id)} · {r.base_capacity}–{r.max_capacity} guests · Custom {inr(r.base_price)}</>,
      fields: [
        { key: 'branch_id', label: 'Branch', type: 'select', options: branchOptions, number: true, half: true },
        { key: 'name', label: 'Theatre name', type: 'text', required: true, half: true },
        { key: 'description', label: 'Short description', type: 'textarea' },
        { key: 'base_capacity', label: 'Guests included', type: 'number', half: true },
        { key: 'max_capacity', label: 'Maximum guests', type: 'number', half: true },
        { key: 'base_price', label: 'Custom (room only) price ₹', type: 'number', half: true },
        { key: 'custom_guests', label: 'Custom price covers (people)', type: 'number', hint: 'Empty = same as Guests included', half: true },
        { key: 'extra_person_price', label: 'Extra person price ₹', type: 'number', half: true },
        { key: 'extra_hour_price', label: 'Extra hour price ₹', type: 'number', hint: 'Guests can add up to 2 extra hours if the next slot is free', half: true },
        { key: 'short_slot_discount', label: '1-hour slot: packages ₹ less', type: 'number', hint: 'Couple rooms ₹300, others ₹400. No discount for slots starting at 9 PM or later. Room-only price stays the same.', half: true },
        { key: 'short_slot_discount_90', label: '1½-hour slot: packages ₹ less', type: 'number', hint: 'Couple rooms ₹200, others ₹300. Also for time left when extra hours squeeze a slot.', half: true },
        { key: 'video_url', label: 'Room video (optional)', type: 'video', hint: 'Plays from "Watch room video" on the booking page. Upload an MP4 or iPhone video: it is compressed automatically.' },
        { key: 'sort_order', label: 'Display order', type: 'number', half: true },
        { key: 'image_url', label: 'Main photo', type: 'image' },
        { key: 'images', label: 'More photos', type: 'images' },
      ],
    },
    'Time slots': {
      entity: 'slots', noun: 'Slot', layout: 'rows',
      defaults: { theatre_id: slotTheatre, start_time: '10:00', end_time: '12:00', sort_order: 0, is_active: true },
      filter: (r) => r.theatre_id === slotTheatre,
      title: (r) => slotLabel(r.start_time, r.end_time),
      fields: [
        { key: 'theatre_id', label: 'Theatre', type: 'select', options: theatres.map((t) => ({ value: t.id, label: `${t.name} · ${branchName(t.branch_id)}` })), number: true },
        { key: 'start_time', label: 'Start time', type: 'time', half: true },
        { key: 'end_time', label: 'End time', type: 'time', half: true },
      ],
    },
    Packages: {
      entity: 'packages', noun: 'Package', layout: 'grid',
      defaults: { name: '', tagline: '', includes: [], includes_cake: true, included_addons: [], image_url: '', highlight: false, included_guests: '', couple_discount: 0, sort_order: 0, is_active: true, prices: {} },
      title: (r) => r.name, image: (r) => r.image_url,
      subtitle: (r) => {
        const ps = Object.values(r.prices || {}).map((p: any) => p.price);
        // Which branch sells it: any of its rooms has a price.
        const soldAt = branches.filter((b) => theatres.some((t) => t.branch_id === b.id && r.prices?.[t.id])).map((b) => b.name);
        return <><b>{soldAt.length ? soldAt.join(' + ') : 'No branch'}</b> · {ps.length ? `${inr(Math.min(...ps))} – ${inr(Math.max(...ps))}` : 'No prices set'} · {(r.includes || []).length} inclusions</>;
      },
      fields: [
        { key: 'name', label: 'Package name', type: 'text', required: true, half: true },
        { key: 'tagline', label: 'Tagline', type: 'text', half: true },
        { key: 'includes', label: "What's included", type: 'list', hint: 'One line per item — shown on the menu card' },
        { key: 'includes_cake', label: 'Cake included (customer picks flavour)', type: 'toggle', half: true },
        { key: 'sort_order', label: 'Display order', type: 'number', half: true },
        { key: 'included_guests', label: 'People covered (optional)', type: 'number', hint: 'Empty = the room’s own number', half: true },
        { key: 'couple_discount', label: 'Couple discount ₹', type: 'number', hint: 'Taken off when exactly 2 guests', half: true },
        { key: 'image_url', label: 'Image (optional)', type: 'image' },
      ],
      extra: (draft, setDraft) => (
        <div className="space-y-5">
        <div>
          <span className="mb-1.5 block text-xs font-semibold text-navy-soft">Price per theatre (leave empty if not offered)</span>
          <div className="divide-y divide-line rounded-xl border border-line bg-white">
            {theatres.map((t) => {
              const p = draft.prices?.[t.id] || {};
              const upd = (k: string, v: string) => setDraft((d) => ({ ...d, prices: { ...d.prices, [t.id]: { ...(d.prices?.[t.id] || {}), [k]: v.replace(/\D/g, '') } } }));
              return (
                <div key={t.id} className="grid grid-cols-[1fr_100px_100px] items-center gap-2 px-3 py-2">
                  <span className="text-sm">{t.name}<span className="block text-xs text-navy-soft">{branchName(t.branch_id)}</span></span>
                  <Input placeholder="Price" inputMode="numeric" value={p.price ?? ''} onChange={(e) => upd('price', e.target.value)} />
                  <Input placeholder="Was (opt.)" inputMode="numeric" value={p.original_price ?? ''} onChange={(e) => upd('original_price', e.target.value)} />
                </div>
              );
            })}
          </div>
        </div>
        </div>
      ),
    },
    Cakes: {
      entity: 'cakes', noun: 'Cake', layout: 'grid',
      defaults: { name: '', image_url: '', price: 499, branch_id: 0, sort_order: 0, is_active: true },
      title: (r) => r.name, subtitle: (r) => `${r.branch_id ? branchName(r.branch_id) : 'All branches'} · ${inr(r.price)} per 500 g`, image: (r) => r.image_url,
      fields: [
        { key: 'name', label: 'Flavour', type: 'text', required: true, half: true },
        { key: 'price', label: 'Price per 500 g ₹', type: 'number', hint: 'Packages include the first 500 g', half: true },
        { key: 'branch_id', label: 'Branch', type: 'select', options: [{ value: 0, label: 'All branches' }, ...branches.map((b) => ({ value: b.id, label: b.name }))], number: true, half: true },
        { key: 'sort_order', label: 'Display order', type: 'number', half: true },
        { key: 'image_url', label: 'Cake photo', type: 'image' },
      ],
    },
    'Add-ons': {
      entity: 'addons', noun: 'Add-on', layout: 'grid',
      defaults: { category: 'Extras', name: '', description: '', price: 0, price_tiers: [], branch_prices: {}, branch_id: 0, image_url: '', sort_order: 0, is_active: true },
      title: (r) => r.name, image: (r) => r.image_url,
      subtitle: (r) => {
        const tiers = priceTiers(r);
        const own = Object.keys(r.branch_prices || {}).length;
        return `${r.branch_id ? `${branchName(r.branch_id)} only` : 'All branches'} · ${r.category} · ${tiers.length ? tiers.map((t) => `${t.label} ${inr(t.price)}`).join(' · ') : inr(r.price)}${own ? ' · own price at a branch' : ''}`;
      },
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true, half: true },
        { key: 'category', label: 'Category', type: 'text', hint: 'Entry, Decor, Gifts, Photography…', half: true },
        { key: 'price', label: 'Price ₹', type: 'number', hint: 'Per piece. With price options below, use the smallest option price.', half: true },
        { key: 'sort_order', label: 'Display order', type: 'number', half: true },
        { key: 'branch_id', label: 'Available at', type: 'select', options: [{ value: 0, label: 'All branches (Electronic City and BTM)' }, ...branches.map((b) => ({ value: b.id, label: b.name + ' only' }))], number: true },
        { key: 'description', label: 'Short description', type: 'textarea' },
        { key: 'image_url', label: 'Photo', type: 'image' },
      ],
      extra: (draft, setDraft) => {
        const rows: { qty: number | ''; price: number | ''; label: string }[] = Array.isArray(draft.price_tiers) ? draft.price_tiers : [];
        const put = (next: typeof rows) => setDraft((d) => ({ ...d, price_tiers: next }));
        const num = (v: string) => (v === '' ? '' : Number(v.replace(/\D/g, '')));
        // Own price at a branch (empty = the normal price). Pack-priced add-ons get a price per pack.
        const bp: Record<string, { price?: number | ''; tiers?: Record<string, number | ''> }> = draft.branch_prices && typeof draft.branch_prices === 'object' ? draft.branch_prices : {};
        const putBranch = (id: number, next: { price?: number | ''; tiers?: Record<string, number | ''> }) => setDraft((d) => ({ ...d, branch_prices: { ...(d.branch_prices || {}), [id]: next } }));
        const packs = rows.filter((r) => r.qty !== '' && r.price !== '' && r.label);
        const digits = (v: string) => v.replace(/\D/g, '');
        return (
          <div className="space-y-5">
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-navy-soft">Price options (optional)</span>
            <p className="mb-2 text-xs text-navy-soft">For items sold in packs, e.g. fog: 1 pot ₹399 · 2 pots ₹699. Guests pick one option and pay that price. Leave empty to sell per piece.</p>
            {rows.length > 0 && (
              <div className="divide-y divide-line rounded-xl border border-line bg-white">
                {rows.map((r, i) => (
                  <div key={i} className="grid grid-cols-[1fr_80px_100px_36px] items-center gap-2 px-3 py-2">
                    <Input placeholder="Label, e.g. 2 pots" value={r.label} onChange={(e) => put(rows.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} />
                    <Input placeholder="Qty" inputMode="numeric" value={r.qty} onChange={(e) => put(rows.map((x, j) => (j === i ? { ...x, qty: num(e.target.value) } : x)))} />
                    <Input placeholder="Price ₹" inputMode="numeric" value={r.price} onChange={(e) => put(rows.map((x, j) => (j === i ? { ...x, price: num(e.target.value) } : x)))} />
                    <button type="button" onClick={() => put(rows.filter((_, j) => j !== i))} className="rounded-lg p-2 text-navy-soft hover:bg-red-50 hover:text-red-600" aria-label="Remove option"><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
              </div>
            )}
            <Button type="button" size="sm" variant="secondary" className="mt-2" onClick={() => put([...rows, { qty: '', price: '', label: '' }])}><Plus className="h-4 w-4" />Add option</Button>
          </div>
          <div>
            <span className="mb-1.5 block text-xs font-semibold text-navy-soft">Price at each branch (optional)</span>
            <p className="mb-2 text-xs text-navy-soft">Leave empty to use the normal price above. The booking page and admin bookings use the chosen branch's price.</p>
            <div className="divide-y divide-line rounded-xl border border-line bg-white">
              {branches.map((b) => {
                const cur = bp[b.id] || {};
                return (
                  <div key={b.id} className="px-3 py-2">
                    <span className="text-sm font-medium">{b.name}</span>
                    {packs.length === 0 ? (
                      <div className="mt-1.5 max-w-[160px]">
                        <Input placeholder={`Normal ${inr(Number(draft.price) || 0)}`} inputMode="numeric" value={cur.price ?? ''}
                          onChange={(e) => putBranch(b.id, { ...cur, price: digits(e.target.value) === '' ? '' : Number(digits(e.target.value)) })} />
                      </div>
                    ) : (
                      <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {packs.map((t) => (
                          <label key={String(t.qty)} className="text-xs text-navy-soft">{t.label}
                            <Input className="mt-1" placeholder={inr(Number(t.price))} inputMode="numeric" value={cur.tiers?.[String(t.qty)] ?? ''}
                              onChange={(e) => putBranch(b.id, { ...cur, tiers: { ...(cur.tiers || {}), [String(t.qty)]: digits(e.target.value) === '' ? '' : Number(digits(e.target.value)) } })} />
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          </div>
        );
      },
    },
    Occasions: {
      entity: 'occasions', noun: 'Occasion', layout: 'grid',
      defaults: { name: '', image_url: '', sort_order: 0, is_active: true },
      title: (r) => r.name, image: (r) => r.image_url,
      fields: [
        { key: 'name', label: 'Occasion', type: 'text', required: true, half: true },
        { key: 'sort_order', label: 'Display order', type: 'number', half: true },
        { key: 'image_url', label: 'Photo', type: 'image' },
      ],
    },
  };

  return (
    <>
      <PageHeader title="Branches & packages" subtitle="Everything shown on the website and booking page" />
      <div className="no-scrollbar -mx-4 mb-6 overflow-x-auto px-4">
        <div className="inline-flex gap-1 rounded-2xl border border-line bg-cream-card p-1">
          {TABS.map((t) => (
            <button key={t} onClick={() => setTab(t)} className={cn('relative whitespace-nowrap rounded-xl px-4 py-2 text-sm font-medium transition-colors', tab === t ? 'text-cream' : 'text-navy-soft hover:text-navy')}>
              {tab === t && <motion.span layoutId="catalog-tab" className="absolute inset-0 rounded-xl bg-navy" transition={{ type: 'spring', stiffness: 400, damping: 34 }} />}
              <span className="relative">{t}</span>
            </button>
          ))}
        </div>
      </div>

      {tab === 'Time slots' && (
        <div className="mb-4 max-w-sm">
          <Select value={slotTheatre} onChange={(e) => setSlotTheatre(Number(e.target.value))}>
            {theatres.map((t) => <option key={t.id} value={t.id}>{t.name} · {branchName(t.branch_id)}</option>)}
          </Select>
        </div>
      )}

      <motion.div key={tab + slotTheatre} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}>
        {tab === 'Packages' && <CustomPackageCard theatres={theatres} branchName={branchName} onTheatresChanged={refresh} />}
        <CrudManager config={configs[tab]} onChange={tab === 'Branches' || tab === 'Theatres' ? refresh : undefined} />
      </motion.div>
    </>
  );
}
