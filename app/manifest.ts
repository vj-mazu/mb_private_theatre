import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Movie Bash — Private Theatre Celebrations',
    short_name: 'Movie Bash',
    description: 'Book a private theatre for birthdays, anniversaries and proposals in Bengaluru.',
    start_url: '/',
    display: 'standalone',
    background_color: '#FBF7EF',
    theme_color: '#FBF7EF',
    icons: [
      { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: [{ name: 'Book now', url: '/book' }],
  };
}
