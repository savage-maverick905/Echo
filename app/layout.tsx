import type { Metadata, Viewport } from 'next';
import { Poppins } from 'next/font/google';
import './globals.css';

const poppins = Poppins({ subsets: ['latin'], weight: ['300', '400', '500', '600'], display: 'swap', variable: '--font' });

export const metadata: Metadata = {
  title: 'Hie Echo',
  description: 'A private space to message yourself.',
  applicationName: 'Hie Echo',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, title: 'Hie Echo', statusBarStyle: 'black-translucent' },
  icons: { icon: [{ url: '/icons/icon.svg', type: 'image/svg+xml' }, { url: '/icons/icon-192.png', sizes: '192x192' }], apple: '/icons/icon-192.png' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: 'cover', themeColor: '#0D0D0D',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={poppins.variable}>
      <body>{children}</body>
    </html>
  );
}
