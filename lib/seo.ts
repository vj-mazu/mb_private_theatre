import type { Metadata } from 'next';

export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL || 'https://moviebash.in').replace(/\/$/, '');
const SHARE_IMAGE = { url: '/images/og-image.jpg', width: 1200, height: 630, alt: 'Movie Bash private theatre' };

/** Title, description, canonical address and share card for one public page. */
export function pageMeta(title: string, description: string, path: string): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: { type: 'website', locale: 'en_IN', siteName: 'Movie Bash', url: path, title: `${title} · Movie Bash`, description, images: [SHARE_IMAGE] },
    twitter: { card: 'summary_large_image', title: `${title} · Movie Bash`, description, images: [SHARE_IMAGE.url] },
  };
}

/** Structured data as a script body; "<" is escaped so admin-typed text can never close the tag. */
export const jsonLd = (data: unknown) => ({ __html: JSON.stringify(data).replace(/</g, '\\u003c') });
