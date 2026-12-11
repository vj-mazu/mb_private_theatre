import { branchCalls } from '@/lib/contacts';
import { SITE_URL, jsonLd } from '@/lib/seo';
import { getSettings } from '@/lib/server/catalog';
import { getBranches } from '@/lib/server/content';
import { SiteHeader } from '@/components/site/SiteHeader';
import { SiteFooter } from '@/components/site/SiteFooter';
import { ContactActions } from '@/components/site/ContactActions';
import { PromoPopup } from '@/components/site/PromoPopup';
import { getAnnouncement, getLivePromos } from '@/lib/server/promos';

export const dynamic = 'force-dynamic';

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const settings = await getSettings();
  const [branches, bar, promos] = await Promise.all([
    getBranches(),
    getAnnouncement(settings.announcement),
    getLivePromos(),
  ]);

  // One local-business entry per branch, so Google can show each address and phone number.
  const business = {
    '@context': 'https://schema.org',
    '@graph': branches.map((b: any) => ({
      '@type': 'EntertainmentBusiness',
      '@id': `${SITE_URL}/#${b.slug}`,
      name: `Movie Bash ${b.name}`,
      url: SITE_URL,
      image: `${SITE_URL}/images/og-image.jpg`,
      telephone: b.phone || settings.business.phone || undefined,
      priceRange: '₹₹',
      address: { '@type': 'PostalAddress', streetAddress: b.address, addressLocality: 'Bengaluru', addressRegion: 'Karnataka', addressCountry: 'IN' },
      hasMap: b.map_url || undefined,
      sameAs: [settings.business.instagram, settings.business.facebook, settings.business.youtube].filter(Boolean),
    })),
  };

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd(business)} />
      <SiteHeader business={settings.business} branches={branches} bar={bar} />
      <main className="overflow-x-clip">{children}</main>
      <SiteFooter settings={settings} branches={branches} />
      <ContactActions number={settings.business.whatsapp} calls={branchCalls(branches, settings.business.phone)} />
      <PromoPopup promos={promos.filter((p) => p.placement === 'popup')} />
    </>
  );
}
