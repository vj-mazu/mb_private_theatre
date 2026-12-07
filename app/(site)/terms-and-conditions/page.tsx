import Link from 'next/link';
import { TERMS } from '@/lib/terms';

export const metadata = {
  title: 'Terms & Conditions',
  description: 'Terms and conditions for booking private theatres at Movie Bash Bengaluru (Electronic City & BTM 1st Stage).',
  alternates: { canonical: '/terms-and-conditions' },
};

export default function TermsPage() {
  return (
    <div>
      <div className="container-page max-w-3xl py-14">
        <h1 className="mb-6 text-3xl font-semibold text-navy sm:text-4xl">
          Movie Bash Terms &amp; Conditions
        </h1>

        <div className="space-y-5 rounded-3xl border border-line bg-cream-card p-8 text-sm leading-relaxed text-navy-soft shadow-card sm:p-10">
          <ol className="space-y-4">
            {TERMS.map(([title, text], i) => (
              <li key={title}>
                <h2 className="text-base font-bold text-navy">{i + 1}. {title}</h2>
                <p className="mt-1">{text}</p>
              </li>
            ))}
          </ol>
          <p>
            Cancellation, refund and rescheduling: see our{' '}
            <Link href="/refund-policy" className="font-semibold text-brand-700 underline underline-offset-2">Cancellation, Refund &amp; Rescheduling Policy</Link>.
          </p>
        </div>
      </div>
    </div>
  );
}
