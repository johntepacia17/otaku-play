import type { Metadata } from 'next';
import { Barlow, Barlow_Semi_Condensed } from 'next/font/google';
import './globals.css';

const barlow = Barlow({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-ui',
});
const barlowSemiCondensed = Barlow_Semi_Condensed({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-poster',
});

export const metadata: Metadata = { title: 'OtakuPlay News Studio' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${barlow.variable} ${barlowSemiCondensed.variable}`}>
      <body style={{ fontFamily: 'var(--font-ui), system-ui, sans-serif' }}>{children}</body>
    </html>
  );
}
