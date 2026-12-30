import './globals.css';
import { Manrope, DM_Sans } from 'next/font/google';
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap' });
const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans', display: 'swap' });
const ogImage = {
  url: 'https://studypulse-khaki.vercel.app/studypulse-og.png?v=forma2',
  width: 1200,
  height: 630,
  alt: 'StudyPulse. Plan a study session from your own material, then study alone or with a circle.',
};
export const metadata = {
  metadataBase: new URL('https://studypulse-khaki.vercel.app'),
  title: 'StudyPulse: study alone is easy to quit',
  description: 'Adaptive study sessions with peer accountability circles that respect your energy, sleep and time.',
  openGraph: {
    title: 'StudyPulse: study alone is easy to quit',
    description: 'Finish one real reading session from your own material, with an optional accountability circle.',
    url: 'https://studypulse-khaki.vercel.app',
    siteName: 'StudyPulse',
    type: 'website',
    images: [ogImage],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'StudyPulse: study alone is easy to quit',
    description: 'Finish one real reading session from your own material, with an optional accountability circle.',
    images: [ogImage],
  },
};
export const viewport = { colorScheme: 'light', themeColor: '#f5f5f7' };
export default function RootLayout({ children }) {
  return <html lang="en" style={{ colorScheme: 'light', background: '#f5f5f7' }}><body className={`${manrope.variable} ${dmSans.variable}`} style={{ background: '#f5f5f7', color: '#171719' }}>{children}</body></html>;
}
