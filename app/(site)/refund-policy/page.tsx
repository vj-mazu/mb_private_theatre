import { REFUND_POLICY } from '@/lib/terms';


export const metadata = {
  title: 'Refund & Cancellation Policy',
  description: 'Movie Bash cancellation, refund and rescheduling policy: inform us at least 72 hours before your booking.',
  alternates: { canonical: '/refund-policy' },
};

export default function RefundPolicyPage() {
  return (
    <div>
      <div className="container-page max-w-3xl py-14">
        <h1 className="mb-6 text-3xl font-semibold text-navy sm:text-4xl">
          Cancellation, Refund &amp; Rescheduling Policy
        </h1>

        <div className="space-y-5 rounded-3xl border border-line bg-cream-card p-8 text-sm leading-relaxed text-navy-soft shadow-card sm:p-10">
          <ol className="space-y-4">
            {REFUND_POLICY.map(([title, text], i) => (
              <li key={title}>
                <h2 className="text-base font-bold text-navy">{i + 1}. {title}</h2>
                <p className="mt-1">{text}</p>
              </li>
            ))}
          </ol>
          <p className="font-medium text-navy">Thank you for your understanding and cooperation!</p>
        </div>
      </div>
    </div>
  );
}
