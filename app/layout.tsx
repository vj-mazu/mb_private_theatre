import type { Metadata, Viewport } from 'next';
import { Fraunces, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const sans = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });
const display = Fraunces({ subsets: ['latin'], variable: '--font-display', display: 'swap', axes: ['opsz'] });

const SITE = process.env.NEXT_PUBLIC_APP_URL || 'https://moviebash.in';

export const viewport: Viewport = {
  themeColor: '#FBF7EF',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover', // lets the tab bar sit correctly above the iPhone home line
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'Movie Bash — Private Theatre Celebrations in Bengaluru', template: '%s · Movie Bash' },
  description:
    'Book a private theatre for birthdays, anniversaries, proposals and movie nights in Electronic City and BTM 1st Stage, Bengaluru. Decor, cake and a big screen with a projector included.',
  openGraph: {
    type: 'website',
    locale: 'en_IN',
    siteName: 'Movie Bash',
    images: [{ url: '/images/og-image.jpg', width: 1200, height: 630, alt: 'Movie Bash private theatre' }],
  },
  keywords: ['private theatre Bangalore', 'private theatre Electronic City', 'private theatre BTM', 'birthday celebration theatre',
    'anniversary surprise Bangalore', 'couple theatre Bangalore', 'private movie screening Bengaluru', 'Movie Bash'],
  twitter: { card: 'summary_large_image', images: ['/images/og-image.jpg'] },
  icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/favicon.ico', sizes: 'any' }], apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Movie Bash', statusBarStyle: 'default' },
  formatDetection: { telephone: true },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${display.variable}`}>
      <body className="min-h-screen">
        {children}
      </body>
    </html>
  );
}
