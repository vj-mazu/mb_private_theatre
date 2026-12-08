'use client';

import { useState } from 'react';
import { PartyPopper } from 'lucide-react';
import Image from '@/components/Img';
import { cn } from '@/components/ui';
import { addonForBranch, forBranch, inr, priceTiers } from '@/lib/booking-rules';
import { Reveal } from '@/components/site/Reveal';

const GRID = 'mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4';
const CARD = 'group flex h-full flex-col rounded-3xl bg-cream-card p-2 shadow-card transition-all duration-500 ease-smooth hover:-translate-y-1 hover:shadow-lift';
const PHOTO = 'object-cover transition-transform duration-700 ease-smooth group-hover:scale-[1.06]';

function BranchSwitch({ branches, value, onChange, label }: { branches: any[]; value: number; onChange: (id: number) => void; label: string }) {
  if (branches.length < 2) return null;
  return (
    <div className="mt-10 flex justify-center">
      <div role="tablist" aria-label={label} className="inline-flex w-full max-w-md rounded-full border border-line bg-white p-1 shadow-card">
        {branches.map((b) => (
          <button key={b.id} type="button" role="tab" aria-selected={value === b.id} onClick={() => onChange(b.id)}
            className={cn('flex-1 rounded-full px-3 py-2.5 text-sm font-semibold transition-colors', value === b.id ? 'bg-navy text-white' : 'text-navy-soft hover:text-navy')}>{b.name}</button>
        ))}
      </div>
    </div>
  );
}

/** Home page cake flavours and add-ons, one branch at a time (each branch can have its own menu and prices). */
export function CakeMenu({ branches, cakes, addons, addonHeading }: { branches: any[]; cakes: any[]; addons: any[]; addonHeading: React.ReactNode }) {
  const [branch, setBranch] = useState<number>(branches[0]?.id);
  // The add-on switch only appears when the branches really differ.
  const addonsDiffer = addons.some((a) => a.branch_id || Object.keys(a.branch_prices || {}).length);
  const shown = addons.filter((a) => forBranch(a, branch)).map((a) => addonForBranch(a, branch));
  return (
    <>
      <BranchSwitch branches={branches} value={branch} onChange={setBranch} label="Cake menu branch" />
      <div key={`cakes-${branch}`} className={GRID}>
        {cakes.filter((c) => forBranch(c, branch)).map((c, i) => (
          <Reveal key={c.id} delay={(i % 4) * 0.06} className="h-full">
            <figure className={CARD}>
              <div className="relative aspect-square overflow-hidden rounded-[20px] bg-[#E1C9AF]">
                <Image src={c.image_url} alt={`${c.name} cake`} fill sizes="(min-width: 1024px) 25vw, 50vw" className={PHOTO} />
              </div>
              <figcaption className="flex flex-1 items-center justify-center px-2 pb-2 pt-3 text-center font-display text-lg leading-tight">{c.name}</figcaption>
            </figure>
          </Reveal>
        ))}
      </div>

      {addons.length > 0 && (
        <div className="mt-24">
          {addonHeading}
          {addonsDiffer && <BranchSwitch branches={branches} value={branch} onChange={setBranch} label="Add-ons branch" />}
          <div className={GRID}>
            {shown.map((a, i) => {
              const tier = priceTiers(a)[0];
              return (
                <Reveal key={a.id} delay={(i % 4) * 0.06} className="h-full">
                  <figure className={CARD}>
                    <div className="relative aspect-square overflow-hidden rounded-[20px] bg-brand-50">
                      {a.image_url
                        ? <Image src={a.image_url} alt={a.name} fill sizes="(min-width: 1024px) 25vw, 50vw" className={PHOTO} />
                        : <span className="flex h-full w-full items-center justify-center bg-gradient-to-br from-brand-300 via-brand-400 to-brand-600 text-white"><PartyPopper className="h-14 w-14" /></span>}
                      <span className="absolute right-2.5 top-2.5 rounded-full bg-cream/95 px-3 py-1 text-sm font-bold text-brand-700 shadow-card backdrop-blur">
                        {tier ? <>{inr(tier.price)}<span className="font-medium text-navy-soft"> / {tier.label}</span></> : inr(a.price)}
                      </span>
                    </div>
                    <figcaption className="flex flex-1 flex-col items-center justify-center px-2 pb-2 pt-3 text-center">
                      <span className="font-display text-lg leading-tight">{a.name}</span>
                      {a.description && <span className="mt-1 line-clamp-2 text-xs text-navy-soft">{a.description}</span>}
                    </figcaption>
                  </figure>
                </Reveal>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
