import './globals.css';
import { Manrope, DM_Sans } from 'next/font/google';
const manrope = Manrope({ subsets: ['latin'], variable: '--font-manrope', display: 'swap' });
const dmSans = DM_Sans({ subsets: ['latin'], variable: '--font-dm-sans', display: 'swap' });
export const metadata = {
  title: 'StudyPulse: study alone is easy to quit',
  description: 'Adaptive study sessions with peer accountability circles that respect your energy, sleep and time.',
};
export const viewport = { colorScheme: 'light', themeColor: '#f5f5f7' };
export default function RootLayout({ children }) {
  return <html lang="en" style={{ colorScheme: 'light', background: '#f5f5f7' }}><body className={`${manrope.variable} ${dmSans.variable}`} style={{ background: '#f5f5f7', color: '#171719' }}>{children}</body></html>;
}
