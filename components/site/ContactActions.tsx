'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { CalendarPlus, Home, Images, Phone } from 'lucide-react';
import { cn } from '@/components/ui';
import type { BranchCall } from '@/lib/contacts';

function WhatsAppIcon({ className }: { className: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M17.47 14.38c-.3-.15-1.75-.86-2.02-.96-.27-.1-.47-.15-.67.15-.2.3-.77.96-.94 1.16-.17.2-.35.22-.64.07-.3-.15-1.25-.46-2.38-1.47-.88-.79-1.47-1.76-1.65-2.05-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.6-.92-2.2-.24-.58-.49-.5-.67-.5h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.07.15.2 2.1 3.2 5.08 4.49.71.3 1.26.49 1.7.63.71.22 1.36.19 1.87.12.57-.09 1.75-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35zM12.05 21.8h-.01a9.8 9.8 0 0 1-5-1.37l-.36-.21-3.72.97 1-3.62-.24-.37a9.78 9.78 0 0 1-1.5-5.22c0-5.4 4.4-9.8 9.83-9.8a9.77 9.77 0 0 1 9.8 9.82c0 5.41-4.4 9.8-9.8 9.8zm8.35-18.15A11.75 11.75 0 0 0 12.05.2C5.55.2.25 5.5.25 12a11.7 11.7 0 0 0 1.58 5.9L.15 24l6.27-1.64a11.8 11.8 0 0 0 5.63 1.43h.01c6.5 0 11.8-5.3 11.8-11.8 0-3.15-1.23-6.11-3.46-8.34z" />
    </svg>
  );
}

function CallMenu({ calls, className, onPick }: { calls: BranchCall[]; className: string; onPick: () => void }) {
  return (
    <div className={cn('absolute w-60 space-y-1.5 rounded-2xl border border-line bg-white p-2 shadow-lift', className)}>
      {calls.map((c) => (
        <a key={c.name} href={c.href} onClick={onPick} className="block rounded-xl px-3 py-2 hover:bg-brand-50">
          <span className="block text-sm font-semibold text-navy">{c.name}</span>
          <span className="block text-xs text-navy-soft">{c.phone}</span>
        </a>
      ))}
    </div>
  );
}

/**
 * Quick actions on the public site: an app-style tab bar on phones and tablets, floating call and
 * WhatsApp buttons on desktop. Hidden on the booking and ticket pages, which have their own bar.
 */
export function ContactActions({ number, calls }: { number: string; calls: BranchCall[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  if (pathname.startsWith('/book') || pathname.startsWith('/ticket')) return null;

  const wa = number.replace(/\D/g, '');
  const waHref = `https://wa.me/${wa}?text=${encodeURIComponent('Hi Movie Bash, I would like to know more about booking.')}`;
  const float = 'flex items-center justify-center rounded-full p-3.5 text-white shadow-lift transition-transform duration-300 ease-smooth hover:scale-105';
  const toggle = () => setOpen(!open);
  const close = () => setOpen(false);
  const tab = (href: string) => cn('tab-item', pathname === href && 'text-brand-700');

  // One number dials straight away; several open a branch chooser.
  const call = (className: string, children: React.ReactNode, menuPosition: string) => {
    if (!calls.length) return null;
    if (calls.length === 1) return <a href={calls[0].href} aria-label="Call us" className={className}>{children}</a>;
    return (
      <div className="relative">
        {open && <CallMenu calls={calls} className={menuPosition} onPick={close} />}
        <button type="button" onClick={toggle} aria-label="Call us" aria-expanded={open} className={className}>{children}</button>
      </div>
    );
  };

  return (
    <>
      <div className="fixed bottom-5 right-5 z-30 hidden animate-fade-in flex-col items-center gap-3 lg:flex">
        {call(`${float} bg-brand-600`, <Phone className="h-6 w-6" aria-hidden="true" />, 'bottom-0 right-full mr-3')}
        {wa && (
          <a href={waHref} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp" className={`${float} bg-[#25D366]`}>
            <WhatsAppIcon className="h-6 w-6" />
          </a>
        )}
      </div>

      {/* Keeps the end of the page clear of the tab bar. */}
      <div aria-hidden data-tabbar style={{ height: 'var(--tabbar-h)' }} />
      <nav data-tabbar aria-label="Quick tabs" className="tab-bar grid grid-flow-col auto-cols-fr lg:hidden">
        <Link href="/" className={tab('/')}><Home className="h-5 w-5" />Home</Link>
        <Link href="/gallery" className={tab('/gallery')}><Images className="h-5 w-5" />Gallery</Link>
        <Link href="/book" className="tab-item text-brand-700">
          <span className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-brand-600 text-white shadow-lift"><CalendarPlus className="h-6 w-6" /></span>
          Book
        </Link>
        {call('tab-item', <><Phone className="h-5 w-5" />Call</>, 'bottom-full right-0 mb-3')}
        {wa && (
          <a href={waHref} target="_blank" rel="noreferrer" aria-label="Chat on WhatsApp" className="tab-item">
            <WhatsAppIcon className="h-5 w-5 text-[#25D366]" />WhatsApp
          </a>
        )}
      </nav>
    </>
  );
}
